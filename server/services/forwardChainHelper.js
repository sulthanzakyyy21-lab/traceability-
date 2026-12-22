const pool = require('../db');
const { normalizeCoffeeKey, normalizeShiftKey, normalizePaletKey } = require('./gbbQueryHelper');
const { parseCoffeeCodes } = require('./gbbService');
const { toIsoDate, groupUpbmFillingCycles } = require('../utils/upbmSelectionHelper');
const { parseSiloNums, extractTime } = require('../utils/traceHelpers');
const { cleanCoreLotKey, extractPaletNo } = require('./forwardLookupService');
const { findDirectUpbmByPalets } = require('./forwardUpbmHelper');

const ROAST_TABLES = [
  { name: 'roasting_probat', machine: 'PRB' },
  { name: 'roasting_scolari_1', machine: 'SCL 1' },
  { name: 'roasting_scolari_2', machine: 'SCL 2' },
];

const addDaysIso = (iso, delta) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
};
const fmtLocalSql = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

function partitionInboundByConsumption(inboundRows, outboundRows, directUpbmPalets = new Set()) {
  const outRaw = new Set(outboundRows.map((r) => String(r.id_lot || '').trim()));
  const outCore = new Set(outboundRows.map((r) => cleanCoreLotKey(r.id_lot, '', r.no_palet)).filter(Boolean));
  const matchedInbound = [], directUpbmInbound = [], remainingInbound = [];
  for (const r of inboundRows) {
    const raw = String(r.id_lot || '').trim();
    const core = cleanCoreLotKey(r.id_lot, r.no_lot, extractPaletNo(r));
    const pal = normalizePaletKey(extractPaletNo(r));
    if (outRaw.has(raw) || (core && outCore.has(core))) matchedInbound.push(r);
    else if (pal && directUpbmPalets.has(pal)) directUpbmInbound.push(r);
    else remainingInbound.push(r);
  }
  return { matchedInbound, directUpbmInbound, remainingInbound };
}

async function findUpbmCyclesForward(inboundRows, outboundRows, normCoffee, tanggalMasuk, dbPool = pool) {
  const direct = await findDirectUpbmByPalets(inboundRows, normCoffee, tanggalMasuk, dbPool);
  const directRowIds = new Set(direct.rows.map((r) => r.id));
  const anchorDates = [
    ...outboundRows.map((r) => r.tgl_iso).filter(Boolean),
    ...direct.rows.map((r) => toIsoDate(r.tanggal_inload)).filter(Boolean),
  ].sort();
  if (!anchorDates.length) return { matchedUpbmRows: [], exactSourceRowIds: new Set(), directPalets: direct.matchedPalets, cycles: [] };

  const [allUpbm] = await dbPool.query(
    `SELECT * FROM upbm_pengisian_silo WHERE tanggal_inload BETWEEN ? AND ? ORDER BY tanggal_inload ASC, jam_mulai ASC, id ASC`,
    [anchorDates[0], addDaysIso(anchorDates[anchorDates.length - 1], 4)]
  );
  if (!allUpbm.length) return { matchedUpbmRows: [], exactSourceRowIds: new Set(), directPalets: direct.matchedPalets, cycles: [] };

  const outExact = new Set(outboundRows.map((r) => `${r.tgl_iso}|${normalizeShiftKey(r.shift_keluar)}|${normalizeCoffeeKey(r.jenis_kopi || normCoffee)}`));
  const outPaletsByDate = new Map();
  for (const r of outboundRows) {
    const pal = normalizePaletKey(r.no_palet || extractPaletNo(r));
    if (!pal) continue;
    for (const d of [r.tgl_iso, addDaysIso(r.tgl_iso, 1)]) {
      (outPaletsByDate.get(d) || outPaletsByDate.set(d, new Set()).get(d)).add(pal);
    }
  }

  const cyclesByCell = groupUpbmFillingCycles(allUpbm);
  const matchedCycles = [], matchedRowSet = new Set(), exactSourceRowIds = new Set();
  for (const [cell, cycles] of cyclesByCell.entries()) {
    for (let i = 0; i < cycles.length; i++) {
      const c = cycles[i], nextC = cycles[i + 1] || null;
      const cycleHasPaletData = c.items.some(({ row }) => Boolean(normalizePaletKey(row.no_palet)));
      let cycleHit = false;
      for (const { row } of c.items) {
        const iso = toIsoDate(row.tanggal_inload), coffee = normalizeCoffeeKey(row.jenis_kopi);
        if (!iso || (normCoffee && coffee && coffee !== normCoffee)) continue;
        const pal = normalizePaletKey(row.no_palet);
        const isExactPalet = directRowIds.has(row.id) || Boolean(pal && outPaletsByDate.get(iso)?.has(pal));
        const isShiftFallback = !cycleHasPaletData && outExact.has(`${iso}|${normalizeShiftKey(row.shift)}|${coffee}`);
        if (isExactPalet || isShiftFallback) {
          cycleHit = true;
          exactSourceRowIds.add(row.id);
        }
      }
      if (!cycleHit) continue;
      matchedCycles.push({ cell, key: c.key, startTs: c.startTs, endTs: c.endTs, nextCycleStartTs: nextC ? nextC.startTs : null, rows: c.items.map((it) => it.row) });
      c.items.forEach((it) => matchedRowSet.add(it.row));
    }
  }
  return { matchedUpbmRows: Array.from(matchedRowSet), exactSourceRowIds, directPalets: direct.matchedPalets, cycles: matchedCycles };
}

async function findRoastingRunsForward(upbmCycles, normCoffee, dbPool = pool) {
  if (!upbmCycles.length) return { roastingRows: [], siloSpans: [] };
  const bound = (c) => (c.nextCycleStartTs ? Math.min(c.nextCycleStartTs, c.startTs + 4 * 86400000) : c.startTs + 4 * 86400000);
  const minSql = fmtLocalSql(Math.min(...upbmCycles.map((c) => c.startTs)));
  const maxSql = fmtLocalSql(Math.max(...upbmCycles.map(bound)));
  const cellWindows = new Map();
  for (const c of upbmCycles) (cellWindows.get(c.cell) || cellWindows.set(c.cell, []).get(c.cell)).push({ startTs: c.startTs, endTs: bound(c) });

  const matchedRows = [], siloSpans = [];
  const RUN_GAP_MS = 24 * 3600000;
  await Promise.all(ROAST_TABLES.map(async (t) => {
    const [rows] = await dbPool.query(`SELECT * FROM \`${t.name}\` WHERE Stamp >= ? AND Stamp <= ? ORDER BY Stamp ASC`, [minSql, maxSql]);
    const activeBySilo = new Map();
    for (const r of rows) {
      const ts = r.Stamp ? new Date(String(r.Stamp).replace(' ', 'T')).getTime() : NaN;
      if (!Number.isFinite(ts)) continue;
      const rCodes = parseCoffeeCodes(r['Jenis Kopi Mentah']);
      if (normCoffee && rCodes.length > 0 && !rCodes.includes(normCoffee)) continue;

      let cellHit = false;
      for (const [cell, wins] of cellWindows.entries()) {
        const v = parseFloat(String(r[`SiloCell ${cell}`] || '').replace(',', '.'));
        if (!isNaN(v) && v > 0 && wins.some((w) => ts >= w.startTs && ts <= w.endTs)) { cellHit = true; break; }
      }
      if (!cellHit) continue;
      matchedRows.push({ ...r, _machine: t.machine, _table: t.name });
      const sm = String(r['Silo Degassing'] ?? '').match(/\d+/);
      if (!sm) continue;
      const siloNum = parseInt(sm[0], 10);
      const prev = activeBySilo.get(siloNum);
      if (!prev || (ts - prev.lastTs) > RUN_GAP_MS) {
        const nextSpan = { machine: t.machine, table: t.name, siloNum, firstTs: ts, lastTs: ts, count: 1 };
        activeBySilo.set(siloNum, nextSpan);
        siloSpans.push(nextSpan);
      } else {
        prev.lastTs = Math.max(prev.lastTs, ts);
        prev.count++;
      }
    }
  }));
  matchedRows.sort((a, b) => new Date(String(a.Stamp).replace(' ', 'T')) - new Date(String(b.Stamp).replace(' ', 'T')));
  return { roastingRows: matchedRows, siloSpans };
}

async function findCandidateExtractionBatches(siloSpans, dbPool = pool) {
  if (!siloSpans.length) return [];
  const minDate = fmtLocalSql(Math.min(...siloSpans.map((s) => s.firstTs))).slice(0, 10);
  const maxDate = fmtLocalSql(Math.max(...siloSpans.map((s) => s.lastTs)) + 100 * 3600000).slice(0, 10);
  const bySilo = new Map();
  for (const sp of siloSpans) (bySilo.get(sp.siloNum) || bySilo.set(sp.siloNum, []).get(sp.siloNum)).push(sp);

  const candidateMap = new Map();
  for (const tower of ['1', '2']) {
    const tbl = tower === '1' ? 'extraction_tower_1' : 'extraction_tower_2';
    const [rows] = await dbPool.query(
      `SELECT Batch, Tanggal, \`Start Extraction\` AS start_ext, Degassing FROM \`${tbl}\`
       WHERE Tanggal >= ? AND Tanggal <= ? ORDER BY Tanggal ASC, \`Start Extraction\` ASC`,
      [minDate, maxDate]
    ).catch(() => [[]]);
    for (const r of rows || []) {
      const silos = parseSiloNums([r.Degassing]), iso = toIsoDate(r.Tanggal);
      if (!silos.length || !iso) continue;
      const extTs = new Date(`${iso}T${extractTime(r.start_ext) || '00:00'}:00`).getTime();
      if (!Number.isFinite(extTs)) continue;
      if (!silos.some((s) => (bySilo.get(s) || []).some((sp) => extTs >= sp.firstTs && extTs <= sp.lastTs + 96 * 3600000))) continue;
      const m = String(r.Batch || '').trim().match(/^0*(\d+)/);
      if (!m) continue;
      const batchNum = String(parseInt(m[1], 10)), tahun = parseInt(iso.slice(0, 4), 10), key = `${tower}|${tahun}|${batchNum}`;
      if (!candidateMap.has(key)) {
        candidateMap.set(key, {
          tower, batch: batchNum, tahun,
          normalizedBatchFull: `${tower === '2' ? 'B' : 'A'}${batchNum.padStart(3, '0')}/${String(tahun).slice(-2)}`,
        });
      }
    }
  }
  return Array.from(candidateMap.values());
}

module.exports = {
  partitionInboundByOutbound: partitionInboundByConsumption,
  partitionInboundByConsumption,
  findUpbmCyclesForward,
  findRoastingRunsForward,
  findCandidateExtractionBatches,
};
