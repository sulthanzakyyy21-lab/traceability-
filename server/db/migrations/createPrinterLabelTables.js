const pool = require('../../db');

const DDL_BODY = `(
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  sheet_row INT NOT NULL,
  stamp VARCHAR(50) DEFAULT NULL,
  produk VARCHAR(80) DEFAULT NULL,
  shift VARCHAR(30) DEFAULT NULL,
  team VARCHAR(30) DEFAULT NULL,
  no_pallet VARCHAR(50) DEFAULT NULL,
  tanggal DATE DEFAULT NULL,
  batch_raw VARCHAR(80) DEFAULT NULL,
  batch_num INT DEFAULT NULL,
  no_karton VARCHAR(40) DEFAULT NULL,
  setting_hopper VARCHAR(30) DEFAULT NULL,
  net_weight VARCHAR(30) DEFAULT NULL,
  jam VARCHAR(20) DEFAULT NULL,
  label_printing VARCHAR(30) DEFAULT NULL,
  sealing VARCHAR(30) DEFAULT NULL,
  status VARCHAR(30) DEFAULT NULL,
  keterangan TEXT DEFAULT NULL,
  UNIQUE KEY uk_sheet_row (sheet_row),
  INDEX idx_batch_tgl (batch_num, tanggal)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

let initialized = false;

async function ensurePrinterLabelTables() {
  if (initialized) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS printer_label_t1 ${DDL_BODY}`);
  await pool.query(`CREATE TABLE IF NOT EXISTS printer_label_t2 ${DDL_BODY}`);
  initialized = true;
}

if (require.main === module) {
  ensurePrinterLabelTables()
    .then(() => {
      console.log('✅ Tabel printer_label_t1 & printer_label_t2 siap.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ Migrasi gagal:', err.message);
      process.exit(1);
    });
}

module.exports = { ensurePrinterLabelTables };
