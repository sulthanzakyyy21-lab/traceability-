const { getProdAccessToken } = require('./prodGoogleAuthService');
const { parseDate, parseTime, parseDateTime, parseNum, cleanStr } = require('./roastingDataMapper');
const { reconcileAndUpsertRows } = require('./specialSyncHelper');

const SPREADSHEET_ID = '1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE';

function parseIntSafe(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string' && val.startsWith('=')) return null;
  const n = parseInt(String(val).replace(/[^0-9-]/g, ''), 10);
  return isNaN(n) ? null : n;
}

function parseMoisture(val) {
  const n = parseNum(val);
  if (n === null || n < 0) return null;
  if (n > 100) return n <= 200 ? +(n / 10).toFixed(2) : null;
  return n;
}

function parseBatchCount(val, saldoOut) {
  if (val === null || val === undefined || val === '') return saldoOut > 0 ? Math.round(saldoOut / 500) : null;
  if (typeof val === 'number') return (val >= 0 && val <= 1000) ? Math.round(val) : null;
  const s = String(val).trim();
  if (s.startsWith('=')) return saldoOut > 0 ? Math.round(saldoOut / 500) : null;
  const n = parseInt(s.replace(/[^0-9-]/g, ''), 10);
  if (!isNaN(n) && n >= 0 && n <= 1000) return n;
  return saldoOut > 0 ? Math.round(saldoOut / 500) : null;
}

async function fetchWithRetry(url, token, retries = 3) {
  let lastErr = null;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) return (await res.json()).values || [];
      lastErr = new Error(`HTTP ${res.status} saat membaca spreadsheet UPBM`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  throw lastErr || new Error(`Gagal membaca Google Sheets UPBM setelah ${retries} percobaan.`);
}

const KM_COLS = [
  'shift', 'team', 'silo_cell', 'tanggal_inload', 'jenis_kopi', 'tanggal_kedatangan',
  'quality', 'moist_kopi_mentah', 'saldo_in_netto', 'tanggal_awal_pakai',
  'tanggal_akhir_pakai', 'saldo_out', 'timbang_manual', 'susut_silocell', 'jumlah_batch', 'keterangan',
];
const SILO_COLS = [
  'stamp_waktu', 'tanggal_inload', 'shift', 'team', 'jenis_kopi', 'no_palet',
  'jam_mulai', 'jam_selesai', 'jumlah_karung', 'silo_cell', 'jenis_karung',
  'moisture', 'berat_karung', 'saldo_in', 'keterangan',
];

async function syncDataKopiMentah(token) {
  const range = encodeURIComponent("'Cheklist Data Kopi Mentah'!A2:P");
  const rows = await fetchWithRetry(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueRenderOption=FORMULA`, token);
  if (!rows || rows.length === 0) return { inserted: 0, updated: 0, deleted: 0, total: 0 };

  const validRows = [], sheetNums = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const sc = parseIntSafe(r[2]);
    const ti = parseDate(r[3]);
    const jk = cleanStr(r[4]);
    if (!sc || !ti || !jk) continue;
    const sin = parseNum(r[8]), sout = parseNum(r[11]), tm = parseNum(r[12]);
    let susut = parseNum(r[13]);
    if (susut === null && sin !== null && (sout !== null || tm !== null)) susut = (sout || 0) + (tm || 0) - sin;
    validRows.push([
      cleanStr(r[0]), cleanStr(r[1]), sc, ti, jk, parseDate(r[5]), cleanStr(r[6]), parseMoisture(r[7]), sin,
      parseDate(r[9]), parseDate(r[10]), sout, tm, susut, parseBatchCount(r[14], sout), cleanStr(r[15]),
    ]);
    sheetNums.push(i + 2);
  }

  return reconcileAndUpsertRows('upbm_data_kopi_mentah', KM_COLS, validRows, sheetNums, {
    keyCols: ['silo_cell', 'tanggal_inload', 'jenis_kopi', 'saldo_in_netto'],
    dateColName: 'tanggal_inload',
    fullSheetSync: true,
  });
}

async function syncPengisianSilo(token) {
  const range = encodeURIComponent("'Checklist Laporan Pengisian Silo'!A2:O");
  const rows = await fetchWithRetry(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueRenderOption=FORMULA`, token);
  if (!rows || rows.length === 0) return { inserted: 0, updated: 0, deleted: 0, total: 0 };

  const validRows = [], sheetNums = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const ti = parseDate(r[1]), np = cleanStr(r[5]), sc = parseIntSafe(r[9]), jm = parseTime(r[6]) || '00:00:00';
    if (!ti || !np || !sc) continue;
    const stamp = parseDateTime(r[0]) || `${ti} ${jm}`;
    validRows.push([
      stamp, ti, cleanStr(r[2]), cleanStr(r[3]), cleanStr(r[4]), np, jm, parseTime(r[7]),
      parseIntSafe(r[8]), sc, cleanStr(r[10]), parseMoisture(r[11]), parseNum(r[12]), parseNum(r[13]), cleanStr(r[14]),
    ]);
    sheetNums.push(i + 2);
  }

  return reconcileAndUpsertRows('upbm_pengisian_silo', SILO_COLS, validRows, sheetNums, {
    keyCols: ['tanggal_inload', 'no_palet', 'silo_cell', 'jam_mulai'],
    dateColName: 'tanggal_inload',
    fullSheetSync: true,
  });
}

async function syncAllUpbm() {
  const token = await getProdAccessToken();
  const dk = await syncDataKopiMentah(token);
  const ps = await syncPengisianSilo(token);
  return { success: true, countDataKopiMentah: dk.inserted, countPengisianSilo: ps.inserted, details: { dk, ps } };
}

module.exports = { syncAllUpbm, syncDataKopiMentah, syncPengisianSilo };
