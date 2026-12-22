const pool = require('../../db');

let initialized = false;

const CREATE_QC_BKM_SQL = `
  CREATE TABLE IF NOT EXISTS \`qc_bkm\` (
    \`id\` INT AUTO_INCREMENT PRIMARY KEY,
    \`no_kedatangan\` VARCHAR(60) DEFAULT NULL,
    \`truk\` VARCHAR(20) DEFAULT NULL,
    \`bulan\` VARCHAR(20) DEFAULT NULL,
    \`tanggal\` DATE DEFAULT NULL,
    \`no_kendaraan\` VARCHAR(40) DEFAULT NULL,
    \`supplier\` VARCHAR(150) DEFAULT NULL,
    \`jenis_kopi\` VARCHAR(50) DEFAULT NULL,
    \`jumlah_karung\` INT DEFAULT NULL,
    \`quantity\` DECIMAL(12,2) DEFAULT NULL,
    \`serangga_hidup\` VARCHAR(60) DEFAULT NULL,
    \`biji_berbau\` VARCHAR(60) DEFAULT NULL,
    \`warna\` VARCHAR(60) DEFAULT NULL,
    \`kadar_air_1\` DECIMAL(8,2) DEFAULT NULL,
    \`kadar_air_2\` DECIMAL(8,2) DEFAULT NULL,
    \`kadar_air_3\` DECIMAL(8,2) DEFAULT NULL,
    \`rata_rata_kadar_air\` DECIMAL(8,2) DEFAULT NULL,
    \`biji_ok_pct\` VARCHAR(30) DEFAULT NULL,
    \`kadar_kotoran_fm_pct\` VARCHAR(30) DEFAULT NULL,
    \`kulit_gram\` DECIMAL(10,2) DEFAULT NULL,
    \`ranting_gram\` DECIMAL(10,2) DEFAULT NULL,
    \`tanah_gram\` DECIMAL(10,2) DEFAULT NULL,
    \`batu_gram\` DECIMAL(10,2) DEFAULT NULL,
    \`lain2_gram\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_hitam\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_berjamur\` DECIMAL(10,2) DEFAULT NULL,
    \`hitam_sebagian\` DECIMAL(10,2) DEFAULT NULL,
    \`hitam_pecah\` DECIMAL(10,2) DEFAULT NULL,
    \`kopi_gelondong\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_cokelat\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_pecah\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_muda\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_berlubang_1\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_berlubang_gt1\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_bertutul\` DECIMAL(10,2) DEFAULT NULL,
    \`ranting_tanah_batu_besar\` DECIMAL(10,2) DEFAULT NULL,
    \`ranting_tanah_batu_sedang\` DECIMAL(10,2) DEFAULT NULL,
    \`ranting_tanah_batu_kecil\` DECIMAL(10,2) DEFAULT NULL,
    \`biji_ok_gram\` DECIMAL(10,2) DEFAULT NULL,
    \`status\` VARCHAR(60) DEFAULT NULL,
    \`keterangan\` TEXT DEFAULT NULL,
    \`sheet_row\` INT DEFAULT NULL,
    \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX \`idx_qc_bkm_no\` (\`no_kedatangan\`),
    INDEX \`idx_qc_bkm_tgl_pol\` (\`tanggal\`, \`no_kendaraan\`),
    INDEX \`idx_qc_bkm_kopi\` (\`jenis_kopi\`),
    INDEX \`idx_qc_bkm_sr\` (\`sheet_row\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

async function ensureQcBkmTable(dbPool = pool) {
  if (initialized && dbPool === pool) return;
  await dbPool.query(CREATE_QC_BKM_SQL);
  if (dbPool === pool) initialized = true;
}

if (require.main === module) {
  ensureQcBkmTable()
    .then(() => { console.log('✅ Tabel qc_bkm siap.'); process.exit(0); })
    .catch((err) => { console.error('❌ Gagal migrasi qc_bkm:', err.message); process.exit(1); });
}

module.exports = { ensureQcBkmTable };
