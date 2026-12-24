const xlsx = require('xlsx');
const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { findSheetAndColMapping } = require('../utils/inspectHelper');
const { buildSignature, normalizeVal } = require('./excelDeduplication');
const { applyRowUpdates } = require('./excelDiffSync');
const { ensureSheetRowColumn } = require('../db/migrations/addSheetRowColumn');
const { parseSheetRowsWithRejections } = require('../utils/importRejectionLogger');
const { isTransferKopiTable, ensureTransferKopiTable, sanitizeTransferKopiRow } = require('../utils/transferKopiHelper');
const { isQcRoastingTable, sanitizeQcRoastingRow } = require('../utils/qcRoastingParser');
const { ensureQcRoastingTables } = require('../db/migrations/createQcRoastingTables');
const { getUploadKeyRule, buildNaturalKey } = require('../utils/uploadNaturalKeyHelper');
const { validateExcelMagicBytes } = require('../utils/excelMagic');

const PREVIEW_MAX_ROWS = 100;

function computeChangedCols(existingObj, newValues, columns) {
  const changes = [];
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    const oldNorm = normalizeVal(existingObj[col]);
    const newNorm = normalizeVal(newValues[i]);
    if (oldNorm !== newNorm) {
      const oldDisp = existingObj[col] == null || String(existingObj[col]).trim() === '' ? 'kosong' : String(existingObj[col]).trim().slice(0, 30);
      const newDisp = newValues[i] == null || String(newValues[i]).trim() === '' ? 'kosong' : String(newValues[i]).trim().slice(0, 30);
      changes.push({ col, oldVal: oldDisp, newVal: newDisp });
    }
  }
  return changes;
}

async function computeUploadDiffBySheetRow(tableName, columns, rowsToProcess, rowSheetNums) {
  await ensureSheetRowColumn(tableName);
  const escapedCols = columns.map((c) => `\`${c}\``).join(', ');
  const [existingRows] = await pool.query(`SELECT id, sheet_row, ${escapedCols} FROM \`${tableName}\``);

  if (!existingRows || existingRows.length === 0) {
    return {
      toInsert: rowsToProcess.map((values, i) => ({ values, sheetRow: rowSheetNums[i] })),
      toUpdateRows: [],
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

  const unmatched = [];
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
      unmatched.push({ values: rowsToProcess[i], sheetRow: rowSheetNums[i] });
    }
  }

  const keyRule = getUploadKeyRule(tableName);
  const unclaimedBySheetRow = new Map();
  const unclaimedByNatKey = new Map();
  for (const bucket of sigBuckets.values()) {
    for (const er of bucket) {
      if (keyRule.useSheetRow) {
        const sr = Number(er.sheet_row);
        if (Number.isFinite(sr) && sr > 0) {
          if (!unclaimedBySheetRow.has(sr)) unclaimedBySheetRow.set(sr, []);
          unclaimedBySheetRow.get(sr).push(er);
        }
      }
      const nk = buildNaturalKey(er, columns, keyRule, true);
      if (nk) {
        if (!unclaimedByNatKey.has(nk)) unclaimedByNatKey.set(nk, []);
        unclaimedByNatKey.get(nk).push(er);
      }
    }
  }

  const claimedIds = new Set();
  const pickUnclaimed = (arr) => {
    while (arr && arr.length > 0) {
      const cand = arr.shift();
      if (!claimedIds.has(cand.id)) { claimedIds.add(cand.id); return cand; }
    }
    return null;
  };

  const toInsert = [];
  const toUpdateRows = [];
  for (const item of unmatched) {
    const sr = Number(item.sheetRow);
    let target = (keyRule.useSheetRow && Number.isFinite(sr) && sr > 0) ? pickUnclaimed(unclaimedBySheetRow.get(sr)) : null;
    if (!target) {
      const nk = buildNaturalKey(item.values, columns, keyRule, false);
      if (nk) target = pickUnclaimed(unclaimedByNatKey.get(nk));
    }
    if (target) {
      const changedCols = computeChangedCols(target, item.values, columns);
      toUpdateRows.push({ id: target.id, values: item.values, sheetRow: sr || target.sheet_row || null, changedCols });
    } else {
      toInsert.push(item);
    }
  }

  return { toInsert, toUpdateRows, sheetRowUpdates, dbDuplicates };
}

async function applyInPlaceUpdates(conn, tableName, columns, toUpdateRows) {
  return applyRowUpdates(conn, tableName, columns, toUpdateRows);
}

function buildRowPreviewObject(item, columns, previewCols, status) {
  const obj = { _status: status, _sheetRow: item.sheetRow || null };
  for (const col of previewCols) {
    const idx = columns.indexOf(col);
    const v = idx !== -1 ? item.values[idx] : null;
    obj[col] = v !== null && v !== undefined && String(v).trim() !== '' ? String(v) : '—';
  }
  if (status === 'update' && Array.isArray(item.changedCols) && item.changedCols.length > 0) {
    obj._changedCols = item.changedCols.map((c) => c.col);
    obj._changesText = item.changedCols.slice(0, 3).map((c) => `${c.col}: ${c.oldVal} → ${c.newVal}`).join(' · ')
      + (item.changedCols.length > 3 ? ` (+${item.changedCols.length - 3} kolom)` : '');
  }
  return obj;
}

async function buildInspectUploadDiff(tableName, buffer, baseInspect, helpers) {
  const columns = TABLE_COLUMNS_MAP[tableName];
  if (!columns || !baseInspect?.detected) return null;

  const workbook = validateExcelMagicBytes(buffer)
    ? xlsx.read(buffer, { type: 'buffer', cellDates: true, cellNF: true, cellText: true })
    : xlsx.read(buffer.toString('utf8').replace(/^\uFEFF/, ''), { type: 'string', raw: true });
  const { sheet, headerRow, colMapping } = findSheetAndColMapping(workbook, tableName, columns, baseInspect.sheetName || null);
  if (!sheet || !sheet['!ref']) return null;
  const range = xlsx.utils.decode_range(sheet['!ref']);
  if (range.e.r <= headerRow) return null;
  if (isTransferKopiTable(tableName)) await ensureTransferKopiTable(tableName);
  if (isQcRoastingTable(tableName)) await ensureQcRoastingTables();
  const { incomingRows, sheetRowNumbers } = parseSheetRowsWithRejections(sheet, columns, colMapping, headerRow + 1, range.e.r, {
    xlsx, isPacking: tableName.startsWith('packing_'), isExtraction: tableName.startsWith('extraction_'),
    isEvap: tableName.startsWith('evaporation_'), isFgwDistribusi: tableName === 'fgw_distribusi',
    isFgwIncomingKemas: tableName === 'fgw_incoming_kemas', isTransferKopi: isTransferKopiTable(tableName), isQcRoasting: isQcRoastingTable(tableName), isPa: tableName.startsWith('pa_'),
    sanitizePackingRow: helpers.sanitizePackingRow, sanitizeFgwDistribusiRow: helpers.sanitizeFgwDistribusiRow,
    sanitizeFgwIncomingKemasRow: helpers.sanitizeFgwIncomingKemasRow, sanitizeTransferKopiRow, sanitizeQcRoastingRow, excelCellToString: helpers.excelCellToString,
  });
  const seen = new Set(), rowsToProcess = [], rowSheetNums = [], isQcRoast = isQcRoastingTable(tableName);
  let inBatchDuplicates = 0;
  for (let i = 0; i < incomingRows.length; i++) {
    const sig = buildSignature(incomingRows[i], columns);
    if (seen.has(sig)) inBatchDuplicates++;
    else { seen.add(sig); rowsToProcess.push(incomingRows[i]); rowSheetNums.push((isQcRoast && !incomingRows[i][0]) ? null : sheetRowNumbers[i]); }
  }

  const diff = await computeUploadDiffBySheetRow(tableName, columns, rowsToProcess, rowSheetNums);
  const previewCols = columns.slice(0, 7);

  const allChanges = [
    ...diff.toInsert.map((item) => ({ item, status: 'new' })),
    ...diff.toUpdateRows.map((item) => ({ item, status: 'update' })),
  ].sort((a, b) => Number(b.item.sheetRow || 0) - Number(a.item.sheetRow || 0));
  const previewChanges = allChanges.slice(0, PREVIEW_MAX_ROWS).map((x) => buildRowPreviewObject(x.item, columns, previewCols, x.status));
  return {
    newCount: diff.toInsert.length, updatedCount: diff.toUpdateRows.length,
    unchangedCount: inBatchDuplicates + diff.dbDuplicates, totalChangesCount: allChanges.length,
    previewLimit: PREVIEW_MAX_ROWS, previewColumns: previewCols, previewChanges,
  };
}

const { sanitizeFgwDistribusiRow, sanitizeFgwIncomingKemasRow } = require('../utils/distribusiImportHelper');

async function inspectExcelWithDiff(buffer, pic, tower, helpers) {
  const inspected = helpers.inspectExcelWorkbook(buffer, pic, tower, helpers.fileName || '', helpers.overrideTable || null);
  if (!inspected?.detected || !inspected.table) return inspected;
  try {
    const diff = await buildInspectUploadDiff(inspected.table, buffer, inspected, {
      sanitizePackingRow: helpers.sanitizePackingRow, sanitizeFgwDistribusiRow, sanitizeFgwIncomingKemasRow, excelCellToString: helpers.excelCellToString,
    });
    if (diff) inspected.uploadDiff = diff;
  } catch (err) { console.warn('[InspectDiff] Gagal menghitung diff DB:', err.message); }
  return inspected;
}

module.exports = { computeUploadDiffBySheetRow, applyInPlaceUpdates, buildInspectUploadDiff, inspectExcelWithDiff };
