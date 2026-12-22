const test = require('node:test');
const assert = require('node:assert/strict');
const { transition, effective, context, present, allowed, digest } = require('../server/review/policy');
const { FLOW_PIC_BLOCKS } = require('../server/review/blockCatalog');

const evidence = [{ id: 1, value: 0 }];
const unit = {
  id: 'flow2_produksi',
  flowNumber: 'Flow 2',
  flowTitle: 'PACKING',
  clusterKey: 'packing',
  role: 'produksi',
  label: 'Packing · Produksi',
  approvalEligible: true,
};
const unmappedUnit = {
  id: 'flow9_produksi',
  flowNumber: 'Flow 9',
  flowTitle: 'UPBM',
  clusterKey: 'raw-material',
  role: 'produksi',
  label: 'UPBM · Produksi',
  approvalEligible: false,
  unmappedReason: 'Keterkaitan sumber UPBM terhadap nomor batch belum disahkan SOP.',
};
const actor = (job_level, role = 'produksi', id = 12) => ({ id, role, job_level });
const ctx = { batch: 'A012/26', tahun: '2026', tower: '1' };

test('batch aliases share identity; conflicting year or tower is rejected', () => {
  assert.deepEqual(context(ctx), context({ ...ctx, batch: '12' }));
  for (const batch of ['B012/26', '12/25', '-1', 'abc']) {
    assert.throws(() => context({ ...ctx, batch }));
  }
});

test('data arrival is never approval; changes invalidate submitted and verified evidence', () => {
  assert.equal(effective(unit, null, 'new'), 'draft');
  for (const status of ['submitted', 'verified']) {
    assert.equal(effective(unit, { status, digest: 'old' }, 'new'), 'draft');
  }
  assert.equal(effective(unit, { status: 'verified', digest: 'x' }, null), 'missing');
  assert.equal(effective(unmappedUnit, { status: 'verified', digest: 'new' }, 'new'), 'unmapped');
});

test('Staff and SPV share identical stage-1 submit rights; Manager approves/returns with different account', () => {
  assert.equal(transition(actor('staff', 'produksi', 10), unit, 'draft', 'submit', null, ''), 'submitted');
  assert.equal(transition(actor('spv', 'produksi', 11), unit, 'draft', 'submit', null, ''), 'submitted');
  assert.equal(transition(actor('spv', 'produksi', 11), unit, 'returned', 'submit', 11, ''), 'submitted');

  for (const [level, role] of [['staff', 'qc'], ['manager', 'produksi'], [null, 'produksi'], ['staff', 'admin']]) {
    assert.throws(() => transition(actor(level, role), unit, 'draft', 'submit', null, ''));
  }

  // Staff & SPV cannot approve or return
  assert.throws(() => transition(actor('staff', 'produksi', 15), unit, 'submitted', 'approve', 10, ''));
  assert.throws(() => transition(actor('spv', 'produksi', 15), unit, 'submitted', 'approve', 10, ''));
  assert.throws(() => transition(actor('spv', 'produksi', 15), unit, 'submitted', 'return', 10, 'Alasan'));

  // Manager must differ from submitter account
  assert.throws(() => transition(actor('manager', 'produksi', 12), unit, 'submitted', 'approve', 12, ''));
  assert.equal(transition(actor('manager', 'produksi', 20), unit, 'submitted', 'approve', 12, ''), 'verified');
  assert.throws(() => transition(actor('manager', 'produksi', 20), unit, 'submitted', 'return', 12, ''));
  assert.equal(transition(actor('manager', 'produksi', 20), unit, 'submitted', 'return', 12, 'Periksa ulang box'), 'returned');
  assert.equal(transition(actor('manager', 'produksi', 20), unit, 'verified', 'reopen', 12, 'Temuan audit'), 'returned');

  // Cannot submit missing or unmapped blocks
  assert.throws(() => transition(actor('staff', 'produksi', 10), unit, 'missing', 'submit', null, ''));
  assert.throws(() => transition(actor('staff', 'produksi', 10), unmappedUnit, 'unmapped', 'submit', null, ''));
  assert.throws(() => transition(actor('manager', 'produksi', 20), unmappedUnit, 'submitted', 'approve', 10, ''));
});

test('15 assignments: staff/spv see only own evidence; manager sees cross-division; unmapped blocks never grant actions', () => {
  const { divisions, levels } = require('../server/review/policy');
  for (const role of divisions) {
    for (const level of levels) {
      for (const owner of divisions) {
        const user = actor(level, role);
        const section = { ...unit, role: owner };
        const data = present(user, section, null, evidence);
        assert.equal(allowed(user), true);
        assert.equal('rows' in data, role === owner || level === 'manager');
        if (role !== owner) assert.throws(() => transition(user, section, 'draft', 'submit', null, ''));
      }
    }
  }
  assert.equal(allowed(actor('manager', 'viewer')), true);
  for (const user of [actor(null), actor('manager', 'admin'), actor(null, 'viewer')]) {
    assert.equal(allowed(user), false);
    assert.throws(() => transition(user, unit, 'submitted', 'approve', 11, ''));
  }
  assert.ok(FLOW_PIC_BLOCKS.some((b) => !b.approvalEligible && b.flowNumber === 'Flow 9'));
  const unmappedView = present(actor('staff', 'produksi', 10), unmappedUnit, null, evidence);
  assert.equal(unmappedView.approvalEligible, false);
  assert.equal(unmappedView.status, 'unmapped');
  assert.deepEqual(unmappedView.actions, []);
});

test('cross division response for staff/spv separates dataStatus vs status and hides private fields', () => {
  const row = { status: 'submitted', digest: digest(evidence), version: 1, reason: 'private', submitted_by: 12 };
  const projected = present(actor('staff', 'qc'), unit, row, evidence);
  assert.equal('rows' in projected, false);
  assert.equal('reason' in projected, false);
  assert.equal('submitted_by' in projected, false);
  assert.equal(projected.dataStatus, 'available');
  assert.equal(projected.status, 'submitted');
});
