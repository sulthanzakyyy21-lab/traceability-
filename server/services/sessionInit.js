const pool = require('../db');

async function initSessionTable() {
  const sql = `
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
  `;
  try {
    await pool.query(sql);
  } catch (err) {
    console.error('[AuditSessionService] initSessionTable error:', err.message);
  }
}

module.exports = { initSessionTable };
