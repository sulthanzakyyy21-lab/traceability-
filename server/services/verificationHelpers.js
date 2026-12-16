function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function hasField(obj, key) {
  return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined);
}

function validateBatchContext(no_batch, tahun, tower) {
  const cleanBatch = String(no_batch || '').trim();
  if (!cleanBatch) {
    throw createHttpError(400, 'no_batch wajib diisi.');
  }
  if (tahun === undefined || tahun === null || String(tahun).trim() === '') {
    throw createHttpError(400, 'tahun wajib diisi.');
  }
  const cleanYear = Number(tahun);
  if (!Number.isInteger(cleanYear) || cleanYear < 2000 || cleanYear > 2100) {
    throw createHttpError(400, 'tahun tidak valid (harus tahun 2000–2100).');
  }
  const cleanTower = String(tower ?? '').trim();
  if (!['1', '2'].includes(cleanTower)) {
    throw createHttpError(400, 'tower wajib diisi dan bernilai 1 atau 2.');
  }
  return { cleanBatch, cleanYear, cleanTower };
}

function isVerificationComplete(v) {
  if (!v) return false;
  return Boolean(
    String(v.konsentrasi_lye || '').trim() &&
    String(v.helper_packing || '').trim() &&
    v.status_pa === 'verified' &&
    v.status_produksi === 'verified' &&
    v.verified_by_pa_user_id != null &&
    v.verified_by_produksi_user_id != null &&
    Number(v.verified_by_pa_user_id) !== Number(v.verified_by_produksi_user_id) &&
    v.verified_at_pa &&
    v.verified_at_produksi
  );
}

function validateDivisionRequest(actor, body = {}) {
  if (!actor || !actor.id || !actor.username || !actor.role) {
    throw createHttpError(401, 'Identitas sesi pengguna tidak valid.');
  }
  const role = actor.role;
  const action = body.action ? String(body.action).trim() : '';

  if (!['pa', 'produksi', 'qc', 'admin'].includes(role)) {
    throw createHttpError(403, `Peran '${role}' tidak memiliki izin verifikasi.`);
  }

  if (actor.job_level === 'manager' && ['pa', 'produksi', 'qc'].includes(role)) {
    throw createHttpError(403, 'Jabatan Manager tidak mengisi atau mengubah parameter lapangan. Parameter diisi & dikonfirmasi oleh Staff/SPV, lalu Manager memberikan persetujuan checklist divisi.');
  }

  const touchesPa = hasField(body, 'konsentrasi_lye') || hasField(body, 'pic_pa') || hasField(body, 'status_pa');
  const touchesProd = hasField(body, 'helper_packing') || hasField(body, 'pic_produksi') || hasField(body, 'status_produksi');
  const touchesQc = hasField(body, 'no_coa') || hasField(body, 'verifikasi_kendaraan') || hasField(body, 'pic_qc') || hasField(body, 'status_qc');

  if (role === 'pa') {
    const badAction = action && !['save_draft_pa', 'verify_pa', 'unverify_pa'].includes(action);
    if (touchesProd || touchesQc || badAction) {
      throw createHttpError(403, 'Akses ditolak: Peran PA hanya boleh mengubah parameter & persetujuan divisi PA.');
    }
    if (hasField(body, 'status_pa') && !['draft', 'verified'].includes(body.status_pa)) {
      throw createHttpError(400, 'status_pa harus bernilai draft atau verified.');
    }
  }

  if (role === 'produksi') {
    const badAction = action && !['save_draft_produksi', 'verify_produksi', 'unverify_produksi'].includes(action);
    if (touchesPa || touchesQc || badAction) {
      throw createHttpError(403, 'Akses ditolak: Peran Produksi hanya boleh mengubah parameter & persetujuan divisi Produksi.');
    }
    if (hasField(body, 'status_produksi') && !['draft', 'verified'].includes(body.status_produksi)) {
      throw createHttpError(400, 'status_produksi harus bernilai draft atau verified.');
    }
  }

  if (role === 'qc') {
    const badAction = action && !['save_draft_qc', 'verify_qc', 'unverify_qc'].includes(action);
    if (touchesPa || touchesProd || badAction) {
      throw createHttpError(403, 'Akses ditolak: Peran QC hanya boleh mengubah parameter & persetujuan divisi QC.');
    }
    if (hasField(body, 'status_qc') && !['draft', 'verified'].includes(body.status_qc)) {
      throw createHttpError(400, 'status_qc harus bernilai draft atau verified.');
    }
  }

  if (role === 'admin') {
    if (
      body.status_pa === 'verified' ||
      body.status_produksi === 'verified' ||
      body.status_qc === 'verified' ||
      action === 'verify_pa' ||
      action === 'verify_produksi' ||
      action === 'verify_qc'
    ) {
      throw createHttpError(403, 'Admin dilarang menandatangani persetujuan atas nama divisi PA, Produksi, atau QC.');
    }
    if (!['', 'unverify_pa', 'unverify_produksi', 'unverify_qc', 'admin_correction'].includes(action)) {
      throw createHttpError(400, `Aksi admin '${action}' tidak valid.`);
    }
  }
}

function resolveAuditActionAndReason({ actor, action, batch, verified, isComplete, reason }) {
  if (action === 'unverify_pa' || action === 'unverify_produksi') {
    return {
      auditAction: 'UNVERIFY',
      reason: reason || `Pembatalan konfirmasi ${action === 'unverify_pa' ? 'PA' : 'Produksi'} batch ${batch} oleh ${actor.username}`,
    };
  }
  if (actor.role === 'admin') {
    return {
      auditAction: 'ADMIN_CORRECTION',
      reason: reason || `Koreksi admin pada batch ${batch} oleh ${actor.username}`,
    };
  }
  if (isComplete) {
    return {
      auditAction: 'VERIFY_LOCKED',
      reason: `Verifikasi dual sign-off selesai untuk batch ${batch} (PA: ${verified.verified_by_pa_username}, Prod: ${verified.verified_by_produksi_username})`,
    };
  }
  return {
    auditAction: 'VERIFY_UPDATE',
    reason: `Update verifikasi ${actor.role.toUpperCase()} batch ${batch} oleh ${actor.username}`,
  };
}

module.exports = {
  createHttpError,
  hasField,
  validateBatchContext,
  isVerificationComplete,
  validateDivisionRequest,
  resolveAuditActionAndReason,
};
