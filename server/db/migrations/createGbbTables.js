const pool = require('../../db');

let gbbSchemaEnsured = false;

async function ensureColumn(tableName, colName, colDef) {
  const [rows] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, colName]
  );
  if (rows.length === 0) {
    await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${colName}\` ${colDef}`);
  }
}

async function ensureIndex(tableName, indexName, colsSql) {
  const [rows] = await pool.query(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [tableName, indexName]
  );
  if (rows.length === 0) {
    await pool.query(`ALTER TABLE \`${tableName}\` ADD INDEX \`${indexName}\` (${colsSql})`);
  }
}

async function migrateGbbTables() {
  const queryPenerimaan = `
    CREATE TABLE IF NOT EXISTS \`gbb_penerimaan\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`id_lot\` VARCHAR(100) UNIQUE,
      \`tanggal_masuk\` DATE NULL,
      \`gudang\` VARCHAR(50) NULL,
      \`id_lokasi\` VARCHAR(50) NULL,
      \`no_lot\` VARCHAR(100) NULL,
      \`jenis_kopi\` VARCHAR(50) NULL,
      \`kadar_air\` VARCHAR(50) NULL,
      \`no_pol\` VARCHAR(50) NULL,
      \`supplier\` VARCHAR(150) NULL,
      \`no_palet\` VARCHAR(50) NULL,
      \`berat_pallet_kosong\` DECIMAL(10,2) NULL,
      \`karung_masuk\` INT NULL,
      \`berat_bruto\` DECIMAL(12,2) NULL,
      \`berat_netto\` DECIMAL(12,2) NULL,
      \`no_po\` VARCHAR(50) NULL,
      \`surat_jalan\` VARCHAR(100) NULL,
      \`status_mutu\` VARCHAR(50) NULL,
      \`keterangan\` VARCHAR(255) NULL,
      \`tanggal_serah_terima\` VARCHAR(150) NULL,
      \`pic_rmw\` VARCHAR(100) DEFAULT NULL,
      \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX \`idx_gbb_jenis_tgl\` (\`jenis_kopi\`, \`tanggal_masuk\`),
      INDEX \`idx_gbb_surat_jalan\` (\`surat_jalan\`),
      INDEX \`idx_gbb_no_palet\` (\`no_palet\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `;

  const queryKeluar = `
    CREATE TABLE IF NOT EXISTS \`gbb_transaksi_keluar\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`id_keluar\` VARCHAR(100) UNIQUE,
      \`id_permintaan\` VARCHAR(100) NULL,
      \`tanggal_keluar\` DATE NULL,
      \`jam_keluar\` VARCHAR(50) NULL,
      \`shift_keluar\` VARCHAR(50) NULL,
      \`id_lot\` VARCHAR(100) NULL,
      \`id_lokasi\` VARCHAR(50) NULL,
      \`no_palet\` VARCHAR(50) NULL,
      \`jenis_kopi\` VARCHAR(50) NULL,
      \`karung_keluar\` INT NULL,
      \`kg_keluar\` DECIMAL(12,2) NULL,
      \`status_fifo\` VARCHAR(50) NULL,
      \`tujuan\` VARCHAR(50) NULL,
      \`komposisi\` VARCHAR(100) NULL,
      \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX \`idx_gbb_keluar_tgl_tujuan\` (\`tanggal_keluar\`, \`tujuan\`),
      INDEX \`idx_gbb_keluar_id_lot\` (\`id_lot\`),
      INDEX \`idx_gbb_keluar_palet_tgl\` (\`no_palet\`, \`tanggal_keluar\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `;

  await pool.query(queryPenerimaan);
  await pool.query(queryKeluar);

  await ensureColumn('gbb_penerimaan', 'berat_pallet_kosong', 'DECIMAL(10,2) NULL AFTER `no_palet`');
  await ensureColumn('gbb_penerimaan', 'keterangan', 'VARCHAR(255) NULL AFTER `status_mutu`');
  await ensureIndex('gbb_penerimaan', 'idx_gbb_no_palet', '`no_palet`');

  await ensureColumn('gbb_transaksi_keluar', 'id_lokasi', 'VARCHAR(50) NULL AFTER `id_lot`');
  await ensureColumn('gbb_transaksi_keluar', 'karung_keluar', 'INT NULL AFTER `jenis_kopi`');
  await ensureColumn('gbb_transaksi_keluar', 'status_fifo', 'VARCHAR(50) NULL AFTER `kg_keluar`');
  await ensureColumn('gbb_transaksi_keluar', 'komposisi', 'VARCHAR(100) NULL AFTER `tujuan`');
  await ensureIndex('gbb_transaksi_keluar', 'idx_gbb_keluar_palet_tgl', '`no_palet`, `tanggal_keluar`');

  gbbSchemaEnsured = true;
  return { success: true, message: 'GBB tables (gbb_penerimaan & gbb_transaksi_keluar) verified and upgraded.' };
}

async function ensureGbbSchema() {
  if (gbbSchemaEnsured) return;
  await migrateGbbTables();
}

if (require.main === module) {
  migrateGbbTables()
    .then((res) => {
      console.log(res.message);
      process.exit(0);
    })
    .catch((err) => {
      console.error('GBB migration failed:', err);
      process.exit(1);
    });
}

module.exports = { migrateGbbTables, ensureGbbSchema };
