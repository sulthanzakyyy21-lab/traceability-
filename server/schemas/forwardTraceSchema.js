const { z } = require('zod');

const ID_MONTHS = {
  januari: '01', jan: '01', februari: '02', feb: '02', maret: '03', mar: '03',
  april: '04', apr: '04', mei: '05', may: '05', juni: '06', jun: '06',
  juli: '07', jul: '07', agustus: '08', agu: '08', agt: '08', aug: '08',
  september: '09', sep: '09', sept: '09', oktober: '10', okt: '10', oct: '10',
  november: '11', nov: '11', nop: '11', desember: '12', des: '12', dec: '12',
};

function normalizeForwardDate(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const indo = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (indo) {
    const mo = ID_MONTHS[indo[2].toLowerCase()];
    if (mo) return `${indo[3]}-${mo}-${indo[1].padStart(2, '0')}`;
  }
  return '';
}

const ForwardOptionsQuerySchema = z.object({
  tahun: z.coerce.number().int().min(2000).max(2100).optional(),
  supplier: z.string().trim().max(160).optional(),
  jenisKopi: z.string().trim().max(60).optional(),
  tanggalMasuk: z.string().trim().max(40).optional(),
}).transform((d) => ({
  tahun: d.tahun,
  supplier: d.supplier || '',
  jenisKopi: d.jenisKopi || '',
  tanggalMasuk: d.tanggalMasuk ? normalizeForwardDate(d.tanggalMasuk) : '',
}));

const ForwardSourceSchema = z.object({
  supplier: z.string().trim().max(160).optional().default(''),
  jenisKopi: z.string().trim().min(1, 'Jenis kopi mentah wajib diisi.').max(60),
  tanggalMasuk: z.string().trim().min(1, 'Tanggal kedatangan wajib diisi.').max(40),
  noPol: z.string().trim().max(50).optional().default(''),
  suratJalan: z.string().trim().max(120).optional().default(''),
}).transform((d) => ({
  supplier: d.supplier || '',
  jenisKopi: d.jenisKopi,
  tanggalMasuk: normalizeForwardDate(d.tanggalMasuk),
  noPol: d.noPol || '',
  suratJalan: d.suratJalan || '',
})).refine((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.tanggalMasuk), {
  message: 'Format tanggal kedatangan tidak valid. Gunakan YYYY-MM-DD atau DD/MM/YYYY.',
  path: ['tanggalMasuk'],
});

module.exports = {
  normalizeForwardDate,
  ForwardOptionsQuerySchema,
  ForwardCheckQuerySchema: ForwardSourceSchema,
  ForwardTraceQuerySchema: ForwardSourceSchema,
};
