const GBB_IN_LIMITS = {
  id_lot: 100,
  gudang: 50,
  id_lokasi: 50,
  no_lot: 100,
  jenis_kopi: 50,
  kadar_air: 50,
  no_pol: 50,
  supplier: 150,
  no_palet: 50,
  no_po: 50,
  surat_jalan: 100,
  status_mutu: 50,
  keterangan: 255,
  pic_rmw: 100,
};

const GBB_OUT_LIMITS = {
  id_keluar: 100,
  id_permintaan: 100,
  jam_keluar: 50,
  shift_keluar: 50,
  id_lot: 100,
  id_lokasi: 50,
  no_palet: 50,
  jenis_kopi: 50,
  status_fifo: 50,
  tujuan: 50,
  komposisi: 100,
};

function firstLine(val) {
  if (val === null || val === undefined) return null;
  const line = String(val)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find(Boolean);
  return line || null;
}

function sanitizeGbbRow(values, cols, limits) {
  return values.map((val, idx) => {
    const col = cols[idx];
    const limit = limits[col];
    if (!limit || typeof val !== 'string') return val;
    let next = val;
    if (col === 'keterangan') {
      next = next.replace(/\s*\r?\n\s*/g, ' ').trim();
    } else if (next.includes('\n')) {
      next = firstLine(next) || '';
    }
    if (next.length > limit) {
      next = next.slice(0, limit);
    }
    return next;
  });
}

module.exports = {
  GBB_IN_LIMITS,
  GBB_OUT_LIMITS,
  firstLine,
  sanitizeGbbRow,
};
