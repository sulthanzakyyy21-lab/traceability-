const XLSX = require('xlsx');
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

function parseGbbDate(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !isNaN(val.getTime())) return parseNormalizedDate(val);
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) return val.trim().split('T')[0];
  const num = typeof val === 'number' ? val : (/^\d{5}(\.\d+)?$/.test(String(val).trim()) ? parseFloat(String(val).trim()) : NaN);
  if (!isNaN(num) && num >= 40000 && num <= 55000) {
    const d = new Date(Math.round((num - 25569) * 86400 * 1000));
    return d.toISOString().split('T')[0];
  }
  return parseNormalizedDate(val);
}

function scanGbbTable(item, workbook) {
  const sheet = workbook.Sheets[item.sheetName];
  if (!sheet) {
    return {
      sheetName: item.sheetName,
      totalRowsScanned: 0,
      issues: [makeIssue(item, item.sheetName, 1, 'error', null, null, `Sheet "${item.sheetName}" tidak ditemukan di spreadsheet GBB.`)],
    };
  }

  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
  const isPenerimaan = item.key === 'gbb_penerimaan';
  const keyColLabel = isPenerimaan ? 'ID Lot' : 'ID Keluar';
  const dateIdx = isPenerimaan ? 1 : 2;
  const dateColLabel = isPenerimaan ? 'Tanggal Masuk' : 'Tanggal Keluar';
  const weightIdx = isPenerimaan ? 13 : 10;
  const weightColLabel = isPenerimaan ? 'Berat Netto' : 'Kg Keluar';

  const issues = [];
  let totalRowsScanned = 0;
  let lastSeenYear = null;
  let lastSeenDate = null;
  const todayStr = getTodayWibDateString();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0) continue;
    const excelRow = i + 1;

    let nonEmpty = 0;
    const fErrs = [];
    for (let c = 0; c < r.length; c++) {
      if (isSpreadsheetFormulaError(r[c])) {
        fErrs.push({ col: `Kolom ${c + 1}`, raw: r[c], colLetter: XLSX.utils.encode_col(c) });
      }
      if (isRealNonEmptyValue(r[c])) nonEmpty++;
    }
    if (nonEmpty === 0 && fErrs.length === 0) continue;

    const parsedDate = parseGbbDate(r[dateIdx]);
    const normDate = parseNormalizedDate(r[dateIdx]) || parseNormalizedDate(parsedDate);
    if (normDate) lastSeenDate = normDate;
    const effDate = normDate || lastSeenDate;
    const rowYear = extractYear(parsedDate) || extractYear(r[dateIdx]);
    if (rowYear) lastSeenYear = rowYear;
    const effYear = rowYear || (effDate ? parseInt(effDate.slice(0, 4), 10) : null) || lastSeenYear;
    if (effYear === null || effYear < MIN_SCAN_YEAR) continue;
    const hasRawDate = isRealNonEmptyValue(r[dateIdx]);
    const isTodayOrFuture = (normDate && normDate >= todayStr)
      || (!normDate && !hasRawDate && fErrs.length === 0 && lastSeenDate && lastSeenDate >= todayStr);
    if (isTodayOrFuture) continue;

    totalRowsScanned++;
    for (const fe of fErrs) {
      issues.push(makeIssue(item, item.sheetName, excelRow, 'error', fe.col, fe.raw, `Error rumus (${fe.raw})`, fe.colLetter, effYear));
    }
    if (nonEmpty < 2) continue;

    const keyVal = r[0] !== undefined && r[0] !== null ? String(r[0]).trim() : '';
    if (!keyVal) {
      issues.push(makeIssue(item, item.sheetName, excelRow, 'error', keyColLabel, r[0], `${keyColLabel} kosong`, 'A', effYear));
    } else if (keyVal.includes('\n') || keyVal.length > 100) {
      const lineCount = keyVal.split(/\r?\n/).length;
      const first = keyVal.split(/\r?\n/)[0].trim();
      issues.push(makeIssue(
        item, item.sheetName, excelRow, 'warning', keyColLabel, keyVal.slice(0, 120),
        `${keyColLabel} berisi ${lineCount} baris teks (${keyVal.length} karakter) dalam 1 sel; sistem memakai baris pertama "${first}"`,
        'A', effYear
      ));
    }

    if (!parsedDate) {
      const rawD = r[dateIdx];
      const msg = isCorruptedDateString(rawD)
        ? `Format ${dateColLabel} rusak ("${rawD}")`
        : (rawD ? `Format ${dateColLabel} tidak valid ("${rawD}")` : `${dateColLabel} kosong`);
      issues.push(makeIssue(item, item.sheetName, excelRow, 'error', dateColLabel, rawD, msg, XLSX.utils.encode_col(dateIdx), effYear));
    }

    const rawWeight = r[weightIdx];
    if (rawWeight !== undefined && rawWeight !== null && String(rawWeight).trim() !== '' && String(rawWeight).trim() !== '-' && !isSpreadsheetFormulaError(rawWeight)) {
      const wNum = parseFloat(String(rawWeight).replace(',', '.'));
      if (isNaN(wNum)) {
        issues.push(makeIssue(item, item.sheetName, excelRow, 'warning', weightColLabel, rawWeight, `${weightColLabel} bukan angka ("${rawWeight}")`, XLSX.utils.encode_col(weightIdx), effYear));
      }
    }
  }

  return { sheetName: item.sheetName, totalRowsScanned, issues };
}

module.exports = { scanGbbTable };
