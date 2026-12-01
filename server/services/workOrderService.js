const pool = require('../db');
const { initWorkOrderTable, seedDefaultWorkOrders, upsertWorkOrder } = require('./workOrderInit');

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

function normalizeBatchKey(b) {
  if (!b) return '';
  return String(b).trim().toLowerCase().replace(/^[a-z]/, '');
}

async function getAllWorkOrders() {
  const [rows] = await pool.query('SELECT * FROM `traceability_work_orders` ORDER BY `code` DESC, `created_at` DESC');
  let sessions = [];
  try {
    const [sessRows] = await pool.query('SELECT * FROM `audit_session_state`');
    sessions = sessRows;
  } catch (_) {}

  const sessionMap = new Map();
  sessions.forEach(sess => {
    const yr = Number(sess.tahun || 2026);
    const tw = String(sess.tower || '1').trim();
    if (sess.no_batch) {
      sessionMap.set(`${sess.no_batch.trim()}|${yr}|${tw}`, sess);
      sessionMap.set(`${normalizeBatchKey(sess.no_batch)}|${yr}|${tw}`, sess);
    }
    if (sess.session_key) {
      sessionMap.set(sess.session_key.trim(), sess);
    }
  });

  return rows.map(r => {
    const wo = mapRowToWorkOrder(r);
    const compositeKey = `${wo.noBatch}|${wo.tahun}|${wo.tower}`;
    const normCompositeKey = `${normalizeBatchKey(wo.noBatch)}|${wo.tahun}|${wo.tower}`;
    const exactSessionKey = `${wo.noBatch}::${wo.tahun}::${wo.tower}`;
    const liveSess = sessionMap.get(exactSessionKey) || sessionMap.get(compositeKey) || sessionMap.get(normCompositeKey);
    if (liveSess) {
      if (liveSess.status === 'running') {
        wo.status = 'running';
        if (!wo.timer) wo.timer = {};
        wo.timer.status = 'running';
        wo.timer.startTime = liveSess.start_time;
        wo.timer.endTime = null;
        if (liveSess.start_time) {
          const t0 = new Date(liveSess.start_time).getTime();
          wo.timer.elapsedSeconds = Math.max(0, Math.floor((Date.now() - t0) / 1000));
        }
      } else if (liveSess.status === 'completed') {
        wo.status = 'completed';
        if (!wo.timer) wo.timer = {};
        wo.timer.status = 'completed';
        wo.timer.endTime = liveSess.end_time;
        wo.timer.elapsedSeconds = liveSess.duration_seconds || wo.timer.elapsedSeconds || 0;
      } else if (liveSess.status === 'idle') {
        wo.status = 'draft';
        if (!wo.timer) wo.timer = {};
        wo.timer.status = 'idle';
        wo.timer.startTime = null;
        wo.timer.endTime = null;
        wo.timer.elapsedSeconds = 0;
      }
    }
    return wo;
  });
}

async function handleUpsert(wo) {
  const row = await upsertWorkOrder(wo);
  return row ? mapRowToWorkOrder(row) : null;
}

async function deleteWorkOrder(id) {
  if (!id) return false;
  await pool.query('DELETE FROM `traceability_work_orders` WHERE `id` = ?', [id]);
  return true;
}

module.exports = {
  initWorkOrderTable,
  seedDefaultWorkOrders,
  getAllWorkOrders,
  upsertWorkOrder: handleUpsert,
  deleteWorkOrder
};
