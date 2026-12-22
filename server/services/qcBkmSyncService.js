const { getQcAccessToken } = require('./qcGoogleAuthService');
const { DEFAULT_QC_BKM_SHEET_ID } = require('../config/sheetConfig');
const { QC_BKM_COLS } = require('../config/qcColumns');
const { ensureQcBkmTable } = require('../db/migrations/createQcBkmTable');
const { reconcileAndUpsertRows } = require('./specialSyncHelper');
const { canSkipByModifiedTime, saveSheetModifiedTime } = require('./sheetSyncCacheService');

const FORMULA_ERR_RE = /^#(REF|N\/A|VALUE|NAME|DIV\/0|NUM|NULL|ERROR)[!?]?$/i;
const TAB_NAME = 'BKM';

function cleanStr(val, max = 150) {
  if (val === null || val === undefined) return null;
  const s = String(val).replace(/\s+/g, ' ').trim();
  if (!s || s === '-' || s.toLowerCase() === 'null' || FORMULA_ERR_RE.test(s)) return null;
  return max && s.length > max ? s.slice(0, max) : s;
}

function parseDmyDate(val) {
  const s = cleanStr(val, 40);
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const y = parseInt(iso[1], 10);
    return y >= 2000 && y <= 2099 ? `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}` : null;
  }
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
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

function parseDec(val) {
  const s = cleanStr(val, 40);
  if (!s) return null;
  const cleaned = s.replace(/%/g, '').replace(/\s+/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

function parseIntSafe(val) {
  const s = cleanStr(val, 30);
  if (!s) return null;
  const n = parseInt(s.replace(/[^0-9-]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

function parsePctStr(val) {
  const s = cleanStr(val, 30);
  if (!s) return null;
  const n = parseDec(s);
  return n !== null ? `${n}%` : s;
}

function parseQcBkmRow(r) {
  if (!Array.isArray(r) || r.length === 0) return null;
  const noKed = cleanStr(r[0], 60);
  const tgl = parseDmyDate(r[3]);
  const noPol = cleanStr(r[4], 40);
  const supplier = cleanStr(r[5], 150);
  const jenis = cleanStr(r[6], 50);
  const status = cleanStr(r[38], 60);
  if (!noKed && !(tgl && noPol)) return null;
  if (!tgl && !noPol && !jenis && !status) return null;

  return [
    noKed, cleanStr(r[1], 20), cleanStr(r[2], 20), tgl, noPol, supplier, jenis,
    parseIntSafe(r[7]), parseDec(r[8]),
    cleanStr(r[9], 60), cleanStr(r[10], 60), cleanStr(r[11], 60),
    parseDec(r[12]), parseDec(r[13]), parseDec(r[14]), parseDec(r[15]),
    parsePctStr(r[16]), parsePctStr(r[17]),
    parseDec(r[18]), parseDec(r[19]), parseDec(r[20]), parseDec(r[21]), parseDec(r[22]),
    parseDec(r[23]), parseDec(r[24]), parseDec(r[25]), parseDec(r[26]), parseDec(r[27]),
    parseDec(r[28]), parseDec(r[29]), parseDec(r[30]), parseDec(r[31]), parseDec(r[32]),
    parseDec(r[33]), parseDec(r[34]), parseDec(r[35]), parseDec(r[36]), parseDec(r[37]),
    status, cleanStr(r[39], 1000),
  ];
}

async function fetchBkmValues(sheetId, token, signal) {
  const enc = encodeURIComponent(`'${TAB_NAME}'!A2:AN`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${enc}`;
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal });
      if (res.ok) return (await res.json()).values || [];
      lastErr = new Error(`HTTP ${res.status} saat membaca sheet QC BKM`);
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  throw lastErr || new Error('Gagal membaca Google Sheets QC BKM.');
}

async function syncQcBkmTable({ customSheetId = null, force = false, signal } = {}) {
  const sheetId = customSheetId || DEFAULT_QC_BKM_SHEET_ID;
  await ensureQcBkmTable();
  const token = await getQcAccessToken();

  const driveCheck = await canSkipByModifiedTime(sheetId, ['qc_bkm'], { isQc: true, force, signal, token });
  if (driveCheck.skip) {
    return {
      table: 'qc_bkm', label: 'QC Analisa Biji Kopi Mentah (BKM)', pic: 'QC', tower: 'Non-Tower',
      imported: 0, duplicates: 0, message: 'Data spreadsheet mutakhir (tidak ada perubahan).', success: true,
    };
  }

  const rawRows = await fetchBkmValues(sheetId, token, signal);
  const validRows = [], sheetNums = [];
  for (let i = 0; i < rawRows.length; i++) {
    const parsed = parseQcBkmRow(rawRows[i]);
    if (parsed) { validRows.push(parsed); sheetNums.push(i + 2); }
  }

  const res = await reconcileAndUpsertRows('qc_bkm', QC_BKM_COLS, validRows, sheetNums, {
    dateColName: 'tanggal', fullSheetSync: true,
  });

  if (driveCheck.modifiedTime) await saveSheetModifiedTime(sheetId, driveCheck.modifiedTime);
  const extra = res.deleted > 0 ? `, ${res.deleted} baris usang diselaraskan` : '';
  return {
    table: 'qc_bkm', label: 'QC Analisa Biji Kopi Mentah (BKM)', pic: 'QC', tower: 'Non-Tower',
    imported: res.inserted || 0, updated: res.updated || 0, duplicates: res.updated || 0, deleted: res.deleted || 0,
    message: `Sinkronisasi QC BKM berhasil: ${res.inserted} baru, ${res.updated} diperbarui${extra}.`,
    success: true,
  };
}

module.exports = { parseQcBkmRow, parseDmyDate, fetchBkmValues, syncQcBkmTable };
