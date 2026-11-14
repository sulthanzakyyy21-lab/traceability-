const pool = require('../db');
const defaultWorkOrders = require('./workOrderDefaults');

async function initWorkOrderTable() {
  const sql = `
  CREATE TABLE IF NOT EXISTS \`traceability_work_orders\` (
    \`id\` VARCHAR(64) PRIMARY KEY,
    \`code\` VARCHAR(32) NOT NULL,
    \`no_batch\` VARCHAR(64) NOT NULL,
    \`tower\` VARCHAR(10) NOT NULL DEFAULT '1',
    \`tahun\` INT NOT NULL DEFAULT 2026,
    \`jenis\` VARCHAR(20) NOT NULL DEFAULT 'Backward',
    \`area\` VARCHAR(100) NOT NULL DEFAULT 'SJA Sukodono',
    \`tanggal_pelaksanaan\` VARCHAR(100) NULL,
    \`pic_pelaksana\` VARCHAR(100) NULL,
    \`fstl\` VARCHAR(100) NULL,
    \`auditor\` TEXT NULL,
    \`auditee\` TEXT NULL,
    \`scenario\` TEXT NULL,
    \`gambar_produk\` TEXT NULL,
    \`catatan\` TEXT NULL,
    \`status\` VARCHAR(20) NOT NULL DEFAULT 'completed',
    \`manual_waktu_start\` VARCHAR(20) NULL,
    \`manual_waktu_end\` VARCHAR(20) NULL,
    \`manual_total_waktu\` VARCHAR(50) NULL,
    \`duration\` VARCHAR(50) NULL,
    \`timer_data\` JSON NULL,
    \`forward_data\` JSON NULL,
    \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;
  try {
    await pool.query(sql);
    await seedDefaultWorkOrders();
  } catch (err) {
    console.error('[WorkOrderService] initWorkOrderTable error:', err.message);
  }
}

async function seedDefaultWorkOrders() {
  try {
    const [rows] = await pool.query('SELECT COUNT(*) as cnt FROM `traceability_work_orders`');
    if (rows[0].cnt > 0) return;

    for (const d of defaultWorkOrders) {
      await upsertWorkOrder(d);
    }
  } catch (err) {
    console.error('[WorkOrderService] seedDefaultWorkOrders error:', err.message);
  }
}

function mapRowToWorkOrder(r) {
  let timerData = null;
  let forwardData = null;
  try { timerData = typeof r.timer_data === 'string' ? JSON.parse(r.timer_data) : r.timer_data; } catch (_) {}
  try { forwardData = typeof r.forward_data === 'string' ? JSON.parse(r.forward_data) : r.forward_data; } catch (_) {}

  return {
    id: r.id,
    code: r.code,
    noBatch: r.no_batch,
    targetBatch: r.no_batch,
    tower: String(r.tower || '1'),
    tahun: Number(r.tahun || 2026),
    jenis: r.jenis || 'Backward',
    area: r.area || 'SJA Sukodono',
    tanggalPelaksanaan: r.tanggal_pelaksanaan || '',
    picPelaksana: r.pic_pelaksana || '',
    fstl: r.fstl || '',
    auditor: r.auditor || '',
    auditee: r.auditee || '',
    scenario: r.scenario || '',
    gambarProduk: r.gambar_produk || '',
    catatan: r.catatan || '',
    status: r.status || 'draft',
    manualWaktuStart: r.manual_waktu_start || '',
    manualWaktuEnd: r.manual_waktu_end || '',
    manualTotalWaktu: r.manual_total_waktu || '',
    duration: r.duration || '',
    timer: timerData || { status: r.status, elapsedSeconds: 0 },
    forward: forwardData || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

async function getAllWorkOrders() {
  const [rows] = await pool.query('SELECT * FROM `traceability_work_orders` ORDER BY `code` DESC, `created_at` DESC');
  return rows.map(mapRowToWorkOrder);
}

async function upsertWorkOrder(wo) {
  if (!wo || !wo.id) return null;
  const sql = `
    INSERT INTO \`traceability_work_orders\` (
      \`id\`, \`code\`, \`no_batch\`, \`tower\`, \`tahun\`, \`jenis\`, \`area\`,
      \`tanggal_pelaksanaan\`, \`pic_pelaksana\`, \`fstl\`, \`auditor\`, \`auditee\`,
      \`scenario\`, \`gambar_produk\`, \`catatan\`, \`status\`, \`manual_waktu_start\`,
      \`manual_waktu_end\`, \`manual_total_waktu\`, \`duration\`, \`timer_data\`, \`forward_data\`
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`code\` = VALUES(\`code\`),
      \`no_batch\` = VALUES(\`no_batch\`),
      \`tower\` = VALUES(\`tower\`),
      \`tahun\` = VALUES(\`tahun\`),
      \`jenis\` = VALUES(\`jenis\`),
      \`area\` = VALUES(\`area\`),
      \`tanggal_pelaksanaan\` = VALUES(\`tanggal_pelaksanaan\`),
      \`pic_pelaksana\` = VALUES(\`pic_pelaksana\`),
      \`fstl\` = VALUES(\`fstl\`),
      \`auditor\` = VALUES(\`auditor\`),
      \`auditee\` = VALUES(\`auditee\`),
      \`scenario\` = VALUES(\`scenario\`),
      \`gambar_produk\` = VALUES(\`gambar_produk\`),
      \`catatan\` = VALUES(\`catatan\`),
      \`status\` = VALUES(\`status\`),
      \`manual_waktu_start\` = VALUES(\`manual_waktu_start\`),
      \`manual_waktu_end\` = VALUES(\`manual_waktu_end\`),
      \`manual_total_waktu\` = VALUES(\`manual_total_waktu\`),
      \`duration\` = VALUES(\`duration\`),
      \`timer_data\` = VALUES(\`timer_data\`),
      \`forward_data\` = VALUES(\`forward_data\`);
  `;

  const params = [
    wo.id,
    wo.code || wo.id,
    wo.noBatch || wo.targetBatch || '-',
    String(wo.tower || '1'),
    Number(wo.tahun || 2026),
    wo.jenis || 'Backward',
    wo.area || 'SJA Sukodono',
    wo.tanggalPelaksanaan || '',
    wo.picPelaksana || '',
    wo.fstl || '',
    wo.auditor || '',
    wo.auditee || '',
    wo.scenario || '',
    wo.gambarProduk || '',
    wo.catatan || '',
    wo.status || 'draft',
    wo.manualWaktuStart || '',
    wo.manualWaktuEnd || '',
    wo.manualTotalWaktu || wo.duration || '',
    wo.duration || wo.manualTotalWaktu || '',
    wo.timer ? JSON.stringify(wo.timer) : null,
    wo.forward ? JSON.stringify(wo.forward) : null
  ];

  await pool.query(sql, params);
  const [rows] = await pool.query('SELECT * FROM `traceability_work_orders` WHERE `id` = ?', [wo.id]);
  return rows.length > 0 ? mapRowToWorkOrder(rows[0]) : null;
}

async function deleteWorkOrder(id) {
  if (!id) return false;
  await pool.query('DELETE FROM `traceability_work_orders` WHERE `id` = ?', [id]);
  return true;
}

module.exports = {
  initWorkOrderTable,
  getAllWorkOrders,
  upsertWorkOrder,
  deleteWorkOrder
};

