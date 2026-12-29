const { test, describe, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const pool = require('../server/db');
const { createBackup } = require('../scripts/backup-db');
const { restoreFromJsonPath } = require('../server/services/restoreService');
const { computeExcelDiff } = require('../server/services/excelDiffSync');
const { reconcileAndUpsertRows } = require('../server/services/specialSyncHelper');
const { assertIsolatedTestDb } = require('./helpers/testDbGuard');
const { seedPaBaseline } = require('../server/db/migrations/seedPaBaseline');
const { checkDatabaseReadiness } = require('../server/routes/health');
const traceRouter = require('../server/routes/trace');

function getRouteHandler(router, routePath, method = 'get') {
  const layer = router.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
  assert.ok(layer, `Route ${method.toUpperCase()} ${routePath} harus ada`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

describe('Safety & Audit Fix Verification (Isolated In-Memory)', () => {

  after(async () => {
    try {
      await pool.end();
    } catch {}
  });

  test('FIX-1A: createBackup menolak menulis file jika SELECT tabel wajib gagal', async () => {
    const origQuery = pool.query;
    const backupDir = path.resolve(__dirname, '../backups');
    const beforeFiles = fs.existsSync(backupDir) ? new Set(fs.readdirSync(backupDir)) : new Set();

    pool.query = async () => {
      throw new Error('Simulated MySQL connection lost');
    };
    try {
      await assert.rejects(
        () => createBackup(),
        /Backup dibatalkan karena gagal membaca database/
      );
      const afterFiles = fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : [];
      const created = afterFiles.filter((f) => !beforeFiles.has(f));
      assert.strictEqual(created.length, 0, 'File backup atau checksum tidak boleh dibuat saat query gagal');
    } finally {
      pool.query = origQuery;
    }
  });

  test('FIX-1B: restoreFromJsonPath menolak dump kosong (totalTables=0 / 0 baris) sebelum DELETE', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sja-restore-test-'));
    const dumpPath = path.join(tmpDir, 'broken.json');
    const brokenDump = {
      version: '1.0',
      tables: { packing_tower_1: [], dryer_tower_1: [] },
      summary: { totalTables: 0, totalRows: 0 },
    };
    const raw = JSON.stringify(brokenDump);
    fs.writeFileSync(dumpPath, raw, 'utf8');
    fs.writeFileSync(`${dumpPath}.sha256`, `${crypto.createHash('sha256').update(raw).digest('hex')}  broken.json\n`, 'utf8');

    let deleteCalled = false;
    const origQuery = pool.query;
    const origGetConn = pool.getConnection;
    pool.query = async () => [[{ COLUMN_NAME: 'batch' }]];
    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      execute: async (sql) => {
        if (sql.includes('DELETE')) deleteCalled = true;
        return [{ affectedRows: 0 }];
      },
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    });

    try {
      await assert.rejects(
        () => restoreFromJsonPath(dumpPath, { requireShaFile: true }),
        /0 tabel terbaca|0 baris/
      );
      assert.strictEqual(deleteCalled, false, 'Tidak boleh ada perintah DELETE pada dump gagal');
    } finally {
      pool.query = origQuery;
      pool.getConnection = origGetConn;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('FIX-2: restoreFromJsonPath bersifat atomik dan melakukan ROLLBACK penuh jika INSERT gagal di tengah jalan', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sja-atomic-test-'));
    const dumpPath = path.join(tmpDir, 'valid.json');
    const validDump = {
      version: '1.1',
      tables: {
        packing_tower_1: [{ batch: 370, nama_produk: 'SIC 18 T' }],
        dryer_tower_1: [{ batch: 370 }],
      },
      tableStatus: { packing_tower_1: 'ok', dryer_tower_1: 'ok' },
      summary: { totalTables: 2, totalRows: 2 },
    };
    const raw = JSON.stringify(validDump);
    fs.writeFileSync(dumpPath, raw, 'utf8');
    fs.writeFileSync(`${dumpPath}.sha256`, `${crypto.createHash('sha256').update(raw).digest('hex')}  valid.json\n`, 'utf8');

    const txEvents = [];
    const origQuery = pool.query;
    const origGetConn = pool.getConnection;
    const backupDir = path.resolve(__dirname, '../backups');
    const beforeBackups = fs.existsSync(backupDir) ? new Set(fs.readdirSync(backupDir)) : new Set();

    pool.query = async (sql) => {
      if (sql.includes('information_schema.COLUMNS')) {
        return [[{ COLUMN_NAME: 'batch' }, { COLUMN_NAME: 'nama_produk' }]];
      }
      return [[{ batch: 999 }]];
    };
    pool.getConnection = async () => ({
      beginTransaction: async () => { txEvents.push('BEGIN'); },
      execute: async (sql) => {
        txEvents.push(sql);
        if (sql.includes('INSERT INTO `dryer_tower_1`')) {
          throw new Error('Simulated mid-restore insert failure');
        }
        return [{ affectedRows: 1 }];
      },
      commit: async () => { txEvents.push('COMMIT'); },
      rollback: async () => { txEvents.push('ROLLBACK'); },
      release: () => { txEvents.push('RELEASE'); },
    });

    try {
      await assert.rejects(
        () => restoreFromJsonPath(dumpPath, { requireShaFile: true }),
        /di-rollback ke kondisi awal/
      );
      assert.ok(txEvents.includes('BEGIN'), 'Transaksi harus dimulai');
      assert.ok(txEvents.includes('ROLLBACK'), 'Rollback wajib dipanggil saat insert gagal');
      assert.strictEqual(txEvents.includes('COMMIT'), false, 'Commit tidak boleh dipanggil saat gagal');
      assert.ok(txEvents.includes('RELEASE'), 'Koneksi harus dilepas di finally');
    } finally {
      pool.query = origQuery;
      pool.getConnection = origGetConn;
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (fs.existsSync(backupDir)) {
        for (const f of fs.readdirSync(backupDir)) {
          if (!beforeBackups.has(f)) {
            try { fs.unlinkSync(path.join(backupDir, f)); } catch {}
          }
        }
      }
    }
  });

  test('FIX-3: Live Sync melindungi batas atas tanggal, pembulatan 70%, dan baris ditolak', async () => {
    const origQuery = pool.query;
    const cols = ['Tanggal', 'Batch', 'Produk'];

    // A. Upper date bound + 70% ceiling (2 rows in DB for Aug 1 & Aug 2 vs 1 row in sheet for Aug 1)
    pool.query = async () => [[
      { id: 101, sheet_row: 2, Tanggal: '2026-08-01', Batch: '370', Produk: 'A' },
      { id: 102, sheet_row: 3, Tanggal: '2026-08-02', Batch: '371', Produk: 'B' },
    ]];
    try {
      const diffA = await computeExcelDiff(
        'packing_tower_1',
        cols,
        [['2026-08-01', '370', 'A']],
        [2],
        { fullSheetSync: true }
      );
      assert.deepStrictEqual(diffA.toDeleteIds, [], 'Baris 2 Agustus di luar rentang sumber tidak boleh dihapus');

      // B. 2 rows on Aug 1 in DB, only 1 row on Aug 1 in sheet (50% < 70%) -> Math.ceil prevents delete
      pool.query = async () => [[
        { id: 201, sheet_row: 2, Tanggal: '2026-08-01', Batch: '370', Produk: 'A' },
        { id: 202, sheet_row: 3, Tanggal: '2026-08-01', Batch: '371', Produk: 'B' },
      ]];
      const diffB = await computeExcelDiff(
        'packing_tower_1',
        cols,
        [['2026-08-01', '999', 'X']],
        [2],
        { fullSheetSync: true }
      );
      assert.deepStrictEqual(diffB.toDeleteIds, [], '1 dari 2 baris (50%) tidak boleh lolos ambang 70%');

      // C. Rejected rows present -> disable deletes completely
      const diffC = await computeExcelDiff(
        'packing_tower_1',
        cols,
        [['2026-08-01', '370', 'A'], ['2026-08-01', '999', 'X']],
        [2, 3],
        { fullSheetSync: true, hasRejectedRows: true }
      );
      assert.deepStrictEqual(diffC.toDeleteIds, [], 'Jika ada baris ditolak, penghapusan wajib dinonaktifkan');

      // D. specialSyncHelper upper bound check
      const origGetConn = pool.getConnection;
      const executed = [];
      pool.query = async () => [[
        { id: 301, sheet_row: 2, Tanggal: '2026-08-01', Batch: '370', Produk: 'A' },
        { id: 302, sheet_row: 3, Tanggal: '2026-08-02', Batch: '371', Produk: 'B' },
      ]];
      pool.getConnection = async () => ({
        beginTransaction: async () => {},
        execute: async (sql) => { executed.push(sql); return [{ affectedRows: 1 }]; },
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
      });
      try {
        const res = await reconcileAndUpsertRows(
          'roasting_probat',
          cols,
          [['2026-08-01', '370', 'A']],
          [2],
          { keyCols: ['Tanggal', 'Batch'], dateColName: 'Tanggal', fullSheetSync: true }
        );
        assert.strictEqual(res.deleted, 0, 'specialSyncHelper tidak boleh menghapus 2 Agustus saat sumber hanya 1 Agustus');
        assert.strictEqual(executed.some((s) => s.includes('DELETE')), false);
      } finally {
        pool.getConnection = origGetConn;
      }
    } finally {
      pool.query = origQuery;
    }
  });

  test('FIX-4: Guard test DB menolak eksekusi terhadap DB operasional db_traceability_sja', async () => {
    const prevDb = process.env.DB_NAME;
    const prevCi = process.env.CI;
    const prevAllow = process.env.ALLOW_OPERATIONAL_DB_TEST;
    try {
      delete process.env.DB_NAME;
      delete process.env.ALLOW_OPERATIONAL_DB_TEST;
      delete process.env.CI;

      assert.throws(() => assertIsolatedTestDb(), /Penolakan Keamanan Uji/);
      process.env.DB_NAME = 'db_traceability_sja';
      assert.throws(() => assertIsolatedTestDb(), /Penolakan Keamanan Uji/);
      await assert.rejects(() => seedPaBaseline(), /seedPaBaseline ditolak/);

      process.env.DB_NAME = 'db_traceability_sja_test';
      assert.strictEqual(assertIsolatedTestDb(), 'db_traceability_sja_test');
    } finally {
      if (prevDb === undefined) delete process.env.DB_NAME; else process.env.DB_NAME = prevDb;
      if (prevCi === undefined) delete process.env.CI; else process.env.CI = prevCi;
      if (prevAllow === undefined) delete process.env.ALLOW_OPERATIONAL_DB_TEST; else process.env.ALLOW_OPERATIONAL_DB_TEST = prevAllow;
    }
  });

  test('FIX-6: /api/trace/years mengembalikan [] saat kosong dan HTTP 500 saat DB gagal', async () => {
    const handler = getRouteHandler(traceRouter, '/years', 'get');
    const origQuery = pool.query;

    const makeRes = () => {
      const out = { statusCode: 200, body: null };
      return {
        out,
        status(code) { out.statusCode = code; return this; },
        json(payload) { out.body = payload; return this; },
      };
    };

    try {
      pool.query = async () => [[]];
      const rEmpty = makeRes();
      await handler({}, rEmpty);
      assert.strictEqual(rEmpty.out.statusCode, 200);
      assert.deepStrictEqual(rEmpty.out.body, { success: true, years: [] });

      pool.query = async () => { throw new Error('DB down'); };
      const rErr = makeRes();
      await handler({}, rErr);
      assert.strictEqual(rErr.out.statusCode, 500);
      assert.strictEqual(rErr.out.body.success, false);
      assert.deepStrictEqual(rErr.out.body.years, []);
    } finally {
      pool.query = origQuery;
    }
  });

  test('FIX-7: checkDatabaseReadiness membedakan DB hidup, gagal, dan timeout', async () => {
    const okRes = await checkDatabaseReadiness({ query: async () => [[{ ok: 1 }]] }, 100);
    assert.strictEqual(okRes.connected, true);

    const errRes = await checkDatabaseReadiness({ query: async () => { throw new Error('ECONNREFUSED'); } }, 100);
    assert.strictEqual(errRes.connected, false);

    const timeoutRes = await checkDatabaseReadiness({ query: () => new Promise(() => {}) }, 30);
    assert.strictEqual(timeoutRes.connected, false);
    assert.ok(timeoutRes.error.includes('Timeout'));
  });

  test('MODULAR: Semua file .js di server/ tetap <= 200 baris', () => {
    const serverDir = path.resolve(__dirname, '../server');
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith('.js')) {
          const lines = fs.readFileSync(full, 'utf8').split('\n').length;
          assert.ok(lines <= 200, `${path.relative(serverDir, full)} memiliki ${lines} baris (> 200)`);
        }
      }
    };
    walk(serverDir);
  });

  test('FIX-8: Export Form F/QC/01.030 menghasilkan buffer .xlsx valid dengan merge & struktur tabel lengkap', async () => {
    const xlsx = require('xlsx');
    const { buildFormWorkbook } = require('../server/routes/formExportRoute');
    const buf = await buildFormWorkbook({
      filenameBase: 'Form_F-QC-01.030_A370_26',
      woCode: 'WO-2026-001',
      batch: 'A370/26',
      infoRows: [['Area', 'SJA Sukodono', 'Auditor', 'Pak Armando']],
      identityRows: [['Nama Produk', 'IC 3 BR', 'Kategori Produk', '-']],
      flowRows: [
        { flowName: 'Flow 1', flowRowSpan: 2, blockRowSpan: 2, isHeader: false, label: 'Posisi Produk', value: 'Dikirim', docs: 'SJ FGW', pic: 'FGW' },
        { flowName: '', flowRowSpan: 0, blockRowSpan: 0, isHeader: false, label: 'Jumlah', value: '200 Box', docs: '', pic: '' },
      ],
      signatures: [
        { role: 'Dibuat Oleh:', name: 'Frengky', title: 'PIC Pelaksana Produksi' },
        { role: 'Diperiksa Oleh:', name: 'Meisy', title: 'Auditee' },
        { role: 'Disetujui Oleh:', name: 'Armando', title: 'Auditor QA' },
        { role: 'Diketahui Oleh:', name: 'Suhendar', title: 'FSTL' },
      ],
      footerText: 'PT. Santos Jaya Abadi • Form F/QC/01.030 Rev.01',
    });
    assert.ok(Buffer.isBuffer(buf) && buf.length > 500, 'Output harus berupa buffer XLSX valid');
    const wb = xlsx.read(buf, { type: 'buffer' });
    assert.deepStrictEqual(wb.SheetNames, ['1', 'RMW', 'FGW']);
    const aoa = xlsx.utils.sheet_to_json(wb.Sheets['1'], { header: 1 });
    assert.ok(aoa.some((r) => r.includes('PT. SANTOS JAYA ABADI')));
    assert.ok(aoa.some((r) => r.includes('Flow 1') && r.includes('Posisi Produk : Dikirim')));
  });

  test('FIX-9: computeExcelDiff update in-place by sheet_row saat hasRejectedRows aktif (anti-duplikat tarik berulang)', async () => {
    const origQuery = pool.query;
    const cols = ['Tanggal', 'Batch', 'Produk'];
    pool.query = async () => [[
      { id: 101, sheet_row: 2, Tanggal: '2026-08-01', Batch: '370', Produk: 'A' },
      { id: 102, sheet_row: 3, Tanggal: '2026-08-01', Batch: null, Produk: 'B' },
    ]];
    try {
      const diff = await computeExcelDiff(
        'packing_tower_1',
        cols,
        [['2026-08-01', '370', 'A'], ['2026-08-01', '371', 'B']],
        [2, 3],
        { fullSheetSync: true, hasRejectedRows: true }
      );
      assert.strictEqual(diff.toInsert.length, 0, 'Baris sheet_row=3 yang sudah ada tidak boleh di-insert ulang sebagai duplikat');
      assert.strictEqual(diff.toUpdateRows.length, 1, 'Baris sheet_row=3 wajib masuk toUpdateRows untuk update in-place');
      assert.strictEqual(diff.toUpdateRows[0].id, 102);
      assert.strictEqual(diff.toUpdateRows[0].sheetRow, 3);
      assert.deepStrictEqual(diff.toDeleteIds, []);
    } finally {
      pool.query = origQuery;
    }
  });

  test('FIX-10: filterConsistentBeanType & selectLatestSiloCycles membuang jenis biji berbeda & siklus silo lama (A462/26 & B480/26)', () => {
    const { extractBeanTypeCodes, filterConsistentBeanType, selectLatestSiloCycles } = require('../server/utils/roastingFilterHelper');
    assert.deepStrictEqual(extractBeanTypeCodes('019 VP'), ['19']);
    assert.deepStrictEqual(extractBeanTypeCodes('019 VO & 019 VP'), ['19']);
    assert.deepStrictEqual(extractBeanTypeCodes('018 IN'), ['18']);
    assert.deepStrictEqual(extractBeanTypeCodes('18 LT'), ['18']);

    const rows = [
      { id: 1, 'Mode Goreng': 'TRC', 'Jenis Kopi Mentah': '019 VP' },
      { id: 2, 'Mode Goreng': 'TRC', 'Jenis Kopi Mentah': '019 VO' },
      { id: 3, 'Mode Goreng': 'TRC', 'Jenis Kopi Mentah': '019 VO & 019 VP' },
      { id: 4, 'Mode Goreng': 'TIC 18 QC', 'Jenis Kopi Mentah': '018 IN' },
    ];
    const filtered = filterConsistentBeanType(rows);
    assert.deepStrictEqual(filtered.map((r) => r.id), [1, 2, 3]);

    // Kasus B480/26: Silo 9 siklus lama (03/10 pagi) dibuang, hanya siklus terbaru 6->7->8->9 yang diambil
    const cycleRows = [
      { id: 10, 'Silo Degassing': '9', Stamp: '2026-10-03 06:17:00', 'Jenis Kopi Mentah': '018 SB' },
      { id: 11, 'Silo Degassing': '9', Stamp: '2026-10-03 10:02:00', 'Jenis Kopi Mentah': '018 SB' },
      { id: 12, 'Silo Degassing': '6', Stamp: '2026-10-03 22:08:00', 'Jenis Kopi Mentah': '018 SB' },
      { id: 13, 'Silo Degassing': '7', Stamp: '2026-10-04 04:08:00', 'Jenis Kopi Mentah': '018 SB' },
      { id: 14, 'Silo Degassing': '8', Stamp: '2026-10-04 09:46:00', 'Jenis Kopi Mentah': '018 SB' },
      { id: 15, 'Silo Degassing': '9', Stamp: '2026-10-04 15:52:00', 'Jenis Kopi Mentah': '018 SB' },
    ];
    assert.deepStrictEqual(selectLatestSiloCycles(filterConsistentBeanType(cycleRows)).map((r) => r.id), [12, 13, 14, 15]);

    // Kasus A462/26: Jeda istirahat semalam pada Silo 4 tidak memecah siklus, dan Silo 1 kopi sama (019 VP) dipertahankan sementara beda kopi (018 IN) dibuang
    const a462Rows = [
      { id: 20, 'Silo Degassing': '4', Stamp: '2026-10-24 05:33:00', 'Jenis Kopi Mentah': '019 VP' },
      { id: 21, 'Silo Degassing': '4', Stamp: '2026-10-24 17:44:00', 'Jenis Kopi Mentah': '019 VP' },
      { id: 22, 'Silo Degassing': '4', Stamp: '2026-10-25 05:33:00', 'Jenis Kopi Mentah': '019 VP' },
      { id: 23, 'Silo Degassing': '1', Stamp: '2026-10-25 09:40:00', 'Jenis Kopi Mentah': '019 VP' },
      { id: 24, 'Silo Degassing': '1', Stamp: '2026-10-25 20:36:00', 'Jenis Kopi Mentah': '018 IN' },
    ];
    assert.deepStrictEqual(selectLatestSiloCycles(filterConsistentBeanType(a462Rows)).map((r) => r.id), [20, 21, 22, 23]);

    const { parseNum } = require('../server/services/roastingDataMapper');
    assert.strictEqual(parseNum('=501,4+19,7'), 521.1);
    assert.strictEqual(parseNum('=500.5-10.2'), 490.3);
    assert.strictEqual(parseNum('=8'), 8);
    assert.strictEqual(parseNum('=SUM(A1:A5)'), null);

    // Multi-roaster & 48h priority: Scolari 1 (48h) mengalahkan Probat lama (96h) + dukungan 2 roaster sekaligus
    const { selectBestRoastingMachines } = require('../server/utils/roastingFilterHelper');
    const b580Pick = selectBestRoastingMachines([5, 6, 7, 8], [
      { name: 'roasting_probat', machine: 'PRB', machineName: 'Probat', rows48: [], rows96: [{ id: 1, 'Silo Degassing': '5', Stamp: '2026-11-20 20:10:00', 'Jenis Kopi Mentah': '018 VT' }] },
      { name: 'roasting_scolari_1', machine: 'SCL 1', machineName: 'Scolari 1', rows48: [
        { id: 2, 'Silo Degassing': '5', Stamp: '2026-11-22 12:45:00', 'Jenis Kopi Mentah': '018 SB' },
        { id: 3, 'Silo Degassing': '6', Stamp: '2026-11-22 18:08:00', 'Jenis Kopi Mentah': '018 SB' },
        { id: 4, 'Silo Degassing': '7', Stamp: '2026-11-22 23:36:00', 'Jenis Kopi Mentah': '018 SB' },
        { id: 5, 'Silo Degassing': '8', Stamp: '2026-11-23 04:06:00', 'Jenis Kopi Mentah': '018 SB' },
      ], rows96: [] },
    ]);
    assert.strictEqual(b580Pick.machineTables.length, 1);
    assert.strictEqual(b580Pick.machineTables[0].table, 'roasting_scolari_1');
    assert.deepStrictEqual(b580Pick.machineTables[0].silos, [5, 6, 7, 8]);

    const dualRoast = selectBestRoastingMachines([5, 6, 7, 8], [
      { name: 'roasting_probat', machine: 'PRB', machineName: 'Probat', rows48: [
        { id: 10, 'Silo Degassing': '5', Stamp: '2026-11-22 10:00:00', 'Jenis Kopi Mentah': '018 VT' },
        { id: 11, 'Silo Degassing': '6', Stamp: '2026-11-22 14:00:00', 'Jenis Kopi Mentah': '018 VT' },
      ], rows96: [] },
      { name: 'roasting_scolari_1', machine: 'SCL 1', machineName: 'Scolari 1', rows48: [
        { id: 12, 'Silo Degassing': '7', Stamp: '2026-11-22 16:00:00', 'Jenis Kopi Mentah': '018 VT' },
        { id: 13, 'Silo Degassing': '8', Stamp: '2026-11-22 20:00:00', 'Jenis Kopi Mentah': '018 VT' },
      ], rows96: [] },
    ]);
    assert.strictEqual(dualRoast.machineTables.length, 2, 'Batch dari 2 roaster harus menghasilkan 2 tabel terpisah');
    assert.deepStrictEqual(dualRoast.machineTables[0].silos, [5, 6]);
    assert.deepStrictEqual(dualRoast.machineTables[1].silos, [7, 8]);
  });

  test('FIX-11: sanitizeTransferKopiRow, auto-detect tujuan Tower 1/2, dan computeMassBalance menghitung Rasio IC', async () => {
    const xlsx = require('xlsx');
    const { sanitizeTransferKopiRow, computeMassBalance } = require('../server/utils/transferKopiHelper');
    const { inspectExcelWorkbook } = require('../server/utils/inspectHelper');
    const makeBuf = (tujuanVal) => {
      const wb = xlsx.utils.book_new();
      const ws = xlsx.utils.aoa_to_sheet([
        ['tanggal', 'jam', 'sumber', 'tujuan', 'berat'],
        ['10/25/2026', '20:39:11', 4, tujuanVal, 151.2],
      ]);
      xlsx.utils.book_append_sheet(wb, ws, 'Sheet1');
      return xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    };
    assert.strictEqual(inspectExcelWorkbook(makeBuf(1)).table, 'transfer_kopi_t1');
    assert.strictEqual(inspectExcelWorkbook(makeBuf(2)).table, 'transfer_kopi_t2');
    assert.deepStrictEqual(
      sanitizeTransferKopiRow(['10/25/2026', '20:39:11', '4', '1', '151.2']),
      ['2026-10-25', '20:39:11', 4, 1, 151.2]
    );
    // Format rekap harian November (4 kolom tanpa jam) tetap valid dengan jam = null
    assert.deepStrictEqual(
      sanitizeTransferKopiRow(['11/30/2026', null, '3', '1', '9741.3']),
      ['2026-11-30', null, 3, 1, 9741.3]
    );
    assert.strictEqual(sanitizeTransferKopiRow(['', '20:39:11', '4', '1', '151.2']), null);

    const origQuery = pool.query;
    pool.query = async () => [[
      { tanggal: '2026-10-25', jam: '20:39:11', sumber: 4, tujuan: 1, berat: '5098.300' },
      { tanggal: '2026-10-26', jam: '11:03:36', sumber: 4, tujuan: 1, berat: '5000.000' },
    ]];
    try {
      const mb = await computeMassBalance({
        siloNumbers: [1, 4],
        extractionStartStr: '2026-10-25 20:51:00',
        extractionEndStr: '2026-10-26 12:43:59',
        tower: '1',
        totalKopiMentahRoasting: 11352.7,
        totalKopiMatangRoasting: 10098.3,
        packingOutputKg: 5160,
      });
      assert.strictEqual(mb.total_kopi_goreng_transfer_kg, 10098.3);
      assert.strictEqual(mb.total_kopi_mentah_kg, 11352.7);
      assert.strictEqual(mb.yield_roasting_num, 88.95);
      assert.strictEqual(mb.icRatio, 2.2);
      assert.strictEqual(mb.total_output_produk_kg, 5160);
    } finally {
      pool.query = origQuery;
    }
  });

  test('FIX-12: canSkipByModifiedTime hanya skip jika bukan force, tabel terisi, dan modifiedTime sama', async () => {
    const { canSkipByModifiedTime } = require('../server/services/sheetSyncCacheService');
    const origQuery = pool.query;
    const origFetch = global.fetch;

    try {
      // Case 1: force = true -> never skip
      const forceRes = await canSkipByModifiedTime('sheet_1', ['packing_tower_1'], { force: true });
      assert.strictEqual(forceRes.skip, false);

      // Case 2: empty table -> never skip
      pool.query = async () => [[]];
      const emptyRes = await canSkipByModifiedTime('sheet_1', ['packing_tower_1'], { force: false });
      assert.strictEqual(emptyRes.skip, false);

      // Case 3: populated table + matching modifiedTime -> skip
      global.fetch = async () => ({ ok: true, json: async () => ({ modifiedTime: '2026-12-10T08:00:00.000Z' }) });
      pool.query = async (sql) => {
        if (String(sql).includes('sync_sheet_meta')) return [[{ modified_time: '2026-12-10T08:00:00.000Z' }]];
        return [[{ 1: 1 }]];
      };
      const skipRes = await canSkipByModifiedTime('sheet_1', ['packing_tower_1'], { force: false, token: 'test-token' });
      assert.strictEqual(skipRes.skip, true);
      assert.strictEqual(skipRes.modifiedTime, '2026-12-10T08:00:00.000Z');

      // Case 4: modifiedTime changed -> do not skip, return new modifiedTime
      global.fetch = async () => ({ ok: true, json: async () => ({ modifiedTime: '2026-12-10T09:00:00.000Z' }) });
      const changedRes = await canSkipByModifiedTime('sheet_1', ['packing_tower_1'], { force: false, token: 'test-token' });
      assert.strictEqual(changedRes.skip, false);
      assert.strictEqual(changedRes.modifiedTime, '2026-12-10T09:00:00.000Z');
    } finally {
      pool.query = origQuery;
      global.fetch = origFetch;
    }
  });

  test('FIX-13: extractPrinterBatchNum, parseDmyToIsoDate, & getPackingFlow mengambil waktu_proses dari Data Hasil Printer Label', async () => {
    const { extractPrinterBatchNum, parseDmyToIsoDate } = require('../server/services/printerLabelSyncService');
    assert.strictEqual(extractPrinterBatchNum('A462/26 : C01'), 462);
    assert.strictEqual(extractPrinterBatchNum('B348/25 C200'), 348);
    assert.strictEqual(extractPrinterBatchNum('B607/26, C0300'), 607);
    assert.strictEqual(extractPrinterBatchNum('26/10/2026'), null);
    assert.strictEqual(parseDmyToIsoDate('26/10/2026'), '2026-10-26');
    assert.strictEqual(parseDmyToIsoDate('30/12/1899 0:00:00'), null);

    const pool = require('../server/db');
    const { getPackingFlow } = require('../server/services/packingService');
    const origExec = pool.execute;
    try {
      pool.execute = async (sql) => {
        if (sql.includes('packing_tower_1')) {
          return [[{
            tanggal: '2026-10-26', waktu: '22:00:00', shift: 'Shift 2', team: 'Team B',
            nama: 'Supandi', nama_produk: 'SIC 25 BR', ok_box: 164, hold_box: 0, bo_box: 8, bo_kg: 0,
            temp_ruang_packing: 28, rh_ruang_packing: 50, kondisi_dehumidifier: 'OK',
          }]];
        }
        if (sql.includes('printer_label_t1')) {
          return [[
            { sheet_row: 118952, tanggal: '2026-10-26', stamp: '26/10/2026 21:50:00', jam: '21:50:00' },
            { sheet_row: 119123, tanggal: '2026-10-27', stamp: '27/10/2026 11:50:00', jam: '11:50:00' },
          ]];
        }
        return [[]];
      };
      const withLabel = await getPackingFlow(462, 2026, '1');
      assert.strictEqual(withLabel.waktu_proses, '26/10/2026 21:50 - 27/10/2026 11:50');
      assert.strictEqual(withLabel.printer_label.totalRows, 2);

      // Jika belum ada baris di printer_label -> wajib 'Data tidak ditemukan' (anti-halusinasi)
      pool.execute = async (sql) => {
        if (sql.includes('packing_tower_1')) {
          return [[{ tanggal: '2026-10-26', waktu: '22:00:00', ok_box: 10, hold_box: 0, bo_box: 0 }]];
        }
        return [[]];
      };
      const noLabel = await getPackingFlow(462, 2026, '1');
      assert.strictEqual(noLabel.waktu_proses, 'Data tidak ditemukan');
    } finally {
      pool.execute = origExec;
    }
  });

  test('FIX-14: computeNextDailyRun, executeScheduledDailySync, dan catch-up saat server mati di jam 00:00 bekerja akurat', async () => {
    const {
      parseDailySyncTime,
      getActiveCycleDate,
      computeNextDailyRun,
      executeScheduledDailySync,
      runMissedDailySyncIfNeeded,
      startDailyAutoSyncScheduler,
      stopDailyAutoSyncScheduler,
      getDailySyncScheduleState,
    } = require('../server/services/dailyAutoSyncScheduler');

    assert.deepStrictEqual(parseDailySyncTime('00:00'), { hour: 0, minute: 0, label: '00:00' });
    assert.deepStrictEqual(parseDailySyncTime('invalid'), { hour: 0, minute: 0, label: '00:00' });

    // Siang 14:30 WIB (07:30 UTC) -> target 00:00 WIB hari berikutnya (17:00 UTC)
    const midday = new Date('2026-12-14T07:30:00.000Z');
    const r1 = computeNextDailyRun(midday, { hour: 0, minute: 0, timeZone: 'Asia/Jakarta' });
    assert.strictEqual(r1.nextRunAt.toISOString(), '2026-12-14T17:00:00.000Z');
    assert.strictEqual(r1.delayMs, 9.5 * 3600 * 1000);

    // 23:59:59.700 WIB -> target 00:00:00.000 WIB (300ms kemudian)
    const almostMidnight = new Date('2026-12-14T16:59:59.700Z');
    const r2 = computeNextDailyRun(almostMidnight, { hour: 0, minute: 0, timeZone: 'Asia/Jakarta' });
    assert.strictEqual(r2.nextRunAt.toISOString(), '2026-12-14T17:00:00.000Z');
    assert.strictEqual(r2.delayMs, 300);

    // Pas jam 00:00:00 WIB -> target pindah ke besok 00:00:00 WIB (+24 jam)
    const exactMidnight = new Date('2026-12-14T17:00:00.000Z');
    const r3 = computeNextDailyRun(exactMidnight, { hour: 0, minute: 0, timeZone: 'Asia/Jakarta' });
    assert.strictEqual(r3.nextRunAt.toISOString(), '2026-12-15T17:00:00.000Z');
    assert.strictEqual(r3.delayMs, 24 * 3600 * 1000);

    // Pergantian tahun 31 Des 23:30 WIB -> 1 Jan 00:00 WIB
    const newYearsEve = new Date('2026-12-31T16:30:00.000Z');
    const r4 = computeNextDailyRun(newYearsEve, { hour: 0, minute: 0, timeZone: 'Asia/Jakarta' });
    assert.strictEqual(r4.nextRunAt.toISOString(), '2026-12-31T17:00:00.000Z');

    // Cycle date saat server hidup jam 06:00 WIB (23:00 UTC tgl 13 Des) = 2026-12-14
    const morning06 = new Date('2026-12-13T23:00:00.000Z');
    assert.strictEqual(getActiveCycleDate(morning06, { hour: 0, minute: 0, timeZone: 'Asia/Jakarta' }), '2026-12-14');

    // Simulasi state aktif (tanpa timer nyata) untuk uji catch-up jam 06:00 pagi
    const origNodeEnv = process.env.NODE_ENV;
    const origDbName = process.env.DB_NAME;
    process.env.NODE_ENV = 'development';
    process.env.DB_NAME = 'db_traceability_sja';
    try {
      startDailyAutoSyncScheduler({ enabled: true, catchUpDelayMs: 99999999 });
      let syncCalls = 0;
      const completedCycles = new Set();
      let audited = null;
      const mockDeps = {
        now: morning06,
        hasCycleCompletedFn: async (d) => completedCycles.has(d),
        syncFn: async (opts) => {
          syncCalls += 1;
          assert.strictEqual(opts.division, 'all');
          assert.strictEqual(opts.tower, 'all');
          assert.strictEqual(opts.force, false);
          assert.ok(['daily_catchup', 'daily_auto'].includes(opts.triggerSource));
          return { success: true, totalTables: 47, totalImported: 12, totalDuplicates: 3, durationSeconds: '2.1s' };
        },
        auditFn: async (entry) => {
          audited = entry;
          if (entry.action === 'DAILY_AUTO_SYNC' && entry.recordId) completedCycles.add(entry.recordId);
        },
      };

      // 1) Server nyala jam 06:00 & belum tarik -> otomatis jalankan catch-up
      const catch1 = await runMissedDailySyncIfNeeded(mockDeps);
      assert.strictEqual(catch1.ran, true);
      assert.strictEqual(catch1.cycleDate, '2026-12-14');
      assert.strictEqual(syncCalls, 1);
      assert.strictEqual(audited.action, 'DAILY_AUTO_SYNC');
      assert.strictEqual(audited.recordId, '2026-12-14');
      assert.strictEqual(getDailySyncScheduleState().lastTrigger, 'catchup');

      // 2) Restart lagi jam 10:00 hari sama -> tidak tarik ulang karena 2026-12-14 sudah selesai
      const morning10 = new Date('2026-12-14T03:00:00.000Z');
      const catch2 = await runMissedDailySyncIfNeeded({ ...mockDeps, now: morning10 });
      assert.strictEqual(catch2.ran, false);
      assert.strictEqual(catch2.reason, 'already_completed');
      assert.strictEqual(syncCalls, 1);

      // 3) Scheduled run normal
      await executeScheduledDailySync({ ...mockDeps, trigger: 'scheduled', now: morning10 });
      assert.strictEqual(syncCalls, 2);
      assert.strictEqual(getDailySyncScheduleState().lastTrigger, 'scheduled');
    } finally {
      stopDailyAutoSyncScheduler();
      if (origNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = origNodeEnv;
      if (origDbName === undefined) delete process.env.DB_NAME; else process.env.DB_NAME = origDbName;
    }
  });

  test('FIX-15: applyRowUpdates memulihkan tabrakan ER_DUP_ENTRY via UPSERT + hapus baris orphan', async () => {
    const { applyRowUpdates } = require('../server/services/excelDiffSync');
    const calls = [];
    const mockConn = {
      execute: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.startsWith('UPDATE ')) {
          const err = new Error("Duplicate entry '2026-12-09-536-14:00:00' for key 'uq_evap1'");
          err.code = 'ER_DUP_ENTRY';
          err.errno = 1062;
          throw err;
        }
        return [{ affectedRows: 1 }];
      },
    };
    const updated = await applyRowUpdates(mockConn, 'evaporation_tower_1', ['Tanggal', 'Batch', 'Start Tank'], [
      { id: 5418, values: ['2026-12-09', '536', '14:00:00'], sheetRow: 5391 },
    ]);
    assert.strictEqual(updated, 1);
    assert.strictEqual(calls.length, 3);
    assert.ok(calls[1].sql.includes('ON DUPLICATE KEY UPDATE'));
    assert.ok(calls[2].sql.startsWith('DELETE FROM `evaporation_tower_1` WHERE id = ?'));
    assert.deepStrictEqual(calls[2].params, [5418]);
  });

  test('FIX-16: UPBM -> GBB Keluar (Opsi A palet priority + H-1 fallback + anti-halusinasi) -> GBB Penerimaan (id_lot & BSTB)', async () => {
    const { extractUpbmProcessKeys, queryOutboundByUpbmKeys } = require('../server/services/gbbQueryHelper');
    const { getGbbFlow } = require('../server/services/gbbService');

    const upbmRows = [
      { tanggal_inload: '2026-12-14', shift: 'Shift 1', jenis_kopi: '019 LT', no_palet: '16014' },
    ];
    const { keys } = extractUpbmProcessKeys(upbmRows);
    assert.deepStrictEqual(keys, [{ tanggal: '2026-12-14', shift: 'SHIFT 1', coffeeCode: '19LT' }]);

    // 1) Opsi A: prioritaskan baris yang no_palet-nya cocok di dalam (tanggal, shift, jenis_kopi)
    const mockDbExact = {
      query: async (_sql, dates) => {
        if (dates.includes('2026-12-14')) {
          return [[
            { tgl_iso: '2026-12-14', tgl_keluar: '14/12/2026', shift_keluar: 'SHIFT 1', jenis_kopi: '19LT', no_palet: '16014', id_permintaan: 'REQ-20261214-001', id_lot: 'LOT-A' },
            { tgl_iso: '2026-12-14', tgl_keluar: '14/12/2026', shift_keluar: 'SHIFT 1', jenis_kopi: '19LT', no_palet: '99999', id_permintaan: 'REQ-20261214-002', id_lot: 'LOT-B' },
          ]];
        }
        return [[]];
      },
    };
    const exactPalet = await queryOutboundByUpbmKeys(keys, ['16014'], mockDbExact);
    assert.strictEqual(exactPalet.matchStrategy, 'upbm_key_exact_palet');
    assert.strictEqual(exactPalet.outboundRows.length, 1);
    assert.strictEqual(exactPalet.outboundRows[0].id_permintaan, 'REQ-20261214-001');

    // Jika no_palet tidak ada yang cocok -> ambil semua baris pada (tanggal, shift, jenis_kopi)
    const exactAll = await queryOutboundByUpbmKeys(keys, ['PALET-LAIN'], mockDbExact);
    assert.strictEqual(exactAll.matchStrategy, 'upbm_key_exact');
    assert.strictEqual(exactAll.outboundRows.length, 2);

    // 2) Fallback H-1 bila tanggal persis tidak ketemu
    const mockDbH1 = {
      query: async (_sql, dates) => {
        if (dates.includes('2026-12-13')) {
          return [[
            { tgl_iso: '2026-12-13', tgl_keluar: '13/12/2026', shift_keluar: 'SHIFT 3', jenis_kopi: '19LT', no_palet: '16014', id_permintaan: 'REQ-20261213-003', id_lot: 'LOT-H1' },
          ]];
        }
        return [[]];
      },
    };
    const h1Res = await queryOutboundByUpbmKeys(keys, ['16014'], mockDbH1);
    assert.strictEqual(h1Res.matchStrategy, 'upbm_key_h1_palet');
    assert.strictEqual(h1Res.outboundRows[0].id_lot, 'LOT-H1');

    // 3) Anti-halusinasi: bila gbb_transaksi_keluar kosong (mis. sebelum Juni 2026) -> wajib null
    const emptyFlow = await getGbbFlow(100, 2026, '019 LT', '2026-03-10', ['16014'], {}, upbmRows, {
      queryOutboundByUpbmKeys: async () => ({ outboundRows: [], matchStrategy: 'none' }),
    });
    assert.strictEqual(emptyFlow, null);

    // 4) Integrasi BSTB & Supplier via id_lot
    const fullFlow = await getGbbFlow(462, 2026, '019 LT', '2026-12-14', ['16014'], {}, upbmRows, {
      queryOutboundByUpbmKeys: async () => exactPalet,
      queryInboundByLotIds: async (lots) => {
        assert.deepStrictEqual(lots, ['LOT-A']);
        return [{
          surat_jalan: 'SJ-001', tgl: '28/01/2026', supplier: 'LOUIS DREYFUS COMPANY',
          no_pol: 'L8096UE', jenis_kopi: '19LT', total_kg: 2097, status_mutu: '100%',
          kadar_air: '12.04', matched_lots: 'LOT-A', palets_in_truck: '16014', pic: null,
        }];
      },
    });
    assert.deepStrictEqual(fullFlow.bstb_list, ['REQ-20261214-001']);
    assert.strictEqual(fullFlow.supplier, 'LOUIS DREYFUS COMPANY');
    assert.strictEqual(fullFlow.tgl_serah_terima_upbm, '14/12/2026 SHIFT 1');
  });

  test('FIX-17: selectUpbmCyclesForRoasting memilih siklus UPBM terbaru per segmen SiloCell sesuai urutan Roasting & jenis biji (B580/26)', () => {
    const { selectUpbmCyclesForRoasting, formatUpbmInloadTime } = require('../server/utils/upbmSelectionHelper');

    const roastRows = [
      { Stamp: '2026-11-22 12:45:00', 'SiloCell 2': '500', 'Jenis Kopi Mentah': '018 SB' },
      { Stamp: '2026-11-22 13:11:00', 'SiloCell 2': '359', 'SiloCell 6': '146', 'Jenis Kopi Mentah': '018 SB' },
      { Stamp: '2026-11-22 19:15:00', 'SiloCell 6': '439', 'SiloCell 7': '65', 'Jenis Kopi Mentah': '018 SB' },
      { Stamp: '2026-11-23 00:51:00', 'SiloCell 7': '259', 'SiloCell 1': '249', 'Jenis Kopi Mentah': '018 SB' },
      { Stamp: '2026-11-23 06:08:00', 'SiloCell 1': '342', 'SiloCell 2': '168', 'Jenis Kopi Mentah': '018 SB' },
      { Stamp: '2026-11-23 06:22:00', 'SiloCell 2': '500', 'Jenis Kopi Mentah': '018 SB' },
    ];

    const upbmCandidates = [
      // Old Cell 1 on 21/11 — MUST be excluded because Cell 1 was refilled on 22/11 07:30 before Roasting used Cell 1 on 23/11 00:51
      { sheet_row: 13010, tanggal_inload: '2026-11-21', jam_mulai: '00:00:00', jam_selesai: '00:25:00', shift: 'Shift 3', silo_cell: 1, jenis_kopi: '018 SB', no_palet: '562', saldo_in: null },
      { sheet_row: 13013, tanggal_inload: '2026-11-21', jam_mulai: '01:20:00', jam_selesai: '01:35:00', shift: 'Shift 3', silo_cell: 1, jenis_kopi: '018 SB', no_palet: '642', saldo_in: 12414.7 },
      // Cell 2 on 21/11 — MUST be included for initial remnant segment (22/11 12:45)
      { sheet_row: 13014, tanggal_inload: '2026-11-21', jam_mulai: '01:45:00', jam_selesai: '01:55:00', shift: 'Shift 3', silo_cell: 2, jenis_kopi: '018 SB', no_palet: '642', saldo_in: null },
      { sheet_row: 13018, tanggal_inload: '2026-11-21', jam_mulai: '03:25:00', jam_selesai: '03:50:00', shift: 'Shift 3', silo_cell: 2, jenis_kopi: '018 SB', no_palet: '993', saldo_in: 12212.0 },
      // Cell 6 & 7 on 21/11
      { sheet_row: 13031, tanggal_inload: '2026-11-21', jam_mulai: '15:30:00', jam_selesai: '17:40:00', shift: 'Shift 2', silo_cell: 6, jenis_kopi: '018 SB', no_palet: '3/0135', saldo_in: 12632.2 },
      { sheet_row: 13036, tanggal_inload: '2026-11-21', jam_mulai: '17:45:00', jam_selesai: '19:55:00', shift: 'Shift 2', silo_cell: 7, jenis_kopi: '018 SB', no_palet: '530', saldo_in: 12337.9 },
      // New Cell 1 on 22/11 07:30
      { sheet_row: 13053, tanggal_inload: '2026-11-22', jam_mulai: '07:30:00', jam_selesai: '09:45:00', shift: 'Shift 1', silo_cell: 1, jenis_kopi: '018 SB', no_palet: '741', saldo_in: 12623.8 },
      // New Cell 2 on 22/11 15:30 (after 12:00!)
      { sheet_row: 13063, tanggal_inload: '2026-11-22', jam_mulai: '15:30:00', jam_selesai: '17:30:00', shift: 'Shift 2', silo_cell: 2, jenis_kopi: '018 SB', no_palet: '397', saldo_in: 12323.7 },
      // Future Cell 6 on 22/11 23:30 (after Roasting finished Cell 6 at 19:15) — MUST be excluded
      { sheet_row: 13071, tanggal_inload: '2026-11-22', jam_mulai: '23:30:00', jam_selesai: '23:55:00', shift: 'Shift 3', silo_cell: 6, jenis_kopi: '018 SB', no_palet: '61206', saldo_in: 12697.0 },
    ];

    const picked = selectUpbmCyclesForRoasting(roastRows, upbmCandidates);
    assert.deepStrictEqual(picked.map((r) => r.sheet_row), [13014, 13018, 13031, 13036, 13053, 13063]);
    assert.strictEqual(
      formatUpbmInloadTime(picked),
      '21/11/2026 Shift 3 01:45 - 21/11/2026 Shift 2 19:55 & 22/11/2026 Shift 1 07:30 - 22/11/2026 Shift 2 17:30'
    );

    // Physical overwrite guard: Cell 7 diisi 019 VP (21/10) lalu ditimpa 018 SB (24/10) -> Roasting 019 VP (25/10) tidak boleh melompat mundur ke 21/10
    const overwritten = selectUpbmCyclesForRoasting(
      [{ Stamp: '2026-10-25 09:40:00', 'SiloCell 7': '502', 'Jenis Kopi Mentah': '019 VP' }],
      [
        { sheet_row: 12169, tanggal_inload: '2026-10-21', jam_mulai: '18:00:00', jam_selesai: '20:30:00', shift: 'Shift 2', silo_cell: 7, jenis_kopi: '019 VP', saldo_in: 12048.7 },
        { sheet_row: 12229, tanggal_inload: '2026-10-24', jam_mulai: '01:50:00', jam_selesai: '04:00:00', shift: 'Shift 3', silo_cell: 7, jenis_kopi: '018 SB', saldo_in: 12264.3 },
      ]
    );
    assert.deepStrictEqual(overwritten, []);
  });

  test('FIX-18: Upload manual (FGW & Transfer Kopi) anti-duplikat, update akurat saat geser baris, dan tolak baris kosong', async () => {
    const { computeUploadDiffBySheetRow, applyInPlaceUpdates } = require('../server/services/excelUploadDiffService');
    const { sanitizeFgwDistribusiRow, sanitizeFgwIncomingKemasRow } = require('../server/utils/distribusiImportHelper');
    const { mapRawRowToDb } = require('../server/services/printerLabelSyncService');
    const { normalizeVal } = require('../server/services/excelDeduplication');

    // 1. Normalisasi waktu mencegah false diff ("8:05" === "08:05:00")
    assert.strictEqual(normalizeVal('8:05'), '08:05:00');
    assert.strictEqual(normalizeVal('08:05:00'), '08:05:00');

    // 2. Baris kosong / formula error / hanya '-' wajib ditolak di FGW & Printer Label
    assert.strictEqual(sanitizeFgwDistribusiRow(['SJA 3', null, null, null, null, '#N/A', null, null, 0, 0]), null);
    assert.strictEqual(sanitizeFgwDistribusiRow(['-', null, '-', null, null, '-', null, null, 0, 0]), null);
    assert.strictEqual(sanitizeFgwIncomingKemasRow(['2026-12-01', '-', null, null, null, '-', '-', null, null, null]), null);
    assert.strictEqual(mapRawRowToDb(['02/12/2026 08:00:00', null, null, null, null, '02/12/2026', null, null], 10), null);

    // 3. Transfer Kopi: upload bulan baru (sheet_row=2) tidak menimpa bulan lama, dan edit berat pada key sama update in-place (0 duplikat)
    const origQuery = pool.query;
    const tkCols = ['tanggal', 'jam', 'sumber', 'tujuan', 'berat'];
    pool.query = async (sql) => {
      if (String(sql).includes('INFORMATION_SCHEMA')) return [[{ COLUMN_NAME: 'sheet_row' }]];
      return [[
        { id: 1, sheet_row: 2, tanggal: '2026-10-25', jam: '20:39:11', sumber: 4, tujuan: 1, berat: '151.200' },
      ]];
    };
    try {
      // File November mulai di row 2 -> harus INSERT baru, BUKAN menimpa Oktober!
      const novDiff = await computeUploadDiffBySheetRow('transfer_kopi_t1', tkCols, [['2026-11-01', '08:00:00', 4, 1, 200.5]], [2]);
      assert.strictEqual(novDiff.toInsert.length, 1);
      assert.strictEqual(novDiff.toUpdateRows.length, 0);

      // Re-upload Oktober identik -> 0 insert, 0 update
      const sameDiff = await computeUploadDiffBySheetRow('transfer_kopi_t1', tkCols, [['2026-10-25', '20:39:11', 4, 1, 151.2]], [2]);
      assert.strictEqual(sameDiff.toInsert.length, 0);
      assert.strictEqual(sameDiff.toUpdateRows.length, 0);
      assert.strictEqual(sameDiff.dbDuplicates, 1);

      // Re-upload Oktober dengan revisi berat 151.2 -> 155.0 -> UPDATE in-place, 0 duplikat
      const editDiff = await computeUploadDiffBySheetRow('transfer_kopi_t1', tkCols, [['2026-10-25', '20:39:11', 4, 1, 155.0]], [5]);
      assert.strictEqual(editDiff.toInsert.length, 0);
      assert.strictEqual(editDiff.toUpdateRows.length, 1);
      assert.strictEqual(editDiff.toUpdateRows[0].id, 1);

      // 4. FGW Distribusi: baris tergeser (sheet_row 10 -> 11) + status diubah ADA -> HABIS tetap update in-place via natural key
      const fgwCols = ['tanggal_produksi', 'batch', 'pallet', 'start_no', 'end_no', 'no_urut', 'stock'];
      pool.query = async (sql) => {
        if (String(sql).includes('INFORMATION_SCHEMA')) return [[{ COLUMN_NAME: 'sheet_row' }]];
        return [[
          { id: 50, sheet_row: 10, tanggal_produksi: '2026-11-10', batch: 'B591/26', pallet: 'P01', start_no: '1', end_no: '40', no_urut: 1, stock: 'ADA' },
        ]];
      };
      const fgwShiftEdit = await computeUploadDiffBySheetRow('fgw_distribusi', fgwCols, [
        ['2026-11-10', 'B591/26', 'P01', '1', '40', 1, 'HABIS'],
      ], [11]);
      assert.strictEqual(fgwShiftEdit.toInsert.length, 0);
      assert.strictEqual(fgwShiftEdit.toUpdateRows.length, 1);
      assert.strictEqual(fgwShiftEdit.toUpdateRows[0].id, 50);

      // 5. applyInPlaceUpdates memulihkan ER_DUP_ENTRY tanpa crash
      const calls = [];
      const mockConn = {
        execute: async (sql) => {
          calls.push(sql);
          if (sql.startsWith('UPDATE ')) { const e = new Error('dup'); e.code = 'ER_DUP_ENTRY'; e.errno = 1062; throw e; }
          return [{ affectedRows: 1 }];
        },
      };
      const upd = await applyInPlaceUpdates(mockConn, 'fgw_distribusi', ['batch'], [{ id: 50, values: ['B591/26'], sheetRow: 11 }]);
      assert.strictEqual(upd, 1);
      assert.ok(calls.some((s) => s.includes('ON DUPLICATE KEY UPDATE')));
    } finally {
      pool.query = origQuery;
    }
  });

  test('FIX-19: Perbaikan tanggal typo di-update in-place (tanpa duplikat), hapus isi sel jadi NULL, dan rollback penuh saat gagal tengah jalan', async () => {
    const origQuery = pool.query;
    const origGetConn = pool.getConnection;
    const cols = ['tanggal', 'batch', 'keterangan'];

    // A. computeExcelDiff: edit tanggal typo 2025 -> 2026 pada sheet_row=2 wajib update in-place, bukan insert duplikat
    pool.query = async () => [[
      { id: 77, sheet_row: 2, tanggal: '2025-12-01', batch: '591', keterangan: 'typo' },
    ]];
    try {
      const diff = await computeExcelDiff('proses_rework_t1', cols, [['2026-12-01', '591', null]], [2], { fullSheetSync: true });
      assert.strictEqual(diff.toInsert.length, 0);
      assert.strictEqual(diff.toUpdateRows.length, 1);
      assert.strictEqual(diff.toUpdateRows[0].id, 77);
      assert.strictEqual(diff.toUpdateRows[0].values[2], null);

      // B. specialSyncHelper: rollback atomik bila SQL gagal di tengah transaksi + VALUES() menimpa nilai lama ke NULL
      const events = [];
      pool.query = async (sql) => {
        if (String(sql).includes('INFORMATION_SCHEMA')) return [[{ COLUMN_NAME: 'sheet_row' }]];
        return [[{ id: 88, sheet_row: 2, tanggal: '2026-12-01', batch: '591', keterangan: 'lama' }]];
      };
      pool.getConnection = async () => ({
        beginTransaction: async () => { events.push('BEGIN'); },
        execute: async (sql) => {
          events.push(sql);
          if (sql.startsWith('INSERT ') || sql.startsWith('UPDATE ')) throw new Error('Simulated mid-sync failure');
          return [{ affectedRows: 1 }];
        },
        commit: async () => { events.push('COMMIT'); },
        rollback: async () => { events.push('ROLLBACK'); },
        release: () => { events.push('RELEASE'); },
      });
      await assert.rejects(
        () => reconcileAndUpsertRows('proses_rework_t1', cols, [['2026-12-01', '591', null]], [2], { dateColName: 'tanggal', fullSheetSync: true }),
        /Simulated mid-sync failure/
      );
      assert.ok(events.includes('BEGIN'));
      assert.ok(events.some((s) => typeof s === 'string' && s.includes('VALUES(`keterangan`)') && !s.includes('COALESCE')));
      assert.ok(events.includes('ROLLBACK'));
      assert.strictEqual(events.includes('COMMIT'), false);
      assert.ok(events.includes('RELEASE'));
    } finally {
      pool.query = origQuery;
      pool.getConnection = origGetConn;
    }
  });

  test('FIX-20: QC BKM (Analisa Kualitas Biji Kopi Mentah) parsing, relasi truk, scanner, dan integrasi Flow 9 GBB', async () => {
    const { parseQcBkmRow } = require('../server/services/qcBkmSyncService');
    const { queryQcBkmForDeliveries } = require('../server/services/qcBkmQueryService');
    const { scanQcBkmRows } = require('../server/services/scannerQcBkmEngine');
    const { getGbbFlow } = require('../server/services/gbbService');

    const raw = new Array(40).fill('');
    raw[0] = 'AR-20261221-552'; raw[1] = '5'; raw[2] = '12'; raw[3] = '21/12/2026';
    raw[4] = 'BE 8624 AAU'; raw[5] = 'PT LDC INDONESIA '; raw[6] = '18 LT'; raw[7] = '475';
    raw[9] = 'Tidak Ada'; raw[10] = 'Normal'; raw[11] = 'Normal';
    raw[12] = '11,24'; raw[13] = '11,64'; raw[14] = '11,44'; raw[15] = '11,54';
    raw[16] = '73,75%'; raw[17] = '0,53%'; raw[37] = '221,26'; raw[38] = 'DITERIMA';
    const parsed = parseQcBkmRow(raw);
    assert.strictEqual(parsed[0], 'AR-20261221-552');
    assert.strictEqual(parsed[3], '2026-12-21');
    assert.strictEqual(parsed[15], 11.54);
    assert.strictEqual(parsed[16], '73.75%');
    assert.strictEqual(parsed[17], '0.53%');
    assert.strictEqual(parsed[38], 'DITERIMA');
    assert.strictEqual(parseQcBkmRow(['', '', '', '', '', '', '']), null);

    // Relasi normalisasi spasi plat nomor (BE8624AAU <-> BE 8624 AAU)
    const mockDb = {
      query: async (sql) => {
        if (String(sql).includes('CREATE TABLE')) return [{}];
        return [[{
          id: 552, sheet_row: 553, no_kedatangan: 'AR-20261221-552', tgl_iso: '2026-12-21', tanggal: '21/12/2026',
          no_kendaraan: 'BE 8624 AAU', jenis_kopi: '18 LT', serangga_hidup: 'Tidak Ada', biji_berbau: 'Normal',
          warna: 'Normal', rata_rata_kadar_air: '11.54', biji_ok_pct: '73.75%', kadar_kotoran_fm_pct: '0.53%', status: 'DITERIMA',
        }]];
      },
    };
    const bkm = await queryQcBkmForDeliveries([{ tgl: '21/12/2026', no_pol: 'BE8624AAU', jenis_kopi: '18LT' }], mockDb);
    assert.strictEqual(bkm.serangga_hidup, 'Tidak Ada');
    assert.strictEqual(bkm.biji_ok, '73.75%');
    assert.strictEqual(bkm.fm, '0.53%');
    assert.strictEqual(bkm.status, 'DITERIMA');

    // Scanner mendeteksi tanggal rusak & plat kosong sambil mengabaikan baris kosong
    const scanRes = scanQcBkmRows([raw, ['AR-BAD', '1', '12', 'bukan-tgl', '', 'SUP', '18 LT', '', '', '', '', '', '', '', '', '', '', '', ...new Array(22).fill('')]], { todayStr: '2026-12-22' });
    assert.strictEqual(scanRes.totalRowsScanned, 2);
    assert.ok(scanRes.issues.some((i) => i.column === 'Tanggal'));
    assert.ok(scanRes.issues.some((i) => i.column === 'No. Kendaraan'));

    // Integrasi getGbbFlow mengisi seluruh field Analisa Kualitas Biji Kopi Mentah
    const gbb = await getGbbFlow(591, 2026, '18LT', '2026-12-21', ['1001'], {}, [{ tanggal_inload: '2026-12-21', shift: 'Shift 1', jenis_kopi: '18LT', no_palet: '1001' }], {
      queryOutboundByUpbmKeys: async () => ({ outboundRows: [{ id_lot: 'LOT-1', id_permintaan: 'REQ-1', tgl_keluar: '21/12/2026', shift_keluar: 'SHIFT 1' }], matchStrategy: 'upbm_key_exact_palet' }),
      queryInboundByLotIds: async () => [{ surat_jalan: 'SJ-1', tgl: '21/12/2026', supplier: 'PT LDC', no_pol: 'BE8624AAU', jenis_kopi: '18LT', total_kg: 28000, status_mutu: '100%', kadar_air: '11.5' }],
      queryQcBkmForDeliveries: async () => bkm,
    });
    assert.strictEqual(gbb.serangga_hidup, 'Tidak Ada');
    assert.strictEqual(gbb.biji_berbau, 'Normal');
    assert.strictEqual(gbb.warna, 'Normal');
    assert.strictEqual(gbb.biji_ok, '73.75%');
    assert.strictEqual(gbb.fm, '0.53%');
    assert.strictEqual(gbb.status, 'DITERIMA');
    assert.strictEqual(gbb.qc_bkm_rows.length, 1);
  });

  test('FIX-21: QC Roasting (Analisa Kualitas Kopi Goreng) tanpa pembulatan, pisah per mesin & silo, upload Jan-Nov carry-forward, dan scanner abaikan lompatan 3 batch', async () => {
    const { truncReal, queryQcRoastingForTrace } = require('../server/services/qcRoastingQueryService');
    const { sanitizeQcRoastingRow } = require('../server/utils/qcRoastingParser');
    const { formatQcTrace } = require('../server/services/qcFormatter');
    const { scanQcRoastingRows } = require('../server/services/scannerQcRoastingEngine');

    // 1. truncReal: TIDAK pernah membulatkan (real truncated, bukan round!)
    assert.strictEqual(truncReal(10 / 3, 3), '3.333');
    assert.strictEqual(truncReal(2 / 3, 3), '0.666'); // BUKAN 0.667!
    assert.strictEqual(truncReal((111.5 + 112.9 + 113.6) / 3, 3), '112.666'); // BUKAN 112.667!
    assert.strictEqual(truncReal(2.5, 3), '2.5');
    assert.strictEqual(truncReal(3.0, 3), '3');

    // 2. sanitizeQcRoastingRow: upload manual Jan-Nov dengan carry-forward baris lanjutan + '√' -> 'OK'
    const ctx = {};
    const r1 = sanitizeQcRoastingRow([null, '15/06/2026', '5', '1', 'C', '1', '√', 'DR 2', '108,5', '110,2', '2,89', '5,63', '2,12', '2,5', '3', '2,5', '2,5', '2,5', '0', 'OK', null, 'Chelvya'], ctx);
    assert.strictEqual(r1[1], '2026-06-15');
    assert.strictEqual(r1[2], 5);
    assert.strictEqual(r1[6], 'OK');
    assert.strictEqual(r1[9], 110.2);
    const r2 = sanitizeQcRoastingRow([null, '', '', '', '', '3', '√', '', '109', '111,8', '3,01', '5,61', '2,10', '2,5', '3', '2,5', '2,5', '2,5', '0', 'OK', null, 'Chelvya'], ctx);
    assert.strictEqual(r2[1], '2026-06-15', 'Tanggal kosong pada baris lanjutan wajib carry-forward');
    assert.strictEqual(r2[2], 5, 'Silo kosong pada baris lanjutan wajib carry-forward');
    assert.strictEqual(r2[3], '1', 'Shift kosong pada baris lanjutan wajib carry-forward');
    assert.strictEqual(r2[5], 3);

    // 3. queryQcRoastingForTrace: pisah per (Mesin, Silo) + H+1 fallback + zero-rounding
    const mockDb = {
      query: async (sql) => {
        if (String(sql).includes('CREATE TABLE')) return [{}];
        if (String(sql).includes('qc_roasting_probat')) {
          return [[
            { id: 1, sheet_row: 10, tgl_iso: '2026-12-01', tanggal: '01/12/2026', silo_degassing: 5, batch: 1, foreign_matter: 'OK', jenis_produk: 'DR 2', colorette_qc: 108.5, kadar_air: 2.8, ph: 5.61, brix: 2.1, cup_test_wangi: 2.5, cup_test_pahit: 3, cup_test_asam: 2.5, cup_test_sepat: 2.5, cup_test_body: 2.5, cup_test_bau_asing: '0', ttd: 'Gufron' },
            { id: 2, sheet_row: 11, tgl_iso: '2026-12-01', tanggal: '01/12/2026', silo_degassing: 5, batch: 3, foreign_matter: 'OK', jenis_produk: 'DR 2', colorette_qc: 109.5, kadar_air: 3.1, ph: 5.62, brix: 2.2, cup_test_wangi: 2.5, cup_test_pahit: 3, cup_test_asam: 2.5, cup_test_sepat: 2.5, cup_test_body: 2.5, cup_test_bau_asing: '0', ttd: 'Gufron' },
          ]];
        }
        return [[
          { id: 3, sheet_row: 40, tgl_iso: '2026-12-02', tanggal: '02/12/2026', silo_degassing: 8, batch: 1, foreign_matter: 'OK', jenis_produk: 'DR 2', colorette_qc: 111.5, kadar_air: 3.0, ph: 5.6, brix: 2.1, cup_test_wangi: 2.5, cup_test_pahit: 3, cup_test_asam: 2.5, cup_test_sepat: 2.5, cup_test_body: 2.5, cup_test_bau_asing: '0', ttd: 'Chelvya' },
          { id: 4, sheet_row: 41, tgl_iso: '2026-12-02', tanggal: '02/12/2026', silo_degassing: 8, batch: 3, foreign_matter: 'OK', jenis_produk: 'DR 2', colorette_qc: 112.9, kadar_air: 3.0, ph: 5.6, brix: 2.1, cup_test_wangi: 2.5, cup_test_pahit: 3, cup_test_asam: 2.5, cup_test_sepat: 2.5, cup_test_body: 2.5, cup_test_bau_asing: '0', ttd: 'Chelvya' },
          { id: 5, sheet_row: 42, tgl_iso: '2026-12-02', tanggal: '02/12/2026', silo_degassing: 8, batch: 6, foreign_matter: 'OK', jenis_produk: 'DR 2', colorette_qc: 113.6, kadar_air: 3.0, ph: 5.6, brix: 2.1, cup_test_wangi: 2.5, cup_test_pahit: 3, cup_test_asam: 2.5, cup_test_sepat: 2.5, cup_test_body: 2.5, cup_test_bau_asing: '0', ttd: 'Chelvya' },
          { id: 6, sheet_row: 43, tgl_iso: '2026-12-02', tanggal: '02/12/2026', silo_degassing: 9, batch: 1, foreign_matter: 'OK', jenis_produk: 'DR 2', colorette_qc: 110, kadar_air: 2.9, ph: 5.7, brix: 2.0, cup_test_wangi: 2.5, cup_test_pahit: 2.5, cup_test_asam: 2.5, cup_test_sepat: 2.5, cup_test_body: 2.5, cup_test_bau_asing: '0', ttd: 'Chelvya' },
        ]];
      },
    };
    const mockRoastingFlow = {
      machine_tables: [
        { table: 'roasting_probat', raw_rows: [{ Tanggal: '01/12/2026', 'Silo Degassing': '5', Batch: '12', 'Mode Goreng': 'DR 2' }] },
        { table: 'roasting_scolari_1', raw_rows: [
          { Tanggal: '01/12/2026', 'Silo Degassing': '8', Batch: '24', 'Mode Goreng': 'DR 2' },
          { Tanggal: '01/12/2026', 'Silo Degassing': '9', Batch: '20', 'Mode Goreng': 'DR 2' },
        ] },
      ],
    };
    const qcRoast = await queryQcRoastingForTrace(mockRoastingFlow, '02/12/2026 10:00', mockDb);
    assert.strictEqual(qcRoast.found, true);
    assert.strictEqual(qcRoast.per_silo.length, 3, 'Harus 3 baris terpisah: PRB S5, SCL 1 S8, SCL 1 S9');
    assert.strictEqual(qcRoast.per_silo[0].machine, 'PRB');
    assert.strictEqual(qcRoast.per_silo[0].silo, 5);
    assert.strictEqual(qcRoast.per_silo[0].warna, '109');
    assert.strictEqual(qcRoast.per_silo[1].machine, 'SCL 1');
    assert.strictEqual(qcRoast.per_silo[1].silo, 8);
    assert.strictEqual(qcRoast.per_silo[1].warna, '112.666', 'Rata-rata SCL 1 S8 tidak boleh dibulatkan menjadi 112.667');
    assert.strictEqual(qcRoast.per_silo[2].silo, 9);
    assert.strictEqual(qcRoast.per_silo[2].warna, '110');

    // 4. formatQcTrace mengisi qc_roast_* terpisah per mesin & silo
    const formatted = formatQcTrace({ roasting: qcRoast });
    assert.strictEqual(formatted.qc_roast_visual_fm, 'OK');
    assert.strictEqual(formatted.qc_roast_warna, 'PRB S5: 109 | SCL 1 S8: 112.666 | SCL 1 S9: 110');
    assert.strictEqual(formatted.qc_roast_pic, 'Gufron, Chelvya');

    // 5. Scanner QC Roasting: abaikan lompatan 3 batch (1, 3, 6, 9, 12) & skip data < 2026-12-01, tetapi tangkap tanggal rusak / silo kosong
    const mkRow = (tgl, silo, batch, warna) => {
      const a = new Array(21).fill('');
      a[0] = 'RST-1'; a[1] = tgl; a[2] = silo; a[3] = '1'; a[4] = 'C'; a[5] = batch;
      a[6] = 'OK'; a[7] = 'DR 2'; a[9] = warna; a[10] = '3.0'; a[11] = '5.6'; a[12] = '2.1';
      return a;
    };
    const scanRes = scanQcRoastingRows([
      mkRow('17/09/2026', '5', '1', '110'),    // < 2026-12-01 -> diabaikan!
      mkRow('03/12/2026', '8', '1', '111'),
      mkRow('03/12/2026', '8', '3', '112'),
      mkRow('03/12/2026', '8', '6', '113'),
      mkRow('03/12/2026', '8', '9', '114'),
      mkRow('03/12/2026', '', '12', '115'),    // Silo kosong -> error!
    ], { todayStr: '2026-12-22', hasKeterangan: false });
    assert.strictEqual(scanRes.totalRowsScanned, 5, 'Baris dummy < 2026-12-01 wajib diabaikan');
    assert.strictEqual(scanRes.issues.length, 1, 'Lompatan 1->3->6->9->12 tidak boleh dianggap error, hanya silo kosong yang error');
    assert.strictEqual(scanRes.issues[0].column, 'Silo Degassing');

    // 6. Auto-deteksi CSV dari nama file (Probat vs Scolari 1 vs Scolari 2) + tanggal DD/MM/YYYY tidak terbalik menjadi MM/DD/YYYY
    const { inspectExcelWorkbook } = require('../server/utils/inspectHelper');
    const csvBuf = Buffer.from(
      'Tgl,Silo Deg.,shift,Sampling oleh,Batch,Foreign Matter,Jenis Produk,COLORETTE 4 (R),COLORETTE 4 (QC),Kadar air,pH,Brix,Wangi,Pahit,Asam,Sepat,Body,Bau Asing,Status,TTD\n' +
      '12/01/2026,8,1,C,1,√,TIC 18,110,"112,5","4,85","6,28","1,18","2,5","2,5",3,"2,5","2,5",0,OK,Chelvya\n'
    );
    const inspS1 = inspectExcelWorkbook(csvBuf, null, null, 'ANALISA ROASTING - jan-nov scolari 1.csv');
    const inspS2 = inspectExcelWorkbook(csvBuf, null, null, 'ANALISA ROASTING - jan-nov scolari 2.csv');
    const inspPrb = inspectExcelWorkbook(csvBuf, null, null, 'ANALISA ROASTING - jan-nov probat.csv');
    assert.strictEqual(inspS1.table, 'qc_roasting_scolari_1');
    assert.strictEqual(inspS2.table, 'qc_roasting_scolari_2');
    assert.strictEqual(inspPrb.table, 'qc_roasting_probat');
    assert.strictEqual(inspS1.sampleRows[0].Tgl, '2026-01-12', 'Tanggal CSV DD/MM/YYYY 12/01/2026 wajib jadi 2026-01-12 (bukan 2026-12-01)');
    assert.strictEqual(inspS1.sampleRows[0]['Foreign Matter'], '√', 'CSV UTF-8 wajib baca simbol √ utuh (bukan mojibake âˆš)');
    assert.strictEqual(inspS1.siblingTables.length, 3, 'QC Roasting wajib menyediakan 3 opsi sibling mesin');

    // 7. Override manual targetTable & auto-deteksi Tower 1/2 dari prefix Batch A/B (tanpa butuh T1/T2 di nama file)
    const inspOverride = inspectExcelWorkbook(csvBuf, null, null, 'export.csv', 'qc_roasting_scolari_2');
    assert.strictEqual(inspOverride.table, 'qc_roasting_scolari_2');
    const qcDryerCsv = Buffer.from(
      'Stamp,Batch,Nomor Box,Produk,Tanggal,Jam,Kadar Air (%),Density (g/L),FM,Vis,Warna,Brix (°brix),pH,Floating Particles,Fluidity,Solubility (s),Cup Test Wangi,Cup Test Pahit,Cup Test Asam,Cup Test Body,Cup Test Sepet,Keterangan,TTD\n' +
      '01/12/2026 08:00,B591/26,1,SIC,01/12/2026,08:00,2.5,250,OK,OK,30,1.2,5.3,0,FF,2.5,2.5,2.5,3,2.5,2.5,-,PIC\n' +
      '01/12/2026 09:00,B592/26,2,SIC,01/12/2026,09:00,2.4,251,OK,OK,30,1.2,5.3,0,FF,2.5,2.5,2.5,3,2.5,2.5,-,PIC\n'
    );
    const inspT2ByBatch = inspectExcelWorkbook(qcDryerCsv, null, null, 'export_generic.csv');
    assert.strictEqual(inspT2ByBatch.table, 'qc_dryer_t2', 'Prefix Batch B591/26 wajib otomatis deteksi Tower 2 walau nama file generik');
  });

});
