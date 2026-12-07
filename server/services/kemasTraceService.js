const pool = require('../db');

const normD = (v) => {
  if (!v) return null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
};

const fmtDmy = (v) => {
  const iso = normD(v);
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const addDays = (iso, delta) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
};

const normShift = (v) => {
  const m = String(v || '').match(/(\d)/);
  return m ? m[1] : '';
};

const uniq = (arr) => [...new Set(arr.map((x) => (x == null ? '' : String(x).trim())).filter((x) => x && x !== '-' && x !== 'null'))];

function splitLots(val) {
  if (!val) return [];
  return uniq(String(val).replace(/\([^)]*\)/g, ' ').split(/[:;&+,/]+/));
}

function aggregateFgwRows(rows, fallbackSup = '', fallbackLots = []) {
  if (!rows || rows.length === 0) {
    return { tglKedatangan: '', supplier: fallbackSup, noTruk: '', noPo: '', noLot: fallbackLots.join(' ; '), jumlah: '', verifTruk: '', tglSerah: '' };
  }
  const byLot = new Map();
  for (const r of rows) {
    const b = String(r.no_batch || '-').trim();
    const qty = Number(r.jumlah_keluar) > 0 ? Number(r.jumlah_keluar) : Number(r.jumlah_barang || 0);
    const sat = String(r.satuan || 'PCS').trim().toUpperCase();
    const prev = byLot.get(b) || { qty: 0, sat };
    byLot.set(b, { qty: prev.qty + qty, sat: prev.sat || sat });
  }
  const qtyParts = [...byLot.values()].filter((x) => x.qty > 0).map((x) => `${Math.round(x.qty)} ${x.sat}`);
  return {
    tglKedatangan: uniq(rows.map((r) => fmtDmy(r.tgl_kedatangan))).join(' ; '),
    supplier: uniq(rows.map((r) => r.suplier)).join(' ; ') || fallbackSup,
    noTruk: uniq(rows.map((r) => r.plat_nomor)).join(' ; '),
    noPo: uniq(rows.map((r) => r.no_po)).join(' ; '),
    noLot: uniq(rows.map((r) => r.no_batch)).join(' ; ') || fallbackLots.join(' ; '),
    jumlah: qtyParts.join(' ; '),
    verifTruk: uniq(rows.map((r) => r.status)).join(' ; '),
    tglSerah: uniq(rows.map((r) => normD(r.tanggal_keluar)).sort().map(fmtDmy)).join(' & '),
  };
}

function pickRowsByLotsOrWindow(incRows, keywordRe, lots, hMinus1, maxDate) {
  const byType = incRows.filter((r) => keywordRe.test(String(r.nama_barang || '')));
  if (byType.length === 0) return [];
  const inWindow = (r) => { const d = normD(r.tanggal_keluar); return d && d >= hMinus1 && d <= maxDate; };
  const picked = [];
  for (const lot of lots) {
    const key = lot.toUpperCase();
    const lotRows = byType.filter((r) => String(r.no_batch || '').trim().toUpperCase() === key && normD(r.tanggal_keluar) && normD(r.tanggal_keluar) <= maxDate);
    if (lotRows.length === 0) continue;
    const tight = lotRows.filter(inWindow);
    if (tight.length > 0) { picked.push(...tight); continue; }
    const latest = lotRows.map((r) => normD(r.tanggal_keluar)).sort().pop();
    picked.push(...lotRows.filter((r) => normD(r.tanggal_keluar) === latest));
  }
  const rows = lots.length > 0 && picked.length > 0 ? picked : byType.filter(inWindow);
  return rows.sort((a, b) => (normD(a.tgl_kedatangan) || '').localeCompare(normD(b.tgl_kedatangan) || '') || (normD(a.tanggal_keluar) || '').localeCompare(normD(b.tanggal_keluar) || '') || a.id - b.id);
}

function reportKey(dateIso, waktu) {
  const m = String(waktu || '').match(/^(\d{1,2}):(\d{2})/);
  if (!dateIso || !m) return null;
  const mins = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  if (mins <= 300) return `${dateIso}|3`;
  if (mins <= 780) return `${dateIso}|1`;
  if (mins <= 1260) return `${dateIso}|2`;
  return `${addDays(dateIso, 1)}|3`;
}

async function getKemasTraceFlow(tower, packingResult) {
  const packRows = packingResult?.raw_rows;
  if (!Array.isArray(packRows) || packRows.length === 0) return { packingPatch: null, fgw: null };

  const packDates = uniq(packRows.map((r) => normD(r.tanggal) || normD(r.stamp))).sort();
  if (packDates.length === 0) return { packingPatch: null, fgw: null };
  const minDate = packDates[0], maxDate = packDates[packDates.length - 1];
  const pairSet = new Set(packRows.map((r) => reportKey(normD(r.tanggal) || normD(r.stamp), r.waktu)).filter(Boolean));

  const kemasTbl = String(tower) === '1' ? 'pemakaian_kemasan_t1' : 'pemakaian_kemasan_t2';
  const [kemasAll] = await pool.query(
    `SELECT * FROM \`${kemasTbl}\` WHERE tanggal BETWEEN ? AND ? ORDER BY tanggal ASC, waktu ASC`,
    [minDate, addDays(maxDate, 1)]
  );
  const matchedKemas = kemasAll.filter((r) => pairSet.has(`${normD(r.tanggal)}|${normShift(r.shift)}`));

  const lotKarton = uniq(matchedKemas.flatMap((r) => splitLots(r.batch_karton)));
  const lotPlastik = uniq(matchedKemas.flatMap((r) => splitLots(r.batch_plastik)));
  const supKartonShort = uniq(matchedKemas.map((r) => r.supplier_karton)).join(' ; ');
  const supPlastikShort = uniq(matchedKemas.map((r) => r.supplier_plastik)).join(' ; ');

  const hMinus1 = addDays(minDate, -1);
  const hMinus14 = addDays(minDate, -14);
  const tujuan = String(tower) === '1' ? 'PACKING 1' : 'PACKING 2';
  const allLots = uniq([...lotKarton, ...lotPlastik]);

  let incSql = `SELECT * FROM fgw_incoming_kemas WHERE UPPER(TRIM(tujuan)) = ? AND tanggal_keluar BETWEEN ? AND ?`;
  const incParams = [tujuan, hMinus1, maxDate];
  if (allLots.length > 0) {
    incSql = `SELECT * FROM fgw_incoming_kemas WHERE UPPER(TRIM(tujuan)) = ? AND ((tanggal_keluar BETWEEN ? AND ?) OR (no_batch IN (${allLots.map(() => '?').join(',')}) AND tanggal_keluar BETWEEN ? AND ?)) ORDER BY tanggal_keluar ASC, id ASC`;
    incParams.push(...allLots, hMinus14, maxDate);
  } else {
    incSql += ' ORDER BY tanggal_keluar ASC, id ASC';
  }
  const [incRows] = await pool.query(incSql, incParams);

  const kartonRows = pickRowsByLotsOrWindow(incRows, /karton/i, lotKarton, hMinus1, maxDate);
  const plastikRows = pickRowsByLotsOrWindow(incRows, /plastik/i, lotPlastik, hMinus1, maxDate);
  const k = aggregateFgwRows(kartonRows, supKartonShort, lotKarton);
  const p = aggregateFgwRows(plastikRows, supPlastikShort, lotPlastik);

  const hasData = Boolean(k.noLot || k.supplier || p.noLot || p.supplier || matchedKemas.length || kartonRows.length || plastikRows.length);
  const packingPatch = {
    lot_karton: k.noLot || '',
    supplier_karton: k.supplier || supKartonShort || '',
    lot_plastik: p.noLot || '',
    supplier_plastik: p.supplier || supPlastikShort || '',
  };

  if (!hasData) return { packingPatch, fgw: null };

  return {
    packingPatch,
    fgw: {
      table: 'fgw_incoming_kemas',
      pemakaian_table: kemasTbl,
      karton_tgl_kedatangan: k.tglKedatangan, karton_supplier: k.supplier, karton_no_truk: k.noTruk,
      karton_no_po: k.noPo, lot_karton: k.noLot, karton_jumlah: k.jumlah,
      karton_verifikasi_truk: k.verifTruk, karton_tgl_serah_terima: k.tglSerah, karton_pic_fgw: '',
      plastik_tgl_kedatangan: p.tglKedatangan, supplier_plastik: p.supplier, plastik_no_truk: p.noTruk,
      plastik_no_po: p.noPo, lot_plastik: p.noLot, plastik_jumlah: p.jumlah,
      plastik_verifikasi_truk: p.verifTruk, plastik_tgl_serah_terima: p.tglSerah,
      fgw_karton_tgl_kedatangan: k.tglKedatangan, fgw_karton_supplier: k.supplier, fgw_karton_no_truk: k.noTruk,
      fgw_karton_no_po: k.noPo, fgw_karton_no_lot: k.noLot, fgw_karton_jumlah: k.jumlah,
      fgw_karton_verifikasi_truk: k.verifTruk, fgw_karton_tgl_serah_terima: k.tglSerah, fgw_karton_pic: '',
      fgw_plastik_tgl_kedatangan: p.tglKedatangan, fgw_plastik_supplier: p.supplier, fgw_plastik_no_truk: p.noTruk,
      fgw_plastik_no_po: p.noPo, fgw_plastik_no_lot: p.noLot, fgw_plastik_jumlah: p.jumlah,
      fgw_plastik_verifikasi_truk: p.verifTruk, fgw_plastik_tgl_serah_terima: p.tglSerah, fgw_plastik_pic: '',
      raw_rows: [...kartonRows, ...plastikRows],
      pemakaian_rows: matchedKemas,
    },
  };
}

module.exports = { getKemasTraceFlow };
