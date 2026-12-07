const pool = require('../../db');

const DDL_BODY = `(
  id INT AUTO_INCREMENT PRIMARY KEY,
  stamp VARCHAR(40) DEFAULT NULL,
  tanggal DATE DEFAULT NULL,
  waktu VARCHAR(20) DEFAULT NULL,
  nama VARCHAR(100) DEFAULT NULL,
  shift VARCHAR(30) DEFAULT NULL,
  team VARCHAR(30) DEFAULT NULL,
  penggunaan_box INT DEFAULT NULL,
  karton_awal INT DEFAULT NULL,
  karton_ambil INT DEFAULT NULL,
  karton_pakai INT DEFAULT NULL,
  waste_karton INT DEFAULT NULL,
  karton_akhir INT DEFAULT NULL,
  supplier_karton VARCHAR(120) DEFAULT NULL,
  batch_karton VARCHAR(150) DEFAULT NULL,
  plastik_awal INT DEFAULT NULL,
  plastik_ambil INT DEFAULT NULL,
  plastik_pakai INT DEFAULT NULL,
  waste_plastik INT DEFAULT NULL,
  plastik_akhir INT DEFAULT NULL,
  supplier_plastik VARCHAR(120) DEFAULT NULL,
  batch_plastik VARCHAR(150) DEFAULT NULL,
  kabel_ties_pakai INT DEFAULT NULL,
  supplier_kabel_ties VARCHAR(120) DEFAULT NULL,
  batch_kabel_ties VARCHAR(150) DEFAULT NULL,
  plakban_pakai DECIMAL(10,2) DEFAULT NULL,
  supplier_plakban VARCHAR(120) DEFAULT NULL,
  batch_plakban VARCHAR(150) DEFAULT NULL,
  no_karton VARCHAR(100) DEFAULT NULL,
  sheet_row INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_kemas_tgl_shift (tanggal, shift),
  INDEX idx_kemas_batches (batch_karton(60), batch_plastik(60))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

async function createPemakaianKemasTables() {
  await pool.query(`CREATE TABLE IF NOT EXISTS pemakaian_kemasan_t1 ${DDL_BODY}`);
  await pool.query(`CREATE TABLE IF NOT EXISTS pemakaian_kemasan_t2 ${DDL_BODY}`);
}

if (require.main === module) {
  createPemakaianKemasTables()
    .then(() => { console.log('✅ Tabel pemakaian_kemasan_t1 & pemakaian_kemasan_t2 siap.'); process.exit(0); })
    .catch((err) => { console.error('❌ Gagal membuat tabel pemakaian kemasan:', err.message); process.exit(1); });
}

module.exports = { createPemakaianKemasTables };
