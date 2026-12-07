const { units, evidence } = require('./evidence');
const { context, present } = require('./policy');
const { isVerificationComplete } = require('../services/verificationHelpers');

function buildGateBatchVariants(batch, tahun, tower) {
  const num = String(batch || '').trim();
  const pad3 = num.padStart(3, '0');
  const yr2 = String(tahun).slice(-2);
  const pfx = String(tower) === '2' ? 'B' : 'A';
  return [...new Set([num, pad3, `${pfx}${num}`, `${pfx}${pad3}`, `${pfx}${pad3}/${yr2}`, `${pfx}${num}/${yr2}`])];
}

function buildGateReason(totalAvailable, pendingBlocks) {
  if (totalAvailable === 0) {
    return 'Belum ada bukti blok Flow+PIC berwenang yang tersedia dan disetujui Manager untuk menyelesaikan batch ini.';
  }
  const preview = pendingBlocks.slice(0, 3).map((b) => `${b.flowNumber} · ${b.label}`).join(', ');
  const more = pendingBlocks.length > 3 ? `, +${pendingBlocks.length - 3} lainnya` : '';
  return `Wajib seluruh blok Flow+PIC diperiksa & disetujui Manager terlebih dahulu (${pendingBlocks.length} belum selesai: ${preview}${more}).`;
}

function summarizeGateFromSections(sections) {
  const list = Array.isArray(sections) ? sections : [];
  const available = list.filter((s) => s.approvalEligible && s.dataStatus === 'available');
  const verified = available.filter((s) => s.status === 'verified');
  const pendingBlocks = available
    .filter((s) => s.status !== 'verified')
    .map((s) => ({ id: s.id, flowNumber: s.flowNumber, label: s.label, role: s.role, status: s.status }));
  const eligible = available.length > 0 && pendingBlocks.length === 0;
  return {
    enforceable: true,
    eligible,
    totalAvailable: available.length,
    verifiedCount: verified.length,
    pendingCount: pendingBlocks.length,
    pendingBlocks,
    reason: eligible ? null : buildGateReason(available.length, pendingBlocks),
  };
}

async function evaluateFlowPicGate(connOrPool, { batch, tahun, tower }) {
  let ctx;
  try {
    ctx = context({ batch, tahun, tower });
  } catch {
    return { enforceable: false, eligible: true, totalAvailable: 0, verifiedCount: 0, pendingCount: 0, pendingBlocks: [], reason: null };
  }

  let stateRows = [];
  try {
    const [rows] = await connOrPool.query(
      'SELECT * FROM division_reviews WHERE batch=? AND tahun=? AND tower=?',
      [ctx.batch, ctx.tahun, ctx.tower]
    );
    stateRows = rows;
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  const memo = {};
  const sections = [];
  for (const unit of units.filter((u) => u.approvalEligible)) {
    const row = stateRows.find((r) => r.unit_id === unit.id);
    const rows = await evidence(connOrPool, unit, ctx, memo);
    sections.push(present({}, unit, row, rows));
  }
  return summarizeGateFromSections(sections);
}

async function safeSelect(conn, sql, params) {
  try {
    const [rows] = await conn.query(sql, params);
    return rows;
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return [];
    throw err;
  }
}

async function syncSessionLifecycleTx(conn, ctx, flowGate, action) {
  if (!flowGate.enforceable) return;
  const variants = buildGateBatchVariants(ctx.batch, ctx.tahun, ctx.tower);
  const ph = variants.map(() => '?').join(', ');
  const sessRows = await safeSelect(
    conn,
    `SELECT id, status, start_time FROM \`audit_session_state\` WHERE (\`no_batch\` IN (${ph}) OR \`session_key\` IN (${ph})) AND \`tahun\` = ? AND \`tower\` = ? ORDER BY updated_at DESC LIMIT 1`,
    [...variants, ...variants, ctx.tahun, ctx.tower]
  );
  if (sessRows.length === 0) return;

  const sess = sessRows[0];
  if ((['return', 'reopen'].includes(action) || !flowGate.eligible) && sess.status === 'completed') {
    await conn.query(
      'UPDATE `audit_session_state` SET `status` = \'running\', `end_time` = NULL WHERE id = ?',
      [sess.id]
    );
    await conn.query(
      `UPDATE \`traceability_work_orders\` SET \`status\` = 'running', \`duration\` = '', \`manual_total_waktu\` = '' WHERE \`no_batch\` IN (${ph}) AND \`tahun\` = ? AND \`tower\` = ? AND \`status\` = 'completed'`,
      [...variants, ctx.tahun, ctx.tower]
    );
    return;
  }

  if (action === 'approve' && flowGate.eligible && sess.status === 'running') {
    const verifRows = await safeSelect(
      conn,
      `SELECT * FROM \`audit_manual_verifications\` WHERE \`no_batch\` IN (${ph}) AND \`tahun\` = ? AND \`tower\` = ? LIMIT 1`,
      [...variants, ctx.tahun, ctx.tower]
    );
    if (!isVerificationComplete(verifRows[0])) return;

    const startMs = sess.start_time ? new Date(sess.start_time).getTime() : Date.now();
    const dur = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
    await conn.query(
      'UPDATE `audit_session_state` SET `status` = \'completed\', `end_time` = NOW(), `duration_seconds` = CASE WHEN `duration_seconds` = 0 THEN ? ELSE `duration_seconds` END WHERE id = ?',
      [dur, sess.id]
    );
    await conn.query(
      `UPDATE \`traceability_work_orders\` SET \`status\` = 'completed', \`duration\` = CONCAT(?, ' detik'), \`manual_total_waktu\` = CONCAT(?, ' detik') WHERE \`no_batch\` IN (${ph}) AND \`tahun\` = ? AND \`tower\` = ?`,
      [dur, dur, ...variants, ctx.tahun, ctx.tower]
    );
  }
}

async function reconcileActiveSession(pool, row, isVerifDone) {
  const flowReviewGate = row.no_batch
    ? await evaluateFlowPicGate(pool, { batch: row.no_batch, tahun: row.tahun, tower: row.tower })
    : null;
  const flowDone = !flowReviewGate || !flowReviewGate.enforceable || flowReviewGate.eligible;
  const startMs = row.start_time ? new Date(row.start_time).getTime() : Date.now();

  if (row.status === 'running' && isVerifDone && flowDone) {
    const finalSec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
    await pool.query('UPDATE `audit_session_state` SET `status` = "completed", `end_time` = NOW(), `duration_seconds` = ? WHERE `id` = ?', [finalSec, row.id]);
    Object.assign(row, { status: 'completed', duration_seconds: finalSec, elapsed_seconds: finalSec });
  } else if (row.status === 'completed' && !flowDone) {
    await pool.query('UPDATE `audit_session_state` SET `status` = "running", `end_time` = NULL WHERE `id` = ?', [row.id]);
    const variants = buildGateBatchVariants(row.no_batch, row.tahun, row.tower);
    const ph = variants.map(() => '?').join(', ');
    await pool.query(`UPDATE \`traceability_work_orders\` SET \`status\` = 'running', \`duration\` = '', \`manual_total_waktu\` = '' WHERE \`no_batch\` IN (${ph}) AND \`tahun\` = ? AND \`tower\` = ? AND \`status\` = 'completed'`, [...variants, row.tahun, row.tower]);
    const sec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    Object.assign(row, { status: 'running', end_time: null, elapsed_seconds: sec, duration_seconds: sec });
  } else if (row.status === 'running' && row.start_time) {
    const sec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    Object.assign(row, { elapsed_seconds: sec, duration_seconds: sec });
  } else {
    row.elapsed_seconds = row.duration_seconds || 0;
  }
  return flowReviewGate;
}

module.exports = {
  buildGateBatchVariants,
  summarizeGateFromSections,
  evaluateFlowPicGate,
  syncSessionLifecycleTx,
  reconcileActiveSession,
};
