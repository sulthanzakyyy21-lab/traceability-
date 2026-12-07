const pool = require('../db');
const bcrypt = require('bcryptjs');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');
const { recordAuditLog } = require('./auditLogService');

function httpErr(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

async function resetUserPasswordByAdmin({ targetUserId, newPassword, actingUserId, actingUsername, ipAddress }) {
  const id = Number(targetUserId);
  if (!Number.isSafeInteger(id) || id < 1) throw httpErr(400, 'ID akun tujuan tidak valid.');
  if (id === Number(actingUserId)) {
    throw httpErr(400, 'Gunakan menu Ubah Kata Sandi untuk mengganti sandi akun Anda sendiri.');
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [[target]] = await conn.query(
      'SELECT id, username, full_name, role, is_active FROM `users` WHERE id = ? FOR UPDATE',
      [id]
    );
    if (!target) throw httpErr(404, 'Akun pengguna tidak ditemukan.');

    const policy = validatePasswordPolicy(newPassword, target.username);
    if (!policy.valid) throw httpErr(400, policy.error);

    const hash = bcrypt.hashSync(String(newPassword), 10);
    await conn.query('UPDATE `users` SET password_hash = ? WHERE id = ?', [hash, id]);

    await recordAuditLog({
      conn,
      throwOnError: true,
      userId: actingUserId,
      username: actingUsername,
      role: 'admin',
      action: 'ADMIN_RESET_PASSWORD',
      tableName: 'users',
      recordId: String(id),
      beforeData: { id: target.id, username: target.username, role: target.role },
      afterData: { id: target.id, username: target.username, password_reset: true },
      reason: `Reset kata sandi akun @${target.username} oleh Super Admin @${actingUsername}`,
      ipAddress: ipAddress || null,
    });

    await conn.commit();
    return { id: target.id, username: target.username, full_name: target.full_name };
  } catch (err) {
    if (conn) await conn.rollback();
    throw err;
  } finally {
    conn?.release();
  }
}

async function deleteUserByAdmin({ targetUserId, actingUserId, actingUsername, ipAddress }) {
  const id = Number(targetUserId);
  if (!Number.isSafeInteger(id) || id < 1) throw httpErr(400, 'ID akun tujuan tidak valid.');
  if (id === Number(actingUserId)) {
    throw httpErr(400, 'Tidak dapat menghapus akun Anda sendiri yang sedang aktif.');
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [[target]] = await conn.query(
      'SELECT id, username, full_name, role, job_level, department, is_active FROM `users` WHERE id = ? FOR UPDATE',
      [id]
    );
    if (!target) throw httpErr(404, 'Akun pengguna tidak ditemukan.');

    if (target.role === 'admin' && target.is_active) {
      const [[adm]] = await conn.query("SELECT COUNT(*) AS cnt FROM `users` WHERE role = 'admin' AND is_active = 1");
      if (Number(adm?.cnt || 0) <= 1) {
        throw httpErr(400, 'Tidak dapat menghapus satu-satunya akun Super Admin aktif.');
      }
    }

    try {
      await conn.query('DELETE FROM `users` WHERE id = ?', [id]);
    } catch (err) {
      if (['ER_ROW_IS_REFERENCED_2', 'ER_ROW_IS_REFERENCED'].includes(err.code)) {
        throw httpErr(409, 'Akun terikat histori transaksi di database. Gunakan Nonaktifkan sebagai gantinya.');
      }
      throw err;
    }

    await recordAuditLog({
      conn,
      throwOnError: true,
      userId: actingUserId,
      username: actingUsername,
      role: 'admin',
      action: 'DELETE_USER',
      tableName: 'users',
      recordId: String(id),
      beforeData: target,
      afterData: null,
      reason: `Hapus akun @${target.username} (${target.role}) oleh Super Admin @${actingUsername}`,
      ipAddress: ipAddress || null,
    });

    await conn.commit();
    return { id: target.id, username: target.username, full_name: target.full_name };
  } catch (err) {
    if (conn) await conn.rollback();
    throw err;
  } finally {
    conn?.release();
  }
}

module.exports = { resetUserPasswordByAdmin, deleteUserByAdmin };
