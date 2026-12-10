const pool = require('../db');

const SELECT_GBB_SQL = `SELECT 
  p.surat_jalan, DATE_FORMAT(p.tanggal_masuk, '%d/%m/%Y') as tgl,
  p.supplier, p.no_pol, p.jenis_kopi, ROUND(SUM(p.berat_netto), 1) as total_kg,
  MAX(p.status_mutu) as status_mutu, MAX(p.kadar_air) as kadar_air,
  MAX(DATE_FORMAT(p.tanggal_serah_terima, '%d/%m/%Y')) as tgl_serah_terima_db,
  GROUP_CONCAT(DISTINCT p.no_palet) as palets_in_truck,
  MAX(p.pic_rmw) as pic
FROM gbb_penerimaan p`;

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
         AND (k.tujuan IS NULL OR k.tujuan = '' OR UPPER(TRIM(k.tujuan)) = 'UPBM')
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
    sjList: Array.from(sjSet).slice(0, 25),
    keluarSummary: serahSet.size > 0 ? Array.from(serahSet).slice(0, 4).join(' & ') : null,
    keluarBySj,
  };
}

async function queryExactOutboundByPalets(upbmPalets, coffeeCodes, targetDate) {
  const paletPh = upbmPalets.map(() => '?').join(', ');
  const codePh = coffeeCodes.map(() => '?').join(', ');
  const [rows] = await pool.query(
    `SELECT 
       p.surat_jalan, DATE_FORMAT(p.tanggal_masuk, '%d/%m/%Y') as tgl,
       p.supplier, p.no_pol, p.jenis_kopi, ROUND(SUM(p.berat_netto), 1) as total_kg,
       MAX(p.status_mutu) as status_mutu, MAX(p.kadar_air) as kadar_air,
       MAX(DATE_FORMAT(p.tanggal_serah_terima, '%d/%m/%Y')) as tgl_serah_terima_db,
       GROUP_CONCAT(DISTINCT p.no_palet) as palets_in_truck,
       MAX(p.pic_rmw) as pic,
       GROUP_CONCAT(DISTINCT CONCAT(DATE_FORMAT(k.tanggal_keluar, '%d/%m/%Y'),
         IF(k.shift_keluar IS NOT NULL AND k.shift_keluar != '', CONCAT(' ', k.shift_keluar), ''))
         ORDER BY k.tanggal_keluar DESC SEPARATOR ' & ') as tgl_keluar_exact
     FROM (
       SELECT DISTINCT id_lot, tanggal_keluar, shift_keluar
       FROM gbb_transaksi_keluar
       WHERE no_palet IN (${paletPh})
         AND (tujuan IS NULL OR tujuan = '' OR UPPER(TRIM(tujuan)) = 'UPBM')
         AND tanggal_keluar <= DATE(?) AND tanggal_keluar >= DATE_SUB(DATE(?), INTERVAL 21 DAY)
     ) k
     INNER JOIN gbb_penerimaan p ON k.id_lot = p.id_lot
     WHERE REPLACE(UPPER(p.jenis_kopi), ' ', '') IN (${codePh})
     GROUP BY p.surat_jalan, p.tanggal_masuk, p.supplier, p.no_pol, p.jenis_kopi
     ORDER BY p.tanggal_masuk DESC LIMIT 50`,
    [...upbmPalets, targetDate, targetDate, ...coffeeCodes]
  );
  return rows || [];
}

async function queryLatestInboundByPalets(upbmPalets, coffeeCodes, targetDate) {
  const paletPh = upbmPalets.map(() => '?').join(', ');
  const codePh = coffeeCodes.map(() => '?').join(', ');
  const [rows] = await pool.query(
    `${SELECT_GBB_SQL}
     INNER JOIN (
       SELECT no_palet, MAX(tanggal_masuk) AS max_tgl
       FROM gbb_penerimaan
       WHERE no_palet IN (${paletPh})
         AND REPLACE(UPPER(jenis_kopi), ' ', '') IN (${codePh})
         AND tanggal_masuk <= DATE(?) AND tanggal_masuk >= DATE_SUB(DATE(?), INTERVAL 120 DAY)
       GROUP BY no_palet
     ) latest ON p.no_palet = latest.no_palet AND p.tanggal_masuk = latest.max_tgl
     WHERE REPLACE(UPPER(p.jenis_kopi), ' ', '') IN (${codePh})
     GROUP BY p.surat_jalan, p.tanggal_masuk, p.supplier, p.no_pol, p.jenis_kopi
     ORDER BY p.tanggal_masuk DESC LIMIT 50`,
    [...upbmPalets, ...coffeeCodes, targetDate, targetDate, ...coffeeCodes]
  );
  return rows || [];
}

async function queryBySuratJalan(sjList, coffeeCodes, targetDate) {
  const sjPh = sjList.map(() => '?').join(', ');
  const codePh = coffeeCodes.map(() => '?').join(', ');
  const [rows] = await pool.query(
    `${SELECT_GBB_SQL} WHERE p.surat_jalan IN (${sjPh})
       AND REPLACE(UPPER(p.jenis_kopi), ' ', '') IN (${codePh})
       AND p.tanggal_masuk <= DATE(?)
     GROUP BY p.surat_jalan, p.tanggal_masuk, p.supplier, p.no_pol, p.jenis_kopi
     ORDER BY p.tanggal_masuk DESC LIMIT 25`,
    [...sjList, ...coffeeCodes, targetDate]
  );
  return rows || [];
}

async function queryByCoffeeFallback(coffeeCodes, targetDate) {
  const codePh = coffeeCodes.map(() => '?').join(', ');
  const [rows] = await pool.query(
    `${SELECT_GBB_SQL} WHERE REPLACE(UPPER(p.jenis_kopi), ' ', '') IN (${codePh})
       AND p.tanggal_masuk <= DATE(?) AND p.tanggal_masuk >= DATE_SUB(DATE(?), INTERVAL 120 DAY)
     GROUP BY p.surat_jalan, p.tanggal_masuk, p.supplier, p.no_pol, p.jenis_kopi
     ORDER BY p.tanggal_masuk DESC LIMIT 10`,
    [...coffeeCodes, targetDate, targetDate]
  );
  return rows || [];
}

module.exports = {
  queryKeluarMap,
  queryExactOutboundByPalets,
  queryLatestInboundByPalets,
  queryBySuratJalan,
  queryByCoffeeFallback,
};
