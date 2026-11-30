const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../db');
const { ALLOWED_TABLES } = require('../tableConfig');
const { createBackup, BACKUP_DIR } = require('./backupService');

const RESTORABLE_TABLES = new Set([
  ...ALLOWED_TABLES,
  'users',
  'audit_logs',
  'audit_manual_verifications',
  'audit_session_state',
  'traceability_work_orders',
]);

async function restoreFromJsonPath(jsonFilePath, { requireShaFile = true } = {}) {
  if (!fs.existsSync(jsonFilePath)) {
    throw new Error('File backup tidak ditemukan.');
  }

  const content = fs.readFileSync(jsonFilePath, 'utf8');
  const actualHash = crypto.createHash('sha256').update(content).digest('hex');
  const shaPath = `${jsonFilePath}.sha256`;

  if (requireShaFile) {
    if (!fs.existsSync(shaPath)) {
      throw new Error('Verifikasi gagal: File checksum .sha256 tidak ditemukan.');
    }
    const expectedHash = fs.readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0];
    if (expectedHash !== actualHash) {
      throw new Error('Integritas file backup rusak (SHA-256 tidak cocok). Restore dibatalkan demi keamanan.');
    }
  }

  let dump;
  try {
    dump = JSON.parse(content);
  } catch {
    throw new Error('Format file backup bukan JSON yang valid.');
  }

  if (!dump || !dump.tables || typeof dump.tables !== 'object') {
    throw new Error('Struktur file backup tidak valid (objek tables tidak ditemukan).');
  }

  const safety = await createBackup();
  const conn = await pool.getConnection();
  let restoredTables = 0;
  let restoredRows = 0;

  try {
    await conn.execute('SET FOREIGN_KEY_CHECKS = 0');
    for (const [tbl, rows] of Object.entries(dump.tables)) {
      if (!RESTORABLE_TABLES.has(tbl) || !Array.isArray(rows)) continue;

      const [dbCols] = await conn.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [tbl]
      );
      if (dbCols.length === 0) continue;
      const validColSet = new Set(dbCols.map((c) => c.COLUMN_NAME));

      await conn.execute(`DELETE FROM \`${tbl}\``);
      restoredTables++;

      if (rows.length === 0) continue;

      const insertCols = Object.keys(rows[0]).filter((c) => validColSet.has(c));
      if (insertCols.length === 0) continue;

      const escapedCols = insertCols.map((c) => `\`${c}\``).join(', ');
      const rowPh = `(${insertCols.map(() => '?').join(', ')})`;

      for (let i = 0; i < rows.length; i += 300) {
        const chunk = rows.slice(i, i + 300);
        const sql = `INSERT INTO \`${tbl}\` (${escapedCols}) VALUES ${chunk.map(() => rowPh).join(', ')}`;
        const params = chunk.flatMap((r) => insertCols.map((c) => (r[c] === undefined ? null : r[c])));
        await conn.execute(sql, params);
        restoredRows += chunk.length;
      }
    }
    await conn.execute('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    try { await conn.execute('SET FOREIGN_KEY_CHECKS = 1'); } catch {}
    conn.release();
  }

  return {
    restoredTables,
    restoredRows,
    sha256: actualHash,
    safetyBackupFile: safety.backupFile,
  };
}

async function restoreFromBackupFilename(filename) {
  const safeName = path.basename(String(filename || ''));
  if (!safeName.endsWith('.json')) {
    throw new Error('Hanya file backup .json yang didukung untuk restore otomatis.');
  }
  return restoreFromJsonPath(path.join(BACKUP_DIR, safeName), { requireShaFile: true });
}

module.exports = { restoreFromBackupFilename, restoreFromJsonPath };
