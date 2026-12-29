const pool = require('../db');
const { PA_TABLE_METADATA, PROD_TABLE_MAP } = require('../config/sheetConfig');

let failureTableReady = false;

const ROLE_TO_DIV = {
  produksi: 'Produksi',
  qc: 'QC',
  pa: 'PA',
  rmw: 'RMW',
  fgw: 'FGW',
};

async function ensureSyncFailureTable(dbPool = pool) {
  if (failureTableReady && dbPool === pool) return;
  await dbPool.query(`
    CREATE TABLE IF NOT EXISTS sync_table_failures (
      table_name VARCHAR(80) PRIMARY KEY,
      label VARCHAR(160) NOT NULL,
      division VARCHAR(32) NOT NULL,
      tower VARCHAR(32) NULL,
      error_message TEXT NOT NULL,
      trigger_source VARCHAR(40) NOT NULL DEFAULT 'manual',
      fail_count INT NOT NULL DEFAULT 1,
      failed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_sync_fail_div (division)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  if (dbPool === pool) failureTableReady = true;
}

function inferDivision(item) {
  const raw = String(item?.pic || item?.division || '').trim();
  if (raw) return raw;
  const tbl = String(item?.table || item?.table_name || '');
  if (tbl.startsWith('pa_')) return 'PA';
  if (tbl.startsWith('qc_')) return 'QC';
  if (tbl.startsWith('gbb_') || tbl === 'upbm_data_kopi_mentah') return 'RMW';
  if (tbl.startsWith('fgw_')) return 'FGW';
  return 'Produksi';
}

function inferLabel(tableName, fallback) {
  if (fallback && String(fallback).trim()) return String(fallback).trim();
  if (PROD_TABLE_MAP[tableName]?.title) return PROD_TABLE_MAP[tableName].title;
  if (PA_TABLE_METADATA[tableName]?.label) return PA_TABLE_METADATA[tableName].label;
  return tableName;
}

async function recordSyncResults(results = [], { triggerSource = 'manual' } = {}, dbPool = pool) {
  if (!Array.isArray(results) || results.length === 0) return { recorded: 0, cleared: 0 };
  await ensureSyncFailureTable(dbPool);
  let recorded = 0;
  let cleared = 0;

  for (const item of results) {
    const tbl = String(item?.table || '').trim();
    if (!tbl) continue;
    if (item.success === false) {
      const label = inferLabel(tbl, item.label).slice(0, 160);
      const division = inferDivision(item).slice(0, 32);
      const tower = item.tower ? String(item.tower).slice(0, 32) : null;
      const msg = String(item.message || item.error || 'Gagal menarik data dari Google Sheets.').slice(0, 1000);
      await dbPool.query(
        `INSERT INTO sync_table_failures (table_name, label, division, tower, error_message, trigger_source, fail_count, failed_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, NOW())
         ON DUPLICATE KEY UPDATE
           label = VALUES(label),
           division = VALUES(division),
           tower = VALUES(tower),
           error_message = VALUES(error_message),
           trigger_source = VALUES(trigger_source),
           fail_count = fail_count + 1,
           failed_at = NOW()`,
        [tbl, label, division, tower, msg, String(triggerSource || 'manual').slice(0, 40)]
      );
      recorded++;
    } else if (item.success === true) {
      const [del] = await dbPool.query('DELETE FROM sync_table_failures WHERE table_name = ?', [tbl]);
      if (del?.affectedRows > 0) cleared++;
    }
  }
  return { recorded, cleared };
}

const UPLOAD_ONLY_TABLES = new Set([
  'fgw_distribusi', 'fgw_incoming_kemas', 'transfer_kopi_t1', 'transfer_kopi_t2',
]);

async function recordSingleFailure({ table, label, division, tower = null, message, triggerSource = 'single' }, dbPool = pool) {
  if (!table || UPLOAD_ONLY_TABLES.has(table)) return;
  await recordSyncResults([{ table, label, pic: division, tower, message, success: false }], { triggerSource }, dbPool);
}

async function listSyncFailures({ role = 'admin', jobLevel = null } = {}, dbPool = pool) {
  await ensureSyncFailureTable(dbPool);
  const r = String(role || '').toLowerCase();
  const isAll = r === 'admin' || r === 'viewer' || String(jobLevel || '').toLowerCase() === 'manager';
  const div = isAll ? null : ROLE_TO_DIV[r];
  if (!isAll && !div) return [];

  const sql = div
    ? 'SELECT table_name, label, division, tower, error_message, trigger_source, fail_count, failed_at FROM sync_table_failures WHERE division = ? ORDER BY failed_at DESC, table_name ASC'
    : 'SELECT table_name, label, division, tower, error_message, trigger_source, fail_count, failed_at FROM sync_table_failures ORDER BY failed_at DESC, division ASC, table_name ASC';
  const [rows] = await dbPool.query(sql, div ? [div] : []);
  return rows || [];
}

async function dismissSyncFailure(tableName, dbPool = pool) {
  await ensureSyncFailureTable(dbPool);
  const [res] = await dbPool.query('DELETE FROM sync_table_failures WHERE table_name = ?', [String(tableName || '').trim()]);
  return Boolean(res?.affectedRows > 0);
}

function buildFailedPaResults(tower, err) {
  const msg = err?.message || 'Gagal mengunduh Spreadsheet Divisi PA.';
  return Object.entries(PA_TABLE_METADATA)
    .filter(([, meta]) => {
      if (tower === '1') return meta.tower === 'Tower 1';
      if (tower === '2') return meta.tower === 'Tower 2';
      return true;
    })
    .map(([tbl, meta]) => ({
      table: tbl, label: meta.label || tbl, pic: 'PA', tower: meta.tower,
      imported: 0, duplicates: 0, message: msg, success: false,
    }));
}

function buildFailedQcRoastingResults(err) {
  const msg = err?.message || 'Gagal mengunduh Spreadsheet QC Roasting.';
  return [
    { table: 'qc_roasting_probat', label: 'QC Roasting Probat' },
    { table: 'qc_roasting_scolari_1', label: 'QC Roasting Scolari 1' },
    { table: 'qc_roasting_scolari_2', label: 'QC Roasting Scolari 2' },
  ].map((t) => ({
    ...t, pic: 'QC', tower: 'Non-Tower', imported: 0, duplicates: 0, message: msg, success: false,
  }));
}

module.exports = {
  ensureSyncFailureTable,
  recordSyncResults,
  recordSingleFailure,
  listSyncFailures,
  dismissSyncFailure,
  buildFailedPaResults,
  buildFailedQcRoastingResults,
};
