const pool = require('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../middleware/auth');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');

async function loginUser(username, password) {
  if (!username || !password) {
    throw new Error('Username dan password wajib diisi.');
  }

  const [rows] = await pool.query(
    'SELECT id, username, password_hash, full_name, role, job_level, department, is_active FROM `users` WHERE `username` = ? LIMIT 1',
    [username.trim()]
  );

  if (rows.length === 0) {
    throw new Error('Username atau password salah.');
  }

  const user = rows[0];

  if (!user.is_active) {
    throw new Error('Akun ini dinonaktifkan. Hubungi Administrator sistem.');
  }

  const isMatch = bcrypt.compareSync(password, user.password_hash);
  if (!isMatch) {
    throw new Error('Username atau password salah.');
  }

  const payload = {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    job_level: user.job_level,
    department: user.department,
  };

  const expiresIn = process.env.JWT_EXPIRES_IN || '5m';
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn });

  return {
    user: payload,
    token,
  };
}

async function getUserProfile(userId) {
  const [rows] = await pool.query(
    'SELECT id, username, full_name, role, job_level, department, is_active, created_at FROM `users` WHERE `id` = ? LIMIT 1',
    [userId]
  );
  if (rows.length === 0) return null;
  return rows[0];
}

async function listAllUsers() {
  const [rows] = await pool.query(
    'SELECT id, username, full_name, role, job_level, department, is_active, created_at FROM `users` ORDER BY id ASC'
  );
  return rows;
}

async function createNewUser({ username, password, full_name, role = 'viewer', job_level = null, department = 'General' }) {
  if (!username || !password || !full_name) {
    throw new Error('Username, password, dan nama lengkap wajib diisi.');
  }

  const { divisions, levels } = require('../review/policy');
  const validRoles = ['admin', 'viewer', ...divisions];
  if (!validRoles.includes(role)) {
    throw new Error(`Role '${role}' tidak valid. Pilihan: ${validRoles.join(', ')}`);
  }
  const isAllDivManager = role === 'viewer' && job_level === 'manager';
  if (divisions.includes(role) && !levels.includes(job_level)) {
    throw new Error('Pilih jabatan Staff, SPV, atau Manager.');
  }
  if (!divisions.includes(role) && !isAllDivManager) job_level = null;
  const resolvedDept = isAllDivManager
    ? (String(department || '').trim() || 'Semua Divisi')
    : (String(department || '').trim() || 'General');

  const policy = validatePasswordPolicy(password, username);
  if (!policy.valid) {
    throw new Error(policy.error);
  }

  const [existing] = await pool.query('SELECT id FROM `users` WHERE `username` = ? LIMIT 1', [username.trim()]);
  if (existing.length > 0) {
    throw new Error(`Username '${username}' sudah digunakan.`);
  }

  const hash = bcrypt.hashSync(password, 10);
  const [result] = await pool.query(
    'INSERT INTO `users` (username, password_hash, full_name, role, department, job_level) VALUES (?, ?, ?, ?, ?, ?)',
    [username.trim(), hash, full_name.trim(), role, resolvedDept, job_level]
  );

  return {
    id: result.insertId,
    username: username.trim(),
    full_name: full_name.trim(),
    role, job_level,
    department: resolvedDept,
  };
}

async function changeUserPassword(userId, currentPassword, newPassword) {
  if (!userId || !currentPassword || !newPassword) {
    throw new Error('ID pengguna, kata sandi saat ini, dan kata sandi baru wajib diisi.');
  }

  const [rows] = await pool.query(
    'SELECT id, username, password_hash FROM `users` WHERE `id` = ? LIMIT 1',
    [userId]
  );
  if (rows.length === 0) {
    throw new Error('Pengguna tidak ditemukan.');
  }

  const user = rows[0];
  const isMatch = bcrypt.compareSync(currentPassword, user.password_hash);
  if (!isMatch) {
    throw new Error('Kata sandi saat ini tidak sesuai.');
  }

  const policy = validatePasswordPolicy(newPassword, user.username);
  if (!policy.valid) {
    throw new Error(policy.error);
  }

  const newHash = bcrypt.hashSync(newPassword, 10);
  await pool.query('UPDATE `users` SET password_hash = ? WHERE `id` = ?', [newHash, userId]);

  return { success: true, message: 'Kata sandi berhasil diperbarui.' };
}

async function toggleUserStatus(targetUserId, actingUserId) {
  if (Number(targetUserId) === Number(actingUserId)) {
    throw new Error('Tidak dapat menonaktifkan akun Anda sendiri yang sedang aktif.');
  }
  const [rows] = await pool.query('SELECT id, username, is_active FROM `users` WHERE id = ? LIMIT 1', [targetUserId]);
  if (rows.length === 0) throw new Error('Pengguna tidak ditemukan.');
  const nextActive = rows[0].is_active ? 0 : 1;
  await pool.query('UPDATE `users` SET is_active = ? WHERE id = ?', [nextActive, targetUserId]);
  return { id: rows[0].id, username: rows[0].username, is_active: nextActive };
}

module.exports = {
  loginUser,
  getUserProfile,
  listAllUsers,
  createNewUser,
  changeUserPassword,
  toggleUserStatus,
};
