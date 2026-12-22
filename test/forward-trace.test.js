const { describe, test, after } = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../server/db');
const { normalizeForwardDate, ForwardTraceQuerySchema } = require('../server/schemas/forwardTraceSchema');
const { normalizeSupplierKey, cleanCoreLotKey, extractPaletNo, detectLotCoffeeAnomalies, getForwardOptions, checkForwardSource } = require('../server/services/forwardLookupService');
const { partitionInboundByOutbound } = require('../server/services/forwardChainHelper');
const { getForwardTrace } = require('../server/services/forwardTraceService');
const { getExtractionFlow } = require('../server/services/extractionService');
const { getRoastingFlow } = require('../server/services/roastingService');
const { getGbbFlow } = require('../server/services/gbbService');

async function isDbReachable() {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

describe('Forward Traceability — Unit Normalization & Guardrails', () => {
  test('FWD-1: normalizeForwardDate menerima ISO, DD/MM/YYYY, dan tanggal Bahasa Indonesia', () => {
    assert.strictEqual(normalizeForwardDate('2026-09-29'), '2026-09-29');
    assert.strictEqual(normalizeForwardDate('29/09/2026'), '2026-09-29');
    assert.strictEqual(normalizeForwardDate('29 September 2026'), '2026-09-29');
    assert.strictEqual(normalizeForwardDate('13 Oktober 2026'), '2026-10-13');
    assert.strictEqual(normalizeForwardDate('invalid-date'), '');
  });

  test('FWD-2: ForwardTraceQuerySchema menolak tanggal kosong/tidak valid dan menormalkan input', () => {
    const ok = ForwardTraceQuerySchema.safeParse({ jenisKopi: '018 BY', tanggalMasuk: '29 September 2026' });
    assert.strictEqual(ok.success, true);
    assert.strictEqual(ok.data.tanggalMasuk, '2026-09-29');

    const bad = ForwardTraceQuerySchema.safeParse({ jenisKopi: '018 BY', tanggalMasuk: 'bukan tanggal' });
    assert.strictEqual(bad.success, false);
  });

  test('FWD-3: cleanCoreLotKey & extractPaletNo menormalkan apostrof dan no_palet null', () => {
    assert.strictEqual(cleanCoreLotKey("SJA 3-G0.LTXX.260128'-12536"), 'G0.LTXX.260128-12536');
    assert.strictEqual(cleanCoreLotKey('SJA 3-G0.LTXX.260128-12536'), 'G0.LTXX.260128-12536');
    assert.strictEqual(extractPaletNo({ no_palet: null, id_lot: 'SJA 3-G0.SBXX.261213-4057' }), '4057');
    assert.strictEqual(extractPaletNo({ no_palet: '9260', id_lot: 'SJA 3-G0.SBXX.261213-9260' }), '9260');
  });

  test('FWD-4: partitionInboundByOutbound memisahkan palet keluar vs sisa di GBB secara akurat', () => {
    const inbound = [
      { id_lot: 'SJA 3-G0.LTXX.260128-1001', no_lot: 'G0.LTXX.260128', no_palet: '1001', berat_netto: 2000 },
      { id_lot: 'SJA 3-G0.LTXX.260128-1002', no_lot: 'G0.LTXX.260128', no_palet: null, berat_netto: 2100 },
      { id_lot: 'SJA 3-G0.LTXX.260128-1003', no_lot: 'G0.LTXX.260128', no_palet: '1003', berat_netto: 2050 },
    ];
    const outbound = [
      { id_lot: "SJA 3-G0.LTXX.260128'-1001", no_palet: '1001', kg_keluar: 1995 },
      { id_lot: 'SJA 3-G0.LTXX.260128-1002', no_palet: '1002', kg_keluar: 2090 },
    ];
    const { matchedInbound, remainingInbound } = partitionInboundByOutbound(inbound, outbound);
    assert.strictEqual(matchedInbound.length, 2);
    assert.strictEqual(remainingInbound.length, 1);
    assert.strictEqual(remainingInbound[0].no_palet, '1003');
  });

  test('FWD-4b: normalizeSupplierKey menggabung , PT tetapi memisahkan LDC vs LOUIS DREYFUS, & deteksi anomali no_lot', () => {
    assert.strictEqual(normalizeSupplierKey('BUMI NUSANTARA SEHAT'), normalizeSupplierKey('BUMI NUSANTARA SEHAT, PT'));
    assert.notStrictEqual(normalizeSupplierKey('LDC TRADING INDONESIA, PT'), normalizeSupplierKey('LOUIS DREYFUS COMPANY'));

    const anomalies = detectLotCoffeeAnomalies([
      { no_lot: 'G0.SBXX.260820', jenis_kopi: '18LT' },
      { no_lot: 'G0.SBXX.260820', jenis_kopi: '18LT' },
      { no_lot: 'G0.LTXX.260820', jenis_kopi: '18LT' },
    ], '18LT');
    assert.strictEqual(anomalies.length, 1);
    assert.strictEqual(anomalies[0].count, 2);
    assert.strictEqual(anomalies[0].lotCode, 'SB');
  });
});

describe('Forward Traceability — Live MySQL Parity vs Backward', () => {
  after(async () => {
    await pool.end().catch(() => {});
  });

  test('FWD-5: Anti-halusinasi saat data tidak ada (018 BY @ 2026-09-29) & saat masih di GBB (18SB @ 2026-12-13)', async (t) => {
    if (!(await isDbReachable())) return t.skip('MySQL offline');
    const notFound = await getForwardTrace({ jenisKopi: '018 BY', tanggalMasuk: '2026-09-29' });
    assert.strictEqual(notFound.found, false);
    assert.strictEqual(notFound.status, 'NOT_FOUND');
    assert.strictEqual(notFound.affected_batches.length, 0);

    const opts = await getForwardOptions({ tahun: 2026, jenisKopi: '018 BY' });
    assert.ok(Array.isArray(opts.years));
    const chk = await checkForwardSource({ jenisKopi: '18SB', tanggalMasuk: '2026-12-13' });
    if (chk.exists && chk.outboundPalets === 0) {
      const inGbb = await getForwardTrace({ jenisKopi: '18SB', tanggalMasuk: '2026-12-13' });
      assert.strictEqual(inGbb.found, true);
      assert.strictEqual(inGbb.status, 'STILL_IN_GBB');
      assert.strictEqual(inGbb.affected_batches.length, 0);
      assert.strictEqual(inGbb.reconciliation.gbb_sisa_palets, chk.totalPalets);
    }
  });

  test('FWD-7: Exact Palet Parity & Anti-Wrong-Coffee pada 18BY @ 2026-05-09 (A357-A360/26, tanpa A356/A361)', async (t) => {
    if (!(await isDbReachable())) return t.skip('MySQL offline');
    const chk = await checkForwardSource({ jenisKopi: '018 BY', tanggalMasuk: '2026-05-09' });
    if (!chk.exists) return t.skip('Dataset 18BY 2026-05-09 tidak ada di DB lokal');

    const fwd = await getForwardTrace({ jenisKopi: '018 BY', tanggalMasuk: '2026-05-09' });
    assert.strictEqual(fwd.found, true);
    assert.strictEqual(fwd.status, 'TRACED_TO_FG');
    assert.strictEqual(fwd.source.total_palets, 18);
    assert.strictEqual(fwd.source.remaining_palets, 0);
    assert.strictEqual(fwd.upbm.totalRows, 18);
    assert.deepStrictEqual(fwd.upbm.silo_cells, [4, 5, 6, 7, 8]);

    const batchCodes = fwd.affected_batches.map((b) => b.noBatchFull).sort();
    for (const expectedBatch of ['A357/26', 'A358/26', 'A359/26', 'A360/26']) {
      assert.ok(batchCodes.includes(expectedBatch), `${expectedBatch} harus masuk hasil Forward`);
    }
    assert.ok(!batchCodes.includes('A356/26'), 'A356/26 (tetangga sebelum) tidak boleh masuk');
    assert.ok(!batchCodes.includes('A361/26'), 'A361/26 (tetangga sesudah) tidak boleh masuk');
    assert.ok(fwd.reconciliation.total_shipped_box > 0, 'Batch A357-A360/26 harus terbaca terkirim di FGW');
  });

  test('FWD-6: Round-Trip Parity Forward <-> Backward pada 19VO @ 2026-01-21 (SJ BMOU1219320)', async (t) => {
    if (!(await isDbReachable())) return t.skip('MySQL offline');
    const chk = await checkForwardSource({ jenisKopi: '019 VO', tanggalMasuk: '2026-01-21', suratJalan: 'BMOU1219320' });
    if (!chk.exists) return t.skip('Dataset 19VO 2026-01-21 tidak ada di DB lokal');

    const fwd = await getForwardTrace({ jenisKopi: '019 VO', tanggalMasuk: '2026-01-21', suratJalan: 'BMOU1219320' });
    assert.strictEqual(fwd.found, true);
    assert.strictEqual(fwd.status, 'TRACED_TO_FG');
    const primary = fwd.affected_batches.filter((b) => b.generation === 1);
    assert.ok(primary.length > 0, 'Harus menemukan minimal 1 batch primer');

    // Verifikasi setiap batch primer benar-benar kembali ke 19VO 21/01/2026 BMOU1219320 di mesin Backward
    for (const b of primary) {
      const ext = await getExtractionFlow(b.batch, b.tahun, b.tower);
      const roast = await getRoastingFlow(ext.siloNumbers, ext.extractionStartStr, null, b.total_output_kg, b.batch, {
        tower: b.tower,
        extractionEndStr: ext.extractionEndStr,
      });
      const gbb = await getGbbFlow(b.batch, b.tahun, roast.roasting?.jenis_biji_mentah, ext.extractionStartStr, roast.upbm?.palets, roast.upbm?.paletShiftMap, roast.upbm?.raw_rows);
      assert.ok(gbb && Array.isArray(gbb.deliveries), `Batch ${b.noBatchFull} wajib punya GBB pada Backward`);
      const hasSource = gbb.deliveries.some((d) => d.tgl === '21/01/2026' && d.surat_jalan === 'BMOU1219320');
      assert.strictEqual(hasSource, true, `Batch ${b.noBatchFull} harus sinkron kembali ke BMOU1219320 di Backward`);
    }
  });
});
