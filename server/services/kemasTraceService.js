const pool = require('../db');
const {
  normD, fmtDmy, addDays, normShift, uniq,
  splitLots, normFgwLot, expandLotQueryVariants, pickRowsByExactLots,
} = require('./kemasLotHelper');

function aggregateFgwRows(rows, isPlastik = false, fallbackSup = '', fallbackLots = []) {
  if (!rows || rows.length === 0) {
    return { tglKedatangan: '', supplier: fallbackSup, noTruk: '', noPo: '', noLot: fallbackLots.join(' ; '), jumlah: '', verifTruk: '', tglSerah: '' };
  }
  const byLot = new Map();
  const displayLots = [];
  for (const r of rows) {
    const b = normFgwLot(r.no_batch, isPlastik, r.tgl_kedatangan || r.tanggal_keluar) || String(r.no_batch || '-').trim();
    displayLots.push(b);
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
    noLot: uniq(displayLots).join(' ; ') || fallbackLots.join(' ; '),
    jumlah: qtyParts.join(' ; '),
    verifTruk: uniq(rows.map((r) => r.status)).join(' ; '),
    tglSerah: uniq(rows.map((r) => normD(r.tanggal_keluar)).sort().map(fmtDmy)).join(' & '),
  };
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

  const isT1 = String(tower) === '1';
  const kemasTbl = isT1 ? 'pemakaian_kemasan_t1' : 'pemakaian_kemasan_t2';
  const [kemasAll] = await pool.query(
    `SELECT * FROM \`${kemasTbl}\` WHERE tanggal BETWEEN ? AND ? ORDER BY tanggal ASC, waktu ASC`,
    [minDate, addDays(maxDate, 1)]
  );
  const matchedKemas = kemasAll.filter((r) => pairSet.has(`${normD(r.tanggal)}|${normShift(r.shift)}`));

  const lotKarton = uniq(matchedKemas.flatMap((r) => splitLots(r.batch_karton, 'karton')));
  const lotPlastik = uniq(matchedKemas.flatMap((r) => splitLots(r.batch_plastik, 'plastik')));
  const supKartonShort = uniq(matchedKemas.map((r) => r.supplier_karton)).join(' ; ');
  const supPlastikShort = uniq(matchedKemas.map((r) => r.supplier_plastik)).join(' ; ');

  const hMinus1 = addDays(minDate, -1);
  const hMinus180 = addDays(minDate, -180);
  const tujuanList = isT1 ? ['PACKING 1', 'PRODUKSI 1'] : ['PACKING 2', 'PRODUKSI 2'];
  const queryVariants = uniq([...expandLotQueryVariants(lotKarton, false), ...expandLotQueryVariants(lotPlastik, true)]);

  let incRows = [];
  if (queryVariants.length > 0) {
    const ph = queryVariants.map(() => '?').join(',');
    const [rows] = await pool.query(
      `SELECT * FROM fgw_incoming_kemas
       WHERE UPPER(TRIM(tujuan)) IN (?, ?)
         AND tanggal_keluar BETWEEN ? AND ?
         AND UPPER(REPLACE(TRIM(no_batch), ' ', '')) IN (${ph})
       ORDER BY tanggal_keluar ASC, id ASC`,
      [tujuanList[0], tujuanList[1], hMinus180, maxDate, ...queryVariants]
    );
    incRows = rows;
  }

  const kartonRows = pickRowsByExactLots(incRows, /karton/i, false, lotKarton, hMinus1, maxDate);
  const plastikRows = pickRowsByExactLots(incRows, /plastik/i, true, lotPlastik, hMinus1, maxDate);
  const k = aggregateFgwRows(kartonRows, false, supKartonShort, lotKarton);
  const p = aggregateFgwRows(plastikRows, true, supPlastikShort, lotPlastik);

  const hasData = Boolean(k.noLot || k.supplier || p.noLot || p.supplier || matchedKemas.length || kartonRows.length || plastikRows.length);
  const packingPatch = {
    lot_karton: k.noLot || '', supplier_karton: k.supplier || supKartonShort || '',
    lot_plastik: p.noLot || '', supplier_plastik: p.supplier || supPlastikShort || '',
  };
  if (!hasData) return { packingPatch, fgw: null };

  return {
    packingPatch,
    fgw: {
      table: 'fgw_incoming_kemas', pemakaian_table: kemasTbl,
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
      raw_rows: [...kartonRows, ...plastikRows], pemakaian_rows: matchedKemas,
    },
  };
}

module.exports = { getKemasTraceFlow, splitLots, normFgwLot, expandLotQueryVariants, pickRowsByExactLots };
