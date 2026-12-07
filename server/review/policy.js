const { createHash } = require('node:crypto');
const divisions = ['produksi','qc','fgw','rmw','pa'];
const levels = ['staff','spv','manager'];
function fail(code, message) { throw Object.assign(new Error(message), { statusCode: code }); }
function context({batch, tahun, tower}) {
  const m = /^([AB]?)(\d{1,5})(?:\/(\d{2}))?$/.exec(String(batch ?? '').trim().toUpperCase());
  const year = Number(tahun), tw = String(tower);
  if (!m || !Number.isInteger(year) || year < 2000 || year > 2099 || !['1','2'].includes(tw) ||
      (m[3] && m[3] !== String(year).slice(-2)) || (m[1] && m[1] !== (tw === '1' ? 'A':'B'))) fail(400,'Batch, tahun, atau tower tidak sesuai.');
  return { batch: String(Number(m[2])), tahun: year, tower: tw };
}
function digest(rows) {
  if (!rows.length) return null;
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
function effective(record, hash) {
  if (!hash) return 'missing';
  return record?.digest === hash ? record.status : 'draft';
}
function allowed(actor) { return divisions.includes(actor?.role) && levels.includes(actor.job_level); }
function transition(actor, unit, status, action, submitter, reason) {
  const rule = {submit:['staff','draft','submitted'], verify:['spv','submitted','verified'], return:['spv','submitted','draft'], reopen:['manager','verified','draft']}[action];
  if (!allowed(actor) || actor.role !== unit.role || !Array.isArray(rule) || rule[0] !== actor.job_level) fail(403,'Tindakan ini bukan kewenangan akun Anda.');
  if (rule[1] !== status) fail(409,'Status berubah atau data tidak tersedia. Muat ulang.');
  if (actor.job_level === 'spv' && (!submitter || Number(submitter) === Number(actor.id))) fail(403,'Pemeriksa harus berbeda dari pengaju.');
  if (['return','reopen'].includes(action) && (!reason || typeof reason !== 'string' || !reason.trim() || reason.length>255)) fail(400,'Isi alasan, maksimal 255 karakter.');
  return rule[2];
}
function present(actor, unit, row, rows) {
  const hash = digest(rows), status = effective(row,hash);
  const base = {id:unit.id,label:unit.label,role:unit.role,status};
  if (actor.role !== unit.role || !allowed(actor)) return base;
  const actions = ['submit','verify','return','reopen'].filter(action => {
    try { transition(actor,unit,status,action,row?.submitted_by,'alasan'); return true; } catch { return false; }
  });
  return {...base, rows, revision:`${row?.version || 0}:${hash || '-'}`, actions,
    reason:row?.digest === hash ? row.reason : null, reviewer:status==='verified' ? row.reviewer : null,
    reviewed_at:status==='verified' ? row.reviewed_at : null};
}
module.exports = {divisions, levels, allowed, context, effective, digest, transition, present, fail};
