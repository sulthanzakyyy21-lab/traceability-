const { recordAuditLog } = require('../services/auditLogService');
const { units, evidence } = require('./evidence');
const { divisions, isManager, allowed, present, transition, digest, summarize, fail } = require('./policy');
const { buildGateBatchVariants, evaluateFlowPicGate, syncSessionLifecycleTx } = require('./completionGate');

const DIVISION_META = [
  { role: 'produksi', label: 'Produksi', paramField: 'helper_packing', paramStatus: 'status_produksi', paramLabel: 'Nama Helper Packing' },
  { role: 'qc', label: 'QC', paramField: null, paramStatus: null, paramLabel: null },
  { role: 'pa', label: 'PA', paramField: 'konsentrasi_lye', paramStatus: 'status_pa', paramLabel: 'Konsentrasi Lye' },
  { role: 'fgw', label: 'FGW', paramField: null, paramStatus: null, paramLabel: null },
  { role: 'rmw', label: 'RMW', paramField: null, paramStatus: null, paramLabel: null },
];

async function fetchManualVerification(conn, ctx) {
  try {
    const variants = buildGateBatchVariants(ctx.batch, ctx.tahun, ctx.tower);
    const ph = variants.map(() => '?').join(', ');
    const [rows] = await conn.query(
      `SELECT * FROM \`audit_manual_verifications\` WHERE \`no_batch\` IN (${ph}) AND \`tahun\` = ? AND \`tower\` = ? LIMIT 1`,
      [...variants, ctx.tahun, ctx.tower]
    );
    return rows[0] || null;
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return null;
    throw err;
  }
}

function isParamConfirmed(meta, manualVerif) {
  if (!meta.paramField) return true;
  if (!manualVerif) return false;
  return Boolean(String(manualVerif[meta.paramField] || '').trim() && manualVerif[meta.paramStatus] === 'verified');
}

function summarizeDivisions(actor, sections, manualVerif) {
  const list = Array.isArray(sections) ? sections : [];
  return DIVISION_META.map((meta) => {
    const eligible = list.filter((s) => s.role === meta.role && s.approvalEligible);
    const available = eligible.filter((s) => s.dataStatus === 'available');
    const verified = available.filter((s) => s.status === 'verified');
    const submitted = available.filter((s) => s.status === 'submitted');
    const draft = available.filter((s) => s.status === 'draft');
    const returned = available.filter((s) => s.status === 'returned');
    const fieldParamReady = isParamConfirmed(meta, manualVerif);
    const completed = available.length > 0 && verified.length === available.length && fieldParamReady;
    const allSubmitted = available.length > 0 && submitted.length > 0 && draft.length === 0 && returned.length === 0;
    const isOwnManager = isManager(actor);
    const hasSameSubmitter = isOwnManager && submitted.some((s) => Number(s.submitted_by) === Number(actor?.id));
    const latestVerified = verified.find((s) => s.reviewer) || null;
    return {
      role: meta.role,
      label: meta.label,
      eligibleBlocks: eligible.length,
      totalAvailable: available.length,
      verifiedCount: verified.length,
      submittedCount: submitted.length,
      draftCount: draft.length,
      returnedCount: returned.length,
      fieldParamRequired: Boolean(meta.paramField),
      fieldParamLabel: meta.paramLabel,
      fieldParamReady,
      completed,
      readyForManager: allSubmitted && fieldParamReady,
      hasSameSubmitter,
      canApprove: Boolean(isOwnManager && allSubmitted && fieldParamReady && !hasSameSubmitter),
      canReturn: Boolean(isOwnManager && submitted.length > 0 && !hasSameSubmitter),
      reviewer: completed ? (latestVerified?.reviewer || null) : null,
      reviewed_at: completed ? (latestVerified?.reviewed_at || null) : null,
    };
  });
}

async function applyDivisionDecision(conn, ctx, req) {
  if (!isManager(req.user)) {
    fail(403, 'Keputusan persetujuan checklist divisi hanya dimiliki oleh Manager.');
  }
  const { action, revisions, reason, role: requestedRole } = req.body || {};
  if (!['approve', 'return'].includes(action)) {
    fail(400, 'Aksi persetujuan divisi tidak valid (gunakan approve atau return).');
  }
  if (action === 'return' && (!reason || typeof reason !== 'string' || !reason.trim() || reason.length > 255)) {
    fail(400, 'Isi alasan pengembalian, maksimal 255 karakter.');
  }

  const role = requestedRole ? String(requestedRole).trim().toLowerCase() : req.user.role;
  if (!divisions.includes(role)) {
    fail(400, 'Pilih divisi tujuan yang valid (produksi, qc, pa, fgw, atau rmw).');
  }
  const meta = DIVISION_META.find((d) => d.role === role);
  const manualVerif = await fetchManualVerification(conn, ctx);
  if (action === 'approve' && meta && !isParamConfirmed(meta, manualVerif)) {
    fail(409, `Parameter lapangan "${meta.paramLabel}" belum diisi & dikonfirmasi oleh Staff/SPV ${meta.label}.`);
  }

  const ownEligible = units.filter((u) => u.approvalEligible && u.role === role);
  const memo = {};
  const locked = [];
  const where = ' WHERE batch=? AND tahun=? AND tower=? AND unit_id=?';

  for (const unit of ownEligible) {
    const rows = await evidence(conn, unit, ctx, memo);
    if (!digest(rows)) continue;
    const key = [ctx.batch, ctx.tahun, ctx.tower, unit.id];
    await conn.query(
      'INSERT INTO division_reviews(batch,tahun,tower,unit_id) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE unit_id=VALUES(unit_id)',
      key
    );
    const [[before]] = await conn.query('SELECT * FROM division_reviews' + where + ' FOR UPDATE', key);
    const view = present(req.user, unit, before, rows);
    if (revisions && typeof revisions === 'object' && revisions[unit.id] !== undefined && revisions[unit.id] !== view.revision) {
      fail(409, `Data atau status blok ${unit.label} telah berubah. Muat ulang dan periksa kembali.`);
    }
    locked.push({ unit, key, before, rows, view });
  }

  if (locked.length === 0) fail(409, 'Belum ada blok data tersedia di departemen Anda untuk diproses.');

  if (action === 'approve') {
    const unsubmitted = locked.filter((item) => !['submitted', 'verified'].includes(item.view.status));
    if (unsubmitted.length > 0) {
      fail(409, `Masih ada ${unsubmitted.length} blok belum diajukan oleh Staff/SPV (${unsubmitted.map((i) => i.unit.label).join(', ')}).`);
    }
  }

  const targets = locked.filter((item) => item.view.status === 'submitted');
  if (targets.length === 0) {
    fail(409, action === 'approve' ? 'Seluruh blok checklist divisi ini sudah disetujui Manager.' : 'Tidak ada blok menunggu persetujuan untuk dikembalikan.');
  }

  const remark = action === 'return' ? reason.trim() : null;
  for (const { unit, key, before, rows, view } of targets) {
    const nextStatus = transition(req.user, unit, view.status, action, before.submitted_by, reason);
    const reviewer = nextStatus === 'verified' ? req.user.username : null;
    await conn.query(
      "UPDATE division_reviews SET status=?,digest=?,version=version+1,submitted_by=?,reviewer=?,reviewed_at=IF(?='verified',NOW(),NULL),reason=?" + where,
      [nextStatus, digest(rows), before.submitted_by, reviewer, nextStatus, remark, ...key]
    );
    const [[after]] = await conn.query('SELECT * FROM division_reviews' + where, key);
    await recordAuditLog({
      conn, throwOnError: true, userId: req.user.id, username: req.user.username, role,
      action: action === 'approve' ? 'REVIEW_APPROVE_DIVISION' : 'REVIEW_RETURN_DIVISION',
      tableName: 'division_reviews', recordId: key.join(':'),
      beforeData: before, afterData: { ...after, job_level: req.user.job_level },
      reason: remark, ipAddress: req.ip,
    });
  }

  const [state] = await conn.query('SELECT * FROM division_reviews WHERE batch=? AND tahun=? AND tower=?', [ctx.batch, ctx.tahun, ctx.tower]);
  const sections = [];
  for (const unit of units) {
    const row = state.find((r) => r.unit_id === unit.id);
    sections.push(present(req.user, unit, row, await evidence(conn, unit, ctx, memo)));
  }
  const flowGate = await evaluateFlowPicGate(conn, ctx);
  await syncSessionLifecycleTx(conn, ctx, flowGate, action);
  return {
    context: ctx,
    updatedCount: targets.length,
    summary: summarize(sections),
    divisions: summarizeDivisions(req.user, sections, manualVerif),
    flowReviewGate: flowGate,
    sections,
  };
}

module.exports = { DIVISION_META, fetchManualVerification, summarizeDivisions, applyDivisionDecision };
