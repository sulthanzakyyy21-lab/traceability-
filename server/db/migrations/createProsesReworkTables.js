const pool = require('../../db');

const DDL_BODY = `(
  id INT AUTO_INCREMENT PRIMARY KEY,
  stamp VARCHAR(40) DEFAULT NULL,
  tanggal DATE DEFAULT NULL,
  waktu VARCHAR(100) DEFAULT NULL,
  nama VARCHAR(100) DEFAULT NULL,
  shift VARCHAR(30) DEFAULT NULL,
  team VARCHAR(30) DEFAULT NULL,
  batch VARCHAR(40) DEFAULT NULL,
  mode VARCHAR(60) DEFAULT NULL,
  produk VARCHAR(100) DEFAULT NULL,
  formula VARCHAR(40) DEFAULT NULL,
  make_up_ke VARCHAR(20) DEFAULT NULL,
  no_karton TEXT DEFAULT NULL,
  total_penimbangan_kg DECIMAL(10,2) DEFAULT NULL,
  waktu_start_proses VARCHAR(100) DEFAULT NULL,
  waktu_stop_proses VARCHAR(100) DEFAULT NULL,
  jumlah_masakan VARCHAR(40) DEFAULT NULL,
  transfer_ke VARCHAR(60) DEFAULT NULL,
  sheet_row INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_proses_rework_batch (batch, tanggal)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

async function createProsesReworkTables() {
  await pool.query(`CREATE TABLE IF NOT EXISTS proses_rework_t1 ${DDL_BODY}`);
  await pool.query(`CREATE TABLE IF NOT EXISTS proses_rework_t2 ${DDL_BODY}`);
}

if (require.main === module) {
  createProsesReworkTables()
    .then(() => { console.log('✅ Tabel proses_rework_t1 & proses_rework_t2 siap.'); process.exit(0); })
    .catch((err) => { console.error('❌ Gagal membuat tabel proses rework:', err.message); process.exit(1); });
}

module.exports = { createProsesReworkTables };
