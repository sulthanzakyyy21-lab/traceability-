const express = require('express');
const router = express.Router();
const { verifyToken, requireRole } = require('../middleware/auth');
const { recordAuditLog } = require('../services/auditLogService');
const { getAllWorkOrders, upsertWorkOrder, deleteWorkOrder } = require('../services/workOrderService');
const pool = require('../db');
const { evaluateFlowPicGate } = require('../review/completionGate');

router.get('/', async (req, res) => {
  try {
    const workOrders = await getAllWorkOrders();
    return res.json({ success: true, count: workOrders.length, workOrders });
  } catch (err) {
    console.error('GET /api/trace/work-orders error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    if (String(req.body?.status || '').toLowerCase() === 'completed' && String(req.body?.jenis || 'Backward') !== 'Forward') {
      const gate = await evaluateFlowPicGate(pool, {
        batch: req.body.noBatch || req.body.targetBatch,
        tahun: req.body.tahun || 2026,
        tower: req.body.tower || '1',
      });
      if (gate.enforceable && !gate.eligible) {
        return res.status(409).json({ success: false, error: gate.reason, pendingBlocks: gate.pendingBlocks });
      }
    }
    const saved = await upsertWorkOrder(req.body);
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'SAVE_WORK_ORDER',
      tableName: 'traceability_work_orders',
      recordId: String(req.body?.noBatch || req.body?.code || saved?.code || 'WO').trim(),
      reason: `Simpan/update Work Order ${req.body?.code || ''} (Batch: ${req.body?.noBatch || '-'}, Status: ${req.body?.status || 'draft'})`,
      afterData: { code: saved?.code, noBatch: saved?.noBatch, status: saved?.status, duration: saved?.duration },
      ipAddress: req.ip || req.connection?.remoteAddress
    });
    return res.json({ success: true, workOrder: saved });
  } catch (err) {
    console.error('POST /api/trace/work-orders error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:id', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const ok = await deleteWorkOrder(req.params.id);
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username,
      role: req.user?.role,
      action: 'DELETE_WORK_ORDER',
      tableName: 'traceability_work_orders',
      recordId: String(req.params.id).trim(),
      reason: `Hapus Work Order ID: ${req.params.id}`,
      ipAddress: req.ip || req.connection?.remoteAddress
    });
    return res.json({ success: ok });
  } catch (err) {
    console.error('DELETE /api/trace/work-orders/:id error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
