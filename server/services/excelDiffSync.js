/**
 * excelDiffSync.js — Smart Diff Sync Google Sheets vs MySQL (< 200 baris).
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

async function computeExcelDiff(tableName, columns, rowsToProcess, rowSheetNums, { fullSheetSync = false, allowDelete = true, hasRejectedRows = false } = {}) {
  const escapedCols = columns.map((c) => `\`${c}\``).join(', ');
  const [existingRows] = await pool.query(`SELECT id, sheet_row, ${escapedCols} FROM \`${tableName}\``);

  if (!existingRows || existingRows.length === 0) {
    return { toInsert: rowsToProcess.map((values, i) => ({ values, sheetRow: rowSheetNums[i] })), toUpdateRows: [], toDeleteIds: [], sheetRowUpdates: [], dbDuplicates: 0 };
  }

  const sigBuckets = new Map();
  for (const er of existingRows) {
    const sig = buildSignature(er, columns);
    if (!sigBuckets.has(sig)) sigBuckets.set(sig, []);
    sigBuckets.get(sig).push(er);
  }

  const unmatchedInserts = [];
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
      unmatchedInserts.push({ values: rowsToProcess[i], sheetRow: rowSheetNums[i] });
    }
  }

  const toInsert = [];
  const toUpdateRows = [];
  const canDelete = fullSheetSync && allowDelete && !hasRejectedRows;
  if (fullSheetSync && !canDelete && unmatchedInserts.length > 0) {
    const unclaimedBySheetRow = new Map();
    for (const bucket of sigBuckets.values()) {
      for (const er of bucket) {
        const sr = Number(er.sheet_row);
        if (Number.isFinite(sr) && sr > 0) {
          if (!unclaimedBySheetRow.has(sr)) unclaimedBySheetRow.set(sr, []);
          unclaimedBySheetRow.get(sr).push(er);
        }
      }
    }
    for (const item of unmatchedInserts) {
      const sr = Number(item.sheetRow);
      const srBucket = Number.isFinite(sr) && sr > 0 ? unclaimedBySheetRow.get(sr) : null;
      if (srBucket && srBucket.length > 0) {
        const target = srBucket.shift();
        toUpdateRows.push({ id: target.id, values: item.values, sheetRow: sr });
        const sigKey = buildSignature(target, columns);
        const sb = sigBuckets.get(sigKey);
        if (sb) {
          const idx = sb.findIndex((r) => r.id === target.id);
          if (idx !== -1) sb.splice(idx, 1);
        }
      } else {
        toInsert.push(item);
      }
    }
  } else {
    toInsert.push(...unmatchedInserts);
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

  return { toInsert, toUpdateRows, toDeleteIds, sheetRowUpdates, dbDuplicates };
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

async function applyRowUpdates(conn, tableName, columns, updates) {
  if (!updates || updates.length === 0) return 0;
  const setClause = [...columns.map((c) => `\`${c}\` = ?`), '`sheet_row` = ?'].join(', ');
  const insCols = [...columns.map((c) => `\`${c}\``), '`sheet_row`'].join(', ');
  const ph = [...columns, 'sheet_row'].map(() => '?').join(', ');
  const dupUpd = [...columns.map((c) => `\`${c}\` = VALUES(\`${c}\`)`), '`sheet_row` = VALUES(`sheet_row`)'].join(', ');
  let updated = 0;
  for (const u of updates) {
    try {
      const [res] = await conn.execute(`UPDATE \`${tableName}\` SET ${setClause} WHERE id = ?`, [...u.values, u.sheetRow, u.id]);
      updated += res.affectedRows || 0;
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY' && err.errno !== 1062) throw err;
      await conn.execute(`INSERT INTO \`${tableName}\` (${insCols}) VALUES (${ph}) ON DUPLICATE KEY UPDATE ${dupUpd}`, [...u.values, u.sheetRow]);
      await conn.execute(`DELETE FROM \`${tableName}\` WHERE id = ?`, [u.id]);
      updated += 1;
    }
  }
  return updated;
}

module.exports = { computeExcelDiff, deleteStaleRows, applySheetRowUpdates, applyRowUpdates };
