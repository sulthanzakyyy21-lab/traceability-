const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const { assertIsolatedTestDb } = require('./helpers/testDbGuard');

describe('Verification, Audit Integrity & Auth Revocation Regression (Isolated MySQL)', () => {
  let pool;
  let verifyToken;
  let requireRole;
  let JWT_SECRET;
  let verificationRouter;
  let toggleUserStatus;
  let migrateVerificationSchema;

  const testUsers = {};
  const createdBatches = [];

  function makeReq({ user = null, headers = {}, body = {}, query = {}, params = {} } = {}) {
    return {
      user,
      headers,
      body,
      query,
      params,
      ip: '127.0.0.1',
      connection: { remoteAddress: '127.0.0.1' },
    };
  }

  function makeRes() {
    const out = { statusCode: 200, body: null };
    return {
      out,
      status(code) {
        out.statusCode = code;
        return this;
      },
      json(payload) {
        out.body = payload;
        return this;
      },
    };
  }

  async function invokeRoute(router, routePath, method, req) {
    const layer = router.stack.find(
      (l) => l.route && l.route.path === routePath && l.route.methods[method]
    );
    assert.ok(layer, `Route ${method.toUpperCase()} ${routePath} harus ada`);
    const res = makeRes();
    const handlers = layer.route.stack.map((s) => s.handle);
    let idx = 0;

    async function next(err) {
      if (err) throw err;
      const fn = handlers[idx++];
      if (!fn) return;
      let nextCalled = false;
      await fn(req, res, async (nextErr) => {
        nextCalled = true;
        await next(nextErr);
      });
      if (!nextCalled && idx < handlers.length && res.out.body === null) {
        // Handler ended without calling next() or json()
      }
    }

    await next();
    return res.out;
  }

  function signTokenFor(user, expiresIn = '12h') {
    return jwt.sign(
      {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        department: user.department,
      },
      JWT_SECRET,
      { expiresIn }
    );
  }

  async function seedBatchContext(noBatch, tahun = 2026, tower = '1') {
    createdBatches.push({ noBatch, tahun, tower });
    const sessKey = `${noBatch}::${tahun}::${tower}`;
    await pool.query(
      `INSERT INTO \`audit_session_state\` (\`session_key\`, \`no_batch\`, \`tahun\`, \`tower\`, \`status\`, \`start_time\`, \`duration_seconds\`, \`started_by\`)
       VALUES (?, ?, ?, ?, 'running', NOW(), 0, 'test_admin')
       ON DUPLICATE KEY UPDATE \`status\` = 'running', \`end_time\` = NULL, \`duration_seconds\` = 0`,
      [sessKey, noBatch, tahun, tower]
    );
    const woId = `WO-${noBatch}-${tahun}-${tower}`;
    await pool.query(
      `INSERT INTO \`traceability_work_orders\` (\`id\`, \`code\`, \`no_batch\`, \`tower\`, \`tahun\`, \`status\`)
       VALUES (?, ?, ?, ?, ?, 'running')
       ON DUPLICATE KEY UPDATE \`status\` = 'running', \`duration\` = '', \`manual_total_waktu\` = ''`,
      [woId, woId, noBatch, tower, tahun]
    );
  }

  async function cleanupBatchContext(noBatch, tahun = 2026, tower = '1') {
    const sessKey = `${noBatch}::${tahun}::${tower}`;
    await pool.query('DELETE FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = ? AND `tower` = ?', [noBatch, tahun, tower]);
    await pool.query('DELETE FROM `audit_session_state` WHERE `session_key` = ? OR (`no_batch` = ? AND `tahun` = ? AND `tower` = ?)', [sessKey, noBatch, tahun, tower]);
    await pool.query('DELETE FROM `traceability_work_orders` WHERE `no_batch` = ? AND `tahun` = ? AND `tower` = ?', [noBatch, tahun, tower]);
    await pool.query('DELETE FROM `audit_logs` WHERE `record_id` = ?', [noBatch]);
  }

  before(async () => {
    assertIsolatedTestDb();
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'isolated-test-jwt-secret-sja-pras-v1';

    pool = require('../server/db');
    ({ verifyToken, requireRole, JWT_SECRET } = require('../server/middleware/auth'));
    ({ toggleUserStatus } = require('../server/services/authService'));
    verificationRouter = require('../server/routes/verificationRoute');
    ({ migrateVerificationSchema } = require('../server/db/migrations/migrateVerificationSchema'));
    const { initSessionTable } = require('../server/services/sessionInit');
    const { initWorkOrderTable } = require('../server/services/workOrderInit');

    await migrateVerificationSchema();
    await initSessionTable();
    await initWorkOrderTable();

    const passHash = bcrypt.hashSync('SjaTestStrongPassword2026!', 8);
    const defs = [
      { key: 'pa', username: 'regr_pa_user', full_name: 'Analis PA Uji', role: 'pa', department: 'PA' },
      { key: 'produksi', username: 'regr_prod_user', full_name: 'Operator Produksi Uji', role: 'produksi', department: 'Produksi' },
      { key: 'admin', username: 'regr_admin_user', full_name: 'Admin Uji', role: 'admin', department: 'IT' },
    ];

    for (const d of defs) {
      await pool.query(
        `INSERT INTO \`users\` (username, password_hash, full_name, role, department, is_active)
         VALUES (?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), role = VALUES(role), is_active = 1`,
        [d.username, passHash, d.full_name, d.role, d.department]
      );
      const [rows] = await pool.query('SELECT id, username, full_name, role, department, is_active FROM `users` WHERE username = ? LIMIT 1', [d.username]);
      testUsers[d.key] = rows[0];
    }
  });

  after(async () => {
    if (!pool) return;
    try {
      await pool.query('DROP TRIGGER IF EXISTS `trg_regr_fail_audit_log`');
      await pool.query('DROP TRIGGER IF EXISTS `trg_regr_fail_wo_update`');
      await pool.query('DROP TRIGGER IF EXISTS `trg_regr_fail_verif_delete`');
      for (const b of createdBatches) {
        await cleanupBatchContext(b.noBatch, b.tahun, b.tower);
      }
      await pool.query('DELETE FROM `users` WHERE username IN (?, ?, ?)', [
        'regr_pa_user',
        'regr_prod_user',
        'regr_admin_user',
      ]);
    } catch {} finally {
      try { await pool.end(); } catch {}
    }
  });

  test('REGR-1 (#1): Server memaksa pemisahan peran PA vs Produksi, identitas penandatangan dari sesi, dan koreksi admin terpisah', async () => {
    const batch = 'REGR-B1/26';
    await seedBatchContext(batch);

    const paToken = signTokenFor(testUsers.pa);
    const prodToken = signTokenFor(testUsers.produksi);
    const adminToken = signTokenFor(testUsers.admin);

    // 1. PA user cannot modify Produksi fields/status
    const crossFromPa = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: {
          no_batch: batch,
          tahun: 2026,
          tower: '1',
          konsentrasi_lye: '3%',
          status_pa: 'verified',
          status_produksi: 'verified',
          pic_produksi: 'Spoofed Produksi',
        },
      })
    );
    assert.strictEqual(crossFromPa.statusCode, 403, 'User PA wajib ditolak jika mengirim perubahan divisi Produksi');

    // 2. Produksi user cannot modify PA fields/status
    const crossFromProd = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${prodToken}` },
        body: {
          no_batch: batch,
          tahun: 2026,
          tower: '1',
          helper_packing: 'Tim A',
          status_produksi: 'verified',
          action: 'unverify_pa',
        },
      })
    );
    assert.strictEqual(crossFromProd.statusCode, 403, 'User Produksi wajib ditolak jika mengirim aksi/kolom divisi PA');

    // 3. Admin cannot forge division approval (status_pa='verified' or status_produksi='verified')
    const adminSignOffAttempt = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${adminToken}` },
        body: {
          no_batch: batch,
          tahun: 2026,
          tower: '1',
          konsentrasi_lye: '3%',
          status_pa: 'verified',
        },
      })
    );
    assert.strictEqual(adminSignOffAttempt.statusCode, 403, 'Admin dilarang menandatangani persetujuan atas nama divisi PA/Produksi');

    // 4. PA approves with spoofed pic_pa in body -> server must override with session identity
    const paApprove = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: {
          no_batch: batch,
          tahun: 2026,
          tower: '1',
          konsentrasi_lye: '3%',
          pic_pa: 'Nama Palsu Dari Form',
          status_pa: 'verified',
        },
      })
    );
    assert.strictEqual(paApprove.statusCode, 200);
    assert.strictEqual(paApprove.body.verification.status_pa, 'verified');
    assert.strictEqual(paApprove.body.verification.pic_pa, testUsers.pa.full_name, 'PIC PA wajib diambil dari sesi user, bukan form');
    assert.strictEqual(paApprove.body.verification.verified_by_pa_username, testUsers.pa.username);
    assert.strictEqual(paApprove.body.verification.verified_by_pa_user_id, testUsers.pa.id);
    assert.ok(paApprove.body.verification.verified_at_pa, 'verified_at_pa wajib terisi saat PA menyetujui');
    assert.strictEqual(paApprove.body.verification.verified_at, null, 'verified_at akhir belum boleh terisi sebelum Produksi ikut menyetujui');

    // 5. Admin correction must be recorded as admin correction, NOT division signature, and reopen PA approval to draft
    const adminCorrection = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${adminToken}` },
        body: {
          no_batch: batch,
          tahun: 2026,
          tower: '1',
          action: 'admin_correction',
          konsentrasi_lye: '3.2%',
          reason: 'Kalibrasi ulang hasil lab',
        },
      })
    );
    assert.strictEqual(adminCorrection.statusCode, 200);
    assert.strictEqual(adminCorrection.body.verification.konsentrasi_lye, '3.2%');
    assert.strictEqual(adminCorrection.body.verification.status_pa, 'draft', 'Koreksi admin atas data PA harus mengembalikan status PA ke draft agar PA tanda tangan ulang');
    assert.strictEqual(adminCorrection.body.verification.admin_corrected_by, testUsers.admin.username);
    assert.ok(adminCorrection.body.verification.admin_corrected_at);
    assert.strictEqual(adminCorrection.body.verification.verified_by_pa_username, null);

    const [logs] = await pool.query(
      'SELECT action, username, before_data, after_data FROM `audit_logs` WHERE `record_id` = ? ORDER BY id DESC LIMIT 1',
      [batch]
    );
    assert.strictEqual(logs[0].action, 'ADMIN_CORRECTION');
    assert.strictEqual(logs[0].username, testUsers.admin.username);
  });

  test('REGR-2 (#2): Persetujuan PA dan Produksi bersamaan (Promise.all) di MySQL keduanya bertahan dengan identitas terpisah', async () => {
    const batch = 'REGR-CONC/26';
    await seedBatchContext(batch);

    const paToken = signTokenFor(testUsers.pa);
    const prodToken = signTokenFor(testUsers.produksi);

    const [resPa, resProd] = await Promise.all([
      invokeRoute(
        verificationRouter,
        '/',
        'post',
        makeReq({
          headers: { authorization: `Bearer ${paToken}` },
          body: {
            no_batch: batch,
            tahun: 2026,
            tower: '1',
            konsentrasi_lye: '3%',
            status_pa: 'verified',
            duration_seconds: 12,
          },
        })
      ),
      invokeRoute(
        verificationRouter,
        '/',
        'post',
        makeReq({
          headers: { authorization: `Bearer ${prodToken}` },
          body: {
            no_batch: batch,
            tahun: 2026,
            tower: '1',
            helper_packing: 'Samsul, Andik',
            status_produksi: 'verified',
            duration_seconds: 12,
          },
        })
      ),
    ]);

    assert.strictEqual(resPa.statusCode, 200);
    assert.strictEqual(resProd.statusCode, 200);

    const [rows] = await pool.query(
      'SELECT * FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1" LIMIT 1',
      [batch]
    );
    assert.strictEqual(rows.length, 1);
    const finalRow = rows[0];
    assert.strictEqual(finalRow.status_pa, 'verified', 'Persetujuan PA tidak boleh tertimpa oleh Produksi');
    assert.strictEqual(finalRow.status_produksi, 'verified', 'Persetujuan Produksi tidak boleh tertimpa oleh PA');
    assert.strictEqual(finalRow.konsentrasi_lye, '3%');
    assert.strictEqual(finalRow.helper_packing, 'Samsul, Andik');
    assert.strictEqual(finalRow.verified_by_pa_username, testUsers.pa.username);
    assert.strictEqual(finalRow.verified_by_produksi_username, testUsers.produksi.username);
    assert.notStrictEqual(finalRow.verified_by_pa_user_id, finalRow.verified_by_produksi_user_id);
    assert.ok(finalRow.verified_at_pa);
    assert.ok(finalRow.verified_at_produksi);
    assert.ok(finalRow.verified_at);

    const [sessRows] = await pool.query('SELECT status FROM `audit_session_state` WHERE `no_batch` = ? LIMIT 1', [batch]);
    assert.strictEqual(sessRows[0].status, 'completed');
    const [woRows] = await pool.query('SELECT status FROM `traceability_work_orders` WHERE `no_batch` = ? LIMIT 1', [batch]);
    assert.strictEqual(woRows[0].status, 'completed');
  });

  test('REGR-3 (#3): Kegagalan penulisan audit_logs membatalkan penyimpanan verifikasi dan before_data wajib tercatat saat koreksi', async () => {
    const batch = 'REGR-LOGFAIL/26';
    await seedBatchContext(batch);

    const paToken = signTokenFor(testUsers.pa);
    // Initial valid draft save
    const firstSave = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: {
          no_batch: batch,
          tahun: 2026,
          tower: '1',
          konsentrasi_lye: '2.9%',
          status_pa: 'draft',
        },
      })
    );
    assert.strictEqual(firstSave.statusCode, 200);

    // Create trigger to force audit_logs INSERT failure inside the transaction
    await pool.query(`
      CREATE TRIGGER \`trg_regr_fail_audit_log\`
      BEFORE INSERT ON \`audit_logs\`
      FOR EACH ROW
      BEGIN
        IF NEW.record_id = '${batch}' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Simulated audit_logs write failure';
        END IF;
      END
    `);

    try {
      const failedVerify = await invokeRoute(
        verificationRouter,
        '/',
        'post',
        makeReq({
          headers: { authorization: `Bearer ${paToken}` },
          body: {
            no_batch: batch,
            tahun: 2026,
            tower: '1',
            konsentrasi_lye: '3%',
            status_pa: 'verified',
          },
        })
      );
      assert.strictEqual(failedVerify.statusCode, 500, 'Gagal tulis audit_logs wajib mengembalikan HTTP 500');
      assert.strictEqual(failedVerify.body.success, false);

      const [rows] = await pool.query(
        'SELECT konsentrasi_lye, status_pa, verified_at_pa FROM `audit_manual_verifications` WHERE `no_batch` = ? LIMIT 1',
        [batch]
      );
      assert.strictEqual(rows[0].status_pa, 'draft', 'Status PA harus tetap draft (rolled back)');
      assert.strictEqual(rows[0].konsentrasi_lye, '2.9%', 'Nilai Lye harus kembali ke 2.9% (rolled back)');
      assert.strictEqual(rows[0].verified_at_pa, null);
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS `trg_regr_fail_audit_log`');
    }

    // Now succeed and verify before_data & after_data are both recorded
    const okVerify = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: {
          no_batch: batch,
          tahun: 2026,
          tower: '1',
          konsentrasi_lye: '3%',
          status_pa: 'verified',
        },
      })
    );
    assert.strictEqual(okVerify.statusCode, 200);
    const [logs] = await pool.query(
      'SELECT before_data, after_data FROM `audit_logs` WHERE `record_id` = ? ORDER BY id DESC LIMIT 1',
      [batch]
    );
    const beforeObj = JSON.parse(logs[0].before_data);
    const afterObj = JSON.parse(logs[0].after_data);
    assert.strictEqual(beforeObj.konsentrasi_lye, '2.9%');
    assert.strictEqual(beforeObj.status_pa, 'draft');
    assert.strictEqual(afterObj.konsentrasi_lye, '3%');
    assert.strictEqual(afterObj.status_pa, 'verified');
  });

  test('REGR-4 & REGR-5 (#4 & #5): Rollback penuh saat reset gagal atau update work order gagal (tidak ada sukses palsu / status setengah berubah)', async () => {
    const batch = 'REGR-TX/26';
    await seedBatchContext(batch);

    const paToken = signTokenFor(testUsers.pa);
    const prodToken = signTokenFor(testUsers.produksi);
    const adminToken = signTokenFor(testUsers.admin);

    // Step 1: PA verifies cleanly
    const paRes = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: batch, tahun: 2026, tower: '1', konsentrasi_lye: '3%', status_pa: 'verified' },
      })
    );
    assert.strictEqual(paRes.statusCode, 200);

    // Step 2 (#5): Force traceability_work_orders UPDATE failure during Produksi completion
    await pool.query(`
      CREATE TRIGGER \`trg_regr_fail_wo_update\`
      BEFORE UPDATE ON \`traceability_work_orders\`
      FOR EACH ROW
      BEGIN
        IF NEW.no_batch = '${batch}' AND NEW.status = 'completed' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Simulated WO update failure';
        END IF;
      END
    `);

    try {
      const prodFail = await invokeRoute(
        verificationRouter,
        '/',
        'post',
        makeReq({
          headers: { authorization: `Bearer ${prodToken}` },
          body: {
            no_batch: batch,
            tahun: 2026,
            tower: '1',
            helper_packing: 'Tim B',
            status_produksi: 'verified',
            duration_seconds: 20,
          },
        })
      );
      assert.strictEqual(prodFail.statusCode, 500, 'Gagal update work order wajib menggagalkan seluruh transaksi');
      assert.strictEqual(prodFail.body.success, false);

      const [verifRows] = await pool.query('SELECT status_pa, status_produksi FROM `audit_manual_verifications` WHERE `no_batch` = ?', [batch]);
      assert.strictEqual(verifRows[0].status_produksi, 'draft', 'status_produksi harus ter-rollback ke draft');
      const [sessRows] = await pool.query('SELECT status FROM `audit_session_state` WHERE `no_batch` = ?', [batch]);
      assert.strictEqual(sessRows[0].status, 'running', 'audit_session_state harus tetap running (rolled back)');
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS `trg_regr_fail_wo_update`');
    }

    // Step 3 (#4): Force DELETE failure during resetVerification -> must NOT log RESET_VERIF or return success
    await pool.query(`
      CREATE TRIGGER \`trg_regr_fail_verif_delete\`
      BEFORE DELETE ON \`audit_manual_verifications\`
      FOR EACH ROW
      BEGIN
        IF OLD.no_batch = '${batch}' THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Simulated delete failure';
        END IF;
      END
    `);

    try {
      const resetFail = await invokeRoute(
        verificationRouter,
        '/reset',
        'post',
        makeReq({
          headers: { authorization: `Bearer ${adminToken}` },
          body: { no_batch: batch, tahun: 2026, tower: '1' },
        })
      );
      assert.strictEqual(resetFail.statusCode, 500, 'Reset gagal wajib mengembalikan HTTP 500');
      assert.strictEqual(resetFail.body.success, false);

      const [verifStillThere] = await pool.query('SELECT id FROM `audit_manual_verifications` WHERE `no_batch` = ?', [batch]);
      assert.strictEqual(verifStillThere.length, 1, 'Data verifikasi tidak terhapus');
      const [resetLogs] = await pool.query("SELECT id FROM `audit_logs` WHERE `record_id` = ? AND `action` = 'RESET_VERIF'", [batch]);
      assert.strictEqual(resetLogs.length, 0, 'Audit log RESET_VERIF dilarang ditulis jika DELETE gagal');
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS `trg_regr_fail_verif_delete`');
    }
  });

  test('REGR-6 (#6): Pencabutan akses segera — JWT yang masih berlaku wajib ditolak saat akun dinonaktifkan', async () => {
    const token = signTokenFor(testUsers.pa, '12h');

    // Active user passes verifyToken
    const reqActive = makeReq({ headers: { authorization: `Bearer ${token}` } });
    const resActive = makeRes();
    let passed = false;
    await verifyToken(reqActive, resActive, () => { passed = true; });
    assert.strictEqual(passed, true, 'User aktif dengan JWT valid harus lolos');

    // Disable user in DB
    await toggleUserStatus(testUsers.pa.id, testUsers.admin.id);

    try {
      const reqDisabled = makeReq({ headers: { authorization: `Bearer ${token}` } });
      const resDisabled = makeRes();
      let passedAfterDisable = false;
      await verifyToken(reqDisabled, resDisabled, () => { passedAfterDisable = true; });
      assert.strictEqual(passedAfterDisable, false, 'User nonaktif wajib ditolak meski JWT belum kedaluwarsa');
      assert.strictEqual(resDisabled.out.statusCode, 401);
    } finally {
      // Restore active status
      await toggleUserStatus(testUsers.pa.id, testUsers.admin.id);
    }
  });

  test('REGR-7 (#7): Migrasi skema lama & integritas timestamp (created_at tetap, verified_at_* hanya berubah saat persetujuan divisi)', async () => {
    const batch = 'REGR-TS/26';
    await seedBatchContext(batch);

    // 1. Recreate exact legacy schema to prove separate migration upgrades existing tables without guessing timestamps
    await pool.query('DROP TABLE IF EXISTS `audit_manual_verifications`');
    await pool.query(`
      CREATE TABLE \`audit_manual_verifications\` (
        \`id\` INT AUTO_INCREMENT PRIMARY KEY,
        \`no_batch\` VARCHAR(64) NOT NULL,
        \`tahun\` INT NOT NULL,
        \`tower\` VARCHAR(10) NOT NULL,
        \`konsentrasi_lye\` VARCHAR(64) DEFAULT NULL,
        \`helper_packing\` VARCHAR(255) DEFAULT NULL,
        \`pic_pa\` VARCHAR(100) DEFAULT NULL,
        \`pic_produksi\` VARCHAR(100) DEFAULT NULL,
        \`duration_seconds\` INT DEFAULT 0,
        \`status_pa\` VARCHAR(20) NOT NULL DEFAULT 'draft',
        \`status_produksi\` VARCHAR(20) NOT NULL DEFAULT 'draft',
        \`verified_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY \`uq_batch_year_tower\` (\`no_batch\`, \`tahun\`, \`tower\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(
      `INSERT INTO \`audit_manual_verifications\`
         (\`no_batch\`, \`tahun\`, \`tower\`, \`konsentrasi_lye\`, \`status_pa\`, \`status_produksi\`, \`verified_at\`, \`created_at\`)
       VALUES (?, 2026, '1', '2.8%', 'verified', 'draft', '2026-01-15 08:00:00', '2026-01-15 08:00:00')`,
      [batch]
    );

    // Run separate schema migration
    await migrateVerificationSchema();

    // Verify migration didn't guess historical approval timestamps or signers
    const [preRows] = await pool.query('SELECT created_at, verified_at_pa, verified_at_produksi, verified_by_pa_username FROM `audit_manual_verifications` WHERE `no_batch` = ?', [batch]);
    assert.strictEqual(preRows[0].verified_at_pa, null, 'Migrasi tidak boleh menebak verified_at_pa historis');
    assert.strictEqual(preRows[0].verified_at_produksi, null, 'Migrasi tidak boleh menebak verified_at_produksi historis');
    assert.strictEqual(preRows[0].verified_by_pa_username, null, 'Migrasi tidak boleh menebak identitas penandatangan historis');

    // Verify column schema on audit_manual_verifications has NO ON UPDATE on created_at
    const [colInfo] = await pool.query(
      `SELECT EXTRA FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_manual_verifications' AND COLUMN_NAME = 'created_at'`
    );
    assert.strictEqual(String(colInfo[0].EXTRA || '').toLowerCase().includes('on update'), false, 'created_at tidak boleh memiliki ON UPDATE CURRENT_TIMESTAMP');

    const initialCreatedAt = preRows[0].created_at;
    await new Promise((r) => setTimeout(r, 1100));

    // Save PA draft -> created_at must remain unchanged, verified_at_pa must remain null
    const paToken = signTokenFor(testUsers.pa);
    const draftRes = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: batch, tahun: 2026, tower: '1', konsentrasi_lye: '3.0%', status_pa: 'draft' },
      })
    );
    assert.strictEqual(draftRes.statusCode, 200);
    assert.strictEqual(draftRes.body.verification.created_at, initialCreatedAt, 'created_at tidak boleh bergeser saat simpan draft');
    assert.strictEqual(draftRes.body.verification.verified_at_pa, null, 'verified_at_pa tidak boleh terisi saat simpan draft');

    // PA approves -> verified_at_pa set, created_at unchanged
    const verifyRes = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: batch, tahun: 2026, tower: '1', konsentrasi_lye: '3.0%', status_pa: 'verified' },
      })
    );
    assert.strictEqual(verifyRes.statusCode, 200);
    assert.strictEqual(verifyRes.body.verification.created_at, initialCreatedAt, 'created_at tetap tidak berubah saat verifikasi');
    assert.ok(verifyRes.body.verification.verified_at_pa, 'verified_at_pa wajib terisi saat PA menyetujui');
    assert.strictEqual(verifyRes.body.verification.verified_at_produksi, null);
    assert.strictEqual(verifyRes.body.verification.verified_at, null, 'verified_at final tetap NULL sebelum kedua divisi menyetujui');

    // PA unverifies -> verified_at_pa cleared to null, created_at unchanged
    const unverifyRes = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: batch, tahun: 2026, tower: '1', action: 'unverify_pa' },
      })
    );
    assert.strictEqual(unverifyRes.statusCode, 200);
    assert.strictEqual(unverifyRes.body.verification.created_at, initialCreatedAt);
    assert.strictEqual(unverifyRes.body.verification.verified_at_pa, null, 'verified_at_pa harus direset ke null saat unverify_pa');
  });

  test('REGR-8 (Prioritas 1): Tolak verifikasi tanpa konteks batch/tahun/tower valid dan cegah nilai cadangan 3% atau A370/26', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const paToken = signTokenFor(testUsers.pa);
    const prodToken = signTokenFor(testUsers.produksi);

    // 1. Server rejects missing tahun / tower / no_batch
    const noYear = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: 'REGR-NOYR/26', tower: '1', konsentrasi_lye: '3%', status_pa: 'verified' },
      })
    );
    assert.strictEqual(noYear.statusCode, 400, 'Tanpa tahun wajib ditolak HTTP 400');

    const noTower = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: 'REGR-NOTW/26', tahun: 2026, konsentrasi_lye: '3%', status_pa: 'verified' },
      })
    );
    assert.strictEqual(noTower.statusCode, 400, 'Tanpa tower wajib ditolak HTTP 400');

    const noBatch = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { tahun: 2026, tower: '1', konsentrasi_lye: '3%', status_pa: 'verified' },
      })
    );
    assert.strictEqual(noBatch.statusCode, 400, 'Tanpa no_batch wajib ditolak HTTP 400');

    // 2. Simulating opening empty form (konsentrasi_lye = '', helper_packing = '') & immediately confirming -> rejected, 0 DB rows created
    const emptyBatch = 'REGR-EMPTY/26';
    createdBatches.push({ noBatch: emptyBatch, tahun: 2026, tower: '1' });

    const immediatePaConfirm = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: emptyBatch, tahun: 2026, tower: '1', konsentrasi_lye: '', status_pa: 'verified', action: 'verify_pa' },
      })
    );
    assert.strictEqual(immediatePaConfirm.statusCode, 400, 'Konfirmasi langsung tanpa nilai terisi wajib ditolak');

    const immediateProdConfirm = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${prodToken}` },
        body: { no_batch: emptyBatch, tahun: 2026, tower: '1', helper_packing: '', status_produksi: 'verified', action: 'verify_produksi' },
      })
    );
    assert.strictEqual(immediateProdConfirm.statusCode, 400, 'Konfirmasi Produksi tanpa helper wajib ditolak');

    const [createdRows] = await pool.query('SELECT id FROM `audit_manual_verifications` WHERE `no_batch` = ?', [emptyBatch]);
    assert.strictEqual(createdRows.length, 0, 'Konfirmasi kosong tidak boleh membuat baris baru di DB');

    // 3. Frontend code must not prefill 3% or A370/26 in verification modal/submission paths
    const appMainSrc = fs.readFileSync(path.resolve(__dirname, '../public/js/app-main.js'), 'utf8');
    assert.strictEqual(appMainSrc.includes("verifForm.konsentrasi_lye = v?.konsentrasi_lye || '3%'"), false, 'Form tidak boleh mengisi nilai cadangan 3%');
    assert.strictEqual(appMainSrc.includes("konsentrasi_lye: '3%'"), false, 'verifForm default tidak boleh 3%');
    assert.strictEqual(appMainSrc.includes("activeSession.value?.noBatch || 'A370/26'"), false, 'Jalur pengiriman verifikasi/sesi dilarang memakai batch cadangan A370/26');

    const modalSrc = fs.readFileSync(path.resolve(__dirname, '../public/components/modals/verification-modal.html'), 'utf8');
    assert.strictEqual(modalSrc.includes("verifForm.konsentrasi_lye = '3%'"), false, 'Tombol shortcut Set 3% harus dihapus agar input eksplisit');
    assert.strictEqual(modalSrc.includes('Budi H &amp; Supandi'), false, 'Fallback operator hardcoded harus diganti Data tidak ditemukan');
  });

  test('REGR-9 (Prioritas 2): Transisi completed -> draft membuka kembali sesi dan WO sambil mempertahankan tanda tangan divisi lain', async () => {
    const batch = 'REGR-REOPEN/26';
    await seedBatchContext(batch, 2026, '1');

    const paToken = signTokenFor(testUsers.pa);
    const prodToken = signTokenFor(testUsers.produksi);

    // 1. Both PA and Produksi approve -> WO & session become completed
    const rPa = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: batch, tahun: 2026, tower: '1', konsentrasi_lye: '3.0%', status_pa: 'verified', duration_seconds: 15 },
      })
    );
    assert.strictEqual(rPa.statusCode, 200);

    const rProd = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${prodToken}` },
        body: { no_batch: batch, tahun: 2026, tower: '1', helper_packing: 'Samsul', status_produksi: 'verified', duration_seconds: 15 },
      })
    );
    assert.strictEqual(rProd.statusCode, 200);
    assert.ok(rProd.body.verification.verified_at);

    const [sessDone] = await pool.query('SELECT status FROM `audit_session_state` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1"', [batch]);
    const [woDone] = await pool.query('SELECT status FROM `traceability_work_orders` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1"', [batch]);
    assert.strictEqual(sessDone[0].status, 'completed');
    assert.strictEqual(woDone[0].status, 'completed');

    // 2. PA saves a NEW draft (without unverify_pa action) -> PA sign-off cleared, Produksi sign-off stays, session & WO must reopen
    const rDraft = await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: batch, tahun: 2026, tower: '1', konsentrasi_lye: '3.1%', status_pa: 'draft', action: 'save_draft_pa' },
      })
    );
    assert.strictEqual(rDraft.statusCode, 200);

    const [verifAfter] = await pool.query('SELECT * FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1"', [batch]);
    assert.strictEqual(verifAfter[0].status_pa, 'draft');
    assert.strictEqual(verifAfter[0].verified_by_pa_username, null);
    assert.strictEqual(verifAfter[0].verified_at_pa, null);
    assert.strictEqual(verifAfter[0].verified_at, null);
    assert.strictEqual(verifAfter[0].status_produksi, 'verified', 'Tanda tangan Produksi wajib tetap bertahan');
    assert.strictEqual(verifAfter[0].verified_by_produksi_username, testUsers.produksi.username);
    assert.ok(verifAfter[0].verified_at_produksi);

    const [sessReopened] = await pool.query('SELECT status FROM `audit_session_state` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1"', [batch]);
    const [woReopened] = await pool.query('SELECT status FROM `traceability_work_orders` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1"', [batch]);
    assert.notStrictEqual(sessReopened[0].status, 'completed', 'Sesi tidak boleh tetap completed setelah PA simpan draft baru');
    assert.notStrictEqual(woReopened[0].status, 'completed', 'WO tidak boleh tetap completed setelah PA simpan draft baru');
  });

  test('REGR-10 (Prioritas 3): Dua WO dengan nomor batch sama (tahun/tower berbeda) terisolasi penuh pada verifikasi, pembatalan, dan reset', async () => {
    const sharedBatch = 'REGR-SHARED/26';
    await seedBatchContext(sharedBatch, 2026, '1');
    await seedBatchContext(sharedBatch, 2025, '2');

    const paToken = signTokenFor(testUsers.pa);
    const prodToken = signTokenFor(testUsers.produksi);
    const adminToken = signTokenFor(testUsers.admin);

    // Seed verification + complete state on WO 2 (2025, Tower 2) first so we can prove WO 1 ops don't touch any column of WO 2
    await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: sharedBatch, tahun: 2025, tower: '2', konsentrasi_lye: '2.5%', status_pa: 'verified', duration_seconds: 30 },
      })
    );
    await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${prodToken}` },
        body: { no_batch: sharedBatch, tahun: 2025, tower: '2', helper_packing: 'Tim Tower 2', status_produksi: 'verified', duration_seconds: 30 },
      })
    );

    const [wo2Before] = await pool.query('SELECT * FROM `traceability_work_orders` WHERE `no_batch` = ? AND `tahun` = 2025 AND `tower` = "2"', [sharedBatch]);
    const [sess2Before] = await pool.query('SELECT * FROM `audit_session_state` WHERE `no_batch` = ? AND `tahun` = 2025 AND `tower` = "2"', [sharedBatch]);
    const [verif2Before] = await pool.query('SELECT * FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = 2025 AND `tower` = "2"', [sharedBatch]);
    assert.strictEqual(wo2Before[0].status, 'completed');
    assert.strictEqual(sess2Before[0].status, 'completed');

    // Approve, unverify, and reset WO 1 (2026, Tower 1)
    await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: sharedBatch, tahun: 2026, tower: '1', konsentrasi_lye: '3.0%', status_pa: 'verified', duration_seconds: 10 },
      })
    );
    await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${prodToken}` },
        body: { no_batch: sharedBatch, tahun: 2026, tower: '1', helper_packing: 'Tim Tower 1', status_produksi: 'verified', duration_seconds: 10 },
      })
    );
    await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: sharedBatch, tahun: 2026, tower: '1', action: 'unverify_pa' },
      })
    );
    const resetWo1 = await invokeRoute(
      verificationRouter,
      '/reset',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${adminToken}` },
        body: { no_batch: sharedBatch, tahun: 2026, tower: '1' },
      })
    );
    assert.strictEqual(resetWo1.statusCode, 200);

    // Assert WO 2 (2025, Tower 2) is 100% untouched across all 3 tables!
    const [wo2After] = await pool.query('SELECT * FROM `traceability_work_orders` WHERE `no_batch` = ? AND `tahun` = 2025 AND `tower` = "2"', [sharedBatch]);
    const [sess2After] = await pool.query('SELECT * FROM `audit_session_state` WHERE `no_batch` = ? AND `tahun` = 2025 AND `tower` = "2"', [sharedBatch]);
    const [verif2After] = await pool.query('SELECT * FROM `audit_manual_verifications` WHERE `no_batch` = ? AND `tahun` = 2025 AND `tower` = "2"', [sharedBatch]);

    assert.deepStrictEqual(wo2After[0], wo2Before[0], 'Kolom WO kedua tidak boleh tersentuh sedikit pun');
    assert.deepStrictEqual(sess2After[0], sess2Before[0], 'Sesi WO kedua tidak boleh tersentuh sedikit pun');
    assert.deepStrictEqual(verif2After[0], verif2Before[0], 'Verifikasi WO kedua tidak boleh tersentuh sedikit pun');
  });

  test('REGR-11 (Prioritas 3 / Legacy Session): Sesi lama tanpa format session_key komposit tetap ditemukan, diperbarui tanpa duplikasi, dan dapat diselesaikan', async () => {
    const legacyBatch = 'REGR-LEG/26';
    createdBatches.push({ noBatch: legacyBatch, tahun: 2026, tower: '1' });
    const { getActiveSession, startSession } = require('../server/services/auditSessionService');

    // Insert pre-upgrade legacy session row where session_key === no_batch (no ::tahun::tower)
    await pool.query(
      `INSERT INTO \`audit_session_state\` (\`session_key\`, \`no_batch\`, \`tahun\`, \`tower\`, \`status\`, \`start_time\`, \`duration_seconds\`, \`started_by\`)
       VALUES (?, ?, 2026, '1', 'running', NOW(), 0, 'legacy_admin')
       ON DUPLICATE KEY UPDATE \`status\` = 'running', \`tahun\` = 2026, \`tower\` = '1'`,
      [legacyBatch, legacyBatch]
    );

    const active = await getActiveSession({ no_batch: legacyBatch, tahun: 2026, tower: '1' });
    assert.ok(active, 'Sesi lama harus tetap ditemukan');
    assert.strictEqual(active.status, 'running');
    assert.strictEqual(active.session_key, legacyBatch);

    // Calling startSession on the same batch+year+tower must reuse/upgrade the row, NEVER duplicate it
    await startSession({ no_batch: legacyBatch, tahun: 2026, tower: '1', user: 'admin' });
    const [sessRowsAfterStart] = await pool.query(
      'SELECT * FROM `audit_session_state` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1"',
      [legacyBatch]
    );
    assert.strictEqual(sessRowsAfterStart.length, 1, 'Tidak boleh ada duplikasi baris sesi aktif setelah upgrade');

    // Dual verification completes the legacy session cleanly
    const paToken = signTokenFor(testUsers.pa);
    const prodToken = signTokenFor(testUsers.produksi);
    await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${paToken}` },
        body: { no_batch: legacyBatch, tahun: 2026, tower: '1', konsentrasi_lye: '3.0%', status_pa: 'verified', duration_seconds: 12 },
      })
    );
    await invokeRoute(
      verificationRouter,
      '/',
      'post',
      makeReq({
        headers: { authorization: `Bearer ${prodToken}` },
        body: { no_batch: legacyBatch, tahun: 2026, tower: '1', helper_packing: 'Tim Legacy', status_produksi: 'verified', duration_seconds: 12 },
      })
    );
    const [sessDone] = await pool.query(
      'SELECT status FROM `audit_session_state` WHERE `no_batch` = ? AND `tahun` = 2026 AND `tower` = "1"',
      [legacyBatch]
    );
    assert.strictEqual(sessDone[0].status, 'completed', 'Sesi lama harus berubah menjadi completed setelah dual sign-off');
  });
});
