const { excelValueToString } = require('./excelDateHelper');

const QC_ROASTING_TABLE_SET = new Set(['qc_roasting_probat', 'qc_roasting_scolari_1', 'qc_roasting_scolari_2']);
const FORMULA_ERR_RE = /^#(REF|N\/A|VALUE|NAME|DIV\/0|NUM|NULL|ERROR)[!?]?$/i;

const isQcRoastingTable = (name) => QC_ROASTING_TABLE_SET.has(name);

function cleanStr(val, max = 100) {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/\s+/g, ' ').trim();
  if (!s || s === '-' || s.toLowerCase() === 'null' || FORMULA_ERR_RE.test(s)) return null;
  return max && s.length > max ? s.slice(0, max) : s;
}

function parseRoastQcDate(val) {
  if (val === null || val === undefined || val === '') return null;
  const raw = val instanceof Date ? excelValueToString(val) : cleanStr(val, 40);
  if (!raw) return null;
  const iso = String(raw).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const y = parseInt(iso[1], 10);
    return y >= 2000 && y <= 2099 ? `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}` : null;
  }
  const dmy = String(raw).match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (!dmy) return null;
  let y = parseInt(dmy[3], 10);
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2099) return null;
  const p1 = parseInt(dmy[1], 10), p2 = parseInt(dmy[2], 10);
  const isMmDd = p1 <= 12 && p2 > 12;
  const day = isMmDd ? p2 : p1, mon = isMmDd ? p1 : p2;
  if (mon < 1 || mon > 12 || day < 1 || day > 31) return null;
  return `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseIntSafe(val) {
  const s = cleanStr(val, 30);
  if (!s) return null;
  const n = parseInt(s.replace(/[^0-9-]/g, ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseDec(val, maxDec = 3) {
  const s = cleanStr(val, 40);
  if (!s) return null;
  const cleaned = s.replace(/%/g, '').replace(/\s+/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? Number(n.toFixed(maxDec)) : null;
}

function normForeignMatter(val) {
  const s = cleanStr(val, 30);
  if (!s) return null;
  if (s === '√' || s === '✓' || s === '✔' || s === 'âˆš' || s.toLowerCase() === 'v') return 'OK';
  return s.toUpperCase() === 'OK' ? 'OK' : s;
}

function sanitizeQcRoastingRow(rowVals, ctx = null) {
  if (!Array.isArray(rowVals)) return null;
  let tgl = parseRoastQcDate(rowVals[1]);
  let silo = parseIntSafe(rowVals[2]);
  let shift = cleanStr(rowVals[3], 20);
  const batch = parseIntSafe(rowVals[5]);
  const produk = cleanStr(rowVals[7], 60);
  const colQc = parseDec(rowVals[9], 2);
  const ka = parseDec(rowVals[10], 2);
  const ph = parseDec(rowVals[11], 3);
  const brix = parseDec(rowVals[12], 2);
  const wangi = parseDec(rowVals[13], 2);

  const hasAnalysis = Boolean(produk || colQc !== null || ka !== null || ph !== null || brix !== null || wangi !== null);
  if (!hasAnalysis && batch === null) return null;

  if (tgl) {
    if (ctx) { ctx.pDate = tgl; if (silo !== null) ctx.pSilo = silo; if (shift) ctx.pShift = shift; }
  } else if (ctx?.pDate && hasAnalysis) {
    tgl = ctx.pDate;
  }
  if (silo !== null) {
    if (ctx) ctx.pSilo = silo;
  } else if (ctx?.pSilo != null && hasAnalysis) {
    silo = ctx.pSilo;
  }
  if (!shift && ctx?.pShift && hasAnalysis) shift = ctx.pShift;

  if (!tgl || silo === null || !hasAnalysis) return null;

  return [
    cleanStr(rowVals[0], 60), tgl, silo, shift, cleanStr(rowVals[4], 80), batch,
    normForeignMatter(rowVals[6]), produk,
    parseDec(rowVals[8], 2), colQc, ka, ph, brix,
    wangi, parseDec(rowVals[14], 2), parseDec(rowVals[15], 2), parseDec(rowVals[16], 2), parseDec(rowVals[17], 2),
    cleanStr(rowVals[18], 30), cleanStr(rowVals[19], 40), cleanStr(rowVals[20], 1000), cleanStr(rowVals[21], 100),
  ];
}

function parseActiveTabRow(r, hasKeterangan, ctx) {
  if (!Array.isArray(r) || r.length === 0) return null;
  const arr = hasKeterangan
    ? [r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[11], r[12], r[13], r[14], r[15], r[16], r[17], r[18], r[19], r[20], r[21]]
    : [r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[11], r[12], r[13], r[14], r[15], r[16], r[17], r[18], r[19], null, r[20]];
  return sanitizeQcRoastingRow(arr, ctx);
}

module.exports = {
  isQcRoastingTable,
  parseRoastQcDate,
  normForeignMatter,
  sanitizeQcRoastingRow,
  parseActiveTabRow,
};
