const crypto = require('crypto');
const xlsx = require('xlsx');
const pool = require('../db');
const { bulkInsertExcelData } = require('./excelService');
const { QC_TABLES_BY_TOWER, getSpreadsheetId, fetchGoogleSheetBuffer } = require('../config/sheetConfig');
const { TABLE_METADATA } = require('../tableConfig');
const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
const { getSpreadsheetFingerprint } = require('./sheetMetadataService');
const { canSkipByModifiedTime, saveSheetModifiedTime } = require('./sheetSyncCacheService');

async function syncTowerTables(towerKey, customSheetId, hashCache = {}, force = false, lastSyncTime = 0, cancelOpts = {}) {
  const { signal, isCancelled } = cancelOpts;
  if (isCancelled?.()) return { tower: towerKey, sheetId: customSheetId || getSpreadsheetId(towerKey), results: [], imported: 0, duplicates: 0, cancelled: true };
  const targetId = customSheetId || getSpreadsheetId(towerKey);
  const tables = QC_TABLES_BY_TOWER[towerKey] || [];

  let hasEmpty = false;
  for (const tbl of tables) {
    if (isCancelled?.()) return { tower: towerKey, sheetId: targetId, results: [], imported: 0, duplicates: 0, cancelled: true };
    try {
      const [r] = await pool.query(`SELECT 1 FROM \`${tbl}\` LIMIT 1`);
      if (r.length === 0) { hasEmpty = true; break; }
    } catch {}
  }

  reportSyncTableStart(tables[0] || `qc_t${towerKey}`, `Memeriksa pembaruan QC Tower ${towerKey}...`, 'QC');
  const driveCheck = await canSkipByModifiedTime(targetId, tables, { isQc: true, force, signal });
  if (driveCheck.skip) {
    const results = tables.map((tbl) => {
      reportSyncTableStart(tbl, TABLE_METADATA[tbl]?.label || TABLE_METADATA[tbl]?.title || tbl, 'QC');
      reportSyncTableDone(0, 0);
      return { table: tbl, tower: `Tower ${towerKey}`, imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true };
    });
    return { tower: towerKey, sheetId: targetId, results, imported: 0, duplicates: 0 };
  }

  reportSyncTableStart(tables[0] || `qc_t${towerKey}`, `Mengunduh Spreadsheet QC Tower ${towerKey}...`, 'QC');
  const buffer = await fetchGoogleSheetBuffer(targetId, { isQc: true, signal });
  if (isCancelled?.()) return { tower: towerKey, sheetId: targetId, results: [], imported: 0, duplicates: 0, cancelled: true };
  const bufHash = crypto.createHash('md5').update(buffer).digest('hex');
  const FORCE_AFTER_MS = 30 * 60 * 1000; // Force setelah 30 menit
  const forceByTime = lastSyncTime > 0 && (Date.now() - lastSyncTime) > FORCE_AFTER_MS;
  if (!force && !forceByTime && !hasEmpty && hashCache[targetId] === bufHash) {
    const results = tables.map(tbl => {
      reportSyncTableStart(tbl, TABLE_METADATA[tbl]?.label || TABLE_METADATA[tbl]?.title || tbl, 'QC');
      reportSyncTableDone(0, 0);
      return {
        table: tbl,
        tower: `Tower ${towerKey}`,
        imported: 0,
        duplicates: 0,
        message: 'Data spreadsheet mutakhir (tidak ada perubahan).',
        success: true,
      };
    });
    return { tower: towerKey, sheetId: targetId, results, imported: 0, duplicates: 0 };
  }

  const wb = xlsx.read(buffer, { type: 'buffer', cellDates: true, cellNF: true, cellText: true });

  const results = [];
  let imported = 0;
  let duplicates = 0;

  for (const tbl of tables) {
    if (isCancelled?.()) break;
    reportSyncTableStart(tbl, TABLE_METADATA[tbl]?.label || TABLE_METADATA[tbl]?.title || tbl, 'QC');
    try {
      const res = await bulkInsertExcelData(tbl, wb, undefined, { fullSheetSync: true });
      results.push({
        table: tbl,
        tower: `Tower ${towerKey}`,
        imported: res.imported || 0,
        duplicates: res.duplicates || 0,
        message: res.message,
        success: true,
      });
      imported += res.imported || 0;
      duplicates += res.duplicates || 0;
      reportSyncTableDone(res.imported, res.duplicates);
    } catch (err) {
      results.push({
        table: tbl,
        tower: `Tower ${towerKey}`,
        imported: 0,
        duplicates: 0,
        message: err.message,
        success: false,
      });
      reportSyncTableDone(0, 0);
    }
  }

  if (!isCancelled?.() && results.length > 0 && results.every((r) => r.success)) {
    hashCache[targetId] = bufHash;
    await saveSheetModifiedTime(targetId, driveCheck.modifiedTime);
  }
  return { tower: towerKey, sheetId: targetId, results, imported, duplicates };
}

async function syncAllQcTables(towerOption = '1', customSheetId = null, syncState = {}, force = false, hashCache = {}) {
  const startTime = Date.now();
  const towersToSync = towerOption === 'all' || towerOption === 'both' ? ['1', '2'] : [String(towerOption)];

  try {
    let allResults = [];
    let totalImported = 0;
    let totalDuplicates = 0;

    for (const t of towersToSync) {
      const { results, imported, duplicates } = await syncTowerTables(t, towersToSync.length === 1 ? customSheetId : null, hashCache, force);
      allResults = allResults.concat(results);
      totalImported += imported;
      totalDuplicates += duplicates;
    }

    const durationSeconds = ((Date.now() - startTime) / 1000).toFixed(1);
    const summary = {
      division: 'QC',
      tower: towerOption,
      totalTables: allResults.length,
      totalImported,
      totalDuplicates,
      durationSeconds: `${durationSeconds}s`,
      timestamp: new Date().toISOString(),
      results: allResults,
    };

    syncState.lastSyncTime = summary.timestamp;
    syncState.lastSummary = summary;
    return summary;
  } finally {
    syncState.isSyncing = false;
  }
}

module.exports = {
  syncTowerTables,
  syncAllQcTables,
};
