/**
 * uploadTowerDetector.js — Deteksi akurat Tower 1/2 dari prefix Batch (A/B) pada isi file
 * serta daftar tabel kembar (sibling) untuk override target upload manual.
 */

const ROAST_PROD_GROUP = ['roasting_probat', 'roasting_scolari_1', 'roasting_scolari_2'];
const ROAST_QC_GROUP = ['qc_roasting_probat', 'qc_roasting_scolari_1', 'qc_roasting_scolari_2'];

function getTwinPair(tableKey) {
  if (!tableKey || tableKey.startsWith('transfer_kopi_')) return null;
  if (/_t[12]$/.test(tableKey)) {
    const base = tableKey.slice(0, -1);
    return { t1: `${base}1`, t2: `${base}2` };
  }
  if (/_tower_[12]$/.test(tableKey)) {
    const base = tableKey.slice(0, -1);
    return { t1: `${base}1`, t2: `${base}2` };
  }
  return null;
}

function resolveTwinTableByContent(tableKey, sheet, headerRow, rawHeaders, xlsx, TABLE_METADATA) {
  const pair = getTwinPair(tableKey);
  if (!pair || !TABLE_METADATA[pair.t1] || !TABLE_METADATA[pair.t2]) return null;
  if (!sheet || !sheet['!ref'] || !Array.isArray(rawHeaders)) return null;

  const batchColOffsets = [];
  rawHeaders.forEach((h, idx) => {
    const low = String(h || '').toLowerCase().trim();
    if (low === 'batch' || low === 'no batch' || low === 'no. batch' || low === 'batch finished good' || low === 'batch fg') {
      batchColOffsets.push(idx);
    }
  });
  if (batchColOffsets.length === 0) return null;

  const range = xlsx.utils.decode_range(sheet['!ref']);
  let countA = 0, countB = 0, inspected = 0;
  for (let R = headerRow + 1; R <= range.e.r && inspected < 60; R++) {
    for (const off of batchColOffsets) {
      const cell = sheet[xlsx.utils.encode_cell({ r: R, c: range.s.c + off })];
      const txt = cell && cell.v != null ? String(cell.v).trim().toUpperCase() : '';
      if (!txt) continue;
      if (/^A\s*\d{1,5}/.test(txt)) { countA++; inspected++; }
      else if (/^B\s*\d{1,5}/.test(txt)) { countB++; inspected++; }
    }
  }

  if (countA > 0 && (countB === 0 || (countA >= 3 && countA >= countB * 2))) return pair.t1;
  if (countB > 0 && (countA === 0 || (countB >= 3 && countB >= countA * 2))) return pair.t2;
  return null;
}

function getSiblingTables(tableKey, TABLE_METADATA) {
  let keys = [];
  if (ROAST_QC_GROUP.includes(tableKey)) keys = ROAST_QC_GROUP;
  else if (ROAST_PROD_GROUP.includes(tableKey)) keys = ROAST_PROD_GROUP;
  else if (tableKey === 'transfer_kopi_t1' || tableKey === 'transfer_kopi_t2') keys = ['transfer_kopi_t1', 'transfer_kopi_t2'];
  else {
    const pair = getTwinPair(tableKey);
    if (pair) keys = [pair.t1, pair.t2];
  }
  return keys
    .filter((k) => Boolean(TABLE_METADATA[k]))
    .map((k) => ({ key: k, label: TABLE_METADATA[k].label || k }));
}

module.exports = { resolveTwinTableByContent, getSiblingTables };
