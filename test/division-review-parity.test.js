const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { units, evidence } = require('../server/review/evidence');

const ctx380 = { batch: '380', tahun: 2026, tower: '1' };

test('evidence parity: prod_evap pakai REGEXP sub-batch & filter varchar Tanggal seperti evaporationService', async () => {
  const unit = units.find((u) => u.id === 'flow5_produksi');
  const seen = [];
  const conn = {
    async query(sql, params) {
      seen.push({ sql, params });
      if (sql.includes('evaporation_tower_1')) {
        return [[{ id: 4476, Batch: '380' }, { id: 4478, Batch: '380A' }, { id: 4479, Batch: '380B' }]];
      }
      return [[]];
    },
  };
  const rows = await evidence(conn, unit, ctx380, {});
  assert.equal(rows.length, 3);
  const evapCall = seen.find((c) => c.sql.includes('evaporation_tower_1'));
  assert.ok(evapCall.sql.includes("TRIM(Batch) REGEXP CONCAT('^0*'"));
  assert.ok(evapCall.sql.includes("Tanggal LIKE CONCAT(?, '%')"));
});

test('evidence parity: qc_packing (non-VF2 + mesh) vs qc_dryer (hanya VF2 + feed tank) terpisah', async () => {
  const dryerRows = [
    { id: 1, Batch: 'A380/26', 'Nomor Box': '1', Tanggal: '09/03/2026' },
    { id: 2, Batch: 'A380/26', 'Nomor Box': 'VF2', Tanggal: '09/03/2026' },
  ];
  const conn = {
    async query(sql) {
      if (sql.includes('qc_dryer_t1') && sql.includes('IN (')) return [dryerRows];
      if (sql.includes('qc_mesh_t1') && sql.includes('IN (')) return [[{ id: 10, Batch: 'A380/26', Tanggal: '2026-03-09' }]];
      if (sql.includes('qc_feed_tank_t1') && sql.includes('LIKE')) return [[{ id: 20, Batch: 'A380/26 A', Tanggal: '' }]];
      return [[]];
    },
  };

  const qcPack = await evidence(conn, units.find((u) => u.id === 'flow2_qc'), ctx380, {});
  const qcDryer = await evidence(conn, units.find((u) => u.id === 'flow4_qc'), ctx380, {});

  assert.deepEqual(qcPack.map((r) => [r._sumber, r.id]), [['qc_dryer_t1', 1], ['qc_mesh_t1', 10]]);
  assert.deepEqual(qcDryer.map((r) => [r._sumber, r.id]), [['qc_dryer_t1', 2], ['qc_feed_tank_t1', 20]]);
});

test('evidence parity: PA CIP terisolasi per peralatan & stage (Evap+FT vs Extraction)', async () => {
  const cipRows = [
    { id: 101, Peralatan: 'Evap K1', 'Tanggal & Waktu': '2026-03-07 08:00:00', Stamp: '2026-03-07 08:00:00' },
    { id: 102, Peralatan: 'Final Tank 1', 'Tanggal & Waktu': '2026-03-07 09:00:00', Stamp: '2026-03-07 09:00:00', 'pH Lab': '7.0' },
    { id: 103, Peralatan: 'Tangki Draw off C01 Hydrolis', 'Tanggal & Waktu': '2026-03-07 10:00:00', Stamp: '2026-03-07 10:00:00' },
    { id: 104, Peralatan: 'Selang Biru Ekstraksi', 'Tanggal & Waktu': '2026-03-07 11:00:00', Stamp: '2026-03-07 11:00:00' },
  ];
  const conn = {
    async query(sql) {
      if (sql.includes('extraction_tower_1')) return [[{ id: 1, Tanggal: '2026-03-07', 'Start Extraction': '12:00' }]];
      if (sql.includes('pa_cip_t1')) return [cipRows];
      return [[]];
    },
  };

  const evapPa = await evidence(conn, units.find((u) => u.id === 'flow5_pa'), ctx380, {});
  const extPa = await evidence(conn, units.find((u) => u.id === 'flow6_pa'), ctx380, {});

  assert.deepEqual(evapPa.map((r) => r.id), [101, 102]);
  assert.deepEqual(extPa.map((r) => r.id), [103]);
});

test('semua modul server/review tetap <= 200 baris sesuai aturan SJA-PRAS', () => {
  const dir = path.join(__dirname, '..', 'server', 'review');
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const lines = fs.readFileSync(path.join(dir, name), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 200, `${name} (${lines} baris) melebihi batas 200 baris`);
  }
});
