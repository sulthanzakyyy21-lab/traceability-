const MIN_SCAN_YEAR = 2025;
const MAX_STORED_ERRORS_PER_TABLE = 300;
const FORMULA_ERROR_REGEX = /^#(REF|DIV\/0|VALUE|NAME\?|N\/A|NUM|ERROR|NULL)!?$/i;

function isSpreadsheetFormulaError(val) {
  if (val === null || val === undefined) return false;
  return FORMULA_ERROR_REGEX.test(String(val).trim());
}

function isCorruptedDateString(raw) {
  if (raw === null || raw === undefined) return false;
  const s = String(raw).trim();
  if (!s) return false;
  if (s === '1/0/00' || s === '0/0/00' || s.includes('/00/') || s.startsWith('0000-00-00')) return true;
  if (s.startsWith('1899') || s.startsWith('1900') || s.startsWith('30/12/1899') || s.startsWith('12/30/1899') || s.startsWith('00/01/1900') || s.startsWith('1/0/1900')) return true;
  if (/^\d{4}-00(-00)?/.test(s) || /-00-/.test(s) || s.endsWith('-00')) return true;
  return false;
}

function extractYear(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getUTCFullYear();
    return y >= 2000 && y <= 2099 ? y : null;
  }
  if (typeof val === 'number' && val >= 40000 && val <= 55000) {
    const d = new Date(Math.round((val - 25569) * 86400 * 1000));
    const y = d.getUTCFullYear();
    return y >= 2000 && y <= 2099 ? y : null;
  }
  const s = String(val).trim();
  if (!s || s.startsWith('=') || isCorruptedDateString(s)) return null;
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const y = parseInt(iso[1], 10), m = parseInt(iso[2], 10), d = parseInt(iso[3], 10);
    return (y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31) ? y : null;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    const p1 = parseInt(dmy[1], 10), p2 = parseInt(dmy[2], 10), y = parseInt(dmy[3], 10);
    return (y >= 2000 && y <= 2099 && p1 >= 1 && p2 >= 1 && p1 <= 31 && p2 <= 31) ? y : null;
  }
  const dmy2 = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2})(?:\s|$)/);
  if (dmy2) {
    const p1 = parseInt(dmy2[1], 10), p2 = parseInt(dmy2[2], 10), y = 2000 + parseInt(dmy2[3], 10);
    return (y >= 2001 && y <= 2099 && p1 >= 1 && p2 >= 1 && p1 <= 31 && p2 <= 31) ? y : null;
  }
  const num = /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
  if (!isNaN(num) && num >= 40000 && num <= 55000) {
    const d = new Date(Math.round((num - 25569) * 86400 * 1000));
    return d.getUTCFullYear();
  }
  return null;
}

function extractYearHintFromBatch(val) {
  if (!val) return null;
  const m = String(val).trim().match(/\/(2[0-9])(?:[\s._-]*[A-Za-z])?$/);
  return m ? 2000 + parseInt(m[1], 10) : null;
}

function parseBatchNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const s = String(val).trim();
  if (!s || s === '-' || s.startsWith('=')) return null;
  if ((s.match(/\//g) || []).length > 1) return null;
  const slashMatch = s.match(/^(?:trial\s+)?[A-Za-z]?\s*(\d{1,4})[A-Za-z]?(?:[\s-_]+(?:trial|rework|sample|uji))?\s*\/\s*\d{2,4}(?:[\s._-]*[A-Za-z])?$/i);
  if (slashMatch) return parseInt(slashMatch[1], 10);
  const prefixTrial = s.match(/^trial\s+(\d{1,4})/i);
  if (prefixTrial) return parseInt(prefixTrial[1], 10);
  const leadMatch = s.match(/^[A-Za-z]?\s*(\d{1,4})(?:\s*[-_.]?\s*[A-Za-z])?(?:[\s-_]+(?:trial(?:\s*\d+)?|rework|hold|sample|uji(?:\s*coba)?))?(?:\s*\([^)]*\))?$/i);
  if (leadMatch) return parseInt(leadMatch[1], 10);
  return null;
}

function isRealNonEmptyValue(val) {
  if (val === null || val === undefined) return false;
  const s = String(val).trim();
  if (!s || s === '-' || /^0+(?:[.,]0+)?\s*%?$/.test(s) || s === '00:00:00' || s === '0:00:00') return false;
  if (s.startsWith('=') || s.startsWith('1899') || s.startsWith('1900') || s.startsWith('0000-00-00')) return false;
  if (s.startsWith('30/12/1899') || s.startsWith('12/30/1899') || s.startsWith('00/01/1900') || s.startsWith('1/0/1900')) return false;
  if (s === '1/0/00' || s === '0/0/00' || s.includes('/00/')) return false;
  return true;
}

function truncateRaw(val, maxLen = 120) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  return s.length > maxLen ? `${s.slice(0, maxLen - 3)}...` : s;
}

function makeIssue(item, sheetName, excelRow, severity, columnName, rawValue, reason, colLetter = null, issueYear = null, batchContext = null) {
  let sheetUrl = item.sheetUrl || null;
  if (item.sheetId) {
    const gid = item.gid !== undefined && item.gid !== null ? item.gid : '0';
    const base = `https://docs.google.com/spreadsheets/d/${item.sheetId}/edit#gid=${gid}`;
    if (excelRow) {
      const range = colLetter ? `${colLetter}${excelRow}` : `A${excelRow}`;
      sheetUrl = `${base}&range=${range}`;
    } else {
      sheetUrl = base;
    }
  }
  const maxYr = parseInt(getTodayWibDateString().slice(0, 4), 10);
  const yrNum = issueYear ? Number(issueYear) : null;
  const safeYear = yrNum && yrNum >= MIN_SCAN_YEAR && yrNum <= maxYr ? yrNum : null;
  return {
    table_name: item.key,
    division: item.division,
    pic: item.pic,
    table_label: item.label,
    sheet_name: sheetName || item.sheetName || '-',
    sheet_url: sheetUrl,
    excel_row: excelRow,
    issue_year: safeYear,
    batch_context: batchContext ? String(batchContext).slice(0, 255) : null,
    severity,
    column_name: columnName || null,
    raw_value: truncateRaw(rawValue),
    reason,
  };
}

const pad2 = (n) => String(n).padStart(2, '0');

function getTodayWibDateString() {
  const now = new Date();
  const wibTime = new Date(now.getTime() + 7 * 3600 * 1000);
  return wibTime.toISOString().slice(0, 10);
}

function parseNormalizedDate(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    const y = val.getFullYear();
    if (y < 2000 || y > 2035) return null;
    return `${y}-${pad2(val.getMonth() + 1)}-${pad2(val.getDate())}`;
  }
  const num = typeof val === 'number' ? val : (/^\d{5}(\.\d+)?$/.test(String(val).trim()) ? parseFloat(String(val).trim()) : NaN);
  if (!isNaN(num) && num >= 40000 && num <= 55000) {
    const d = new Date(Math.round((num - 25569) * 86400 * 1000));
    const y = d.getUTCFullYear();
    if (y < 2000 || y > 2035) return null;
    return d.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  if (!s || s.startsWith('=') || isCorruptedDateString(s)) return null;
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const y = parseInt(iso[1], 10);
    if (y < 2000 || y > 2035) return null;
    return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (dmy) {
    let p1 = parseInt(dmy[1], 10), p2 = parseInt(dmy[2], 10), yr = parseInt(dmy[3], 10);
    if (yr < 100) yr = 2000 + yr;
    if (yr < 2000 || yr > 2035) return null;
    if (p1 > 12 && p2 <= 12) return `${yr}-${pad2(p2)}-${pad2(p1)}`;
    if (p1 <= 12 && p2 > 12) return `${yr}-${pad2(p1)}-${pad2(p2)}`;
    if (p1 <= 31 && p2 <= 12) return `${yr}-${pad2(p2)}-${pad2(p1)}`;
  }
  return null;
}

function isRowFromTodayOrFuture(val, todayStr = getTodayWibDateString()) {
  const norm = parseNormalizedDate(val);
  return norm ? norm >= todayStr : false;
}

module.exports = {
  MIN_SCAN_YEAR,
  MAX_STORED_ERRORS_PER_TABLE,
  isSpreadsheetFormulaError,
  isCorruptedDateString,
  extractYear,
  extractYearHintFromBatch,
  parseBatchNumber,
  isRealNonEmptyValue,
  truncateRaw,
  makeIssue,
  getTodayWibDateString,
  parseNormalizedDate,
  isRowFromTodayOrFuture,
};
