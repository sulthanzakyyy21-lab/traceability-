const pool = require('../../db');

const FULL_ROLE_ENUM = "ENUM('admin', 'produksi', 'qc', 'pa', 'viewer', 'fgw', 'rmw')";

async function migrateUsersTable() {
  const createUsersQuery = `
    CREATE TABLE IF NOT EXISTS \`users\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`username\` VARCHAR(50) NOT NULL UNIQUE,
      \`password_hash\` VARCHAR(255) NOT NULL,
      \`full_name\` VARCHAR(100) NOT NULL,
      \`role\` ${FULL_ROLE_ENUM} NOT NULL DEFAULT 'viewer',
      \`job_level\` ENUM('staff', 'spv', 'manager') NULL DEFAULT NULL,
      \`department\` VARCHAR(50) DEFAULT 'General',
      \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_username\` (\`username\`),
      INDEX \`idx_role\` (\`role\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `;

  await pool.query(createUsersQuery);

  // Idempotent upgrade path for existing databases missing fgw/rmw enum or job_level
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('role', 'job_level')`
  );
  const roleCol = cols.find((c) => c.COLUMN_NAME === 'role');
  const jobLevelCol = cols.find((c) => c.COLUMN_NAME === 'job_level');

  if (roleCol && (!String(roleCol.COLUMN_TYPE).includes("'fgw'") || !String(roleCol.COLUMN_TYPE).includes("'rmw'"))) {
    await pool.query(`ALTER TABLE \`users\` MODIFY COLUMN \`role\` ${FULL_ROLE_ENUM} NOT NULL DEFAULT 'viewer'`);
  }
  if (!jobLevelCol) {
    await pool.query("ALTER TABLE `users` ADD COLUMN `job_level` ENUM('staff', 'spv', 'manager') NULL DEFAULT NULL AFTER `role`");
  }

  await pool.query(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  const [revStatusCols] = await pool.query(
    `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'division_reviews' AND COLUMN_NAME = 'status'`
  );
  if (revStatusCols[0] && !String(revStatusCols[0].COLUMN_TYPE).includes("'returned'")) {
    await pool.query("ALTER TABLE `division_reviews` MODIFY COLUMN `status` ENUM('draft', 'submitted', 'returned', 'verified') NOT NULL DEFAULT 'draft'");
  }

  return { success: true, message: 'Users table verified; no accounts provisioned.' };
}

if (require.main === module) {
  migrateUsersTable()
    .then((res) => {
      console.log(res.message);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}

module.exports = { migrateUsersTable };
