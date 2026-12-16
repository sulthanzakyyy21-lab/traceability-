const SILO_CELL_COLS = [
  'SiloCell 1', 'SiloCell 2', 'SiloCell 3', 'SiloCell 4',
  'SiloCell 5', 'SiloCell 6', 'SiloCell 7', 'SiloCell 8',
];
const MAX_CYCLE_GAP_MS = 4 * 3600 * 1000;

function toIsoDate(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : null;
}

function toHms(val) {
  if (!val) return null;
  const m = String(val).trim().match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}:${(m[3] || '00').padStart(2, '0')}` : null;
}

function parseLocalTs(dateVal, timeVal) {
  const iso = toIsoDate(dateVal);
  if (!iso) return null;
  const [y, mo, d] = iso.split('-').map(Number);
  const [h, mi, s] = (toHms(timeVal) || toHms(dateVal) || '00:00:00').split(':').map(Number);
  const ts = new Date(y, mo - 1, d, h, mi, s).getTime();
  return isNaN(ts) ? null : ts;
}

function normalizeBeanCodes(rawVal) {
  if (!rawVal) return [];
  const codes = new Set();
  let lastDigits = '';
  for (const tok of String(rawVal).split(/[,&+;/]+/).map((s) => s.trim()).filter(Boolean)) {
    const clean = tok.replace(/\s+/g, '').toUpperCase();
    if (!clean || clean === '-' || clean === 'N/A') continue;
    const m = clean.match(/^0*(\d+)([A-Z]+)$/);
    if (m) {
      lastDigits = m[1];
      codes.add(m[1] + m[2]);
    } else if (/^[A-Z]{2,}$/.test(clean) && lastDigits) {
      codes.add(lastDigits + clean);
    } else {
      codes.add(clean.replace(/^0+/, ''));
    }
  }
  return Array.from(codes).filter(Boolean);
}

function extractRoastingCellSegments(roastRows) {
  if (!Array.isArray(roastRows) || roastRows.length === 0) return [];
  const segments = [];
  const activeByCell = new Map();
  for (const row of roastRows) {
    const ts = parseLocalTs(row.Stamp || row.Tanggal, row.Stamp);
    const beans = normalizeBeanCodes(row['Jenis Kopi Mentah']);
    const presentCells = new Set();
    SILO_CELL_COLS.forEach((col, idx) => {
      const v = parseFloat(String(row[col] || '').replace(',', '.'));
      if (!isNaN(v) && v > 0) presentCells.add(idx + 1);
    });
    for (const cellNum of activeByCell.keys()) {
      if (!presentCells.has(cellNum)) activeByCell.delete(cellNum);
    }
    for (const cellNum of presentCells) {
      let seg = activeByCell.get(cellNum);
      if (!seg) {
        seg = { cell: cellNum, startTs: ts, endTs: ts, beans: new Set(), count: 0 };
        activeByCell.set(cellNum, seg);
        segments.push(seg);
      }
      if (ts !== null) {
        if (seg.startTs === null || ts < seg.startTs) seg.startTs = ts;
        if (seg.endTs === null || ts > seg.endTs) seg.endTs = ts;
      }
      beans.forEach((b) => seg.beans.add(b));
      seg.count++;
    }
  }
  return segments;
}

function groupUpbmFillingCycles(upbmRows) {
  if (!Array.isArray(upbmRows) || upbmRows.length === 0) return new Map();
  const byCell = new Map();
  for (const row of upbmRows) {
    const cell = parseInt(row.silo_cell, 10);
    if (isNaN(cell) || cell <= 0) continue;
    const startTs = parseLocalTs(row.tanggal_inload || row.stamp_waktu, row.jam_mulai || row.jam_selesai || row.stamp_waktu);
    const endTs = parseLocalTs(row.tanggal_inload || row.stamp_waktu, row.jam_selesai || row.jam_mulai || row.stamp_waktu) || startTs;
    if (startTs === null) continue;
    const beans = normalizeBeanCodes(row.jenis_kopi);
    if (!byCell.has(cell)) byCell.set(cell, []);
    byCell.get(cell).push({ row, startTs, endTs, beans, beanKey: beans.join(',') });
  }
  const cyclesByCell = new Map();
  for (const [cell, items] of byCell.entries()) {
    items.sort((a, b) => (a.startTs - b.startTs) || ((a.row.sheet_row || a.row.id || 0) - (b.row.sheet_row || b.row.id || 0)));
    const cycles = [];
    let current = null;
    for (const item of items) {
      const prev = current ? current.items[current.items.length - 1] : null;
      const split = !current
        || (prev && Number(prev.row.saldo_in) > 0)
        || (prev && prev.beanKey && item.beanKey && prev.beanKey !== item.beanKey)
        || (prev && (item.startTs - prev.startTs) > MAX_CYCLE_GAP_MS);
      if (split) {
        current = {
          key: `${cell}:${item.startTs}:${item.row.sheet_row || item.row.id || cycles.length}`,
          cell, startTs: item.startTs, endTs: item.endTs, beans: new Set(item.beans), items: [item],
        };
        cycles.push(current);
      } else {
        current.items.push(item);
        if (item.endTs > current.endTs) current.endTs = item.endTs;
        item.beans.forEach((b) => current.beans.add(b));
      }
    }
    cyclesByCell.set(cell, cycles);
  }
  return cyclesByCell;
}

function selectUpbmCyclesForRoasting(roastRows, upbmCandidates) {
  const segments = extractRoastingCellSegments(roastRows);
  if (segments.length === 0 || !Array.isArray(upbmCandidates) || upbmCandidates.length === 0) return [];
  const cyclesByCell = groupUpbmFillingCycles(upbmCandidates);
  const pickedKeys = new Set();
  const selectedRows = [];
  for (const seg of segments) {
    if (seg.startTs === null) continue;
    const priorCycles = (cyclesByCell.get(seg.cell) || []).filter((c) => c.startTs <= seg.startTs);
    if (priorCycles.length === 0) continue;
    let matched = null;
    for (let i = priorCycles.length - 1; i >= 0; i--) {
      const c = priorCycles[i];
      if (seg.beans.size === 0) { matched = c; break; }
      if (c.beans.size === 0) continue;
      if ([...c.beans].some((b) => seg.beans.has(b))) matched = c;
      break;
    }
    if (matched && !pickedKeys.has(matched.key)) {
      pickedKeys.add(matched.key);
      matched.items.forEach((it) => selectedRows.push(it.row));
    }
  }
  return selectedRows;
}

function formatUpbmInloadTime(psRows) {
  if (!Array.isArray(psRows) || psRows.length === 0) return null;
  const formatDmy = (iso) => {
    const p = String(iso || '').split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
  };
  const byDate = {};
  psRows.forEach((r) => {
    const d = toIsoDate(r.tanggal_inload);
    if (d) (byDate[d] ||= []).push(r);
  });
  return Object.keys(byDate).sort().map((d) => {
    const dRows = byDate[d];
    const f = dRows[0], l = dRows[dRows.length - 1];
    const jAwal = String(toHms(f.jam_mulai || f.stamp_waktu) || '').slice(0, 5);
    const jAkhir = String(toHms(l.jam_selesai || l.jam_mulai || l.stamp_waktu) || '').slice(0, 5);
    return `${formatDmy(d)} ${f.shift || ''} ${jAwal} - ${formatDmy(d)} ${l.shift || ''} ${jAkhir}`.replace(/\s+/g, ' ').trim();
  }).join(' & ') || null;
}

module.exports = {
  toIsoDate, parseLocalTs, normalizeBeanCodes, extractRoastingCellSegments,
  groupUpbmFillingCycles, selectUpbmCyclesForRoasting, formatUpbmInloadTime,
};
