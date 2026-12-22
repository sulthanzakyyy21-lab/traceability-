const pool = require('../db');
const { toIsoDate } = require('../utils/upbmSelectionHelper');

const normCoffee = (v) => String(v || '').replace(/\s+/g, '').toUpperCase().replace(/^0+/, '');

async function enrichUpbmRowsWithLot(rows = [], dbPool = pool) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const palets = [...new Set(rows.map((r) => String(r.no_palet || '').trim().toUpperCase()).filter(Boolean))];
  if (!palets.length) return rows;
  try {
    const ph = palets.map(() => '?').join(', ');
    const [inRows] = await dbPool.query(
      `SELECT id_lot, no_palet, jenis_kopi, DATE_FORMAT(tanggal_masuk, '%Y-%m-%d') AS tgl_iso, sheet_row
       FROM gbb_penerimaan
       WHERE UPPER(TRIM(no_palet)) IN (${ph})
       ORDER BY tanggal_masuk DESC, sheet_row DESC`,
      palets
    );
    const byPal = new Map();
    for (const r of inRows) {
      const pal = String(r.no_palet || '').trim().toUpperCase();
      if (!byPal.has(pal)) byPal.set(pal, []);
      byPal.get(pal).push({ ...r, _coffee: normCoffee(r.jenis_kopi) });
    }
    return rows.map((r) => {
      const pal = String(r.no_palet || '').trim().toUpperCase();
      const inloadIso = toIsoDate(r.tanggal_inload) || '9999-99-99';
      const coffee = normCoffee(r.jenis_kopi);
      const cands = byPal.get(pal) || [];
      const hit = cands.find((c) => c.tgl_iso <= inloadIso && (!coffee || !c._coffee || c._coffee === coffee))
        || cands.find((c) => c.tgl_iso <= inloadIso)
        || null;
      return {
        ...r,
        id_lot: hit?.id_lot || '-',
        _penerimaan_sheet_row: hit?.sheet_row || null,
      };
    });
  } catch (_) {
    return rows;
  }
}

module.exports = { enrichUpbmRowsWithLot };
