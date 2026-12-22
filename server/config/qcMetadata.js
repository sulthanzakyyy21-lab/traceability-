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
};

module.exports = {
  QC_TABLE_METADATA,
  QC_TABLE_METADATA_T1,
  QC_TABLE_METADATA_T2,
};
