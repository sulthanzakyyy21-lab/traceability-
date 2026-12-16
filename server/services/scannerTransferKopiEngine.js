const pool = require('../db');
const {
  MIN_SCAN_YEAR,
  isSpreadsheetFormulaError,
  parseNormalizedDate,
  extractYear,
  makeIssue,
  getTodayWibDateString,
} = require('./scannerHelpers');
const { ensureTransferKopiTable } = require('../utils/transferKopiHelper');

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (!s || s === '-' || isSpreadsheetFormulaError(s)) return null;
  const n = parseFloat(s.replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function scanTransferKopiRows(item, rows, sheetName = 'Sheet1', todayStr = getTodayWibDateString()) {
  const issues = [];
  let totalRowsScanned = 0;
  const expectedTower = item.key === 'transfer_kopi_t2' ? '2' : (item.key === 'transfer_kopi_t1' ? '1' : null);

  for (const r of (rows || [])) {
    const rowNo = r._rowNo || r.sheet_row || r.id || 1;
    const tgl = parseNormalizedDate(r.tanggal);
    const yr = tgl ? parseInt(tgl.slice(0, 4), 10) : extractYear(r.tanggal);
    if (yr && yr < MIN_SCAN_YEAR) continue;
    if (tgl && tgl >= todayStr) continue;

    const hasAny = r.tanggal != null || r.berat != null || r.sumber != null || r.tujuan != null;
    if (!hasAny) continue;
    totalRowsScanned++;

    const push = (sev, col, raw, reason) => {
      issues.push(makeIssue(item, sheetName, rowNo, sev, col, raw == null ? null : String(raw).slice(0, 255), reason, null, yr));
    };

    for (const col of ['tanggal', 'jam', 'sumber', 'tujuan', 'berat']) {
      if (isSpreadsheetFormulaError(r[col])) {
        push('error', col, r[col], `Formula Excel error (${r[col]}) pada kolom ${col}`);
      }
    }

    if (!tgl) {
      push('error', 'tanggal', r.tanggal, 'Tanggal transfer kosong atau format tanggal tidak valid');
    }

    const berat = toNum(r.berat);
    if (berat === null || berat <= 0) {
      push('error', 'berat', r.berat, 'Nilai berat transfer kosong atau <= 0 kg');
    } else if (berat > 500000) {
      push('warning', 'berat', r.berat, `Nilai berat transfer tidak wajar (${berat} kg) — periksa salah ketik`);
    }

    const tujuanStr = r.tujuan != null ? String(r.tujuan).trim() : '';
    if (!tujuanStr) {
      push('warning', 'tujuan', r.tujuan, 'Kolom tujuan Tower kosong');
    } else if (expectedTower) {
      const m = tujuanStr.match(/\d+/);
      if (m && m[0] !== expectedTower) {
        push('error', 'tujuan', tujuanStr, `Tujuan "${tujuanStr}" tidak sesuai dengan tabel Tower ${expectedTower}`);
      }
    }

    const sumberStr = r.sumber != null ? String(r.sumber).trim() : '';
    if (!sumberStr) {
      push('warning', 'sumber', r.sumber, 'Kolom sumber silo/roasting kosong');
    }
  }

  return { sheetName, totalRowsScanned, issues };
}

async function scanTransferKopiFromDatabase(item) {
  await ensureTransferKopiTable(item.key);
  const [rows] = await pool.query(
    `SELECT id, tanggal, jam, sumber, tujuan, berat, sheet_row FROM \`${item.key}\`
     WHERE tanggal IS NULL OR tanggal >= ?
     ORDER BY tanggal ASC, (jam IS NULL) ASC, jam ASC, id ASC`,
    [`${MIN_SCAN_YEAR}-01-01`]
  );
  return scanTransferKopiRows(item, rows, item.sheetName || 'Sheet1');
}

module.exports = { scanTransferKopiRows, scanTransferKopiFromDatabase };
