const express = require('express');
const router = express.Router();
const { saveVerification, resetVerification, getVerification } = require('../services/verificationService');
const { saveManualPics, parseManualPics } = require('../services/manualPicService');
const { validateBatchContext } = require('../services/verificationHelpers');
const { verifyToken, requireRole } = require('../middleware/auth');

router.post('/', verifyToken, requireRole('admin', 'produksi', 'pa', 'qc'), async (req, res) => {
  try {
    const ipAddress = req.ip || req.connection?.remoteAddress || null;
    const saved = await saveVerification(req.body || {}, req.user, { ipAddress });
    return res.json({ success: true, verification: saved });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error('POST /api/trace/verify error:', err);
    return res.status(status).json({ success: false, error: err.message });
  }
});

router.post('/pics', verifyToken, requireRole('admin', 'produksi', 'pa', 'qc', 'fgw', 'rmw'), async (req, res) => {
  try {
    const ipAddress = req.ip || req.connection?.remoteAddress || null;
    const saved = await saveManualPics(req.body || {}, req.user, { ipAddress });
    return res.json({ success: true, verification: saved.verification, manual_pics: saved.manual_pics });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error('POST /api/trace/verify/pics error:', err);
    return res.status(status).json({ success: false, error: err.message });
  }
});

router.post('/reset', verifyToken, requireRole('admin'), async (req, res) => {
  try {
    const { no_batch, tahun, tower } = req.body || {};
    const ipAddress = req.ip || req.connection?.remoteAddress || null;
    const result = await resetVerification(no_batch, tahun, tower, req.user, { ipAddress });
    return res.json({ success: true, message: 'Verifikasi manual berhasil direset.', ...result });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error('POST /api/trace/verify/reset error:', err);
    return res.status(status).json({ success: false, error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const { batch, no_batch, tahun, tower } = req.query;
    const { cleanBatch, cleanYear, cleanTower } = validateBatchContext(batch || no_batch, tahun, tower);
    const record = await getVerification(cleanBatch, cleanYear, cleanTower);
    return res.json({ success: true, verification: record, manual_pics: parseManualPics(record?.manual_pics) });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error('GET /api/trace/verify error:', err);
    return res.status(status).json({ success: false, error: err.message });
  }
});

router.get('/:batch(*)', async (req, res) => {
  try {
    const batch = req.params.batch;
    const { tahun, tower } = req.query;
    const { cleanBatch, cleanYear, cleanTower } = validateBatchContext(batch, tahun, tower);
    const record = await getVerification(cleanBatch, cleanYear, cleanTower);
    return res.json({ success: true, verification: record, manual_pics: parseManualPics(record?.manual_pics) });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error('GET /api/trace/verify/:batch error:', err);
    return res.status(status).json({ success: false, error: err.message });
  }
});

module.exports = router;
