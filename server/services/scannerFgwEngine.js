const xlsx = require('xlsx');
const pool = require('../db');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { excelValueToString, findSheetAndColMapping } = require('../utils/inspectHelper');
const {
  MIN_SCAN_YEAR, isSpreadsheetFormulaError, parseNormalizedDate, extractYear,
  makeIssue, getTodayWibDateString,
} = require('./scannerHelpers');

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (!s || s === '-' || isSpreadsheetFormulaError(s)) return null;
  const n = parseFloat(s.replace(/\s+/g, '').replace(/,(?=\d{3}(?:\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function toIsoDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v.getTime())) return excelValueToString(v);
  const s = String(v).trim();
  if (!s || s === '-' || isSpreadsheetFormulaError(s)) return null;
  const norm = excelValueToString(s) || s;
  return parseNormalizedDate(norm) || (/^\d{4}-\d{2}-\d{2}/.test(norm) ? norm.slice(0, 10) : null);
}

function isEmpty(v) {
  return v === null || v === undefined || String(v).trim() === '' || String(v).trim() === '-';
}

function pushIssue(issues, item, sheetName, rowNo, sev, col, raw, reason, year) {
  issues.push(makeIssue(item, sheetName, rowNo, sev, col, raw == null ? null : String(raw).slice(0, 255), reason, null, year));
}

function scanFgwDistribusiRows(item, rows, sheetName, todayStr = getTodayWibDateString()) {
  const issues = [];
  let totalRowsScanned = 0;

  for (const r of rows) {
    const rowNo = r._rowNo || r.sheet_row || 1;
    const tglProd = toIsoDate(r.tanggal_produksi);
    const yr = tglProd ? parseInt(tglProd.slice(0, 4), 10) : extractYear(r.tanggal_produksi);
    if (yr && yr < MIN_SCAN_YEAR) continue;
    if (tglProd && tglProd >= todayStr) continue;

    const hasAny = !isEmpty(r.batch) || !isEmpty(r.nama_barang) || !isEmpty(r.asal_barang) || !isEmpty(r.tanggal_produksi);
    if (!hasAny) continue;
    totalRowsScanned++;

    for (const col of ['batch', 'nama_barang', 'no_sj', 'tujuan', 'stock', 'tanggal_produksi', 'tanggal_keluar']) {
      if (isSpreadsheetFormulaError(r[col])) {
        pushIssue(issues, item, sheetName, rowNo, 'error', col, r[col], `Formula Excel error (${r[col]}) pada kolom ${col}`, yr);
      }
    }
    if (!tglProd) pushIssue(issues, item, sheetName, rowNo, 'error', 'tanggal_produksi', r.tanggal_produksi, 'Tanggal produksi kosong atau format tanggal tidak valid', yr);
    if (isEmpty(r.batch)) pushIssue(issues, item, sheetName, rowNo, 'error', 'batch', r.batch, 'Nomor batch kosong', yr);
    if (isEmpty(r.nama_barang)) pushIssue(issues, item, sheetName, rowNo, 'error', 'nama_barang', r.nama_barang, 'Nama barang kosong', yr);

    const tglKeluar = toIsoDate(r.tanggal_keluar);
    const tglBb = toIsoDate(r.tanggal_best_before);
    if (tglProd && tglKeluar && tglKeluar < tglProd) {
      pushIssue(issues, item, sheetName, rowNo, 'error', 'tanggal_keluar', tglKeluar, `Tanggal keluar (${tglKeluar}) lebih awal dari tanggal produksi (${tglProd})`, yr);
    }
    if (tglProd && tglBb && tglBb <= tglProd) {
      pushIssue(issues, item, sheetName, rowNo, 'error', 'tanggal_best_before', tglBb, `Best before (${tglBb}) tidak lebih besar dari tanggal produksi (${tglProd})`, yr);
    }

    const qtyIn = toNum(r.jumlah_in_box);
    const qtyOut = toNum(r.jumlah_out_box);
    const sisa = toNum(r.sisa_box);
    if (qtyIn === null || qtyIn <= 0) pushIssue(issues, item, sheetName, rowNo, 'error', 'jumlah_in_box', r.jumlah_in_box, 'Jumlah masuk (IN box) kosong atau <= 0', yr);
    if (qtyIn !== null && qtyOut !== null && qtyOut > qtyIn) {
      pushIssue(issues, item, sheetName, rowNo, 'error', 'jumlah_out_box', qtyOut, `Jumlah keluar (${qtyOut}) melebihi jumlah masuk (${qtyIn})`, yr);
    }
    const st = String(r.stock || '').trim().toUpperCase();
    const isSplitBatchLine = qtyIn !== null && qtyOut !== null && qtyOut === qtyIn && sisa !== null && sisa > qtyIn && st === 'HABIS';
    if (sisa !== null && sisa < 0) pushIssue(issues, item, sheetName, rowNo, 'error', 'sisa_box', sisa, `Sisa box bernilai negatif (${sisa})`, yr);
    if (!isSplitBatchLine && qtyIn !== null && qtyOut !== null && sisa !== null && Math.abs(sisa - (qtyIn - qtyOut)) > 0.01) {
      pushIssue(issues, item, sheetName, rowNo, 'error', 'sisa_box', sisa, `Selisih saldo: sisa box (${sisa}) tidak sama dengan IN (${qtyIn}) - OUT (${qtyOut})`, yr);
    }
    if (qtyOut !== null && qtyOut > 0) {
      if (!tglKeluar) pushIssue(issues, item, sheetName, rowNo, 'error', 'tanggal_keluar', r.tanggal_keluar, 'Jumlah keluar > 0 tetapi tanggal keluar kosong', yr);
      if (isEmpty(r.no_sj)) pushIssue(issues, item, sheetName, rowNo, 'warning', 'no_sj', r.no_sj, 'Jumlah keluar > 0 tetapi No. Surat Jalan kosong', yr);
      if (isEmpty(r.tujuan)) pushIssue(issues, item, sheetName, rowNo, 'warning', 'tujuan', r.tujuan, 'Jumlah keluar > 0 tetapi tujuan pengiriman kosong', yr);
    }
    if (!isSplitBatchLine && st === 'HABIS' && sisa !== null && sisa > 0) {
      pushIssue(issues, item, sheetName, rowNo, 'warning', 'stock', r.stock, `Status stock HABIS tetapi sisa box masih ${sisa}`, yr);
    } else if (st === 'ADA' && (sisa === null || sisa <= 0)) {
      pushIssue(issues, item, sheetName, rowNo, 'warning', 'stock', r.stock, `Status stock ADA tetapi sisa box ${sisa ?? 0}`, yr);
    }
  }
  return { sheetName, totalRowsScanned, issues };
}

function scanFgwIncomingKemasRows(item, rows, sheetName, todayStr = getTodayWibDateString()) {
  const issues = [];
  let totalRowsScanned = 0;

  for (const r of rows) {
    const rowNo = r._rowNo || r.sheet_row || 1;
    const tglDatang = toIsoDate(r.tgl_kedatangan);
    const yr = tglDatang ? parseInt(tglDatang.slice(0, 4), 10) : extractYear(r.tgl_kedatangan);
    if (yr && yr < MIN_SCAN_YEAR) continue;
    if (tglDatang && tglDatang >= todayStr) continue;

    const hasAny = !isEmpty(r.tgl_kedatangan) || !isEmpty(r.nama_barang) || !isEmpty(r.suplier) || !isEmpty(r.no_batch);
    if (!hasAny) continue;
    totalRowsScanned++;

    for (const col of ['no_batch', 'nama_barang', 'suplier', 'no_surat_jalan', 'stock', 'tgl_kedatangan', 'tanggal_keluar']) {
      if (isSpreadsheetFormulaError(r[col])) {
        pushIssue(issues, item, sheetName, rowNo, 'error', col, r[col], `Formula Excel error (${r[col]}) pada kolom ${col}`, yr);
      }
    }
    if (!tglDatang) pushIssue(issues, item, sheetName, rowNo, 'error', 'tgl_kedatangan', r.tgl_kedatangan, 'Tanggal kedatangan kosong atau format tidak valid', yr);
    if (isEmpty(r.nama_barang)) pushIssue(issues, item, sheetName, rowNo, 'error', 'nama_barang', r.nama_barang, 'Nama bahan kemas kosong', yr);
    if (isEmpty(r.suplier)) pushIssue(issues, item, sheetName, rowNo, 'error', 'suplier', r.suplier, 'Nama supplier kosong', yr);
    if (isEmpty(r.no_batch)) pushIssue(issues, item, sheetName, rowNo, 'error', 'no_batch', r.no_batch, 'No. Batch bahan kemas kosong (memutus traceability ke Packing)', yr);
    if (isEmpty(r.no_surat_jalan)) pushIssue(issues, item, sheetName, rowNo, 'warning', 'no_surat_jalan', r.no_surat_jalan, 'No. Surat Jalan supplier kosong', yr);

    const tglKeluar = toIsoDate(r.tanggal_keluar);
    if (tglDatang && tglKeluar && tglKeluar < tglDatang) {
      pushIssue(issues, item, sheetName, rowNo, 'error', 'tanggal_keluar', tglKeluar, `Tanggal keluar (${tglKeluar}) lebih awal dari tanggal kedatangan (${tglDatang})`, yr);
    }
    const qtyIn = toNum(r.jumlah_barang);
    const qtyOut = toNum(r.jumlah_keluar);
    const sisa = toNum(r.sisa_saldo);
    if (qtyIn === null || qtyIn <= 0) pushIssue(issues, item, sheetName, rowNo, 'error', 'jumlah_barang', r.jumlah_barang, 'Jumlah barang datang kosong atau <= 0', yr);
    if (qtyIn !== null && qtyOut !== null && qtyOut > qtyIn) {
      pushIssue(issues, item, sheetName, rowNo, 'error', 'jumlah_keluar', qtyOut, `Jumlah keluar (${qtyOut}) melebihi jumlah datang (${qtyIn})`, yr);
    }
    if (sisa !== null && sisa < 0) pushIssue(issues, item, sheetName, rowNo, 'error', 'sisa_saldo', sisa, `Sisa saldo negatif (${sisa})`, yr);
    if (qtyIn !== null && qtyOut !== null && sisa !== null && Math.abs(sisa - (qtyIn - qtyOut)) > 0.01) {
      pushIssue(issues, item, sheetName, rowNo, 'error', 'sisa_saldo', sisa, `Selisih saldo: sisa (${sisa}) tidak sama dengan datang (${qtyIn}) - keluar (${qtyOut})`, yr);
    }
    if (qtyOut !== null && qtyOut > 0) {
      if (!tglKeluar) pushIssue(issues, item, sheetName, rowNo, 'error', 'tanggal_keluar', r.tanggal_keluar, 'Jumlah keluar > 0 tetapi tanggal keluar kosong', yr);
      if (isEmpty(r.no_bon_packing)) pushIssue(issues, item, sheetName, rowNo, 'warning', 'no_bon_packing', r.no_bon_packing, 'Jumlah keluar > 0 tetapi No. Bon Packing kosong', yr);
      if (isEmpty(r.tujuan)) pushIssue(issues, item, sheetName, rowNo, 'warning', 'tujuan', r.tujuan, 'Jumlah keluar > 0 tetapi tujuan kosong', yr);
    }
    const st = String(r.stock || '').trim().toUpperCase();
    if (st === 'HABIS' && sisa !== null && sisa > 0) {
      pushIssue(issues, item, sheetName, rowNo, 'warning', 'stock', r.stock, `Status stock HABIS tetapi sisa saldo masih ${sisa}`, yr);
    } else if (st === 'ADA' && (sisa === null || sisa <= 0)) {
      pushIssue(issues, item, sheetName, rowNo, 'warning', 'stock', r.stock, `Status stock ADA tetapi sisa saldo ${sisa ?? 0}`, yr);
    }
  }
  return { sheetName, totalRowsScanned, issues };
}

function scanFgwRows(item, rows, sheetName, todayStr = getTodayWibDateString()) {
  return item.key === 'fgw_incoming_kemas'
    ? scanFgwIncomingKemasRows(item, rows, sheetName, todayStr)
    : scanFgwDistribusiRows(item, rows, sheetName, todayStr);
}

function scanFgwFromWorkbook(item, workbook) {
  const columns = TABLE_COLUMNS_MAP[item.key] || [];
  const { sheet, headerRow, colMapping } = findSheetAndColMapping(workbook, item.key, columns, item.sheetName);
  if (!sheet || !sheet['!ref']) return { sheetName: item.sheetName || '-', totalRowsScanned: 0, issues: [] };
  const actualSheetName = workbook.SheetNames.find((n) => workbook.Sheets[n] === sheet) || item.sheetName || '-';
  const range = xlsx.utils.decode_range(sheet['!ref']);
  const rows = [];
  for (let R = headerRow + 1; R <= range.e.r; R++) {
    const obj = { _rowNo: R + 1 };
    for (let i = 0; i < columns.length; i++) {
      const fc = colMapping[i];
      const cell = (fc !== -1 && fc !== undefined) ? sheet[xlsx.utils.encode_cell({ r: R, c: fc })] : null;
      obj[columns[i]] = cell ? (cell.t === 'e' ? (cell.w || String(cell.v || '#ERROR!')) : (cell.v instanceof Date ? cell.v : (cell.w ?? cell.v ?? null))) : null;
    }
    rows.push(obj);
  }
  return scanFgwRows(item, rows, actualSheetName);
}

async function scanFgwFromDatabase(item) {
  const dateCol = item.key === 'fgw_incoming_kemas' ? 'tgl_kedatangan' : 'tanggal_produksi';
  const [rows] = await pool.query(
    `SELECT * FROM \`${item.key}\` WHERE \`${dateCol}\` IS NULL OR \`${dateCol}\` >= ? ORDER BY COALESCE(sheet_row, id) ASC`,
    [`${MIN_SCAN_YEAR}-01-01`]
  );
  return scanFgwRows(item, rows, item.sheetName || '-');
}

module.exports = { scanFgwRows, scanFgwFromWorkbook, scanFgwFromDatabase };
