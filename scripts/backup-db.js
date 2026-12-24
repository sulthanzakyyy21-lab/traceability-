const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../server/db');
const { ALLOWED_TABLES } = require('../server/tableConfig');

async function createBackup() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.resolve(__dirname, '../backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const backupFilename = `backup_traceability_${timestamp}.json`;
  const backupPath = path.join(backupDir, backupFilename);
  const sha256Path = `${backupPath}.sha256`;

  const tablesToBackup = [
    ...ALLOWED_TABLES,
    'users',
    'audit_logs',
    'audit_manual_verifications',
    'audit_session_state',
    'traceability_work_orders',
    'division_reviews',
    'scan_error_whitelist',
  ];
  const mandatoryTables = new Set([
    'packing_tower_1',
    'packing_tower_2',
    'dryer_tower_1',
    'dryer_tower_2',
    'evaporation_tower_1',
    'evaporation_tower_2',
    'extraction_tower_1',
    'extraction_tower_2',
    'roasting_probat',
    'pa_fwt_t1',
    'pa_cip_t1',
    'users',
    'audit_logs',
  ]);
  const dump = {
    version: '1.1',
    createdAt: new Date().toISOString(),
    system: 'Traceability System PT. Santos Jaya Abadi',
    tables: {},
    tableStatus: {},
    failedTables: [],
    summary: {
      totalTables: 0,
      totalRows: 0,
      expectedTables: tablesToBackup.length,
      skippedMissingTables: 0,
    },
  };

  for (const table of tablesToBackup) {
    try {
      const [rows] = await pool.query(`SELECT * FROM \`${table}\``);
      if (!Array.isArray(rows)) {
        throw new Error(`Hasil query tabel ${table} tidak berbentuk array.`);
      }
      dump.tables[table] = rows;
      dump.tableStatus[table] = 'ok';
      dump.summary.totalRows += rows.length;
      dump.summary.totalTables += 1;
    } catch (err) {
      const isMissingTable = err && (err.code === 'ER_NO_SUCH_TABLE' || err.errno === 1146);
      if (isMissingTable && !mandatoryTables.has(table)) {
        dump.tableStatus[table] = 'missing_optional';
        dump.summary.skippedMissingTables += 1;
        continue;
      }
      dump.tableStatus[table] = 'error';
      dump.failedTables.push({ table, error: err?.message || 'Gagal membaca tabel' });
    }
  }

  if (dump.failedTables.length > 0 || dump.summary.totalTables === 0) {
    const firstErr = dump.failedTables[0];
    const detail = firstErr ? `${firstErr.table}: ${firstErr.error}` : '0 tabel berhasil dibaca';
    throw new Error(`Backup dibatalkan karena gagal membaca database (${dump.failedTables.length} tabel gagal; ${detail}).`);
  }

  const hash = writeDumpStreaming(backupPath, dump);
  fs.writeFileSync(sha256Path, `${hash}  ${backupFilename}\n`, 'utf8');

  console.log(`✅ Backup berhasil dibuat: ${backupFilename}`);
  console.log(`📦 Ringkasan: ${dump.summary.totalTables} tabel, ${dump.summary.totalRows} baris`);
  console.log(`🔒 SHA-256: ${hash}`);

  return {
    backupFile: backupFilename,
    backupPath,
    sha256: hash,
    tables: dump.summary.totalTables,
    rows: dump.summary.totalRows,
    createdAt: dump.createdAt,
  };
}

if (require.main === module) {
  createBackup()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Backup error:', err);
      process.exit(1);
    });
}

function writeDumpStreaming(backupPath, dump) {
  const fd = fs.openSync(backupPath, 'w');
  const hasher = crypto.createHash('sha256');
  const emit = (chunk) => {
    fs.writeSync(fd, chunk, null, 'utf8');
    hasher.update(chunk, 'utf8');
  };
  try {
    emit(`{"version":${JSON.stringify(dump.version)},"createdAt":${JSON.stringify(dump.createdAt)},"system":${JSON.stringify(dump.system)},"tables":{`);
    const entries = Object.entries(dump.tables);
    for (let i = 0; i < entries.length; i++) {
      const [tbl, rows] = entries[i];
      if (i > 0) emit(',');
      emit(`${JSON.stringify(tbl)}:[`);
      for (let j = 0; j < rows.length; j++) {
        if (j > 0) emit(',');
        emit(JSON.stringify(rows[j]));
      }
      emit(']');
    }
    emit(`},"tableStatus":${JSON.stringify(dump.tableStatus)},"failedTables":${JSON.stringify(dump.failedTables)},"summary":${JSON.stringify(dump.summary)}}`);
  } finally {
    fs.closeSync(fd);
  }
  return hasher.digest('hex');
}

module.exports = { createBackup, writeDumpStreaming };
