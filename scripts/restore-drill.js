const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const mysql = require('mysql2/promise');
const { createBackup } = require('./backup-db');
const { restoreFromJsonPath } = require('../server/services/restoreService');
const { initDrillDatabaseSchema } = require('./drillSchemaHelper');

function getGitSha() {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'UNKNOWN_SHA';
  }
}

function assertSafeDrillHost(host) {
  const cleanHost = String(host || '127.0.0.1').trim().toLowerCase();
  const isLocal = cleanHost === '127.0.0.1' || cleanHost === 'localhost' || cleanHost === '::1';
  if (!isLocal && process.env.ALLOW_SHARED_RESTORE_DRILL !== 'true') {
    throw new Error(`Penolakan Keamanan Drill: DB_HOST="${host}" bukan host lokal/terisolasi. Set ALLOW_SHARED_RESTORE_DRILL=true jika disengaja.`);
  }
}

async function verifyRestoredTables(drillPool, dump, restoredTables) {
  let queriedRows = 0;
  const perTableCounts = {};
  const sampleChecks = [];

  for (const tbl of restoredTables) {
    const expectedRows = Array.isArray(dump.tables[tbl]) ? dump.tables[tbl] : [];
    const [countRes] = await drillPool.query(`SELECT COUNT(*) AS cnt FROM \`${tbl}\``);
    const actualCount = Number(countRes[0]?.cnt || 0);
    if (actualCount !== expectedRows.length) {
      throw new Error(`Rekonsiliasi tabel "${tbl}" gagal: ekspektasi ${expectedRows.length} baris, hasil kueri DB ${actualCount} baris.`);
    }
    perTableCounts[tbl] = actualCount;
    queriedRows += actualCount;

    if (expectedRows.length > 0 && sampleChecks.length < 5) {
      const sampleRow = expectedRows[0];
      const probeCol = ['username', 'no_batch', 'Batch', 'batch', 'id'].find((c) => sampleRow[c] !== undefined && sampleRow[c] !== null);
      if (probeCol) {
        const [dbSample] = await drillPool.query(
          `SELECT \`${probeCol}\` AS val FROM \`${tbl}\` WHERE \`${probeCol}\` = ? LIMIT 1`,
          [sampleRow[probeCol]]
        );
        if (dbSample.length === 0) {
          throw new Error(`Verifikasi record pembanding gagal pada tabel "${tbl}" kolom "${probeCol}".`);
        }
        sampleChecks.push({ table: tbl, column: probeCol, matchedValue: String(dbSample[0].val) });
      }
    }
  }

  return { queriedRows, perTableCounts, sampleChecks };
}

async function runRestoreDrill({ backupPath: explicitBackupPath = null, writeEvidence = true } = {}) {
  const startTime = Date.now();
  console.log('\n🔄 Memulai Actual Restore Drill (NIST SP 800-34 Rev.1)...');

  const host = process.env.DB_HOST || '127.0.0.1';
  const port = parseInt(process.env.DB_PORT, 10) || 3306;
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  assertSafeDrillHost(host);

  let backupPath = explicitBackupPath;
  let latestFile = backupPath ? path.basename(backupPath) : null;

  if (!backupPath) {
    const backupDir = path.resolve(__dirname, '../backups');
    if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
    const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.json') && !f.endsWith('.sha256'));
    if (files.length === 0) {
      const b = await createBackup();
      latestFile = b.backupFile;
    } else {
      files.sort().reverse();
      latestFile = files[0];
    }
    backupPath = path.join(backupDir, latestFile);
  }

  const sha256Path = `${backupPath}.sha256`;
  if (!fs.existsSync(sha256Path)) {
    throw new Error(`Integritas gagal: File checksum .sha256 tidak ditemukan untuk ${latestFile}`);
  }
  const expectedHash = fs.readFileSync(sha256Path, 'utf8').trim().split(/\s+/)[0];
  const fileContent = fs.readFileSync(backupPath, 'utf8');
  const actualHash = crypto.createHash('sha256').update(fileContent).digest('hex');
  if (expectedHash !== actualHash) {
    throw new Error(`Integritas rusak: Hash tidak cocok! Expected: ${expectedHash}, Actual: ${actualHash}`);
  }
  const dump = JSON.parse(fileContent);

  const drillDbName = `db_traceability_drill_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const adminConn = await mysql.createConnection({ host, port, user, password, multipleStatements: true });
  let drillPool = null;

  let verification;
  let restoreResult;
  try {
    await adminConn.query(`CREATE DATABASE \`${drillDbName}\``);
    await adminConn.query(`USE \`${drillDbName}\``);
    await initDrillDatabaseSchema(adminConn);

    drillPool = mysql.createPool({ host, port, user, password, database: drillDbName, waitForConnections: true, connectionLimit: 5, dateStrings: true });
    restoreResult = await restoreFromJsonPath(backupPath, { requireShaFile: true, targetPool: drillPool, skipSafetyBackup: true });
    verification = await verifyRestoredTables(drillPool, dump, restoreResult.planTables);
  } finally {
    if (drillPool) {
      try { await drillPool.end(); } catch {}
    }
    try { await adminConn.query(`DROP DATABASE IF EXISTS \`${drillDbName}\``); } catch {}
    try { await adminConn.end(); } catch {}
  }

  const durationMs = Date.now() - startTime;
  const evidence = {
    drillStatus: 'VERIFIED_SUCCESSFUL',
    actualRestoreVerified: true,
    commitSha: getGitSha(),
    drillDatabase: drillDbName,
    backupFile: latestFile,
    sha256: actualHash,
    reconciledTables: restoreResult.restoredTables,
    reconciledRows: verification.queriedRows,
    queriedTables: restoreResult.planTables.length,
    queriedRows: verification.queriedRows,
    sampleChecks: verification.sampleChecks,
    drillExecutionTime: new Date().toISOString(),
    durationMs,
    standardCompliance: 'NIST SP 800-34 Rev.1 Contingency & Exercise Mandate',
  };

  if (writeEvidence) {
    const evidenceDir = path.resolve(__dirname, '../docs/audit');
    if (!fs.existsSync(evidenceDir)) fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(path.join(evidenceDir, 'LATEST_RESTORE_DRILL_EVIDENCE.json'), JSON.stringify(evidence, null, 2), 'utf8');
  }

  console.log(`✅ [VERIFIED] Actual restore drill ke DB unik "${drillDbName}" berhasil (${restoreResult.restoredTables} tabel, ${verification.queriedRows} baris hasil kueri balik, ${durationMs} ms).`);
  return evidence;
}

if (require.main === module) {
  runRestoreDrill()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Restore drill error:', err.message);
      process.exit(1);
    });
}

module.exports = { runRestoreDrill };
