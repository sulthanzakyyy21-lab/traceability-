const express = require('express');
const router = express.Router();
const { BatchLookupQuerySchema, BatchSuggestQuerySchema } = require('../schemas/traceSchema');
const { checkBatchExists, getAvailableBatches } = require('../services/batchLookupService');

router.get('/batch-check', async (req, res) => {
  const parsed = BatchLookupQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      exists: false,
      error: parsed.error.issues?.[0]?.message || 'Parameter pengecekan batch tidak valid.',
    });
  }
  try {
    const result = await checkBatchExists(parsed.data);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, exists: false, error: err.message });
  }
});

router.get('/batches', async (req, res) => {
  const parsed = BatchSuggestQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      batches: [],
      error: parsed.error.issues?.[0]?.message || 'Parameter daftar batch tidak valid.',
    });
  }
  try {
    const batches = await getAvailableBatches(parsed.data);
    res.json({ success: true, batches });
  } catch (err) {
    res.status(500).json({ success: false, batches: [], error: err.message });
  }
});

module.exports = router;

