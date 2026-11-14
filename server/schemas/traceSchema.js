const { z } = require('zod');

/**
 * Zod schema for /api/trace query parameters
 * Guarantees type safety and rejects invalid or missing parameters.
 */
const TraceQuerySchema = z.object({
  noBatchFull: z.string().optional(),
  batch: z.string().optional(),
  noBatch: z.string().optional(),
  tower: z.enum(['1', '2'], {
    errorMap: () => ({ message: 'Parameter tower harus bernilai 1 atau 2.' }),
  }),
  tahun: z.coerce.number().optional().nullable(),
  tglProduksi: z.string().optional().nullable(),
  totalOutput: z.coerce.number().positive('totalOutput harus angka positif.').optional().nullable(),
}).transform(data => {
  const full = data.noBatchFull || data.noBatch || data.batch || '';
  return {
    ...data,
    noBatchFull: full.trim(),
  };
}).refine(data => data.noBatchFull.length > 0, {
  message: 'Parameter noBatchFull / batch wajib diisi.',
  path: ['noBatchFull'],
});

const BatchLookupQuerySchema = z.object({
  tower: z.enum(['1', '2'], {
    errorMap: () => ({ message: 'Parameter tower harus bernilai 1 atau 2.' }),
  }),
  tahun: z.coerce.number().int().min(2000).max(2100),
  batch: z.coerce.number().int().positive('Nomor batch harus angka positif.'),
});

const BatchSuggestQuerySchema = z.object({
  tower: z.enum(['1', '2'], {
    errorMap: () => ({ message: 'Parameter tower harus bernilai 1 atau 2.' }),
  }),
  tahun: z.coerce.number().int().min(2000).max(2100),
  q: z.string().optional().default(''),
  limit: z.coerce.number().int().min(1).max(20).optional().default(8),
});

module.exports = {
  TraceQuerySchema,
  BatchLookupQuerySchema,
  BatchSuggestQuerySchema,
};

