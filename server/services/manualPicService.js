const pool = require('../db');
const { migrateVerificationSchema } = require('../db/migrations/migrateVerificationSchema');
const { recordAuditLog } = require('./auditLogService');
const { createHttpError, validateBatchContext } = require('./verificationHelpers');

const MANUAL_PIC_FIELDS = [
  { key: 'flow1_fgw', blockId: 'flow1_fgw', role: 'fgw', label: 'PIC FGW (Distribusi)' },
  { key: 'flow2_qc_mikro', blockId: 'flow2_qc', role: 'qc', label: 'PIC QC (Mikrobiologi Packing)' },
  { key: 'flow2_pa_cop', blockId: 'flow2_pa', role: 'pa', label: 'PIC Prod & PA (COP Packing)' },
  { key: 'flow2_pa_emp_int', blockId: 'flow2_pa', role: 'pa', label: 'PIC Prod & PA (EMP Internal)' },
  { key: 'flow2_pa_emp_ext', blockId: 'flow2_pa', role: 'pa', label: 'PIC Prod & PA (EMP Eksternal)' },
  { key: 'flow2_pa_abe', blockId: 'flow2_pa', role: 'pa', label: 'PIC Prod & PA (ABE Packing)' },
  { key: 'flow3_pa', blockId: 'flow3_pa', role: 'pa', label: 'PIC PA (CIP Tank Rework)' },
  { key: 'flow4_pa', blockId: 'flow4_pa', role: 'pa', label: 'PIC PA (CIP Spray Dryer)' },
  { key: 'flow5_pa_evap', blockId: 'flow5_pa', role: 'pa', label: 'PIC PA (CIP Evaporator)' },
  { key: 'flow5_pa_ft', blockId: 'flow5_pa', role: 'pa', label: 'PIC PA (CIP Final Tank)' },
  { key: 'flow6_pa', blockId: 'flow6_pa', role: 'pa', label: 'PIC PA (CIP Ekstraktor)' },
  { key: 'flow7_pa', blockId: 'flow7_pa', role: 'pa', label: 'PIC PA (Water Process WTP)' },
  { key: 'flow8_qc', blockId: 'flow8_qc', role: 'qc', label: 'PIC QC (Roasting)' },
  { key: 'flow9_upbm', blockId: 'flow9_produksi', role: 'produksi', label: 'Operator / PIC UPBM' },
  { key: 'flow11_rmw', blockId: 'flow11_rmw', role: 'rmw', label: 'PIC RMW (Incoming Bahan)' },
  { key: 'flow11_qc', blockId: 'flow11_qc', role: 'qc', label: 'PIC QC (Incoming Bahan)' },
  { key: 'flow12_fgw_karton', blockId: 'flow12_fgw', role: 'fgw', label: 'PIC FGW (Incoming Karton)' },
  { key: 'flow12_fgw_plastik', blockId: 'flow12_fgw', role: 'fgw', label: 'PIC GBJ / FGW (Incoming Plastik)' },
  { key: 'flow12_qc_karton', blockId: 'flow12_qc', role: 'qc', label: 'PIC QC (Incoming Karton)' },
  { key: 'flow12_qc_plastik', blockId: 'flow12_qc', role: 'qc', label: 'PIC QC (Incoming Plastik)' },
];

const FIELD_MAP = Object.fromEntries(MANUAL_PIC_FIELDS.map((f) => [f.key, f]));

function parseManualPics(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return { ...raw };
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function canEditManualPicRole(actor, fieldRole) {
  if (!actor || !actor.role) return false;
  if (actor.role === 'admin') return true;
  if (actor.job_level === 'manager') return false;
  return actor.role === fieldRole;
}

async function saveManualPics(payload, actor, auditMeta = {}) {
  if (!actor || !actor.id || !actor.role) throw createHttpError(401, 'Sesi pengguna tidak valid.');
  const { cleanBatch, cleanYear, cleanTower } = validateBatchContext(payload.no_batch, payload.tahun, payload.tower);
  const incoming = payload.pics && typeof payload.pics === 'object' ? payload.pics : {};
  const entries = Object.entries(incoming).filter(([k]) => Boolean(FIELD_MAP[k]));
  if (entries.length === 0) throw createHttpError(400, 'Tidak ada field PIC yang valid untuk disimpan.');

  for (const [k] of entries) {
    const def = FIELD_MAP[k];
    if (!canEditManualPicRole(actor, def.role)) {
      throw createHttpError(403, `Akses ditolak: hanya Admin atau PIC ${def.role.toUpperCase()} yang boleh mengubah ${def.label}.`);
    }
  }

  await migrateVerificationSchema().catch(() => {});
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      "INSERT IGNORE INTO `audit_manual_verifications` (`no_batch`, `tahun`, `tower`, `status_pa`, `status_produksi`, `verified_at`) VALUES (?, ?, ?, 'draft', 'draft', NULL)",
      [cleanBatch, cleanYear, cleanTower]
    );
    const [locked] = await conn.query(
      'SELECT * FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = ? AND `tower` = ? LIMIT 1 FOR UPDATE',
      [cleanBatch, cleanYear, cleanTower]
    );
    const existing = locked[0];
    const currentPics = parseManualPics(existing.manual_pics);
    const nextPics = { ...currentPics };
    for (const [k, v] of entries) {
      const clean = String(v ?? '').trim().slice(0, 120);
      if (clean) nextPics[k] = clean;
      else delete nextPics[k];
    }
    const serialized = Object.keys(nextPics).length ? JSON.stringify(nextPics) : null;
    await conn.query('UPDATE `audit_manual_verifications` SET `manual_pics` = ? WHERE `id` = ?', [serialized, existing.id]);
    const [after] = await conn.query('SELECT * FROM `audit_manual_verifications` WHERE `id` = ? LIMIT 1', [existing.id]);

    await recordAuditLog({
      userId: actor.id, username: actor.username, role: actor.role,
      action: 'SAVE_MANUAL_PICS', tableName: 'audit_manual_verifications', recordId: cleanBatch,
      beforeData: currentPics, afterData: nextPics, ipAddress: auditMeta.ipAddress || null,
      reason: `Simpan manual PIC (${entries.map(([k]) => FIELD_MAP[k].label).join(', ')}) batch ${cleanBatch}`,
      conn, throwOnError: false,
    });

    await conn.commit();
    return { verification: after[0], manual_pics: nextPics };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

function applyManualPicsToTrace(result, verif) {
  if (!result || !verif) return;
  const p = parseManualPics(verif.manual_pics);
  if (Object.keys(p).length === 0) return;

  if (p.flow1_fgw) result.distribusi = { ...(result.distribusi || {}), pic_fgw: p.flow1_fgw };
  if (p.flow2_qc_mikro) result.qc = { ...(result.qc || {}), qc_packing_pic_mikro: p.flow2_qc_mikro };
  if (p.flow8_qc) result.qc = { ...(result.qc || {}), qc_roast_pic: p.flow8_qc };

  if (p.flow2_pa_cop || p.flow2_pa_emp_int || p.flow2_pa_emp_ext || p.flow2_pa_abe || p.flow3_pa || p.flow4_pa || p.flow5_pa_evap || p.flow5_pa_ft || p.flow6_pa || p.flow7_pa) {
    result.pa = result.pa || {};
    if (p.flow2_pa_cop) result.pa.cop = { ...(result.pa.cop || {}), pic: p.flow2_pa_cop };
    if (p.flow2_pa_emp_int || p.flow2_pa_emp_ext) {
      result.pa.emp = {
        ...(result.pa.emp || {}),
        ...(p.flow2_pa_emp_int ? { internal_pic: p.flow2_pa_emp_int } : {}),
        ...(p.flow2_pa_emp_ext ? { external_pic: p.flow2_pa_emp_ext } : {}),
      };
    }
    if (p.flow2_pa_abe) result.pa.abe = { ...(result.pa.abe || {}), pic: p.flow2_pa_abe };
    if (p.flow7_pa) result.pa.water = { ...(result.pa.water || {}), pic_pa: p.flow7_pa };
    const cipMap = { rework: p.flow3_pa, dryer: p.flow4_pa, evaporation: p.flow5_pa_evap, final_tank: p.flow5_pa_ft, extraction: p.flow6_pa };
    if (Object.values(cipMap).some(Boolean)) {
      result.pa.cip = result.pa.cip || {};
      for (const [k, val] of Object.entries(cipMap)) {
        if (val) result.pa.cip[k] = { ...(result.pa.cip[k] || {}), pic: val };
      }
    }
  }

  if (p.flow9_upbm) {
    result.upbm = { ...(result.upbm || {}), operator: p.flow9_upbm, operator_produksi: p.flow9_upbm, pic_upbm: p.flow9_upbm };
  }
  if (p.flow11_rmw || p.flow11_qc) {
    result.rmw = result.rmw || {};
    if (p.flow11_rmw) {
      result.rmw.pic_rmw = p.flow11_rmw;
      result.rmw.rmw_pic_rmw = p.flow11_rmw;
      if (Array.isArray(result.rmw.deliveries)) {
        result.rmw.deliveries = result.rmw.deliveries.map((d) => ({ ...d, pic_rmw: p.flow11_rmw, pic: p.flow11_rmw }));
      }
    }
    if (p.flow11_qc) {
      result.rmw.pic_qc = p.flow11_qc;
      result.rmw.qc_rmw_pic = p.flow11_qc;
    }
  }
  if (p.flow12_fgw_karton || p.flow12_fgw_plastik || p.flow12_qc_karton || p.flow12_qc_plastik) {
    result.fgw = result.fgw || {};
    if (p.flow12_fgw_karton) { result.fgw.fgw_karton_pic = p.flow12_fgw_karton; result.fgw.karton_pic_fgw = p.flow12_fgw_karton; }
    if (p.flow12_fgw_plastik) { result.fgw.fgw_plastik_pic = p.flow12_fgw_plastik; result.fgw.plast_pic_fgw = p.flow12_fgw_plastik; }
    if (p.flow12_qc_karton) { result.fgw.qc_karton_pic = p.flow12_qc_karton; }
    if (p.flow12_qc_plastik) { result.fgw.qc_plastik_pic = p.flow12_qc_plastik; }
  }
}

module.exports = { MANUAL_PIC_FIELDS, parseManualPics, canEditManualPicRole, saveManualPics, applyManualPicsToTrace };
