const crypto = require('crypto');
const xlsx = require('xlsx');
const pool = require('../db');
const { bulkInsertExcelData } = require('./excelService');
const { DEFAULT_PA_SHEET_ID, PA_TABLE_METADATA, fetchGoogleSheetBuffer } = require('../config/sheetConfig');
const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
const { canSkipByModifiedTime, saveSheetModifiedTime } = require('./sheetSyncCacheService');

async function syncAllPaTables(options = {}) {
  const { tower = 'all', force = false, customSheetId = null, signal, isCancelled } = options;
  const targetId = customSheetId || DEFAULT_PA_SHEET_ID;
  if (isCancelled?.()) return { division: 'pa', sheetId: targetId, totalTables: 0, imported: 0, duplicates: 0, results: [], success: true, cancelled: true };

  const targetTables = Object.keys(PA_TABLE_METADATA).filter(tbl => {
    if (tower === 'all' || tower === 'both') return true;
    const meta = PA_TABLE_METADATA[tbl];
    if (tower === '1' && meta.tower === 'Tower 1') return true;
    if (tower === '2' && meta.tower === 'Tower 2') return true;
    return false;
  });

  reportSyncTableStart(targetTables[0] || 'pa_tables', 'Memeriksa pembaruan Divisi PA...', 'PA');
  const driveCheck = await canSkipByModifiedTime(targetId, targetTables, { isQc: true, force, signal });
  if (driveCheck.skip) {
    const results = targetTables.map((tbl) => {
      const meta = PA_TABLE_METADATA[tbl];
      reportSyncTableStart(tbl, meta.label || meta.title || tbl, 'PA');
      reportSyncTableDone(0, 0);
      return { table: tbl, label: meta.label, tower: meta.tower, sheetName: meta.sheetName, imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true };
    });
    return { division: 'pa', sheetId: targetId, totalTables: targetTables.length, imported: 0, duplicates: 0, results, success: true };
  }

  reportSyncTableStart(targetTables[0] || 'pa_tables', 'Mengunduh Spreadsheet Divisi PA...', 'PA');
  const buffer = await fetchGoogleSheetBuffer(targetId, { isQc: true, signal });
  if (isCancelled?.()) return { division: 'pa', sheetId: targetId, totalTables: 0, imported: 0, duplicates: 0, results: [], success: true, cancelled: true };
  const wb = xlsx.read(buffer, { type: 'buffer', cellDates: true, cellNF: true, cellText: true });

  const results = [];
  let totalImported = 0;
  let totalDuplicates = 0;

  for (const tbl of targetTables) {
    if (isCancelled?.()) break;
    const meta = PA_TABLE_METADATA[tbl];
    reportSyncTableStart(tbl, meta.label || meta.title || tbl, 'PA');
    try {
      const res = await bulkInsertExcelData(tbl, wb, meta.sheetName, { fullSheetSync: true });
      results.push({
        table: tbl,
        label: meta.label,
        tower: meta.tower,
        sheetName: meta.sheetName,
        imported: res.imported || 0,
        duplicates: res.duplicates || 0,
        message: res.message || 'OK',
        success: true,
      });
      totalImported += res.imported || 0;
      totalDuplicates += res.duplicates || 0;
      reportSyncTableDone(res.imported, res.duplicates);
    } catch (err) {
      results.push({
        table: tbl,
        label: meta.label,
        tower: meta.tower,
        sheetName: meta.sheetName,
        imported: 0,
        duplicates: 0,
        message: err.message,
        success: false,
      });
      reportSyncTableDone(0, 0);
    }
  }

  if (!isCancelled?.() && results.length > 0 && results.every((r) => r.success)) {
    await saveSheetModifiedTime(targetId, driveCheck.modifiedTime);
  }
  return {
    division: 'pa',
    sheetId: targetId,
    totalTables: targetTables.length,
    imported: totalImported,
    duplicates: totalDuplicates,
    results,
    success: results.some(r => r.success),
  };
}

module.exports = {
  syncAllPaTables,
};
