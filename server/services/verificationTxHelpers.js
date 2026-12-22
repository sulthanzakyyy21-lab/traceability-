const { createHttpError, hasField } = require('./verificationHelpers');
const { evaluateFlowPicGate } = require('../review/completionGate');

function buildDivisionUpdate(actor, payload, existing) {
  const action = payload.action ? String(payload.action).trim() : '';
  const actorName = String(actor.full_name || actor.username).trim();
  const durSec = parseInt(payload.duration_seconds, 10) || 0;
  const sets = [];
  const params = [];

  if (actor.role === 'pa') {
    if (action === 'unverify_pa') {
      sets.push('`status_pa` = ?', '`verified_at_pa` = NULL', '`verified_by_pa_user_id` = NULL', '`verified_by_pa_username` = NULL');
      params.push('draft');
    } else {
      const lye = hasField(payload, 'konsentrasi_lye') ? String(payload.konsentrasi_lye || '').trim() : String(existing.konsentrasi_lye || '').trim();
      const isVerify = payload.status_pa === 'verified' || action === 'verify_pa';
      if (isVerify && !lye) throw createHttpError(400, 'Konsentrasi Lye wajib diisi sebelum konfirmasi PA.');
      sets.push('`konsentrasi_lye` = ?', '`pic_pa` = ?', '`status_pa` = ?');
      params.push(lye || null, actorName, isVerify ? 'verified' : 'draft');
      if (isVerify) {
        sets.push('`verified_at_pa` = NOW()', '`verified_by_pa_user_id` = ?', '`verified_by_pa_username` = ?');
        params.push(actor.id, actor.username);
      } else {
        sets.push('`verified_at_pa` = NULL', '`verified_by_pa_user_id` = NULL', '`verified_by_pa_username` = NULL');
      }
    }
  } else if (actor.role === 'produksi') {
    if (action === 'unverify_produksi') {
      sets.push('`status_produksi` = ?', '`verified_at_produksi` = NULL', '`verified_by_produksi_user_id` = NULL', '`verified_by_produksi_username` = NULL');
      params.push('draft');
    } else {
      const helper = hasField(payload, 'helper_packing') ? String(payload.helper_packing || '').trim() : String(existing.helper_packing || '').trim();
      const isVerify = payload.status_produksi === 'verified' || action === 'verify_produksi';
      if (isVerify && !helper) throw createHttpError(400, 'Helper Packing wajib diisi sebelum konfirmasi Produksi.');
      sets.push('`helper_packing` = ?', '`pic_produksi` = ?', '`status_produksi` = ?');
      params.push(helper || null, actorName, isVerify ? 'verified' : 'draft');
      if (isVerify) {
        sets.push('`verified_at_produksi` = NOW()', '`verified_by_produksi_user_id` = ?', '`verified_by_produksi_username` = ?');
        params.push(actor.id, actor.username);
      } else {
        sets.push('`verified_at_produksi` = NULL', '`verified_by_produksi_user_id` = NULL', '`verified_by_produksi_username` = NULL');
      }
    }
  } else if (actor.role === 'qc') {
    if (action === 'unverify_qc') {
      sets.push('`status_qc` = ?', '`verified_at_qc` = NULL', '`verified_by_qc_user_id` = NULL', '`verified_by_qc_username` = NULL');
      params.push('draft');
    } else {
      const noCoa = hasField(payload, 'no_coa') ? String(payload.no_coa || '').trim() : String(existing.no_coa || '').trim();
      const verifKend = hasField(payload, 'verifikasi_kendaraan') ? String(payload.verifikasi_kendaraan || '').trim() : String(existing.verifikasi_kendaraan || '').trim();
      const isVerify = payload.status_qc === 'verified' || action === 'verify_qc';
      if (verifKend && !['OK', 'Not OK'].includes(verifKend)) {
        throw createHttpError(400, 'Verifikasi kendaraan pengiriman harus bernilai OK atau Not OK.');
      }
      if (isVerify && (!noCoa || !verifKend)) {
        throw createHttpError(400, 'Nomor CoA dan Verifikasi kendaraan pengiriman wajib diisi sebelum konfirmasi QC.');
      }
      sets.push('`no_coa` = ?', '`verifikasi_kendaraan` = ?', '`pic_qc` = ?', '`status_qc` = ?');
      params.push(noCoa || null, verifKend || null, actorName, isVerify ? 'verified' : 'draft');
      if (isVerify) {
        sets.push('`verified_at_qc` = NOW()', '`verified_by_qc_user_id` = ?', '`verified_by_qc_username` = ?');
        params.push(actor.id, actor.username);
      } else {
        sets.push('`verified_at_qc` = NULL', '`verified_by_qc_user_id` = NULL', '`verified_by_qc_username` = NULL');
      }
    }
  } else if (actor.role === 'admin') {
    const note = String(payload.reason || `Koreksi admin (${actor.username})`).slice(0, 255);
    if (action === 'unverify_pa' || hasField(payload, 'konsentrasi_lye')) {
      if (hasField(payload, 'konsentrasi_lye')) {
        sets.push('`konsentrasi_lye` = ?');
        params.push(String(payload.konsentrasi_lye || '').trim() || null);
      }
      sets.push('`status_pa` = ?', '`verified_at_pa` = NULL', '`verified_by_pa_user_id` = NULL', '`verified_by_pa_username` = NULL');
      params.push('draft');
    }
    if (action === 'unverify_produksi' || hasField(payload, 'helper_packing')) {
      if (hasField(payload, 'helper_packing')) {
        sets.push('`helper_packing` = ?');
        params.push(String(payload.helper_packing || '').trim() || null);
      }
      sets.push('`status_produksi` = ?', '`verified_at_produksi` = NULL', '`verified_by_produksi_user_id` = NULL', '`verified_by_produksi_username` = NULL');
      params.push('draft');
    }
    if (action === 'unverify_qc' || hasField(payload, 'no_coa') || hasField(payload, 'verifikasi_kendaraan')) {
      if (hasField(payload, 'no_coa')) {
        sets.push('`no_coa` = ?');
        params.push(String(payload.no_coa || '').trim() || null);
      }
      if (hasField(payload, 'verifikasi_kendaraan')) {
        const vk = String(payload.verifikasi_kendaraan || '').trim();
        if (vk && !['OK', 'Not OK'].includes(vk)) throw createHttpError(400, 'Verifikasi kendaraan pengiriman harus bernilai OK atau Not OK.');
        sets.push('`verifikasi_kendaraan` = ?');
        params.push(vk || null);
      }
      sets.push('`status_qc` = ?', '`verified_at_qc` = NULL', '`verified_by_qc_user_id` = NULL', '`verified_by_qc_username` = NULL');
      params.push('draft');
    }
    if (sets.length === 0) throw createHttpError(400, 'Tidak ada perubahan koreksi admin yang valid.');
    sets.push('`admin_corrected_by` = ?', '`admin_corrected_at` = NOW()', '`admin_correction_note` = ?');
    params.push(actor.username, note);
  }

  if (durSec > 0) {
    sets.push('`duration_seconds` = CASE WHEN ? > 0 THEN ? ELSE `duration_seconds` END');
    params.push(durSec, durSec);
  }

  return { sets, params, durSec, action };
}

function getBatchVariants(b) {
  const clean = String(b || '').trim();
  const numOnly = clean.replace(/^[a-zA-Z]/, '');
  const withA = clean.startsWith('A') ? clean : `A${clean}`;
  return [clean, numOnly, withA];
}

async function syncRelatedStatusTx(conn, { cleanBatch, cleanYear, cleanTower, durSec, verified, wasComplete, isComplete, action, actorRole }) {
  const variants = getBatchVariants(cleanBatch);
  const flowGate = await evaluateFlowPicGate(conn, { batch: cleanBatch, tahun: cleanYear, tower: cleanTower });
  const canComplete = isComplete && (!flowGate.enforceable || flowGate.eligible);

  if (canComplete) {
    const dur = durSec || verified.duration_seconds || 1;
    await conn.query(
      "UPDATE `audit_session_state` SET `status` = 'completed', `end_time` = NOW(), `duration_seconds` = CASE WHEN `duration_seconds` = 0 THEN ? ELSE `duration_seconds` END WHERE (`no_batch` IN (?, ?, ?) OR `session_key` IN (?, ?, ?)) AND `tahun` = ? AND `tower` = ?",
      [dur, ...variants, ...variants, cleanYear, cleanTower]
    );
    await conn.query(
      "UPDATE `traceability_work_orders` SET `status` = 'completed', `duration` = ?, `manual_total_waktu` = ? WHERE `no_batch` IN (?, ?, ?) AND `tahun` = ? AND `tower` = ?",
      [`${dur} detik`, `${dur} detik`, ...variants, cleanYear, cleanTower]
    );
  } else if ((wasComplete && !canComplete) || action === 'unverify_pa' || action === 'unverify_produksi' || actorRole === 'admin') {
    await conn.query(
      "UPDATE `audit_session_state` SET `status` = 'running', `end_time` = NULL WHERE (`no_batch` IN (?, ?, ?) OR `session_key` IN (?, ?, ?)) AND `tahun` = ? AND `tower` = ?",
      [...variants, ...variants, cleanYear, cleanTower]
    );
    await conn.query(
      "UPDATE `traceability_work_orders` SET `status` = 'running', `duration` = '', `manual_total_waktu` = '' WHERE `no_batch` IN (?, ?, ?) AND `tahun` = ? AND `tower` = ?",
      [...variants, cleanYear, cleanTower]
    );
  }
}

module.exports = {
  getBatchVariants,
  buildDivisionUpdate,
  syncRelatedStatusTx,
};
