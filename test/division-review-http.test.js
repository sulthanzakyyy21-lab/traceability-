const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-only-isolated-unit-suite';

const pool = require('../server/db');
const router = require('../server/review/router');

const users = {
  1: { id: 1, username: 'staff_prod', role: 'produksi', job_level: 'staff', is_active: 1 },
  2: { id: 2, username: 'spv_prod', role: 'produksi', job_level: 'spv', is_active: 1 },
  3: { id: 3, username: 'mgr_prod', role: 'produksi', job_level: 'manager', is_active: 1 },
  4: { id: 4, username: 'mgr_qc', role: 'qc', job_level: 'manager', is_active: 1 },
};

test('HTTP: baca tanpa mutasi, Staff=SPV stage-1, Manager berbeda akun, unmapped block, rollback audit', async (t) => {
  let row = null;
  let saved = null;
  let audit = 0;
  let broken = false;
  let box = 1;

  const conn = {
    beginTransaction: async () => { saved = row && { ...row }; },
    release() {},
    commit: async () => {},
    rollback: async () => { row = saved; },
    query: async (sql, p) => {
      if (sql.startsWith('INSERT INTO division_reviews')) {
        row ||= { unit_id: 'flow2_produksi', version: 0, status: 'draft', digest: null, reason: null };
        return [{}];
      }
      if (sql.startsWith('SELECT * FROM division_reviews')) return [row ? [row] : []];
      if (sql.includes('packing_tower_1')) return [[{ id: 1, ok_box: box }]];
      if (sql.startsWith('SELECT')) return [[]];
      if (sql.startsWith('UPDATE division_reviews')) {
        row = { ...row, status: p[0], digest: p[1], submitted_by: p[2], reviewer: p[3], reason: p[5], version: row.version + 1 };
        return [{}];
      }
      if (sql.includes('INSERT INTO `audit_logs`')) {
        if (broken) throw Error('simulated');
        audit++;
        return [{ insertId: audit }];
      }
      throw Error('unexpected query: ' + sql);
    },
  };

  t.mock.method(pool, 'query', async (_sql, [id]) => [users[id] ? [users[id]] : []]);
  t.mock.method(pool, 'getConnection', async () => conn);

  const app = express();
  app.use(express.json());
  app.use('/api/review', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());

  const base = `http://127.0.0.1:${server.address().port}/api/review`;
  const ctx = { batch: '12', tahun: 2026, tower: '1' };
  const request = (id, body, unitId = 'flow2_produksi') =>
    fetch(base + (body ? '/' + unitId : '?' + new URLSearchParams(ctx)), {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(id ? { Authorization: 'Bearer ' + jwt.sign({ id, role: 'admin' }, process.env.JWT_SECRET) } : {}),
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify({ ...ctx, ...body }) : undefined,
    });

  const getBlock = async (id, unitId = 'flow2_produksi') => {
    const res = await request(id);
    const data = await res.json();
    return { status: res.status, summary: data.summary, block: (data.sections || []).find((s) => s.id === unitId) };
  };

  // 1. Unauthenticated blocked
  assert.equal((await request(null)).status, 401);

  // 2. Read without mutation; SPV & Staff have stage-1 submit action, cross-dept sees only status
  const ownStaff = (await getBlock(1)).block;
  assert.equal(ownStaff.dataStatus, 'available');
  assert.equal(ownStaff.status, 'draft');
  assert.ok(ownStaff.actions.includes('submit'));
  assert.equal(row, null);

  const ownSpv = (await getBlock(2)).block;
  assert.ok(ownSpv.actions.includes('submit'));

  const crossQc = (await getBlock(4)).block;
  assert.equal(crossQc.rows, undefined);
  assert.equal((await request(4, { action: 'submit', revision: ownStaff.revision })).status, 403);

  // 3. Unmapped SOP block cannot be submitted
  assert.equal((await request(1, { action: 'submit', revision: '0:-' }, 'flow9_produksi')).status, 403);

  // 4. Stale revision rejected with 409; Staff submits cleanly
  box++;
  assert.equal((await request(1, { action: 'submit', revision: ownStaff.revision })).status, 409);
  const rev1 = (await getBlock(1)).block.revision;
  assert.equal((await request(1, { action: 'submit', revision: rev1 })).status, 200);

  // 5. SPV cannot approve stage-2 decision
  const submittedForSpv = (await getBlock(2)).block;
  assert.equal(submittedForSpv.actions.includes('approve'), false);
  assert.equal((await request(2, { action: 'approve', revision: submittedForSpv.revision })).status, 403);

  // 6. Manager sees submitted block & returns with reason -> audit failure rolls back cleanly
  const submittedForMgr = (await getBlock(3)).block;
  broken = true;
  assert.equal((await request(3, { action: 'approve', revision: submittedForMgr.revision })).status, 503);
  assert.equal(row.status, 'submitted');

  broken = false;
  assert.equal((await request(3, { action: 'return', revision: submittedForMgr.revision, reason: 'Cek ulang box' })).status, 200);
  const returnedForSpv = (await getBlock(2)).block;
  assert.equal(returnedForSpv.status, 'returned');

  // 7. SPV re-submits returned block, Manager approves
  assert.equal((await request(2, { action: 'submit', revision: returnedForSpv.revision })).status, 200);
  const resubmitted = (await getBlock(3)).block;
  assert.equal((await request(3, { action: 'approve', revision: resubmitted.revision })).status, 200);
  assert.equal((await getBlock(4)).block.status, 'verified');

  // 8. Underlying evidence change invalidates verified approval back to draft
  box++;
  assert.equal((await getBlock(4)).block.status, 'draft');
  assert.equal(audit, 4);
});
