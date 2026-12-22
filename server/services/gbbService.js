const {
  extractCoreLotKey,
  extractUpbmProcessKeys,
  queryOutboundByUpbmKeys,
  queryInboundByLotIds,
} = require('./gbbQueryHelper');
const { queryQcBkmForDeliveries } = require('./qcBkmQueryService');

function parseCoffeeCodes(rawJenis) {
  if (!rawJenis) return [];
  const tokens = String(rawJenis).split(/[,&+;/]+/).map((s) => s.trim()).filter(Boolean);
  const codes = new Set();
  let lastDigits = '';
  for (const tok of tokens) {
    const clean = tok.replace(/\s+/g, '').toUpperCase();
    const m = clean.match(/^0*(\d+)([A-Z]+)$/);
    if (m) {
      lastDigits = m[1];
      codes.add(m[1] + m[2]);
    } else if (/^[A-Z]{2,}$/.test(clean) && lastDigits) {
      codes.add(lastDigits + clean);
    } else {
      codes.add(clean.replace(/^0+/, ''));
    }
  }
  return Array.from(codes).filter(Boolean);
}

async function getGbbFlow(
  batch,
  tahun,
  jenisKopiMentah,
  extractionStartStr,
  upbmPalets = [],
  paletShiftMap = {},
  upbmRawRows = [],
  deps = {}
) {
  try {
    const coffeeCodes = parseCoffeeCodes(jenisKopiMentah);
    const { keys: upbmKeys, paletSet } = extractUpbmProcessKeys(upbmRawRows, coffeeCodes);
    if (upbmKeys.length === 0) return null;

    const mergedPalets = [...new Set([...(Array.isArray(upbmPalets) ? upbmPalets : []), ...paletSet])];
    const queryOutbound = deps.queryOutboundByUpbmKeys || queryOutboundByUpbmKeys;
    const queryInbound = deps.queryInboundByLotIds || queryInboundByLotIds;

    const { outboundRows, matchStrategy } = await queryOutbound(upbmKeys, mergedPalets);
    if (!outboundRows || outboundRows.length === 0) return null;

    const bstbList = [...new Set(outboundRows.map((r) => String(r.id_permintaan || '').trim()).filter(Boolean))];
    const lotIds = [...new Set(outboundRows.map((r) => String(r.id_lot || '').trim()).filter(Boolean))];
    const serahByLot = new Map();
    const allSerahSet = new Set();
    for (const kr of outboundRows) {
      const lotKey = String(kr.id_lot || '').trim();
      const coreKey = extractCoreLotKey(lotKey);
      const serahStr = kr.tgl_keluar ? `${kr.tgl_keluar} ${kr.shift_keluar || ''}`.trim() : '';
      if (serahStr) {
        allSerahSet.add(serahStr);
        for (const k of [lotKey, coreKey].filter(Boolean)) {
          if (!serahByLot.has(k)) serahByLot.set(k, new Set());
          serahByLot.get(k).add(serahStr);
        }
      }
    }

    const rows = lotIds.length > 0 ? await queryInbound(lotIds) : [];
    if (!rows || rows.length === 0) {
      return bstbList.length > 0
        ? { match_strategy: matchStrategy, bstb_list: bstbList, nomor_bstb: bstbList.join(', '), deliveries: [], raw_rows: [] }
        : null;
    }

    const notFound = 'Data tidak ditemukan';
    const totalTonaseKg = rows.reduce((sum, r) => sum + (parseFloat(r.total_kg) || 0), 0);
    const totalTonaseFormatted = totalTonaseKg.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const jenisDisplay = [...new Set(rows.map((r) => r.jenis_kopi).filter(Boolean))].join(', ') || String(jenisKopiMentah || '').trim();
    const supplier = [...new Set(rows.map((r) => r.supplier).filter(Boolean))].join(', ') || null;
    const picRmw = rows.find((r) => r.pic)?.pic || null;
    const tglSerahTerimaUpbm = allSerahSet.size > 0 ? Array.from(allSerahSet).slice(0, 4).join(' & ') : null;

    const statusValues = rows.map((r) => r.status_mutu).filter(Boolean);
    const allOk = statusValues.length > 0 && statusValues.every((s) => ['100%', 'OK', 'PASS'].includes(String(s).toUpperCase()));
    const verifikasiTruk = statusValues.length === 0 ? notFound : (allOk ? 'OK' : statusValues.join(' ; '));

    const tglKedatangan = rows.map((r) => r.tgl).join(' ; ');
    const noTruk = rows.map((r) => r.no_pol).join(' ; ');
    const noSj = rows.map((r) => r.surat_jalan).join(' ; ');
    const jumlahKg = rows.map((r) => `${r.total_kg} KG`).join(' ; ');
    const queryBkm = deps.queryQcBkmForDeliveries || (deps.queryInboundByLotIds ? null : queryQcBkmForDeliveries);
    const bkm = queryBkm ? await queryBkm(rows) : null;
    const qcKadarAir = bkm?.kadar_air || rows.map((r) => r.kadar_air).filter(Boolean).join(' ; ') || null;
    const qcStatus = bkm?.status || statusValues.join(' ; ') || null;
    const qcSerangga = bkm?.serangga_hidup || notFound;
    const qcBerbau = bkm?.biji_berbau || notFound;
    const qcWarna = bkm?.warna || notFound;
    const qcBijiOk = bkm?.biji_ok || notFound;
    const qcFm = bkm?.fm || notFound;

    const deliveries = rows.map((r, idx) => {
      const lotSerah = new Set();
      String(r.matched_lots || '').split(',').map((s) => s.trim()).forEach((lot) => {
        for (const k of [lot, extractCoreLotKey(lot)].filter(Boolean)) {
          if (serahByLot.has(k)) serahByLot.get(k).forEach((s) => lotSerah.add(s));
        }
      });
      let resolvedSerah = lotSerah.size > 0 ? Array.from(lotSerah).slice(0, 2).join(' & ') : (r.tgl_serah_terima_db || tglSerahTerimaUpbm || null);
      if (!resolvedSerah && paletShiftMap && r.palets_in_truck) {
        const serahSet = new Set();
        String(r.palets_in_truck).split(',').forEach((p) => {
          if (paletShiftMap[p]) paletShiftMap[p].forEach((s) => serahSet.add(s));
        });
        if (serahSet.size > 0) resolvedSerah = Array.from(serahSet).slice(0, 2).join(' & ');
      }
      const rowStatus = r.status_mutu ? String(r.status_mutu).trim() : null;
      const rowVerif = !rowStatus ? notFound : (['100%', 'OK', 'PASS'].includes(rowStatus.toUpperCase()) ? 'OK' : rowStatus);
      return {
        no: idx + 1, tgl: r.tgl || '-', no_pol: r.no_pol || '-', surat_jalan: r.surat_jalan || '-',
        supplier: r.supplier || '-', jenis_bahan: r.jenis_kopi || jenisDisplay,
        jumlah_kg: parseFloat(r.total_kg) || 0,
        jumlah_kg_formatted: Number(r.total_kg || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
        status_mutu: rowStatus || notFound, verifikasi_truk: rowVerif, kadar_air: r.kadar_air || null,
        tgl_serah_terima: resolvedSerah || '-', pic: r.pic || picRmw || notFound, pic_rmw: r.pic || picRmw || notFound,
      };
    });

    return {
      match_strategy: matchStrategy, bstb_list: bstbList, nomor_bstb: bstbList.join(', ') || notFound,
      truck_count: rows.length, total_tonase_kg: totalTonaseKg, total_tonase_formatted: totalTonaseFormatted,
      supplier, jenis_bahan: jenisDisplay, jenis_kopi: jenisDisplay,
      pic_rmw: picRmw, pic_qc: notFound, tgl_serah_terima_upbm: tglSerahTerimaUpbm, rmw_tgl_kedatangan: tglKedatangan,
      rmw_jenis_bahan: jenisDisplay, rmw_supplier: supplier, rmw_no_truk: noTruk, rmw_no_sj: noSj, rmw_jumlah_kg: jumlahKg,
      rmw_verifikasi_truk: verifikasiTruk, rmw_tgl_serah_terima_upbm: tglSerahTerimaUpbm, rmw_pic_rmw: picRmw,
      tgl_kedatangan: tglKedatangan, no_truk: noTruk, no_sj: noSj, jumlah_kg: jumlahKg, verifikasi_truk: verifikasiTruk,
      qc_kadar_air: qcKadarAir || notFound, qc_status: qcStatus || notFound,
      qc_rmw_serangga_hidup: qcSerangga, qc_rmw_biji_berbau: qcBerbau, qc_rmw_warna: qcWarna,
      qc_rmw_kadar_air: qcKadarAir || notFound, qc_rmw_biji_ok: qcBijiOk, qc_rmw_fm: qcFm,
      qc_rmw_status: qcStatus || notFound, qc_rmw_pic: notFound,
      serangga_hidup: qcSerangga, biji_berbau: qcBerbau, warna: qcWarna, kadar_air: qcKadarAir || notFound,
      biji_ok: qcBijiOk, fm: qcFm, status: qcStatus || notFound,
      qc_bkm_rows: bkm?.raw_rows || [], qc_bkm_no_kedatangan: bkm?.no_kedatangan || null,
      deliveries, raw_rows: rows, outbound_rows: outboundRows,
    };
  } catch (err) {
    console.error('[GBB Service Error]:', err.message);
    return null;
  }
}

module.exports = { getGbbFlow, parseCoffeeCodes };
