const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { verifyToken, requireRole } = require('../middleware/auth');
const { createBackup, listBackups, hasRecentBackup, BACKUP_DIR } = require('../services/backupService');
const { restoreFromBackupFilename, restoreFromJsonPath } = require('../services/restoreService');
const { recordAuditLog } = require('../services/auditLogService');

const uploadRestore = multer({
  dest: BACKUP_DIR,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, f, cb) => {
    cb(f.originalname.toLowerCase().endsWith('.json') ? null : new Error('Hanya file backup .json yang diizinkan.'), f.originalname.toLowerCase().endsWith('.json'));
  },
});

router.get('/status', verifyToken, (req, res) => {
  const backups = listBackups();
  res.json({ success: true, hasRecentBackup: hasRecentBackup(24), latestBackup: backups[0] || null, totalBackups: backups.length });
});

router.get('/', verifyToken, requireRole('admin'), (req, res) => {
  try {
    const backups = listBackups();
    res.json({ success: true, hasRecentBackup: hasRecentBackup(24), count: backups.length, backups });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const result = await createBackup();
    await recordAuditLog({
      userId: req.user?.id || 1, username: req.user?.username || 'admin', role: req.user?.role || 'admin',
      action: 'DATABASE_BACKUP', tableName: 'ALL_TABLES',
      afterData: { backupFile: result.backupFile, tables: result.tables, rows: result.rows, prunedCount: result.prunedCount },
      reason: req.body?.reason || 'Manual backup via web API',
    }).catch(() => {});

    res.json({ success: true, message: `Backup berhasil dibuat: ${result.backupFile}`, backup: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/restore', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { filename, confirmText } = req.body || {};
    if (String(confirmText || '').trim().toUpperCase() !== 'RESTORE') {
      return res.status(400).json({ success: false, error: 'Konfirmasi wajib diketik "RESTORE" persis untuk melanjutkan.' });
    }
    const result = await restoreFromBackupFilename(filename);
    await recordAuditLog({
      userId: req.user?.id || 1, username: req.user?.username || 'admin', role: req.user?.role || 'admin',
      action: 'DATABASE_RESTORE', tableName: 'ALL_TABLES',
      afterData: { restoredFrom: filename, ...result },
      reason: 'Manual restore from saved backup via web UI',
    }).catch(() => {});
    res.json({ success: true, message: `Database berhasil dipulihkan (${result.restoredTables} tabel, ${result.restoredRows.toLocaleString('id-ID')} baris). Snapshot pengaman dibuat: ${result.safetyBackupFile}`, result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/restore-upload', verifyToken, requireRole('admin'), uploadRestore.single('file'), async (req, res) => {
  const tempPath = req.file?.path;
  try {
    if (!req.file || !tempPath) return res.status(400).json({ success: false, error: 'File backup .json wajib dipilih.' });
    if (String(req.body?.confirmText || '').trim().toUpperCase() !== 'RESTORE') {
      return res.status(400).json({ success: false, error: 'Konfirmasi wajib diketik "RESTORE" persis.' });
    }
    const result = await restoreFromJsonPath(tempPath, { requireShaFile: false });
    await recordAuditLog({
      userId: req.user?.id || 1, username: req.user?.username || 'admin', role: req.user?.role || 'admin',
      action: 'DATABASE_RESTORE', tableName: 'ALL_TABLES',
      afterData: { restoredFromUpload: req.file.originalname, ...result },
      reason: `Manual restore from uploaded file ${req.file.originalname}`,
    }).catch(() => {});
    res.json({ success: true, message: `Database dipulihkan dari ${req.file.originalname} (${result.restoredTables} tabel, ${result.restoredRows.toLocaleString('id-ID')} baris).`, result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  } finally {
    if (tempPath && fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch {}
    }
  }
});

router.get('/download/:filename', verifyToken, requireRole('admin'), (req, res) => {
  const filename = path.basename(req.params.filename);
  if (!filename.endsWith('.json') && !filename.endsWith('.sql') && !filename.endsWith('.sha256')) {
    return res.status(400).json({ success: false, error: 'Tipe file tidak diizinkan.' });
  }
  const filePath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, error: 'File backup tidak ditemukan.' });
  res.download(filePath, filename);
});

module.exports = router;
