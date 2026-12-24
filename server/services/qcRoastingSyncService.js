const { getQcAccessToken } = require('./qcGoogleAuthService');
const { DEFAULT_QC_ROASTING_SHEET_ID } = require('../config/sheetConfig');
const { QC_ROASTING_COLS } = require('../config/qcColumns');
const { ensureQcRoastingTables } = require('../db/migrations/createQcRoastingTables');
const { reconcileAndUpsertRows } = require('./specialSyncHelper');
const { canSkipByModifiedTime, saveSheetModifiedTime } = require('./sheetSyncCacheService');
const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
const { parseActiveTabRow } = require('../utils/qcRoastingParser');

const LIVE_SYNC_MIN_DATE = '2026-12-01';

const QC_ROASTING_CFG = {
  qc_roasting_probat: { tab: 'PROBAT', gid: '0', label: 'QC Analisa Roasting Probat', hasKeterangan: true },
  qc_roasting_scolari_1: { tab: 'SCL.1', gid: '261625234', label: 'QC Analisa Roasting Scolari 1', hasKeterangan: false },
  qc_roasting_scolari_2: { tab: 'SCL.2', gid: '1341865266', label: 'QC Analisa Roasting Scolari 2', hasKeterangan: false },
};

async function fetchQcRoastingTab(sheetId, tabName, token, signal) {
  const enc = encodeURIComponent(`'${tabName}'!A2:V`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${enc}`;
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal });
      if (res.ok) return (await res.json()).values || [];
      lastErr = new Error(`HTTP ${res.status} saat membaca sheet QC Roasting '${tabName}'`);
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  throw lastErr || new Error(`Gagal membaca Google Sheets QC Roasting '${tabName}'.`);
}

async function syncQcRoastingSingle(tableName, { customSheetId = null, force = false, signal, tokenOverride = null, skipCache = false } = {}) {
  const cfg = QC_ROASTING_CFG[tableName];
  if (!cfg) throw new Error(`Tabel QC Roasting tidak dikenal: ${tableName}`);
  const sheetId = customSheetId || DEFAULT_QC_ROASTING_SHEET_ID;
  await ensureQcRoastingTables();
  const token = tokenOverride || await getQcAccessToken();

  let driveCheck = { skip: false, modifiedTime: null };
  if (!skipCache) {
    driveCheck = await canSkipByModifiedTime(sheetId, [tableName], { isQc: true, force, signal, token });
    if (driveCheck.skip) {
      return {
        table: tableName, label: cfg.label, pic: 'QC', tower: 'Non-Tower',
        imported: 0, updated: 0, duplicates: 0, deleted: 0,
        message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true,
      };
    }
  }

  const rawRows = await fetchQcRoastingTab(sheetId, cfg.tab, token, signal);
  const ctx = { pDate: null, pSilo: null, pShift: null };
  const validRows = [], sheetNums = [];
  for (let i = 0; i < rawRows.length; i++) {
    const parsed = parseActiveTabRow(rawRows[i], cfg.hasKeterangan, ctx);
    if (parsed && parsed[1] >= LIVE_SYNC_MIN_DATE) {
      validRows.push(parsed);
      sheetNums.push(i + 2);
    }
  }

  const res = await reconcileAndUpsertRows(tableName, QC_ROASTING_COLS, validRows, sheetNums, {
    dateColName: 'tanggal',
    fullSheetSync: true,
    minDate: LIVE_SYNC_MIN_DATE,
  });

  if (!skipCache && driveCheck.modifiedTime) await saveSheetModifiedTime(sheetId, driveCheck.modifiedTime);
  const extra = res.deleted > 0 ? `, ${res.deleted} baris usang diselaraskan` : '';
  return {
    table: tableName, label: cfg.label, pic: 'QC', tower: 'Non-Tower',
    imported: res.inserted || 0, updated: res.updated || 0, duplicates: res.updated || 0, deleted: res.deleted || 0,
    message: `Sinkronisasi ${cfg.label} (Des+) berhasil: ${res.inserted} baru, ${res.updated} diperbarui${extra}.`,
    success: true,
  };
}

async function syncAllQcRoastingTables({ customSheetId = null, force = false, signal, isCancelled } = {}) {
  const sheetId = customSheetId || DEFAULT_QC_ROASTING_SHEET_ID;
  const tables = Object.keys(QC_ROASTING_CFG);
  await ensureQcRoastingTables();
  const token = await getQcAccessToken();

  const driveCheck = await canSkipByModifiedTime(sheetId, tables, { isQc: true, force, signal, token });
  if (driveCheck.skip) {
    const skipped = tables.map((tbl) => {
      reportSyncTableStart(tbl, QC_ROASTING_CFG[tbl].label, 'QC');
      reportSyncTableDone(0, 0);
      return {
        table: tbl, label: QC_ROASTING_CFG[tbl].label, pic: 'QC', tower: 'Non-Tower',
        imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true,
      };
    });
    return { results: skipped, imported: 0, duplicates: 0 };
  }

  const results = [];
  let imported = 0, duplicates = 0;
  for (const tbl of tables) {
    if (isCancelled?.()) break;
    reportSyncTableStart(tbl, QC_ROASTING_CFG[tbl].label, 'QC');
    try {
      const r = await syncQcRoastingSingle(tbl, { customSheetId: sheetId, force: true, signal, tokenOverride: token, skipCache: true });
      results.push(r);
      imported += r.imported || 0;
      duplicates += r.duplicates || 0;
      reportSyncTableDone(r.imported || 0, r.duplicates || 0);
    } catch (err) {
      if (isCancelled?.() || err?.name === 'AbortError') break;
      results.push({ table: tbl, label: QC_ROASTING_CFG[tbl].label, pic: 'QC', tower: 'Non-Tower', imported: 0, duplicates: 0, message: err.message, success: false });
      reportSyncTableDone(0, 0);
    }
  }
  if (!isCancelled?.() && results.length === tables.length && results.every((r) => r.success) && driveCheck.modifiedTime) {
    await saveSheetModifiedTime(sheetId, driveCheck.modifiedTime);
  }
  return { results, imported, duplicates };
}

module.exports = {
  LIVE_SYNC_MIN_DATE,
  QC_ROASTING_CFG,
  fetchQcRoastingTab,
  syncQcRoastingSingle,
  syncAllQcRoastingTables,
};
