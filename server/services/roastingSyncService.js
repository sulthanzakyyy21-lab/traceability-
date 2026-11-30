const pool = require('../db');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { TABLE_COLUMNS_MAP } = require('../config/columns');
const { mapProbatRow, mapScolariRow } = require('./roastingDataMapper');
const { reconcileAndUpsertRows } = require('./specialSyncHelper');

const SPREADSHEET_ID = '1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE';
const LOOKBACK_WINDOW = 500;

async function getDbSyncState(tableName) {
  try {
    const [[tot]] = await pool.query(`SELECT COUNT(*) as cnt FROM \`${tableName}\``);
    const [miss] = await pool.query(`SELECT 1 FROM \`${tableName}\` WHERE sheet_row IS NULL LIMIT 1`);
    return { cnt: tot?.cnt || 0, needsSheetRowBackfill: miss.length > 0 };
  } catch {
    return { cnt: 0, needsSheetRowBackfill: false };
  }
}

async function getSheetRowCount(sheetTitle, token) {
  const encRange = encodeURIComponent(`'${sheetTitle}'!A:B`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encRange}?valueRenderOption=FORMULA`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return ((await res.json()).values || []).length;
  } catch (_) {}
  return 0;
}

async function fetchValuesWithRetry(sheetTitle, range, token, maxRetries = 3) {
  const encRange = encodeURIComponent(`'${sheetTitle}'!${range}`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encRange}?valueRenderOption=FORMULA`;
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) return (await res.json()).values || [];
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  return [];
}

async function syncRoastingSheet(tableName, sheetTitle, mapperFn, token, force = false) {
  const columns = TABLE_COLUMNS_MAP[tableName];
  const { cnt, needsSheetRowBackfill } = await getDbSyncState(tableName);
  const isFullSync = force || cnt < 1000 || needsSheetRowBackfill;

  let startRow = 2;
  let rawRows;
  if (isFullSync) {
    rawRows = await fetchValuesWithRetry(sheetTitle, 'A2:AE', token);
  } else {
    const totalSheetRows = await getSheetRowCount(sheetTitle, token);
    startRow = Math.max(2, totalSheetRows - LOOKBACK_WINDOW);
    rawRows = await fetchValuesWithRetry(sheetTitle, `A${startRow}:AE`, token);
  }

  if (!rawRows || rawRows.length === 0) {
    return { table: tableName, imported: 0, updated: 0, deleted: 0, message: 'Tidak ada baris baru dari spreadsheet.' };
  }

  const ctx = { pDate: null, pBatch: null };
  const validRows = [], sheetNums = [];
  for (let i = 0; i < rawRows.length; i++) {
    const mapped = mapperFn(rawRows[i], ctx);
    if (mapped) {
      validRows.push(mapped);
      sheetNums.push(startRow + i);
    }
  }

  const res = await reconcileAndUpsertRows(tableName, columns, validRows, sheetNums, {
    keyCols: ['Tanggal', 'Batch', 'Start'],
    dateColName: 'Tanggal',
    fullSheetSync: isFullSync,
    minSheetRow: startRow,
  });

  const extra = res.deleted > 0 ? `, ${res.deleted} baris lama diselaraskan` : '';
  return {
    table: tableName,
    imported: res.inserted,
    updated: res.updated,
    deleted: res.deleted,
    totalFetched: validRows.length,
    message: `Berhasil sinkronisasi ${tableName}: ${res.inserted} baru, ${res.updated} diperbarui${extra}.`,
    success: true,
  };
}

async function syncRoastingTableByName(tableName, force = false) {
  const token = await getProdAccessToken();
  let res;
  if (tableName === 'roasting_probat') res = await syncRoastingSheet(tableName, 'Checklist Hasil Produksi Roasting Probat', mapProbatRow, token, force);
  else if (tableName === 'roasting_scolari_1') res = await syncRoastingSheet(tableName, 'Checklist Hasil Produksi Roasting Scolari 1', mapScolariRow, token, force);
  else if (tableName === 'roasting_scolari_2') res = await syncRoastingSheet(tableName, 'Checklist Hasil Produksi Roasting Scolari 2', mapScolariRow, token, force);
  else throw new Error(`Tabel roasting tidak dikenal: ${tableName}`);

  const { syncAndScanRoastingOrUpbm } = require('./syncScannerBridge');
  syncAndScanRoastingOrUpbm(tableName, token).catch(() => {});
  return res;
}

module.exports = {
  syncRoastingProbat: (token, force = false) => syncRoastingSheet('roasting_probat', 'Checklist Hasil Produksi Roasting Probat', mapProbatRow, token, force),
  syncRoastingScolari: (tableName, sheetTitle, token, force = false) => syncRoastingSheet(tableName, sheetTitle, mapScolariRow, token, force),
  syncRoastingTableByName,
};
