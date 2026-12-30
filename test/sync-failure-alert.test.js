const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  recordSyncResults,
  listSyncFailures,
  dismissSyncFailure,
  buildFailedPaResults,
  buildFailedQcRoastingResults,
} = require('../server/services/syncFailureService');

function makeMockPool() {
  const store = new Map();
  return {
    store,
    async query(sql, params = []) {
      const s = String(sql).trim();
      if (/^CREATE TABLE/i.test(s)) return [{}];
      if (/^INSERT INTO sync_table_failures/i.test(s)) {
        const [tbl, label, division, tower, error_message, trigger_source] = params;
        const prev = store.get(tbl);
        store.set(tbl, {
          table_name: tbl,
          label,
          division,
          tower,
          error_message,
          trigger_source,
          fail_count: prev ? prev.fail_count + 1 : 1,
          failed_at: new Date().toISOString(),
        });
        return [{ affectedRows: 1 }];
      }
      if (/^DELETE FROM sync_table_failures/i.test(s)) {
        const existed = store.delete(params[0]);
        return [{ affectedRows: existed ? 1 : 0 }];
      }
      if (/^SELECT .* FROM sync_table_failures/i.test(s)) {
        let rows = Array.from(store.values());
        if (s.includes('WHERE division = ?')) {
          rows = rows.filter((r) => r.division === params[0]);
        }
        return [rows];
      }
      return [[]];
    },
  };
}

describe('Sync Failure Notification Service', () => {
  test('SYNC-FAIL-1: mencatat tabel gagal, menaikkan fail_count, dan otomatis menghapus saat tabel berhasil ditarik', async () => {
    const mockPool = makeMockPool();
    await recordSyncResults([
      { table: 'pa_fwt_t1', label: 'PA FWT T1', pic: 'PA', tower: 'Tower 1', success: false, message: 'read ECONNRESET' },
      { table: 'gbb_penerimaan', label: 'Penerimaan Kopi Mentah', pic: 'RMW', success: false, message: 'Data too long' },
      { table: 'dryer_tower_1', label: 'Dryer T1', pic: 'Produksi', success: true, message: 'OK' },
    ], { triggerSource: 'daily_catchup' }, mockPool);

    let all = await listSyncFailures({ role: 'admin' }, mockPool);
    assert.equal(all.length, 2);
    assert.equal(all.find((r) => r.table_name === 'pa_fwt_t1').fail_count, 1);

    // Gagal kedua kali -> fail_count jadi 2; gbb_penerimaan sukses -> otomatis terhapus
    await recordSyncResults([
      { table: 'pa_fwt_t1', label: 'PA FWT T1', pic: 'PA', success: false, message: 'ETIMEDOUT' },
      { table: 'gbb_penerimaan', label: 'Penerimaan Kopi Mentah', pic: 'RMW', success: true, message: 'OK' },
    ], { triggerSource: 'manual' }, mockPool);

    all = await listSyncFailures({ role: 'admin' }, mockPool);
    assert.equal(all.length, 1);
    assert.equal(all[0].table_name, 'pa_fwt_t1');
    assert.equal(all[0].fail_count, 2);
    assert.equal(all[0].error_message, 'ETIMEDOUT');
  });

  test('SYNC-FAIL-2: RBAC membatasi daftar gagal sesuai role divisi & dismiss bekerja', async () => {
    const mockPool = makeMockPool();
    await recordSyncResults([
      { table: 'pa_cip_t1', pic: 'PA', success: false, message: 'Err PA' },
      { table: 'gbb_penerimaan', pic: 'RMW', success: false, message: 'Err RMW' },
    ], {}, mockPool);

    assert.equal((await listSyncFailures({ role: 'admin' }, mockPool)).length, 2);
    assert.equal((await listSyncFailures({ role: 'produksi', jobLevel: 'manager' }, mockPool)).length, 2);
    assert.equal((await listSyncFailures({ role: 'pa' }, mockPool)).length, 1);
    assert.equal((await listSyncFailures({ role: 'rmw' }, mockPool)).length, 1);
    assert.equal((await listSyncFailures({ role: 'qc' }, mockPool)).length, 0);

    const dismissed = await dismissSyncFailure('pa_cip_t1', mockPool);
    assert.equal(dismissed, true);
    assert.equal((await listSyncFailures({ role: 'admin' }, mockPool)).length, 1);
  });

  test('SYNC-FAIL-3: helper PA & QC Roasting membangun daftar tabel gagal lengkap + modularitas <= 200 baris', () => {
    const paAll = buildFailedPaResults('all', new Error('ECONNRESET'));
    assert.equal(paAll.length, 8);
    assert.ok(paAll.every((r) => r.success === false && r.pic === 'PA'));

    const qcRoast = buildFailedQcRoastingResults(new Error('HTTP 503'));
    assert.equal(qcRoast.length, 3);
    assert.ok(qcRoast.every((r) => r.success === false && r.pic === 'QC'));

    for (const rel of [
      'server/services/syncFailureService.js',
      'server/services/googleSheetService.js',
      'server/services/dailyAutoSyncScheduler.js',
      'server/routes/gsheet.js',
      'public/js/syncAlertModule.js',
    ]) {
      const lines = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').split(/\r?\n/).length;
      assert.ok(lines <= 200, `${rel} (${lines} baris) melebihi batas 200 baris`);
    }
  });
});
