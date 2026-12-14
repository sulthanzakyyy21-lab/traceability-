const pool = require('../db');
const { excelValueToString } = require('./excelDateHelper');
const { parseNormalizedDate, isSpreadsheetFormulaError } = require('../services/scannerHelpers');

const TRANSFER_KOPI_TABLES = ['transfer_kopi_t1', 'transfer_kopi_t2'];

function isTransferKopiTable(name) {
  return TRANSFER_KOPI_TABLES.includes(name);
}

async function ensureTransferKopiTable(tableName = 'transfer_kopi_t1') {
  const safeName = tableName === 'transfer_kopi_t2' ? 'transfer_kopi_t2' : 'transfer_kopi_t1';
  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`${safeName}\` (
      id INT AUTO_INCREMENT PRIMARY KEY,
      sheet_row INT NULL,
      tanggal DATE NULL,
      jam TIME NULL,
      sumber INT NULL,
      tujuan INT NULL,
      berat DECIMAL(10,3) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_transfer_lookup (tujuan, sumber, tanggal, jam),
      INDEX idx_transfer_sheet_row (sheet_row)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

async function ensureTransferKopiTables() {
  for (const tbl of TRANSFER_KOPI_TABLES) {
    await ensureTransferKopiTable(tbl);
  }
}

function normalizeTimeStr(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' && val >= 0 && val < 1) {
    const secs = Math.round(val * 86400);
    const h = String(Math.floor(secs / 3600) % 24).padStart(2, '0');
    const m = String(Math.floor((secs % 3600) / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }
  const str = String(val).trim();
  if (!str || isSpreadsheetFormulaError(str)) return null;
  const m = str.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}:${(m[3] || '00').padStart(2, '0')}`;
}

function cleanDec(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s === '-' || isSpreadsheetFormulaError(s)) return null;
  const cleaned = s.replace(/\s+/g, '').replace(/,(?=\d{3}(?:\D|$))/g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) || !Number.isFinite(n) ? null : n;
}

function sanitizeTransferKopiRow(rowVals) {
  if (!Array.isArray(rowVals)) return null;
  const rawTgl = rowVals[0];
  const rawJam = rowVals[1];
  let tgl = null;
  if (rawTgl !== null && rawTgl !== undefined && String(rawTgl).trim() !== '' && !isSpreadsheetFormulaError(rawTgl)) {
    const norm = excelValueToString(rawTgl) || String(rawTgl).trim();
    tgl = parseNormalizedDate(norm);
    if (!tgl) {
      const mdy = String(norm).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (mdy) tgl = `${mdy[3]}-${mdy[1].padStart(2, '0')}-${mdy[2].padStart(2, '0')}`;
    }
  }
  const jam = normalizeTimeStr(rawJam);
  const sumber = parseInt(String(rowVals[2] ?? '').trim(), 10);
  const tujuan = parseInt(String(rowVals[3] ?? '').trim(), 10);
  const berat = cleanDec(rowVals[4]);
  if (!tgl || isNaN(sumber) || isNaN(tujuan) || berat === null) return null;
  return [tgl, jam, sumber, tujuan, berat];
}

async function computeMassBalance({ siloNumbers, extractionStartStr, extractionEndStr, tower, totalKopiMentahRoasting, totalKopiMatangRoasting, packingOutputKg }) {
  if (!siloNumbers?.length || !extractionStartStr || !extractionEndStr || !tower) return null;
  try {
    const siloPlaceholders = siloNumbers.map(() => '?').join(', ');
    const targetTower = parseInt(String(tower), 10);
    if (isNaN(targetTower)) return null;
    const targetTable = targetTower === 2 ? 'transfer_kopi_t2' : 'transfer_kopi_t1';

    let [rows] = await pool.query(
      `SELECT tanggal, jam, sumber, tujuan, berat
       FROM \`${targetTable}\`
       WHERE (tujuan = ? OR tujuan IS NULL)
         AND sumber IN (${siloPlaceholders})
         AND jam IS NOT NULL
         AND TIMESTAMP(tanggal, jam) >= DATE_SUB(?, INTERVAL 15 MINUTE)
         AND TIMESTAMP(tanggal, jam) <= ?
       ORDER BY tanggal ASC, jam ASC`,
      [targetTower, ...siloNumbers, extractionStartStr, extractionEndStr]
    );
    if (!rows || rows.length === 0) {
      [rows] = await pool.query(
        `SELECT tanggal, jam, sumber, tujuan, berat
         FROM \`${targetTable}\`
         WHERE (tujuan = ? OR tujuan IS NULL)
           AND sumber IN (${siloPlaceholders})
           AND jam IS NULL
           AND tanggal BETWEEN DATE(?) AND DATE(?)
         ORDER BY tanggal ASC, sumber ASC`,
        [targetTower, ...siloNumbers, extractionStartStr, extractionEndStr]
      );
    }
    if (!rows || rows.length === 0) return null;

    const totalTransferKg = rows.reduce((sum, r) => sum + (parseFloat(r.berat) || 0), 0);
    if (totalTransferKg <= 0) return null;

    const yieldRatio = totalKopiMentahRoasting > 0 && totalKopiMatangRoasting > 0
      ? totalKopiMatangRoasting / totalKopiMentahRoasting
      : null;
    const yieldPct = yieldRatio ? yieldRatio * 100 : null;
    const totalKopiMentahUsedKg = yieldRatio ? totalTransferKg / yieldRatio : null;
    const outKg = parseFloat(packingOutputKg || 0);
    const rasioIc = totalKopiMentahUsedKg && outKg > 0 ? totalKopiMentahUsedKg / outKg : null;

    const fmt = (n, dec = 1) => (n !== null && Number.isFinite(n) ? Number(n.toFixed(dec)) : null);
    return {
      total_output_produk: outKg > 0 ? `${fmt(outKg, 1)} kg` : '-',
      total_output_produk_kg: fmt(outKg, 1),
      total_kopi_goreng_transfer: `${fmt(totalTransferKg, 1)} kg`,
      total_kopi_goreng_transfer_kg: fmt(totalTransferKg, 1),
      total_kopi_mentah: totalKopiMentahUsedKg ? `${fmt(totalKopiMentahUsedKg, 1)} kg` : '-',
      total_kopi_mentah_kg: fmt(totalKopiMentahUsedKg, 1),
      yield_roasting: yieldPct ? `${yieldPct.toFixed(2)}%` : '-',
      yield_roasting_num: yieldPct ? Number(yieldPct.toFixed(2)) : null,
      yield: yieldPct ? Number(yieldPct.toFixed(2)) : null,
      rasio_ic: rasioIc ? rasioIc.toFixed(2) : '-',
      icRatio: rasioIc ? Number(rasioIc.toFixed(2)) : null,
      transfer_rows_count: rows.length,
      raw_rows: rows,
    };
  } catch (err) {
    if (err && err.code === 'ER_NO_SUCH_TABLE') return null;
    return null;
  }
}

function detectTransferKopiTowerFromSheet(sheet, headerRow, rawHeaders, xlsxLib) {
  if (!sheet || !sheet['!ref'] || !Array.isArray(rawHeaders)) return null;
  const tujuanIdx = rawHeaders.findIndex((h) => String(h || '').toLowerCase().trim() === 'tujuan');
  if (tujuanIdx < 0) return null;
  const range = xlsxLib.utils.decode_range(sheet['!ref']);
  const maxR = Math.min(range.e.r, headerRow + 50);
  let t1 = 0, t2 = 0;
  for (let R = headerRow + 1; R <= maxR; R++) {
    const cell = sheet[xlsxLib.utils.encode_cell({ r: R, c: range.s.c + tujuanIdx })];
    const val = cell ? parseInt(String(cell.v ?? '').trim(), 10) : NaN;
    if (val === 1) t1++;
    else if (val === 2) t2++;
  }
  if (t2 > t1) return 'transfer_kopi_t2';
  if (t1 > t2) return 'transfer_kopi_t1';
  return null;
}

module.exports = {
  TRANSFER_KOPI_TABLES,
  isTransferKopiTable,
  detectTransferKopiTowerFromSheet,
  ensureTransferKopiTable,
  ensureTransferKopiTables,
  sanitizeTransferKopiRow,
  computeMassBalance,
};
