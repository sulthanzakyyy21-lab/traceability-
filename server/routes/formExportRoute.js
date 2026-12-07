const express = require('express');
const xlsx = require('xlsx');
const { z } = require('zod');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

const ExportFormSchema = z.object({
  filenameBase: z.string().max(120).optional(),
  woCode: z.string().max(80).optional(),
  batch: z.string().max(80).optional(),
  infoRows: z.array(z.tuple([z.string().max(120), z.string().max(400), z.string().max(120), z.string().max(400)])).max(20),
  identityRows: z.array(z.tuple([z.string().max(120), z.string().max(400), z.string().max(120), z.string().max(400)])).max(20),
  flowRows: z.array(z.object({
    flowName: z.string().max(120),
    flowRowSpan: z.number().int().min(0).max(100),
    blockRowSpan: z.number().int().min(0).max(100),
    isHeader: z.boolean().optional(),
    label: z.string().max(240),
    value: z.string().max(1000),
    docs: z.string().max(1000),
    pic: z.string().max(120),
  })).max(300),
  signatures: z.array(z.object({
    role: z.string().max(80),
    name: z.string().max(200),
    title: z.string().max(120),
  })).max(6),
  footerText: z.string().max(300).optional(),
});

function sanitizeFilePart(s) {
  return String(s || 'Form').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'Form';
}

function buildFormWorkbook(data) {
  const aoa = [];
  const merges = [];

  aoa.push(['PT. SANTOS JAYA ABADI', 'FORM LAPORAN TRACEABILITY', '', 'Dokumen No.: F/QC/01.030', '', 'Rev. 01 | Hal. 1/2']);
  merges.push({ s: { r: 0, c: 1 }, e: { r: 0, c: 2 } }, { s: { r: 0, c: 3 }, e: { r: 0, c: 4 } });
  if (data.woCode || data.batch) {
    aoa.push([`Work Order: ${data.woCode || '-'}`, `Batch: ${data.batch || '-'}`, '', 'Berlaku Tgl.: 15/06/2026', '', '']);
    merges.push({ s: { r: 1, c: 1 }, e: { r: 1, c: 2 } }, { s: { r: 1, c: 3 }, e: { r: 1, c: 5 } });
  }
  aoa.push([]);

  const addTwoColSection = (leftTitle, rightTitle, rows) => {
    const hdrIdx = aoa.length;
    aoa.push([leftTitle, '', '', rightTitle, '', '']);
    merges.push({ s: { r: hdrIdx, c: 0 }, e: { r: hdrIdx, c: 2 } }, { s: { r: hdrIdx, c: 3 }, e: { r: hdrIdx, c: 5 } });
    for (const [lKey, lVal, rKey, rVal] of rows) {
      const rIdx = aoa.length;
      aoa.push([lKey, lVal, '', rKey, rVal, '']);
      merges.push({ s: { r: rIdx, c: 1 }, e: { r: rIdx, c: 2 } }, { s: { r: rIdx, c: 4 }, e: { r: rIdx, c: 5 } });
    }
    aoa.push([]);
  };

  addTwoColSection('INFORMASI PELAKSANAAN TRACEABILITY', 'APPROVAL', data.infoRows);
  addTwoColSection('IDENTITAS PRODUK (BACKWARD)', 'IDENTITAS BAHAN / PROSES (FORWARD)', data.identityRows);

  aoa.push(['Flow Process', 'Penjelasan Proses', 'Nilai / Keterangan', 'Nomor & Judul Dokumen', 'PIC', 'Temuan / Saran']);
  for (const row of data.flowRows) {
    const rIdx = aoa.length;
    const procLabel = row.isHeader ? `[${row.label}]` : row.label;
    aoa.push([row.flowName, procLabel, row.value, row.docs, row.pic, '-']);
    if (row.flowRowSpan > 1) merges.push({ s: { r: rIdx, c: 0 }, e: { r: rIdx + row.flowRowSpan - 1, c: 0 } });
    if (row.blockRowSpan > 1) {
      merges.push(
        { s: { r: rIdx, c: 3 }, e: { r: rIdx + row.blockRowSpan - 1, c: 3 } },
        { s: { r: rIdx, c: 4 }, e: { r: rIdx + row.blockRowSpan - 1, c: 4 } },
        { s: { r: rIdx, c: 5 }, e: { r: rIdx + row.blockRowSpan - 1, c: 5 } }
      );
    }
  }

  aoa.push([]);
  if (data.signatures.length > 0) {
    const rRole = aoa.length;
    const roleRow = [], nameRow = [], titleRow = [];
    data.signatures.forEach((sig, idx) => {
      const col = idx === 0 ? 0 : idx === 1 ? 1 : idx === 2 ? 3 : 4;
      while (roleRow.length < col) { roleRow.push(''); nameRow.push(''); titleRow.push(''); }
      roleRow.push(sig.role);
      nameRow.push(sig.name);
      titleRow.push(sig.title);
    });
    aoa.push(roleRow, ['', '', '', '', '', ''], nameRow, titleRow);
    merges.push(
      { s: { r: rRole, c: 1 }, e: { r: rRole, c: 2 } }, { s: { r: rRole, c: 4 }, e: { r: rRole, c: 5 } },
      { s: { r: rRole + 2, c: 1 }, e: { r: rRole + 2, c: 2 } }, { s: { r: rRole + 2, c: 4 }, e: { r: rRole + 2, c: 5 } },
      { s: { r: rRole + 3, c: 1 }, e: { r: rRole + 3, c: 2 } }, { s: { r: rRole + 3, c: 4 }, e: { r: rRole + 3, c: 5 } }
    );
  }
  if (data.footerText) aoa.push([], [data.footerText]);

  const ws = xlsx.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [{ wch: 22 }, { wch: 32 }, { wch: 44 }, { wch: 34 }, { wch: 16 }, { wch: 22 }];
  const wb = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(wb, ws, 'Form F-QC-01.030');
  return xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

router.post('/', verifyToken, (req, res) => {
  const parsed = ExportFormSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: 'Payload ekspor form tidak valid.' });
  }
  const buf = buildFormWorkbook(parsed.data);
  const base = sanitizeFilePart(parsed.data.filenameBase || 'Form_F-QC-01.030');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  res.send(buf);
});

module.exports = router;
module.exports.buildFormWorkbook = buildFormWorkbook;
