const { syncTowerTables } = require('./googleSheetQcService');
const { getSyncStatus, updateLiveSyncProgress, beginSyncSession, endSyncSession, isSyncCancelled } = require('./googleSheetStatusService');
const { syncProduksiDivision } = require('./googleSheetProduksiService');
const { syncRmwDivision } = require('./googleSheetRmwService');
const { DEFAULT_PROD_SHEETS, PROD_TABLE_MAP, QC_TABLES_BY_TOWER, getSpreadsheetId, getTableSheetUrl } = require('../config/sheetConfig');
const { hasEmptyTablesInScope, computeExpectedSyncCount, reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
const { recordSyncResults, recordSingleFailure, buildFailedPaResults, buildFailedQcRoastingResults } = require('./syncFailureService');

let syncState = { lastSyncTime: null, isSyncing: false, lastSummary: null };
let activeSyncPromise = null;
const lastSyncByScope = {}, lastSummaryByScope = {}, sheetBufferHashes = {};
const SYNC_COOLDOWN_MS = 2 * 60 * 1000;
const SYNC_FORCE_AFTER_MS = 30 * 60 * 1000;

async function executeUnifiedSync({ division = 'all', tower = 'all', customSheetId = null, force = false, triggerSource = 'manual' } = {}) {
  const startTime = Date.now(), signal = beginSyncSession();
  let allResults = [], totalImported = 0, totalDuplicates = 0;
  const expectedTotal = computeExpectedSyncCount(division, tower);
  updateLiveSyncProgress({ isSyncing: true, totalCount: expectedTotal, completedCount: 0, totalImported: 0, totalDuplicates: 0, startedAt: startTime, currentDivision: division });
  try {
    if (division === 'all' || division === 'produksi') {
      const prodRes = await syncProduksiDivision({ tower, force, signal, allResults, sheetBufferHashes });
      totalImported += prodRes.imported;
      totalDuplicates += prodRes.duplicates;
    }

    if (!isSyncCancelled() && (division === 'all' || division === 'qc')) {
      const activeTower = String(tower).toLowerCase();
      const towersToSync = (activeTower === 'all' || activeTower === 'both') ? ['1', '2'] : ((activeTower === '1' || activeTower === '2') ? [activeTower] : []);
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
            reportSyncTableDone(0, 0);
          });
        }
      }
      if (!isSyncCancelled() && (activeTower === 'all' || activeTower === 'both' || activeTower === 'non-tower' || activeTower === 'nontower' || division === 'qc')) {
        reportSyncTableStart('qc_bkm', 'QC Analisa Biji Kopi Mentah (BKM)', 'QC');
        try {
          const { syncQcBkmTable } = require('./qcBkmSyncService');
          const bkmRes = await syncQcBkmTable({ force, signal });
          allResults.push(bkmRes);
          totalImported += bkmRes.imported || 0;
          totalDuplicates += bkmRes.duplicates || 0;
          reportSyncTableDone(bkmRes.imported, bkmRes.duplicates);
        } catch (bkmErr) {
          if (!isSyncCancelled() && bkmErr.name !== 'AbortError') {
            allResults.push({ table: 'qc_bkm', label: 'QC Analisa Biji Kopi Mentah (BKM)', pic: 'QC', tower: 'Non-Tower', imported: 0, duplicates: 0, message: bkmErr.message, success: false });
            reportSyncTableDone(0, 0);
          }
        }
        if (!isSyncCancelled()) {
          try {
            const { syncAllQcRoastingTables } = require('./qcRoastingSyncService');
            const roastQcRes = await syncAllQcRoastingTables({ force, signal, isCancelled: isSyncCancelled });
            allResults = allResults.concat(roastQcRes.results || []);
            totalImported += roastQcRes.imported || 0;
            totalDuplicates += roastQcRes.duplicates || 0;
          } catch (rqErr) {
            if (!isSyncCancelled() && rqErr.name !== 'AbortError') {
              console.error('QC Roasting Sync Error:', rqErr);
              const failedRq = buildFailedQcRoastingResults(rqErr);
              allResults = allResults.concat(failedRq);
              failedRq.forEach(() => reportSyncTableDone(0, 0));
            }
          }
        }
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
        if (!isSyncCancelled() && paErr.name !== 'AbortError') {
          console.error('PA Sync Error in Unified:', paErr);
          const failedPa = buildFailedPaResults(tower, paErr);
          allResults = allResults.concat(failedPa);
          failedPa.forEach(() => reportSyncTableDone(0, 0));
        }
      }
    }

    if (!isSyncCancelled() && (division === 'all' || division === 'rmw')) {
      const activeTower = String(tower).toLowerCase();
      if (activeTower === 'all' || activeTower === 'both' || activeTower === 'non-tower' || activeTower === 'nontower' || division === 'rmw') {
        const rmwRes = await syncRmwDivision(allResults, { isCancelled: isSyncCancelled });
        totalImported += rmwRes.imported;
        totalDuplicates += rmwRes.duplicates;
      }
    }

    if (division === 'fgw') {
      return {
        division, tower, totalTables: 0, totalImported: 0, totalDuplicates: 0, cancelled: false,
        durationSeconds: '0.0s', timestamp: new Date().toISOString(), results: [], success: false,
        error: 'Divisi FGW hanya menggunakan fitur Upload File, bukan Live Sync.',
      };
    }

    const cancelled = isSyncCancelled();
    const failedTables = allResults.filter(r => r && r.success === false);
    const allFailed = !cancelled && allResults.length > 0 && failedTables.length === allResults.length;
    const summary = {
      division, tower, totalTables: allResults.length, totalImported, totalDuplicates, cancelled,
      failedCount: failedTables.length,
      failedTables: failedTables.map(r => ({ table: r.table, label: r.label, division: r.pic || r.division, message: r.message })),
      durationSeconds: `${((Date.now() - startTime) / 1000).toFixed(1)}s`, timestamp: new Date().toISOString(), results: allResults,
      success: !allFailed,
      message: cancelled ? `Penarikan data dibatalkan oleh pengguna (${allResults.length} tabel selesai diproses).` : undefined,
      error: allFailed ? allResults[0]?.message : null,
    };
    if (!cancelled) {
      await recordSyncResults(allResults, { triggerSource }).catch((e) => console.warn('[SyncFailure] Record error:', e.message));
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
  try {
    const res = await runSyncSingleTable(tableName, customSheetId, force, sheetBufferHashes);
    await recordSyncResults([res], { triggerSource: 'single' }).catch(() => {});
    return res;
  } catch (err) {
    if (err?.name !== 'AbortError') await recordSingleFailure({ table: tableName, message: err.message, triggerSource: 'single' }).catch(() => {});
    throw err;
  }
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
