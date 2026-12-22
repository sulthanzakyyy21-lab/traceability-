const { google } = require('googleapis');
const pool = require('../db');
const { DEFAULT_PROD_SHEETS } = require('../config/sheetConfig');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { ensurePrinterLabelTables } = require('../db/migrations/createPrinterLabelTables');

const PRINTER_LABEL_CFG = {
  printer_label_t1: { sheetId: DEFAULT_PROD_SHEETS.dryer_t1, tab: 'Data Hasil Printer Label Untuk Hasil Produksi-T1', label: 'Data Hasil Printer Label - T1', tower: 'Tower 1' },
  printer_label_t2: { sheetId: DEFAULT_PROD_SHEETS.dryer_t2, tab: 'Data Hasil Printer Label Untuk Hasil Produksi - T2', label: 'Data Hasil Printer Label - T2', tower: 'Tower 2' },
};

const LOOKBACK_ROWS = 2000, CHUNK_READ_ROWS = 25000, DB_INSERT_BATCH = 2000;

const DB_COLS = [
  'sheet_row', 'stamp', 'produk', 'shift', 'team', 'no_pallet', 'tanggal',
  'batch_raw', 'batch_num', 'no_karton', 'setting_hopper', 'net_weight',
  'jam', 'label_printing', 'sealing', 'status', 'keterangan',
];

const cleanStr = (v, max = 80) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || s === '-' || s === 'null') return null;
  return s.length > max ? s.slice(0, max) : s;
};

function parseDmyToIsoDate(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s || s.startsWith('1899') || s.startsWith('30/12/1899')) return null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!dmy) return null;
  const y = parseInt(dmy[3], 10);
  if (y < 2000 || y > 2099) return null;
  return `${y}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
}

function normalizeTimeStr(jamRaw, stampRaw) {
  for (const cand of [jamRaw, stampRaw]) {
    if (!cand) continue;
    const m = String(cand).match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
    if (m) return `${m[1].padStart(2, '0')}:${m[2]}:${m[3] || '00'}`;
  }
  return null;
}

function extractPrinterBatchNum(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s)) return null;
  const m = s.match(/^[AB]?\s*(\d{1,4})(?=\D|$)/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function mapRawRowToDb(row, sheetRow) {
  const stamp = cleanStr(row[0], 50);
  const produk = cleanStr(row[1], 80);
  const noPallet = cleanStr(row[4], 50);
  const batchRaw = cleanStr(row[6], 80);
  const noKarton = cleanStr(row[7], 40);
  if (!batchRaw && !(produk && (noPallet || noKarton))) return null;
  const tgl = parseDmyToIsoDate(row[5]) || parseDmyToIsoDate(stamp);
  if (!tgl) return null;
  return [
    sheetRow, stamp, produk, cleanStr(row[2], 30), cleanStr(row[3], 30),
    noPallet, tgl, batchRaw, extractPrinterBatchNum(batchRaw),
    noKarton, cleanStr(row[8], 30), cleanStr(row[9], 30),
    normalizeTimeStr(row[10], stamp), cleanStr(row[11], 30), cleanStr(row[12], 30),
    cleanStr(row[13], 30), cleanStr(row[14], 500),
  ];
}

async function upsertPrinterBatch(tableName, batchRows) {
  if (batchRows.length === 0) return { inserted: 0, updated: 0 };
  const colsSql = DB_COLS.map((c) => `\`${c}\``).join(', ');
  const updateCols = DB_COLS.filter((c) => c !== 'sheet_row').map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ');
  const rowPh = `(${DB_COLS.map(() => '?').join(', ')})`;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[beforeRow]] = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${tableName}\``);
    for (let i = 0; i < batchRows.length; i += DB_INSERT_BATCH) {
      const chunk = batchRows.slice(i, i + DB_INSERT_BATCH);
      const sql = `INSERT INTO \`${tableName}\` (${colsSql}) VALUES ${chunk.map(() => rowPh).join(', ')} ON DUPLICATE KEY UPDATE ${updateCols}`;
      await conn.query(sql, chunk.flat());
    }
    const [[afterRow]] = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${tableName}\``);
    await conn.commit();
    const inserted = Math.max(0, Number(afterRow?.cnt || 0) - Number(beforeRow?.cnt || 0));
    return { inserted, updated: Math.max(0, batchRows.length - inserted) };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally { conn.release(); }
}

async function syncPrinterLabelTable(tableName, options = {}) {
  const cfg = PRINTER_LABEL_CFG[tableName];
  if (!cfg) throw new Error(`Tabel printer label tidak dikenal: ${tableName}`);
  await ensurePrinterLabelTables();

  const token = await getProdAccessToken();
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: token });
  const sheets = google.sheets({ version: 'v4', auth });

  const colGRes = await sheets.spreadsheets.values.get({ spreadsheetId: cfg.sheetId, range: `'${cfg.tab}'!G:G` });
  const colGVals = colGRes.data.values || [];
  let lastDataRow = 1;
  for (let i = colGVals.length - 1; i >= 1; i--) {
    if (colGVals[i] && colGVals[i][0] && String(colGVals[i][0]).trim() !== '') {
      lastDataRow = i + 1;
      break;
    }
  }
  if (lastDataRow < 2) {
    return { table: tableName, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: 'Tidak ada data.', success: true };
  }

  const [maxRows] = await pool.query(`SELECT MAX(sheet_row) AS maxRow FROM \`${tableName}\``);
  const dbMaxRow = Number(maxRows?.[0]?.maxRow || 0);
  const startRow = (!options.forceFull && dbMaxRow > 10) ? Math.max(2, dbMaxRow - LOOKBACK_ROWS) : 2;

  let totalInserted = 0;
  let totalUpdated = 0;
  for (let r = startRow; r <= lastDataRow; r += CHUNK_READ_ROWS) {
    const rEnd = Math.min(lastDataRow, r + CHUNK_READ_ROWS - 1);
    const valRes = await sheets.spreadsheets.values.get({ spreadsheetId: cfg.sheetId, range: `'${cfg.tab}'!A${r}:O${rEnd}` });
    const rawRows = valRes.data.values || [];
    const mapped = [];
    for (let j = 0; j < rawRows.length; j++) {
      const m = mapRawRowToDb(rawRows[j], r + j);
      if (m) mapped.push(m);
    }
    const res = await upsertPrinterBatch(tableName, mapped);
    totalInserted += res.inserted;
    totalUpdated += res.updated;
  }
  if (dbMaxRow > lastDataRow) {
    await pool.execute(`DELETE FROM \`${tableName}\` WHERE sheet_row > ?`, [lastDataRow]);
  }

  if (!options.skipScan) {
    const { syncAndScanPrinterLabel } = require('./syncScannerBridge');
    await syncAndScanPrinterLabel(tableName, token);
  }

  return {
    table: tableName, label: cfg.label, pic: 'Produksi', tower: cfg.tower,
    imported: totalInserted, duplicates: totalUpdated,
    message: `Sinkronisasi ${cfg.label} berhasil (${totalInserted} baru, ${totalUpdated} diperbarui).`,
    success: true,
  };
}

async function syncPrinterLabelForProduksi(activeTower, allResults, sharedCtx = {}) {
  const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
  const list = [];
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '1') list.push('printer_label_t1');
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '2') list.push('printer_label_t2');
  let imported = 0, duplicates = 0;
  for (const tbl of list) {
    const cfg = PRINTER_LABEL_CFG[tbl];
    reportSyncTableStart(tbl, cfg.label, 'Produksi');
    try {
      if (sharedCtx.skipSheets?.has(cfg.sheetId)) {
        const [cnt] = await pool.query(`SELECT 1 FROM \`${tbl}\` LIMIT 1`).catch(() => [[]]);
        if (cnt.length > 0) {
          allResults.push({ table: tbl, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true });
          reportSyncTableDone(0, 0);
          continue;
        }
      }
      const r = await syncPrinterLabelTable(tbl, { forceFull: false });
      allResults.push(r);
      imported += r.imported || 0;
      duplicates += r.duplicates || 0;
      reportSyncTableDone(r.imported, r.duplicates);
    } catch (err) {
      allResults.push({ table: tbl, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: err.message, success: false });
      reportSyncTableDone(0, 0);
    }
  }
  return { imported, duplicates };
}

module.exports = { extractPrinterBatchNum, parseDmyToIsoDate, mapRawRowToDb, syncPrinterLabelTable, syncPrinterLabelForProduksi };
