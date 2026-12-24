const { QC_TABLE_COLUMNS_MAP_T1 } = require('./qcColumnsT1');
const { QC_TABLE_COLUMNS_MAP_T2 } = require('./qcColumnsT2');

const QC_BKM_COLS = [
  'no_kedatangan', 'truk', 'bulan', 'tanggal', 'no_kendaraan', 'supplier', 'jenis_kopi',
  'jumlah_karung', 'quantity', 'serangga_hidup', 'biji_berbau', 'warna',
  'kadar_air_1', 'kadar_air_2', 'kadar_air_3', 'rata_rata_kadar_air',
  'biji_ok_pct', 'kadar_kotoran_fm_pct',
  'kulit_gram', 'ranting_gram', 'tanah_gram', 'batu_gram', 'lain2_gram',
  'biji_hitam', 'biji_berjamur', 'hitam_sebagian', 'hitam_pecah', 'kopi_gelondong',
  'biji_cokelat', 'biji_pecah', 'biji_muda', 'biji_berlubang_1', 'biji_berlubang_gt1',
  'biji_bertutul', 'ranting_tanah_batu_besar', 'ranting_tanah_batu_sedang',
  'ranting_tanah_batu_kecil', 'biji_ok_gram', 'status', 'keterangan',
];

const QC_ROASTING_COLS = [
  'id_roasting', 'tanggal', 'silo_degassing', 'shift', 'sampling_oleh', 'batch',
  'foreign_matter', 'jenis_produk', 'colorette_roasting', 'colorette_qc',
  'kadar_air', 'ph', 'brix',
  'cup_test_wangi', 'cup_test_pahit', 'cup_test_asam', 'cup_test_sepat', 'cup_test_body',
  'cup_test_bau_asing', 'status', 'keterangan', 'ttd',
];

const QC_TABLE_COLUMNS_MAP = {
  ...QC_TABLE_COLUMNS_MAP_T1,
  ...QC_TABLE_COLUMNS_MAP_T2,
  qc_bkm: QC_BKM_COLS,
  qc_roasting_probat: QC_ROASTING_COLS,
  qc_roasting_scolari_1: QC_ROASTING_COLS,
  qc_roasting_scolari_2: QC_ROASTING_COLS,
};

module.exports = {
  QC_BKM_COLS,
  QC_ROASTING_COLS,
  QC_TABLE_COLUMNS_MAP,
  QC_TABLE_COLUMNS_MAP_T1,
  QC_TABLE_COLUMNS_MAP_T2,
};
