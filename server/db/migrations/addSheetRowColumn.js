const pool = require('../../db');
const { ALLOWED_TABLES } = require('../../tableConfig');

const ensuredTables = new Set();

async function ensureSheetRowColumn(tableName) {
  if (ensuredTables.has(tableName)) return;
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'sheet_row'`,
    [tableName]
  );
  if (cols.length === 0) {
    await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`sheet_row\` INT DEFAULT NULL`);
  }
  ensuredTables.add(tableName);
}

async function ensureAllSheetRowColumns() {
  for (const tbl of ALLOWED_TABLES) {
    try {
      await ensureSheetRowColumn(tbl);
    } catch (err) {
      console.warn(`[Migration] Gagal tambah sheet_row di ${tbl}:`, err.message);
    }
  }
}

module.exports = { ensureSheetRowColumn, ensureAllSheetRowColumns };
