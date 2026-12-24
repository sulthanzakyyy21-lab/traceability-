/**
 * Google Sheet GID Mapping for all SJA Traceability Tables
 * SJA Traceability Platform - High-Precision Direct Spreadsheet Deep Links
 */

const PROD_GIDS = {
  dryer_tower_1: '1848218522',
  packing_tower_1: '1210746905',
  dryer_tower_2: '930656929',
  packing_tower_2: '1114309754',
  extraction_tower_1: '109618920',
  evaporation_tower_1: '459520813',
  extraction_tower_2: '109618920',
  evaporation_tower_2: '459520813',
  roasting_probat: '278977620',
  roasting_scolari_1: '1951169402',
  roasting_scolari_2: '1556010409',
  pemakaian_kemasan_t1: '1005377162',
  pemakaian_kemasan_t2: '937384317',
  proses_rework_t1: '594992676',
  proses_rework_t2: '1592837047',
  printer_label_t1: '139946967',
  printer_label_t2: '1999680615',
};

const QC_T1_GIDS = {
  qc_grinding_t1: '0',
  qc_aroma_t1: '1801617561',
  qc_hydro_t1: '621830610',
  qc_pure_aroma_t1: '1212584397',
  qc_tank_system_t1: '1868502817',
  qc_evaporasi_t1: '1251996528',
  qc_final_tank_t1: '5875203',
  qc_feed_tank_t1: '851078382',
  qc_dryer_t1: '1610382235',
  qc_mesh_t1: '1894983510',
  qc_rework_t1: '538138846',
};

const QC_T2_GIDS = {
  qc_grinding_t2: '0',
  qc_aroma_t2: '1383857513',
  qc_hydro_t2: '621830610',
  qc_pure_aroma_t2: '1212584397',
  qc_tank_system_t2: '1868502817',
  qc_evaporasi_t2: '1251996528',
  qc_final_tank_t2: '5875203',
  qc_feed_tank_t2: '851078382',
  qc_dryer_t2: '1610382235',
  qc_mesh_t2: '1894983510',
  qc_rework_t2: '538138846',
};

const GBB_GIDS = {
  gbb_penerimaan: '2004318855',
  gbb_transaksi_keluar: '864196862',
};

const UPBM_GIDS = {
  upbm_data_kopi_mentah: '650487394',
  upbm_pengisian_silo: '189255298',
};

const QC_BKM_GIDS = {
  qc_bkm: '539132054',
};

const QC_ROASTING_GIDS = {
  qc_roasting_probat: '0',
  qc_roasting_scolari_1: '261625234',
  qc_roasting_scolari_2: '1341865266',
};

function getTableGid(key, tower) {
  if (PROD_GIDS[key]) return PROD_GIDS[key];
  if (GBB_GIDS[key]) return GBB_GIDS[key];
  if (UPBM_GIDS[key]) return UPBM_GIDS[key];
  if (QC_BKM_GIDS[key]) return QC_BKM_GIDS[key];
  if (QC_ROASTING_GIDS[key]) return QC_ROASTING_GIDS[key];
  if (tower === '1' || tower === 'Tower 1') return QC_T1_GIDS[key] || null;
  if (tower === '2' || tower === 'Tower 2') return QC_T2_GIDS[key] || null;
  return QC_T1_GIDS[key] || QC_T2_GIDS[key] || null;
}

module.exports = {
  PROD_GIDS,
  QC_T1_GIDS,
  QC_T2_GIDS,
  GBB_GIDS,
  UPBM_GIDS,
  getTableGid,
};
