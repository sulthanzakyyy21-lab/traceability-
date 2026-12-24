const pool = require('../db');
const { ensureQcRoastingTables } = require('../db/migrations/createQcRoastingTables');

const PROD_TO_QC_TABLE = {
  roasting_probat: { table: 'qc_roasting_probat', machine: 'PRB', machineName: 'Probat' },
  roasting_scolari_1: { table: 'qc_roasting_scolari_1', machine: 'SCL 1', machineName: 'Scolari 1' },
  roasting_scolari_2: { table: 'qc_roasting_scolari_2', machine: 'SCL 2', machineName: 'Scolari 2' },
};

function truncReal(val, maxDec = 3) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '-';
  const clean = Number(val.toPrecision(12));
  const sign = clean < 0 ? '-' : '';
  const absStr = Math.abs(clean).toString();
  if (absStr.includes('e') || absStr.includes('E')) return sign + Math.abs(clean).toFixed(maxDec).replace(/\.?0+$/, '');
  const [intPart, fracPart] = absStr.split('.');
  if (!fracPart) return `${sign}${intPart}`;
  const cut = fracPart.slice(0, maxDec).replace(/0+$/, '');
  return cut ? `${sign}${intPart}.${cut}` : `${sign}${intPart}`;
}

function avgReal(rows, col, maxDec = 3) {
  const nums = rows.map((r) => parseFloat(String(r[col] ?? '').replace(',', '.'))).filter((n) => Number.isFinite(n) && n > 0);
  return nums.length ? truncReal(nums.reduce((a, b) => a + b, 0) / nums.length, maxDec) : '-';
}

function addDaysIso(iso, delta) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta)).toISOString().slice(0, 10);
}

function toIsoDate(val) {
  if (!val) return null;
  if (val instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${val.getFullYear()}-${p(val.getMonth() + 1)}-${p(val.getDate())}`;
  }
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : null;
}

function normProdMode(v) {
  const s = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!s) return '';
  if (s.includes('TIC18')) return 'TIC18';
  if (s.includes('TICPC')) return 'TICPC';
  if (s.startsWith('DR')) return 'DR';
  return s.includes('TRC') ? 'TRC' : s;
}

function filterByProdMode(rows, prodModes) {
  if (!rows.length || !prodModes.size) return rows;
  const distinct = new Set(rows.map((r) => normProdMode(r.jenis_produk)).filter(Boolean));
  if (distinct.size <= 1) return rows;
  const matched = rows.filter((r) => prodModes.has(normProdMode(r.jenis_produk)));
  return matched.length > 0 ? matched : rows;
}

function pickSiloQcRows(candidates, siloInfo, extIso) {
  const bySilo = candidates.filter((c) => Number(c.silo_degassing) === siloInfo.silo);
  if (!bySilo.length) return [];
  const exactDates = new Set(siloInfo.dates);
  let hits = filterByProdMode(bySilo.filter((c) => exactDates.has(c.tgl_iso)), siloInfo.modes);
  const nextDay = addDaysIso(siloInfo.maxDate, 1);
  const canUseNext = nextDay && (!extIso || nextDay <= extIso);

  if (hits.length > 0) {
    if (canUseNext && siloInfo.maxProdBatch > 0) {
      const maxHitBatch = Math.max(...hits.map((r) => Number(r.batch) || 0));
      if (maxHitBatch > 0 && maxHitBatch + 2 < siloInfo.maxProdBatch) {
        const cont = filterByProdMode(
          bySilo.filter((c) => c.tgl_iso === nextDay && Number(c.batch) > maxHitBatch && Number(c.batch) <= siloInfo.maxProdBatch + 2),
          siloInfo.modes
        );
        if (cont.length > 0) hits = [...hits, ...cont];
      }
    }
    return hits;
  }
  if (canUseNext) {
    const h1 = filterByProdMode(bySilo.filter((c) => c.tgl_iso === nextDay), siloInfo.modes);
    if (h1.length > 0) return h1;
  }
  const prevDay = addDaysIso(siloInfo.minDate, -1);
  return prevDay ? filterByProdMode(bySilo.filter((c) => c.tgl_iso === prevDay), siloInfo.modes) : [];
}

function summarizeSiloGroup(meta, siloNum, rows) {
  const uniq = (arr, sep = ', ') => {
    const v = [...new Set(arr.map((x) => String(x ?? '').trim()).filter((x) => x && x !== '-' && x.toLowerCase() !== 'null'))];
    return v.length ? v.join(sep) : '-';
  };
  const fmVals = rows.map((r) => String(r.foreign_matter || '').trim()).filter(Boolean);
  const visualFm = fmVals.length === 0 ? '-' : (fmVals.some((v) => v.toUpperCase().includes('NOT')) ? uniq(fmVals) : 'OK');
  const ka = avgReal(rows, 'kadar_air', 3);
  const sheetRows = rows.map((r) => Number(r.sheet_row)).filter((n) => Number.isFinite(n) && n > 0);
  const bauVals = rows.map((r) => String(r.cup_test_bau_asing ?? '').trim()).filter(Boolean);
  return {
    machine: meta.machine, machineName: meta.machineName, tableName: meta.table, silo: siloNum,
    tanggal_qc: uniq(rows.map((r) => r.tanggal), ' & '), sample_count: rows.length, visual_fm: visualFm,
    warna: avgReal(rows, 'colorette_qc', 3), kadar_air: ka !== '-' ? `${ka}%` : '-',
    ph: avgReal(rows, 'ph', 3), brix: avgReal(rows, 'brix', 3),
    wangi: avgReal(rows, 'cup_test_wangi', 3), pahit: avgReal(rows, 'cup_test_pahit', 3),
    asam: avgReal(rows, 'cup_test_asam', 3), sepat: avgReal(rows, 'cup_test_sepat', 3),
    body: avgReal(rows, 'cup_test_body', 3), bau_asing: bauVals.length ? uniq(bauVals) : '-',
    pic: uniq(rows.map((r) => r.ttd)),
    sheet_row_start: sheetRows.length ? Math.min(...sheetRows) : null,
    sheet_row_end: sheetRows.length ? Math.max(...sheetRows) : null,
    raw_rows: rows,
  };
}

function buildMachineInputs(roastingFlow) {
  if (!roastingFlow || roastingFlow.error) return [];
  if (Array.isArray(roastingFlow.machine_tables) && roastingFlow.machine_tables.length > 0) {
    return roastingFlow.machine_tables.map((mt) => ({ prodTable: mt.table, rows: mt.raw_rows || [] })).filter((x) => x.rows.length > 0);
  }
  return (roastingFlow.table && Array.isArray(roastingFlow.raw_rows) && roastingFlow.raw_rows.length > 0)
    ? [{ prodTable: roastingFlow.table, rows: roastingFlow.raw_rows }] : [];
}

async function queryQcRoastingForTrace(roastingFlow, extractionStartStr = null, dbPool = pool) {
  const inputs = buildMachineInputs(roastingFlow);
  if (inputs.length === 0) return { found: false, per_silo: [], machine_tables: [] };
  const extIso = toIsoDate(extractionStartStr);
  try {
    await ensureQcRoastingTables(dbPool);
    const perSilo = [], machineTables = [];
    for (const inp of inputs) {
      const meta = PROD_TO_QC_TABLE[inp.prodTable];
      if (!meta) continue;
      const siloMap = new Map();
      for (const r of inp.rows) {
        const sNum = parseInt(String(r['Silo Degassing'] ?? '').trim(), 10);
        const dt = toIsoDate(r.Tanggal || r.Stamp);
        if (!Number.isFinite(sNum) || !dt) continue;
        if (!siloMap.has(sNum)) siloMap.set(sNum, { silo: sNum, dates: [], minDate: dt, maxDate: dt, maxProdBatch: 0, modes: new Set() });
        const info = siloMap.get(sNum);
        if (!info.dates.includes(dt)) info.dates.push(dt);
        if (dt < info.minDate) info.minDate = dt;
        if (dt > info.maxDate) info.maxDate = dt;
        const bNum = parseInt(String(r.Batch ?? '').trim(), 10);
        if (Number.isFinite(bNum) && bNum > info.maxProdBatch) info.maxProdBatch = bNum;
        const pm = normProdMode(r['Mode Goreng']);
        if (pm) info.modes.add(pm);
      }
      const siloInfos = Array.from(siloMap.values()).sort((a, b) => a.minDate.localeCompare(b.minDate) || (a.silo - b.silo));
      if (!siloInfos.length) continue;

      const minQ = addDaysIso(siloInfos.reduce((m, x) => (x.minDate < m ? x.minDate : m), siloInfos[0].minDate), -1);
      const maxR = addDaysIso(siloInfos.reduce((m, x) => (x.maxDate > m ? x.maxDate : m), siloInfos[0].maxDate), 1);
      const maxQ = extIso && extIso > maxR ? extIso : maxR;
      const silos = siloInfos.map((x) => x.silo);
      const [cands] = await dbPool.query(
        `SELECT id, sheet_row, id_roasting, DATE_FORMAT(tanggal, '%Y-%m-%d') AS tgl_iso, DATE_FORMAT(tanggal, '%d/%m/%Y') AS tanggal,
                silo_degassing, shift, sampling_oleh, batch, foreign_matter, jenis_produk, colorette_roasting, colorette_qc,
                kadar_air, ph, brix, cup_test_wangi, cup_test_pahit, cup_test_asam, cup_test_sepat, cup_test_body,
                cup_test_bau_asing, status, keterangan, ttd
         FROM \`${meta.table}\` WHERE silo_degassing IN (${silos.map(() => '?').join(', ')}) AND tanggal BETWEEN ? AND ?
         ORDER BY tanggal ASC, silo_degassing ASC, batch ASC, id ASC`,
        [...silos, minQ, maxQ]
      );

      const machineRows = [], matchedSilos = [];
      for (const sInfo of siloInfos) {
        const hits = pickSiloQcRows(cands || [], sInfo, extIso);
        if (hits.length > 0) {
          perSilo.push(summarizeSiloGroup(meta, sInfo.silo, hits));
          machineRows.push(...hits);
          matchedSilos.push(sInfo.silo);
        }
      }
      if (machineRows.length > 0) {
        machineTables.push({ table: meta.table, machine: meta.machine, machineName: meta.machineName, silos: matchedSilos, totalRows: machineRows.length, raw_rows: machineRows });
      }
    }
    return { found: perSilo.length > 0, per_silo: perSilo, machine_tables: machineTables };
  } catch (err) {
    if (err && err.code === 'ER_NO_SUCH_TABLE') return { found: false, per_silo: [], machine_tables: [] };
    console.warn('[QC Roasting Query Warning]:', err.message);
    return { found: false, per_silo: [], machine_tables: [] };
  }
}

module.exports = { truncReal, avgReal, queryQcRoastingForTrace, pickSiloQcRows, summarizeSiloGroup };
