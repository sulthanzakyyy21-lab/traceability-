const pool = require('../db');
const { toIsoDate } = require('../utils/upbmSelectionHelper');
const { cleanCoreLotKey, extractPaletNo } = require('./forwardLookupService');

const COFFEE_SQL = `TRIM(LEADING '0' FROM UPPER(REPLACE(COALESCE(jenis_kopi, ''), ' ', '')))`;

function fmtDmyIso(iso) {
  const s = String(iso || '').slice(0, 10);
  const p = s.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}

function buildRawMaterialHandovers(inboundRows, outboundRows, exactUpbmRows = []) {
  const outByRaw = new Map(), outByCore = new Map();
  for (const k of outboundRows || []) {
    const raw = String(k.id_lot || '').trim();
    const core = cleanCoreLotKey(k.id_lot, '', k.no_palet);
    if (raw) outByRaw.set(raw, k);
    if (core) outByCore.set(core, k);
  }
  const upbmByPal = new Map();
  for (const u of exactUpbmRows || []) {
    const pal = String(u.no_palet || '').trim().toUpperCase();
    if (pal && !upbmByPal.has(pal)) upbmByPal.set(pal, u);
  }
  const map = new Map();
  for (const r of inboundRows || []) {
    const raw = String(r.id_lot || '').trim(), pal = extractPaletNo(r);
    const core = cleanCoreLotKey(r.id_lot, r.no_lot, pal);
    const kRow = outByRaw.get(raw) || (core ? outByCore.get(core) : null);
    const uRow = !kRow && pal ? upbmByPal.get(pal) : null;
    const tglSerahIso = kRow ? kRow.tgl_iso : (uRow ? (toIsoDate(uRow.tanggal_inload) || '') : '');
    const tglSerahDmy = kRow ? (kRow.tgl_keluar || fmtDmyIso(kRow.tgl_iso)) : (uRow ? fmtDmyIso(tglSerahIso) : 'Belum diserahkan ke UPBM (Sisa GBB)');
    const sumberJejak = kRow ? 'GBB_KELUAR' : (uRow ? 'UPBM_PALET' : 'SISA_GBB');
    const kg = kRow ? (parseFloat(kRow.kg_keluar) || parseFloat(r.berat_netto) || 0) : (parseFloat(r.berat_netto) || 0);
    const noPol = String(r.no_pol || '-').trim(), noSj = String(r.surat_jalan || '-').trim();
    const key = `${tglSerahIso || '9999-99-99'}|${noPol}|${noSj}|${sumberJejak}`;
    if (!map.has(key)) {
      map.set(key, {
        sort_date: tglSerahIso || '9999-99-99', tanggal_kedatangan: r.tgl_dmy || fmtDmyIso(r.tgl_iso),
        jenis_bahan: r.jenis_kopi || 'Data tidak ditemukan', no_truk: noPol, no_sj: noSj,
        jumlah_kg: 0, palet_count: 0, status: r.status_mutu || 'Data tidak ditemukan',
        tgl_serah_terima_upbm: tglSerahDmy, sumber_jejak: sumberJejak,
      });
    }
    const g = map.get(key);
    g.jumlah_kg = Number((g.jumlah_kg + kg).toFixed(1));
    g.palet_count += 1;
  }
  return Array.from(map.values()).sort((a, b) => a.sort_date.localeCompare(b.sort_date) || a.no_truk.localeCompare(b.no_truk));
}

async function findDirectUpbmByPalets(inboundRows, normCoffee, tanggalMasuk, dbPool = pool) {
  const palets = [...new Set(inboundRows.map((r) => extractPaletNo(r)).filter(Boolean))];
  if (!palets.length || !normCoffee || !tanggalMasuk) return { rows: [], matchedPalets: new Set() };
  const sourceCore = new Set(inboundRows.map((r) => cleanCoreLotKey(r.id_lot, r.no_lot, extractPaletNo(r))).filter(Boolean));
  const ph = palets.map(() => '?').join(', ');

  const [nextArrRows] = await dbPool.query(
    `SELECT UPPER(TRIM(no_palet)) AS pal, MIN(DATE_FORMAT(tanggal_masuk, '%Y-%m-%d')) AS next_tgl
     FROM gbb_penerimaan WHERE ${COFFEE_SQL} = ? AND tanggal_masuk > ? AND UPPER(TRIM(no_palet)) IN (${ph}) GROUP BY pal`,
    [normCoffee, tanggalMasuk, ...palets]
  ).catch(() => [[]]);
  const nextArrByPal = new Map((nextArrRows || []).map((r) => [r.pal, r.next_tgl]));

  const [upbmHits] = await dbPool.query(
    `SELECT * FROM upbm_pengisian_silo
     WHERE ${COFFEE_SQL} = ? AND tanggal_inload >= ? AND UPPER(TRIM(no_palet)) IN (${ph})
     ORDER BY tanggal_inload ASC, jam_mulai ASC, id ASC`,
    [normCoffee, tanggalMasuk, ...palets]
  ).catch(() => [[]]);
  if (!upbmHits?.length) return { rows: [], matchedPalets: new Set() };

  // Tolak baris UPBM jika palet pada tanggal tsb (atau H-1) sudah diklaim lot lain di gbb_transaksi_keluar
  const [claimedOut] = await dbPool.query(
    `SELECT UPPER(TRIM(no_palet)) AS pal, DATE_FORMAT(tanggal_keluar, '%Y-%m-%d') AS tgl, id_lot
     FROM gbb_transaksi_keluar WHERE UPPER(TRIM(no_palet)) IN (${ph}) AND tanggal_keluar >= DATE_SUB(?, INTERVAL 1 DAY)`,
    [...palets, tanggalMasuk]
  ).catch(() => [[]]);
  const foreignClaims = new Set();
  for (const c of claimedOut || []) {
    if (!c.pal || !c.tgl) continue;
    if (sourceCore.has(cleanCoreLotKey(c.id_lot, '', c.pal))) continue;
    const [y, m, d] = c.tgl.split('-').map(Number);
    const nextD = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    foreignClaims.add(`${c.pal}|${c.tgl}`);
    foreignClaims.add(`${c.pal}|${nextD}`);
  }

  const firstByPal = new Map();
  for (const r of upbmHits) {
    const pal = String(r.no_palet || '').trim().toUpperCase();
    const iso = toIsoDate(r.tanggal_inload) || '';
    if (!pal || !iso || firstByPal.has(pal)) continue;
    if (foreignClaims.has(`${pal}|${iso}`)) continue;
    const nextArrival = nextArrByPal.get(pal);
    if (nextArrival && iso >= nextArrival) continue;
    firstByPal.set(pal, r);
  }
  return { rows: Array.from(firstByPal.values()), matchedPalets: new Set(firstByPal.keys()) };
}

module.exports = { findDirectUpbmByPalets, buildRawMaterialHandovers };
