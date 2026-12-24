const { QC_TABLE_METADATA_T1 } = require('./qcMetadataT1');
const { QC_TABLE_METADATA_T2 } = require('./qcMetadataT2');

const QC_TABLE_METADATA = {
  ...QC_TABLE_METADATA_T1,
  ...QC_TABLE_METADATA_T2,
  qc_bkm: {
    key: 'qc_bkm',
    label: 'QC Analisa Biji Kopi Mentah (BKM)',
    flow: 'INCOMING BAHAN',
    pic: 'QC',
    tower: 'Non-Tower',
    targetSheet: 'BKM',
  },
  qc_roasting_probat: {
    key: 'qc_roasting_probat',
    label: 'QC Analisa Roasting Probat',
    flow: 'ROASTING',
    pic: 'QC',
    tower: 'Non-Tower',
    targetSheet: 'PROBAT',
    sheetKeyword: ['probat', 'prb'],
    keywords: ['colorette', 'foreign matter', 'silo degassing'],
  },
  qc_roasting_scolari_1: {
    key: 'qc_roasting_scolari_1',
    label: 'QC Analisa Roasting Scolari 1',
    flow: 'ROASTING',
    pic: 'QC',
    tower: 'Non-Tower',
    targetSheet: 'SCL.1',
    sheetKeyword: ['scl.1', 'scl 1', 'scl1', 'scl_1', 'scl-1', 'scolari 1', 'scolari1', 'scolari_1', 'scolari-1'],
    keywords: ['colorette', 'foreign matter', 'silo degassing'],
  },
  qc_roasting_scolari_2: {
    key: 'qc_roasting_scolari_2',
    label: 'QC Analisa Roasting Scolari 2',
    flow: 'ROASTING',
    pic: 'QC',
    tower: 'Non-Tower',
    targetSheet: 'SCL.2',
    sheetKeyword: ['scl.2', 'scl 2', 'scl2', 'scl_2', 'scl-2', 'scolari 2', 'scolari2', 'scolari_2', 'scolari-2'],
    keywords: ['colorette', 'foreign matter', 'silo degassing'],
  },
};

module.exports = {
  QC_TABLE_METADATA,
  QC_TABLE_METADATA_T1,
  QC_TABLE_METADATA_T2,
};
