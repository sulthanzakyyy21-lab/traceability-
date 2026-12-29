const pool = require('../db');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { getQcAccessToken } = require('./qcGoogleAuthService');
const { retryableFetch } = require('../utils/fetchWithRetry');

let metaTableReady = false;

async function ensureSyncMetaTable() {
  if (metaTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sync_sheet_meta (
      sheet_id VARCHAR(120) PRIMARY KEY,
      modified_time VARCHAR(64) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  metaTableReady = true;
}

async function getDriveModifiedTime(sheetId, isQc = false, signal = undefined, tokenOverride = null) {
  try {
    const token = tokenOverride || (isQc ? await getQcAccessToken() : await getProdAccessToken());
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sheetId)}?fields=modifiedTime&supportsAllDrives=true&includeItemsFromAllDrives=true`;
    const res = await retryableFetch(
      url,
      { headers: { Authorization: `Bearer ${token}` }, signal },
      { maxAttempts: 3, baseDelayMs: 1000, label: `Drive metadata [${sheetId}]` }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.modifiedTime ? String(data.modifiedTime) : null;
  } catch {
    return null;
  }
}

async function areAllTablesPopulated(tableNames = []) {
  for (const tbl of tableNames) {
    try {
      const [rows] = await pool.query(`SELECT 1 FROM \`${tbl}\` LIMIT 1`);
      if (!rows || rows.length === 0) return false;
    } catch {
      return false;
    }
  }
  return tableNames.length > 0;
}

async function canSkipByModifiedTime(sheetId, tableNames, { isQc = false, force = false, signal, token = null } = {}) {
  if (force || !sheetId) return { skip: false, modifiedTime: null };
  const populated = await areAllTablesPopulated(tableNames);
  if (!populated) return { skip: false, modifiedTime: null };

  const remoteModTime = await getDriveModifiedTime(sheetId, isQc, signal, token);
  if (!remoteModTime) return { skip: false, modifiedTime: null };

  try {
    await ensureSyncMetaTable();
    const [rows] = await pool.query('SELECT modified_time FROM sync_sheet_meta WHERE sheet_id = ? LIMIT 1', [sheetId]);
    if (rows.length > 0 && rows[0].modified_time === remoteModTime) {
      return { skip: true, modifiedTime: remoteModTime };
    }
  } catch (_) {}

  return { skip: false, modifiedTime: remoteModTime };
}

async function saveSheetModifiedTime(sheetId, modifiedTime) {
  if (!sheetId || !modifiedTime) return;
  try {
    await ensureSyncMetaTable();
    await pool.query(
      'INSERT INTO sync_sheet_meta (sheet_id, modified_time) VALUES (?, ?) ON DUPLICATE KEY UPDATE modified_time = VALUES(modified_time)',
      [sheetId, String(modifiedTime)]
    );
  } catch (_) {}
}

module.exports = {
  getDriveModifiedTime,
  canSkipByModifiedTime,
  saveSheetModifiedTime,
};
