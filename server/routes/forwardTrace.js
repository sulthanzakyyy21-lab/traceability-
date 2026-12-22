const express = require('express');
const router = express.Router();
const {
  ForwardOptionsQuerySchema,
  ForwardCheckQuerySchema,
  ForwardTraceQuerySchema,
} = require('../schemas/forwardTraceSchema');
const { getForwardOptions, checkForwardSource } = require('../services/forwardLookupService');
const { getForwardTrace } = require('../services/forwardTraceService');

router.get('/options', async (req, res) => {
  const parsed = ForwardOptionsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: parsed.error.issues?.[0]?.message || 'Parameter opsi forward tidak valid.',
    });
  }
  try {
    const data = await getForwardOptions(parsed.data);
    return res.json({ success: true, ...data });
  } catch (err) {
    console.error('[Forward Options Error]:', err.message);
    return res.status(500).json({ success: false, error: 'Gagal memuat opsi bahan baku dari database.' });
  }
});

router.get('/check', async (req, res) => {
  const parsed = ForwardCheckQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      exists: false,
      error: parsed.error.issues?.[0]?.message || 'Parameter pengecekan bahan baku tidak valid.',
    });
  }
  try {
    const result = await checkForwardSource(parsed.data);
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Forward Check Error]:', err.message);
    return res.status(500).json({ success: false, exists: false, error: 'Gagal memverifikasi data bahan baku di MySQL.' });
  }
});

router.get('/', async (req, res) => {
  const parsed = ForwardTraceQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: parsed.error.issues?.[0]?.message || 'Parameter penelusuran forward tidak valid.',
    });
  }
  try {
    const result = await getForwardTrace(parsed.data);
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Forward Trace Error]:', err.message);
    return res.status(500).json({ success: false, error: 'Terjadi kesalahan saat menelusuri data forward.' });
  }
});

module.exports = router;
