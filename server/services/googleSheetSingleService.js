const crypto = require('crypto');
const pool = require('../db');
const { bulkInsertExcelData } = require('./excelService');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { syncRoastingTableByName } = require('./roastingSyncService');
const { syncDataKopiMentah, syncPengisianSilo } = require('./upbmSyncService');
const { syncGbbData } = require('./gbbSyncService');
const {
  PROD_TABLE_MAP, PA_TABLE_METADATA, DEFAULT_PA_SHEET_ID,
  getSpreadsheetId, fetchGoogleSheetBuffer,
} = require('../config/sheetConfig');

async function syncSingleTable(tableName, customSheetId, force = false, sheetBufferHashes = {}) {
  // 1. Khusus Roasting (REST API v4 + Lookback Window + UPSERT)
  if (['roasting_probat', 'roasting_scolari_1', 'roasting_scolari_2'].includes(tableName)) {
    const res = await syncRoastingTableByName(tableName, force);
    return {
      table: tableName,
      label: PROD_TABLE_MAP[tableName]?.title || tableName,
      pic: 'Produksi',
      tower: 'Non-Tower',
      imported: res.imported || 0,
      duplicates: res.updated || 0,
      message: res.message,
      success: true,
    };
  }

  // 2. Khusus UPBM (REST API v4 + Lookback Window + UPSERT)
  if (tableName === 'upbm_data_kopi_mentah') {
    const token = await getProdAccessToken();
    const res = await syncDataKopiMentah(token);
    const { syncAndScanRoastingOrUpbm } = require('./syncScannerBridge');
    await syncAndScanRoastingOrUpbm(tableName, token);
    return {
      table: tableName,
      label: 'Data Kopi Mentah UPBM',
      pic: 'RMW',
      tower: 'Non-Tower',
      imported: res.inserted || 0,
      duplicates: res.updated || 0,
      message: `Berhasil sinkronisasi UPBM Kopi Mentah: ${res.inserted} baru, ${res.updated} diperbarui.`,
      success: true,
    };
  }

  if (tableName === 'upbm_pengisian_silo') {
    const token = await getProdAccessToken();
    const res = await syncPengisianSilo(token);
    const { syncAndScanRoastingOrUpbm } = require('./syncScannerBridge');
    await syncAndScanRoastingOrUpbm(tableName, token);
    return {
      table: tableName,
      label: 'Laporan Pengisian Silo UPBM',
      pic: 'RMW',
      tower: 'Non-Tower',
      imported: res.inserted || 0,
      duplicates: res.updated || 0,
      message: `Berhasil sinkronisasi UPBM Pengisian Silo: ${res.inserted} baru, ${res.updated} diperbarui.`,
      success: true,
    };
  }

  // 3. Khusus GBB
  if (tableName === 'gbb_penerimaan' || tableName === 'gbb_transaksi_keluar') {
    const gbbRes = await syncGbbData();
    const isPenerimaan = tableName === 'gbb_penerimaan';
    const count = isPenerimaan ? gbbRes.insertedPenerimaan : gbbRes.insertedKeluar;
    return {
      table: tableName,
      label: isPenerimaan ? 'Penerimaan Kopi Mentah' : 'Pengeluaran ke UPBM',
      pic: 'RMW',
      tower: 'Non-Tower',
      imported: count || 0,
      duplicates: 0,
      message: `Sinkronisasi ${tableName} berhasil.`,
      success: true,
    };
  }

  // 3.5. Khusus FGW Distribusi & Pemakaian Kemasan
  if (tableName === 'pemakaian_kemasan_t1' || tableName === 'pemakaian_kemasan_t2') {
    return require('./pemakaianKemasSyncService').syncPemakaianKemasanTable(tableName, customSheetId);
  }
  if (tableName === 'proses_rework_t1' || tableName === 'proses_rework_t2') {
    return require('./prosesReworkSyncService').syncProsesReworkTable(tableName, customSheetId);
  }
  if (tableName === 'printer_label_t1' || tableName === 'printer_label_t2') {
    return require('./printerLabelSyncService').syncPrinterLabelTable(tableName, { forceFull: Boolean(force) });
  }
  if (tableName === 'qc_bkm') {
    return require('./qcBkmSyncService').syncQcBkmTable({ customSheetId, force: Boolean(force) });
  }
  if (['qc_roasting_probat', 'qc_roasting_scolari_1', 'qc_roasting_scolari_2'].includes(tableName)) {
    return require('./qcRoastingSyncService').syncQcRoastingSingle(tableName, { customSheetId, force: Boolean(force) });
  }
  if (tableName === 'fgw_distribusi' || tableName === 'fgw_incoming_kemas' || tableName === 'transfer_kopi_t1' || tableName === 'transfer_kopi_t2') {
    throw new Error(`Tabel (${tableName}) tidak menggunakan Live Sync — silakan gunakan fitur Upload File.`);
  }

  // 4. Standar untuk tabel-tabel normal (Extraction, Evap, Dryer, Packing, QC, PA)
  const isProd = Boolean(PROD_TABLE_MAP[tableName]);
  const isPa = Boolean(PA_TABLE_METADATA[tableName]);

  let targetId = customSheetId;
  let label = tableName;
  let pic = 'QC';
  let tower = 'Tower 1';
  let sheetName = null;

  if (isProd) {
    targetId = targetId || PROD_TABLE_MAP[tableName].sheetId;
    label = PROD_TABLE_MAP[tableName].title;
    pic = 'Produksi';
    tower = PROD_TABLE_MAP[tableName].tower;
    sheetName = PROD_TABLE_MAP[tableName].sheetName;
  } else if (isPa) {
    targetId = targetId || DEFAULT_PA_SHEET_ID;
    label = PA_TABLE_METADATA[tableName].title;
    pic = 'PA';
    tower = PA_TABLE_METADATA[tableName].tower;
    sheetName = PA_TABLE_METADATA[tableName].sheetName;
  } else {
    targetId = targetId || (tableName.endsWith('_t2') ? getSpreadsheetId('2') : getSpreadsheetId('1'));
    tower = tableName.endsWith('_t2') ? 'Tower 2' : 'Tower 1';
  }

  const [cntRows] = await pool.query(`SELECT 1 FROM \`${tableName}\` LIMIT 1`);
  const isDbEmpty = cntRows.length === 0;

  const buffer = await fetchGoogleSheetBuffer(targetId, { isQc: pic === 'QC' || pic === 'PA' });
  const hash = crypto.createHash('md5').update(buffer).digest('hex');
  const cacheKey = `${targetId}:${tableName}`;
  const unchanged = !force && !isDbEmpty && sheetBufferHashes[cacheKey] === hash;

  const res = unchanged
    ? { imported: 0, duplicates: 0, message: 'Data tabel mutakhir (tidak ada perubahan).' }
    : await bulkInsertExcelData(tableName, buffer, sheetName, { fullSheetSync: true });
  if (!unchanged) sheetBufferHashes[cacheKey] = hash;

  return {
    table: tableName,
    label,
    pic,
    tower,
    imported: res.imported || 0,
    duplicates: res.duplicates || 0,
    message: res.message,
    success: true,
  };
}

module.exports = {
  syncSingleTable,
};
