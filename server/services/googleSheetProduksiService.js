const crypto = require('crypto');
const xlsx = require('xlsx');
const { bulkInsertExcelData } = require('./excelService');
const { isSyncCancelled } = require('./googleSheetStatusService');
const { syncRoastingTableByName } = require('./roastingSyncService');
const { DEFAULT_PROD_SHEETS, PROD_TABLE_MAP, fetchGoogleSheetBuffer } = require('../config/sheetConfig');
const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
const { canSkipByModifiedTime, saveSheetModifiedTime } = require('./sheetSyncCacheService');

const REUSE_BUFFER_SHEETS = new Set([DEFAULT_PROD_SHEETS.dryer_t1, DEFAULT_PROD_SHEETS.dryer_t2]);

function groupTablesBySheet(activeTower) {
  const map = new Map();
  for (const [tblKey, cfg] of Object.entries(PROD_TABLE_MAP)) {
    if (activeTower === '1' && cfg.tower !== 'Tower 1') continue;
    if (activeTower === '2' && cfg.tower !== 'Tower 2') continue;
    if ((activeTower === 'non-tower' || activeTower === 'nontower') && cfg.tower !== 'Non-Tower') continue;
    if (['upbm_data_kopi_mentah', 'upbm_pengisian_silo', 'roasting_probat', 'roasting_scolari_1', 'roasting_scolari_2'].includes(tblKey)) continue;
    if (!map.has(cfg.sheetId)) map.set(cfg.sheetId, []);
    map.get(cfg.sheetId).push(tblKey);
  }
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '1') {
    if (!map.has(DEFAULT_PROD_SHEETS.dryer_t1)) map.set(DEFAULT_PROD_SHEETS.dryer_t1, []);
    map.get(DEFAULT_PROD_SHEETS.dryer_t1).push('pemakaian_kemasan_t1', 'proses_rework_t1');
  }
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '2') {
    if (!map.has(DEFAULT_PROD_SHEETS.dryer_t2)) map.set(DEFAULT_PROD_SHEETS.dryer_t2, []);
    map.get(DEFAULT_PROD_SHEETS.dryer_t2).push('pemakaian_kemasan_t2', 'proses_rework_t2');
  }
  return map;
}

async function syncProduksiDivision({ tower = 'all', force = false, signal, allResults, sheetBufferHashes }) {
  const activeTower = String(tower).toLowerCase();
  const sheetTableMap = groupTablesBySheet(activeTower);
  const driveChecks = new Map();
  await Promise.all(
    Array.from(sheetTableMap.entries()).map(async ([sId, tbls]) => {
      driveChecks.set(sId, await canSkipByModifiedTime(sId, tbls, { isQc: false, force, signal }));
    })
  );

  const skipSheets = new Set();
  for (const [sId, chk] of driveChecks.entries()) {
    if (chk.skip) skipSheets.add(sId);
  }

  const workbookCache = {}, sharedBuffers = {};
  let totalImported = 0, totalDuplicates = 0;
  const sheetHasError = new Set();

  for (const [tblKey, config] of Object.entries(PROD_TABLE_MAP)) {
    if (isSyncCancelled()) break;
    if (activeTower === '1' && config.tower !== 'Tower 1') continue;
    if (activeTower === '2' && config.tower !== 'Tower 2') continue;
    if ((activeTower === 'non-tower' || activeTower === 'nontower') && config.tower !== 'Non-Tower') continue;
    if (tblKey === 'upbm_data_kopi_mentah' || tblKey === 'upbm_pengisian_silo' || tblKey === 'printer_label_t1' || tblKey === 'printer_label_t2') continue;

    reportSyncTableStart(tblKey, config.title, 'Produksi');
    try {
      if (['roasting_probat', 'roasting_scolari_1', 'roasting_scolari_2'].includes(tblKey)) {
        const rRes = await syncRoastingTableByName(tblKey, force);
        allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: rRes.imported || 0, duplicates: rRes.updated || 0, message: rRes.message, success: true });
        totalImported += rRes.imported || 0; totalDuplicates += rRes.updated || 0;
        reportSyncTableDone(rRes.imported, rRes.updated);
        continue;
      }

      if (skipSheets.has(config.sheetId)) {
        allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true });
        reportSyncTableDone(0, 0);
        continue;
      }

      if (!workbookCache[config.sheetId]) {
        for (const k of Object.keys(workbookCache)) delete workbookCache[k];
        const buffer = await fetchGoogleSheetBuffer(config.sheetId, { signal });
        if (REUSE_BUFFER_SHEETS.has(config.sheetId)) sharedBuffers[config.sheetId] = buffer;
        sheetBufferHashes[`${config.sheetId}:${tblKey}`] = crypto.createHash('md5').update(buffer).digest('hex');
        workbookCache[config.sheetId] = xlsx.read(buffer, { type: 'buffer', cellDates: true, cellNF: true, cellText: true });
      }

      const res = await bulkInsertExcelData(tblKey, workbookCache[config.sheetId], config.sheetName, { fullSheetSync: true });
      allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: res.imported || 0, duplicates: res.duplicates || 0, message: res.message, success: true });
      totalImported += res.imported || 0; totalDuplicates += res.duplicates || 0;
      reportSyncTableDone(res.imported, res.duplicates);
    } catch (err) {
      if (isSyncCancelled() || err.name === 'AbortError') break;
      sheetHasError.add(config.sheetId);
      allResults.push({ table: tblKey, label: config.title, pic: 'Produksi', tower: config.tower, imported: 0, duplicates: 0, message: err.message, success: false });
      reportSyncTableDone(0, 0);
    }
  }

  for (const k of Object.keys(workbookCache)) delete workbookCache[k];

  if (!isSyncCancelled()) {
    const sharedCtx = { buffers: sharedBuffers, skipSheets };
    const kr = await require('./pemakaianKemasSyncService').syncKemasanForProduksi(activeTower, allResults, sharedCtx);
    const rr = await require('./prosesReworkSyncService').syncReworkForProduksi(activeTower, allResults, sharedCtx);
    const pr = await require('./printerLabelSyncService').syncPrinterLabelForProduksi(activeTower, allResults, sharedCtx);
    totalImported += kr.imported + rr.imported + pr.imported;
    totalDuplicates += kr.duplicates + rr.duplicates + pr.duplicates;
    for (const r of allResults) {
      if (r && r.success === false && PROD_TABLE_MAP[r.table]?.sheetId) {
        sheetHasError.add(PROD_TABLE_MAP[r.table].sheetId);
      }
    }
    for (const [sId, chk] of driveChecks.entries()) {
      if (!chk.skip && chk.modifiedTime && !sheetHasError.has(sId)) {
        await saveSheetModifiedTime(sId, chk.modifiedTime);
      }
    }
  }
  return { imported: totalImported, duplicates: totalDuplicates };
}

module.exports = { syncProduksiDivision };
