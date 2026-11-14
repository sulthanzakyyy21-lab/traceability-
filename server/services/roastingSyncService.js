const pool = require('../db');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { TABLE_COLUMNS_MAP } = require('../config/columns');
const { mapProbatRow, mapScolariRow } = require('./roastingDataMapper');

const SPREADSHEET_ID = '1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE';
const LOOKBACK_WINDOW = 500;
const CHUNK_SIZE = 500;

async function getDbRowCount(tableName) {
  try {
    const [rows] = await pool.query(`SELECT COUNT(*) as cnt FROM \`${tableName}\``);
    return rows[0]?.cnt || 0;
  } catch (_) {
    return 0;
  }
}

async function getSheetRowCount(sheetTitle, token) {
  const encRange = encodeURIComponent(`'${sheetTitle}'!A:B`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encRange}?valueRenderOption=FORMULA`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      const j = await res.json();
      return j.values ? j.values.length : 0;
    }
  } catch (_) {}
  return 0;
}

async function fetchValuesWithRetry(sheetTitle, range, token, maxRetries = 3) {
  const encRange = encodeURIComponent(`'${sheetTitle}'!${range}`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encRange}?valueRenderOption=FORMULA`;
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const j = await res.json();
        return j.values || [];
      }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  return [];
}

async function upsertRoastingRows(tableName, columns, validRows) {
  if (!validRows || validRows.length === 0) return { inserted: 0, updated: 0, total: 0 };
  const nonKeyCols = columns.filter((c) => !['Tanggal', 'Batch', 'Start'].includes(c));
  const updateClause = nonKeyCols
    .map((c) => `\`${c}\` = COALESCE(VALUES(\`${c}\`), \`${tableName}\`.\`${c}\`)`)
    .join(', ');
  const colSql = columns.map((c) => `\`${c}\``).join(', ');

  let totalInserted = 0, totalUpdated = 0;
  for (let i = 0; i < validRows.length; i += CHUNK_SIZE) {
    const chunk = validRows.slice(i, i + CHUNK_SIZE);
    const sql = `INSERT INTO \`${tableName}\` (${colSql}) VALUES ? ON DUPLICATE KEY UPDATE ${updateClause}`;
    const [res] = await pool.query(sql, [chunk]);
    const affected = res.affectedRows || 0;
    const chunkUpdated = Math.max(0, affected - chunk.length);
    const chunkInserted = affected - (chunkUpdated * 2);
    totalInserted += Math.max(0, chunkInserted);
    totalUpdated += Math.max(0, chunkUpdated);
  }
  return { inserted: totalInserted, updated: totalUpdated, total: validRows.length };
}

async function syncRoastingProbat(token, force = false) {
  const tableName = 'roasting_probat';
  const sheetTitle = 'Checklist Hasil Produksi Roasting Probat';
  const columns = TABLE_COLUMNS_MAP[tableName];

  const dbCount = await getDbRowCount(tableName);
  const isFullSync = force || dbCount < 1000;
  let rawRows;
  if (isFullSync) {
    rawRows = await fetchValuesWithRetry(sheetTitle, 'A2:AE', token);
  } else {
    const totalSheetRows = await getSheetRowCount(sheetTitle, token);
    const startRow = Math.max(2, totalSheetRows - LOOKBACK_WINDOW);
    rawRows = await fetchValuesWithRetry(sheetTitle, `A${startRow}:AE`, token);
  }

  if (!rawRows || rawRows.length === 0) {
    return { table: tableName, imported: 0, updated: 0, message: 'Tidak ada baris baru dari spreadsheet.' };
  }

  const validRows = rawRows.map(mapProbatRow).filter(Boolean);
  const res = await upsertRoastingRows(tableName, columns, validRows);
  return {
    table: tableName,
    imported: res.inserted,
    updated: res.updated,
    totalFetched: validRows.length,
    message: `Berhasil sinkronisasi Probat: ${res.inserted} baris baru disisipkan, ${res.updated} baris dilengkapi.`,
    success: true,
  };
}

async function syncRoastingScolari(tableName, sheetTitle, token, force = false) {
  const columns = TABLE_COLUMNS_MAP[tableName];

  const dbCount = await getDbRowCount(tableName);
  const isFullSync = force || dbCount < 1000;
  let rawRows;
  if (isFullSync) {
    rawRows = await fetchValuesWithRetry(sheetTitle, 'A2:AE', token);
  } else {
    const totalSheetRows = await getSheetRowCount(sheetTitle, token);
    const startRow = Math.max(2, totalSheetRows - LOOKBACK_WINDOW);
    rawRows = await fetchValuesWithRetry(sheetTitle, `A${startRow}:AE`, token);
  }

  if (!rawRows || rawRows.length === 0) {
    return { table: tableName, imported: 0, updated: 0, message: 'Tidak ada baris baru dari spreadsheet.' };
  }

  const validRows = rawRows.map(mapScolariRow).filter(Boolean);
  const res = await upsertRoastingRows(tableName, columns, validRows);
  return {
    table: tableName,
    imported: res.inserted,
    updated: res.updated,
    totalFetched: validRows.length,
    message: `Berhasil sinkronisasi ${tableName}: ${res.inserted} baris baru disisipkan, ${res.updated} baris dilengkapi.`,
    success: true,
  };
}

async function syncRoastingTableByName(tableName, force = false) {
  const token = await getProdAccessToken();
  if (tableName === 'roasting_probat') return syncRoastingProbat(token, force);
  if (tableName === 'roasting_scolari_1') return syncRoastingScolari(tableName, 'Checklist Hasil Produksi Roasting Scolari 1', token, force);
  if (tableName === 'roasting_scolari_2') return syncRoastingScolari(tableName, 'Checklist Hasil Produksi Roasting Scolari 2', token, force);
  throw new Error(`Tabel roasting tidak dikenal: ${tableName}`);
}

module.exports = {
  syncRoastingProbat,
  syncRoastingScolari,
  syncRoastingTableByName,
};
