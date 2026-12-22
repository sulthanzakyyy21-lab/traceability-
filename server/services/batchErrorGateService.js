const pool = require('../db');
const { SEQUENTIAL_BATCH_TABLES } = require('../config/scannerCatalog');
const { parseBatchNumber } = require('./scannerHelpers');

function getSequentialTablesForTower(tower) {
  const tw = String(tower || '1') === '2' ? '2' : '1';
  const suffix1 = `_tower_${tw}`;
  const suffix2 = `_t${tw}`;
  return [...SEQUENTIAL_BATCH_TABLES, `printer_label_t${tw}`].filter((k) => k.endsWith(suffix1) || k.endsWith(suffix2));
}

function isBatchColumn(colName) {
  return /^(batch|nomor batch|no\.?\s*batch|batch finished good|batch\s*\/\s*final\s*tank)$/i.test(String(colName || '').trim());
}

function parseReasonBatchMatches(reason, targetBatch) {
  if (!reason) return false;
  const s = String(reason);
  const jumpM = s.match(/melompat dari\s+(\d+)\s+ke\s+(\d+)/i);
  if (jumpM) {
    const a = parseInt(jumpM[1], 10);
    const b = parseInt(jumpM[2], 10);
    if (targetBatch === b || (targetBatch > a && targetBatch < b && (b - a) <= 15)) return true;
  }
  const backM = s.match(/mundur\s*\(Batch\s+(\d+)\s+setelah/i);
  if (backM && parseInt(backM[1], 10) === targetBatch) return true;
  return false;
}

function issueMatchesBatch(row, targetBatchInt) {
  if (!Number.isInteger(targetBatchInt) || targetBatchInt <= 0) return false;
  if (row.batch_context) {
    const tokens = String(row.batch_context)
      .split(',')
      .map((t) => parseInt(t.trim(), 10))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (tokens.includes(targetBatchInt)) return true;
  }
  if (isBatchColumn(row.column_name) && row.raw_value !== null && row.raw_value !== undefined) {
    const rawNum = parseBatchNumber(row.raw_value);
    if (rawNum === targetBatchInt) return true;
  }
  if (!row.batch_context && parseReasonBatchMatches(row.reason, targetBatchInt)) {
    return true;
  }
  return false;
}

function filterBlockingIssues(rows, batchInt, tahun) {
  const targetYear = tahun ? Number(tahun) : null;
  return rows.filter((r) => {
    if (r.severity !== 'error') return false;
    if (targetYear && r.issue_year && Number(r.issue_year) !== targetYear) return false;
    return issueMatchesBatch(r, batchInt);
  });
}

/**
 * Mengecek apakah batch pada tower & tahun tertentu tercatat memiliki error anomali di scan_error_logs.
 */
async function checkBatchErrorGate(batch, tower, tahun, dbPool = pool) {
  const batchInt = parseInt(String(batch || '').replace(/\D+/g, ''), 10);
  if (!Number.isInteger(batchInt) || batchInt <= 0) {
    return { blocked: false, errors: [] };
  }
  const tables = getSequentialTablesForTower(tower);
  if (tables.length === 0) return { blocked: false, errors: [] };

  try {
    const ph = tables.map(() => '?').join(', ');
    const [rows] = await dbPool.query(
      `SELECT id, table_name, division, pic, table_label, sheet_name, sheet_url, excel_row, issue_year, batch_context, severity, column_name, raw_value, reason
       FROM scan_error_logs
       WHERE severity = 'error' AND table_name IN (${ph})
       ORDER BY table_label ASC, excel_row DESC`,
      tables
    );
    const matches = filterBlockingIssues(rows || [], batchInt, tahun);
    return {
      blocked: matches.length > 0,
      errors: matches.map((m) => ({
        id: m.id,
        table_name: m.table_name,
        table_label: m.table_label,
        division: m.division,
        pic: m.pic,
        sheet_name: m.sheet_name,
        sheet_url: m.sheet_url,
        excel_row: m.excel_row,
        issue_year: m.issue_year,
        batch_context: m.batch_context || null,
        severity: m.severity || 'error',
        column_name: m.column_name,
        raw_value: m.raw_value,
        reason: m.reason,
      })),
    };
  } catch (err) {
    if (err && (err.code === 'ER_NO_SUCH_TABLE' || String(err.message || '').includes("doesn't exist"))) {
      return { blocked: false, errors: [] };
    }
    throw err;
  }
}

module.exports = {
  getSequentialTablesForTower,
  issueMatchesBatch,
  filterBlockingIssues,
  checkBatchErrorGate,
};
