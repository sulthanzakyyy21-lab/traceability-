const pool = require('../db');
const { migrateVerificationSchema } = require('../db/migrations/migrateVerificationSchema');
const { recordAuditLog } = require('./auditLogService');
const {
  createHttpError,
  isVerificationComplete,
  validateDivisionRequest,
  resolveAuditActionAndReason,
} = require('./verificationHelpers');
const { buildDivisionUpdate, syncRelatedStatusTx } = require('./verificationTxHelpers');

async function initVerificationTable() {
  try {
    await migrateVerificationSchema();
  } catch (err) {
    console.error('[VerificationService] Init table error:', err.message);
  }
}

async function getVerification(batch, tahun, tower) {
  try {
    const cleanBatch = String(batch || '').trim();
    const cleanYear = parseInt(tahun, 10) || 2026;
    const cleanTower = String(tower || '1').trim();
    const [rows] = await pool.query(
      'SELECT * FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = ? AND `tower` = ? LIMIT 1',
      [cleanBatch, cleanYear, cleanTower]
    );
    return rows.length > 0 ? rows[0] : null;
  } catch (err) {
    console.error('[VerificationService] getVerification error:', err.message);
    return null;
  }
}

async function saveVerification(payload, actor, auditMeta = {}) {
  validateDivisionRequest(actor, payload);

  const cleanBatch = String(payload.no_batch || '').trim();
  if (!cleanBatch) throw createHttpError(400, 'no_batch wajib diisi.');
  const cleanYear = parseInt(payload.tahun, 10) || 2026;
  const cleanTower = String(payload.tower || '1').trim();

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [insRes] = await conn.query(
      `INSERT IGNORE INTO \`audit_manual_verifications\`
         (\`no_batch\`, \`tahun\`, \`tower\`, \`status_pa\`, \`status_produksi\`, \`verified_at\`)
       VALUES (?, ?, ?, 'draft', 'draft', NULL)`,
      [cleanBatch, cleanYear, cleanTower]
    );
    const isNewRow = insRes.affectedRows === 1;

    const [lockedRows] = await conn.query(
      'SELECT * FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = ? AND `tower` = ? LIMIT 1 FOR UPDATE',
      [cleanBatch, cleanYear, cleanTower]
    );
    const existing = lockedRows[0];
    const beforeData = isNewRow ? null : { ...existing };

    const { sets, params, durSec, action } = buildDivisionUpdate(actor, payload, existing);
    await conn.query(
      `UPDATE \`audit_manual_verifications\` SET ${sets.join(', ')} WHERE \`id\` = ?`,
      [...params, existing.id]
    );

    const [afterRows] = await conn.query('SELECT * FROM `audit_manual_verifications` WHERE `id` = ? LIMIT 1', [existing.id]);
    let verified = afterRows[0];
    const isComplete = isVerificationComplete(verified);

    if (isComplete && !verified.verified_at) {
      await conn.query('UPDATE `audit_manual_verifications` SET `verified_at` = NOW() WHERE `id` = ?', [existing.id]);
      const [reRead] = await conn.query('SELECT * FROM `audit_manual_verifications` WHERE `id` = ? LIMIT 1', [existing.id]);
      verified = reRead[0];
    } else if (!isComplete && verified.verified_at) {
      await conn.query('UPDATE `audit_manual_verifications` SET `verified_at` = NULL WHERE `id` = ?', [existing.id]);
      const [reRead] = await conn.query('SELECT * FROM `audit_manual_verifications` WHERE `id` = ? LIMIT 1', [existing.id]);
      verified = reRead[0];
    }

    await syncRelatedStatusTx(conn, { cleanBatch, durSec, verified, isComplete, action, actorRole: actor.role });

    const { auditAction, reason } = resolveAuditActionAndReason({
      actor,
      action,
      batch: cleanBatch,
      verified,
      isComplete,
      reason: payload.reason,
    });

    await recordAuditLog({
      userId: actor.id,
      username: actor.username,
      role: actor.role,
      action: auditAction,
      tableName: 'audit_manual_verifications',
      recordId: cleanBatch,
      beforeData,
      afterData: verified,
      ipAddress: auditMeta.ipAddress || null,
      reason,
      conn,
      throwOnError: true,
    });

    await conn.commit();
    return verified;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function resetVerification(batch, tahun, tower, actor, auditMeta = {}) {
  const cleanBatch = String(batch || '').trim();
  if (!cleanBatch) throw createHttpError(400, 'no_batch wajib diisi.');
  const cleanYear = parseInt(tahun, 10) || 2026;
  const cleanTower = String(tower || '1').trim();
  const numOnly = cleanBatch.replace(/^[a-zA-Z]/, '');
  const withA = cleanBatch.startsWith('A') ? cleanBatch : `A${cleanBatch}`;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [beforeRows] = await conn.query(
      'SELECT * FROM `audit_manual_verifications` WHERE `no_batch` IN (?, ?, ?) AND `tahun` = ? AND `tower` = ? FOR UPDATE',
      [cleanBatch, numOnly, withA, cleanYear, cleanTower]
    );

    const [delRes] = await conn.query(
      'DELETE FROM `audit_manual_verifications` WHERE `no_batch` IN (?, ?, ?) AND `tahun` = ? AND `tower` = ?',
      [cleanBatch, numOnly, withA, cleanYear, cleanTower]
    );

    await conn.query(
      "UPDATE `audit_session_state` SET `status` = 'idle', `start_time` = NULL, `end_time` = NULL, `duration_seconds` = 0 WHERE `no_batch` IN (?, ?, ?) OR `session_key` IN (?, ?, ?)",
      [cleanBatch, numOnly, withA, cleanBatch, numOnly, withA]
    );

    await conn.query(
      "UPDATE `traceability_work_orders` SET `status` = 'draft', `duration` = '', `manual_total_waktu` = '', `timer_data` = JSON_OBJECT('status', 'idle', 'elapsedSeconds', 0, 'startTime', null, 'endTime', null, 'intervalId', null) WHERE `no_batch` IN (?, ?, ?)",
      [cleanBatch, numOnly, withA]
    );

    await recordAuditLog({
      userId: actor?.id || null,
      username: actor?.username || 'system',
      role: actor?.role || 'system',
      action: 'RESET_VERIF',
      tableName: 'audit_manual_verifications',
      recordId: cleanBatch,
      beforeData: beforeRows,
      afterData: null,
      ipAddress: auditMeta.ipAddress || null,
      reason: `Reset verifikasi manual batch ${cleanBatch} (Tower ${cleanTower})`,
      conn,
      throwOnError: true,
    });

    await conn.commit();
    return { deleted: delRes.affectedRows, beforeCount: beforeRows.length };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  initVerificationTable,
  getVerification,
  saveVerification,
  resetVerification,
};
