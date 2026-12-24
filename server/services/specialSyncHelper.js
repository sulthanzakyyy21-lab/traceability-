/**
 * specialSyncHelper.js — Smart Diff Sync + in-place update untuk UPBM, GBB, Roasting, Kemasan, Rework.
 */

const pool = require('../db');
const { ensureSheetRowColumn } = require('../db/migrations/addSheetRowColumn');
const { buildSignature } = require('./excelDeduplication');
const { deleteStaleRows, applySheetRowUpdates, applyRowUpdates } = require('./excelDiffSync');
const { parseNormalizedDate } = require('./scannerHelpers');

function buildRowKey(rowOrObj, cols, keyIndices, isObj) {
  return keyIndices.map((idx) => {
    const val = isObj ? rowOrObj[cols[idx]] : rowOrObj[idx];
    return val === null || val === undefined ? '' : String(val).trim().toLowerCase();
  }).join('||');
}

async function reconcileAndUpsertRows(tableName, cols, rawRows, rawSheetNums, {
  keyCols = [], dateColName = null, fullSheetSync = true, minSheetRow = null,
  minDate = null, allowDelete = true, hasRejectedRows = false,
} = {}) {
  if (!rawRows || rawRows.length === 0) return { inserted: 0, updated: 0, deleted: 0, total: 0 };

  const keyIndices = keyCols.map((k) => cols.indexOf(k)).filter((i) => i !== -1);
  const dateIdx = dateColName ? cols.indexOf(dateColName) : -1;

  // Deduplikasi internal (ambil kemunculan terakhir jika ada key kembar di sheet)
  const dedupMap = new Map();
  const validRows = [];
  const sheetNums = [];
  if (keyIndices.length > 0) {
    for (let i = 0; i < rawRows.length; i++) {
      dedupMap.set(buildRowKey(rawRows[i], cols, keyIndices, false), { row: rawRows[i], sr: rawSheetNums[i] });
    }
    for (const item of dedupMap.values()) { validRows.push(item.row); sheetNums.push(item.sr); }
  } else {
    validRows.push(...rawRows);
    sheetNums.push(...rawSheetNums);
  }

  let minWindowDate = null;
  let maxWindowDate = null;
  if (dateIdx !== -1) {
    for (const r of validRows) {
      const d = parseNormalizedDate(r[dateIdx]);
      if (d && d >= '2020-01-01') {
        if (!minWindowDate || d < minWindowDate) minWindowDate = d;
        if (!maxWindowDate || d > maxWindowDate) maxWindowDate = d;
      }
    }
  }
  const validNums = sheetNums.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const minValidRow = validNums.length > 0 ? Math.min(...validNums) : null;
  const maxValidRow = validNums.length > 0 ? Math.max(...validNums) : null;

  const escapedCols = cols.map((c) => `\`${c}\``).join(', ');
  let whereSql = '';
  const whereParams = [];
  if (minDate && dateColName) {
    whereSql = ` WHERE \`${dateColName}\` >= ?`;
    whereParams.push(minDate);
  } else if (!fullSheetSync && minSheetRow != null) {
    if (dateColName && minWindowDate) {
      whereSql = ` WHERE sheet_row >= ? OR (sheet_row IS NULL AND \`${dateColName}\` >= ?)`;
      whereParams.push(minSheetRow, minWindowDate);
    } else {
      whereSql = ` WHERE sheet_row >= ?`;
      whereParams.push(minSheetRow);
    }
  }

  await ensureSheetRowColumn(tableName);
  const [existingRows] = await pool.query(`SELECT id, sheet_row, ${escapedCols} FROM \`${tableName}\`${whereSql}`, whereParams);

  const sigBuckets = new Map();
  for (const er of existingRows) {
    const sig = buildSignature(er, cols);
    if (!sigBuckets.has(sig)) sigBuckets.set(sig, []);
    sigBuckets.get(sig).push(er);
  }

  const incomingKeySet = new Set(keyIndices.length > 0 ? validRows.map((r) => buildRowKey(r, cols, keyIndices, false)) : []);
  const unmatched = [], sheetRowUpdates = [];

  for (let i = 0; i < validRows.length; i++) {
    const sig = buildSignature(validRows[i], cols);
    const bucket = sigBuckets.get(sig);
    if (bucket && bucket.length > 0) {
      const matched = bucket.shift();
      if (sheetNums[i] != null && Number(matched.sheet_row) !== Number(sheetNums[i])) {
        sheetRowUpdates.push({ id: matched.id, sheetRow: sheetNums[i] });
      }
    } else {
      unmatched.push({ values: validRows[i], sheetRow: sheetNums[i] });
    }
  }

  let toDeleteIds = [];
  if (allowDelete && !hasRejectedRows && validRows.length > 0 && existingRows.length > 0) {
    const isRowInWindow = (er) => {
      const erDate = dateColName ? parseNormalizedDate(er[dateColName]) : null;
      if (fullSheetSync) {
        if (minWindowDate && maxWindowDate) {
          if (erDate) return erDate >= minWindowDate && erDate <= maxWindowDate;
          return er.sheet_row != null && minValidRow != null && maxValidRow != null && Number(er.sheet_row) >= minValidRow && Number(er.sheet_row) <= maxValidRow;
        }
        return !dateColName || (!erDate && er.sheet_row != null);
      }
      return (
        (minSheetRow != null && er.sheet_row != null && Number(er.sheet_row) >= minSheetRow) ||
        (erDate && minWindowDate && maxWindowDate && erDate >= minWindowDate && erDate <= maxWindowDate)
      );
    };

    let inWindowCount = 0;
    const candidateDeletes = [];
    for (const er of existingRows) {
      if (isRowInWindow(er)) inWindowCount++;
    }
    for (const bucket of sigBuckets.values()) {
      for (const er of bucket) {
        if (keyIndices.length > 0 && incomingKeySet.has(buildRowKey(er, cols, keyIndices, true))) continue;
        if (isRowInWindow(er)) candidateDeletes.push(er.id);
      }
    }
    if (inWindowCount === 0 || validRows.length * 10 >= inWindowCount * 7) {
      toDeleteIds = candidateDeletes;
    }
  }

  const deletedSet = new Set(toDeleteIds);
  const toUpsert = [], toUpdateRows = [];
  if (unmatched.length > 0) {
    const bySheetRow = new Map();
    for (const bucket of sigBuckets.values()) {
      for (const er of bucket) {
        if (deletedSet.has(er.id)) continue;
        const sr = Number(er.sheet_row);
        if (Number.isFinite(sr) && sr > 0) {
          if (!bySheetRow.has(sr)) bySheetRow.set(sr, []);
          bySheetRow.get(sr).push(er);
        }
      }
    }
    for (const item of unmatched) {
      const sr = Number(item.sheetRow);
      const srBucket = Number.isFinite(sr) && sr > 0 ? bySheetRow.get(sr) : null;
      if (srBucket && srBucket.length > 0) {
        const target = srBucket.shift();
        toUpdateRows.push({ id: target.id, values: item.values, sheetRow: sr });
      } else {
        toUpsert.push(item);
      }
    }
  }

  if (toUpsert.length === 0 && toUpdateRows.length === 0 && toDeleteIds.length === 0 && sheetRowUpdates.length === 0) {
    return { inserted: 0, updated: 0, deleted: 0, total: validRows.length };
  }

  const nonKeyCols = cols.filter((c) => !keyCols.includes(c));
  const updateParts = [...nonKeyCols.map((c) => `\`${c}\` = VALUES(\`${c}\`)`), '`sheet_row` = VALUES(`sheet_row`)'];
  const insertColSql = [...cols.map((c) => `\`${c}\``), '`sheet_row`'].join(', ');

  const conn = await pool.getConnection();
  let inserted = 0, updated = 0, deleted = 0;
  try {
    await conn.beginTransaction();
    deleted = await deleteStaleRows(conn, tableName, toDeleteIds);
    for (let i = 0; i < toUpsert.length; i += 400) {
      const chunk = toUpsert.slice(i, i + 400);
      const rowPh = `(${[...cols, 'sheet_row'].map(() => '?').join(', ')})`;
      const sql = `INSERT INTO \`${tableName}\` (${insertColSql}) VALUES ${chunk.map(() => rowPh).join(', ')} ON DUPLICATE KEY UPDATE ${updateParts.join(', ')}`;
      const [res] = await conn.execute(sql, chunk.flatMap((x) => [...x.values, x.sheetRow]));
      const aff = res.affectedRows || 0;
      const chunkUp = Math.max(0, aff - chunk.length);
      inserted += Math.max(0, aff - (chunkUp * 2));
      updated += Math.max(0, chunkUp);
    }
    await applySheetRowUpdates(conn, tableName, sheetRowUpdates);
    updated += await applyRowUpdates(conn, tableName, cols, toUpdateRows);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return { inserted, updated, deleted, total: validRows.length };
}

module.exports = { reconcileAndUpsertRows };
