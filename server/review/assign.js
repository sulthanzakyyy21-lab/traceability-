const pool = require('../db');
const {divisions,levels,fail} = require('./policy');
const {recordAuditLog} = require('../services/auditLogService');
module.exports = async function assign(req,res){
  const { role, job_level } = req.body || {};
  const id = Number(req.params.id);
  const validRole = role === 'viewer' || divisions.includes(role);
  const isAllDivManager = role === 'viewer' && job_level === 'manager';
  const validLevel = role === 'viewer' ? (!job_level || isAllDivManager) : levels.includes(job_level);
  if (!Number.isSafeInteger(id) || id < 1 || id === req.user.id || !validRole || !validLevel) {
    return res.status(400).json({ message: 'Divisi, jabatan, atau akun tujuan tidak valid.' });
  }
  const nextLevel = isAllDivManager ? 'manager' : (role === 'viewer' ? null : job_level);
  const nextDept = isAllDivManager ? 'Semua Divisi' : (role === 'viewer' ? 'Management' : role.toUpperCase());
  let conn;
  try {
    conn = await pool.getConnection(); await conn.beginTransaction();
    const [[old]] = await conn.query('SELECT id, role, job_level FROM users WHERE id=? FOR UPDATE', [id]);
    if (!old) fail(404, 'Data tidak ditemukan');
    if (old.role === 'admin') fail(403, 'Akun admin tidak dapat dialihkan melalui formulir ini.');
    await conn.query('UPDATE users SET role=?,job_level=?,department=? WHERE id=?', [role, nextLevel, nextDept, id]);
    await recordAuditLog({ conn, throwOnError: true, userId: req.user.id, username: req.user.username, role: req.user.role, action: 'ASSIGN_DIVISION', tableName: 'users', recordId: id, beforeData: old, afterData: { role, job_level: nextLevel }, ipAddress: req.ip });
    await conn.commit();res.json({success:true});
  }catch(err){if(conn)await conn.rollback();res.status(err.statusCode||503).json({message:err.statusCode?err.message:'Penugasan tidak dapat disimpan.'});}finally{conn?.release();}
};
