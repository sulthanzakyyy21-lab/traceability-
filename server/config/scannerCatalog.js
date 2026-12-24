const {
  DEFAULT_PA_SHEET_ID,
  DEFAULT_QC_BKM_SHEET_ID,
  DEFAULT_QC_ROASTING_SHEET_ID,
  DEFAULT_QC_SHEETS,
  DEFAULT_PROD_SHEETS,
  PROD_TABLE_MAP,
  QC_TABLES_BY_TOWER,
  PA_TABLE_METADATA,
} = require('./sheetConfig');
const { TABLE_METADATA } = require('../tableConfig');
const { DEFAULT_GBB_SHEET_ID } = require('../services/gbbSyncService');
const { getTableGid } = require('./sheetGidMap');

const DIVISIONS = ['Produksi', 'QC', 'PA', 'RMW', 'FGW'];

const PROD_NON_ROAST_KEYS = [
  'dryer_tower_1', 'dryer_tower_2',
  'extraction_tower_1', 'extraction_tower_2',
  'evaporation_tower_1', 'evaporation_tower_2',
  'packing_tower_1', 'packing_tower_2',
  'pemakaian_kemasan_t1', 'pemakaian_kemasan_t2',
  'proses_rework_t1', 'proses_rework_t2', 'printer_label_t1', 'printer_label_t2',
];

const ROASTING_KEYS = [
  'roasting_probat', 'roasting_scolari_1', 'roasting_scolari_2',
];

const UPBM_META = {
  upbm_data_kopi_mentah: { label: 'Data Inload Kopi Mentah UPBM', sheetName: 'Cheklist Data Kopi Mentah', sheetId: DEFAULT_PROD_SHEETS.roasting, division: 'RMW', pic: 'RMW' },
  upbm_pengisian_silo: { label: 'Laporan Pengisian Silo UPBM', sheetName: 'Checklist Laporan Pengisian Silo', sheetId: DEFAULT_PROD_SHEETS.roasting, division: 'Produksi', pic: 'Produksi' },
};

const GBB_META = {
  gbb_penerimaan: { label: 'Penerimaan Kopi Mentah', sheetName: 'INPUT_PENERIMAAN_KOPI', sheetId: DEFAULT_GBB_SHEET_ID },
  gbb_transaksi_keluar: { label: 'Pengeluaran ke UPBM', sheetName: 'INPUT_TRANSAKSI_KELUAR', sheetId: DEFAULT_GBB_SHEET_ID },
};

const FGW_META = {
  fgw_distribusi: { label: 'Distribusi Finished Goods (FGW)', sheetName: 'DATABASE' },
  fgw_incoming_kemas: { label: 'Incoming & Pengeluaran Bahan Kemas (FGW)', sheetName: 'DATA KEMAS PACKING' },
};

const TRANSFER_KOPI_META = {
  transfer_kopi_t1: { label: 'Transfer Kopi Goreng - Tower 1', sheetName: 'Sheet1', tower: 'Tower 1' },
  transfer_kopi_t2: { label: 'Transfer Kopi Goreng - Tower 2', sheetName: 'Sheet1', tower: 'Tower 2' },
};

function buildSheetUrl(sheetId, gid) {
  const base = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
  return gid !== undefined && gid !== null ? `${base}#gid=${gid}` : base;
}

function buildCatalog() {
  const items = [];

  for (const key of PROD_NON_ROAST_KEYS) {
    const cfg = PROD_TABLE_MAP[key];
    const meta = TABLE_METADATA[key] || {};
    const gid = getTableGid(key);
    items.push({
      key,
      label: meta.label || cfg.title,
      division: 'Produksi',
      pic: 'Produksi',
      tower: cfg.tower,
      pipeline: key.startsWith('printer_label_') ? 'printer_label' : 'excel',
      sheetId: cfg.sheetId,
      sheetName: cfg.sheetName,
      gid,
      sheetUrl: buildSheetUrl(cfg.sheetId, gid),
      isQc: false,
    });
  }

  for (const key of ROASTING_KEYS) {
    const cfg = PROD_TABLE_MAP[key];
    const gid = getTableGid(key);
    items.push({
      key,
      label: cfg.title,
      division: 'Produksi',
      pic: 'Produksi',
      tower: 'Non-Tower',
      pipeline: 'roasting',
      sheetId: cfg.sheetId,
      sheetName: cfg.sheetName,
      gid,
      sheetUrl: buildSheetUrl(cfg.sheetId, gid),
      isQc: false,
    });
  }

  for (const tw of ['1', '2']) {
    const sheetId = DEFAULT_QC_SHEETS[tw];
    for (const key of (QC_TABLES_BY_TOWER[tw] || [])) {
      const meta = TABLE_METADATA[key] || {};
      const gid = getTableGid(key, tw);
      items.push({
        key,
        label: meta.label || key,
        division: 'QC',
        pic: 'QC',
        tower: `Tower ${tw}`,
        pipeline: 'excel',
        sheetId,
        sheetName: null,
        gid,
        sheetUrl: buildSheetUrl(sheetId, gid),
        isQc: true,
      });
    }
  }

  items.push({
    key: 'qc_bkm',
    label: TABLE_METADATA.qc_bkm?.label || 'QC Analisa Biji Kopi Mentah (BKM)',
    division: 'QC',
    pic: 'QC',
    tower: 'Non-Tower',
    pipeline: 'qc_bkm',
    sheetId: DEFAULT_QC_BKM_SHEET_ID,
    sheetName: 'BKM',
    gid: getTableGid('qc_bkm'),
    sheetUrl: buildSheetUrl(DEFAULT_QC_BKM_SHEET_ID, getTableGid('qc_bkm')),
    isQc: true,
  });
  for (const [key, sheetName] of [['qc_roasting_probat', 'PROBAT'], ['qc_roasting_scolari_1', 'SCL.1'], ['qc_roasting_scolari_2', 'SCL.2']]) {
    const gid = getTableGid(key);
    items.push({
      key, label: TABLE_METADATA[key]?.label || key, division: 'QC', pic: 'QC', tower: 'Non-Tower',
      pipeline: 'qc_roasting', sheetId: DEFAULT_QC_ROASTING_SHEET_ID, sheetName, gid,
      sheetUrl: buildSheetUrl(DEFAULT_QC_ROASTING_SHEET_ID, gid), isQc: true,
    });
  }

  for (const [key, meta] of Object.entries(PA_TABLE_METADATA)) {
    items.push({
      key,
      label: meta.label,
      division: 'PA',
      pic: 'PA',
      tower: meta.tower,
      pipeline: 'excel',
      sheetId: DEFAULT_PA_SHEET_ID,
      sheetName: meta.sheetName,
      gid: meta.gid,
      sheetUrl: buildSheetUrl(DEFAULT_PA_SHEET_ID, meta.gid),
      isQc: true,
    });
  }

  for (const [key, info] of Object.entries(GBB_META)) {
    const gid = getTableGid(key);
    items.push({ key, label: info.label, division: 'RMW', pic: 'RMW', tower: 'Non-Tower', pipeline: 'gbb', sheetId: info.sheetId, sheetName: info.sheetName, gid, sheetUrl: buildSheetUrl(info.sheetId, gid), isQc: false });
  }

  for (const [key, info] of Object.entries(UPBM_META)) {
    const gid = getTableGid(key);
    items.push({
      key, label: info.label, division: info.division || 'RMW', pic: info.pic || 'RMW',
      tower: 'Non-Tower', pipeline: 'upbm', sheetId: info.sheetId, sheetName: info.sheetName,
      gid, sheetUrl: buildSheetUrl(info.sheetId, gid), isQc: false,
    });
  }

  for (const [key, info] of Object.entries(FGW_META)) {
    items.push({ key, label: info.label, division: 'FGW', pic: 'FGW', tower: 'Non-Tower', pipeline: 'fgw', sheetId: null, sheetName: info.sheetName, gid: null, sheetUrl: null, isQc: false });
  }
  for (const [key, info] of Object.entries(TRANSFER_KOPI_META)) {
    items.push({ key, label: info.label, division: 'Produksi', pic: 'Produksi', tower: info.tower, pipeline: 'transfer_kopi', sheetId: null, sheetName: info.sheetName, gid: null, sheetUrl: null, isQc: false });
  }

  return items;
}

const SCANNER_CATALOG = buildCatalog();
const SCANNER_CATALOG_MAP = Object.fromEntries(SCANNER_CATALOG.map((item) => [item.key, item]));
const SEQUENTIAL_BATCH_TABLES = new Set([
  'extraction_tower_1', 'extraction_tower_2',
  'evaporation_tower_1', 'evaporation_tower_2',
  'dryer_tower_1', 'dryer_tower_2',
  'packing_tower_1', 'packing_tower_2',
  'qc_dryer_t1', 'qc_feed_tank_t1', 'qc_final_tank_t1', 'qc_evaporasi_t1', 'qc_tank_system_t1',
  'qc_pure_aroma_t1', 'qc_hydro_t1', 'qc_aroma_t1', 'qc_grinding_t1', 'qc_mesh_t1',
  'qc_dryer_t2', 'qc_feed_tank_t2', 'qc_final_tank_t2', 'qc_evaporasi_t2', 'qc_tank_system_t2',
  'qc_pure_aroma_t2', 'qc_hydro_t2', 'qc_aroma_t2', 'qc_grinding_t2', 'qc_mesh_t2',
]);

module.exports = {
  DIVISIONS,
  SCANNER_CATALOG,
  SCANNER_CATALOG_MAP,
  SEQUENTIAL_BATCH_TABLES,
};
