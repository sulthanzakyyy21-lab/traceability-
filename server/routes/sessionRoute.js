const express = require('express');
const router = express.Router();
const { verifyToken, optionalToken, requireRole } = require('../middleware/auth');
const { recordAuditLog } = require('../services/auditLogService');
const {
  getActiveSession,
  startSession,
  stopSession,
  resetSession
} = require('../services/auditSessionService');

// GET /api/trace/session/active - Sinkronisasi status audit real-time per batch
router.get('/active', async (req, res) => {
  try {
    const { no_batch, tahun, tower } = req.query;
    const session = await getActiveSession({ no_batch, tahun, tower });
    return res.json({ success: true, session });
  } catch (err) {
    console.error('GET /api/trace/session/active error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/trace/session/start - Wewenang mutlak Super Admin
router.post('/start', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { no_batch, tahun, tower } = req.body;
    if (!no_batch || !String(no_batch).trim()) {
      return res.status(400).json({ success: false, error: 'Nomor batch wajib disertakan untuk memulai sesi audit.' });
    }
    const session = await startSession({
      no_batch: String(no_batch).trim(),
      tahun: tahun || 2026,
      tower: tower || '1',
      user: req.user?.username || 'admin'
    });
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'START_AUDIT',
      tableName: 'audit_session_state',
      recordId: String(no_batch).trim(),
      reason: `Mulai simulasi audit batch ${no_batch} (Tower ${tower || '1'})`,
      afterData: session,
      ipAddress: req.ip || req.connection?.remoteAddress
    });
    return res.json({ success: true, session });
  } catch (err) {
    console.error('POST /api/trace/session/start error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/trace/session/stop - Wewenang Admin atau Tim Verifikasi (Produksi/PA)
router.post('/stop', verifyToken, requireRole('admin', 'produksi', 'pa'), async (req, res) => {
  try {
    const { no_batch, tahun, tower } = req.body;
    const session = await stopSession({ no_batch, tahun, tower });
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'STOP_AUDIT',
      tableName: 'audit_session_state',
      recordId: String(no_batch || '').trim(),
      reason: `Selesai/Hentikan simulasi audit batch ${no_batch || '-'} (Tower ${tower || '1'})`,
      afterData: session,
      ipAddress: req.ip || req.connection?.remoteAddress
    });
    return res.json({ success: true, session });
  } catch (err) {
    console.error('POST /api/trace/session/stop error:', err);
    return res.status(err.statusCode || 500).json({ success: false, error: err.message, pendingBlocks: err.pendingBlocks || [] });
  }
});

// POST /api/trace/session/reset - Wewenang mutlak Super Admin
router.post('/reset', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { no_batch, tahun, tower } = req.body;
    const session = await resetSession({ no_batch, tahun, tower });
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'RESET_AUDIT',
      tableName: 'audit_session_state',
      recordId: String(no_batch || '').trim(),
      reason: `Reset simulasi audit batch ${no_batch || '-'} (Tower ${tower || '1'}) ke status awal`,
      afterData: session,
      ipAddress: req.ip || req.connection?.remoteAddress
    });
    return res.json({ success: true, session });
  } catch (err) {
    console.error('POST /api/trace/session/reset error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
