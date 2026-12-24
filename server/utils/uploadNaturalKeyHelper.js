const { normalizeVal } = require('../services/excelDeduplication');

const NATURAL_KEY_RULES = {
  transfer_kopi_t1: {
    useSheetRow: false,
    cols: ['tanggal', 'jam', 'sumber', 'tujuan'],
    required: ['tanggal', 'sumber', 'tujuan'],
  },
  transfer_kopi_t2: {
    useSheetRow: false,
    cols: ['tanggal', 'jam', 'sumber', 'tujuan'],
    required: ['tanggal', 'sumber', 'tujuan'],
  },
  fgw_distribusi: {
    useSheetRow: true,
    cols: ['tanggal_produksi', 'batch', 'pallet', 'start_no', 'end_no', 'no_urut'],
    required: ['batch'],
    requireAnyOf: ['pallet', 'start_no', 'no_urut'],
  },
  fgw_incoming_kemas: {
    useSheetRow: true,
    cols: ['tgl_kedatangan', 'nama_barang', 'no_batch', 'pallet', 'no_surat_jalan'],
    required: ['nama_barang'],
    requireAnyOf: ['no_batch', 'no_surat_jalan', 'pallet'],
  },
  qc_roasting_probat: {
    useSheetRow: false,
    cols: ['tanggal', 'silo_degassing', 'shift', 'batch', 'jenis_produk'],
    required: ['tanggal', 'silo_degassing', 'batch'],
  },
  qc_roasting_scolari_1: {
    useSheetRow: false,
    cols: ['tanggal', 'silo_degassing', 'shift', 'batch', 'jenis_produk'],
    required: ['tanggal', 'silo_degassing', 'batch'],
  },
  qc_roasting_scolari_2: {
    useSheetRow: false,
    cols: ['tanggal', 'silo_degassing', 'shift', 'batch', 'jenis_produk'],
    required: ['tanggal', 'silo_degassing', 'batch'],
  },
};

function getUploadKeyRule(tableName) {
  return NATURAL_KEY_RULES[tableName] || { useSheetRow: true, cols: [] };
}

function buildNaturalKey(rowOrObj, columns, rule, isObj) {
  if (!rule || !rule.cols || rule.cols.length === 0) return null;
  const getVal = (colName) => {
    if (isObj) return normalizeVal(rowOrObj[colName]);
    const idx = columns.indexOf(colName);
    return idx === -1 ? '' : normalizeVal(rowOrObj[idx]);
  };
  if (rule.required && rule.required.some((c) => !getVal(c))) return null;
  if (rule.requireAnyOf && !rule.requireAnyOf.some((c) => Boolean(getVal(c)))) return null;
  return rule.cols.map(getVal).join('||');
}

module.exports = { getUploadKeyRule, buildNaturalKey };
