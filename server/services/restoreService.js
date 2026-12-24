const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../db');
const { createBackup, BACKUP_DIR } = require('./backupService');
const { validateDumpBeforeRestore, buildRestorePlan } = require('./restoreValidator');

function serializeRestoreParam(v) {
  if (v === undefined) return null;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v)) {
    const d = new Date(v);
    if (!isNaN(d.getTime())) {
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    }
  }
  if (v !== null && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)) {
    return JSON.stringify(v);
  }
  return v;
}

async function restoreFromJsonPath(
  jsonFilePath,
  { requireShaFile = true, allowEmptyRestore = false, targetPool = pool, skipSafetyBackup = false } = {}
) {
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
  const plan = await buildRestorePlan(targetPool, restorableEntries);

  if (plan.length === 0) {
    throw new Error('Tidak ada tabel yang cocok di database untuk dipulihkan.');
  }

  let safety = null;
  if (!skipSafetyBackup) {
    try {
      safety = await createBackup();
    } catch (err) {
      throw new Error(`Gagal membuat snapshot pengaman sebelum restore: ${err.message}`);
    }
  }

  const conn = await targetPool.getConnection();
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
        const params = chunk.flatMap((r) => insertCols.map((c) => serializeRestoreParam(r[c])));
        await conn.execute(sql, params);
        restoredRows += chunk.length;
      }
    }
    await conn.execute('SET FOREIGN_KEY_CHECKS = 1');
    await conn.commit();
  } catch (err) {
    const snapNote = safety ? ` Snapshot pengaman: ${safety.backupFile}` : '';
    try {
      await conn.rollback();
    } catch (rbErr) {
      throw new Error(`Restore gagal (${err.message}) dan rollback gagal (${rbErr.message}).${snapNote}`);
    }
    throw new Error(`Restore dibatalkan dan di-rollback ke kondisi awal (${err.message}).${snapNote}`);
  } finally {
    try { await conn.execute('SET FOREIGN_KEY_CHECKS = 1'); } catch {}
    conn.release();
  }

  return {
    restoredTables,
    restoredRows,
    sha256: actualHash,
    safetyBackupFile: safety ? safety.backupFile : null,
    planTables: plan.map((p) => p.tbl),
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
