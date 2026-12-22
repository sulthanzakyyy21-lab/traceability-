const { createHash } = require('node:crypto');

const divisions = ['produksi', 'qc', 'fgw', 'rmw', 'pa'];
const levels = ['staff', 'spv', 'manager'];

function fail(code, message) {
  throw Object.assign(new Error(message), { statusCode: code });
}

function context({ batch, tahun, tower }) {
  const m = /^([AB]?)(\d{1,5})(?:\/(\d{2}))?$/.exec(String(batch ?? '').trim().toUpperCase());
  const year = Number(tahun);
  const tw = String(tower);
  if (
    !m || !Number.isInteger(year) || year < 2000 || year > 2099 || !['1', '2'].includes(tw) ||
    (m[3] && m[3] !== String(year).slice(-2)) || (m[1] && m[1] !== (tw === '1' ? 'A' : 'B'))
  ) {
    fail(400, 'Batch, tahun, atau tower tidak sesuai.');
  }
  return { batch: String(Number(m[2])), tahun: year, tower: tw };
}

function digest(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

function resolveDataStatus(unit, hash) {
  if (!unit.approvalEligible) return hash ? 'unmapped_with_data' : 'unmapped';
  return hash ? 'available' : 'missing';
}

function effective(unit, record, hash) {
  if (!unit.approvalEligible) return 'unmapped';
  if (!hash) return 'missing';
  if (!record || record.digest !== hash) return 'draft';
  return record.status || 'draft';
}

function isManager(actor) {
  return actor?.job_level === 'manager' && (divisions.includes(actor?.role) || actor?.role === 'viewer');
}

function allowed(actor) {
  return (divisions.includes(actor?.role) && levels.includes(actor?.job_level)) || isManager(actor);
}

function transition(actor, unit, status, action, submitter, reason) {
  if (!unit.approvalEligible) {
    fail(403, unit.unmappedReason || 'Blok ini belum bisa disetujui karena keterkaitan sumber/aturan SOP belum disahkan.');
  }
  if (!allowed(actor) || (!isManager(actor) && actor.role !== unit.role)) {
    fail(403, 'Tindakan ini bukan kewenangan departemen Anda.');
  }

  // Tahap 1: Staff dan SPV memiliki hak kerja yang sama pada departemen pemilik
  if (action === 'submit') {
    if (!['staff', 'spv'].includes(actor.job_level) || actor.role !== unit.role) {
      fail(403, 'Pengajuan tahap pertama hanya dapat dilakukan oleh Staff atau SPV departemen pemilik.');
    }
    if (!['draft', 'returned'].includes(status)) {
      fail(409, 'Status berubah atau data tidak tersedia. Muat ulang.');
    }
    return 'submitted';
  }

  // Tahap 2: Manager (lintas semua divisi, akun berbeda dari pengaju)
  if (['approve', 'return', 'reopen'].includes(action)) {
    if (!isManager(actor)) {
      fail(403, 'Keputusan pemeriksaan kedua dan persetujuan akhir hanya dimiliki oleh Manager.');
    }
    if (!submitter || Number(submitter) === Number(actor.id)) {
      fail(403, 'Akun Manager harus berbeda dari akun pengaju pemeriksaan tahap pertama.');
    }
    if (action === 'approve') {
      if (status !== 'submitted') fail(409, 'Blok belum diajukan atau bukti telah berubah. Muat ulang.');
      return 'verified';
    }
    if (action === 'return') {
      if (status !== 'submitted') fail(409, 'Hanya blok yang sedang menunggu persetujuan yang dapat dikembalikan.');
      if (!reason || typeof reason !== 'string' || !reason.trim() || reason.length > 255) {
        fail(400, 'Isi alasan pengembalian, maksimal 255 karakter.');
      }
      return 'returned';
    }
    if (status !== 'verified') fail(409, 'Hanya blok yang sudah disetujui yang dapat dibuka kembali.');
    if (!reason || typeof reason !== 'string' || !reason.trim() || reason.length > 255) {
      fail(400, 'Isi alasan pembukaan kembali, maksimal 255 karakter.');
    }
    return 'returned';
  }

  fail(400, 'Aksi pemeriksaan tidak valid.');
}

function present(actor, unit, row, rows) {
  const hash = digest(rows);
  const status = effective(unit, row, hash);
  const dataStatus = resolveDataStatus(unit, hash);
  const base = {
    id: unit.id,
    flowNumber: unit.flowNumber,
    flowTitle: unit.flowTitle,
    clusterKey: unit.clusterKey,
    label: unit.label,
    role: unit.role,
    approvalEligible: Boolean(unit.approvalEligible),
    unmappedReason: unit.unmappedReason || null,
    dataStatus,
    status,
    reviewer: status === 'verified' ? row?.reviewer || null : null,
    reviewed_at: status === 'verified' ? row?.reviewed_at || null : null,
  };
  if ((!isManager(actor) && actor.role !== unit.role) || !allowed(actor)) return base;

  const actions = ['submit', 'approve', 'return', 'reopen'].filter((act) => {
    try {
      transition(actor, unit, status, act, row?.submitted_by, 'alasan');
      return true;
    } catch {
      return false;
    }
  });

  return {
    ...base,
    rows,
    rowCount: rows.length,
    revision: `${row?.version || 0}:${hash || '-'}`,
    actions,
    submitted_by: row?.digest === hash ? row?.submitted_by || null : null,
    reason: row?.digest === hash ? row?.reason || null : null,
  };
}

function summarize(sections) {
  const totalBlocks = sections.length;
  const eligible = sections.filter((s) => s.approvalEligible);
  const approvedCount = eligible.filter((s) => s.status === 'verified').length;
  const pendingManagerCount = eligible.filter((s) => s.status === 'submitted').length;
  const returnedCount = eligible.filter((s) => s.status === 'returned').length;
  const unmappedCount = sections.filter((s) => !s.approvalEligible).length;
  const allEligibleApproved = eligible.length > 0 && approvedCount === eligible.length && unmappedCount === 0;
  return {
    totalBlocks,
    eligibleBlocks: eligible.length,
    approvedCount,
    pendingManagerCount,
    returnedCount,
    unmappedCount,
    allEligibleApproved,
  };
}

module.exports = { divisions, levels, isManager, allowed, context, effective, digest, transition, present, summarize, fail };
