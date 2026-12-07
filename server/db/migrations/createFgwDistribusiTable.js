const pool = require('../../db');

const CREATE_FGW_DISTRIBUSI_SQL = `
  CREATE TABLE IF NOT EXISTS \`fgw_distribusi\` (
    \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`asal_barang\` VARCHAR(50) DEFAULT NULL,
    \`tanggal_produksi\` DATE DEFAULT NULL,
    \`nama_barang\` VARCHAR(100) DEFAULT NULL,
    \`status\` VARCHAR(20) DEFAULT NULL,
    \`kode_bo\` VARCHAR(100) DEFAULT NULL,
    \`batch\` VARCHAR(50) DEFAULT NULL,
    \`pallet\` VARCHAR(100) DEFAULT NULL,
    \`lokasi\` VARCHAR(150) DEFAULT NULL,
    \`jumlah_in_box\` INT DEFAULT 0,
    \`berat_in_kg\` DECIMAL(12,2) DEFAULT 0,
    \`start_no\` VARCHAR(50) DEFAULT NULL,
    \`end_no\` VARCHAR(50) DEFAULT NULL,
    \`no_karton_baru\` VARCHAR(255) DEFAULT NULL,
    \`no_urut\` INT DEFAULT NULL,
    \`batch_rework\` VARCHAR(50) DEFAULT NULL,
    \`tanggal_keluar\` DATE DEFAULT NULL,
    \`no_pol\` VARCHAR(50) DEFAULT NULL,
    \`no_container\` VARCHAR(50) DEFAULT NULL,
    \`nama_transporter\` VARCHAR(150) DEFAULT NULL,
    \`no_sj\` VARCHAR(100) DEFAULT NULL,
    \`no_po\` VARCHAR(100) DEFAULT NULL,
    \`tujuan\` VARCHAR(255) DEFAULT NULL,
    \`jumlah_out_box\` INT DEFAULT 0,
    \`berat_out_kg\` DECIMAL(12,2) DEFAULT 0,
    \`stock\` VARCHAR(20) NOT NULL DEFAULT 'ADA',
    \`bulan_produksi\` SMALLINT UNSIGNED DEFAULT NULL,
    \`tahun_produksi\` SMALLINT UNSIGNED DEFAULT NULL,
    \`bulan_keluar\` SMALLINT UNSIGNED DEFAULT NULL,
    \`tahun_keluar\` SMALLINT UNSIGNED DEFAULT NULL,
    \`tanggal_best_before\` DATE DEFAULT NULL,
    \`penyebaran\` VARCHAR(50) DEFAULT NULL,
    \`keterangan\` TEXT DEFAULT NULL,
    \`sisa_box\` INT DEFAULT 0,
    \`plan_kirim\` VARCHAR(150) DEFAULT NULL,
    \`plan_1\` VARCHAR(150) DEFAULT NULL,
    \`plan_2\` VARCHAR(150) DEFAULT NULL,
    \`plan_3\` VARCHAR(150) DEFAULT NULL,
    \`dialokasi_untuk\` VARCHAR(150) DEFAULT NULL,
    \`info_perubahan\` VARCHAR(150) DEFAULT NULL,
    \`month_to_best_before\` VARCHAR(150) DEFAULT NULL,
    \`wo\` VARCHAR(150) DEFAULT NULL,
    \`palet_awal\` VARCHAR(150) DEFAULT NULL,
    \`rak\` VARCHAR(150) DEFAULT NULL,
    \`rak2\` VARCHAR(150) DEFAULT NULL,
    \`rework_flag\` VARCHAR(150) DEFAULT NULL,
    \`opname\` VARCHAR(150) DEFAULT NULL,
    \`bo\` VARCHAR(150) DEFAULT NULL,
    \`rework_status\` VARCHAR(150) DEFAULT NULL,
    \`wo_2021\` VARCHAR(150) DEFAULT NULL,
    \`ddd\` VARCHAR(150) DEFAULT NULL,
    \`open_no\` VARCHAR(150) DEFAULT NULL,
    \`sheet_row\` INT DEFAULT NULL,
    \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    INDEX \`idx_fgw_batch\` (\`batch\`),
    INDEX \`idx_fgw_stock\` (\`stock\`),
    INDEX \`idx_fgw_tgl_prod\` (\`tanggal_produksi\`),
    INDEX \`idx_fgw_tgl_keluar\` (\`tanggal_keluar\`),
    INDEX \`idx_fgw_no_sj\` (\`no_sj\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

const EXTRA_FGW_COLS = [
  'plan_kirim', 'plan_1', 'plan_2', 'plan_3', 'dialokasi_untuk', 'info_perubahan',
  'month_to_best_before', 'wo', 'palet_awal', 'rak', 'rak2', 'rework_flag',
  'opname', 'bo', 'rework_status', 'wo_2021', 'ddd', 'open_no',
];

async function migrateFgwDistribusiTable() {
  await pool.query(CREATE_FGW_DISTRIBUSI_SQL);
  const [existingRows] = await pool.query(
    `SELECT COLUMN_NAME, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fgw_distribusi'`
  );
  const existingSet = new Set(existingRows.map((r) => r.COLUMN_NAME));
  const missingCols = EXTRA_FGW_COLS.filter((c) => !existingSet.has(c));
  if (missingCols.length > 0) {
    const addClauses = missingCols.map((c) => `ADD COLUMN \`${c}\` VARCHAR(150) DEFAULT NULL`).join(', ');
    await pool.query(`ALTER TABLE \`fgw_distribusi\` ${addClauses}`);
  }
  const kartonCol = existingRows.find((r) => r.COLUMN_NAME === 'no_karton_baru');
  if (kartonCol && Number(kartonCol.CHARACTER_MAXIMUM_LENGTH || 0) < 255) {
    await pool.query(`
      ALTER TABLE \`fgw_distribusi\`
        MODIFY COLUMN \`pallet\` VARCHAR(100) DEFAULT NULL,
        MODIFY COLUMN \`lokasi\` VARCHAR(150) DEFAULT NULL,
        MODIFY COLUMN \`jumlah_in_box\` INT DEFAULT 0,
        MODIFY COLUMN \`start_no\` VARCHAR(50) DEFAULT NULL,
        MODIFY COLUMN \`end_no\` VARCHAR(50) DEFAULT NULL,
        MODIFY COLUMN \`no_karton_baru\` VARCHAR(255) DEFAULT NULL,
        MODIFY COLUMN \`no_urut\` INT DEFAULT NULL,
        MODIFY COLUMN \`nama_transporter\` VARCHAR(150) DEFAULT NULL,
        MODIFY COLUMN \`no_sj\` VARCHAR(100) DEFAULT NULL,
        MODIFY COLUMN \`no_po\` VARCHAR(100) DEFAULT NULL,
        MODIFY COLUMN \`tujuan\` VARCHAR(255) DEFAULT NULL,
        MODIFY COLUMN \`jumlah_out_box\` INT DEFAULT 0
    `);
  }
  return { success: true, message: 'FGW distribusi table (fgw_distribusi) verified and ready.' };
}

if (require.main === module) {
  migrateFgwDistribusiTable()
    .then((res) => {
      console.log(res.message);
      process.exit(0);
    })
    .catch((err) => {
      console.error('FGW migration failed:', err);
      process.exit(1);
    });
}

module.exports = { migrateFgwDistribusiTable };
