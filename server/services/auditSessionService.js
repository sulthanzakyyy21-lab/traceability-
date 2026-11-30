const pool = require('../db');
const { getVerification } = require('./verificationService');
const { initSessionTable } = require('./sessionInit');

function getBatchVariants(b) {
  const clean = String(b || '').trim();
  const numOnly = clean.replace(/^[a-zA-Z]/, '');
  const withA = clean.startsWith('A') ? clean : `A${clean}`;
  return [clean, numOnly, withA];
}

async function getActiveSession(filter = {}) {
  try {
    const cleanBatch = filter.no_batch ? String(filter.no_batch).trim() : null;
    let row = null;

    if (cleanBatch) {
      const [rows] = await pool.query(
        'SELECT * FROM `audit_session_state` WHERE `no_batch` = ? OR `session_key` = ? ORDER BY `updated_at` DESC LIMIT 1',
        [cleanBatch, cleanBatch]
      );
      if (rows.length > 0) row = rows[0];
    }

    if (!row) {
      const [rows] = await pool.query(
        'SELECT * FROM `audit_session_state` WHERE `status` = ? ORDER BY `updated_at` DESC LIMIT 1',
        ['running']
      );
      if (rows.length > 0) {
        row = rows[0];
      } else {
        const [curr] = await pool.query('SELECT * FROM `audit_session_state` WHERE `session_key` = "current" LIMIT 1');
        if (curr.length > 0) row = curr[0];
      }
    }

    if (!row) {
      return {
        session_key: cleanBatch || 'current',
        no_batch: cleanBatch || '',
        tahun: parseInt(filter.tahun, 10) || 2026,
        tower: String(filter.tower || '1').trim(),
        status: 'idle',
        start_time: null,
        end_time: null,
        elapsed_seconds: 0,
        duration_seconds: 0,
        started_by: null,
        verification: null
      };
    }

    const verification = await getVerification(row.no_batch, row.tahun, row.tower);
    const isVerifDone = Boolean(
      verification?.konsentrasi_lye && verification?.helper_packing &&
      verification?.status_pa === 'verified' && verification?.status_produksi === 'verified'
    );

    if (row.status === 'running' && isVerifDone) {
      const startMs = row.start_time ? new Date(row.start_time).getTime() : Date.now();
      const finalSec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
      await pool.query(
        'UPDATE `audit_session_state` SET `status` = "completed", `end_time` = NOW(), `duration_seconds` = ? WHERE `id` = ?',
        [finalSec, row.id]
      );
      row.status = 'completed';
      row.duration_seconds = finalSec;
      row.elapsed_seconds = finalSec;
    } else if (row.status === 'running' && row.start_time) {
      const startMs = new Date(row.start_time).getTime();
      row.elapsed_seconds = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      row.duration_seconds = row.elapsed_seconds;
    } else {
      row.elapsed_seconds = row.duration_seconds || 0;
    }

    return { ...row, verification };
  } catch (err) {
    console.error('[AuditSessionService] getActiveSession error:', err.message);
    return null;
  }
}

async function startSession({ no_batch, tahun, tower, user }) {
  const cleanBatch = String(no_batch || 'A370/26').trim();
  const cleanYear = parseInt(tahun, 10) || 2026;
  const cleanTower = String(tower || '1').trim();
  const username = String(user || 'admin').trim();

  const sql = `
    INSERT INTO \`audit_session_state\`
      (\`session_key\`, \`no_batch\`, \`tahun\`, \`tower\`, \`status\`, \`start_time\`, \`end_time\`, \`duration_seconds\`, \`started_by\`)
    VALUES (?, ?, ?, ?, 'running', NOW(), NULL, 0, ?)
    ON DUPLICATE KEY UPDATE
      \`no_batch\` = VALUES(\`no_batch\`), \`tahun\` = VALUES(\`tahun\`), \`tower\` = VALUES(\`tower\`),
      \`status\` = 'running', \`start_time\` = NOW(), \`end_time\` = NULL, \`duration_seconds\` = 0, \`started_by\` = VALUES(\`started_by\`);
  `;
  await pool.query(sql, [cleanBatch, cleanBatch, cleanYear, cleanTower, username]);

  try {
    const variants = getBatchVariants(cleanBatch);
    await pool.query(
      `UPDATE \`traceability_work_orders\` 
       SET \`status\` = 'running', \`timer_data\` = JSON_OBJECT('status', 'running', 'startTime', NOW(), 'endTime', null, 'intervalId', null, 'elapsedSeconds', 0),
           \`manual_total_waktu\` = '', \`duration\` = ''
       WHERE \`no_batch\` IN (?, ?, ?)`,
      variants
    );
  } catch (_) {}

  return getActiveSession({ no_batch: cleanBatch, tahun: cleanYear, tower: cleanTower });
}

async function stopSession(filter = {}) {
  const cleanBatch = filter.no_batch ? String(filter.no_batch).trim() : null;
  const session = await getActiveSession(filter);
  if (!session || session.status !== 'running') return session;

  const startMs = session.start_time ? new Date(session.start_time).getTime() : Date.now();
  const finalSec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));

  if (cleanBatch) {
    await pool.query(
      'UPDATE `audit_session_state` SET `status` = "completed", `end_time` = NOW(), `duration_seconds` = ? WHERE `no_batch` = ? OR `session_key` = ?',
      [finalSec, cleanBatch, cleanBatch]
    );
    try {
      const variants = getBatchVariants(cleanBatch);
      await pool.query(
        `UPDATE \`traceability_work_orders\` 
         SET \`status\` = 'completed', \`duration\` = CONCAT(?, ' detik'), \`manual_total_waktu\` = CONCAT(?, ' detik'),
             \`timer_data\` = JSON_OBJECT('status', 'completed', 'startTime', ?, 'endTime', NOW(), 'intervalId', null, 'elapsedSeconds', ?)
         WHERE \`no_batch\` IN (?, ?, ?)`,
        [finalSec, finalSec, session.start_time, finalSec, ...variants]
      );
    } catch (_) {}
  } else {
    await pool.query(
      'UPDATE `audit_session_state` SET `status` = "completed", `end_time` = NOW(), `duration_seconds` = ? WHERE `id` = ?',
      [finalSec, session.id]
    );
  }
  return getActiveSession(filter);
}

async function resetSession(filter = {}) {
  const cleanBatch = filter.no_batch ? String(filter.no_batch).trim() : null;
  const cleanYear = parseInt(filter.tahun, 10) || 2026;
  const cleanTower = String(filter.tower || '1').trim();
  if (cleanBatch) {
    const variants = getBatchVariants(cleanBatch);
    await pool.query(
      'UPDATE `audit_session_state` SET `status` = "idle", `start_time` = NULL, `end_time` = NULL, `duration_seconds` = 0 WHERE `no_batch` IN (?, ?, ?) OR `session_key` IN (?, ?, ?, "current")',
      [...variants, ...variants]
    );
    await pool.query(
      'DELETE FROM `audit_manual_verifications` WHERE `no_batch` IN (?, ?, ?) AND `tahun` = ? AND `tower` = ?',
      [...variants, cleanYear, cleanTower]
    );
    try {
      await pool.query(
        "UPDATE `traceability_work_orders` SET `status` = 'draft', `duration` = '', `manual_total_waktu` = '', `timer_data` = JSON_OBJECT('status', 'idle', 'elapsedSeconds', 0, 'startTime', null, 'endTime', null, 'intervalId', null) WHERE `no_batch` IN (?, ?, ?)",
        variants
      );
    } catch (_) {}
  } else {
    await pool.query(
      'UPDATE `audit_session_state` SET `status` = "idle", `start_time` = NULL, `end_time` = NULL, `duration_seconds` = 0 WHERE `session_key` = "current"'
    );
  }
  return getActiveSession(filter);
}

module.exports = {
  initSessionTable,
  getActiveSession,
  startSession,
  stopSession,
  resetSession
};
