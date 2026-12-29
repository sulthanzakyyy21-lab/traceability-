const XLSX = require('xlsx');
const { fetchGbbSheetBuffer } = require('./gbbGoogleAuthService');
const { reconcileAndUpsertRows } = require('./specialSyncHelper');
const { ensureGbbSchema } = require('../db/migrations/createGbbTables');
const {
  GBB_IN_COLS, GBB_OUT_COLS,
  excelDateToISO, excelTimeToHHMMSS, parseGbbInboundRows, parseGbbOutboundRows,
} = require('./gbbDataParser');

const DEFAULT_GBB_SHEET_ID = process.env.GOOGLE_SHEET_GBB_ID || '12-KuVWk_kfvv9aM10y8BXrMuPJPiEcEAl8BSaKmHPxk';

async function syncGbbData(sheetId = DEFAULT_GBB_SHEET_ID) {
  await ensureGbbSchema();
  const buf = await fetchGbbSheetBuffer(sheetId);
  const wb = XLSX.read(buf, { type: 'buffer' });
  let insertedPenerimaan = 0;
  let insertedKeluar = 0;
  let errorPenerimaan = null;
  let errorKeluar = null;

  if (wb.Sheets['INPUT_PENERIMAAN_KOPI']) {
    try {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets['INPUT_PENERIMAAN_KOPI'], { header: 1 });
      const { validRows, sheetNums } = parseGbbInboundRows(rows);
      const resIn = await reconcileAndUpsertRows('gbb_penerimaan', GBB_IN_COLS, validRows, sheetNums, {
        keyCols: ['id_lot'], dateColName: 'tanggal_masuk', fullSheetSync: true,
      });
      insertedPenerimaan = resIn.inserted + resIn.updated;
    } catch (err) {
      errorPenerimaan = err.message;
      console.error('[GBB Sync] gbb_penerimaan gagal:', err.message);
    }
  }

  if (wb.Sheets['INPUT_TRANSAKSI_KELUAR']) {
    try {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets['INPUT_TRANSAKSI_KELUAR'], { header: 1 });
      const { validRows, sheetNums } = parseGbbOutboundRows(rows);
      const resOut = await reconcileAndUpsertRows('gbb_transaksi_keluar', GBB_OUT_COLS, validRows, sheetNums, {
        keyCols: ['id_keluar'], dateColName: 'tanggal_keluar', fullSheetSync: true,
      });
      insertedKeluar = resOut.inserted + resOut.updated;
    } catch (err) {
      errorKeluar = err.message;
      console.error('[GBB Sync] gbb_transaksi_keluar gagal:', err.message);
    }
  }

  const { syncAndScanGbbTable } = require('./syncScannerBridge');
  try {
    await syncAndScanGbbTable('gbb_penerimaan', wb);
  } catch (err) {
    console.error('[GBB Scan] gbb_penerimaan gagal:', err.message);
  }
  try {
    await syncAndScanGbbTable('gbb_transaksi_keluar', wb);
  } catch (err) {
    console.error('[GBB Scan] gbb_transaksi_keluar gagal:', err.message);
  }

  return {
    success: !errorPenerimaan || !errorKeluar,
    insertedPenerimaan,
    insertedKeluar,
    errorPenerimaan,
    errorKeluar,
  };
}

module.exports = {
  syncGbbData, DEFAULT_GBB_SHEET_ID,
  excelDateToISO, excelTimeToHHMMSS, parseGbbInboundRows, parseGbbOutboundRows,
};
