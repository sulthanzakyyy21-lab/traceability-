const XLSX = require('xlsx');
const { DEFAULT_PROD_SHEETS, fetchProdSheetBuffer } = require('../config/sheetConfig');
const { TABLE_COLUMNS_MAP } = require('../config/columns');
const { excelValueToString } = require('../utils/excelDateHelper');
const { reconcileAndUpsertRows } = require('./specialSyncHelper');

const KEMAS_CFG = {
  pemakaian_kemasan_t1: { sheetId: DEFAULT_PROD_SHEETS.dryer_t1, tab: 'Laporan Pemakaian Kemasan -T1', label: 'Pemakaian Kemasan - Tower 1', tower: 'Tower 1' },
  pemakaian_kemasan_t2: { sheetId: DEFAULT_PROD_SHEETS.dryer_t2, tab: 'Laporan Pemakaian Kemasan -T2', label: 'Pemakaian Kemasan - Tower 2', tower: 'Tower 2' },
};

const normH = (v) => String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const cleanStr = (v) => { if (v === null || v === undefined) return null; const s = String(v).trim(); return (!s || s === '-' || s === 'null') ? null : s; };
const cleanInt = (v) => { if (v === null || v === undefined || v === '') return null; const n = parseInt(String(v).replace(/[^0-9-]/g, ''), 10); return isNaN(n) ? null : n; };
const cleanDec = (v) => { if (v === null || v === undefined || v === '') return null; const n = parseFloat(String(v).replace(',', '.').replace(/[^0-9.-]/g, '')); return isNaN(n) ? null : n; };

function resolveKemasCols(headerRow) {
  const h = headerRow.map(normH);
  const findFrom = (re, start = 0, end = h.length) => { for (let i = start; i < end; i++) if (re.test(h[i])) return i; return -1; };
  const supK = findFrom(/supplier.*karton|karton.*supplier/i);
  const supP = findFrom(/supplier.*plastik/i);
  const supKt = findFrom(/supplier.*kabel/i);
  const supPb = findFrom(/supplier.*plakban/i);
  return {
    stamp: findFrom(/^stamp$/), tanggal: findFrom(/^tanggal$/), waktu: findFrom(/^waktu$/),
    nama: findFrom(/^nama$/), shift: findFrom(/^shift$/), team: findFrom(/^team$/),
    penggunaan_box: findFrom(/penggunaan box/),
    karton_awal: findFrom(/karton awal/), karton_ambil: findFrom(/ker?ton ambil/),
    karton_pakai: findFrom(/karton pakai/), waste_karton: findFrom(/waste karton/), karton_akhir: findFrom(/karton akhir/),
    supplier_karton: supK, batch_karton: supK >= 0 ? findFrom(/no bac?th|no batch/, supK, supK + 4) : -1,
    plastik_awal: findFrom(/plastik inner awal/), plastik_ambil: findFrom(/plastik inner ambil/),
    plastik_pakai: findFrom(/plastik inner pakai/), waste_plastik: findFrom(/waste plastik/), plastik_akhir: findFrom(/plastik inner akhir/),
    supplier_plastik: supP, batch_plastik: supP >= 0 ? findFrom(/no bac?th|no batch/, supP, supP + 4) : -1,
    kabel_ties_pakai: findFrom(/kabel ties pakai/),
    supplier_kabel_ties: supKt, batch_kabel_ties: supKt >= 0 ? findFrom(/no bac?th|no batch/, supKt, supKt + 4) : -1,
    plakban_pakai: findFrom(/plakban\s*pakai/),
    supplier_plakban: supPb, batch_plakban: supPb >= 0 ? findFrom(/no bac?th|no batch/, supPb, supPb + 4) : -1,
    no_karton: findFrom(/^no karton$/),
  };
}

function excelSerialToIso(val, withTime = false) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 20000 || num > 80000) return null;
  const dt = new Date(Math.round((num - 25569) * 86400 * 1000));
  if (isNaN(dt.getTime())) return null;
  return withTime ? dt.toISOString().slice(0, 19).replace('T', ' ') : dt.toISOString().slice(0, 10);
}

function parseExcelDate(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return excelSerialToIso(val, false);
  const s = excelValueToString(val) || String(val).trim();
  const m = String(s).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function parseExcelTime(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && val >= 0 && val < 1) {
    const totalSec = Math.round(val * 86400);
    const h = String(Math.floor(totalSec / 3600) % 24).padStart(2, '0');
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }
  return cleanStr(val);
}

async function syncPemakaianKemasanTable(tableName, customSheetId = null, existingBuf = null) {
  const cfg = KEMAS_CFG[tableName];
  if (!cfg) throw new Error(`Tabel pemakaian kemasan tidak dikenal: ${tableName}`);
  const buf = existingBuf || await fetchProdSheetBuffer(customSheetId || cfg.sheetId);
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: false });
  const sheet = wb.Sheets[cfg.tab] || wb.Sheets[wb.SheetNames.find((s) => normH(s) === normH(cfg.tab))];
  if (!sheet) throw new Error(`Tab '${cfg.tab}' tidak ditemukan di spreadsheet.`);

  const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
  if (raw.length < 2) return { table: tableName, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: 'Tidak ada data.', success: true };

  const idx = resolveKemasCols(raw[0]);
  const cols = TABLE_COLUMNS_MAP[tableName];
  const validRows = [], sheetNums = [];

  for (let i = 1; i < raw.length; i++) {
    const r = raw[i] || [];
    const tgl = idx.tanggal >= 0 ? parseExcelDate(r[idx.tanggal]) : null;
    if (!tgl) continue;
    const val = (k, fn = cleanStr) => (idx[k] >= 0 ? fn(r[idx[k]]) : null);
    const stampRaw = idx.stamp >= 0 ? r[idx.stamp] : null;
    const stampStr = typeof stampRaw === 'number' ? excelSerialToIso(stampRaw, true) : cleanStr(stampRaw);
    validRows.push([
      stampStr, tgl, val('waktu', parseExcelTime), val('nama'), val('shift'), val('team'), val('penggunaan_box', cleanInt),
      val('karton_awal', cleanInt), val('karton_ambil', cleanInt), val('karton_pakai', cleanInt), val('waste_karton', cleanInt), val('karton_akhir', cleanInt), val('supplier_karton'), val('batch_karton'),
      val('plastik_awal', cleanInt), val('plastik_ambil', cleanInt), val('plastik_pakai', cleanInt), val('waste_plastik', cleanInt), val('plastik_akhir', cleanInt), val('supplier_plastik'), val('batch_plastik'),
      val('kabel_ties_pakai', cleanInt), val('supplier_kabel_ties'), val('batch_kabel_ties'), val('plakban_pakai', cleanDec), val('supplier_plakban'), val('batch_plakban'), val('no_karton'),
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

async function syncKemasanForProduksi(activeTower, allResults, sharedCtx = {}) {
  const { reportSyncTableStart, reportSyncTableDone } = require('./googleSheetScopeService');
  const list = [];
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '1') list.push('pemakaian_kemasan_t1');
  if (activeTower === 'all' || activeTower === 'both' || activeTower === '2') list.push('pemakaian_kemasan_t2');
  let imported = 0, duplicates = 0;
  for (const tbl of list) {
    const cfg = KEMAS_CFG[tbl];
    reportSyncTableStart(tbl, cfg.label, 'Produksi');
    try {
      if (sharedCtx.skipSheets?.has(cfg.sheetId)) {
        allResults.push({ table: tbl, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true });
        reportSyncTableDone(0, 0);
        continue;
      }
      const existingBuf = sharedCtx.buffers?.[cfg.sheetId] || null;
      const r = await syncPemakaianKemasanTable(tbl, null, existingBuf);
      allResults.push(r); imported += r.imported || 0; duplicates += r.duplicates || 0;
      reportSyncTableDone(r.imported, r.duplicates);
    } catch (err) {
      allResults.push({ table: tbl, label: cfg.label, pic: 'Produksi', tower: cfg.tower, imported: 0, duplicates: 0, message: err.message, success: false });
      reportSyncTableDone(0, 0);
    }
  }
  return { imported, duplicates };
}

module.exports = { KEMAS_CFG, syncPemakaianKemasanTable, syncKemasanForProduksi };
