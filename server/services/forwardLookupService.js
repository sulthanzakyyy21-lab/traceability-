const pool = require('../db');
const { normalizeCoffeeKey, extractCoreLotKey } = require('./gbbQueryHelper');

const COFFEE_SQL = `TRIM(LEADING '0' FROM UPPER(REPLACE(COALESCE(jenis_kopi, ''), ' ', '')))`;
// Hanya menyamakan akhiran ", PT" (mis. "BUMI NUSANTARA SEHAT" == "BUMI NUSANTARA SEHAT, PT"),
// sementara "LDC TRADING INDONESIA, PT" dan "LOUIS DREYFUS COMPANY" tetap terpisah.
const SUPPLIER_NORM_SQL = `TRIM(TRAILING ',' FROM TRIM(TRAILING ' PT' FROM TRIM(TRAILING '.' FROM UPPER(TRIM(COALESCE(supplier, ''))))))`;

function normalizeSupplierKey(raw) {
  return String(raw || '').trim().toUpperCase().replace(/,?\s*PT\.?$/i, '').trim();
}

function cleanCoreLotKey(idLot, noLot = '', noPalet = '') {
  const norm = (v) => String(v || '').replace(/['\s]+/g, '').toUpperCase();
  const fromId = extractCoreLotKey(String(idLot || '').replace(/'/g, ''));
  if (fromId) return norm(fromId);
  const nl = norm(noLot), np = norm(noPalet);
  return nl && np ? `${nl}-${np}` : nl;
}

function extractPaletNo(row) {
  const direct = String(row?.no_palet || '').trim();
  if (direct && direct !== '-') return direct.toUpperCase();
  const idLot = String(row?.id_lot || '').trim();
  const idx = idLot.lastIndexOf('-');
  return idx >= 0 ? idLot.slice(idx + 1).trim().toUpperCase() : '';
}

function detectLotCoffeeAnomalies(inboundRows, normCoffee) {
  const coffeeLetters = String(normCoffee || '').replace(/^\d+/, '').toUpperCase();
  if (!coffeeLetters || !Array.isArray(inboundRows) || !inboundRows.length) return [];
  const mismatchByCode = new Map();
  for (const r of inboundRows) {
    const m = String(r.no_lot || '').toUpperCase().match(/\.([A-Z]{2})[A-Z0-9]*\./);
    if (!m) continue;
    const lotLetters = m[1];
    if (lotLetters !== coffeeLetters) {
      const prev = mismatchByCode.get(lotLetters) || { lotCode: lotLetters, coffeeCode: coffeeLetters, count: 0, sampleLots: [] };
      prev.count += 1;
      if (prev.sampleLots.length < 3 && r.no_lot && !prev.sampleLots.includes(r.no_lot)) prev.sampleLots.push(r.no_lot);
      mismatchByCode.set(lotLetters, prev);
    }
  }
  return Array.from(mismatchByCode.values()).map((a) => ({
    ...a,
    message: `Anomali data sumber: ${a.count} baris palet memiliki kode no_lot "${a.lotCode}XX" tetapi tercatat sebagai jenis kopi "${normCoffee}" (contoh: ${a.sampleLots.join(', ')}).`,
  }));
}

async function queryInboundSourceRows({ supplier = '', jenisKopi, tanggalMasuk, noPol = '', suratJalan = '' }, dbPool = pool) {
  const normCoffee = normalizeCoffeeKey(jenisKopi);
  if (!normCoffee || !tanggalMasuk) return [];
  const conds = ['tanggal_masuk = ?', `${COFFEE_SQL} = ?`];
  const params = [tanggalMasuk, normCoffee];
  if (supplier && supplier.trim()) {
    conds.push(`${SUPPLIER_NORM_SQL} = ?`);
    params.push(normalizeSupplierKey(supplier));
  }
  if (noPol && noPol.trim()) {
    conds.push(`UPPER(REPLACE(TRIM(COALESCE(no_pol, '')), ' ', '')) = UPPER(REPLACE(TRIM(?), ' ', ''))`);
    params.push(noPol.trim());
  }
  if (suratJalan && suratJalan.trim()) {
    conds.push(`UPPER(REPLACE(TRIM(COALESCE(surat_jalan, '')), ' ', '')) = UPPER(REPLACE(TRIM(?), ' ', ''))`);
    params.push(suratJalan.trim());
  }
  const [rows] = await dbPool.query(
    `SELECT id, id_lot, no_lot, DATE_FORMAT(tanggal_masuk, '%Y-%m-%d') AS tgl_iso,
            DATE_FORMAT(tanggal_masuk, '%d/%m/%Y') AS tgl_dmy, gudang, id_lokasi, jenis_kopi,
            kadar_air, no_pol, supplier, no_palet, karung_masuk, berat_bruto, berat_netto,
            no_po, surat_jalan, status_mutu, tanggal_serah_terima, pic_rmw, sheet_row
     FROM gbb_penerimaan WHERE ${conds.join(' AND ')} ORDER BY no_pol ASC, surat_jalan ASC, id ASC`,
    params
  );
  return rows || [];
}

async function queryOutboundByInboundRows(inboundRows, dbPool = pool) {
  if (!Array.isArray(inboundRows) || inboundRows.length === 0) return [];
  const rawIds = [...new Set(inboundRows.map((r) => String(r.id_lot || '').trim()).filter(Boolean))];
  const coreKeys = [...new Set(inboundRows.map((r) => cleanCoreLotKey(r.id_lot, r.no_lot, extractPaletNo(r))).filter(Boolean))];
  if (!rawIds.length && !coreKeys.length) return [];
  const conds = [], params = [];
  if (rawIds.length) { conds.push(`TRIM(id_lot) IN (${rawIds.map(() => '?').join(', ')})`); params.push(...rawIds); }
  if (coreKeys.length) {
    conds.push(`UPPER(REPLACE(REPLACE(SUBSTRING_INDEX(TRIM(id_lot), '-', -2), '''', ''), ' ', '')) IN (${coreKeys.map(() => '?').join(', ')})`);
    params.push(...coreKeys);
  }
  const [rows] = await dbPool.query(
    `SELECT id, id_keluar, id_permintaan, DATE_FORMAT(tanggal_keluar, '%Y-%m-%d') AS tgl_iso,
            DATE_FORMAT(tanggal_keluar, '%d/%m/%Y') AS tgl_keluar, jam_keluar, shift_keluar,
            id_lot, id_lokasi, no_palet, jenis_kopi, karung_keluar, kg_keluar, status_fifo, tujuan, sheet_row
     FROM gbb_transaksi_keluar
     WHERE (${conds.join(' OR ')}) AND (tujuan IS NULL OR tujuan = '' OR UPPER(TRIM(tujuan)) = 'UPBM')
     ORDER BY tanggal_keluar ASC, shift_keluar ASC, id ASC`,
    params
  );
  return rows || [];
}

async function getForwardOptions({ tahun, supplier, jenisKopi, tanggalMasuk } = {}, dbPool = pool) {
  const [yrRows] = await dbPool.query(`SELECT DISTINCT YEAR(tanggal_masuk) AS yr FROM gbb_penerimaan WHERE tanggal_masuk IS NOT NULL ORDER BY yr DESC`);
  const years = yrRows.map((r) => Number(r.yr)).filter(Boolean);
  let jenisKopiList = [], suppliers = [], arrivals = [], trucks = [];

  if (tahun) {
    const [jkRows] = await dbPool.query(
      `SELECT ${COFFEE_SQL} AS code, MAX(TRIM(jenis_kopi)) AS label, COUNT(DISTINCT tanggal_masuk) AS arrival_days,
              COUNT(DISTINCT CONCAT(tanggal_masuk, '|', COALESCE(no_pol, ''))) AS truck_count, ROUND(SUM(COALESCE(berat_netto, 0)), 1) AS total_kg
       FROM gbb_penerimaan WHERE YEAR(tanggal_masuk) = ? AND jenis_kopi IS NOT NULL AND TRIM(jenis_kopi) <> '' GROUP BY code ORDER BY code ASC`,
      [tahun]
    );
    jenisKopiList = jkRows.map((r) => ({ code: r.code, label: r.label, arrivalDays: Number(r.arrival_days || 0), truckCount: Number(r.truck_count || 0), totalKg: Number(r.total_kg || 0) }));
  }

  const normCoffee = normalizeCoffeeKey(jenisKopi);
  if (tahun && normCoffee) {
    const [supRows] = await dbPool.query(
      `SELECT ${SUPPLIER_NORM_SQL} AS sup_key, MAX(TRIM(supplier)) AS label,
              COUNT(DISTINCT tanggal_masuk) AS arrival_days,
              COUNT(DISTINCT CONCAT(tanggal_masuk, '|', COALESCE(no_pol, ''))) AS truck_count, ROUND(SUM(COALESCE(berat_netto, 0)), 1) AS total_kg
       FROM gbb_penerimaan WHERE YEAR(tanggal_masuk) = ? AND ${COFFEE_SQL} = ? AND supplier IS NOT NULL AND TRIM(supplier) <> '' GROUP BY sup_key ORDER BY label ASC`,
      [tahun, normCoffee]
    );
    suppliers = supRows.map((r) => ({ key: r.sup_key, label: r.label, arrivalDays: Number(r.arrival_days || 0), truckCount: Number(r.truck_count || 0), totalKg: Number(r.total_kg || 0) }));
  }

  const supKey = normalizeSupplierKey(supplier);
  if (tahun && normCoffee && supKey) {
    const aConds = ['YEAR(tanggal_masuk) = ?', `${COFFEE_SQL} = ?`, `${SUPPLIER_NORM_SQL} = ?`];
    const aParams = [tahun, normCoffee, supKey];
    const [arrRows] = await dbPool.query(
      `SELECT DATE_FORMAT(tanggal_masuk, '%Y-%m-%d') AS tanggal_masuk, DATE_FORMAT(tanggal_masuk, '%d/%m/%Y') AS tanggal_dmy,
              COUNT(DISTINCT TRIM(no_pol)) AS truck_count, COUNT(*) AS palet_count, ROUND(SUM(COALESCE(berat_netto, 0)), 1) AS total_kg,
              GROUP_CONCAT(DISTINCT TRIM(no_pol) ORDER BY no_pol SEPARATOR ', ') AS no_pol_list, GROUP_CONCAT(DISTINCT TRIM(gudang) SEPARATOR ', ') AS gudang_list
       FROM gbb_penerimaan WHERE ${aConds.join(' AND ')} GROUP BY tanggal_masuk ORDER BY tanggal_masuk DESC LIMIT 80`,
      aParams
    );
    arrivals = arrRows.map((r) => ({ tanggalMasuk: r.tanggal_masuk, tanggalDmy: r.tanggal_dmy, truckCount: Number(r.truck_count || 0), paletCount: Number(r.palet_count || 0), totalKg: Number(r.total_kg || 0), noPolList: r.no_pol_list || '-', gudangList: r.gudang_list || '' }));
    if (tanggalMasuk) {
      const [trkRows] = await dbPool.query(
        `SELECT DATE_FORMAT(tanggal_masuk, '%Y-%m-%d') AS tanggal_masuk, DATE_FORMAT(tanggal_masuk, '%d/%m/%Y') AS tanggal_dmy,
                TRIM(no_pol) AS no_pol, MAX(TRIM(supplier)) AS supplier, GROUP_CONCAT(DISTINCT TRIM(surat_jalan) ORDER BY surat_jalan SEPARATOR ', ') AS surat_jalan_list,
                COUNT(*) AS palet_count, ROUND(SUM(COALESCE(berat_netto, 0)), 1) AS total_kg
         FROM gbb_penerimaan WHERE ${aConds.join(' AND ')} AND tanggal_masuk = ? GROUP BY tanggal_masuk, TRIM(no_pol) ORDER BY TRIM(no_pol) ASC`,
        [...aParams, tanggalMasuk]
      );
      trucks = trkRows.map((r) => ({ key: `${r.tanggal_masuk}|${r.no_pol || ''}`, tanggalMasuk: r.tanggal_masuk, tanggalDmy: r.tanggal_dmy, noPol: r.no_pol || '-', supplier: r.supplier || '-', suratJalanList: r.surat_jalan_list || '-', paletCount: Number(r.palet_count || 0), totalKg: Number(r.total_kg || 0) }));
    }
  }
  return { years, jenisKopiList, suppliers, arrivals, trucks };
}

async function checkForwardSource({ supplier = '', jenisKopi, tanggalMasuk, noPol = '', suratJalan = '' }, dbPool = pool) {
  const inboundRows = await queryInboundSourceRows({ supplier, jenisKopi, tanggalMasuk, noPol, suratJalan }, dbPool);
  const normCoffee = normalizeCoffeeKey(jenisKopi);
  if (!inboundRows.length) {
    return {
      exists: false, normalizedCoffee: normCoffee, tanggalMasuk, noPol,
      message: `Data tidak ditemukan di gbb_penerimaan untuk ${normCoffee || jenisKopi} kedatangan ${tanggalMasuk}${noPol ? ` (Truk ${noPol})` : ''}.`,
    };
  }
  const outboundRows = await queryOutboundByInboundRows(inboundRows, dbPool);
  const outKeys = new Set(outboundRows.map((r) => cleanCoreLotKey(r.id_lot, '', r.no_palet)));
  const outRawIds = new Set(outboundRows.map((r) => String(r.id_lot || '').trim()));
  const shippedCount = inboundRows.filter((r) => outRawIds.has(String(r.id_lot || '').trim()) || outKeys.has(cleanCoreLotKey(r.id_lot, r.no_lot, extractPaletNo(r)))).length;
  return {
    exists: true, normalizedCoffee: normCoffee, tanggalMasuk, tanggalDmy: inboundRows[0].tgl_dmy,
    noPol: inboundRows[0].no_pol || noPol, supplier: inboundRows[0].supplier || supplier,
    totalPalets: inboundRows.length,
    totalKg: Number(inboundRows.reduce((s, r) => s + (parseFloat(r.berat_netto) || 0), 0).toFixed(1)),
    outboundPalets: shippedCount,
    outboundKg: Number(outboundRows.reduce((s, r) => s + (parseFloat(r.kg_keluar) || 0), 0).toFixed(1)),
    remainingPalets: Math.max(0, inboundRows.length - shippedCount),
    suppliers: [...new Set(inboundRows.map((r) => r.supplier).filter(Boolean))],
    gudangList: [...new Set(inboundRows.map((r) => r.gudang).filter(Boolean))],
    suratJalanList: [...new Set(inboundRows.map((r) => r.surat_jalan).filter(Boolean))],
    noPolList: [...new Set(inboundRows.map((r) => r.no_pol).filter(Boolean))],
    bstbList: [...new Set(outboundRows.map((r) => r.id_permintaan).filter(Boolean))],
    anomalies: detectLotCoffeeAnomalies(inboundRows, normCoffee),
  };
}

module.exports = {
  normalizeSupplierKey, cleanCoreLotKey, extractPaletNo, detectLotCoffeeAnomalies,
  queryInboundSourceRows, queryOutboundByInboundRows, getForwardOptions, checkForwardSource,
};
