const pool = require('../../db');

let initialized = false;

const QC_ROASTING_TABLES = ['qc_roasting_probat', 'qc_roasting_scolari_1', 'qc_roasting_scolari_2'];

const DDL_BODY = `(
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_roasting VARCHAR(60) DEFAULT NULL,
  tanggal DATE DEFAULT NULL,
  silo_degassing INT DEFAULT NULL,
  shift VARCHAR(20) DEFAULT NULL,
  sampling_oleh VARCHAR(80) DEFAULT NULL,
  batch INT DEFAULT NULL,
  foreign_matter VARCHAR(30) DEFAULT NULL,
  jenis_produk VARCHAR(60) DEFAULT NULL,
  colorette_roasting DECIMAL(8,2) DEFAULT NULL,
  colorette_qc DECIMAL(8,2) DEFAULT NULL,
  kadar_air DECIMAL(8,2) DEFAULT NULL,
  ph DECIMAL(8,3) DEFAULT NULL,
  brix DECIMAL(8,2) DEFAULT NULL,
  cup_test_wangi DECIMAL(6,2) DEFAULT NULL,
  cup_test_pahit DECIMAL(6,2) DEFAULT NULL,
  cup_test_asam DECIMAL(6,2) DEFAULT NULL,
  cup_test_sepat DECIMAL(6,2) DEFAULT NULL,
  cup_test_body DECIMAL(6,2) DEFAULT NULL,
  cup_test_bau_asing VARCHAR(30) DEFAULT NULL,
  status VARCHAR(40) DEFAULT NULL,
  keterangan TEXT DEFAULT NULL,
  ttd VARCHAR(100) DEFAULT NULL,
  sheet_row INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_qcr_tgl_silo (tanggal, silo_degassing),
  INDEX idx_qcr_produk (jenis_produk),
  INDEX idx_qcr_sr (sheet_row)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

async function ensureQcRoastingTables(dbPool = pool) {
  if (initialized && dbPool === pool) return;
  for (const tbl of QC_ROASTING_TABLES) {
    await dbPool.query(`CREATE TABLE IF NOT EXISTS \`${tbl}\` ${DDL_BODY}`);
  }
  if (dbPool === pool) initialized = true;
}

if (require.main === module) {
  ensureQcRoastingTables()
    .then(() => { console.log('✅ Tabel qc_roasting_probat, qc_roasting_scolari_1, qc_roasting_scolari_2 siap.'); process.exit(0); })
    .catch((err) => { console.error('❌ Gagal migrasi qc_roasting:', err.message); process.exit(1); });
}

module.exports = { QC_ROASTING_TABLES, ensureQcRoastingTables };
