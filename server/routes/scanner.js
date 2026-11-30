const express = require('express');
const router = express.Router();
const { z } = require('zod');
const { DIVISIONS, SCANNER_CATALOG, SCANNER_CATALOG_MAP } = require('../config/scannerCatalog');
const { runDataErrorScan, cancelDataErrorScan, getScanProgress } = require('../services/scannerService');
const { loadPersistedScanResults, clearPersistedScanResults } = require('../services/scannerStorageService');
const { verifyToken, optionalToken, requireRole } = require('../middleware/auth');
const { recordAuditLog } = require('../services/auditLogService');

const RunScanSchema = z.object({
  scope: z.string().max(80).optional().default('all'),
  division: z.string().max(40).optional().nullable(),
  tableName: z.string().max(80).optional().nullable(),
});

router.get('/catalog', optionalToken, (req, res) => {
  const grouped = DIVISIONS.map((div) => ({
    division: div,
    tables: SCANNER_CATALOG.filter((t) => t.division === div).map((t) => ({
      key: t.key,
      label: t.label,
      pic: t.pic,
      tower: t.tower,
      sheetName: t.sheetName,
      sheetUrl: t.sheetUrl,
    })),
  }));
  res.json({ success: true, totalTables: SCANNER_CATALOG.length, divisions: DIVISIONS, grouped });
});

router.get('/progress', optionalToken, async (req, res) => {
  try {
    const progress = getScanProgress();
    const data = await loadPersistedScanResults();
    res.json({ success: true, progress, data });
  } catch {
    res.json({ success: true, progress: getScanProgress() });
  }
});

router.get('/results', optionalToken, async (req, res) => {
  try {
    const data = await loadPersistedScanResults();
    res.json({ success: true, progress: getScanProgress(), data });
  } catch (err) {
    console.error('[Scanner] Load results error:', err.message);
    res.status(500).json({ success: false, error: 'Gagal memuat hasil pemindaian data dari database.' });
  }
});

router.post('/run', verifyToken, requireRole('admin', 'produksi', 'qc', 'pa'), async (req, res) => {
  try {
    const parsed = RunScanSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Parameter pemindaian tidak valid.' });
    }
    const { scope, division, tableName } = parsed.data;
    if (tableName && !SCANNER_CATALOG_MAP[tableName]) {
      return res.status(400).json({ success: false, error: `Tabel "${tableName}" tidak terdaftar.` });
    }
    const result = await runDataErrorScan({ scope, division, tableName });
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'RUN_DATA_SCAN',
      tableName: tableName || 'ALL',
      reason: `Pemindaian anomali data (Scope: ${scope}, Divisi: ${division || 'all'})`,
      ipAddress: req.ip,
    }).catch((e) => console.warn('[AuditLog] Scanner log error:', e.message));
    res.json(result);
  } catch (err) {
    console.error('[Scanner] Run scan error:', err.message);
    const status = err.message && err.message.includes('sedang berlangsung') ? 409 : 500;
    res.status(status).json({ success: false, error: err.message || 'Gagal menjalankan pemindaian data.' });
  }
});

router.post('/cancel', verifyToken, requireRole('admin', 'produksi', 'qc', 'pa'), async (req, res) => {
  try {
    const result = cancelDataErrorScan();
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'CANCEL_DATA_SCAN',
      tableName: 'ALL',
      reason: `Pembatalan pemindaian anomali data (${result.completedCount ?? 0}/${result.totalCount ?? 0} selesai)`,
      ipAddress: req.ip,
    }).catch((e) => console.warn('[AuditLog] Scanner cancel log error:', e.message));
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Scanner] Cancel scan error:', err.message);
    res.status(500).json({ success: false, error: err.message || 'Gagal membatalkan pemindaian.' });
  }
});

router.delete('/results', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const tableName = req.query.tableName ? String(req.query.tableName) : null;
    if (tableName && !SCANNER_CATALOG_MAP[tableName]) {
      return res.status(400).json({ success: false, error: 'Nama tabel tidak valid.' });
    }
    await clearPersistedScanResults(tableName);
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'CLEAR_SCAN_RESULTS',
      tableName: tableName || 'ALL',
      reason: 'Bersihkan riwayat hasil pemindaian data',
      ipAddress: req.ip,
    }).catch((e) => console.warn('[AuditLog] Scanner log error:', e.message));
    const data = await loadPersistedScanResults();
    res.json({ success: true, message: 'Hasil pemindaian berhasil dibersihkan.', data });
  } catch (err) {
    console.error('[Scanner] Clear results error:', err.message);
    res.status(500).json({ success: false, error: 'Gagal membersihkan hasil pemindaian.' });
  }
});

module.exports = router;
