const test = require('node:test');
const assert = require('node:assert/strict');
const { transition, effective, context, present } = require('../server/review/policy');
const evidence = [{ id: 1, value: 0 }];
const unit = { id: 'packing', role: 'produksi', label: 'Packing' };
const actor = (job_level, role = 'produksi', id = 12) => ({ id, role, job_level });
const ctx = { batch: 'A012/26', tahun: '2026', tower: '1' };
test('batch aliases share identity; conflicting year or tower is rejected', () => {
  assert.deepEqual(context(ctx), context({ ...ctx, batch: '12' }));
  for (const batch of ['B012/26','12/25','-1','abc']) assert.throws(() => context({...ctx,batch}));
});
test('data arrival is never approval; changes invalidate submitted and verified evidence', () => {
  assert.equal(effective(null, 'new'), 'draft');
  for(const status of ['submitted','verified']) assert.equal(effective({status,digest:'old'},'new'),'draft');
  assert.equal(effective({status:'verified',digest:'x'},null),'missing');
});
test('only owning staff submits, owning independent SPV verifies, manager reopens with reason', () => {
  assert.equal(transition(actor('staff'),unit,'draft','submit',null,''),'submitted');
  for(const [level,role] of [['staff','qc'],['spv','produksi'],['manager','produksi'],[null,'produksi'],['staff','admin']]) assert.throws(()=>transition(actor(level,role),unit,'draft','submit',null,''));
  assert.throws(()=>transition(actor('spv'),unit,'submitted','verify',12,''));
  assert.equal(transition(actor('spv'),unit,'submitted','verify',11,''),'verified');
  assert.throws(()=>transition(actor('spv'),unit,'draft','verify',11,''));
  assert.throws(()=>transition(actor('staff'),unit,'missing','submit',null,''));
  assert.throws(()=>transition(actor('manager'),unit,'verified','reopen',11,''));
  assert.equal(transition(actor('manager'),unit,'verified','reopen',11,'Periksa ulang'),'draft');
  assert.equal(transition(actor('spv'),unit,'submitted','return',11,'Koreksi'),'draft');
});
test('15 assignments: owners see only their own evidence; admin/viewer and unassigned cannot sign', () => {
  const {divisions,levels,allowed} = require('../server/review/policy');
  for (const role of divisions) for (const level of levels) for (const owner of divisions) {
    const user = actor(level,role), section = {...unit,role:owner};
    const data = present(user,section,null,evidence);
    assert.equal(allowed(user),true);assert.equal('rows' in data,role===owner);
    if(role!==owner) assert.throws(()=>transition(user,section,'draft','submit',null,''));
  }
  for(const user of [actor(null),actor('spv','admin'),actor('manager','viewer')]) {
    assert.equal(allowed(user),false);assert.throws(()=>transition(user,unit,'submitted','verify',11,''));
  }
});
test('cross division response contains only stage and status', () => {
  const row={status:'submitted',digest:'x',version:1,reason:'private',submitted_by:12};
  assert.deepEqual(Object.keys(present(actor('manager','qc'),unit,row,evidence)).sort(),['id','label','role','status']);
});
