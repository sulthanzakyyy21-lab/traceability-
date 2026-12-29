const { GBB_IN_LIMITS, GBB_OUT_LIMITS, firstLine, sanitizeGbbRow } = require('./gbbCellSanitizer');
const FORMULA_ERR_RE = /^#(REF|N\/A|VALUE|NAME|DIV\/0|NUM|NULL|ERROR)[!?]?$/i;

function normalizeHeader(h) {
  return String(h || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function buildColMap(headerRow, spec) {
  const normHeaders = (headerRow || []).map(normalizeHeader);
  const map = {};
  for (const [field, { aliases, fallback }] of Object.entries(spec)) {
    const idx = normHeaders.findIndex((h) => aliases.includes(h));
    map[field] = idx !== -1 ? idx : fallback;
  }
  return map;
}

function cleanStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || FORMULA_ERR_RE.test(s)) return null;
  return s;
}

function parseIntSafe(val) {
  const s = cleanStr(val);
  if (!s) return null;
  const n = parseInt(s.replace(/[^0-9-]/g, ''), 10);
  return isNaN(n) ? null : n;
}

function parseDecSafe(val) {
  const s = cleanStr(val);
  if (!s) return null;
  const n = parseFloat(s.replace(',', '.'));
  return isNaN(n) ? null : n;
}

function excelDateToISO(serial) {
  if (serial === null || serial === undefined || serial === '') return null;
  if (typeof serial === 'string') {
    const s = serial.trim();
    if (FORMULA_ERR_RE.test(s)) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.split('T')[0].split(' ')[0];
    const dmy = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const num = parseFloat(serial);
  if (isNaN(num) || num < 30000 || num > 70000) return null;
  const utcDays = Math.floor(num - 25569);
  return new Date(utcDays * 86400 * 1000).toISOString().split('T')[0];
}

function excelTimeToHHMMSS(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s || FORMULA_ERR_RE.test(s)) return null;
    const hm = s.match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/);
    if (hm) return `${hm[1].padStart(2, '0')}:${hm[2]}:${(hm[3] || '00').padStart(2, '0')}`;
  }
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
  if (isNaN(num) || num < 0) return cleanStr(val);
  const frac = num >= 1 ? (num % 1) : num;
  const totalSec = Math.round(frac * 86400) % 86400;
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

const GBB_IN_COLS = [
  'id_lot', 'tanggal_masuk', 'gudang', 'id_lokasi', 'no_lot', 'jenis_kopi', 'kadar_air',
  'no_pol', 'supplier', 'no_palet', 'berat_pallet_kosong', 'karung_masuk', 'berat_bruto',
  'berat_netto', 'no_po', 'surat_jalan', 'status_mutu', 'keterangan', 'pic_rmw',
];
const GBB_IN_SPEC = {
  id_lot: { aliases: ['ID_LOT', 'ID_MASUK'], fallback: 0 },
  tanggal_masuk: { aliases: ['TANGGAL_MASUK', 'TGL_MASUK'], fallback: 1 },
  gudang: { aliases: ['GUDANG'], fallback: 2 },
  id_lokasi: { aliases: ['ID_LOKASI', 'LOKASI'], fallback: 3 },
  no_lot: { aliases: ['NO_LOT'], fallback: 4 },
  jenis_kopi: { aliases: ['JENIS_KOPI'], fallback: 5 },
  kadar_air: { aliases: ['KADAR_AIR', 'MOISTURE'], fallback: 6 },
  no_pol: { aliases: ['NO_POL', 'NO_TRUK'], fallback: 7 },
  supplier: { aliases: ['SUPPLIER'], fallback: 8 },
  no_palet: { aliases: ['NO_PALET', 'NO_PALLET'], fallback: 9 },
  berat_pallet_kosong: { aliases: ['BERAT_PALLET_KOSONG', 'BERAT_PALET_KOSONG'], fallback: 10 },
  karung_masuk: { aliases: ['KARUNG_MASUK', 'JUMLAH_KARUNG'], fallback: 11 },
  berat_bruto: { aliases: ['BERAT_BRUTO_KG', 'BERAT_BRUTO'], fallback: 12 },
  berat_netto: { aliases: ['BERAT_NETTO_KG', 'BERAT_NETTO'], fallback: 13 },
  no_po: { aliases: ['NO_PO'], fallback: 14 },
  surat_jalan: { aliases: ['SURAT_JALAN', 'NO_SURAT_JALAN'], fallback: 15 },
  status_mutu: { aliases: ['STATUS_MUTU', 'STATUS'], fallback: 16 },
  keterangan: { aliases: ['KETERANGAN', 'CATATAN'], fallback: 17 },
  pic_rmw: { aliases: ['PIC_RMW', 'PIC', 'PETUGAS_PIC', 'PETUGAS'], fallback: -1 },
};

const GBB_OUT_COLS = [
  'id_keluar', 'id_permintaan', 'tanggal_keluar', 'jam_keluar', 'shift_keluar',
  'id_lot', 'id_lokasi', 'no_palet', 'jenis_kopi', 'karung_keluar', 'kg_keluar',
  'status_fifo', 'tujuan', 'komposisi',
];
const GBB_OUT_SPEC = {
  id_keluar: { aliases: ['ID_KELUAR'], fallback: 0 },
  id_permintaan: { aliases: ['ID_PERMINTAAN'], fallback: 1 },
  tanggal_keluar: { aliases: ['TANGGAL_KELUAR', 'TGL_KELUAR'], fallback: 2 },
  jam_keluar: { aliases: ['JAM_KELUAR', 'WAKTU_KELUAR'], fallback: 3 },
  shift_keluar: { aliases: ['SHIFT_KELUAR', 'SHIFT'], fallback: 4 },
  id_lot: { aliases: ['ID_LOT'], fallback: 5 },
  id_lokasi: { aliases: ['ID_LOKASI'], fallback: 6 },
  no_palet: { aliases: ['NO_PALET', 'NO_PALLET'], fallback: 7 },
  jenis_kopi: { aliases: ['JENIS_KOPI'], fallback: 8 },
  karung_keluar: { aliases: ['KARUNG_KELUAR', 'JUMLAH_KARUNG'], fallback: 9 },
  kg_keluar: { aliases: ['KG_KELUAR', 'BERAT_KELUAR'], fallback: 10 },
  status_fifo: { aliases: ['STATUS_FIFO'], fallback: 11 },
  tujuan: { aliases: ['TUJUAN', 'TUJUAN_KELUAR'], fallback: 12 },
  komposisi: { aliases: ['KOMPOSISI'], fallback: 13 },
};

function parseGbbInboundRows(rows) {
  if (!rows || rows.length < 2) return { validRows: [], sheetNums: [] };
  const c = buildColMap(rows[0], GBB_IN_SPEC);
  const cell = (r, k) => (c[k] >= 0 ? r[c[k]] : undefined);
  const validRows = [], sheetNums = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const idLot = r ? firstLine(cleanStr(cell(r, 'id_lot'))) : null;
    if (!idLot) continue;
    validRows.push(sanitizeGbbRow([
      idLot, excelDateToISO(cell(r, 'tanggal_masuk')), cleanStr(cell(r, 'gudang')),
      cleanStr(cell(r, 'id_lokasi')), cleanStr(cell(r, 'no_lot')), cleanStr(cell(r, 'jenis_kopi')),
      cleanStr(cell(r, 'kadar_air')), cleanStr(cell(r, 'no_pol')), cleanStr(cell(r, 'supplier')),
      cleanStr(cell(r, 'no_palet')), parseDecSafe(cell(r, 'berat_pallet_kosong')),
      parseIntSafe(cell(r, 'karung_masuk')), parseDecSafe(cell(r, 'berat_bruto')),
      parseDecSafe(cell(r, 'berat_netto')), cleanStr(cell(r, 'no_po')),
      cleanStr(cell(r, 'surat_jalan')), cleanStr(cell(r, 'status_mutu')),
      cleanStr(cell(r, 'keterangan')), cleanStr(cell(r, 'pic_rmw')),
    ], GBB_IN_COLS, GBB_IN_LIMITS));
    sheetNums.push(i + 1);
  }
  return { validRows, sheetNums };
}

function parseGbbOutboundRows(rows) {
  if (!rows || rows.length < 2) return { validRows: [], sheetNums: [] };
  const c = buildColMap(rows[0], GBB_OUT_SPEC);
  const cell = (r, k) => (c[k] >= 0 ? r[c[k]] : undefined);
  const validRows = [], sheetNums = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const idKeluar = r ? firstLine(cleanStr(cell(r, 'id_keluar'))) : null;
    if (!idKeluar) continue;
    validRows.push(sanitizeGbbRow([
      idKeluar, cleanStr(cell(r, 'id_permintaan')), excelDateToISO(cell(r, 'tanggal_keluar')),
      excelTimeToHHMMSS(cell(r, 'jam_keluar')), cleanStr(cell(r, 'shift_keluar')),
      cleanStr(cell(r, 'id_lot')), cleanStr(cell(r, 'id_lokasi')), cleanStr(cell(r, 'no_palet')),
      cleanStr(cell(r, 'jenis_kopi')), parseIntSafe(cell(r, 'karung_keluar')),
      parseDecSafe(cell(r, 'kg_keluar')), cleanStr(cell(r, 'status_fifo')),
      cleanStr(cell(r, 'tujuan')), cleanStr(cell(r, 'komposisi')),
    ], GBB_OUT_COLS, GBB_OUT_LIMITS));
    sheetNums.push(i + 1);
  }
  return { validRows, sheetNums };
}

module.exports = {
  GBB_IN_COLS, GBB_OUT_COLS,
  excelDateToISO, excelTimeToHHMMSS, parseGbbInboundRows, parseGbbOutboundRows,
};
