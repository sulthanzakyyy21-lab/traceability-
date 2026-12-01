const { TABLE_COLUMNS_MAP: PROD_COLUMNS } = require('./config/columns');
const { QC_TABLE_COLUMNS_MAP } = require('./config/qcColumns');
const { PA_TABLE_COLUMNS_MAP } = require('./config/paColumns');
const { RMW_TABLE_COLUMNS_MAP } = require('./config/rmwColumns');
const { FGW_TABLE_COLUMNS_MAP } = require('./config/fgwColumns');
const { TABLE_METADATA: PROD_METADATA } = require('./config/metadata');
const { QC_TABLE_METADATA } = require('./config/qcMetadata');
const { PA_TABLE_METADATA } = require('./config/paMetadata');
const { RMW_TABLE_METADATA } = require('./config/rmwMetadata');
const { FGW_TABLE_METADATA } = require('./config/fgwMetadata');

const TABLE_COLUMNS_MAP = {
  ...PROD_COLUMNS,
  ...QC_TABLE_COLUMNS_MAP,
  ...PA_TABLE_COLUMNS_MAP,
  ...RMW_TABLE_COLUMNS_MAP,
  ...FGW_TABLE_COLUMNS_MAP,
};

const TABLE_METADATA = {
  ...PROD_METADATA,
  ...QC_TABLE_METADATA,
  ...PA_TABLE_METADATA,
  ...RMW_TABLE_METADATA,
  ...FGW_TABLE_METADATA,
};

const ALLOWED_TABLES = Object.keys(TABLE_COLUMNS_MAP);

module.exports = {
  TABLE_COLUMNS_MAP,
  ALLOWED_TABLES,
  TABLE_METADATA,
};

