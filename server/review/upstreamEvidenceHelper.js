const { safeQuery, toYmd } = require('./evidenceHelpers');
const { parseSiloNums } = require('../utils/traceHelpers');

const ROAST_TABLES = ['roasting_probat', 'roasting_scolari_1', 'roasting_scolari_2'];
const SILO_CELL_COLS = ['SiloCell 1', 'SiloCell 2', 'SiloCell 3', 'SiloCell 4', 'SiloCell 5', 'SiloCell 6', 'SiloCell 7', 'SiloCell 8'];

function parseCoffeeCodes(raw) {
  if (!raw) return [];
  const codes = new Set();
  let lastNum = '';
  for (const tok of String(raw).split(/[,&+;/]+/).map((s) => s.trim()).filter(Boolean)) {
    const clean = tok.replace(/\s+/g, '').toUpperCase();
    const m = /^0*(\d+)([A-Z]+)$/.exec(clean);
    if (m) { lastNum = m[1]; codes.add(m[1] + m[2]); }
    else if (/^[A-Z]{2,}$/.test(clean) && lastNum) codes.add(lastNum + clean);
    else codes.add(clean.replace(/^0+/, ''));
  }
  return [...codes].filter(Boolean);
}

async function resolveRoasting(conn, dates, memo) {
  if (memo.roast) return memo.roast;
  const silos = parseSiloNums(dates.extRows.map((r) => r.Degassing));
  if (!silos.length || !dates.extractionDate) return (memo.roast = { rows: [], usedCells: [], jenisKopi: null });

  const ph = silos.map(() => '?').join(', ');
  let rows = [];
  for (const tbl of ROAST_TABLES) {
    rows = await safeQuery(conn, `SELECT * FROM \`${tbl}\` WHERE CAST(\`Silo Degassing\` AS UNSIGNED) IN (${ph}) AND Stamp >= DATE_SUB(?, INTERVAL 48 HOUR) AND Stamp <= ? ORDER BY Stamp ASC`, [...silos, dates.extractionDate, dates.extractionDate], tbl);
    if (rows.length === 0) {
      rows = await safeQuery(conn, `SELECT * FROM \`${tbl}\` WHERE CAST(\`Silo Degassing\` AS UNSIGNED) IN (${ph}) AND Stamp >= DATE_SUB(?, INTERVAL 96 HOUR) AND Stamp <= ? ORDER BY Stamp ASC`, [...silos, dates.extractionDate, dates.extractionDate], tbl);
    }
    if (rows.length > 0) break;
  }

  const usedCells = [];
  rows.forEach((r) => SILO_CELL_COLS.forEach((col, i) => {
    const v = parseFloat(String(r[col] || '').replace(',', '.'));
    if (!isNaN(v) && v > 0 && !usedCells.includes(i + 1)) usedCells.push(i + 1);
  }));
  const jenisKopi = [...new Set(rows.map((r) => r['Jenis Kopi Mentah']).filter(Boolean))].join(', ') || null;
  memo.roast = { rows, usedCells, jenisKopi };
  return memo.roast;
}

async function resolveUpbm(conn, dates, memo) {
  if (memo.upbm) return memo.upbm;
  const { rows: roastRows, usedCells, jenisKopi } = await resolveRoasting(conn, dates, memo);
  if (!roastRows.length || !usedCells.length) return (memo.upbm = []);
  const firstYmd = toYmd(roastRows[0].Tanggal || roastRows[0].Stamp);
  if (!firstYmd) return (memo.upbm = []);
  const rawClean = (jenisKopi || 'SK').split(',')[0].replace(/\s+/g, '').replace(/^0+/, '').toUpperCase();
  const ph = usedCells.map(() => '?').join(', ');
  memo.upbm = await safeQuery(
    conn,
    `SELECT * FROM \`upbm_pengisian_silo\` WHERE silo_cell IN (${ph}) AND ((tanggal_inload = DATE_SUB(DATE(?), INTERVAL 1 DAY)) OR (tanggal_inload = DATE(?) AND jam_selesai <= '12:00:00')) AND REPLACE(UPPER(jenis_kopi), ' ', '') LIKE ? ORDER BY tanggal_inload ASC, stamp_waktu ASC, jam_mulai ASC`,
    [...usedCells, firstYmd, firstYmd, `%${rawClean}%`],
    'upbm_pengisian_silo'
  );
  return memo.upbm;
}

async function resolveRmw(conn, dates, memo) {
  const { jenisKopi } = await resolveRoasting(conn, dates, memo);
  const codes = parseCoffeeCodes(jenisKopi);
  if (!codes.length || !dates.extractionDate) return [];
  const upbmRows = await resolveUpbm(conn, dates, memo);
  const palets = [...new Set(upbmRows.map((r) => r.no_palet).filter(Boolean))];
  const cPh = codes.map(() => '?').join(', ');
  const selectSql = `SELECT surat_jalan, DATE_FORMAT(tanggal_masuk, '%d/%m/%Y') as tgl, supplier, no_pol, jenis_kopi, ROUND(SUM(berat_netto), 1) as total_kg, MAX(status_mutu) as status_mutu, MAX(kadar_air) as kadar_air FROM \`gbb_penerimaan\``;
  const groupOrder = 'GROUP BY surat_jalan, tanggal_masuk, supplier, no_pol, jenis_kopi ORDER BY tanggal_masuk DESC';

  if (palets.length > 0) {
    const pPh = palets.map(() => '?').join(', ');
    const rows = await safeQuery(conn, `${selectSql} WHERE no_palet IN (${pPh}) AND REPLACE(UPPER(jenis_kopi), ' ', '') IN (${cPh}) AND tanggal_masuk <= DATE(?) AND tanggal_masuk >= DATE_SUB(DATE(?), INTERVAL 120 DAY) ${groupOrder}`, [...palets, ...codes, dates.extractionDate, dates.extractionDate], 'gbb_penerimaan', 10);
    if (rows.length > 0) return rows;
  }

  const keluar = await safeQuery(
    conn,
    `SELECT p.surat_jalan FROM gbb_transaksi_keluar k INNER JOIN gbb_penerimaan p ON k.id_lot = p.id_lot WHERE REPLACE(UPPER(p.jenis_kopi), ' ', '') IN (${cPh}) AND k.tanggal_keluar <= DATE(?) AND k.tanggal_keluar >= DATE_SUB(DATE(?), INTERVAL 14 DAY) ORDER BY k.tanggal_keluar DESC, k.shift_keluar DESC`,
    [...codes, dates.extractionDate, dates.extractionDate],
    null,
    100
  );
  const sjList = [...new Set(keluar.map((r) => r.surat_jalan).filter(Boolean))].slice(0, 10);
  if (sjList.length > 0) {
    const sPh = sjList.map(() => '?').join(', ');
    const rows = await safeQuery(conn, `${selectSql} WHERE surat_jalan IN (${sPh}) AND REPLACE(UPPER(jenis_kopi), ' ', '') IN (${cPh}) AND tanggal_masuk <= DATE(?) ${groupOrder}`, [...sjList, ...codes, dates.extractionDate], 'gbb_penerimaan', 10);
    if (rows.length > 0) return rows;
  }

  return safeQuery(conn, `${selectSql} WHERE REPLACE(UPPER(jenis_kopi), ' ', '') IN (${cPh}) AND tanggal_masuk <= DATE(?) AND tanggal_masuk >= DATE_SUB(DATE(?), INTERVAL 120 DAY) ${groupOrder}`, [...codes, dates.extractionDate, dates.extractionDate], 'gbb_penerimaan', 10);
}

async function queryUnmappedEvidence(conn, unitId, b, dates, memo) {
  if (unitId === 'flow8_produksi') return (await resolveRoasting(conn, dates, memo)).rows;
  if (unitId === 'flow9_produksi') return resolveUpbm(conn, dates, memo);
  if (unitId === 'flow11_rmw') return resolveRmw(conn, dates, memo);
  return [];
}

module.exports = { queryUnmappedEvidence };
