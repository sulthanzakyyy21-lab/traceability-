const { QC_TABLE_COLUMNS_MAP_T1 } = require('./qcColumnsT1');
const { QC_TABLE_COLUMNS_MAP_T2 } = require('./qcColumnsT2');
const { PA_TABLE_METADATA } = require('./paMetadata');
const { getTableGid } = require('./sheetGidMap');

const DEFAULT_PA_SHEET_ID = process.env.GOOGLE_SHEET_PA_ID || '1C8dxDDxdR2RxId5FS0y5Fs1h4XxHFqCyF7g1Q_GFJ38';
const DEFAULT_QC_BKM_SHEET_ID = process.env.GOOGLE_SHEET_QC_BKM_ID || '12rRRLU_Dd5J5V2jq0ZMMCl4-4NPj0fWZHs_jgQBbfU0';
const DEFAULT_QC_ROASTING_SHEET_ID = process.env.GOOGLE_SHEET_QC_ROASTING_ID || '1BigAuiRflWJJJZ1w1785MeHvSpltFpzAFpjE-x2MbXc';

const DEFAULT_QC_SHEETS = {
  '1': process.env.GOOGLE_SHEET_QC_T1_ID || process.env.GOOGLE_SHEET_QC_ID || '1gYPOqD4NT0v3U0eZewDCYNpwf-3zk_iclXsJcTsITdo',
  '2': process.env.GOOGLE_SHEET_QC_T2_ID || '18skCecZKGdFj8uSE7hu7F-X8XQ2PD1Ys5EIvdh8iez8',
};

const DEFAULT_PROD_SHEETS = {
  roasting: process.env.GOOGLE_SHEET_ROASTING_ID || '1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE',
  extraction_t1: process.env.GOOGLE_SHEET_EXT_T1_ID || '1JZGk5sPI0VnbVaU7c0xMDVx4DlX7WfsFS_rf292-Mk8',
  evaporation_t1: process.env.GOOGLE_SHEET_EVAP_T1_ID || process.env.GOOGLE_SHEET_EXT_T1_ID || '1JZGk5sPI0VnbVaU7c0xMDVx4DlX7WfsFS_rf292-Mk8',
  extraction_t2: process.env.GOOGLE_SHEET_EXT_T2_ID || '1DILvtmlL4zIzOeMusV7AHAiIn5v2jckpuD4eLzdFFFM',
  evaporation_t2: process.env.GOOGLE_SHEET_EVAP_T2_ID || process.env.GOOGLE_SHEET_EXT_T2_ID || '1DILvtmlL4zIzOeMusV7AHAiIn5v2jckpuD4eLzdFFFM',
  dryer_t1: process.env.GOOGLE_SHEET_DRYER_T1_ID || '19J2qf2d4lKGfPZ4SeY6w7ZW1BIv4SoVC3MVS7WP1QCo',
  packing_t1: process.env.GOOGLE_SHEET_PACKING_T1_ID || process.env.GOOGLE_SHEET_DRYER_T1_ID || '19J2qf2d4lKGfPZ4SeY6w7ZW1BIv4SoVC3MVS7WP1QCo',
  dryer_t2: process.env.GOOGLE_SHEET_DRYER_T2_ID || '1y0u7E1qLo9wuaDrtYOrl2skzMYfMVTAi7OtX44WiaAQ',
  packing_t2: process.env.GOOGLE_SHEET_PACKING_T2_ID || process.env.GOOGLE_SHEET_DRYER_T2_ID || '1y0u7E1qLo9wuaDrtYOrl2skzMYfMVTAi7OtX44WiaAQ',
};

const GDRIVE_FOLDER_ID = process.env.GOOGLE_DRIVE_FOLDER_ID || '1fNUUqJSoE1JesqkkmKZ6PU4dDP5MEswn';

const QC_TABLES_BY_TOWER = {
  '1': Object.keys(QC_TABLE_COLUMNS_MAP_T1),
  '2': Object.keys(QC_TABLE_COLUMNS_MAP_T2),
};

const PROD_TABLE_MAP = {
  roasting_probat: { sheetId: DEFAULT_PROD_SHEETS.roasting, title: 'Roasting Probat', sheetName: 'Checklist Hasil Produksi Roasting Probat', tower: 'Non-Tower', flow: 'ROASTING' },
  roasting_scolari_1: { sheetId: DEFAULT_PROD_SHEETS.roasting, title: 'Roasting Scolari 1', sheetName: 'Checklist Hasil Produksi Roasting Scolari 1', tower: 'Non-Tower', flow: 'ROASTING' },
  roasting_scolari_2: { sheetId: DEFAULT_PROD_SHEETS.roasting, title: 'Roasting Scolari 2', sheetName: 'Checklist Hasil Produksi Roasting Scolari 2', tower: 'Non-Tower', flow: 'ROASTING' },
  upbm_data_kopi_mentah: { sheetId: DEFAULT_PROD_SHEETS.roasting, title: 'Data Kopi Mentah UPBM', sheetName: 'Cheklist Data Kopi Mentah', tower: 'Non-Tower', flow: 'UPBM' },
  upbm_pengisian_silo: { sheetId: DEFAULT_PROD_SHEETS.roasting, title: 'Laporan Pengisian Silo UPBM', sheetName: 'Checklist Laporan Pengisian Silo', tower: 'Non-Tower', flow: 'UPBM' },
  extraction_tower_1: { sheetId: DEFAULT_PROD_SHEETS.extraction_t1, title: 'Checklist Tower 1 (Ekstraksi)', sheetName: 'Checklist Hasil Ekstraksi', tower: 'Tower 1', flow: 'EXTRACTION' },
  evaporation_tower_1: { sheetId: DEFAULT_PROD_SHEETS.evaporation_t1, title: 'Checklist Tower 1 (Ekstraksi - Evaporasi)', sheetName: 'Checklist Hasil Evaporasi', tower: 'Tower 1', flow: 'EVAPORATION' },
  extraction_tower_2: { sheetId: DEFAULT_PROD_SHEETS.extraction_t2, title: 'Checklist Tower 2 (Ekstraksi)', sheetName: 'Checklist Hasil Ekstraksi', tower: 'Tower 2', flow: 'EXTRACTION' },
  evaporation_tower_2: { sheetId: DEFAULT_PROD_SHEETS.evaporation_t2, title: 'Checklist Tower 2 (Ekstraksi - Evaporasi)', sheetName: 'Checklist Hasil Evaporasi', tower: 'Tower 2', flow: 'EVAPORATION' },
  dryer_tower_1: { sheetId: DEFAULT_PROD_SHEETS.dryer_t1, title: 'Checklist Dryer - Tower 1', sheetName: 'Checklist Scada Dryer - T1', tower: 'Tower 1', flow: 'DRYER' },
  packing_tower_1: { sheetId: DEFAULT_PROD_SHEETS.packing_t1, title: 'Checklist Dryer - Tower 1 (Packing)', sheetName: 'Laporan Hasil Produksi - T1', tower: 'Tower 1', flow: 'PACKING' },
  dryer_tower_2: { sheetId: DEFAULT_PROD_SHEETS.dryer_t2, title: 'Checklist Dryer - Tower 2', sheetName: 'Checklist Scada Dryer - T2', tower: 'Tower 2', flow: 'DRYER' },
  packing_tower_2: { sheetId: DEFAULT_PROD_SHEETS.packing_t2, title: 'Checklist Dryer - Tower 2 (Packing)', sheetName: 'Laporan Hasil Produksi - T2', tower: 'Tower 2', flow: 'PACKING' },
  pemakaian_kemasan_t1: { sheetId: DEFAULT_PROD_SHEETS.dryer_t1, title: 'Pemakaian Kemasan - Tower 1', sheetName: 'Laporan Pemakaian Kemasan -T1', tower: 'Tower 1', flow: 'PACKING' },
  pemakaian_kemasan_t2: { sheetId: DEFAULT_PROD_SHEETS.dryer_t2, title: 'Pemakaian Kemasan - Tower 2', sheetName: 'Laporan Pemakaian Kemasan -T2', tower: 'Tower 2', flow: 'PACKING' },
  proses_rework_t1: { sheetId: DEFAULT_PROD_SHEETS.dryer_t1, title: 'Proses Rework - Tower 1', sheetName: 'Checklist Proses Rework - T1', tower: 'Tower 1', flow: 'REWORK' },
  proses_rework_t2: { sheetId: DEFAULT_PROD_SHEETS.dryer_t2, title: 'Proses Rework - Tower 2', sheetName: 'Checklist Proses Rework - T2', tower: 'Tower 2', flow: 'REWORK' },
  printer_label_t1: { sheetId: DEFAULT_PROD_SHEETS.dryer_t1, title: 'Data Hasil Printer Label - T1', sheetName: 'Data Hasil Printer Label Untuk Hasil Produksi-T1', tower: 'Tower 1', flow: 'PACKING' },
  printer_label_t2: { sheetId: DEFAULT_PROD_SHEETS.dryer_t2, title: 'Data Hasil Printer Label - T2', sheetName: 'Data Hasil Printer Label Untuk Hasil Produksi - T2', tower: 'Tower 2', flow: 'PACKING' },
};

function getSpreadsheetId(tower = '1') {
  return DEFAULT_QC_SHEETS[String(tower)] || DEFAULT_QC_SHEETS['1'];
}

function getTableSheetUrl(tableName) {
  if (PA_TABLE_METADATA[tableName]) {
    return `https://docs.google.com/spreadsheets/d/${DEFAULT_PA_SHEET_ID}/edit#gid=${PA_TABLE_METADATA[tableName].gid}`;
  }
  const gid = getTableGid(tableName);
  const gidPart = gid ? `#gid=${gid}` : '';
  if (tableName.startsWith('gbb_')) {
    const gbbSheetId = process.env.GOOGLE_SHEET_GBB_ID || '12-KuVWk_kfvv9aM10y8BXrMuPJPiEcEAl8BSaKmHPxk';
    return `https://docs.google.com/spreadsheets/d/${gbbSheetId}/edit${gidPart}`;
  }
  if (PROD_TABLE_MAP[tableName]) {
    return `https://docs.google.com/spreadsheets/d/${PROD_TABLE_MAP[tableName].sheetId}/edit${gidPart}`;
  }
  if (tableName === 'qc_bkm') {
    return `https://docs.google.com/spreadsheets/d/${DEFAULT_QC_BKM_SHEET_ID}/edit#gid=539132054`;
  }
  if (tableName.startsWith('qc_roasting_')) {
    return `https://docs.google.com/spreadsheets/d/${DEFAULT_QC_ROASTING_SHEET_ID}/edit${gidPart}`;
  }
  if (QC_TABLE_COLUMNS_MAP_T2[tableName]) {
    const qcGid = getTableGid(tableName, '2');
    return `https://docs.google.com/spreadsheets/d/${DEFAULT_QC_SHEETS['2']}/edit${qcGid ? `#gid=${qcGid}` : ''}`;
  }
  if (QC_TABLE_COLUMNS_MAP_T1[tableName]) {
    const qcGid = getTableGid(tableName, '1');
    return `https://docs.google.com/spreadsheets/d/${DEFAULT_QC_SHEETS['1']}/edit${qcGid ? `#gid=${qcGid}` : ''}`;
  }
  return null;
}

const { fetchQcSheetBuffer } = require('../services/qcGoogleAuthService');
const { fetchProdSheetBuffer } = require('../services/prodGoogleAuthService');

function getExportUrl(sheetId) {
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
}

function isQcSheet(sheetId) {
  return sheetId === DEFAULT_QC_SHEETS['1'] || sheetId === DEFAULT_QC_SHEETS['2'] || sheetId === DEFAULT_PA_SHEET_ID || sheetId === DEFAULT_QC_BKM_SHEET_ID || sheetId === DEFAULT_QC_ROASTING_SHEET_ID;
}

async function fetchGoogleSheetBuffer(sheetId, options = {}) {
  const isQc = Boolean(options.isQc || isQcSheet(sheetId));
  return isQc ? await fetchQcSheetBuffer(sheetId, options) : await fetchProdSheetBuffer(sheetId, options);
}

module.exports = {
  DEFAULT_PA_SHEET_ID,
  DEFAULT_QC_BKM_SHEET_ID,
  DEFAULT_QC_ROASTING_SHEET_ID,
  DEFAULT_QC_SHEETS,
  DEFAULT_PROD_SHEETS,
  GDRIVE_FOLDER_ID,
  QC_TABLES_BY_TOWER,
  PROD_TABLE_MAP,
  PA_TABLE_METADATA,
  getSpreadsheetId,
  getTableSheetUrl,
  getExportUrl,
  isQcSheet,
  fetchGoogleSheetBuffer,
  fetchQcSheetBuffer,
  fetchProdSheetBuffer,
};
