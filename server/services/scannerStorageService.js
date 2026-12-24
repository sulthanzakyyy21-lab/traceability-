const pool = require('../db');
const { DIVISIONS, SCANNER_CATALOG } = require('../config/scannerCatalog');
const { MAX_STORED_ERRORS_PER_TABLE } = require('./scannerHelpers');
const { initWhitelistTable, getWhitelistKeySet, getWhitelistedRows, filterWhitelistedIssues } = require('./scannerWhitelistService');

let initialized = false;

async function initScannerTables() {
  if (initialized) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS scan_table_status (
    table_name VARCHAR(80) PRIMARY KEY, division VARCHAR(30) NOT NULL, pic VARCHAR(30) NOT NULL,
    label VARCHAR(120) NOT NULL, sheet_name VARCHAR(150) DEFAULT NULL, sheet_url TEXT DEFAULT NULL,
    total_rows_scanned INT NOT NULL DEFAULT 0, error_count INT NOT NULL DEFAULT 0, warning_count INT NOT NULL DEFAULT 0,
    status ENUM('clean','warning','error','failed','unscanned') NOT NULL DEFAULT 'unscanned',
    scan_message TEXT DEFAULT NULL, last_scanned_at DATETIME DEFAULT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS scan_error_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, table_name VARCHAR(80) NOT NULL, division VARCHAR(30) NOT NULL,
    pic VARCHAR(30) NOT NULL, table_label VARCHAR(120) NOT NULL, sheet_name VARCHAR(150) DEFAULT NULL,
    sheet_url TEXT DEFAULT NULL, excel_row INT NOT NULL, issue_year SMALLINT DEFAULT NULL,
    batch_context VARCHAR(255) DEFAULT NULL,
    severity ENUM('error','warning') NOT NULL DEFAULT 'error',
    column_name VARCHAR(100) DEFAULT NULL, raw_value VARCHAR(255) DEFAULT NULL, reason TEXT NOT NULL,
    scanned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_scan_tbl (table_name), INDEX idx_scan_div (division)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const [yrCol] = await pool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scan_error_logs' AND COLUMN_NAME = 'issue_year' LIMIT 1`
  );
  if (yrCol.length === 0) {
    await pool.query('ALTER TABLE scan_error_logs ADD COLUMN issue_year SMALLINT DEFAULT NULL AFTER excel_row');
  }
  const [bcCol] = await pool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'scan_error_logs' AND COLUMN_NAME = 'batch_context' LIMIT 1`
  );
  if (bcCol.length === 0) {
    await pool.query('ALTER TABLE scan_error_logs ADD COLUMN batch_context VARCHAR(255) DEFAULT NULL AFTER issue_year');
  }
  await initWhitelistTable();
  initialized = true;
}

async function saveTableScanResult(item, result) {
  await initScannerTables();
  const wlKeys = await getWhitelistKeySet(item.key);
  const issues = filterWhitelistedIssues(result.issues || [], wlKeys);
  const errorCount = issues.filter((x) => x.severity === 'error').length;
  const warningCount = issues.filter((x) => x.severity === 'warning').length;
  let status = result.failed ? 'failed' : (errorCount > 0 ? 'error' : (warningCount > 0 ? 'warning' : 'clean'));

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute("DELETE FROM scan_error_logs WHERE table_name = ? AND reason NOT LIKE '[IMPORT]%'", [item.key]);
    if (item.key.startsWith('pemakaian_kemasan_') || item.pipeline === 'qc_roasting') {
      await conn.execute("DELETE FROM scan_error_logs WHERE table_name = ? AND reason LIKE '[IMPORT] Baris tidak lengkap%'", [item.key]);
    }
    const sortedIssues = [...issues].sort((a, b) => (Number(b.excel_row || 0) - Number(a.excel_row || 0)));
    const toStore = sortedIssues.slice(0, MAX_STORED_ERRORS_PER_TABLE);
    if (toStore.length > 0) {
      const coveredRows = [...new Set(toStore.map((x) => Number(x.excel_row)).filter((n) => Number.isInteger(n) && n > 0))];
      for (let i = 0; i < coveredRows.length; i += 200) {
        const batch = coveredRows.slice(i, i + 200);
        await conn.execute(
          `DELETE FROM scan_error_logs WHERE table_name = ? AND reason LIKE '[IMPORT]%' AND excel_row IN (${batch.map(() => '?').join(',')})`,
          [item.key, ...batch]
        );
      }
      for (let i = 0; i < toStore.length; i += 150) {
        const chunk = toStore.slice(i, i + 150);
        const ph = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
        const params = chunk.flatMap((x) => [
          x.table_name, x.division, x.pic, x.table_label, x.sheet_name,
          x.sheet_url, x.excel_row, x.issue_year || null, x.batch_context || null, x.severity, x.column_name, x.raw_value, x.reason,
        ]);
        await conn.execute(`INSERT INTO scan_error_logs (table_name, division, pic, table_label, sheet_name, sheet_url, excel_row, issue_year, batch_context, severity, column_name, raw_value, reason) VALUES ${ph}`, params);
      }
    }
    const [impCounts] = await conn.execute(
      "SELECT severity, COUNT(*) as cnt FROM scan_error_logs WHERE table_name = ? AND reason LIKE '[IMPORT]%' GROUP BY severity",
      [item.key]
    );
    let impErr = 0, impWarn = 0;
    for (const ic of impCounts) {
      if (ic.severity === 'error') impErr += Number(ic.cnt || 0);
      else impWarn += Number(ic.cnt || 0);
    }
    const totalErr = errorCount + impErr;
    const totalWarn = warningCount + impWarn;
    status = result.failed ? 'failed' : (totalErr > 0 ? 'error' : (totalWarn > 0 ? 'warning' : 'clean'));
    const msg = result.failed
      ? (result.message || null)
      : (totalErr === 0 && totalWarn === 0
        ? `Bersih (${result.totalRowsScanned || 0} baris dipindai sejak 2025).`
        : `Ditemukan ${totalErr} error & ${totalWarn} peringatan dari ${result.totalRowsScanned || 0} baris.`);
    await conn.execute(
      `INSERT INTO scan_table_status (table_name, division, pic, label, sheet_name, sheet_url, total_rows_scanned, error_count, warning_count, status, scan_message, last_scanned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE division=VALUES(division), pic=VALUES(pic), label=VALUES(label), sheet_name=VALUES(sheet_name), sheet_url=VALUES(sheet_url), total_rows_scanned=VALUES(total_rows_scanned), error_count=VALUES(error_count), warning_count=VALUES(warning_count), status=VALUES(status), scan_message=VALUES(scan_message), last_scanned_at=NOW()`,
      [item.key, item.division, item.pic, item.label, result.sheetName || item.sheetName || null, item.sheetUrl || null, result.totalRowsScanned || 0, totalErr, totalWarn, status, msg]
    );
    await conn.commit();
    return { errorCount: totalErr, warningCount: totalWarn, status };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function loadPersistedScanResults() {
  await initScannerTables();
  const [statusRows] = await pool.query('SELECT * FROM scan_table_status');
  const [issueRows] = await pool.query('SELECT * FROM scan_error_logs ORDER BY table_name, excel_row DESC, id DESC');
  const wlRows = await getWhitelistedRows();

  const statusMap = Object.fromEntries(statusRows.map((r) => [r.table_name, r]));
  const issuesByTable = {}, wlByTable = {};
  for (const row of issueRows) {
    if (!issuesByTable[row.table_name]) issuesByTable[row.table_name] = [];
    issuesByTable[row.table_name].push(row);
  }
  for (const w of wlRows) {
    if (!wlByTable[w.table_name]) wlByTable[w.table_name] = [];
    wlByTable[w.table_name].push(w);
  }

  let latestScan = null;
  const tables = SCANNER_CATALOG.map((item) => {
    const st = statusMap[item.key];
    if (st?.last_scanned_at && (!latestScan || new Date(st.last_scanned_at) > new Date(latestScan))) {
      latestScan = st.last_scanned_at;
    }
    const tableIssues = issuesByTable[item.key] || [];
    const dbErr = tableIssues.filter((x) => x.severity === 'error').length;
    const dbWarn = tableIssues.filter((x) => x.severity === 'warning').length;
    const errorCount = st ? Math.max(Number(st.error_count), dbErr) : dbErr;
    const warningCount = st ? Math.max(Number(st.warning_count), dbWarn) : dbWarn;
    let status = st ? st.status : (tableIssues.length > 0 ? (dbErr > 0 ? 'error' : 'warning') : 'unscanned');
    if (st && st.status === 'clean' && tableIssues.length > 0) status = dbErr > 0 ? 'error' : 'warning';

    const wlIssues = wlByTable[item.key] || [];
    return {
      table_name: item.key, label: item.label, division: item.division, pic: item.pic, tower: item.tower,
      sheet_name: st?.sheet_name || item.sheetName || '-', sheet_url: st?.sheet_url || item.sheetUrl || null,
      total_rows_scanned: st ? Number(st.total_rows_scanned) : 0, error_count: errorCount, warning_count: warningCount,
      status, scan_message: st ? st.scan_message : null, last_scanned_at: st ? st.last_scanned_at : null,
      issues: tableIssues, whitelisted_issues: wlIssues, whitelisted_count: wlIssues.length,
    };
  });

  const divisionSummary = DIVISIONS.map((div) => {
    const list = tables.filter((t) => t.division === div);
    return {
      division: div, totalTables: list.length,
      scannedTables: list.filter((t) => t.status !== 'unscanned').length,
      problemTables: list.filter((t) => t.error_count > 0 || t.warning_count > 0 || t.status === 'failed').length,
      errorCount: list.reduce((s, t) => s + t.error_count, 0),
      warningCount: list.reduce((s, t) => s + t.warning_count, 0),
      failedCount: list.filter((t) => t.status === 'failed').length,
    };
  });

  return {
    lastScannedAt: latestScan, totalTables: tables.length,
    scannedTables: tables.filter((t) => t.status !== 'unscanned').length,
    problemTables: tables.filter((t) => t.error_count > 0 || t.warning_count > 0 || t.status === 'failed').length,
    totalErrors: tables.reduce((s, t) => s + t.error_count, 0),
    totalWarnings: tables.reduce((s, t) => s + t.warning_count, 0),
    divisionSummary, tables,
  };
}

async function clearPersistedScanResults(tableName = null, includeImport = true) {
  await initScannerTables();
  if (tableName) {
    const clause = includeImport ? '' : " AND reason NOT LIKE '[IMPORT]%'";
    await pool.execute(`DELETE FROM scan_error_logs WHERE table_name = ?${clause}`, [tableName]);
    await pool.execute('DELETE FROM scan_table_status WHERE table_name = ?', [tableName]);
  } else if (!includeImport) {
    await pool.query("DELETE FROM scan_error_logs WHERE reason NOT LIKE '[IMPORT]%'");
    await pool.query('TRUNCATE TABLE scan_table_status');
  } else {
    await pool.query('TRUNCATE TABLE scan_error_logs');
    await pool.query('TRUNCATE TABLE scan_table_status');
  }
}

module.exports = {
  initScannerTables, saveTableScanResult, loadPersistedScanResults, clearPersistedScanResults,
};
