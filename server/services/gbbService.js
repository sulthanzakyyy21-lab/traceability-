const pool = require('../db');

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

const SELECT_GBB_SQL = `SELECT 
  surat_jalan, DATE_FORMAT(tanggal_masuk, '%d/%m/%Y') as tgl,
  supplier, no_pol, jenis_kopi, ROUND(SUM(berat_netto), 1) as total_kg,
  MAX(status_mutu) as status_mutu, MAX(kadar_air) as kadar_air,
  MAX(DATE_FORMAT(tanggal_serah_terima, '%d/%m/%Y')) as tgl_serah_terima_db,
  GROUP_CONCAT(DISTINCT no_palet) as palets_in_truck,
  MAX(pic_rmw) as pic
FROM gbb_penerimaan`;

async function queryKeluarMap(coffeeCodes, targetDate) {
  const placeholders = coffeeCodes.map(() => '?').join(', ');
  const keluarBySj = new Map();
  const sjSet = new Set();
  const serahSet = new Set();
  try {
    const [keluarRows] = await pool.query(
      `SELECT p.surat_jalan, DATE_FORMAT(k.tanggal_keluar, '%d/%m/%Y') as tgl_keluar, k.shift_keluar
       FROM gbb_transaksi_keluar k
       INNER JOIN gbb_penerimaan p ON k.id_lot = p.id_lot
       WHERE REPLACE(UPPER(p.jenis_kopi), ' ', '') IN (${placeholders})
         AND k.tanggal_keluar <= DATE(?) AND k.tanggal_keluar >= DATE_SUB(DATE(?), INTERVAL 14 DAY)
       ORDER BY k.tanggal_keluar DESC, k.shift_keluar DESC`,
      [...coffeeCodes, targetDate, targetDate]
    );
    for (const kr of keluarRows || []) {
      const serahStr = kr.tgl_keluar ? `${kr.tgl_keluar} ${kr.shift_keluar || ''}`.trim() : '';
      if (kr.surat_jalan) {
        sjSet.add(kr.surat_jalan);
        if (serahStr && !keluarBySj.has(kr.surat_jalan)) keluarBySj.set(kr.surat_jalan, serahStr);
      }
      if (serahStr) serahSet.add(serahStr);
    }
  } catch (_) {}
  return {
    sjList: Array.from(sjSet).slice(0, 10),
    keluarSummary: serahSet.size > 0 ? Array.from(serahSet).slice(0, 4).join(' & ') : null,
    keluarBySj,
  };
}

async function getGbbFlow(batch, tahun, jenisKopiMentah, extractionStartStr, upbmPalets = [], paletShiftMap = {}) {
  try {
    if (!jenisKopiMentah || !String(jenisKopiMentah).trim() || !extractionStartStr) return null;
    const coffeeCodes = parseCoffeeCodes(jenisKopiMentah);
    if (coffeeCodes.length === 0) return null;

    const { sjList, keluarSummary, keluarBySj } = await queryKeluarMap(coffeeCodes, extractionStartStr);
    let rows = [];

    // Prioritas 1: Pencocokan langsung dari No Palet UPBM yang riil masuk Silo Cell dan sesuai jenis kopi
    if (Array.isArray(upbmPalets) && upbmPalets.length > 0) {
      const paletPlaceholders = upbmPalets.map(() => '?').join(', ');
      const codePlaceholders = coffeeCodes.map(() => '?').join(', ');
      const [paletRows] = await pool.query(
        `${SELECT_GBB_SQL} WHERE no_palet IN (${paletPlaceholders})
           AND REPLACE(UPPER(jenis_kopi), ' ', '') IN (${codePlaceholders})
           AND tanggal_masuk <= DATE(?)
           AND tanggal_masuk >= DATE_SUB(DATE(?), INTERVAL 120 DAY)
         GROUP BY surat_jalan, tanggal_masuk, supplier, no_pol, jenis_kopi 
         ORDER BY tanggal_masuk DESC LIMIT 10`,
        [...upbmPalets, ...coffeeCodes, extractionStartStr, extractionStartStr]
      );
      if (paletRows && paletRows.length > 0) {
        rows = paletRows;
      }
    }

    // Prioritas 2: Pencocokan lewat Surat Jalan transaksi keluar GBB
    if (rows.length === 0 && sjList.length > 0) {
      const sjPlaceholders = sjList.map(() => '?').join(', ');
      const codePlaceholders = coffeeCodes.map(() => '?').join(', ');
      const [matchedRows] = await pool.query(
        `${SELECT_GBB_SQL} WHERE surat_jalan IN (${sjPlaceholders})
           AND REPLACE(UPPER(jenis_kopi), ' ', '') IN (${codePlaceholders})
           AND tanggal_masuk <= DATE(?)
         GROUP BY surat_jalan, tanggal_masuk, supplier, no_pol, jenis_kopi 
         ORDER BY tanggal_masuk DESC LIMIT 10`,
        [...sjList, ...coffeeCodes, extractionStartStr]
      );
      rows = matchedRows;
    }

    if (rows.length === 0) {
      const placeholders = coffeeCodes.map(() => '?').join(', ');
      const [directRows] = await pool.query(
        `${SELECT_GBB_SQL} WHERE REPLACE(UPPER(jenis_kopi), ' ', '') IN (${placeholders})
         AND tanggal_masuk <= DATE(?) AND tanggal_masuk >= DATE_SUB(DATE(?), INTERVAL 120 DAY)
         GROUP BY surat_jalan, tanggal_masuk, supplier, no_pol, jenis_kopi ORDER BY tanggal_masuk DESC LIMIT 10`,
        [...coffeeCodes, extractionStartStr, extractionStartStr]
      );
      rows = directRows;
    }

    if (!rows || rows.length === 0) return null;

    const totalTonaseKg = rows.reduce((sum, r) => sum + (parseFloat(r.total_kg) || 0), 0);
    const totalTonaseFormatted = totalTonaseKg.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const jenisDisplay = [...new Set(rows.map((r) => r.jenis_kopi).filter(Boolean))].join(', ') || String(jenisKopiMentah).trim();
    const supplier = [...new Set(rows.map((r) => r.supplier).filter(Boolean))].join(', ') || null;
    const picRmw = rows.find((r) => r.pic)?.pic || null;
    const dbSerah = [...new Set(rows.map((r) => r.tgl_serah_terima_db).filter(Boolean))];
    const tglSerahTerimaUpbm = keluarSummary || (dbSerah.length > 0 ? dbSerah.join(' ; ') : null);
    const allOk = rows.every((r) => ['100%', 'OK', 'PASS'].includes(String(r.status_mutu || '').toUpperCase()));
    const verifikasiTruk = allOk ? 'OK' : rows.map((r) => r.status_mutu).filter(Boolean).join(' ; ');

    const tglKedatangan = rows.map((r) => r.tgl).join(' ; ');
    const noTruk = rows.map((r) => r.no_pol).join(' ; ');
    const noSj = rows.map((r) => r.surat_jalan).join(' ; ');
    const jumlahKg = rows.map((r) => `${r.total_kg} KG`).join(' ; ');
    const qcKadarAir = rows.map((r) => r.kadar_air).filter(Boolean).join(' ; ') || null;
    const qcStatus = rows.map((r) => r.status_mutu).filter(Boolean).join(' ; ') || null;

    const deliveries = rows.map((r, idx) => {
      let resolvedSerah = keluarBySj.get(r.surat_jalan) || r.tgl_serah_terima_db || null;
      if (!resolvedSerah && paletShiftMap && r.palets_in_truck) {
        const truckPalets = String(r.palets_in_truck).split(',');
        const serahSet = new Set();
        truckPalets.forEach((p) => {
          if (paletShiftMap[p]) {
            paletShiftMap[p].forEach((s) => serahSet.add(s));
          }
        });
        if (serahSet.size > 0) {
          resolvedSerah = Array.from(serahSet).slice(0, 2).join(' & ');
        }
      }

      return {
        no: idx + 1,
        tgl: r.tgl || '-',
        no_pol: r.no_pol || '-',
        surat_jalan: r.surat_jalan || '-',
        supplier: r.supplier || '-',
        jenis_bahan: r.jenis_kopi || jenisDisplay,
        jumlah_kg: parseFloat(r.total_kg) || 0,
        jumlah_kg_formatted: Number(r.total_kg || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
        status_mutu: r.status_mutu || 'OK',
        verifikasi_truk: ['100%', 'OK', 'PASS'].includes(String(r.status_mutu || '').toUpperCase()) ? 'OK' : (r.status_mutu || 'OK'),
        kadar_air: r.kadar_air || null,
        tgl_serah_terima: resolvedSerah || '-',
        pic: r.pic || picRmw || 'Data tidak ditemukan',
        pic_rmw: r.pic || picRmw || 'Data tidak ditemukan',
      };
    });

    const notFound = 'Data tidak ditemukan';
    return {
      truck_count: rows.length, total_tonase_kg: totalTonaseKg, total_tonase_formatted: totalTonaseFormatted,
      supplier, jenis_bahan: jenisDisplay, jenis_kopi: jenisDisplay, pic_rmw: picRmw, pic_qc: notFound,
      tgl_serah_terima_upbm: tglSerahTerimaUpbm, rmw_tgl_kedatangan: tglKedatangan, rmw_jenis_bahan: jenisDisplay,
      rmw_supplier: supplier, rmw_no_truk: noTruk, rmw_no_sj: noSj, rmw_jumlah_kg: jumlahKg,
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

module.exports = { getGbbFlow };
