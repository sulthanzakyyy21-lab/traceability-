const { fail } = require('./policy');
const { extractTime } = require('../utils/traceHelpers');

async function safeQuery(conn, sql, params, sourceName, maxRows = 2001) {
  try {
    const [rows] = await conn.query(`${sql} LIMIT ${maxRows}`, params);
    if (maxRows >= 2001 && rows.length >= maxRows) {
      fail(422, 'Bukti melebihi batas formulir. Jangan verifikasi potongan data.');
    }
    return sourceName ? rows.map((r) => ({ _sumber: sourceName, ...r })) : rows;
  } catch (err) {
    if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(err.code)) return [];
    throw err;
  }
}

function batchInfo(batch, tahun, tower) {
  const tw = String(tower);
  const bStr = String(batch);
  const pad3 = bStr.padStart(3, '0');
  const yr2 = String(tahun).slice(-2);
  const pfx = tw === '2' ? 'B' : 'A';
  return { tw, bStr, pad3, yr2, pfx, full: `${pfx}${pad3}/${yr2}` };
}

function toYmd(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    const p = (n) => String(n).padStart(2, '0');
    return `${val.getFullYear()}-${p(val.getMonth() + 1)}-${p(val.getDate())}`;
  }
  const s = String(val).trim();
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

async function queryPacking(conn, b, tahun) {
  const tbl = `packing_tower_${b.tw}`;
  return safeQuery(
    conn,
    `SELECT * FROM \`${tbl}\` WHERE (TRIM(batch) = ? OR batch = ?) AND (YEAR(tanggal) = ? OR YEAR(stamp) = ?) ORDER BY tanggal ASC, waktu ASC, id ASC`,
    [b.bStr, b.bStr, Number(tahun), Number(tahun)],
    tbl
  );
}

async function queryStdProd(conn, tbl, b, tahun, orderExpr) {
  const sql = `SELECT * FROM \`${tbl}\`
    WHERE (TRIM(Batch) IN (?,?) OR TRIM(Batch) LIKE CONCAT(?,'-%') OR TRIM(Batch) LIKE CONCAT(?,'.%')
       OR TRIM(Batch) LIKE CONCAT(?,' %') OR TRIM(Batch) REGEXP CONCAT('^0*', ?, '([^0-9]|$)'))
      AND (YEAR(Tanggal) = ? OR Tanggal LIKE CONCAT(?, '%') OR Tanggal LIKE CONCAT('%/', ?))
    ORDER BY ${orderExpr || 'Tanggal ASC, id ASC'}`;
  const yr = Number(tahun);
  return safeQuery(conn, sql, [b.bStr, `${b.bStr}.0`, b.bStr, b.bStr, b.bStr, b.bStr, yr, yr, yr], tbl);
}

async function queryReworkProd(conn, b, tahun) {
  const cleanNum = b.bStr.replace(/[^0-9A-Za-z]/g, '');
  const prod = await safeQuery(
    conn,
    `SELECT * FROM \`proses_rework_t${b.tw}\` WHERE (TRIM(batch) = ? OR TRIM(batch) = ?) AND YEAR(tanggal) = ? ORDER BY tanggal ASC, waktu ASC`,
    [b.bStr, cleanNum, Number(tahun)],
    `proses_rework_t${b.tw}`
  );
  const fgw = await safeQuery(
    conn,
    'SELECT * FROM `fgw_distribusi` WHERE UPPER(TRIM(batch_rework)) = ? ORDER BY tanggal_keluar ASC, id ASC',
    [b.full.toUpperCase()],
    'fgw_distribusi'
  );
  return [...prod, ...fgw];
}

async function queryDistribusi(conn, b, tahun) {
  const yr = Number(tahun);
  return safeQuery(
    conn,
    'SELECT * FROM `fgw_distribusi` WHERE UPPER(TRIM(batch)) = ? AND (tahun_produksi IS NULL OR tahun_produksi = ? OR YEAR(tanggal_produksi) = ?) ORDER BY tanggal_keluar ASC, id ASC',
    [b.full.toUpperCase(), yr, yr],
    'fgw_distribusi'
  );
}

async function queryQcTable(conn, tbl, b, tahun) {
  const cands = [...new Set([
    b.full, `${b.pfx}${b.bStr}/${b.yr2}`, `${b.pfx} ${b.pad3}/${b.yr2}`,
    `${b.pfx}${b.bStr}`, `${b.pfx}${b.pad3}`, b.bStr, b.pad3, `${b.bStr}/${b.yr2}`, `${b.pad3}/${b.yr2}`,
  ])];
  const ph = cands.map(() => '?').join(', ');
  let rows = await safeQuery(conn, `SELECT * FROM \`${tbl}\` WHERE \`Batch\` IN (${ph}) ORDER BY id ASC`, cands, tbl);
  if (rows.length === 0) {
    const pats = [`%${b.full}%`, `%${b.pad3}/${b.yr2}%`, `%${b.bStr}/${b.yr2}%`];
    rows = await safeQuery(conn, `SELECT * FROM \`${tbl}\` WHERE \`Batch\` LIKE ? OR \`Batch\` LIKE ? OR \`Batch\` LIKE ? ORDER BY id ASC`, pats, tbl);
  }
  const yrStr = String(tahun);
  return rows.filter((r) => !r.Tanggal || String(r.Tanggal).startsWith(yrStr) || String(r.Tanggal).includes(`/${yrStr}`) || String(r.Tanggal).includes(`/${b.yr2}`));
}

const isVf2Row = (r) => String(r['Nomor Box'] || '').trim().toUpperCase() === 'VF2';

async function resolveStageDates(conn, b, tahun, memo = {}) {
  const key = `dates:${b.tw}:${b.bStr}:${tahun}`;
  if (memo[key]) return memo[key];

  if (!memo.extRows) memo.extRows = await queryStdProd(conn, `extraction_tower_${b.tw}`, b, tahun, 'Tanggal ASC, `Start Extraction` ASC');
  if (!memo.packRows) memo.packRows = await queryPacking(conn, b, tahun);

  const extFirst = memo.extRows[0];
  let extractionDate = null;
  if (extFirst && extFirst.Tanggal) {
    const dt = new Date(new Date(extFirst.Tanggal).getTime() + 30000);
    if (!isNaN(dt.getTime())) {
      const p = (n) => String(n).padStart(2, '0');
      extractionDate = `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())} ${extractTime(extFirst['Start Extraction']) || '00:00'}:00`;
    } else {
      extractionDate = toYmd(extFirst.Tanggal);
    }
  }
  const packFirst = memo.packRows[0];
  const packingDate = packFirst ? toYmd(packFirst.tanggal || packFirst.stamp) : null;
  memo[key] = { extractionDate, packingDate, extRows: memo.extRows, packRows: memo.packRows };
  return memo[key];
}

module.exports = { safeQuery, batchInfo, toYmd, queryPacking, queryStdProd, queryReworkProd, queryDistribusi, queryQcTable, isVf2Row, resolveStageDates };
