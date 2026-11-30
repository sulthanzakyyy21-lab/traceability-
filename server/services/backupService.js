const fs = require('fs');
const path = require('path');
const { createBackup: runCreateBackup } = require('../../scripts/backup-db');

const BACKUP_DIR = path.resolve(__dirname, '../../backups');
const MAX_BACKUPS_TO_KEEP = 5;

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  const files = fs.readdirSync(BACKUP_DIR);
  const jsonFiles = files.filter((f) => f.endsWith('.json') && !f.startsWith('tmp_restore_'));

  return jsonFiles
    .map((filename) => {
      const fullPath = path.join(BACKUP_DIR, filename);
      const stat = fs.statSync(fullPath);
      const shaPath = `${fullPath}.sha256`;
      let sha256 = null;
      if (fs.existsSync(shaPath)) {
        sha256 = fs.readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0];
      }
      return {
        filename,
        sizeBytes: stat.size,
        sizeMb: (stat.size / (1024 * 1024)).toFixed(2),
        createdAt: stat.mtime.toISOString(),
        mtimeMs: stat.mtimeMs,
        sha256,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function pruneOldBackups(maxKeep = MAX_BACKUPS_TO_KEEP) {
  const backups = listBackups();
  if (backups.length <= maxKeep) return 0;
  let removed = 0;
  for (const old of backups.slice(maxKeep)) {
    try {
      const jsonPath = path.join(BACKUP_DIR, old.filename);
      const shaPath = `${jsonPath}.sha256`;
      if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath);
      if (fs.existsSync(shaPath)) fs.unlinkSync(shaPath);
      removed++;
    } catch (_) {}
  }
  return removed;
}

async function createBackup() {
  const res = await runCreateBackup();
  const prunedCount = pruneOldBackups(MAX_BACKUPS_TO_KEEP);
  return { ...res, prunedCount, maxKeep: MAX_BACKUPS_TO_KEEP };
}

function hasRecentBackup(maxHours = 24) {
  const backups = listBackups();
  if (backups.length === 0) return false;
  const ageHours = (Date.now() - backups[0].mtimeMs) / (1000 * 60 * 60);
  return ageHours <= maxHours;
}

function requireRecentBackup(maxHours = 24) {
  return (req, res, next) => {
    if (hasRecentBackup(maxHours)) return next();
    return res.status(403).json({
      success: false,
      error: 'Wajib Backup Terlebih Dahulu',
      message: `Aksi ditolak demi keamanan data! Tidak ditemukan backup dalam ${maxHours} jam terakhir. Silakan lakukan backup data terlebih dahulu sebelum menghapus atau mengosongkan tabel.`,
      requireBackup: true,
    });
  };
}

module.exports = {
  createBackup,
  listBackups,
  pruneOldBackups,
  hasRecentBackup,
  requireRecentBackup,
  BACKUP_DIR,
  MAX_BACKUPS_TO_KEEP,
};
