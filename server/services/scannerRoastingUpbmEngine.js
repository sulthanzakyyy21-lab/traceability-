const xlsx = require('xlsx');
const { parseDate, parseTime, parseDateTime, parseNum, cleanStr } = require('./roastingDataMapper');
const {
  MIN_SCAN_YEAR,
  isSpreadsheetFormulaError,
  isCorruptedDateString,
  extractYear,
  isRealNonEmptyValue,
  makeIssue,
  getTodayWibDateString,
  isRowFromTodayOrFuture,
  parseNormalizedDate,
} = require('./scannerHelpers');

const ROASTING_SPREADSHEET_ID = process.env.GOOGLE_SHEET_ROASTING_ID || '1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE';

async function fetchSheetValues(sheetTitle, range, token, retries = 3) {
  const encRange = encodeURIComponent(`'${sheetTitle}'!${range}`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${ROASTING_SPREADSHEET_ID}/values/${encRange}?valueRenderOption=FORMULA`;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const j = await res.json();
        return j.values || [];
      }
    } catch (_) { }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  throw new Error(`Gagal membaca sheet "${sheetTitle}" dari Google Sheets API.`);
}

function parseIntSafe(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string' && val.startsWith('=')) {
    const lit = val.trim().match(/^=\s*(\d+)$/);
    return lit ? parseInt(lit[1], 10) : null;
  }
  const n = parseInt(String(val).replace(/[^0-9-]/g, ''), 10);
  return isNaN(n) ? null : n;
}

function countRealCells(row) {
  let cnt = 0;
  for (const v of row) {
    if (isRealNonEmptyValue(v)) cnt++;
  }
  return cnt;
}

function collectFormulaErrors(item, sheetName, excelRow, row, colLabels) {
  const errs = [];
  for (let c = 0; c < row.length; c++) {
    if (isSpreadsheetFormulaError(row[c])) {
      const colName = colLabels[c] || `Kolom ${c + 1}`;
      const cLetter = xlsx.utils.encode_col(c);
      errs.push(makeIssue(item, sheetName, excelRow, 'error', colName, row[c], `Kesalahan rumus spreadsheet (${row[c]}) pada kolom "${colName}".`, cLetter));
    }
  }
  return errs;
}

async function scanRoastingTable(item, token) {
  const rows = await fetchSheetValues(item.sheetName, 'A2:AE', token);
  const issues = [];
  let totalRowsScanned = 0;
  let lastSeenYear = null;
  let lastSeenDate = null;
  const todayStr = getTodayWibDateString();
  const colLabels = ['Stamp', 'Tanggal', 'Shift', 'Team', 'Batch', 'Jenis Kopi', 'Mode', 'Start'];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const excelRow = i + 2;
    const realCount = countRealCells(r);
    const fErrs = collectFormulaErrors(item, item.sheetName, excelRow, r, colLabels);
    if (realCount === 0 && fErrs.length === 0) continue;

    const hasRoastIdentity = isRealNonEmptyValue(r[0]) || isRealNonEmptyValue(r[1])
      || isRealNonEmptyValue(r[2]) || isRealNonEmptyValue(r[3]) || isRealNonEmptyValue(r[7]);
    if (!hasRoastIdentity && fErrs.length === 0) continue;

    const tanggal = parseDate(r[1]);
    const normDate = parseNormalizedDate(r[1]) || parseNormalizedDate(tanggal);
    if (normDate) lastSeenDate = normDate;
    const effDate = normDate || lastSeenDate;
    const rowYear = extractYear(tanggal) || extractYear(parseDateTime(r[0]));
    if (rowYear) lastSeenYear = rowYear;
    const effYear = rowYear || (effDate ? parseInt(effDate.slice(0, 4), 10) : null) || lastSeenYear;
    if (effYear === null || effYear < MIN_SCAN_YEAR) continue;
    const hasRawDate = isRealNonEmptyValue(r[1]);
    const isTodayOrFuture = (normDate && normDate >= todayStr)
      || (!normDate && !hasRawDate && fErrs.length === 0 && lastSeenDate && lastSeenDate >= todayStr);
    if (isTodayOrFuture) continue;

    totalRowsScanned++;
    fErrs.forEach((e) => { e.issue_year = effYear; });
    issues.push(...fErrs);
    if (realCount < 2) continue;

    const batch = cleanStr(r[4]);
    const start = parseTime(r[7]);
    if (!tanggal) {
      const badMsg = isCorruptedDateString(r[1]) ? `Format tanggal rusak ("${r[1]}")` : (r[1] ? `Format tanggal tidak valid ("${r[1]}")` : 'Kolom Tanggal kosong');
      issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Tanggal', r[1], `${badMsg} — baris gagal masuk database.`, 'B', effYear));
    }
    if (!batch) {
      issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Batch', r[4], 'Nomor Batch kosong — baris gagal masuk database.', 'E', effYear));
    }
    if (!start) {
      issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Start', r[7], r[7] ? `Format jam Start tidak valid ("${r[7]}") — baris gagal masuk database.` : 'Kolom jam Start kosong — baris gagal masuk database.', 'H', effYear));
    }
  }

  return { sheetName: item.sheetName, totalRowsScanned, issues };
}

async function scanUpbmTable(item, token) {
  const isKopiMentah = item.key === 'upbm_data_kopi_mentah';
  const range = isKopiMentah ? 'A2:P' : 'A2:O';
  const rows = await fetchSheetValues(item.sheetName, range, token);
  const issues = [];
  let totalRowsScanned = 0;
  let lastSeenYear = null;
  let lastSeenDate = null;
  const todayStr = getTodayWibDateString();
  const colLabels = isKopiMentah
    ? ['Shift', 'Team', 'Silo Cell', 'Tanggal Inload', 'Jenis Kopi', 'Tgl Kedatangan', 'Quality', 'Moisture']
    : ['Stamp', 'Tanggal Inload', 'Shift', 'Team', 'Jenis Kopi', 'No Palet', 'Jam Mulai', 'Jam Selesai', 'Jml Karung', 'Silo Cell', 'Jenis Karung', 'Moisture'];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const excelRow = i + 2;
    const realCount = countRealCells(r);
    const fErrs = collectFormulaErrors(item, item.sheetName, excelRow, r, colLabels);
    if (realCount === 0 && fErrs.length === 0) continue;
    const hasUpbmIdentity = isKopiMentah
      ? (isRealNonEmptyValue(r[0]) || isRealNonEmptyValue(r[1]) || isRealNonEmptyValue(r[2]) || isRealNonEmptyValue(r[3]) || isRealNonEmptyValue(r[4]))
      : (isRealNonEmptyValue(r[0]) || isRealNonEmptyValue(r[1]) || isRealNonEmptyValue(r[2]) || isRealNonEmptyValue(r[4]) || isRealNonEmptyValue(r[5]));
    if (!hasUpbmIdentity && fErrs.length === 0) continue;

    const rawDate = isKopiMentah ? r[3] : r[1];
    const parsedDate = parseDate(rawDate);
    const normDate = parseNormalizedDate(rawDate) || parseNormalizedDate(parsedDate);
    if (normDate) lastSeenDate = normDate;
    const effDate = normDate || lastSeenDate;
    const rowYear = extractYear(parsedDate) || (!isKopiMentah ? extractYear(parseDateTime(r[0])) : null);
    if (rowYear) lastSeenYear = rowYear;
    const effYear = rowYear || (effDate ? parseInt(effDate.slice(0, 4), 10) : null) || lastSeenYear;
    if (effYear === null || effYear < MIN_SCAN_YEAR) continue;
    const hasRawDate = isRealNonEmptyValue(rawDate);
    const isTodayOrFuture = (normDate && normDate >= todayStr)
      || (!normDate && !hasRawDate && fErrs.length === 0 && lastSeenDate && lastSeenDate >= todayStr);
    if (isTodayOrFuture) continue;

    totalRowsScanned++;
    fErrs.forEach((e) => { e.issue_year = effYear; });
    issues.push(...fErrs);
    if (realCount < 2) continue;

    if (isKopiMentah) {
      if (!parseIntSafe(r[2])) issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Silo Cell', r[2], 'Nomor Silo Cell kosong atau bukan angka — baris gagal masuk database.', 'C', effYear));
      if (!parsedDate) issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Tanggal Inload', r[3], 'Tanggal Inload kosong atau format tanggal rusak — baris gagal masuk database.', 'D', effYear));
      if (!cleanStr(r[4])) issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Jenis Kopi', r[4], 'Jenis Kopi kosong — baris gagal masuk database.', 'E', effYear));
      const moist = parseNum(r[7]);
      if (moist !== null && (moist < 0 || moist > 200)) {
        issues.push(makeIssue(item, item.sheetName, excelRow, 'warning', 'Moisture', r[7], `Nilai kadar air di luar rentang wajar (${r[7]}%) — sistem mengosongkan nilai.`, 'H', effYear));
      }
    } else {
      if (!parsedDate) issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Tanggal Inload', r[1], 'Tanggal Inload kosong atau format tanggal rusak — baris gagal masuk database.', 'B', effYear));
      if (!cleanStr(r[5])) issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'No Palet', r[5], 'Nomor Palet kosong — baris gagal masuk database.', 'F', effYear));
      if (!parseIntSafe(r[9])) issues.push(makeIssue(item, item.sheetName, excelRow, 'error', 'Silo Cell', r[9], 'Nomor Silo Cell kosong atau bukan angka — baris gagal masuk database.', 'J', effYear));
    }
  }

  return { sheetName: item.sheetName, totalRowsScanned, issues };
}

module.exports = { scanRoastingTable, scanUpbmTable };
