const pool = require('../../db');

async function migrateUsersTable() {
  const createTableQuery = `
    CREATE TABLE IF NOT EXISTS \`users\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`username\` VARCHAR(50) NOT NULL UNIQUE,
      \`password_hash\` VARCHAR(255) NOT NULL,
      \`full_name\` VARCHAR(100) NOT NULL,
      \`role\` ENUM('admin', 'produksi', 'qc', 'pa', 'viewer') NOT NULL DEFAULT 'viewer',
      \`department\` VARCHAR(50) DEFAULT 'General',
      \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_username\` (\`username\`),
      INDEX \`idx_role\` (\`role\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `;

  await pool.query(createTableQuery);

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
