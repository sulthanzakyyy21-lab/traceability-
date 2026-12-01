const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const mysql = require('mysql2/promise');

const { assertIsolatedTestDb } = require('./helpers/testDbGuard');
const { createBackup } = require('../scripts/backup-db');
const { runRestoreDrill } = require('../scripts/restore-drill');
const { runAuditEngine } = require('../scripts/audit-engine');

describe('Actual Restore Drill Verification (Isolated MySQL)', () => {
  let pool;
  const createdBackupFiles = [];

  before(() => {
    assertIsolatedTestDb();
    pool = require('../server/db');
  });

  after(async () => {
    for (const f of createdBackupFiles) {
      try { fs.unlinkSync(f); } catch {}
      try { fs.unlinkSync(`${f}.sha256`); } catch {}
    }
    try { await pool.end(); } catch {}
  });

  test('DRILL-1: Actual restore drill membuat DB unik, memulihkan data via restoreService, memverifikasi kueri balik, dan menghapus DB drill', async () => {
    const backup = await createBackup();
    createdBackupFiles.push(backup.backupPath);

    const evidence = await runRestoreDrill({ backupPath: backup.backupPath, writeEvidence: false });
    assert.strictEqual(evidence.drillStatus, 'VERIFIED_SUCCESSFUL');
    assert.strictEqual(evidence.actualRestoreVerified, true);
    assert.ok(evidence.drillDatabase.startsWith('db_traceability_drill_'));
    assert.ok(evidence.queriedTables >= 9, 'Harus meng-query balik >= 9 tabel');
    assert.strictEqual(evidence.queriedRows, backup.rows, 'Total baris hasil kueri DB harus sama dengan backup');
    assert.ok(Array.isArray(evidence.sampleChecks) && evidence.sampleChecks.length > 0, 'Harus memverifikasi sample record dari DB');

    const checkConn = await mysql.createConnection({
      host: process.env.DB_HOST || '127.0.0.1',
      port: parseInt(process.env.DB_PORT, 10) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
    });
    try {
      const [dbs] = await checkConn.query('SHOW DATABASES LIKE ?', [evidence.drillDatabase]);
      assert.strictEqual(dbs.length, 0, 'DB sementara drill harus sudah dihapus setelah selesai');
    } finally {
      await checkConn.end();
    }
  });

  test('DRILL-2 (Negatif): Dump dengan checksum SHA-256 valid tetapi gagal INSERT ke MySQL wajib menggagalkan drill', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sja-drill-neg-'));
    const badDumpPath = path.join(tmpDir, 'valid-sha-bad-row.json');
    const badDump = {
      version: '1.1',
      createdAt: new Date().toISOString(),
      tables: {
        users: [
          { id: 1, username: null, password_hash: 'x', full_name: 'Broken User', role: 'viewer', department: 'Test', is_active: 1 },
        ],
      },
      tableStatus: { users: 'ok' },
      failedTables: [],
      summary: { totalTables: 1, totalRows: 1 },
    };
    const raw = JSON.stringify(badDump, null, 2);
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    fs.writeFileSync(badDumpPath, raw, 'utf8');
    fs.writeFileSync(`${badDumpPath}.sha256`, `${hash}  valid-sha-bad-row.json\n`, 'utf8');

    try {
      await assert.rejects(
        () => runRestoreDrill({ backupPath: badDumpPath, writeEvidence: false }),
        /Restore dibatalkan|cannot be null|Column 'username'/i,
        'Dump dengan SHA-256 valid tapi gagal INSERT harus menggagalkan restore drill'
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('DRILL-3 (Release Gate Negatif): audit-engine --strict wajib menolak release jika bukti hilang atau berasal dari SHA lain', () => {
    const auditDir = path.resolve(__dirname, '../docs/audit');
    const filesToBackup = [
      'LATEST_RESTORE_DRILL_EVIDENCE.json',
      'LATEST_SECURITY_SCAN_EVIDENCE.json',
      'LATEST_TEST_EVIDENCE_fresh.json',
      'LATEST_TEST_EVIDENCE_upgraded.json',
      'AUDIT_REPORT_LATEST.md',
      'AUDIT_BASELINE.json',
    ];
    const backups = new Map();
    for (const f of filesToBackup) {
      const p = path.join(auditDir, f);
      backups.set(f, fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
    }

    try {
      for (const f of ['LATEST_SECURITY_SCAN_EVIDENCE.json', 'LATEST_TEST_EVIDENCE_fresh.json', 'LATEST_TEST_EVIDENCE_upgraded.json']) {
        const p = path.join(auditDir, f);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
      assert.throws(
        () => runAuditEngine({ strict: true }),
        /Release Gate HOLD/,
        'Release gate wajib gagal jika bukti CI hilang'
      );

      const staleSha = '0000000000000000000000000000000000000000';
      fs.writeFileSync(path.join(auditDir, 'LATEST_RESTORE_DRILL_EVIDENCE.json'), JSON.stringify({
        drillStatus: 'VERIFIED_SUCCESSFUL',
        actualRestoreVerified: true,
        queriedTables: 28,
        queriedRows: 24,
        commitSha: staleSha,
      }));
      fs.writeFileSync(path.join(auditDir, 'LATEST_SECURITY_SCAN_EVIDENCE.json'), JSON.stringify({
        passed: true,
        envCommitted: false,
        secretFindings: [],
        unacceptedVulnerabilities: [],
        scannedFiles: 100,
        commitSha: staleSha,
      }));
      fs.writeFileSync(path.join(auditDir, 'LATEST_TEST_EVIDENCE_fresh.json'), JSON.stringify({ passed: true, commitSha: staleSha }));
      fs.writeFileSync(path.join(auditDir, 'LATEST_TEST_EVIDENCE_upgraded.json'), JSON.stringify({ passed: true, commitSha: staleSha }));

      assert.throws(
        () => runAuditEngine({ strict: true }),
        /Release Gate HOLD/,
        'Release gate wajib gagal jika bukti berasal dari SHA commit lain'
      );
    } finally {
      for (const [f, content] of backups.entries()) {
        const p = path.join(auditDir, f);
        if (content === null) {
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } else {
          fs.writeFileSync(p, content, 'utf8');
        }
      }
    }
  });
});
