const { getQcAccessToken } = require('./qcGoogleAuthService');
const { getTodayWibDateString, isSpreadsheetFormulaError } = require('./scannerHelpers');
const { fetchQcRoastingTab, LIVE_SYNC_MIN_DATE } = require('./qcRoastingSyncService');
const { parseRoastQcDate } = require('../utils/qcRoastingParser');

function scanQcRoastingRows(rawRows = [], options = {}) {
  const todayStr = options.todayStr || getTodayWibDateString();
  const minDate = options.minDate || LIVE_SYNC_MIN_DATE;
  const issues = [];
  let totalRowsScanned = 0;

  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i] || [];
    const excelRow = i + 2;
    const rawTgl = String(r[1] ?? '').trim();
    const rawSilo = String(r[2] ?? '').trim();
    const rawBatch = String(r[5] ?? '').trim();
    const rawProd = String(r[7] ?? '').trim();
    const colQc = String(r[9] ?? '').trim();
    const ka = String(r[10] ?? '').trim();
    const ph = String(r[11] ?? '').trim();
    const brix = String(r[12] ?? '').trim();

    if (!rawTgl && !rawBatch && !rawProd && !colQc && !ka && !ph) continue;

    const isoDate = parseRoastQcDate(rawTgl);
    if (isoDate && isoDate >= todayStr) continue;
    if (isoDate && isoDate < minDate) continue;

    totalRowsScanned++;
    const issueYear = isoDate ? parseInt(isoDate.slice(0, 4), 10) : null;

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

    if (!rawSilo || isNaN(parseInt(rawSilo, 10))) {
      issues.push({
        excelRow, issueYear, severity: 'error', column: 'Silo Degassing',
        rawValue: rawSilo || '(kosong)', reason: 'Silo Degassing kosong / tidak valid',
      });
    }

    if (!colQc || !ka || !ph || !brix) {
      const missing = [!colQc && 'Colorette QC', !ka && 'Kadar Air', !ph && 'pH', !brix && 'Brix'].filter(Boolean);
      issues.push({
        excelRow, issueYear, severity: 'warning', column: missing[0],
        rawValue: rawBatch || rawProd || '(kosong)', reason: `Parameter analisa kosong (${missing.join(', ')})`,
      });
    }
  }

  return { sheetName: options.sheetName || 'PROBAT', totalRowsScanned, issues };
}

async function scanQcRoastingTable(item, signal) {
  const token = await getQcAccessToken();
  const rawRows = await fetchQcRoastingTab(item.sheetId, item.sheetName, token, signal);
  return scanQcRoastingRows(rawRows, { sheetName: item.sheetName });
}

module.exports = { scanQcRoastingRows, scanQcRoastingTable };
