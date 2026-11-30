/**
 * excelDiffSync.js
 * Rekonsiliasi cerdas (Smart Diff Sync) antara Google Sheets penuh vs MySQL:
 * - Memperbarui sheet_row agar nomor baris Data Explorer identik dengan Google Sheets.
 * - Menghapus baris usang yang diedit/dihapus di Sheet (hanya dalam rentang tanggal Sheet & dengan guard anti-data-loss).
 * Standar SJA-PRAS v1.0: < 200 baris.
 */

const pool = require('../db');
const { buildSignature } = require('./excelDeduplication');
const { parseNormalizedDate } = require('./scannerHelpers');

function findDateColIndices(columns) {
  const idxs = [];
  columns.forEach((c, i) => {
    const l = c.toLowerCase().trim();
    if (/^(tanggal|tgl|stamp|date)/.test(l) || l.includes('tanggal')) idxs.push(i);
  });
  return idxs;
}

function extractRowDate(rowOrObj, columns, dateIndices, isObj) {
  for (const i of dateIndices) {
    const raw = isObj ? rowOrObj[columns[i]] : rowOrObj[i];
    const norm = parseNormalizedDate(raw);
    if (norm && norm >= '2020-01-01' && norm <= '2035-12-31') return norm;
  }
  return null;
}

async function computeExcelDiff(
  tableName,
  columns,
  rowsToProcess,
  rowSheetNums,
  { fullSheetSync = false, allowDelete = true, hasRejectedRows = false } = {}
) {
  const escapedCols = columns.map((c) => `\`${c}\``).join(', ');
  const [existingRows] = await pool.query(`SELECT id, sheet_row, ${escapedCols} FROM \`${tableName}\``);

  if (!existingRows || existingRows.length === 0) {
    return {
      toInsert: rowsToProcess.map((values, i) => ({ values, sheetRow: rowSheetNums[i] })),
      toDeleteIds: [],
      sheetRowUpdates: [],
      dbDuplicates: 0,
    };
  }

  const sigBuckets = new Map();
  for (const er of existingRows) {
    const sig = buildSignature(er, columns);
    if (!sigBuckets.has(sig)) sigBuckets.set(sig, []);
    sigBuckets.get(sig).push(er);
  }

  const toInsert = [];
  const sheetRowUpdates = [];
  let dbDuplicates = 0;

  for (let i = 0; i < rowsToProcess.length; i++) {
    const sig = buildSignature(rowsToProcess[i], columns);
    const bucket = sigBuckets.get(sig);
    if (bucket && bucket.length > 0) {
      const matched = bucket.shift();
      dbDuplicates++;
      if (rowSheetNums[i] != null && Number(matched.sheet_row) !== Number(rowSheetNums[i])) {
        sheetRowUpdates.push({ id: matched.id, sheetRow: rowSheetNums[i] });
      }
    } else {
      toInsert.push({ values: rowsToProcess[i], sheetRow: rowSheetNums[i] });
    }
  }

  let toDeleteIds = [];
  if (fullSheetSync && allowDelete && !hasRejectedRows && rowsToProcess.length > 0) {
    const dateIndices = findDateColIndices(columns);
    let minSheetDate = null;
    let maxSheetDate = null;
    for (const r of rowsToProcess) {
      const d = extractRowDate(r, columns, dateIndices, false);
      if (d) {
        if (!minSheetDate || d < minSheetDate) minSheetDate = d;
        if (!maxSheetDate || d > maxSheetDate) maxSheetDate = d;
      }
    }

    const validSheetNums = (rowSheetNums || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const minSheetRow = validSheetNums.length > 0 ? Math.min(...validSheetNums) : null;
    const maxSheetRow = validSheetNums.length > 0 ? Math.max(...validSheetNums) : null;

    if (minSheetDate && maxSheetDate) {
      const isInWindow = (er) => {
        const erDate = extractRowDate(er, columns, dateIndices, true);
        if (erDate) return erDate >= minSheetDate && erDate <= maxSheetDate;
        return (
          er.sheet_row != null &&
          minSheetRow != null &&
          maxSheetRow != null &&
          Number(er.sheet_row) >= minSheetRow &&
          Number(er.sheet_row) <= maxSheetRow
        );
      };

      let inWindowCount = 0;
      for (const er of existingRows) {
        if (isInWindow(er)) inWindowCount++;
      }

      const candidateDeletes = [];
      for (const bucket of sigBuckets.values()) {
        for (const er of bucket) {
          if (isInWindow(er)) candidateDeletes.push(er.id);
        }
      }

      if (inWindowCount === 0 || rowsToProcess.length * 10 >= inWindowCount * 7) {
        toDeleteIds = candidateDeletes;
      }
    }
  }

  return { toInsert, toDeleteIds, sheetRowUpdates, dbDuplicates };
}

async function deleteStaleRows(conn, tableName, toDeleteIds) {
  if (!toDeleteIds || toDeleteIds.length === 0) return 0;
  let deleted = 0;
  for (let i = 0; i < toDeleteIds.length; i += 500) {
    const chunk = toDeleteIds.slice(i, i + 500);
    const ph = chunk.map(() => '?').join(', ');
    const [res] = await conn.execute(`DELETE FROM \`${tableName}\` WHERE id IN (${ph})`, chunk);
    deleted += res.affectedRows || 0;
  }
  return deleted;
}

async function applySheetRowUpdates(conn, tableName, updates) {
  if (!updates || updates.length === 0) return;
  for (let i = 0; i < updates.length; i += 400) {
    const chunk = updates.slice(i, i + 400);
    const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
    const idsPh = chunk.map(() => '?').join(', ');
    const params = [...chunk.flatMap((u) => [u.id, u.sheetRow]), ...chunk.map((u) => u.id)];
    await conn.execute(`UPDATE \`${tableName}\` SET \`sheet_row\` = CASE id ${cases} END WHERE id IN (${idsPh})`, params);
  }
}

module.exports = { computeExcelDiff, deleteStaleRows, applySheetRowUpdates };
