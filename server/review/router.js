const express = require('express');
const pool = require('../db');
const { verifyToken } = require('../middleware/auth');
const { recordAuditLog } = require('../services/auditLogService');
const { units, evidence } = require('./evidence');
const { isManager, allowed, context, present, transition, digest, summarize, fail } = require('./policy');
const { summarizeGateFromSections, evaluateFlowPicGate, syncSessionLifecycleTx } = require('./completionGate');
const { fetchManualVerification, summarizeDivisions, applyDivisionDecision } = require('./divisionDecision');

const router = express.Router();

router.use(verifyToken, (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!allowed(req.user) && !['admin', 'viewer'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Divisi atau jabatan belum ditetapkan. Hubungi Admin.' });
  }
  return next();
});

function transaction(fn) {
  return async (req, res) => {
    let conn;
    try {
      const ctx = context(req.method === 'GET' ? req.query : req.body);
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const result = await fn(conn, ctx, req);
      await conn.commit();
      return res.json(result);
    } catch (err) {
      if (conn) await conn.rollback();
      if (!err.statusCode) console.error('[DivisionReview]', err.code || err.name);
      return res.status(err.statusCode || 503).json({
        error: err.statusCode ? err.message : 'Tidak dapat memuat atau menyimpan verifikasi di database.',
      });
    } finally {
      conn?.release();
    }
  };
}

router.get('/', transaction(async (conn, ctx, req) => {
  const [state] = await conn.query(
    'SELECT * FROM division_reviews WHERE batch=? AND tahun=? AND tower=?',
    [ctx.batch, ctx.tahun, ctx.tower]
  );
  const memo = {};
  const sections = [];
  for (const unit of units) {
    const row = state.find((r) => r.unit_id === unit.id);
    sections.push(present(req.user, unit, row, await evidence(conn, unit, ctx, memo)));
  }
  const manualVerif = await fetchManualVerification(conn, ctx);
  return {
    context: ctx,
    summary: summarize(sections),
    divisions: summarizeDivisions(req.user, sections, manualVerif),
    flowReviewGate: summarizeGateFromSections(sections),
    sections,
  };
}));

router.post('/division', transaction((conn, ctx, req) => applyDivisionDecision(conn, ctx, req)));

router.post('/:unit', transaction(async (conn, ctx, req) => {
  const unit = units.find((u) => u.id === req.params.unit);
  if (!unit) fail(404, 'Blok pemeriksaan tidak ditemukan.');
  if (!unit.approvalEligible) fail(403, unit.unmappedReason || 'Blok ini belum bisa disetujui.');
  if ((!isManager(req.user) && unit.role !== req.user.role) || !allowed(req.user)) fail(403, 'Bukan bagian departemen Anda.');

  const { action, revision, reason } = req.body || {};
  const key = [ctx.batch, ctx.tahun, ctx.tower, unit.id];
  await conn.query(
    'INSERT INTO division_reviews(batch,tahun,tower,unit_id) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE unit_id=VALUES(unit_id)',
    key
  );
  const where = ' WHERE batch=? AND tahun=? AND tower=? AND unit_id=?';
  const [[before]] = await conn.query('SELECT * FROM division_reviews' + where + ' FOR UPDATE', key);
  const rows = await evidence(conn, unit, ctx);
  const view = present(req.user, unit, before, rows);

  if (revision !== view.revision) fail(409, 'Data atau status telah berubah. Muat ulang dan periksa kembali.');

  const status = transition(req.user, unit, view.status, action, before.submitted_by, reason);
  const submitter = action === 'submit' ? req.user.id : before.submitted_by;
  const remark = ['return', 'reopen'].includes(action) ? reason.trim() : null;
  const reviewer = status === 'verified' ? req.user.username : null;

  await conn.query(
    "UPDATE division_reviews SET status=?,digest=?,version=version+1,submitted_by=?,reviewer=?,reviewed_at=IF(?='verified',NOW(),NULL),reason=?" + where,
    [status, digest(rows), submitter, reviewer, status, remark, ...key]
  );
  const [[after]] = await conn.query('SELECT * FROM division_reviews' + where, key);

  await recordAuditLog({
    conn,
    throwOnError: true,
    userId: req.user.id,
    username: req.user.username,
    role: req.user.role,
    action: 'REVIEW_' + String(action || '').toUpperCase(),
    tableName: 'division_reviews',
    recordId: key.join(':'),
    beforeData: before,
    afterData: { ...after, job_level: req.user.job_level },
    reason: remark,
    ipAddress: req.ip,
  });

  const flowGate = await evaluateFlowPicGate(conn, ctx);
  await syncSessionLifecycleTx(conn, ctx, flowGate, action);

  return { section: present(req.user, unit, after, rows), flowReviewGate: flowGate };
}));

module.exports = router;
