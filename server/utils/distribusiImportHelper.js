const { excelValueToString } = require('./excelDateHelper');
const { parseNormalizedDate, isSpreadsheetFormulaError } = require('../services/scannerHelpers');

const DATE_INDICES = new Set([1, 15, 29]); // tanggal_produksi, tanggal_keluar, tanggal_best_before
const INT_INDICES = new Set([8, 13, 22, 25, 26, 27, 28, 32]); // qty in, no_urut, qty out, bulan/tahun, sisa_box
const DEC_INDICES = new Set([9, 23]); // berat_in_kg, berat_out_kg

const KEMAS_DATE_INDICES = new Set([0, 11]); // tgl_kedatangan, tanggal_keluar
const KEMAS_DEC_INDICES = new Set([9, 14, 15]); // jumlah_barang, jumlah_keluar, sisa_saldo
const KEMAS_VARCHAR_LIMITS = {
  1: 100, 2: 50, 3: 100, 4: 100, 5: 150, 6: 120, 7: 60, 8: 60,
  10: 40, 12: 100, 13: 100, 16: 40, 17: 30, 18: 20, 19: 20, 20: 30,
};

function cleanInt(val, defaultVal = null) {
  if (val === null || val === undefined) return defaultVal;
  const s = String(val).trim();
  if (!s || s === '-' || s === 'null' || isSpreadsheetFormulaError(s)) return defaultVal;
  const n = parseInt(s.replace(/,/g, ''), 10);
  return isNaN(n) ? defaultVal : n;
}

function cleanDec(val, defaultVal = 0) {
  if (val === null || val === undefined) return defaultVal;
  const s = String(val).trim();
  if (!s || s === '-' || s === 'null' || isSpreadsheetFormulaError(s)) return defaultVal;
  const cleaned = s.replace(/\s+/g, '').replace(/,(?=\d{3}(?:\D|$))/g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) || !Number.isFinite(n) ? defaultVal : n;
}

function cleanDate(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s === '-' || s === 'null' || isSpreadsheetFormulaError(s)) return null;
  const normalized = excelValueToString(s) || s;
  const d = parseNormalizedDate(normalized);
  if (d) return d;
  const m = String(normalized).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function clampStr(val, maxLen) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || isSpreadsheetFormulaError(s)) return null;
  return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
}

function sanitizeFgwDistribusiRow(rowVals) {
  if (!Array.isArray(rowVals)) return null;
  const batch = rowVals[5] ? String(rowVals[5]).trim().toUpperCase() : '';
  const asal = rowVals[0] ? String(rowVals[0]).trim() : '';
  const nama = rowVals[2] ? String(rowVals[2]).trim() : '';
  if (!batch && !asal && !nama) return null;

  const out = [...rowVals];
  for (let i = 0; i < out.length; i++) {
    if (DATE_INDICES.has(i)) {
      out[i] = cleanDate(out[i]);
    } else if (INT_INDICES.has(i)) {
      const defZero = i === 8 || i === 22 || i === 32 ? 0 : null;
      out[i] = cleanInt(out[i], defZero);
    } else if (DEC_INDICES.has(i)) {
      out[i] = cleanDec(out[i], 0);
    } else if (out[i] !== null && out[i] !== undefined) {
      out[i] = clampStr(out[i], 255);
    }
  }
  out[5] = batch && !isSpreadsheetFormulaError(batch) ? batch.slice(0, 120) : null;
  out[24] = out[24] ? String(out[24]).trim().toUpperCase().slice(0, 50) : 'ADA';
  return out;
}

function sanitizeFgwIncomingKemasRow(rowVals) {
  if (!Array.isArray(rowVals)) return null;
  const tgl = cleanDate(rowVals[0]);
  const nama = clampStr(rowVals[1], 100);
  const suplier = clampStr(rowVals[5], 150);
  const batch = clampStr(rowVals[6], 120);
  if (!tgl && !nama && !suplier && !batch) return null;

  const out = [...rowVals];
  for (let i = 0; i < out.length; i++) {
    if (KEMAS_DATE_INDICES.has(i)) {
      out[i] = cleanDate(out[i]);
    } else if (KEMAS_DEC_INDICES.has(i)) {
      out[i] = cleanDec(out[i], null);
    } else {
      out[i] = clampStr(out[i], KEMAS_VARCHAR_LIMITS[i] || 0);
    }
  }
  if (out[16]) out[16] = out[16].toUpperCase();
  return out;
}

module.exports = { sanitizeFgwDistribusiRow, sanitizeFgwIncomingKemasRow };
