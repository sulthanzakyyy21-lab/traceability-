const pool = require('../../db');

const EXPECTED_COLUMNS = [
  { name: 'updated_at', ddl: 'ADD COLUMN `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`' },
  { name: 'verified_at_pa', ddl: 'ADD COLUMN `verified_at_pa` DATETIME NULL DEFAULT NULL AFTER `verified_at`' },
  { name: 'verified_at_produksi', ddl: 'ADD COLUMN `verified_at_produksi` DATETIME NULL DEFAULT NULL AFTER `verified_at_pa`' },
  { name: 'verified_by_pa_user_id', ddl: 'ADD COLUMN `verified_by_pa_user_id` INT NULL DEFAULT NULL AFTER `verified_at_produksi`' },
  { name: 'verified_by_pa_username', ddl: 'ADD COLUMN `verified_by_pa_username` VARCHAR(50) NULL DEFAULT NULL AFTER `verified_by_pa_user_id`' },
  { name: 'verified_by_produksi_user_id', ddl: 'ADD COLUMN `verified_by_produksi_user_id` INT NULL DEFAULT NULL AFTER `verified_by_pa_username`' },
  { name: 'verified_by_produksi_username', ddl: 'ADD COLUMN `verified_by_produksi_username` VARCHAR(50) NULL DEFAULT NULL AFTER `verified_by_produksi_user_id`' },
  { name: 'admin_corrected_by', ddl: 'ADD COLUMN `admin_corrected_by` VARCHAR(50) NULL DEFAULT NULL AFTER `verified_by_produksi_username`' },
  { name: 'admin_corrected_at', ddl: 'ADD COLUMN `admin_corrected_at` DATETIME NULL DEFAULT NULL AFTER `admin_corrected_by`' },
  { name: 'admin_correction_note', ddl: 'ADD COLUMN `admin_correction_note` VARCHAR(255) NULL DEFAULT NULL AFTER `admin_corrected_at`' },
  { name: 'no_coa', ddl: 'ADD COLUMN `no_coa` VARCHAR(100) NULL DEFAULT NULL AFTER `helper_packing`' },
  { name: 'verifikasi_kendaraan', ddl: 'ADD COLUMN `verifikasi_kendaraan` VARCHAR(30) NULL DEFAULT NULL AFTER `no_coa`' },
  { name: 'pic_qc', ddl: 'ADD COLUMN `pic_qc` VARCHAR(100) NULL DEFAULT NULL AFTER `pic_produksi`' },
  { name: 'status_qc', ddl: 'ADD COLUMN `status_qc` VARCHAR(20) NOT NULL DEFAULT \'draft\' AFTER `status_produksi`' },
  { name: 'verified_at_qc', ddl: 'ADD COLUMN `verified_at_qc` DATETIME NULL DEFAULT NULL AFTER `verified_at_produksi`' },
  { name: 'verified_by_qc_user_id', ddl: 'ADD COLUMN `verified_by_qc_user_id` INT NULL DEFAULT NULL AFTER `verified_by_produksi_username`' },
  { name: 'verified_by_qc_username', ddl: 'ADD COLUMN `verified_by_qc_username` VARCHAR(50) NULL DEFAULT NULL AFTER `verified_by_qc_user_id`' },
  { name: 'manual_pics', ddl: 'ADD COLUMN `manual_pics` TEXT NULL DEFAULT NULL AFTER `admin_correction_note`' },
];

async function migrateVerificationSchema() {
  const createSql = `
    CREATE TABLE IF NOT EXISTS \`audit_manual_verifications\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`no_batch\` VARCHAR(64) NOT NULL,
      \`tahun\` INT NOT NULL,
      \`tower\` VARCHAR(10) NOT NULL,
      \`konsentrasi_lye\` VARCHAR(64) DEFAULT NULL,
      \`helper_packing\` VARCHAR(255) DEFAULT NULL,
      \`pic_pa\` VARCHAR(100) DEFAULT NULL,
      \`pic_produksi\` VARCHAR(100) DEFAULT NULL,
      \`duration_seconds\` INT DEFAULT 0,
      \`status_pa\` VARCHAR(20) NOT NULL DEFAULT 'draft',
      \`status_produksi\` VARCHAR(20) NOT NULL DEFAULT 'draft',
      \`verified_at\` DATETIME NULL DEFAULT NULL,
      \`verified_at_pa\` DATETIME NULL DEFAULT NULL,
      \`verified_at_produksi\` DATETIME NULL DEFAULT NULL,
      \`verified_by_pa_user_id\` INT NULL DEFAULT NULL,
      \`verified_by_pa_username\` VARCHAR(50) NULL DEFAULT NULL,
      \`verified_by_produksi_user_id\` INT NULL DEFAULT NULL,
      \`verified_by_produksi_username\` VARCHAR(50) NULL DEFAULT NULL,
      \`admin_corrected_by\` VARCHAR(50) NULL DEFAULT NULL,
      \`admin_corrected_at\` DATETIME NULL DEFAULT NULL,
      \`admin_correction_note\` VARCHAR(255) NULL DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_batch_year_tower\` (\`no_batch\`, \`tahun\`, \`tower\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  await pool.query(createSql);

  const [cols] = await pool.query(
    `SELECT COLUMN_NAME, COLUMN_DEFAULT, IS_NULLABLE, EXTRA
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_manual_verifications'`
  );

  const colMap = new Map(cols.map((c) => [c.COLUMN_NAME, c]));
  const alterClauses = [];

  const createdCol = colMap.get('created_at');
  if (createdCol && String(createdCol.EXTRA || '').toLowerCase().includes('on update')) {
    alterClauses.push('MODIFY COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP');
  }

  const verifiedCol = colMap.get('verified_at');
  if (verifiedCol && (verifiedCol.COLUMN_DEFAULT !== null || verifiedCol.IS_NULLABLE === 'NO')) {
    alterClauses.push('MODIFY COLUMN `verified_at` DATETIME NULL DEFAULT NULL');
  }

  for (const col of EXPECTED_COLUMNS) {
    if (!colMap.has(col.name)) {
      alterClauses.push(col.ddl);
    }
  }

  if (alterClauses.length > 0) {
    await pool.query(`ALTER TABLE \`audit_manual_verifications\` ${alterClauses.join(', ')}`);
  }

  return { success: true, altered: alterClauses.length };
}

if (require.main === module) {
  migrateVerificationSchema()
    .then((res) => {
      console.log(`Verification schema migration ready (${res.altered} alterations).`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Verification schema migration failed:', err);
      process.exit(1);
    });
}

module.exports = { migrateVerificationSchema };
