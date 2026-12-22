const express = require('express');
const { z } = require('zod');
const { verifyToken } = require('../middleware/auth');
const { buildFormWorkbook } = require('../services/formExcelBuilder');

const router = express.Router();

const ExportFormSchema = z.object({
  filenameBase: z.string().max(200).nullish(),
  woCode: z.string().max(120).nullish(),
  batch: z.string().max(200).nullish(),
  infoRows: z.array(z.tuple([z.string().max(200), z.string().max(1000), z.string().max(200), z.string().max(1000)])).max(50),
  identityRows: z.array(z.tuple([z.string().max(200), z.string().max(1000), z.string().max(200), z.string().max(1000)])).max(50),
  flowRows: z.array(z.object({
    flowName: z.string().max(200),
    flowRowSpan: z.number().int().min(0).max(10000),
    blockRowSpan: z.number().int().min(0).max(10000),
    isHeader: z.boolean().optional(),
    label: z.string().max(1000),
    value: z.string().max(32000),
    docs: z.string().max(4000),
    pic: z.string().max(240),
    imageBase64: z.string().max(4000000).nullish(),
    imageWidth: z.number().int().min(10).max(8000).nullish(),
    imageHeight: z.number().int().min(10).max(12000).nullish(),
    images: z.array(z.object({
      title: z.string().max(160).nullish(),
      imageBase64: z.string().max(4000000),
      imageWidth: z.number().int().min(10).max(8000),
      imageHeight: z.number().int().min(10).max(12000),
    })).max(6).nullish(),
  })).max(10000),
  signatures: z.array(z.object({
    role: z.string().max(120),
    name: z.string().max(300),
    title: z.string().max(200),
  })).max(12),
  footerText: z.string().max(1000).nullish(),
});

function sanitizeFilePart(s) {
  return String(s || 'Form').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'Form';
}

router.post('/', verifyToken, async (req, res, next) => {
  try {
    const parsed = ExportFormSchema.safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues?.[0];
      console.warn('[ExportForm] Invalid payload:', first?.path?.join('.'), first?.message);
      return res.status(400).json({ success: false, error: `Payload ekspor form tidak valid (${first?.path?.join('.') || 'schema'}: ${first?.message || 'invalid'}).` });
    }
    const buf = await buildFormWorkbook(parsed.data);
    const base = sanitizeFilePart(parsed.data.filenameBase || 'Form_F-QC-01.030');
    res.setHeader('Cache-Control', 'no-transform');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.buildFormWorkbook = buildFormWorkbook;
