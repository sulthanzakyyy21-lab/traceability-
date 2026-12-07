const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-only-isolated-unit-suite';

const pool = require('../server/db');
const { digest } = require('../server/review/policy');
const { summarizeGateFromSections, evaluateFlowPicGate, syncSessionLifecycleTx } = require('../server/review/completionGate');
const { stopSession } = require('../server/services/auditSessionService');
const workOrderRoute = require('../server/routes/workOrderRoute');

test('summarizeGateFromSections mengabaikan blok missing/unmapped namun mewajibkan semua blok available verified', () => {
  const emptyGate = summarizeGateFromSections([
    { id: 'flow1_fgw', flowNumber: 'Flow 1', label: 'Distribusi · FGW', role: 'fgw', approvalEligible: true, dataStatus: 'missing', status: 'missing' },
    { id: 'flow8_produksi', flowNumber: 'Flow 8', label: 'Roasting', role: 'produksi', approvalEligible: false, dataStatus: 'unmapped_with_data', status: 'unmapped' },
  ]);
  assert.equal(emptyGate.eligible, false);
  assert.equal(emptyGate.totalAvailable, 0);

  const partialGate = summarizeGateFromSections([
    { id: 'flow2_produksi', flowNumber: 'Flow 2', label: 'Packing · Produksi', role: 'produksi', approvalEligible: true, dataStatus: 'available', status: 'verified' },
    { id: 'flow5_produksi', flowNumber: 'Flow 5', label: 'Evaporation · Produksi', role: 'produksi', approvalEligible: true, dataStatus: 'available', status: 'submitted' },
    { id: 'flow3_produksi', flowNumber: 'Flow 3', label: 'Rework · Produksi', role: 'produksi', approvalEligible: true, dataStatus: 'missing', status: 'missing' },
    { id: 'flow9_produksi', flowNumber: 'Flow 9', label: 'UPBM', role: 'produksi', approvalEligible: false, dataStatus: 'unmapped_with_data', status: 'unmapped' },
  ]);
  assert.equal(partialGate.eligible, false);
  assert.equal(partialGate.totalAvailable, 2);
  assert.equal(partialGate.verifiedCount, 1);
  assert.equal(partialGate.pendingCount, 1);
  assert.deepEqual(partialGate.pendingBlocks.map((b) => b.id), ['flow5_produksi']);

  const okGate = summarizeGateFromSections([
    { id: 'flow2_produksi', flowNumber: 'Flow 2', label: 'Packing · Produksi', role: 'produksi', approvalEligible: true, dataStatus: 'available', status: 'verified' },
    { id: 'flow3_produksi', flowNumber: 'Flow 3', label: 'Rework · Produksi', role: 'produksi', approvalEligible: true, dataStatus: 'missing', status: 'missing' },
    { id: 'flow9_produksi', flowNumber: 'Flow 9', label: 'UPBM', role: 'produksi', approvalEligible: false, dataStatus: 'unmapped_with_data', status: 'unmapped' },
  ]);
  assert.equal(okGate.eligible, true);
  assert.equal(okGate.pendingCount, 0);
  assert.equal(okGate.reason, null);
});

test('stopSession & POST /api/trace/work-orders menolak status completed (409) bila blok Flow+PIC belum disetujui Manager', async (t) => {
  const packRow = { id: 1, ok_box: 100 };
  const validDigest = digest([{ _sumber: 'packing_tower_1', ...packRow }]);
  let reviewRow = null;
  let sessStatus = 'running';

  const mockQuery = async (sql) => {
    if (sql.includes('FROM `users`')) return [[{ id: 1, username: 'admin1', role: 'admin', job_level: null, is_active: 1 }]];
    if (sql.includes('FROM `audit_session_state`')) {
      return [[{ id: 7, no_batch: 'A380/26', tahun: 2026, tower: '1', status: sessStatus, start_time: new Date().toISOString(), duration_seconds: 10 }]];
    }
    if (sql.includes('FROM `audit_manual_verifications`')) {
      return [[{ status_pa: 'verified', status_produksi: 'verified', konsentrasi_lye: '3%', helper_packing: 'Tim A', verified_by_pa_user_id: 2, verified_by_produksi_user_id: 3, verified_at_pa: new Date(), verified_at_produksi: new Date() }]];
    }
    if (sql.includes('FROM division_reviews')) return [reviewRow ? [reviewRow] : []];
    if (sql.includes('packing_tower_1')) return [[packRow]];
    if (sql.startsWith('SELECT')) return [[]];
    if (sql.startsWith('UPDATE `audit_session_state`')) { sessStatus = 'completed'; return [{}]; }
    if (sql.startsWith('UPDATE `traceability_work_orders`')) return [{}];
    return [[]];
  };

  t.mock.method(pool, 'query', mockQuery);

  await assert.rejects(
    () => stopSession({ no_batch: 'A380/26', tahun: 2026, tower: '1' }),
    (err) => err.statusCode === 409 && err.pendingBlocks.some((b) => b.id === 'flow2_produksi')
  );

  // HTTP POST /api/trace/work-orders status='completed' juga wajib ditolak 409
  const app = express();
  app.use(express.json());
  app.use('/api/trace/work-orders', workOrderRoute);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());

  const token = jwt.sign({ id: 1, role: 'admin' }, process.env.JWT_SECRET);
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/trace/work-orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ id: 'WO-TEST', noBatch: 'A380/26', tahun: 2026, tower: '1', status: 'completed' }),
  });
  assert.equal(res.status, 409);

  // Setelah Manager menyetujui flow2_produksi atas digest terbaru, evaluasi gate lolos & stopSession berhasil
  reviewRow = { unit_id: 'flow2_produksi', status: 'verified', digest: validDigest };
  const stopped = await stopSession({ no_batch: 'A380/26', tahun: 2026, tower: '1' });
  assert.equal(stopped.status, 'completed');
});

test('syncSessionLifecycleTx membuka kembali sesi completed bila Manager return/reopen blok Flow+PIC', async () => {
  const updates = [];
  const conn = {
    async query(sql) {
      if (sql.includes('FROM division_reviews')) return [[]];
      if (sql.includes('FROM `audit_session_state`')) return [[{ id: 9, status: 'completed', start_time: new Date().toISOString() }]];
      if (sql.startsWith('UPDATE')) { updates.push(sql); return [{}]; }
      return [[]];
    },
  };
  const gate = await evaluateFlowPicGate(conn, { batch: '380', tahun: 2026, tower: '1' });
  assert.equal(gate.eligible, false);
  await syncSessionLifecycleTx(conn, { batch: '380', tahun: 2026, tower: '1' }, gate, 'return');
  assert.equal(updates.length, 2);
  assert.ok(updates[0].includes('audit_session_state'));
  assert.ok(updates[1].includes('traceability_work_orders'));
});

test('completionGate.js & auditSessionService.js mematuhi batas <= 200 baris', () => {
  for (const rel of ['server/review/completionGate.js', 'server/services/auditSessionService.js']) {
    const count = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').split(/\r?\n/).length;
    assert.ok(count <= 200, `${rel} (${count} baris) melebihi 200 baris`);
  }
});
