const { ALLOWED_TABLES } = require('../tableConfig');

const RESTORABLE_TABLES = new Set([
  ...ALLOWED_TABLES,
  'users',
  'audit_logs',
  'audit_manual_verifications',
  'audit_session_state',
  'traceability_work_orders',
  'division_reviews',
  'scan_error_whitelist',
]);

function validateDumpBeforeRestore(dump, { allowEmptyRestore = false } = {}) {
  if (!dump || !dump.tables || typeof dump.tables !== 'object' || Array.isArray(dump.tables)) {
    throw new Error('Struktur file backup tidak valid (objek tables tidak ditemukan).');
  }

  if (Array.isArray(dump.failedTables) && dump.failedTables.length > 0) {
    throw new Error(`Backup mencatat ${dump.failedTables.length} tabel gagal dibaca; restore dibatalkan demi keamanan data.`);
  }

  if (dump.tableStatus && typeof dump.tableStatus === 'object') {
    const errTables = Object.entries(dump.tableStatus).filter(([, st]) => st === 'error' || st === 'failed');
    if (errTables.length > 0) {
      throw new Error(`Backup memiliki status pembacaan error pada tabel ${errTables[0][0]}; restore dibatalkan.`);
    }
  }

  const tableEntries = Object.entries(dump.tables);
  if (tableEntries.length === 0) {
    throw new Error('File backup tidak memiliki daftar tabel (0 tabel); restore dibatalkan.');
  }

  let totalDumpRows = 0;
  let restorableRows = 0;
  const restorableEntries = [];

  for (const [tbl, rows] of tableEntries) {
    if (!Array.isArray(rows)) {
      throw new Error(`Data tabel "${tbl}" di dalam backup tidak valid (bukan array).`);
    }
    totalDumpRows += rows.length;
    if (!RESTORABLE_TABLES.has(tbl)) continue;
    if (dump.tableStatus && dump.tableStatus[tbl] && dump.tableStatus[tbl] !== 'ok') continue;
    restorableEntries.push([tbl, rows]);
    restorableRows += rows.length;
  }

  if (dump.summary && typeof dump.summary === 'object') {
    const declaredTables = Number(dump.summary.totalTables);
    if (!Number.isFinite(declaredTables) || declaredTables <= 0) {
      throw new Error('Metadata backup menunjukkan 0 tabel terbaca (totalTables=0); restore dibatalkan.');
    }
    if (declaredTables !== tableEntries.length) {
      throw new Error(`Metadata jumlah tabel backup tidak konsisten (summary=${declaredTables}, tables=${tableEntries.length}); restore dibatalkan.`);
    }
    if (dump.summary.totalRows !== undefined) {
      const declaredRows = Number(dump.summary.totalRows);
      if (!Number.isFinite(declaredRows) || declaredRows !== totalDumpRows) {
        throw new Error(`Metadata jumlah baris backup tidak konsisten (summary=${dump.summary.totalRows}, aktual=${totalDumpRows}); restore dibatalkan.`);
      }
    }
  }

  if (restorableEntries.length === 0) {
    throw new Error('Tidak ada tabel valid yang dapat dipulihkan dari file backup ini.');
  }

  if (restorableRows === 0 && !allowEmptyRestore) {
    throw new Error('Backup berisi 0 baris data; restore dibatalkan untuk mencegah pengosongan tabel produksi.');
  }

  return restorableEntries;
}

async function buildRestorePlan(pool, restorableEntries) {
  const plan = [];
  for (const [tbl, rows] of restorableEntries) {
    const [dbCols] = await pool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [tbl]
    );
    if (dbCols.length === 0) {
      if (rows.length > 0) {
        throw new Error(`Tabel tujuan "${tbl}" tidak ditemukan di database; restore dibatalkan sebelum menghapus data.`);
      }
      continue;
    }

    const validColSet = new Set(dbCols.map((c) => c.COLUMN_NAME));
    let insertCols = [];
    if (rows.length > 0) {
      insertCols = Object.keys(rows[0]).filter((c) => validColSet.has(c));
      if (insertCols.length === 0) {
        throw new Error(`Kolom tabel "${tbl}" pada backup tidak cocok dengan skema database; restore dibatalkan.`);
      }
    }
    plan.push({ tbl, rows, insertCols });
  }
  return plan;
}

module.exports = { RESTORABLE_TABLES, validateDumpBeforeRestore, buildRestorePlan };
