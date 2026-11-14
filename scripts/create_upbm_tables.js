const pool = require('../server/db');

async function createTables() {
  console.log('Creating UPBM tables in MySQL...');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS upbm_data_kopi_mentah (
      id INT AUTO_INCREMENT PRIMARY KEY,
      shift VARCHAR(50),
      team VARCHAR(50),
      silo_cell INT,
      tanggal_inload DATE,
      jenis_kopi VARCHAR(100),
      tanggal_kedatangan DATE,
      quality VARCHAR(100),
      moist_kopi_mentah DECIMAL(6,2),
      saldo_in_netto DECIMAL(12,2),
      tanggal_awal_pakai DATE,
      tanggal_akhir_pakai DATE,
      saldo_out DECIMAL(12,2),
      timbang_manual DECIMAL(12,2),
      susut_silocell DECIMAL(12,2),
      jumlah_batch INT,
      keterangan TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_silo_tgl (silo_cell, tanggal_inload),
      INDEX idx_jenis (jenis_kopi),
      INDEX idx_tgl_pakai (tanggal_awal_pakai, tanggal_akhir_pakai)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('✓ Table upbm_data_kopi_mentah created/verified.');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS upbm_pengisian_silo (
      id INT AUTO_INCREMENT PRIMARY KEY,
      stamp_waktu DATETIME,
      tanggal_inload DATE,
      shift VARCHAR(50),
      team VARCHAR(50),
      jenis_kopi VARCHAR(100),
      no_palet VARCHAR(100),
      jam_mulai VARCHAR(20),
      jam_selesai VARCHAR(20),
      jumlah_karung INT,
      silo_cell INT,
      jenis_karung VARCHAR(50),
      moisture DECIMAL(6,2),
      berat_karung DECIMAL(10,2),
      saldo_in DECIMAL(12,2),
      keterangan TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_silo_tgl (silo_cell, tanggal_inload),
      INDEX idx_no_palet (no_palet),
      INDEX idx_jenis (jenis_kopi)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
  console.log('✓ Table upbm_pengisian_silo created/verified.');
}

createTables()
  .then(() => {
    console.log('All UPBM tables created successfully.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Failed to create UPBM tables:', err);
    process.exit(1);
  });

