const express = require('express');
const router = express.Router();
const { optionalToken } = require('../middleware/auth');
const {
  getAllWorkOrders,
  upsertWorkOrder,
  deleteWorkOrder
} = require('../services/workOrderService');

router.get('/', async (req, res) => {
  try {
    const workOrders = await getAllWorkOrders();
    return res.json({ success: true, count: workOrders.length, workOrders });
  } catch (err) {
    console.error('GET /api/trace/work-orders error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/', optionalToken, async (req, res) => {
  if (req.user && req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      error: 'Akses Ditolak: Hanya Super Admin yang berwenang membuat atau mengubah Work Order.'
    });
  }
  try {
    const saved = await upsertWorkOrder(req.body);
    return res.json({ success: true, workOrder: saved });
  } catch (err) {
    console.error('POST /api/trace/work-orders error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:id', optionalToken, async (req, res) => {
  if (req.user && req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      error: 'Akses Ditolak: Hanya Super Admin yang berwenang menghapus Work Order.'
    });
  }
  try {
    const ok = await deleteWorkOrder(req.params.id);
    return res.json({ success: ok });
  } catch (err) {
    console.error('DELETE /api/trace/work-orders/:id error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
