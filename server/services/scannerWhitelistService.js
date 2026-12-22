const { z } = require('zod');
const pool = require('../db');
const { SCANNER_CATALOG_MAP } = require('../config/scannerCatalog');
let wlInitialized = false;
const ROLE_TO_AREA = { produksi: 'Produksi', qc: 'QC', pa: 'PA', rmw: 'RMW', fgw: 'FGW' };

const WhitelistApproveSchema = z.object({
  table_name: z.string().min(1).max(80), excel_row: z.coerce.number().int().min(1).max(1000000),
  column_name: z.string().max(100).optional().nullable().default(''), raw_value: z.string().max(255).optional().nullable().default(''),
  severity: z.enum(['error', 'warning']).optional().default('error'), reason: z.string().max(2000).optional().nullable().default(''),
  issue_year: z.coerce.number().int().min(2000).max(2100).optional().nullable(),
  batch_context: z.string().max(255).optional().nullable(), sheet_url: z.string().max(1000).optional().nullable(),
});

function makeWhitelistKey(tableName, excelRow, columnName, rawValue) {
  return `${String(tableName || '').trim()}|${Number(excelRow) || 0}|${String(columnName || '').trim().toLowerCase()}|${String(rawValue ?? '').trim().slice(0, 191)}`;
}

function canUserWhitelistDivision(user, division) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Boolean(ROLE_TO_AREA[user.role] && division && ROLE_TO_AREA[user.role] === division);
}

async function initWhitelistTable(dbPool = pool) {
  if (wlInitialized && dbPool === pool) return;
  await dbPool.query(`CREATE TABLE IF NOT EXISTS scan_error_whitelist (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, table_name VARCHAR(80) NOT NULL, division VARCHAR(30) NOT NULL,
    excel_row INT NOT NULL, column_name VARCHAR(100) NOT NULL DEFAULT '', raw_value VARCHAR(255) NOT NULL DEFAULT '',
    issue_year SMALLINT DEFAULT NULL, batch_context VARCHAR(255) DEFAULT NULL,
    severity ENUM('error','warning') NOT NULL DEFAULT 'error', reason TEXT DEFAULT NULL, sheet_url TEXT DEFAULT NULL,
    approved_by VARCHAR(100) NOT NULL, approved_role VARCHAR(40) NOT NULL DEFAULT '',
    approved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_scan_wl (table_name, excel_row, column_name, raw_value(191)), INDEX idx_scan_wl_tbl (table_name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  if (dbPool === pool) wlInitialized = true;
}

async function getWhitelistKeySet(tableName = null, dbPool = pool) {
  await initWhitelistTable(dbPool);
  const [rows] = tableName
    ? await dbPool.query('SELECT table_name, excel_row, column_name, raw_value FROM scan_error_whitelist WHERE table_name = ?', [tableName])
    : await dbPool.query('SELECT table_name, excel_row, column_name, raw_value FROM scan_error_whitelist');
  const set = new Set();
  for (const r of rows || []) {
    set.add(makeWhitelistKey(r.table_name, r.excel_row, r.column_name, r.raw_value));
  }
  return set;
}

async function getWhitelistedRows(tableName = null, dbPool = pool) {
  await initWhitelistTable(dbPool);
  const [rows] = tableName
    ? await dbPool.query('SELECT * FROM scan_error_whitelist WHERE table_name = ? ORDER BY approved_at DESC, id DESC', [tableName])
    : await dbPool.query('SELECT * FROM scan_error_whitelist ORDER BY table_name, approved_at DESC, id DESC');
  return rows || [];
}

function filterWhitelistedIssues(issues, keySet) {
  if (!Array.isArray(issues) || !keySet || keySet.size === 0) return issues || [];
  return issues.filter((iss) => {
    const k = makeWhitelistKey(iss.table_name, iss.excel_row ?? iss.rowIndex, iss.column_name ?? iss.column, iss.raw_value ?? iss.rawValue);
    return !keySet.has(k);
  });
}

async function recomputeTableStatus(conn, tableName) {
  const [counts] = await conn.execute(
    'SELECT severity, COUNT(*) AS cnt FROM scan_error_logs WHERE table_name = ? GROUP BY severity',
    [tableName]
  );
  let errCnt = 0, warnCnt = 0;
  for (const r of counts || []) {
    if (r.severity === 'error') errCnt += Number(r.cnt || 0);
    else warnCnt += Number(r.cnt || 0);
  }
  const [stRows] = await conn.execute('SELECT status FROM scan_table_status WHERE table_name = ? LIMIT 1', [tableName]);
  if (stRows.length === 0) return { errorCount: errCnt, warningCount: warnCnt };
  const curStatus = stRows[0].status;
  const nextStatus = (curStatus === 'failed' || curStatus === 'unscanned')
    ? curStatus
    : (errCnt > 0 ? 'error' : (warnCnt > 0 ? 'warning' : 'clean'));
  await conn.execute(
    'UPDATE scan_table_status SET error_count = ?, warning_count = ?, status = ? WHERE table_name = ?',
    [errCnt, warnCnt, nextStatus, tableName]
  );
  return { errorCount: errCnt, warningCount: warnCnt, status: nextStatus };
}

async function approveScanException(issue, user, dbPool = pool) {
  await initWhitelistTable(dbPool);
  const meta = SCANNER_CATALOG_MAP[issue.table_name];
  if (!meta) throw new Error(`Tabel "${issue.table_name}" tidak terdaftar.`);
  const col = String(issue.column_name || '').trim().slice(0, 100);
  const raw = String(issue.raw_value ?? '').trim().slice(0, 255);
  const rowNum = Number(issue.excel_row) || 0;
  const severity = issue.severity === 'warning' ? 'warning' : 'error';
  const approvedBy = String(user?.full_name || user?.username || 'User').slice(0, 100);
  const approvedRole = String(user?.role || '').slice(0, 40);

  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `INSERT INTO scan_error_whitelist
       (table_name, division, excel_row, column_name, raw_value, issue_year, batch_context, severity, reason, sheet_url, approved_by, approved_role, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         reason = VALUES(reason), severity = VALUES(severity), issue_year = VALUES(issue_year),
         batch_context = VALUES(batch_context), sheet_url = VALUES(sheet_url),
         approved_by = VALUES(approved_by), approved_role = VALUES(approved_role), approved_at = NOW()`,
      [meta.key, meta.division, rowNum, col, raw, issue.issue_year || null, issue.batch_context || null, severity, issue.reason || '', issue.sheet_url || null, approvedBy, approvedRole]
    );
    await conn.execute(
      `DELETE FROM scan_error_logs
       WHERE table_name = ? AND excel_row = ?
         AND LOWER(TRIM(COALESCE(column_name, ''))) = LOWER(?)
         AND LEFT(TRIM(COALESCE(raw_value, '')), 191) = LEFT(?, 191)`,
      [meta.key, rowNum, col, raw]
    );
    const updated = await recomputeTableStatus(conn, meta.key);
    await conn.commit();
    return { table_name: meta.key, excel_row: rowNum, column_name: col, ...updated };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function revokeScanException(whitelistId, dbPool = pool) {
  await initWhitelistTable(dbPool);
  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute('SELECT * FROM scan_error_whitelist WHERE id = ? LIMIT 1', [whitelistId]);
    if (!rows.length) {
      await conn.rollback();
      return null;
    }
    const wl = rows[0];
    const meta = SCANNER_CATALOG_MAP[wl.table_name];
    await conn.execute('DELETE FROM scan_error_whitelist WHERE id = ?', [whitelistId]);
    if (meta && wl.reason) {
      await conn.execute(
        `INSERT INTO scan_error_logs
         (table_name, division, pic, table_label, sheet_name, sheet_url, excel_row, issue_year, batch_context, severity, column_name, raw_value, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [meta.key, meta.division, meta.pic, meta.label, meta.sheetName || null, wl.sheet_url || meta.sheetUrl || null,
          wl.excel_row, wl.issue_year || null, wl.batch_context || null, wl.severity || 'error', wl.column_name || null, wl.raw_value || null, wl.reason]
      );
    }
    const updated = await recomputeTableStatus(conn, wl.table_name);
    await conn.commit();
    return { ...wl, ...updated };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function getWhitelistRowById(whitelistId, dbPool = pool) {
  await initWhitelistTable(dbPool);
  const [rows] = await dbPool.query('SELECT * FROM scan_error_whitelist WHERE id = ? LIMIT 1', [whitelistId]);
  return rows[0] || null;
}

module.exports = {
  WhitelistApproveSchema,
  makeWhitelistKey,
  canUserWhitelistDivision,
  initWhitelistTable,
  getWhitelistKeySet,
  getWhitelistedRows,
  getWhitelistRowById,
  filterWhitelistedIssues,
  approveScanException,
  revokeScanException,
};
