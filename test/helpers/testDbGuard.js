const OPERATIONAL_DB_NAME = 'db_traceability_sja';

function assertIsolatedTestDb() {
  const dbName = String(process.env.DB_NAME || '').trim();
  const allowOperational = process.env.ALLOW_OPERATIONAL_DB_TEST === 'true';

  if (allowOperational) return dbName || OPERATIONAL_DB_NAME;

  if (!dbName || dbName === OPERATIONAL_DB_NAME) {
    throw new Error(
      `Penolakan Keamanan Uji: Suite tes tulis ditolak karena DB_NAME="${dbName || `${OPERATIONAL_DB_NAME} (default)`}" mengarah ke database operasional. Jalankan dengan DB_NAME terisolasi (mis. DB_NAME=db_traceability_sja_test).`
    );
  }
  return dbName;
}

module.exports = { assertIsolatedTestDb, OPERATIONAL_DB_NAME };
