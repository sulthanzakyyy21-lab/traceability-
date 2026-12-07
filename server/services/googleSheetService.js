const crypto = require('crypto');
const xlsx = require('xlsx');
const pool = require('../db');
const { bulkInsertExcelData } = require('./excelService');
const { syncTowerTables } = require('./googleSheetQcService');
const { getSyncStatus, updateLiveSyncProgress, beginSyncSession, endSyncSession, isSyncCancelled } = require('./googleSheetStatusService');
const { syncRoastingTableByName } = require('./roastingSyncService');
const { syncRmwDivision } = require('./googleSheetRmwService');
const { DEFAULT_PROD_SHEETS, PROD_TABLE_MAP, QC_TABLES_BY_TOWER, getSpreadsheetId, getTableSheetUrl, fetchGoogleSheetBuffer } = require('../config/sheetConfig');
const { hasEmptyTablesInScope } = require('./googleSheetScopeService');

let syncState = { lastSyncTime: null, isSyncing: false, lastSummary: null };
let activeSyncPromise = null;
const lastSyncByScope = {}, lastSummaryByScope = {}, sheetBufferHashes = {};
const SYNC_COOLDOWN_MS = 2 * 60 * 1000;
const SYNC_FORCE_AFTER_MS = 30 * 60 * 1000;

async function executeUnifiedSync({ division = 'all', tower = 'all', customSheetId = null, force = false } = {}) {
  const startTime = Date.now(), now = startTime, signal = beginSyncSession();
  let allResults = [], totalImported = 0, totalDuplicates = 0;
  const workbookCache = {}, fingerprintCache = {};
  updateLiveSyncProgress({ isSyncing: true, totalCount: 45, completedCount: 0, totalImported: 0, startedAt: startTime, currentDivision: division });
  try {
    if (division === 'all' || division === 'produksi') {
      const activeTower = String(tower).toLowerCase();
      for (const [tblKey, config] of Object.entries(PROD_TABLE_MAP)) {
        if (isSyncCancelled()) break;
        if (activeTower === '1' && config.tower !== 'Tower 1') continue;
        if (activeTower === '2' && config.tower !== 'Tower 2') continue;
        if ((activeTower === 'non-tower' || activeTower === 'nontower') && config.tower !== 'Non-Tower') continue;

        try {
          if (['roasting_probat', 'roasting_scolari_1', 'roasting_scolari_2'].includes(tblKey)) {
            const rRes = await syncRoastingTableByName(tblKey, force);
            allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: rRes.imported || 0, duplicates: rRes.updated || 0, message: rRes.message, success: true });
            totalImported += rRes.imported || 0;
            totalDuplicates += rRes.updated || 0;
            continue;
          }
          if (tblKey === 'upbm_data_kopi_mentah' || tblKey === 'upbm_pengisian_silo') continue;

          const [cntRows] = await pool.query(`SELECT 1 FROM \`${tblKey}\` LIMIT 1`);
          const isDbEmpty = cntRows.length === 0;
          if (!workbookCache[config.sheetId]) {
            for (const k of Object.keys(workbookCache)) delete workbookCache[k];
            const buffer = await fetchGoogleSheetBuffer(config.sheetId, { signal });
            const bufHash = crypto.createHash('md5').update(buffer).digest('hex');
            fingerprintCache[config.sheetId] = bufHash;
            workbookCache[config.sheetId] = xlsx.read(buffer, { type: 'buffer', cellDates: true, cellNF: true, cellText: true });
          }
          const cacheKey = `${config.sheetId}:${tblKey}`, bufHash = fingerprintCache[config.sheetId];
          const forceByTime = (now - (lastSyncByScope[`${division}:${tower}`] || 0)) > SYNC_FORCE_AFTER_MS;
          const unchanged = !force && !forceByTime && !isDbEmpty && Boolean(bufHash && sheetBufferHashes[cacheKey] === bufHash);
          if (unchanged) {
            allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true });
            continue;
          }

          const res = await bulkInsertExcelData(tblKey, workbookCache[config.sheetId], config.sheetName, { fullSheetSync: true });
          if (bufHash) sheetBufferHashes[cacheKey] = bufHash;
          allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: res.imported || 0, duplicates: res.duplicates || 0, message: res.message, success: true });
          totalImported += res.imported || 0;
          totalDuplicates += res.duplicates || 0;
          updateLiveSyncProgress({ currentTable: tblKey, currentLabel: config.title, currentDivision: 'Produksi', completedCount: allResults.length, totalImported });
        } catch (err) {
          if (isSyncCancelled() || err.name === 'AbortError') break;
          allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: 0, duplicates: 0, message: err.message, success: false });
          updateLiveSyncProgress({ currentTable: tblKey, currentLabel: config.title, currentDivision: 'Produksi', completedCount: allResults.length, totalImported });
        }
      }
      if (!isSyncCancelled()) { const kr = await require('./pemakaianKemasSyncService').syncKemasanForProduksi(activeTower, allResults); const rr = await require('./prosesReworkSyncService').syncReworkForProduksi(activeTower, allResults); totalImported += kr.imported + rr.imported; totalDuplicates += kr.duplicates + rr.duplicates; }
      for (const k of Object.keys(workbookCache)) delete workbookCache[k];
    }

    if (!isSyncCancelled() && (division === 'all' || division === 'qc')) {
      const towersToSync = (tower === 'all' || tower === 'both') ? ['1', '2'] : [String(tower)];
      for (const t of towersToSync) {
        if (isSyncCancelled()) break;
        try {
          const lastQcTime = lastSyncByScope[`qc:${t}`] || lastSyncByScope['all:all'] || 0;
          const { results, imported, duplicates } = await syncTowerTables(t, towersToSync.length === 1 ? customSheetId : null, sheetBufferHashes, force, lastQcTime, { signal, isCancelled: isSyncCancelled });
          results.forEach(r => { r.pic = 'QC'; r.label = r.table; });
          allResults = allResults.concat(results);
          totalImported += imported;
          totalDuplicates += duplicates;
        } catch (qcErr) {
          if (isSyncCancelled() || qcErr.name === 'AbortError') break;
          (QC_TABLES_BY_TOWER[t] || []).forEach(tbl => {
            allResults.push({ table: tbl, label: tbl, pic: 'QC', tower: `Tower ${t}`, imported: 0, duplicates: 0, message: qcErr.message, success: false });
          });
        }
        updateLiveSyncProgress({ currentTable: `QC Tower ${t}`, currentLabel: `QC Tower ${t}`, currentDivision: 'QC', completedCount: allResults.length, totalImported });
      }
    }

    if (!isSyncCancelled() && (division === 'all' || division === 'pa')) {
      try {
        const { syncAllPaTables } = require('./googleSheetPaService');
        const paRes = await syncAllPaTables({ tower, force, customSheetId, signal, isCancelled: isSyncCancelled });
        paRes.results.forEach(r => { r.pic = 'PA'; });
        allResults = allResults.concat(paRes.results);
        totalImported += paRes.imported;
        totalDuplicates += paRes.duplicates;
      } catch (paErr) {
        if (!isSyncCancelled() && paErr.name !== 'AbortError') console.error('PA Sync Error in Unified:', paErr);
      }
      updateLiveSyncProgress({ currentTable: 'pa_tables', currentLabel: 'Divisi PA', currentDivision: 'PA', completedCount: allResults.length, totalImported });
    }

    if (!isSyncCancelled() && (division === 'all' || division === 'rmw')) {
      const activeTower = String(tower).toLowerCase();
      if (activeTower === 'all' || activeTower === 'both' || activeTower === 'non-tower' || activeTower === 'nontower' || division === 'rmw') {
        const rmwRes = await syncRmwDivision(allResults, { isCancelled: isSyncCancelled });
        totalImported += rmwRes.imported;
        totalDuplicates += rmwRes.duplicates;
      }
      updateLiveSyncProgress({ currentTable: 'rmw_tables', currentLabel: 'Divisi RMW', currentDivision: 'RMW', completedCount: allResults.length, totalImported });
    }

    if (!isSyncCancelled() && (division === 'all' || division === 'fgw') && ['all', 'both', 'non-tower', 'nontower'].includes(activeTower)) {
      try {
        const fgwRes = await syncSingleTable('fgw_distribusi', customSheetId, force);
        allResults.push(fgwRes); totalImported += fgwRes.imported || 0; totalDuplicates += fgwRes.duplicates || 0;
      } catch (fgwErr) { allResults.push({ table: 'fgw_distribusi', label: 'Distribusi Finished Goods (FGW)', pic: 'FGW', tower: 'Non-Tower', imported: 0, duplicates: 0, message: fgwErr.message, success: false }); }
      updateLiveSyncProgress({ currentTable: 'fgw_distribusi', currentLabel: 'Distribusi Finished Goods (FGW)', currentDivision: 'FGW', completedCount: allResults.length, totalImported });
    }

    const cancelled = isSyncCancelled();
    const allFailed = !cancelled && allResults.length > 0 && allResults.every(r => !r.success);
    const summary = {
      division, tower, totalTables: allResults.length, totalImported, totalDuplicates, cancelled,
      durationSeconds: `${((Date.now() - startTime) / 1000).toFixed(1)}s`, timestamp: new Date().toISOString(), results: allResults,
      success: !allFailed,
      message: cancelled ? `Penarikan data dibatalkan oleh pengguna (${allResults.length} tabel selesai diproses).` : undefined,
      error: allFailed ? allResults[0]?.message : null,
    };
    if (!cancelled) {
      syncState.lastSyncTime = summary.timestamp;
      syncState.lastSummary = summary;
      const scopeKey = `${division}:${tower}`;
      lastSyncByScope[scopeKey] = lastSyncByScope['all:all'] = Date.now();
      lastSummaryByScope[scopeKey] = lastSummaryByScope['all:all'] = summary;
    }
    return summary;
  } finally {
    syncState.isSyncing = false;
    endSyncSession();
  }
}

async function syncUnifiedTables(options = {}) {
  const division = options.division || 'all';
  const tower = options.tower || 'all';
  const force = Boolean(options.force);
  const scopeKey = `${division}:${tower}`;
  const now = Date.now();

  if (activeSyncPromise) {
    const res = await activeSyncPromise;
    return { ...res, shared: true };
  }

  const hasEmpty = await hasEmptyTablesInScope(division, tower);
  if (!force && !hasEmpty && !options.customSheetId && (now - (lastSyncByScope[scopeKey] || 0) < SYNC_COOLDOWN_MS) && lastSummaryByScope[scopeKey]) {
    return { ...lastSummaryByScope[scopeKey], cached: true, message: 'Data sudah paling mutakhir, tidak perlu penarikan ulang.' };
  }

  syncState.isSyncing = true;
  const currentPromise = executeUnifiedSync(options);
  activeSyncPromise = currentPromise;
  try {
    return await currentPromise;
  } finally {
    syncState.isSyncing = false;
    activeSyncPromise = null;
  }
}

const { syncSingleTable: runSyncSingleTable } = require('./googleSheetSingleService');

async function syncSingleTable(tableName, customSheetId, force = false) {
  if (activeSyncPromise) {
    await activeSyncPromise;
    return { table: tableName, label: PROD_TABLE_MAP[tableName]?.title || tableName, pic: PROD_TABLE_MAP[tableName] ? 'Produksi' : 'QC', tower: PROD_TABLE_MAP[tableName]?.tower || 'Tower 1', imported: 0, duplicates: 0, message: 'Tabel telah dimutakhirkan.', success: true };
  }
  return runSyncSingleTable(tableName, customSheetId, force, sheetBufferHashes);
}

module.exports = {
  syncUnifiedTables,
  syncAllQcTables: (towerOption, customSheetId) => syncUnifiedTables({ division: 'qc', tower: towerOption, customSheetId }),
  syncAllProdTables: (opts) => syncUnifiedTables({ division: 'produksi', tower: 'all', force: Boolean(opts?.force) }),
  syncSingleTable,
  getSyncStatus: () => getSyncStatus(syncState),
  getSpreadsheetId,
  getTableSheetUrl,
  PROD_TABLE_MAP,
  DEFAULT_PROD_SHEETS,
};
