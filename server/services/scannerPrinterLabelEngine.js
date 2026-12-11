const { google } = require('googleapis');
const {
  MIN_SCAN_YEAR, isSpreadsheetFormulaError, isCorruptedDateString, extractYear,
  extractYearHintFromBatch, isRealNonEmptyValue, makeIssue,
  getTodayWibDateString, parseNormalizedDate,
} = require('./scannerHelpers');
const { extractPrinterBatchNum } = require('./printerLabelSyncService');

const CHUNK_READ_ROWS = 25000;
const CHECK_COLS = [
  { idx: 0, name: 'Stamp', letter: 'A' },
  { idx: 5, name: 'Tanggal Produksi', letter: 'F' },
  { idx: 6, name: 'Batch / Final tank', letter: 'G' },
  { idx: 7, name: 'No Karton', letter: 'H' },
  { idx: 10, name: 'Jam', letter: 'K' },
];

/**
 * Memindai array baris mentah (A..O) tab Data Hasil Printer Label (T1/T2) secara cepat & read-only.
 */
function scanPrinterLabelRows(item, rows, startRow = 2, todayStr = getTodayWibDateString()) {
  const issues = [];
  let totalRowsScanned = 0;
  let lastSeenYear = null;
  let lastSeenDate = null;
  let prevBatchNum = null;

  for (let i = 0; i < (rows || []).length; i++) {
    const excelRow = startRow + i;
    const r = rows[i] || [];
    const stampRaw = r[0] != null ? String(r[0]).trim() : '';
    const prodRaw = r[1] != null ? String(r[1]).trim() : '';
    const tglRaw = r[5] != null ? String(r[5]).trim() : '';
    const batchRaw = r[6] != null ? String(r[6]).trim() : '';
    const kartonRaw = r[7] != null ? String(r[7]).trim() : '';
    const jamRaw = r[10] != null ? String(r[10]).trim() : '';

    if (!stampRaw && !prodRaw && !tglRaw && !batchRaw && !kartonRaw) continue;
    if (!isRealNonEmptyValue(stampRaw) && !isRealNonEmptyValue(tglRaw) && !isRealNonEmptyValue(batchRaw)) continue;

    const rowNormDate = parseNormalizedDate(tglRaw) || parseNormalizedDate(stampRaw);
    if (rowNormDate) lastSeenDate = rowNormDate;
    const effDate = rowNormDate || lastSeenDate;

    let rowYear = extractYear(tglRaw) || extractYear(stampRaw) || extractYearHintFromBatch(batchRaw);
    if (rowYear) lastSeenYear = rowYear;
    const effectiveYear = rowYear || (effDate ? parseInt(effDate.slice(0, 4), 10) : null) || lastSeenYear;
    if (effectiveYear !== null && effectiveYear < MIN_SCAN_YEAR) continue;

    const isTodayOrFuture = (rowNormDate && rowNormDate >= todayStr)
      || (!rowNormDate && !isRealNonEmptyValue(tglRaw) && lastSeenDate && lastSeenDate >= todayStr);
    if (isTodayOrFuture) continue;

    totalRowsScanned++;
    const parsedBatchNum = extractPrinterBatchNum(batchRaw);
    const rowBatchCtx = parsedBatchNum ? String(parsedBatchNum) : (batchRaw && prevBatchNum ? String(prevBatchNum) : null);
    if (parsedBatchNum) prevBatchNum = parsedBatchNum;

    const push = (sev, col, raw, msg, letter) => {
      issues.push(makeIssue(item, item.sheetName, excelRow, sev, col, raw, msg, letter, effectiveYear, rowBatchCtx));
    };

    for (const c of CHECK_COLS) {
      const val = r[c.idx] != null ? String(r[c.idx]).trim() : '';
      if (isSpreadsheetFormulaError(val)) {
        push('error', c.name, val, `Kesalahan rumus spreadsheet (${val}) pada kolom "${c.name}".`, c.letter);
      }
    }

    if (tglRaw && !isSpreadsheetFormulaError(tglRaw)) {
      if (isCorruptedDateString(tglRaw) || !extractYear(tglRaw)) {
        push('error', 'Tanggal Produksi', tglRaw, `Format tanggal tidak valid ("${tglRaw}") pada kolom "Tanggal Produksi".`, 'F');
      }
    }

    const hasActiveContent = isRealNonEmptyValue(prodRaw) || isRealNonEmptyValue(kartonRaw) || isRealNonEmptyValue(jamRaw);
    if (!batchRaw && hasActiveContent) {
      push('error', 'Batch / Final tank', null, 'Nomor Batch kosong pada baris aktif — baris gagal terhubung ke trace batch.', 'G');
    } else if (batchRaw && !isSpreadsheetFormulaError(batchRaw) && !parsedBatchNum && hasActiveContent) {
      push('error', 'Batch / Final tank', batchRaw, `Format nomor batch tidak valid ("${batchRaw}") — periksa salah ketik nomor batch.`, 'G');
    }
  }

  return { sheetName: item.sheetName, totalRowsScanned, issues };
}

async function scanPrinterLabelTable(item, token) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: token });
  const sheets = google.sheets({ version: 'v4', auth });

  const colGRes = await sheets.spreadsheets.values.get({ spreadsheetId: item.sheetId, range: `'${item.sheetName}'!G:G` });
  const colGVals = colGRes.data.values || [];
  let lastDataRow = 1;
  for (let i = colGVals.length - 1; i >= 1; i--) {
    if (colGVals[i] && colGVals[i][0] && String(colGVals[i][0]).trim() !== '') {
      lastDataRow = i + 1;
      break;
    }
  }
  if (lastDataRow < 2) return { sheetName: item.sheetName, totalRowsScanned: 0, issues: [] };

  const allIssues = [];
  let totalRowsScanned = 0;
  for (let r = 2; r <= lastDataRow; r += CHUNK_READ_ROWS) {
    const rEnd = Math.min(lastDataRow, r + CHUNK_READ_ROWS - 1);
    const valRes = await sheets.spreadsheets.values.get({ spreadsheetId: item.sheetId, range: `'${item.sheetName}'!A${r}:K${rEnd}` });
    const chunkRes = scanPrinterLabelRows(item, valRes.data.values || [], r);
    totalRowsScanned += chunkRes.totalRowsScanned;
    for (const iss of chunkRes.issues) allIssues.push(iss);
  }
  return { sheetName: item.sheetName, totalRowsScanned, issues: allIssues };
}

module.exports = { scanPrinterLabelRows, scanPrinterLabelTable };
