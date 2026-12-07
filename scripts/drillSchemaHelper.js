const fs = require('fs');
const path = require('path');

function loadCleanedSql(filename) {
  const filePath = path.resolve(__dirname, '..', filename);
  if (!fs.existsSync(filePath)) return '';
  return fs
    .readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !/^\s*(CREATE\s+DATABASE|USE\s+`?db_traceability_sja`?)/i.test(line))
    .join('\n');
}

const APP_EXTRA_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS \`users\` (
  \`id\` INT AUTO_INCREMENT PRIMARY KEY,
  \`username\` VARCHAR(50) NOT NULL UNIQUE,
  \`password_hash\` VARCHAR(255) NOT NULL,
  \`full_name\` VARCHAR(100) NOT NULL,
  \`role\` ENUM('admin', 'produksi', 'qc', 'pa', 'viewer', 'fgw', 'rmw') NOT NULL DEFAULT 'viewer',
  \`job_level\` ENUM('staff', 'spv', 'manager') NULL DEFAULT NULL,
  \`department\` VARCHAR(50) DEFAULT 'General',
  \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
  \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`audit_logs\` (
  \`id\` INT AUTO_INCREMENT PRIMARY KEY,
  \`user_id\` INT NULL,
  \`username\` VARCHAR(50) NOT NULL DEFAULT 'system',
  \`role\` VARCHAR(30) NOT NULL DEFAULT 'system',
  \`action\` VARCHAR(50) NOT NULL,
  \`table_name\` VARCHAR(64) NOT NULL,
  \`record_id\` VARCHAR(64) NULL,
  \`before_data\` LONGTEXT NULL,
  \`after_data\` LONGTEXT NULL,
  \`ip_address\` VARCHAR(45) NULL,
  \`reason\` VARCHAR(255) NULL,
  \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

CREATE TABLE IF NOT EXISTS \`audit_session_state\` (
  \`id\` INT AUTO_INCREMENT PRIMARY KEY,
  \`session_key\` VARCHAR(64) NOT NULL DEFAULT 'current',
  \`no_batch\` VARCHAR(64) NOT NULL,
  \`tahun\` INT NOT NULL DEFAULT 2026,
  \`tower\` VARCHAR(10) NOT NULL DEFAULT '1',
  \`status\` ENUM('idle', 'running', 'completed', 'paused') NOT NULL DEFAULT 'idle',
  \`start_time\` DATETIME NULL,
  \`end_time\` DATETIME NULL,
  \`duration_seconds\` INT DEFAULT 0,
  \`started_by\` VARCHAR(100) NULL,
  \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY \`uq_session_key\` (\`session_key\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`traceability_work_orders\` (
  \`id\` VARCHAR(64) PRIMARY KEY,
  \`code\` VARCHAR(32) NOT NULL,
  \`no_batch\` VARCHAR(64) NOT NULL,
  \`tower\` VARCHAR(10) NOT NULL DEFAULT '1',
  \`tahun\` INT NOT NULL DEFAULT 2026,
  \`jenis\` VARCHAR(20) NOT NULL DEFAULT 'Backward',
  \`area\` VARCHAR(100) NOT NULL DEFAULT 'SJA Sukodono',
  \`tanggal_pelaksanaan\` VARCHAR(100) NULL,
  \`pic_pelaksana\` VARCHAR(100) NULL,
  \`fstl\` VARCHAR(100) NULL,
  \`auditor\` TEXT NULL,
  \`auditee\` TEXT NULL,
  \`scenario\` TEXT NULL,
  \`gambar_produk\` TEXT NULL,
  \`catatan\` TEXT NULL,
  \`status\` VARCHAR(20) NOT NULL DEFAULT 'completed',
  \`manual_waktu_start\` VARCHAR(20) NULL,
  \`manual_waktu_end\` VARCHAR(20) NULL,
  \`manual_total_waktu\` VARCHAR(50) NULL,
  \`duration\` VARCHAR(50) NULL,
  \`timer_data\` JSON NULL,
  \`forward_data\` JSON NULL,
  \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`gbb_penerimaan\` (
  \`id\` INT AUTO_INCREMENT PRIMARY KEY,
  \`Tanggal\` VARCHAR(20) NULL,
  \`Jenis_Barang\` VARCHAR(120) NULL,
  \`ID_Lot\` VARCHAR(120) NULL,
  \`Qty\` VARCHAR(50) NULL,
  \`Satuan\` VARCHAR(30) NULL,
  \`PIC\` VARCHAR(100) NULL,
  \`sheet_row\` INT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`gbb_transaksi_keluar\` (
  \`id\` INT AUTO_INCREMENT PRIMARY KEY,
  \`Tanggal\` VARCHAR(20) NULL,
  \`Jenis_Barang\` VARCHAR(120) NULL,
  \`ID_Lot\` VARCHAR(120) NULL,
  \`Qty\` VARCHAR(50) NULL,
  \`Satuan\` VARCHAR(30) NULL,
  \`PIC\` VARCHAR(100) NULL,
  \`sheet_row\` INT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`division_reviews\` (
  \`batch\` VARCHAR(5) NOT NULL,
  \`tahun\` SMALLINT UNSIGNED NOT NULL,
  \`tower\` CHAR(1) NOT NULL,
  \`unit_id\` VARCHAR(48) NOT NULL,
  \`status\` ENUM('draft', 'submitted', 'returned', 'verified') NOT NULL DEFAULT 'draft',
  \`version\` INT UNSIGNED NOT NULL DEFAULT 0,
  \`digest\` CHAR(64) NULL,
  \`submitted_by\` INT NULL,
  \`reviewer\` VARCHAR(50) NULL,
  \`reviewed_at\` DATETIME NULL,
  \`reason\` VARCHAR(255) NULL,
  PRIMARY KEY (\`batch\`, \`tahun\`, \`tower\`, \`unit_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

async function initDrillDatabaseSchema(drillConn) {
  const baseSchema = loadCleanedSql('schema.sql');
  const paSchema = loadCleanedSql('pa_schema.sql');
  if (baseSchema.trim()) await drillConn.query(baseSchema);
  if (paSchema.trim()) await drillConn.query(paSchema);
  await drillConn.query(APP_EXTRA_TABLES_SQL);
}

module.exports = { initDrillDatabaseSchema };
