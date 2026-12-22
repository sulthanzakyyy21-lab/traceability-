const { getQcAccessToken } = require('./qcGoogleAuthService');
const { getTodayWibDateString, isSpreadsheetFormulaError } = require('./scannerHelpers');
const { fetchBkmValues, parseDmyDate } = require('./qcBkmSyncService');

const MIN_SCAN_YEAR = 2025;

function scanQcBkmRows(rawRows = [], options = {}) {
  const todayStr = options.todayStr || getTodayWibDateString();
  const issues = [];
  let totalRowsScanned = 0;

  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i] || [];
    const excelRow = i + 2;
    const noKed = String(r[0] ?? '').trim();
    const rawTgl = String(r[3] ?? '').trim();
    const noPol = String(r[4] ?? '').trim();
    const jenis = String(r[6] ?? '').trim();
    const kaAvg = String(r[15] ?? '').trim();
    const bijiOk = String(r[16] ?? '').trim();
    const fm = String(r[17] ?? '').trim();
    const status = String(r[38] ?? '').trim();

    if (!noKed && !rawTgl && !noPol && !jenis && !status) continue;

    const isoDate = parseDmyDate(rawTgl);
    if (isoDate && isoDate >= todayStr) continue;
    const issueYear = isoDate ? parseInt(isoDate.slice(0, 4), 10) : null;
    if (issueYear && issueYear < MIN_SCAN_YEAR) continue;

    totalRowsScanned++;

    const formulaIdx = r.findIndex((v) => isSpreadsheetFormulaError(v));
    if (formulaIdx !== -1) {
      issues.push({
        excelRow, issueYear, severity: 'error', column: `Kolom ${formulaIdx + 1}`,
        rawValue: String(r[formulaIdx]), reason: `Error rumus spreadsheet (${r[formulaIdx]})`,
      });
    }

    if (!isoDate) {
      issues.push({
        excelRow, issueYear: null, severity: 'error', column: 'Tanggal',
        rawValue: rawTgl || '(kosong)', reason: rawTgl ? `Format tanggal tidak valid ("${rawTgl}")` : 'Tanggal kosong',
      });
    }

    if (!noPol) {
      issues.push({
        excelRow, issueYear, severity: 'error', column: 'No. Kendaraan',
        rawValue: '(kosong)', reason: 'No. Kendaraan kosong',
      });
    }

    if (!kaAvg || !bijiOk || !fm || !status) {
      const missing = [!kaAvg && 'Kadar Air', !bijiOk && 'Biji OK', !fm && '% FM', !status && 'Status'].filter(Boolean);
      issues.push({
        excelRow, issueYear, severity: 'warning', column: missing[0],
        rawValue: noKed || noPol || '(kosong)', reason: `Parameter analisa kosong (${missing.join(', ')})`,
      });
    }
  }

  return { sheetName: 'BKM', totalRowsScanned, issues };
}

async function scanQcBkmTable(item, signal) {
  const token = await getQcAccessToken();
  const rawRows = await fetchBkmValues(item.sheetId, token, signal);
  return scanQcBkmRows(rawRows);
}

module.exports = { scanQcBkmRows, scanQcBkmTable };
