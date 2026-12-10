const {
  queryKeluarMap,
  queryExactOutboundByPalets,
  queryLatestInboundByPalets,
  queryBySuratJalan,
  queryByCoffeeFallback,
} = require('./gbbQueryHelper');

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

async function getGbbFlow(batch, tahun, jenisKopiMentah, extractionStartStr, upbmPalets = [], paletShiftMap = {}) {
  try {
    if (!jenisKopiMentah || !String(jenisKopiMentah).trim() || !extractionStartStr) return null;
    const coffeeCodes = parseCoffeeCodes(jenisKopiMentah);
    if (coffeeCodes.length === 0) return null;

    const { sjList, keluarSummary, keluarBySj } = await queryKeluarMap(coffeeCodes, extractionStartStr);
    let rows = [];
    let matchStrategy = 'none';

    if (Array.isArray(upbmPalets) && upbmPalets.length > 0) {
      rows = await queryExactOutboundByPalets(upbmPalets, coffeeCodes, extractionStartStr);
      if (rows.length > 0) {
        matchStrategy = 'exact_id_lot_outbound';
      } else {
        rows = await queryLatestInboundByPalets(upbmPalets, coffeeCodes, extractionStartStr);
        if (rows.length > 0) matchStrategy = 'latest_palet_inbound';
      }
    }

    if (rows.length === 0 && sjList.length > 0) {
      rows = await queryBySuratJalan(sjList, coffeeCodes, extractionStartStr);
      if (rows.length > 0) matchStrategy = 'outbound_window';
    }

    if (rows.length === 0) {
      rows = await queryByCoffeeFallback(coffeeCodes, extractionStartStr);
      if (rows.length > 0) matchStrategy = 'coffee_fallback';
    }

    if (!rows || rows.length === 0) return null;

    const notFound = 'Data tidak ditemukan';
    const totalTonaseKg = rows.reduce((sum, r) => sum + (parseFloat(r.total_kg) || 0), 0);
    const totalTonaseFormatted = totalTonaseKg.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const jenisDisplay = [...new Set(rows.map((r) => r.jenis_kopi).filter(Boolean))].join(', ') || String(jenisKopiMentah).trim();
    const supplier = [...new Set(rows.map((r) => r.supplier).filter(Boolean))].join(', ') || null;
    const picRmw = rows.find((r) => r.pic)?.pic || null;
    const exactSerah = [...new Set(rows.map((r) => r.tgl_keluar_exact).filter(Boolean))];
    const dbSerah = [...new Set(rows.map((r) => r.tgl_serah_terima_db).filter(Boolean))];
    const tglSerahTerimaUpbm = (exactSerah.length > 0 ? exactSerah.slice(0, 4).join(' & ') : null)
      || keluarSummary || (dbSerah.length > 0 ? dbSerah.join(' ; ') : null);

    const statusValues = rows.map((r) => r.status_mutu).filter(Boolean);
    const allOk = statusValues.length > 0 && statusValues.every((s) => ['100%', 'OK', 'PASS'].includes(String(s).toUpperCase()));
    const verifikasiTruk = statusValues.length === 0 ? notFound : (allOk ? 'OK' : statusValues.join(' ; '));

    const tglKedatangan = rows.map((r) => r.tgl).join(' ; ');
    const noTruk = rows.map((r) => r.no_pol).join(' ; ');
    const noSj = rows.map((r) => r.surat_jalan).join(' ; ');
    const jumlahKg = rows.map((r) => `${r.total_kg} KG`).join(' ; ');
    const qcKadarAir = rows.map((r) => r.kadar_air).filter(Boolean).join(' ; ') || null;
    const qcStatus = statusValues.join(' ; ') || null;

    const deliveries = rows.map((r, idx) => {
      let resolvedSerah = r.tgl_keluar_exact || keluarBySj.get(r.surat_jalan) || r.tgl_serah_terima_db || null;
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
      match_strategy: matchStrategy, truck_count: rows.length, total_tonase_kg: totalTonaseKg,
      total_tonase_formatted: totalTonaseFormatted, supplier, jenis_bahan: jenisDisplay, jenis_kopi: jenisDisplay,
      pic_rmw: picRmw, pic_qc: notFound, tgl_serah_terima_upbm: tglSerahTerimaUpbm, rmw_tgl_kedatangan: tglKedatangan,
      rmw_jenis_bahan: jenisDisplay, rmw_supplier: supplier, rmw_no_truk: noTruk, rmw_no_sj: noSj, rmw_jumlah_kg: jumlahKg,
      rmw_verifikasi_truk: verifikasiTruk, rmw_tgl_serah_terima_upbm: tglSerahTerimaUpbm, rmw_pic_rmw: picRmw,
      tgl_kedatangan: tglKedatangan, no_truk: noTruk, no_sj: noSj, jumlah_kg: jumlahKg, verifikasi_truk: verifikasiTruk,
      qc_kadar_air: qcKadarAir || notFound, qc_status: qcStatus || notFound,
      qc_rmw_serangga_hidup: notFound, qc_rmw_biji_berbau: notFound, qc_rmw_warna: notFound,
      qc_rmw_kadar_air: qcKadarAir || notFound, qc_rmw_biji_ok: notFound, qc_rmw_fm: notFound,
      qc_rmw_status: qcStatus || notFound, qc_rmw_pic: notFound,
      serangga_hidup: notFound, biji_berbau: notFound, warna: notFound, kadar_air: qcKadarAir || notFound,
      biji_ok: notFound, fm: notFound, status: qcStatus || notFound, deliveries, raw_rows: rows,
    };
  } catch (err) {
    console.error('[GBB Service Error]:', err.message);
    return null;
  }
}

module.exports = { getGbbFlow, parseCoffeeCodes };
