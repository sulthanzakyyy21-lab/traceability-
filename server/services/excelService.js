const xlsx = require('xlsx');
const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { excelValueToString, findSheetAndColMapping, inspectExcelWorkbook } = require('../utils/inspectHelper');
const { buildSignature } = require('./excelDeduplication');
const { computeExcelDiff, deleteStaleRows, applySheetRowUpdates, applyRowUpdates } = require('./excelDiffSync');
const { computeUploadDiffBySheetRow, applyInPlaceUpdates } = require('./excelUploadDiffService');
const { ensureSheetRowColumn } = require('../db/migrations/addSheetRowColumn');
const { parseSheetRowsWithRejections } = require('../utils/importRejectionLogger');
const { syncAndScanExcelTable } = require('./syncScannerBridge');
const { sanitizeFgwDistribusiRow, sanitizeFgwIncomingKemasRow } = require('../utils/distribusiImportHelper');
const { isTransferKopiTable, ensureTransferKopiTable, sanitizeTransferKopiRow } = require('../utils/transferKopiHelper');
const { isQcRoastingTable, sanitizeQcRoastingRow } = require('../utils/qcRoastingParser');
const { ensureQcRoastingTables } = require('../db/migrations/createQcRoastingTables');
const { validateExcelMagicBytes } = require('../utils/excelMagic');

function sanitizePackingRow(rowVals) {
  const pb = parseInt(rowVals[6]);
  if (isNaN(pb) && !rowVals[8] && !rowVals[3]) return null;
  rowVals[6] = !isNaN(pb) ? pb : null;
  rowVals[7] = rowVals[7] && !isNaN(parseInt(rowVals[7])) ? parseInt(rowVals[7]) : null;
  for (let c = 9; c <= 11; c++) { const p = parseFloat(String(rowVals[c]).replace(',', '.')); rowVals[c] = !isNaN(p) ? Math.round(p) : 0; }
  for (let c = 12; c <= 16; c++) { const p = parseFloat(String(rowVals[c]).replace(',', '.')); rowVals[c] = !isNaN(p) ? p : 0; }
  for (let c = 18; c <= 21; c++) { const p = rowVals[c] != null ? parseFloat(String(rowVals[c]).replace(',', '.').replace(/[^0-9.-]/g, '')) : NaN; rowVals[c] = !isNaN(p) ? p : null; }
  const lpk = rowVals[22] != null ? parseFloat(String(rowVals[22]).replace(',', '.').replace(/[^0-9.-]/g, '')) : NaN;
  rowVals[22] = !isNaN(lpk) ? Math.round(lpk) : null;
  return rowVals;
}

function excelCellToString(cell) {
  if (!cell) return null;
  const w = (cell.w && typeof cell.w === 'string') ? cell.w.trim() : '';
  if (w === '1/0/00' || w === '0/0/00' || w.includes('/00/') || w.startsWith('0000-00-00')) return null;
  if (w && /^\d{1,2}:\d{2}(:\d{2})?$/.test(w)) {
    const tp = w.split(':');
    return `${tp[0].padStart(2, '0')}:${tp[1].padStart(2, '0')}:${(tp[2] || '00').padStart(2, '0')}`;
  }
  if (cell.v instanceof Date) return excelValueToString(cell.v);
  if (w) {
    const parsed = excelValueToString(w);
    if (parsed) return parsed;
  }
  return excelValueToString(cell.v);
}

async function bulkInsertExcelData(tableName, bufferOrWorkbook, customSheetName, options = {}) {
  const columns = TABLE_COLUMNS_MAP[tableName];
  const fullSheetSync = Boolean(options && options.fullSheetSync);
  const workbook = bufferOrWorkbook && bufferOrWorkbook.SheetNames
    ? bufferOrWorkbook
    : (validateExcelMagicBytes(bufferOrWorkbook)
      ? xlsx.read(bufferOrWorkbook, { type: 'buffer', cellDates: true, cellNF: true, cellText: true })
      : xlsx.read(bufferOrWorkbook.toString('utf8').replace(/^\uFEFF/, ''), { type: 'string', raw: true }));
  const { sheet, headerRow, colMapping } = findSheetAndColMapping(workbook, tableName, columns, customSheetName);

  if (!sheet || !sheet['!ref']) return { imported: 0, duplicates: 0, message: 'Sheet atau kolom tabel tidak ditemukan dalam file.' };
  const range = xlsx.utils.decode_range(sheet['!ref']);
  if (range.e.r <= headerRow) return { imported: 0, duplicates: 0, message: 'File hanya memiliki baris header tanpa data.' };

  if (isTransferKopiTable(tableName)) await ensureTransferKopiTable(tableName);
  if (isQcRoastingTable(tableName)) await ensureQcRoastingTables();
  await ensureSheetRowColumn(tableName);

  const isPacking = tableName.startsWith('packing_');
  const isExtraction = tableName.startsWith('extraction_');
  const isEvap = tableName.startsWith('evaporation_');
  const isFgwDistribusi = tableName === 'fgw_distribusi';
  const isFgwIncomingKemas = tableName === 'fgw_incoming_kemas';
  const isTransferKopi = isTransferKopiTable(tableName);
  const isQcRoasting = isQcRoastingTable(tableName);
  const isPa = tableName.startsWith('pa_');

  const { incomingRows, sheetRowNumbers, rejectedRows } = parseSheetRowsWithRejections(
    sheet, columns, colMapping, headerRow + 1, range.e.r,
    { xlsx, isPacking, isExtraction, isEvap, isFgwDistribusi, isFgwIncomingKemas, isTransferKopi, isQcRoasting, isPa, sanitizePackingRow, sanitizeFgwDistribusiRow, sanitizeFgwIncomingKemasRow, sanitizeTransferKopiRow, sanitizeQcRoastingRow, excelCellToString }
  );

  if (incomingRows.length === 0) {
    await syncAndScanExcelTable(tableName, workbook, rejectedRows);
    return { imported: 0, duplicates: 0, rejected: rejectedRows.length, table: tableName, message: 'Tidak ada baris data valid dari spreadsheet. Database aman dan tidak diubah.' };
  }

  const seen = new Set();
  const rowsToProcess = [], rowSheetNums = [];
  let inBatchDuplicates = 0;
  for (let i = 0; i < incomingRows.length; i++) {
    const sig = buildSignature(incomingRows[i], columns);
    if (seen.has(sig)) { inBatchDuplicates++; }
    else { seen.add(sig); rowsToProcess.push(incomingRows[i]); rowSheetNums.push((isQcRoasting && !fullSheetSync && !incomingRows[i][0]) ? null : sheetRowNumbers[i]); }
  }

  if (rowsToProcess.length === 0) {
    await syncAndScanExcelTable(tableName, workbook, rejectedRows);
    return { imported: 0, duplicates: inBatchDuplicates, table: tableName, message: 'Tidak ada baris data unik untuk diproses. Database tidak diubah.' };
  }

  const uploadUpdateBySheetRow = Boolean(options && options.uploadUpdateBySheetRow);
  const allowDelete = fullSheetSync && options.allowDelete !== false && rejectedRows.length === 0;
  const diffRes = uploadUpdateBySheetRow
    ? await computeUploadDiffBySheetRow(tableName, columns, rowsToProcess, rowSheetNums)
    : await computeExcelDiff(tableName, columns, rowsToProcess, rowSheetNums, { fullSheetSync, allowDelete, hasRejectedRows: rejectedRows.length > 0 });
  const { toInsert, toUpdateRows = [], toDeleteIds = [], sheetRowUpdates = [], dbDuplicates = 0 } = diffRes;

  if (toInsert.length === 0 && toUpdateRows.length === 0 && toDeleteIds.length === 0 && sheetRowUpdates.length === 0) {
    await syncAndScanExcelTable(tableName, workbook, rejectedRows);
    return {
      imported: 0,
      updated: 0,
      duplicates: inBatchDuplicates + dbDuplicates,
      rejected: rejectedRows.length,
      table: tableName,
      message: `Semua data dari file sudah tersimpan di database ${tableName} (0 baris baru, 0 diperbarui).`,
    };
  }

  const escapedCols = [...columns.map((c) => `\`${c}\``), '`sheet_row`'].join(', ');
  const updateClause = [
    ...columns.map((c, idx) => (colMapping[idx] !== -1
      ? `\`${c}\` = VALUES(\`${c}\`)`
      : `\`${c}\` = COALESCE(VALUES(\`${c}\`), \`${tableName}\`.\`${c}\`)`)),
    '`sheet_row` = VALUES(`sheet_row`)',
  ].join(', ');

  const conn = await pool.getConnection();
  let totalAffected = 0, totalInserted = 0, totalUpdated = 0, totalDeleted = 0;

  try {
    await conn.beginTransaction();
    totalDeleted = await deleteStaleRows(conn, tableName, toDeleteIds);
    for (let i = 0; i < toInsert.length; i += 500) {
      const chunk = toInsert.slice(i, i + 500);
      const rowPh = `(${[...columns, 'sheet_row'].map(() => '?').join(', ')})`;
      const sql = `INSERT INTO \`${tableName}\` (${escapedCols}) VALUES ${chunk.map(() => rowPh).join(', ')} ON DUPLICATE KEY UPDATE ${updateClause}`;
      const [res] = await conn.execute(sql, chunk.flatMap((item) => [...item.values, item.sheetRow]));
      const aff = res.affectedRows || 0;
      totalAffected += aff;
      const chunkUp = Math.max(0, aff - chunk.length);
      totalInserted += Math.max(0, aff - (chunkUp * 2));
      totalUpdated += Math.max(0, chunkUp);
    }
    await applySheetRowUpdates(conn, tableName, sheetRowUpdates);
    totalUpdated += uploadUpdateBySheetRow
      ? await applyInPlaceUpdates(conn, tableName, columns, toUpdateRows)
      : await applyRowUpdates(conn, tableName, columns, toUpdateRows);
    await conn.commit();

    const parts = [];
    if (totalInserted > 0) parts.push(`${totalInserted.toLocaleString()} baris baru`);
    if (totalUpdated > 0) parts.push(`${totalUpdated.toLocaleString()} diperbarui`);
    if (totalDeleted > 0) parts.push(`${totalDeleted.toLocaleString()} baris lama diganti/diselaraskan`);
    const details = parts.length > 0 ? parts.join(', ') : `${(sheetRowUpdates.length || totalAffected).toLocaleString()} baris diselaraskan`;
    const rejSuffix = rejectedRows.length > 0 ? ` | ${rejectedRows.length} catatan anomali (lihat Scanner).` : '';
    const msg = `Berhasil Sinkronisasi: ${details} di ${tableName}.${rejSuffix}`;

    await syncAndScanExcelTable(tableName, workbook, rejectedRows);

    return { imported: totalInserted, updated: totalUpdated, deleted: totalDeleted, duplicates: inBatchDuplicates + dbDuplicates, rejected: rejectedRows.length, table: tableName, message: msg };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { excelValueToString, inspectExcelWorkbook, bulkInsertExcelData, sanitizePackingRow, excelCellToString };
