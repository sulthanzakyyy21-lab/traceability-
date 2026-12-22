/**
 * Extract normalized raw coffee bean family codes from `Jenis Kopi Mentah`.
 * Examples:
 *  - "019 VP" -> ["19"]
 *  - "019 VO & 019 VP" -> ["19"]
 *  - "019 VO & VP" -> ["19"]
 *  - "018 IN" / "18 LT" -> ["18"]
 *  - "06 BY" -> ["6"]
 */
function extractBeanTypeCodes(rawVal) {
  const clean = String(rawVal || '').trim().toUpperCase();
  if (!clean || clean === '-' || clean === 'N/A') return [];

  const numMatches = clean.match(/\d+/g);
  if (numMatches && numMatches.length > 0) {
    const normalized = numMatches.map((n) => String(parseInt(n, 10)));
    return [...new Set(normalized)];
  }
  return [clean];
}

/**
 * Filter roasting rows so only rows matching the single dominant raw coffee
 * bean type (`Jenis Kopi Mentah`) are kept for a traced batch.
 * Rows with empty/blank `Jenis Kopi Mentah` are preserved so valid operator
 * rows with missing text are not accidentally dropped.
 */
function filterConsistentBeanType(rows) {
  if (!Array.isArray(rows) || rows.length <= 1) return rows || [];

  const codeCounts = new Map();
  for (const row of rows) {
    const codes = extractBeanTypeCodes(row['Jenis Kopi Mentah']);
    if (codes.length === 1) {
      codeCounts.set(codes[0], (codeCounts.get(codes[0]) || 0) + 1);
    }
  }

  if (codeCounts.size <= 1) return rows;

  let dominantCode = null;
  let maxCount = -1;
  for (const [code, count] of codeCounts.entries()) {
    if (count > maxCount) {
      maxCount = count;
      dominantCode = code;
    }
  }

  if (!dominantCode) return rows;

  const filtered = rows.filter((row) => {
    const codes = extractBeanTypeCodes(row['Jenis Kopi Mentah']);
    if (codes.length === 0) return true;
    return codes.every((c) => c === dominantCode);
  });

  return filtered.length > 0 ? filtered : rows;
}

function extractSiloKey(row) {
  const m = String(row['Silo Degassing'] ?? '').match(/\d+/);
  return m ? String(parseInt(m[0], 10)) : String(row['Silo Degassing'] ?? '').trim();
}

function parseStampMs(row) {
  const ts = row.Stamp ? new Date(String(row.Stamp).replace(' ', 'T')).getTime() : NaN;
  return Number.isFinite(ts) ? ts : 0;
}

/**
 * Group chronologically ordered rows into contiguous runs per (siloKey, beanFamily).
 */
function buildSiloBeanRuns(rows, meta = {}) {
  const runs = [];
  for (const row of (rows || [])) {
    const siloKey = extractSiloKey(row);
    const codes = extractBeanTypeCodes(row['Jenis Kopi Mentah']);
    const beanKey = codes.length === 1 ? codes[0] : (codes.length > 1 ? codes.join('+') : '');
    const ts = parseStampMs(row);
    const prev = runs[runs.length - 1];
    if (!prev || prev.siloKey !== siloKey || (beanKey && prev.beanKey && prev.beanKey !== beanKey)) {
      runs.push({ ...meta, siloKey, beanKey, codes, firstTs: ts, lastTs: ts, rows: [row] });
    } else {
      prev.rows.push(row);
      if (ts > prev.lastTs) prev.lastTs = ts;
      if (!prev.beanKey && beanKey) { prev.beanKey = beanKey; prev.codes = codes; }
    }
  }
  return runs;
}

function selectLatestSiloCycles(rows) {
  if (!Array.isArray(rows) || rows.length <= 1) return rows || [];
  const runs = [];
  for (const row of rows) {
    const siloKey = extractSiloKey(row);
    const prevRun = runs[runs.length - 1];
    if (!prevRun || prevRun.siloKey !== siloKey) runs.push({ siloKey, rows: [row] });
    else prevRun.rows.push(row);
  }
  const latestIdx = new Map();
  runs.forEach((run, idx) => latestIdx.set(run.siloKey, idx));
  const keep = new Set(latestIdx.values());
  const kept = [];
  runs.forEach((run, idx) => { if (keep.has(idx)) kept.push(...run.rows); });
  return kept.length > 0 ? kept : rows;
}

/**
 * Cross-machine per-silo selection:
 * 1) Checks all 3 roasters in 48h window first; falls back to 96h only for missing silos.
 * 2) Picks the most recent cycle per silo across machines while maintaining consistent bean type.
 * 3) Supports single-roaster and multi-roaster batches (returns grouped `machineTables`).
 */
function selectBestRoastingMachines(siloNumbers, machineCandidates) {
  const targetSilos = [...new Set((siloNumbers || []).map((n) => String(parseInt(n, 10))))];
  const runs48 = [];
  const runs96 = [];
  for (const mc of (machineCandidates || [])) {
    const meta = { table: mc.name, machine: mc.machine, machineName: mc.machineName };
    runs48.push(...buildSiloBeanRuns(mc.rows48, meta));
    runs96.push(...buildSiloBeanRuns(mc.rows96, meta));
  }

  const poolRuns = [];
  for (const s of targetSilos) {
    const r48 = runs48.filter((r) => r.siloKey === s);
    poolRuns.push(...(r48.length > 0 ? r48 : runs96.filter((r) => r.siloKey === s)));
  }
  if (poolRuns.length === 0) return { combinedRows: [], machineTables: [] };

  const beanScore = new Map();
  for (const r of poolRuns) {
    if (r.codes.length === 1) {
      beanScore.set(r.codes[0], (beanScore.get(r.codes[0]) || 0) + r.rows.length);
    }
  }
  let dominantBean = null, maxScore = -1;
  for (const [b, sc] of beanScore.entries()) {
    if (sc > maxScore) { maxScore = sc; dominantBean = b; }
  }

  const chosenRuns = [];
  for (const s of targetSilos) {
    const cands = poolRuns.filter((r) => r.siloKey === s);
    if (cands.length === 0) continue;
    const sameBean = dominantBean
      ? cands.filter((r) => r.codes.length === 0 || r.codes.every((c) => c === dominantBean))
      : cands;
    const active = sameBean.length > 0 ? sameBean : cands;
    active.sort((a, b) => b.lastTs - a.lastTs);
    chosenRuns.push(active[0]);
  }

  const byTable = new Map();
  for (const r of chosenRuns) {
    if (!byTable.has(r.table)) {
      byTable.set(r.table, { table: r.table, machine: r.machine, machine_name: r.machineName, silos: [], rows: [], firstTs: r.firstTs });
    }
    const entry = byTable.get(r.table);
    if (!entry.silos.includes(Number(r.siloKey))) entry.silos.push(Number(r.siloKey));
    entry.rows.push(...r.rows);
    if (r.firstTs < entry.firstTs) entry.firstTs = r.firstTs;
  }

  const machineTables = [...byTable.values()]
    .sort((a, b) => a.firstTs - b.firstTs)
    .map((m) => {
      m.rows.sort((a, b) => parseStampMs(a) - parseStampMs(b));
      m.silos.sort((a, b) => a - b);
      return { table: m.table, machine: m.machine, machine_name: m.machine_name, silos: m.silos, raw_rows: m.rows };
    });

  const combinedRows = machineTables.flatMap((m) => m.raw_rows).sort((a, b) => parseStampMs(a) - parseStampMs(b));
  return { combinedRows, machineTables };
}

module.exports = {
  extractBeanTypeCodes,
  filterConsistentBeanType,
  selectLatestSiloCycles,
  selectBestRoastingMachines,
};
