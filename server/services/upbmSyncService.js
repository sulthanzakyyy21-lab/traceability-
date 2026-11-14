const pool = require('../db');
const { getProdAccessToken } = require('./prodGoogleAuthService');
const { parseDate, parseTime, parseDateTime, parseNum, cleanStr } = require('./roastingDataMapper');

const SPREADSHEET_ID = '1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE';
const CHUNK_SIZE = 500;

function parseIntSafe(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string' && val.startsWith('=')) return null;
  const n = parseInt(String(val).replace(/[^0-9-]/g, ''), 10);
  return isNaN(n) ? null : n;
}

function parseMoisture(val) {
  const n = parseNum(val);
  if (n === null) return null;
  if (n > 100) {
    if (n <= 200) return +(n / 10).toFixed(2);
    return null;
  }
  if (n < 0) return null;
  return n;
}

function parseBatchCount(val, saldoOut) {
  if (val === null || val === undefined || val === '') {
    return saldoOut && saldoOut > 0 ? Math.round(saldoOut / 500) : null;
  }
  if (typeof val === 'number') {
    return (val >= 0 && val <= 1000) ? Math.round(val) : null;
  }
  const s = String(val).trim();
  if (s.startsWith('=')) {
    return saldoOut && saldoOut > 0 ? Math.round(saldoOut / 500) : null;
  }
  const n = parseInt(s.replace(/[^0-9-]/g, ''), 10);
  if (!isNaN(n) && n >= 0 && n <= 1000) return n;
  return saldoOut && saldoOut > 0 ? Math.round(saldoOut / 500) : null;
}

async function fetchWithRetry(url, token, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        const j = await res.json();
        return j.values || [];
      }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
  return [];
}

async function syncDataKopiMentah(token) {
  const range = encodeURIComponent("'Cheklist Data Kopi Mentah'!A2:P");
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueRenderOption=FORMULA`;
  const rows = await fetchWithRetry(url, token);
  if (!rows || rows.length === 0) return { inserted: 0, updated: 0, total: 0 };

  const validRows = [];
  for (const r of rows) {
    const sc = parseIntSafe(r[2]);
    const ti = parseDate(r[3]);
    const jk = cleanStr(r[4]);
    if (!sc || !ti || !jk) continue;
    const sin = parseNum(r[8]);
    const sout = parseNum(r[11]);
    const tm = parseNum(r[12]);
    let susut = parseNum(r[13]);
    if (susut === null && sin !== null && (sout !== null || tm !== null)) {
      susut = (sout || 0) + (tm || 0) - sin;
    }
    const jb = parseBatchCount(r[14], sout);
    validRows.push([
      cleanStr(r[0]), cleanStr(r[1]), sc, ti, jk,
      parseDate(r[5]), cleanStr(r[6]), parseMoisture(r[7]), sin,
      parseDate(r[9]), parseDate(r[10]), sout, tm,
      susut, jb, cleanStr(r[15])
    ]);
  }

  const cols = [
    'shift', 'team', 'silo_cell', 'tanggal_inload', 'jenis_kopi', 'tanggal_kedatangan',
    'quality', 'moist_kopi_mentah', 'saldo_in_netto', 'tanggal_awal_pakai',
    'tanggal_akhir_pakai', 'saldo_out', 'timbang_manual', 'susut_silocell', 'jumlah_batch', 'keterangan'
  ];
  const updateCols = cols.filter(c => !['silo_cell', 'tanggal_inload', 'jenis_kopi', 'saldo_in_netto'].includes(c));
  const updateSql = updateCols.map(c => `\`${c}\` = COALESCE(VALUES(\`${c}\`), \`upbm_data_kopi_mentah\`.\`${c}\`)`).join(', ');

  let inserted = 0, updated = 0;
  for (let i = 0; i < validRows.length; i += CHUNK_SIZE) {
    const chunk = validRows.slice(i, i + CHUNK_SIZE);
    const sql = `INSERT INTO upbm_data_kopi_mentah (${cols.map(c => `\`${c}\``).join(', ')})
      VALUES ? ON DUPLICATE KEY UPDATE ${updateSql}`;
    const [res] = await pool.query(sql, [chunk]);
    const aff = res.affectedRows || 0;
    const chunkUp = Math.max(0, aff - chunk.length);
    const chunkIn = aff - (chunkUp * 2);
    inserted += Math.max(0, chunkIn);
    updated += Math.max(0, chunkUp);
  }
  return { inserted, updated, total: validRows.length };
}

async function syncPengisianSilo(token) {
  const range = encodeURIComponent("'Checklist Laporan Pengisian Silo'!A2:O");
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueRenderOption=FORMULA`;
  const rows = await fetchWithRetry(url, token);
  if (!rows || rows.length === 0) return { inserted: 0, updated: 0, total: 0 };

  const validRows = [];
  for (const r of rows) {
    const ti = parseDate(r[1]);
    const np = cleanStr(r[5]);
    const sc = parseIntSafe(r[9]);
    const jm = parseTime(r[6]) || '00:00:00';
    if (!ti || !np || !sc) continue;
    const stamp = parseDateTime(r[0]) || `${ti} ${jm}`;
    validPs = [
      stamp, ti, cleanStr(r[2]), cleanStr(r[3]), cleanStr(r[4]),
      np, jm, parseTime(r[7]), parseIntSafe(r[8]), sc,
      cleanStr(r[10]), parseMoisture(r[11]), parseNum(r[12]), parseNum(r[13]), cleanStr(r[14])
    ];
    validRows.push(validPs);
  }

  const cols = [
    'stamp_waktu', 'tanggal_inload', 'shift', 'team', 'jenis_kopi', 'no_palet',
    'jam_mulai', 'jam_selesai', 'jumlah_karung', 'silo_cell', 'jenis_karung',
    'moisture', 'berat_karung', 'saldo_in', 'keterangan'
  ];
  const updateCols = cols.filter(c => !['tanggal_inload', 'no_palet', 'silo_cell', 'jam_mulai'].includes(c));
  const updateSql = updateCols.map(c => `\`${c}\` = COALESCE(VALUES(\`${c}\`), \`upbm_pengisian_silo\`.\`${c}\`)`).join(', ');

  let inserted = 0, updated = 0;
  for (let i = 0; i < validRows.length; i += CHUNK_SIZE) {
    const chunk = validRows.slice(i, i + CHUNK_SIZE);
    const sql = `INSERT INTO upbm_pengisian_silo (${cols.map(c => `\`${c}\``).join(', ')})
      VALUES ? ON DUPLICATE KEY UPDATE ${updateSql}`;
    const [res] = await pool.query(sql, [chunk]);
    const aff = res.affectedRows || 0;
    const chunkUp = Math.max(0, aff - chunk.length);
    const chunkIn = aff - (chunkUp * 2);
    inserted += Math.max(0, chunkIn);
    updated += Math.max(0, chunkUp);
  }
  return { inserted, updated, total: validRows.length };
}

async function syncAllUpbm() {
  const token = await getProdAccessToken();
  const dk = await syncDataKopiMentah(token);
  const ps = await syncPengisianSilo(token);
  return { success: true, countDataKopiMentah: dk.inserted, countPengisianSilo: ps.inserted, details: { dk, ps } };
}

module.exports = { syncAllUpbm, syncDataKopiMentah, syncPengisianSilo };
