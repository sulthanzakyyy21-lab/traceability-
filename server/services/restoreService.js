const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../db');
const { createBackup, BACKUP_DIR } = require('./backupService');
const { validateDumpBeforeRestore, buildRestorePlan } = require('./restoreValidator');

async function restoreFromJsonPath(jsonFilePath, { requireShaFile = true, allowEmptyRestore = false } = {}) {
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

  const restorableEntries = validateDumpBeforeRestore(dump, { allowEmptyRestore });
  const plan = await buildRestorePlan(pool, restorableEntries);

  if (plan.length === 0) {
    throw new Error('Tidak ada tabel yang cocok di database untuk dipulihkan.');
  }

  let safety;
  try {
    safety = await createBackup();
  } catch (err) {
    throw new Error(`Gagal membuat snapshot pengaman sebelum restore: ${err.message}`);
  }

  const conn = await pool.getConnection();
  let restoredTables = 0;
  let restoredRows = 0;

  try {
    await conn.beginTransaction();
    await conn.execute('SET FOREIGN_KEY_CHECKS = 0');
    for (const { tbl, rows, insertCols } of plan) {
      await conn.execute(`DELETE FROM \`${tbl}\``);
      restoredTables++;

      if (rows.length === 0) continue;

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
    await conn.commit();
  } catch (err) {
    try {
      await conn.rollback();
    } catch (rbErr) {
      throw new Error(`Restore gagal (${err.message}) dan rollback gagal (${rbErr.message}). Snapshot pengaman: ${safety.backupFile}`);
    }
    throw new Error(`Restore dibatalkan dan di-rollback ke kondisi awal (${err.message}). Snapshot pengaman: ${safety.backupFile}`);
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
