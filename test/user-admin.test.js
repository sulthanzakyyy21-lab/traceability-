const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-isolated-unit-suite';

const pool = require('../server/db');
const { JWT_SECRET } = require('../server/middleware/auth');
const authRouter = require('../server/routes/auth');

test('Kelola Akun Super Admin: hanya Admin yang berwenang, reset sandi (NIST 15 char + audit), hapus akun aman & rollback', async (t) => {
  const users = new Map([
    [1, { id: 1, username: 'admin1', full_name: 'Admin', role: 'admin', job_level: null, department: 'IT', is_active: 1, password_hash: 'h1' }],
    [2, { id: 2, username: 'budi.prod', full_name: 'Budi', role: 'produksi', job_level: 'staff', department: 'PRODUKSI', is_active: 1, password_hash: 'h2' }],
  ]);
  const logs = [];
  let failAudit = false;
  let savedHash = null;

  const conn = {
    async beginTransaction() { savedHash = users.get(2)?.password_hash || null; },
    async commit() {},
    async rollback() { if (savedHash && users.get(2)) users.get(2).password_hash = savedHash; },
    release() {},
    async query(sql, p) {
      if (sql.includes('SELECT id, username, full_name, role, is_active FROM `users` WHERE id = ?') || sql.includes('SELECT id, username, full_name, role, job_level, department, is_active FROM `users` WHERE id = ?')) {
        const u = users.get(Number(p[0]));
        return [u ? [{ ...u }] : []];
      }
      if (sql.includes("COUNT(*) AS cnt FROM `users` WHERE role = 'admin'")) {
        const cnt = [...users.values()].filter((u) => u.role === 'admin' && u.is_active).length;
        return [[{ cnt }]];
      }
      if (sql.startsWith('UPDATE `users` SET password_hash = ?')) {
        users.get(Number(p[1])).password_hash = p[0];
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('DELETE FROM `users` WHERE id = ?')) {
        users.delete(Number(p[0]));
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO `audit_logs`')) {
        if (failAudit) throw new Error('audit write failed');
        logs.push({ action: p[3], recordId: p[5] });
        return [{ insertId: logs.length }];
      }
      return [[]];
    },
  };

  t.mock.method(pool, 'query', async (sql, p) => {
    if (String(sql).includes('FROM `users`')) {
      const u = users.get(Number(p[0]));
      return [u ? [{ ...u }] : []];
    }
    return [[]];
  });
  t.mock.method(pool, 'getConnection', async () => conn);

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());

  const base = `http://127.0.0.1:${server.address().port}/api/auth`;
  const call = (uid, method, p, body) => fetch(base + p, {
    method,
    headers: {
      ...(uid ? { Authorization: 'Bearer ' + jwt.sign({ id: uid }, JWT_SECRET) } : {}),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  // Non-admin & unauthenticated strictly blocked on every user management route
  assert.equal((await call(null, 'GET', '/users')).status, 401);
  for (const [m, p, b] of [
    ['GET', '/users'],
    ['PATCH', '/users/2/reset-password', { newPassword: 'Kopi-Santos-2026!Valid' }],
    ['PATCH', '/users/2/toggle'],
    ['PATCH', '/users/2/assignment', { role: 'qc', job_level: 'spv' }],
    ['DELETE', '/users/2'],
  ]) {
    assert.equal((await call(2, m, p, b)).status, 403, `Non-admin wajib 403 pada ${m} ${p}`);
  }

  // Admin reset password rules: <15 chars rejected, self-reset rejected, rollback on audit fail, then success
  assert.equal((await call(1, 'PATCH', '/users/2/reset-password', { newPassword: 'short' })).status, 400);
  assert.equal((await call(1, 'PATCH', '/users/1/reset-password', { newPassword: 'Kopi-Santos-2026!Valid' })).status, 400);

  failAudit = true;
  assert.equal((await call(1, 'PATCH', '/users/2/reset-password', { newPassword: 'Kopi-Santos-2026!Valid' })).status, 500);
  assert.equal(users.get(2).password_hash, 'h2', 'Rollback wajib kembalikan hash lama saat audit log gagal');

  failAudit = false;
  const resetOk = await call(1, 'PATCH', '/users/2/reset-password', { newPassword: 'Kopi-Santos-2026!Valid' });
  assert.equal(resetOk.status, 200);
  assert.notEqual(users.get(2).password_hash, 'h2');

  // Admin delete rules: self-delete & deleting non-existent rejected; deleting normal user succeeds & logs audit
  assert.equal((await call(1, 'DELETE', '/users/1')).status, 400);
  const delOk = await call(1, 'DELETE', '/users/2');
  assert.equal(delOk.status, 200);
  assert.equal(users.has(2), false);
  assert.deepEqual(logs.map((l) => l.action), ['ADMIN_RESET_PASSWORD', 'DELETE_USER']);
});

test('userAdminService.js & routes/auth.js tetap <= 200 baris', () => {
  for (const rel of ['server/services/userAdminService.js', 'server/routes/auth.js']) {
    const count = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').split(/\r?\n/).length;
    assert.ok(count <= 200, `${rel} (${count} baris) melebihi batas 200 baris`);
  }
});
