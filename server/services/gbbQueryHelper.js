const pool = require('../db');

function normalizeCoffeeKey(raw) {
  return String(raw || '').replace(/\s+/g, '').replace(/^0+/, '').toUpperCase();
}

function normalizeShiftKey(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim().toUpperCase();
}

function normalizePaletKey(raw) {
  return String(raw || '').trim().toUpperCase();
}

function prevDayIso(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 1));
  return d.toISOString().slice(0, 10);
}

function extractUpbmProcessKeys(upbmRawRows = [], fallbackCoffeeCodes = []) {
  const keyMap = new Map();
  const paletSet = new Set();
  for (const r of Array.isArray(upbmRawRows) ? upbmRawRows : []) {
    const tgl = String(r?.tanggal_inload || '').split('T')[0].split(' ')[0].trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl)) continue;
    const shift = normalizeShiftKey(r?.shift);
    const coffee = normalizeCoffeeKey(r?.jenis_kopi) || normalizeCoffeeKey(fallbackCoffeeCodes[0]);
    if (!coffee) continue;
    const palet = normalizePaletKey(r?.no_palet);
    if (palet) paletSet.add(palet);
    const k = `${tgl}|${shift}|${coffee}`;
    if (!keyMap.has(k)) keyMap.set(k, { tanggal: tgl, shift, coffeeCode: coffee });
  }
  return { keys: Array.from(keyMap.values()), paletSet };
}

async function fetchOutboundForDates(dates, dbPool = pool) {
  if (!dates || dates.length === 0) return [];
  const ph = dates.map(() => '?').join(', ');
  const [rows] = await dbPool.query(
    `SELECT id, sheet_row, id_keluar, id_permintaan,
            DATE_FORMAT(tanggal_keluar, '%Y-%m-%d') AS tgl_iso,
            DATE_FORMAT(tanggal_keluar, '%d/%m/%Y') AS tgl_keluar,
            shift_keluar, id_lot, no_palet, jenis_kopi, karung_keluar, kg_keluar, tujuan
     FROM gbb_transaksi_keluar
     WHERE tanggal_keluar IN (${ph})
       AND (tujuan IS NULL OR tujuan = '' OR UPPER(TRIM(tujuan)) = 'UPBM')
     ORDER BY tanggal_keluar DESC, id ASC`,
    dates
  );
  return rows || [];
}

async function queryOutboundByUpbmKeys(upbmKeys, upbmPalets = [], dbPool = pool) {
  if (!Array.isArray(upbmKeys) || upbmKeys.length === 0) {
    return { outboundRows: [], matchStrategy: 'none' };
  }
  const paletSet = new Set((upbmPalets || []).map(normalizePaletKey).filter(Boolean));
  const exactDates = [...new Set(upbmKeys.map((k) => k.tanggal))];
  const exactSet = new Set(upbmKeys.map((k) => `${k.tanggal}|${k.shift}|${k.coffeeCode}`));

  const pass1Raw = await fetchOutboundForDates(exactDates, dbPool);
  const exactMatches = pass1Raw.filter((r) => {
    const k = `${r.tgl_iso}|${normalizeShiftKey(r.shift_keluar)}|${normalizeCoffeeKey(r.jenis_kopi)}`;
    return exactSet.has(k);
  });

  if (exactMatches.length > 0) {
    const paletHits = paletSet.size > 0
      ? exactMatches.filter((r) => paletSet.has(normalizePaletKey(r.no_palet)))
      : [];
    return paletHits.length > 0
      ? { outboundRows: paletHits, matchStrategy: 'upbm_key_exact_palet' }
      : { outboundRows: exactMatches, matchStrategy: 'upbm_key_exact' };
  }

  // Fallback H-1 (tanggal_inload - 1 hari) bila tanggal & shift persis tidak ditemukan
  const h1Dates = [...new Set(upbmKeys.map((k) => prevDayIso(k.tanggal)).filter(Boolean))];
  const h1CoffeeSet = new Set(upbmKeys.map((k) => `${prevDayIso(k.tanggal)}|${k.coffeeCode}`));
  const h1ShiftSet = new Set(upbmKeys.map((k) => `${prevDayIso(k.tanggal)}|${k.shift}|${k.coffeeCode}`));

  const pass2Raw = await fetchOutboundForDates(h1Dates, dbPool);
  const h1Matches = pass2Raw.filter((r) => h1CoffeeSet.has(`${r.tgl_iso}|${normalizeCoffeeKey(r.jenis_kopi)}`));
  if (h1Matches.length === 0) return { outboundRows: [], matchStrategy: 'none' };

  const h1PaletHits = paletSet.size > 0
    ? h1Matches.filter((r) => paletSet.has(normalizePaletKey(r.no_palet)))
    : [];
  if (h1PaletHits.length > 0) return { outboundRows: h1PaletHits, matchStrategy: 'upbm_key_h1_palet' };

  const h1ShiftHits = h1Matches.filter((r) => h1ShiftSet.has(`${r.tgl_iso}|${normalizeShiftKey(r.shift_keluar)}|${normalizeCoffeeKey(r.jenis_kopi)}`));
  if (h1ShiftHits.length > 0) return { outboundRows: h1ShiftHits, matchStrategy: 'upbm_key_h1_shift' };

  return { outboundRows: h1Matches, matchStrategy: 'upbm_key_h1' };
}

function extractCoreLotKey(idLot) {
  const s = String(idLot || '').trim();
  const idx = s.indexOf('-');
  if (idx === -1) return '';
  return s.slice(idx + 1).replace(/\s+/g, '').toUpperCase();
}

async function queryInboundByLotIds(lotIds, dbPool = pool) {
  const cleanLots = [...new Set((lotIds || []).map((l) => String(l || '').trim()).filter(Boolean))];
  if (cleanLots.length === 0) return [];
  const coreKeys = [...new Set(cleanLots.map(extractCoreLotKey).filter(Boolean))];
  const lotPh = cleanLots.map(() => '?').join(', ');
  const whereClause = coreKeys.length > 0
    ? `TRIM(p.id_lot) IN (${lotPh}) OR UPPER(REPLACE(CONCAT(TRIM(COALESCE(p.no_lot, '')), '-', TRIM(COALESCE(p.no_palet, ''))), ' ', '')) IN (${coreKeys.map(() => '?').join(', ')})`
    : `TRIM(p.id_lot) IN (${lotPh})`;
  const params = coreKeys.length > 0 ? [...cleanLots, ...coreKeys] : cleanLots;
  const [rows] = await dbPool.query(
    `SELECT
       p.surat_jalan, DATE_FORMAT(p.tanggal_masuk, '%d/%m/%Y') as tgl,
       p.supplier, p.no_pol, p.jenis_kopi, ROUND(SUM(p.berat_netto), 1) as total_kg,
       MAX(p.status_mutu) as status_mutu, MAX(p.kadar_air) as kadar_air,
       MAX(DATE_FORMAT(p.tanggal_serah_terima, '%d/%m/%Y')) as tgl_serah_terima_db,
       GROUP_CONCAT(DISTINCT p.no_palet) as palets_in_truck,
       GROUP_CONCAT(DISTINCT TRIM(p.id_lot)) as matched_lots,
       MAX(p.pic_rmw) as pic
     FROM gbb_penerimaan p
     WHERE ${whereClause}
     GROUP BY p.surat_jalan, p.tanggal_masuk, p.supplier, p.no_pol, p.jenis_kopi
     ORDER BY p.tanggal_masuk DESC LIMIT 50`,
    params
  );
  return rows || [];
}

module.exports = {
  normalizeCoffeeKey,
  normalizeShiftKey,
  normalizePaletKey,
  extractCoreLotKey,
  prevDayIso,
  extractUpbmProcessKeys,
  queryOutboundByUpbmKeys,
  queryInboundByLotIds,
};
