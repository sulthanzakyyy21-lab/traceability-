const pool = require('../../db');

async function createFgwIncomingKemasTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS fgw_incoming_kemas (
      id INT AUTO_INCREMENT PRIMARY KEY,
      tgl_kedatangan DATE DEFAULT NULL,
      nama_barang VARCHAR(100) DEFAULT NULL,
      status VARCHAR(50) DEFAULT NULL,
      no_po VARCHAR(100) DEFAULT NULL,
      no_surat_jalan VARCHAR(100) DEFAULT NULL,
      suplier VARCHAR(150) DEFAULT NULL,
      no_batch VARCHAR(120) DEFAULT NULL,
      plat_nomor VARCHAR(60) DEFAULT NULL,
      pallet VARCHAR(60) DEFAULT NULL,
      jumlah_barang DECIMAL(12,2) DEFAULT NULL,
      satuan VARCHAR(40) DEFAULT NULL,
      tanggal_keluar DATE DEFAULT NULL,
      no_bon_packing VARCHAR(100) DEFAULT NULL,
      tujuan VARCHAR(100) DEFAULT NULL,
      jumlah_keluar DECIMAL(12,2) DEFAULT NULL,
      sisa_saldo DECIMAL(12,2) DEFAULT NULL,
      stock VARCHAR(40) DEFAULT NULL,
      bulan_keluar VARCHAR(30) DEFAULT NULL,
      year_out VARCHAR(20) DEFAULT NULL,
      year_in VARCHAR(20) DEFAULT NULL,
      bulan VARCHAR(30) DEFAULT NULL,
      catatan TEXT DEFAULT NULL,
      sheet_row INT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_fgw_kemas_batch (no_batch),
      INDEX idx_fgw_kemas_keluar_tujuan (tanggal_keluar, tujuan),
      INDEX idx_fgw_kemas_barang (nama_barang)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

if (require.main === module) {
  createFgwIncomingKemasTable()
    .then(() => { console.log('✅ Tabel fgw_incoming_kemas siap.'); process.exit(0); })
    .catch((err) => { console.error('❌ Gagal membuat tabel fgw_incoming_kemas:', err.message); process.exit(1); });
}

module.exports = { createFgwIncomingKemasTable };
