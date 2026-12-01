const { excelValueToString } = require('./excelDateHelper');
const { parseNormalizedDate } = require('../services/scannerHelpers');

const DATE_INDICES = new Set([1, 15, 29]); // tanggal_produksi, tanggal_keluar, tanggal_best_before
const INT_INDICES = new Set([8, 13, 22, 25, 26, 27, 28, 32]); // qty in, no_urut, qty out, bulan/tahun, sisa_box
const DEC_INDICES = new Set([9, 23]); // berat_in_kg, berat_out_kg

function cleanInt(val, defaultVal = null) {
  if (val === null || val === undefined) return defaultVal;
  const s = String(val).trim();
  if (!s || s === '-' || s === 'null') return defaultVal;
  const n = parseInt(s.replace(/,/g, ''), 10);
  return isNaN(n) ? defaultVal : n;
}

function cleanDec(val, defaultVal = 0) {
  if (val === null || val === undefined) return defaultVal;
  const s = String(val).trim().replace(',', '.');
  if (!s || s === '-' || s === 'null') return defaultVal;
  const n = parseFloat(s);
  return isNaN(n) ? defaultVal : n;
}

function cleanDate(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s === '-' || s === 'null') return null;
  const normalized = excelValueToString(s) || s;
  const d = parseNormalizedDate(normalized);
  if (d) return d;
  const m = String(normalized).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/**
 * Sanitize one parsed row of fgw_distribusi before MySQL insert.
 * Indices match FGW_TABLE_COLUMNS_MAP.fgw_distribusi order.
 */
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
      const s = String(out[i]).trim();
      out[i] = s === '' ? null : s;
    }
  }
  out[5] = batch || null;
  out[24] = out[24] ? String(out[24]).trim().toUpperCase() : 'ADA';
  return out;
}

module.exports = { sanitizeFgwDistribusiRow };
