const pool = require('../db');
const { ensureQcBkmTable } = require('../db/migrations/createQcBkmTable');

const normPlate = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const normCoffee = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');

function toIsoDate(val) {
  if (!val) return null;
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return null;
}

function dayDiff(isoA, isoB) {
  if (!isoA || !isoB) return 999;
  return Math.abs(Math.round((new Date(`${isoA}T00:00:00Z`) - new Date(`${isoB}T00:00:00Z`)) / 86400000));
}

function uniqJoin(arr, sep = ' ; ') {
  const vals = [...new Set(arr.map((v) => (v == null ? '' : String(v).trim())).filter((v) => v && v !== '-' && v.toLowerCase() !== 'null'))];
  return vals.length ? vals.join(sep) : null;
}

function fmtNumVal(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(String(v).replace('%', '').replace(',', '.'));
  return Number.isFinite(n) ? String(parseFloat(n.toFixed(2))) : String(v).trim();
}

function summarizeQcBkmRows(matchedRows) {
  if (!matchedRows || matchedRows.length === 0) return null;
  const kaList = matchedRows.map((r) => fmtNumVal(r.rata_rata_kadar_air)).filter(Boolean);
  const okList = matchedRows.map((r) => {
    const n = fmtNumVal(r.biji_ok_pct);
    return n ? `${n}%` : null;
  }).filter(Boolean);
  const fmList = matchedRows.map((r) => {
    const n = fmtNumVal(r.kadar_kotoran_fm_pct);
    return n ? `${n}%` : null;
  }).filter(Boolean);

  return {
    serangga_hidup: uniqJoin(matchedRows.map((r) => r.serangga_hidup)),
    biji_berbau: uniqJoin(matchedRows.map((r) => r.biji_berbau)),
    warna: uniqJoin(matchedRows.map((r) => r.warna)),
    kadar_air: kaList.length ? [...new Set(kaList)].join(' ; ') : null,
    biji_ok: okList.length ? [...new Set(okList)].join(' ; ') : null,
    fm: fmList.length ? [...new Set(fmList)].join(' ; ') : null,
    status: uniqJoin(matchedRows.map((r) => r.status)),
    no_kedatangan: uniqJoin(matchedRows.map((r) => r.no_kedatangan), ', '),
    keterangan: uniqJoin(matchedRows.map((r) => r.keterangan)),
    raw_rows: matchedRows,
  };
}

async function queryQcBkmForDeliveries(deliveries = [], dbPool = pool) {
  if (!Array.isArray(deliveries) || deliveries.length === 0) return null;
  const targets = deliveries
    .map((d) => ({
      iso: toIsoDate(d.tgl_iso || d.tanggal_masuk || d.tanggal_kedatangan || d.tgl),
      plate: normPlate(d.no_pol || d.no_truk || d.no_kendaraan),
      coffee: normCoffee(d.jenis_kopi || d.jenis_bahan),
    }))
    .filter((t) => t.plate && t.iso);

  if (targets.length === 0) return null;

  try {
    await ensureQcBkmTable(dbPool);
    const plates = [...new Set(targets.map((t) => t.plate))];
    const ph = plates.map(() => '?').join(', ');
    const [candidates] = await dbPool.query(
      `SELECT id, sheet_row, no_kedatangan, truk, bulan,
              DATE_FORMAT(tanggal, '%Y-%m-%d') AS tgl_iso,
              DATE_FORMAT(tanggal, '%d/%m/%Y') AS tanggal,
              no_kendaraan, supplier, jenis_kopi, jumlah_karung, quantity,
              serangga_hidup, biji_berbau, warna,
              kadar_air_1, kadar_air_2, kadar_air_3, rata_rata_kadar_air,
              biji_ok_pct, kadar_kotoran_fm_pct,
              kulit_gram, ranting_gram, tanah_gram, batu_gram, lain2_gram,
              biji_hitam, biji_berjamur, hitam_sebagian, hitam_pecah, kopi_gelondong,
              biji_cokelat, biji_pecah, biji_muda, biji_berlubang_1, biji_berlubang_gt1,
              biji_bertutul, ranting_tanah_batu_besar, ranting_tanah_batu_sedang,
              ranting_tanah_batu_kecil, biji_ok_gram, status, keterangan
       FROM qc_bkm
       WHERE UPPER(REPLACE(REPLACE(COALESCE(no_kendaraan, ''), ' ', ''), '-', '')) IN (${ph})
       ORDER BY tanggal ASC, id ASC`,
      plates
    );
    if (!candidates || candidates.length === 0) return null;

    const matchedMap = new Map();
    for (const t of targets) {
      const samePlate = candidates.filter((c) => normPlate(c.no_kendaraan) === t.plate);
      const exact = samePlate.filter((c) => c.tgl_iso === t.iso);
      let hits = exact;
      if (hits.length === 0) {
        hits = samePlate.filter((c) => dayDiff(c.tgl_iso, t.iso) <= 2 && (!t.coffee || !c.jenis_kopi || normCoffee(c.jenis_kopi) === t.coffee));
      }
      for (const h of hits) {
        if (!matchedMap.has(h.id)) matchedMap.set(h.id, h);
      }
    }

    return summarizeQcBkmRows(Array.from(matchedMap.values()));
  } catch (err) {
    if (err && err.code === 'ER_NO_SUCH_TABLE') return null;
    console.warn('[QC BKM Query Warning]:', err.message);
    return null;
  }
}

module.exports = { queryQcBkmForDeliveries, summarizeQcBkmRows, normPlate, toIsoDate };
