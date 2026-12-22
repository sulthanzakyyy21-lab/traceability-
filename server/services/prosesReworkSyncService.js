const XLSX = require('xlsx');
const { DEFAULT_PROD_SHEETS, fetchProdSheetBuffer } = require('../config/sheetConfig');
const { TABLE_COLUMNS_MAP } = require('../config/columns');
const { excelValueToString } = require('../utils/excelDateHelper');
const { reconcileAndUpsertRows } = require('./specialSyncHelper');

const REWORK_CFG = {
  proses_rework_t1: { sheetId: DEFAULT_PROD_SHEETS.dryer_t1, tab: 'Checklist Proses Rework - T1', label: 'Proses Rework - Tower 1', tower: 'Tower 1' },
  proses_rework_t2: { sheetId: DEFAULT_PROD_SHEETS.dryer_t2, tab: 'Checklist Proses Rework - T2', label: 'Proses Rework - Tower 2', tower: 'Tower 2' },
};

const normH = (v) => String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const cleanStr = (v) => { if (v === null || v === undefined) return null; const s = String(v).trim(); return (!s || s === '-' || s === 'null' || s.startsWith('#')) ? null : s; };
const cleanDec = (v) => { if (v === null || v === undefined || v === '') return null; const n = parseFloat(String(v).replace(',', '.').replace(/[^0-9.-]/g, '')); return isNaN(n) ? null : n; };

function serialToIso(val, withTime = false) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 20000 || num > 80000) return null;
  const dt = new Date(Math.round((num - 25569) * 86400 * 1000));
  if (isNaN(dt.getTime())) return null;
  return withTime ? dt.toISOString().slice(0, 19).replace('T', ' ') : dt.toISOString().slice(0, 10);
}

function parseDateVal(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return serialToIso(val, false);
  const s = excelValueToString(val) || String(val).trim();
  const m = String(s).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function parseTimeVal(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    const frac = val - Math.floor(val);
    if (frac >= 0 && frac < 1) {
      const totalSec = Math.round(frac * 86400);
      const h = String(Math.floor(totalSec / 3600) % 24).padStart(2, '0');
      const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
      const s = String(totalSec % 60).padStart(2, '0');
      return `${h}:${m}:${s}`;
    }
  }
  const str = cleanStr(val);
  if (!str) return null;
  const tm = str.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
  return tm ? tm[1] : str;
}

function resolveReworkCols(headerRow) {
  const h = headerRow.map(normH);
  const find = (re) => h.findIndex((x) => re.test(x));
  const kartonCols = [];
  h.forEach((x, i) => { if (/^no karton ke/i.test(x)) kartonCols.push(i); });
  return {
    stamp: find(/^stamp$/), tanggal: find(/^tanggal$/), waktu: find(/^waktu$/),
    nama: find(/^nama$/), shift: find(/^shift$/), team: find(/^team$/),
    batch: find(/^batch$/), mode: find(/^mode$/), produk: find(/^produk$/),
    formula: find(/^formula$/), make_up_ke: find(/^make up ke/),
    kartonCols,
    total_penimbangan: find(/total penimbangan bahan rework/),
    start_proses: find(/waktu start filling air pertama|klik start proses/),
    stop_proses: find(/waktu stop transfer produk rework|waktu transfer produk ke final/),
    jumlah_masakan: find(/jumlah total masakan rework|jumlah berat rework tank c01 akhir/),
    transfer_ke: find(/transfer produk rework ke tank system|transfer produk ke final tank/),
  };
}

async function syncProsesReworkTable(tableName, customSheetId = null, existingBuf = null) {
  const cfg = REWORK_CFG[tableName];
  if (!cfg) throw new Error(`Tabel proses rework tidak dikenal: ${tableName}`);
  const buf = existingBuf || await fetchProdSheetBuffer(customSheetId || cfg.sheetId);
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: false });
  const sheet = wb.Sheets[cfg.tab] || wb.Sheets[wb.SheetNames.find((s) => normH(s) === normH(cfg.tab))];
  if (!sheet) throw new Error(`Tab '${cfg.tab}' tidak ditemukan di spreadsheet.`);

  const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
  if (raw.length < 2) return { table: tableName, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: 'Tidak ada data.', success: true };

  const idx = resolveReworkCols(raw[0]);
  const cols = TABLE_COLUMNS_MAP[tableName];
  const validRows = [], sheetNums = [];

  for (let i = 1; i < raw.length; i++) {
    const r = raw[i] || [];
    const tgl = idx.tanggal >= 0 ? parseDateVal(r[idx.tanggal]) : null;
    const batch = idx.batch >= 0 ? cleanStr(r[idx.batch]) : null;
    if (!tgl || !batch) continue;
    const val = (k, fn = cleanStr) => (idx[k] >= 0 ? fn(r[idx[k]]) : null);
    const kartons = idx.kartonCols.map((c) => r[c]).map((v) => String(v == null ? '' : v).trim()).filter((v) => v && v !== '0' && v !== '-');
    const stampRaw = idx.stamp >= 0 ? r[idx.stamp] : null;
    const stampStr = typeof stampRaw === 'number' ? serialToIso(stampRaw, true) : cleanStr(stampRaw);
    validRows.push([
      stampStr, tgl, val('waktu', parseTimeVal), val('nama'), val('shift'), val('team'),
      batch, val('mode'), val('produk'), val('formula'), val('make_up_ke'),
      kartons.length ? kartons.join(', ') : null, val('total_penimbangan', cleanDec),
      val('start_proses', parseTimeVal), val('stop_proses', parseTimeVal),
      val('jumlah_masakan'), val('transfer_ke'),
    ]);
    sheetNums.push(i + 1);
  }

  const res = await reconcileAndUpsertRows(tableName, cols, validRows, sheetNums, { dateColName: 'tanggal', fullSheetSync: true });
  return {
    table: tableName, label: cfg.label, pic: 'Produksi', tower: cfg.tower,
    imported: res.inserted || 0, duplicates: res.updated || 0,
    message: `Berhasil sinkronisasi ${tableName}: ${res.inserted} baru, ${res.updated} diperbarui${res.deleted ? `, ${res.deleted} usang diselaraskan` : ''}.`,
    success: true,
  };
}

async function syncReworkForProduksi(activeTower, allResults, sharedCtx = {}) {
  const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
  const list = [];
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '1') list.push('proses_rework_t1');
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '2') list.push('proses_rework_t2');
  let imported = 0, duplicates = 0;
  for (const tbl of list) {
    const cfg = REWORK_CFG[tbl];
    reportSyncTableStart(tbl, cfg.label, 'Produksi');
    try {
      if (sharedCtx.skipSheets?.has(cfg.sheetId)) {
        allResults.push({ table: tbl, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true });
        reportSyncTableDone(0, 0);
        continue;
      }
      const existingBuf = sharedCtx.buffers?.[cfg.sheetId] || null;
      const r = await syncProsesReworkTable(tbl, null, existingBuf);
      allResults.push(r); imported += r.imported || 0; duplicates += r.duplicates || 0;
      reportSyncTableDone(r.imported, r.duplicates);
    } catch (err) {
      allResults.push({ table: tbl, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: err.message, success: false });
      reportSyncTableDone(0, 0);
    }
  }
  return { imported, duplicates };
}

module.exports = { REWORK_CFG, syncProsesReworkTable, syncReworkForProduksi };
