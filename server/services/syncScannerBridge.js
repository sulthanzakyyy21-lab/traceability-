/**
 * syncScannerBridge.js
 * Menghubungkan proses Sinkronisasi (Sync) dan Pemindaian Anomali (Scan)
 * dalam 1 langkah terpadu untuk seluruh 45 tabel tanpa unduh ulang ke Google Drive.
 */

const { SCANNER_CATALOG_MAP } = require('../config/scannerCatalog');
const { scanExcelTable } = require('./scannerExcelEngine');
const { scanFgwFromWorkbook } = require('./scannerFgwEngine');
const { scanTransferKopiFromDatabase } = require('./scannerTransferKopiEngine');
const { scanGbbTable } = require('./scannerGbbEngine');
const { scanRoastingTable, scanUpbmTable } = require('./scannerRoastingUpbmEngine');
const { scanPrinterLabelTable } = require('./scannerPrinterLabelEngine');
const { saveTableScanResult } = require('./scannerStorageService');
const { writeImportRejections } = require('../utils/importRejectionLogger');

/**
 * Auto-scan untuk 38 tabel berbasis workbook Excel (Produksi Non-Roasting, QC, PA).
 */
async function syncAndScanExcelTable(tableName, workbook, rejectedRows = []) {
  const catItem = SCANNER_CATALOG_MAP[tableName];
  if (!catItem) return;
  try {
    await writeImportRejections(tableName, rejectedRows, {
      division: catItem.division,
      pic: catItem.pic,
      label: catItem.label,
      sheetName: catItem.sheetName,
      sheetUrl: catItem.sheetUrl,
    });
    if (catItem.pipeline === 'transfer_kopi') {
      const scanRes = await scanTransferKopiFromDatabase(catItem);
      if (scanRes) await saveTableScanResult(catItem, scanRes);
    } else if (workbook) {
      const scanRes = catItem.pipeline === 'fgw'
        ? scanFgwFromWorkbook(catItem, workbook)
        : scanExcelTable(catItem, workbook);
      if (scanRes) {
        await saveTableScanResult(catItem, scanRes);
      }
    }
  } catch (err) {
    console.warn(`[SyncScannerBridge] Gagal auto-scan tabel ${tableName}:`, err.message);
  }
}

/**
 * Auto-scan untuk 2 tabel GBB (gbb_penerimaan, gbb_transaksi_keluar).
 */
async function syncAndScanGbbTable(tableName, workbook) {
  const catItem = SCANNER_CATALOG_MAP[tableName];
  if (!catItem || !workbook) return;
  try {
    const scanRes = scanGbbTable(catItem, workbook);
    if (scanRes) {
      await saveTableScanResult(catItem, scanRes);
    }
  } catch (err) {
    console.warn(`[SyncScannerBridge] Gagal auto-scan GBB ${tableName}:`, err.message);
  }
}

/**
 * Auto-scan untuk 3 tabel Roasting dan 2 tabel UPBM.
 */
async function syncAndScanRoastingOrUpbm(tableName, token) {
  const catItem = SCANNER_CATALOG_MAP[tableName];
  if (!catItem || !token) return;
  try {
    const scanRes = catItem.pipeline === 'upbm'
      ? await scanUpbmTable(catItem, token)
      : await scanRoastingTable(catItem, token);
    if (scanRes) {
      await saveTableScanResult(catItem, scanRes);
    }
  } catch (err) {
    console.warn(`[SyncScannerBridge] Gagal auto-scan Roasting/UPBM ${tableName}:`, err.message);
  }
}

async function syncAndScanPrinterLabel(tableName, token) {
  const catItem = SCANNER_CATALOG_MAP[tableName];
  if (!catItem || !token) return;
  try {
    const scanRes = await scanPrinterLabelTable(catItem, token);
    if (scanRes) await saveTableScanResult(catItem, scanRes);
  } catch (err) {
    console.warn(`[SyncScannerBridge] Gagal auto-scan Printer Label ${tableName}:`, err.message);
  }
}

module.exports = {
  syncAndScanExcelTable,
  syncAndScanGbbTable,
  syncAndScanRoastingOrUpbm,
  syncAndScanPrinterLabel,
};
