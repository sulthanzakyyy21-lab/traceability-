const express = require('express');
const router = express.Router();
const { z } = require('zod');
const { TableNameParamSchema } = require('../schemas/importSchema');
const {
  syncUnifiedTables,
  syncAllQcTables,
  syncAllProdTables,
  syncSingleTable,
  getSyncStatus,
} = require('../services/googleSheetService');
const { verifyToken, requireRole } = require('../middleware/auth');
const { recordAuditLog } = require('../services/auditLogService');
const { listSyncFailures, dismissSyncFailure, recordSyncResults } = require('../services/syncFailureService');

const SyncBodySchema = z.object({
  sheetId: z.string().optional().nullable(),
  tower: z.enum(['1', '2', 'all', 'both', 'non-tower', 'nontower']).optional().default('all'),
  division: z.enum(['qc', 'produksi', 'pa', 'rmw', 'all']).optional().default('all'),
  force: z.boolean().optional().default(false),
});

router.get('/status', (req, res) => {
  res.json(getSyncStatus());
});

router.get('/progress', (req, res) => {
  const { getLiveSyncProgress } = require('../services/googleSheetStatusService');
  res.json({ success: true, progress: getLiveSyncProgress() });
});

router.get('/failures', verifyToken, async (req, res) => {
  try {
    const failures = await listSyncFailures({ role: req.user?.role, jobLevel: req.user?.job_level });
    res.json({ success: true, count: failures.length, failures });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/failures/:tableName', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const paramValidation = TableNameParamSchema.safeParse(req.params);
    if (!paramValidation.success) {
      return res.status(400).json({ error: paramValidation.error.issues?.[0]?.message || 'Nama tabel tidak valid.' });
    }
    const cleared = await dismissSyncFailure(paramValidation.data.tableName);
    res.json({ success: true, cleared });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

async function handleUnifiedSync(req, res) {
  try {
    const bodyResult = SyncBodySchema.safeParse(req.body);
    const tower = bodyResult.success && bodyResult.data.tower ? bodyResult.data.tower : 'all';
    const division = bodyResult.success && bodyResult.data.division ? bodyResult.data.division : 'all';
    const sheetId = bodyResult.success ? bodyResult.data.sheetId : null;
    const force = bodyResult.success && req.body && req.body.force !== undefined ? Boolean(bodyResult.data.force) : true;
    const summary = await syncUnifiedTables({ division, tower, customSheetId: sheetId, force });
    if (!summary.success) {
      return res.status(500).json({ error: summary.error || 'Gagal sinkronisasi Google Sheets', ...summary });
    }
    res.json(summary);
  } catch (err) {
    console.error('Google Sheet Unified Sync Error:', err);
    res.status(500).json({ error: 'Terjadi kesalahan internal saat sinkronisasi Google Sheets.' });
  }
}

// POST /api/gsheet/sync-all & /api/gsheet/sync-unified (Khusus Super Admin)
router.post('/sync-all', verifyToken, requireRole('admin'), handleUnifiedSync);
router.post('/sync-unified', verifyToken, requireRole('admin'), handleUnifiedSync);

// POST /api/gsheet/cancel — Batalkan proses tarik data Google Sheets yang sedang berjalan (Khusus Super Admin)
router.post('/cancel', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { requestCancelSync } = require('../services/googleSheetStatusService');
    const result = requestCancelSync();
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'CANCEL_GSHEET_SYNC',
      tableName: 'ALL',
      reason: `Pembatalan tarik data Google Sheets (${result.completedCount ?? 0}/${result.totalCount ?? 0} selesai)`,
      ipAddress: req.ip,
    }).catch((e) => console.warn('[AuditLog] GSheet cancel log error:', e.message));
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('Google Sheet Cancel Error:', err);
    res.status(500).json({ error: err.message || 'Gagal membatalkan penarikan data.' });
  }
});

// POST /api/gsheet/sync-prod — Sync Production tables (Khusus Super Admin)
router.post('/sync-prod', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const summary = await syncAllProdTables({ force: true });
    res.json(summary);
  } catch (err) {
    console.error('Google Sheet Produksi Sync Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/gsheet/sync-pa — Sync PA tables (Khusus Super Admin)
router.post('/sync-pa', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { syncAllPaTables } = require('../services/googleSheetPaService');
    const summary = await syncAllPaTables({ force: true, tower: req.body?.tower || 'all', customSheetId: req.body?.sheetId || null });
    if (Array.isArray(summary?.results)) {
      await recordSyncResults(summary.results.map(r => ({ ...r, pic: 'PA' })), { triggerSource: 'manual' }).catch(() => {});
    }
    res.json(summary);
  } catch (err) {
    console.error('Google Sheet PA Sync Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/gsheet/sync-gbb — Sync GBB tables (Khusus Super Admin)
router.post('/sync-gbb', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { syncGbbData } = require('../services/gbbSyncService');
    const summary = await syncGbbData(req.body?.sheetId);
    await recordSyncResults([
      { table: 'gbb_penerimaan', label: 'Penerimaan Kopi Mentah', pic: 'RMW', success: !summary.errorPenerimaan, message: summary.errorPenerimaan || 'OK' },
      { table: 'gbb_transaksi_keluar', label: 'Pengeluaran ke UPBM', pic: 'RMW', success: !summary.errorKeluar, message: summary.errorKeluar || 'OK' },
    ], { triggerSource: 'manual' }).catch(() => {});
    res.json(summary);
  } catch (err) {
    console.error('Google Sheet GBB Sync Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/gsheet/sync-upbm — Sync UPBM tables (Khusus Super Admin)
router.post('/sync-upbm', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { syncAllUpbm } = require('../services/upbmSyncService');
    const summary = await syncAllUpbm(req.body?.sheetId);
    res.json(summary);
  } catch (err) {
    console.error('Google Sheet UPBM Sync Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/gsheet/sync/:tableName — Sync specific table (Khusus Super Admin)
router.post('/sync/:tableName', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const paramValidation = TableNameParamSchema.safeParse(req.params);
    if (!paramValidation.success) {
      return res.status(400).json({ error: paramValidation.error.issues?.[0]?.message || paramValidation.error.message });
    }
    if (paramValidation.data.tableName.startsWith('fgw_')) {
      return res.status(400).json({ error: 'Divisi FGW hanya menggunakan fitur Upload File, bukan Live Sync.' });
    }
    const bodyResult = SyncBodySchema.safeParse(req.body);
    const sheetId = bodyResult.success ? bodyResult.data.sheetId : null;
    const force = bodyResult.success && req.body && req.body.force !== undefined ? Boolean(bodyResult.data.force) : true;
    const result = await syncSingleTable(paramValidation.data.tableName, sheetId, force);
    res.json(result);
  } catch (err) {
    console.error('Single Table Google Sheet Sync Error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
