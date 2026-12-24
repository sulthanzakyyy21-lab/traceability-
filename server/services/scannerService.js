const xlsx = require('xlsx');
const { fetchGoogleSheetBuffer } = require('../config/sheetConfig');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { fetchGbbSheetBuffer } = require('./gbbGoogleAuthService');
const { SCANNER_CATALOG, SCANNER_CATALOG_MAP } = require('../config/scannerCatalog');
const { scanExcelTable } = require('./scannerExcelEngine');
const { scanRoastingTable, scanUpbmTable } = require('./scannerRoastingUpbmEngine');
const { scanPrinterLabelTable } = require('./scannerPrinterLabelEngine');
const { scanGbbTable } = require('./scannerGbbEngine');
const { scanFgwFromDatabase } = require('./scannerFgwEngine');
const { scanTransferKopiFromDatabase } = require('./scannerTransferKopiEngine');
const { scanQcBkmTable } = require('./scannerQcBkmEngine');
const { scanQcRoastingTable } = require('./scannerQcRoastingEngine');
const {
  saveTableScanResult, loadPersistedScanResults, clearPersistedScanResults,
} = require('./scannerStorageService');

let scanState = { isScanning: false, cancelling: false, scope: null, completedCount: 0, totalCount: 0, currentTable: null, currentLabel: null, startedAt: null };
let scanCancelRequested = false;
let scanAbortController = null;

function getScanProgress() {
  return { ...scanState };
}

function cancelDataErrorScan() {
  if (!scanState.isScanning) {
    return { cancelled: false, message: 'Tidak ada proses pemindaian yang sedang berjalan.' };
  }
  scanCancelRequested = true;
  scanState.cancelling = true;
  scanState.currentLabel = 'Membatalkan pemindaian...';
  if (scanAbortController) {
    try { scanAbortController.abort(); } catch {}
  }
  return {
    cancelled: true,
    completedCount: scanState.completedCount,
    totalCount: scanState.totalCount,
    message: 'Permintaan pembatalan pemindaian diterima.',
  };
}

function resolveTargetItems({ scope = 'all', division = null, tableName = null } = {}) {
  if (tableName) {
    const item = SCANNER_CATALOG_MAP[tableName];
    if (!item) throw new Error(`Tabel "${tableName}" tidak terdaftar dalam katalog pemindaian.`);
    return [item];
  }
  if (division && division !== 'all') {
    const filtered = SCANNER_CATALOG.filter((c) => c.division.toLowerCase() === String(division).toLowerCase());
    if (filtered.length === 0) throw new Error(`Divisi "${division}" tidak ditemukan.`);
    return filtered;
  }
  if (scope && scope !== 'all') {
    if (SCANNER_CATALOG_MAP[scope]) return [SCANNER_CATALOG_MAP[scope]];
    const byDiv = SCANNER_CATALOG.filter((c) => c.division.toLowerCase() === String(scope).toLowerCase());
    if (byDiv.length > 0) return byDiv;
  }
  return [...SCANNER_CATALOG];
}

async function runDataErrorScan(options = {}) {
  if (scanState.isScanning) {
    throw new Error('Proses pemindaian sedang berlangsung. Tunggu hingga selesai.');
  }

  const targets = resolveTargetItems(options);
  if (!options.tableName && (!options.division || options.division === 'all')) {
    await clearPersistedScanResults(null, true);
  } else {
    for (const t of targets) await clearPersistedScanResults(t.key, true);
  }
  const startTime = Date.now();
  scanCancelRequested = false;
  scanAbortController = new AbortController();
  const signal = scanAbortController.signal;
  scanState = {
    isScanning: true,
    cancelling: false,
    scope: options.tableName || options.division || options.scope || 'all',
    completedCount: 0,
    totalCount: targets.length,
    currentTable: null,
    currentLabel: null,
    startedAt: new Date().toISOString(),
  };

  const excelWbCache = {};
  let gbbWbCache = null;
  let prodToken = null;
  let scannedErrors = 0;
  let scannedWarnings = 0;
  let affectedTables = 0;

  try {
    for (const item of targets) {
      if (scanCancelRequested || signal.aborted) break;
      scanState.currentTable = item.key;
      scanState.currentLabel = item.label;

      try {
        let res;
        if (item.pipeline === 'excel') {
          if (!excelWbCache[item.sheetId]) {
            const buf = await fetchGoogleSheetBuffer(item.sheetId, { isQc: item.isQc, signal });
            excelWbCache[item.sheetId] = xlsx.read(buf, { type: 'buffer', cellDates: true, cellNF: true, cellText: true });
          }
          res = scanExcelTable(item, excelWbCache[item.sheetId]);
        } else if (item.pipeline === 'roasting') {
          if (!prodToken) prodToken = await getProdAccessToken();
          res = await scanRoastingTable(item, prodToken);
        } else if (item.pipeline === 'upbm') {
          if (!prodToken) prodToken = await getProdAccessToken();
          res = await scanUpbmTable(item, prodToken);
        } else if (item.pipeline === 'printer_label') {
          if (!prodToken) prodToken = await getProdAccessToken();
          res = await scanPrinterLabelTable(item, prodToken);
        } else if (item.pipeline === 'gbb') {
          if (!gbbWbCache) {
            const buf = await fetchGbbSheetBuffer(item.sheetId, { signal });
            gbbWbCache = xlsx.read(buf, { type: 'buffer' });
          }
          res = scanGbbTable(item, gbbWbCache);
        } else if (item.pipeline === 'fgw') {
          res = await scanFgwFromDatabase(item);
        } else if (item.pipeline === 'transfer_kopi') {
          res = await scanTransferKopiFromDatabase(item);
        } else if (item.pipeline === 'qc_bkm') {
          res = await scanQcBkmTable(item, signal);
        } else if (item.pipeline === 'qc_roasting') {
          res = await scanQcRoastingTable(item, signal);
        }

        if (scanCancelRequested || signal.aborted) break;

        const saved = await saveTableScanResult(item, {
          sheetName: res.sheetName,
          totalRowsScanned: res.totalRowsScanned,
          issues: res.issues,
          failed: false,
        });
        const errCnt = saved?.errorCount || 0;
        const warnCnt = saved?.warningCount || 0;
        scannedErrors += errCnt;
        scannedWarnings += warnCnt;
        if (errCnt > 0 || warnCnt > 0) affectedTables++;
      } catch (tblErr) {
        if (scanCancelRequested || signal.aborted || tblErr?.name === 'AbortError') break;
        affectedTables++;
        await saveTableScanResult(item, {
          sheetName: item.sheetName,
          totalRowsScanned: 0,
          issues: [],
          failed: true,
          message: `Gagal mengakses spreadsheet: ${tblErr.message}`,
        });
      }

      scanState.completedCount++;
    }

    const wasCancelled = scanCancelRequested || signal.aborted;
    const persisted = await loadPersistedScanResults();
    return {
      success: true,
      cancelled: wasCancelled,
      scannedTableCount: scanState.completedCount,
      totalTargetCount: targets.length,
      scannedErrors,
      scannedWarnings,
      affectedTables,
      durationSeconds: `${((Date.now() - startTime) / 1000).toFixed(1)}s`,
      data: persisted,
    };
  } finally {
    scanCancelRequested = false;
    scanAbortController = null;
    scanState.isScanning = false;
    scanState.cancelling = false;
    scanState.currentTable = null;
    scanState.currentLabel = null;
  }
}

module.exports = { runDataErrorScan, cancelDataErrorScan, getScanProgress, resolveTargetItems };
