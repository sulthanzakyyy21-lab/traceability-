const pool = require('../db');

function formatBatchCode(tower, batch, tahun) {
  const prefix = String(tower) === '2' ? 'B' : 'A';
  const yr2 = String(tahun).slice(-2);
  const numStr = String(parseInt(batch, 10)).padStart(3, '0');
  return `${prefix}${numStr}/${yr2}`;
}

async function checkBatchExists({ tower, tahun, batch }) {
  const packingTable = String(tower) === '2' ? 'packing_tower_2' : 'packing_tower_1';
  const formattedBatch = formatBatchCode(tower, batch, tahun);

  const [rows] = await pool.execute(
    `SELECT
       COUNT(*) AS rowCount,
       GROUP_CONCAT(DISTINCT NULLIF(TRIM(nama_produk), '') SEPARATOR ', ') AS namaProduk,
       COALESCE(MIN(tanggal), DATE(MIN(stamp))) AS tanggal,
       COALESCE(SUM(ok_box), 0) AS totalOkBox,
       COALESCE(SUM(hold_box), 0) AS totalHoldBox,
       COALESCE(SUM(bo_box), 0) AS totalBoBox
     FROM \`${packingTable}\`
     WHERE batch = ? AND (YEAR(tanggal) = ? OR YEAR(stamp) = ?)`,
    [batch, tahun, tahun]
  );

  const info = rows[0] || {};
  const rowCount = Number(info.rowCount || 0);
  const exists = rowCount > 0;

  return {
    exists,
    formattedBatch,
    batch: Number(batch),
    tahun: Number(tahun),
    tower: String(tower),
    table: packingTable,
    rowCount,
    namaProduk: exists ? (info.namaProduk || '-') : null,
    tanggal: exists ? (info.tanggal || null) : null,
    totalOkBox: exists ? Number(info.totalOkBox || 0) : 0,
    totalHoldBox: exists ? Number(info.totalHoldBox || 0) : 0,
    totalBoBox: exists ? Number(info.totalBoBox || 0) : 0,
  };
}

async function getAvailableBatches({ tower, tahun, q = '', limit = 8 }) {
  const packingTable = String(tower) === '2' ? 'packing_tower_2' : 'packing_tower_1';
  const digitsOnly = String(q || '').replace(/\D+/g, '');
  const safeLimit = Math.min(20, Math.max(1, Number(limit) || 8));

  const params = [tahun, tahun];
  let searchSql = '';
  if (digitsOnly) {
    searchSql = ' AND CAST(batch AS CHAR) LIKE ?';
    params.push(`%${digitsOnly}%`);
  }
  params.push(safeLimit);

  const [rows] = await pool.query(
    `SELECT
       batch,
       MAX(NULLIF(TRIM(nama_produk), '')) AS namaProduk,
       COALESCE(MAX(tanggal), DATE(MAX(stamp))) AS tanggal,
       COALESCE(SUM(ok_box), 0) AS totalOkBox,
       COALESCE(SUM(hold_box), 0) AS totalHoldBox,
       COALESCE(SUM(bo_box), 0) AS totalBoBox
     FROM \`${packingTable}\`
     WHERE batch IS NOT NULL
       AND (YEAR(tanggal) = ? OR YEAR(stamp) = ?)${searchSql}
     GROUP BY batch
     ORDER BY COALESCE(MAX(tanggal), DATE(MAX(stamp))) DESC, batch DESC
     LIMIT ?`,
    params
  );

  return rows.map((r) => ({
    batch: Number(r.batch),
    formattedBatch: formatBatchCode(tower, r.batch, tahun),
    namaProduk: r.namaProduk || '-',
    tanggal: r.tanggal || null,
    totalOkBox: Number(r.totalOkBox || 0),
    totalHoldBox: Number(r.totalHoldBox || 0),
    totalBoBox: Number(r.totalBoBox || 0),
  }));
}

module.exports = {
  formatBatchCode,
  checkBatchExists,
  getAvailableBatches,
};

