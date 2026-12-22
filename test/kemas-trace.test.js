const { describe, test, after } = require('node:test');
const assert = require('node:assert');
const pool = require('../server/db');
const { getPackingFlow } = require('../server/services/packingService');
const {
  getKemasTraceFlow, splitLots, normFgwLot, expandLotQueryVariants, pickRowsByExactLots,
} = require('../server/services/kemasTraceService');

async function isDbPopulated() {
  try {
    const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM pemakaian_kemasan_t2 WHERE tanggal >= "2026-01-01"');
    return Number(r?.n || 0) > 0;
  } catch {
    return false;
  }
}

describe('Incoming Bahan Kemas — Normalisasi Lot & Anti-Kontaminasi H-1', () => {
  test('KEMAS-1: splitLots menormalkan spasi, pemisah minus T2, tanda kurung, & 6-digit plastik T2', () => {
    assert.deepStrictEqual(splitLots('S 4826  C6E', 'karton'), ['S4826C6E']);
    assert.deepStrictEqual(splitLots('S4726A1C - S 4826 A4C', 'karton'), ['S4726A1C', 'S4826A4C']);
    assert.deepStrictEqual(splitLots('S4925C5E + S5125C2E (150) + S5225B6E (450)', 'karton'), ['S4925C5E', 'S5125C2E', 'S5225B6E']);
    assert.deepStrictEqual(splitLots('121126 - 131126', 'plastik'), ['12.11.26', '13.11.26']);
    assert.deepStrictEqual(splitLots('12.11.26 + 13.11.26', 'plastik'), ['12.11.26', '13.11.26']);
  });

  test('KEMAS-2: normFgwLot & expandLotQueryVariants memulihkan tanggal ISO tertukar Excel pada Plastik', () => {
    assert.strictEqual(normFgwLot('2026-06-11', true, '2026-11-10'), '06.11.26');
    assert.strictEqual(normFgwLot('2026-05-11', true, '2026-11-10'), '05.11.26');
    assert.strictEqual(normFgwLot('131126', true, '2026-12-01'), '13.11.26');
    assert.strictEqual(normFgwLot('S 4826 C6E', false, '2026-12-01'), 'S4826C6E');

    const vars = expandLotQueryVariants(['06.11.26'], true);
    assert.ok(vars.includes('06.11.26'));
    assert.ok(vars.includes('061126'));
    assert.ok(vars.includes('2026-11-06'));
    assert.ok(vars.includes('2026-06-11'));
  });

  test('KEMAS-3: pickRowsByExactLots menolak lot asing di jendela H-1 dan tidak menebak saat lot kosong', () => {
    const incRows = [
      { id: 1, nama_barang: 'Plastik', no_batch: '99.99.26', tanggal_keluar: '2026-11-28', tgl_kedatangan: '2026-11-20' },
      { id: 2, nama_barang: 'Plastik', no_batch: '2026-06-11', tanggal_keluar: '2026-11-20', tgl_kedatangan: '2026-11-10' },
      { id: 3, nama_barang: 'Plastik', no_batch: '2026-06-11', tanggal_keluar: '2026-12-05', tgl_kedatangan: '2026-11-10' },
    ];
    // Lot kosong -> wajib [] (anti-halusinasi)
    assert.deepStrictEqual(pickRowsByExactLots(incRows, /plastik/i, true, [], '2026-11-27', '2026-11-28'), []);
    // Lot tidak ada di FGW -> wajib [] (tidak mengambil lot 99.99.26 yg keluar hari yg sama)
    assert.deepStrictEqual(pickRowsByExactLots(incRows, /plastik/i, true, ['01.01.26'], '2026-11-27', '2026-11-28'), []);
    // Lot 06.11.26 -> cocok ke id=2 (keluar 2026-11-20 <= maxDate, tolak id=3 yg keluar 2026-12-05 > maxDate)
    const picked = pickRowsByExactLots(incRows, /plastik/i, true, ['06.11.26'], '2026-11-27', '2026-11-28');
    assert.strictEqual(picked.length, 1);
    assert.strictEqual(picked[0].id, 2);
  });
});

describe('Incoming Bahan Kemas — Live MySQL Verification (T1 & T2)', () => {
  after(async () => { await pool.end().catch(() => {}); });

  test('KEMAS-4: Batch Tower 1 & Tower 2 nyata terhubung akurat ke FGW tanpa lot asing', async (t) => {
    if (!(await isDbPopulated())) return t.skip('Dataset pemakaian_kemasan tidak tersedia di DB uji kosong');

    // Uji 1 batch Tower 1 & 1 batch Tower 2 terbaru di Nov-Des 2026
    const [[b1]] = await pool.query('SELECT batch FROM packing_tower_1 WHERE tanggal >= "2026-11-15" ORDER BY tanggal DESC LIMIT 1');
    const [[b2]] = await pool.query('SELECT batch FROM packing_tower_2 WHERE tanggal >= "2026-11-15" ORDER BY tanggal DESC LIMIT 1');
    assert.ok(b1 && b2, 'Batch sampel T1 & T2 harus ada');

    for (const [tower, batchNum] of [['1', b1.batch], ['2', b2.batch]]) {
      const pack = await getPackingFlow(batchNum, 2026, tower);
      const { fgw } = await getKemasTraceFlow(tower, pack);
      assert.ok(fgw, `Tower ${tower} batch ${batchNum} harus menemukan data FGW Kemas`);
      assert.ok(fgw.karton_tgl_kedatangan || fgw.plastik_tgl_kedatangan, `Tower ${tower} harus cocok eksak ke FGW (ada tgl kedatangan)`);
      // Pastikan setiap raw_row FGW benar-benar berasal dari lot di pemakaian_rows (0% lot asing)
      const usedK = new Set(fgw.pemakaian_rows.flatMap((r) => splitLots(r.batch_karton, 'karton')));
      const usedP = new Set(fgw.pemakaian_rows.flatMap((r) => splitLots(r.batch_plastik, 'plastik')));
      for (const r of fgw.raw_rows) {
        const isP = /plastik/i.test(r.nama_barang || '');
        const key = normFgwLot(r.no_batch, isP, r.tgl_kedatangan || r.tanggal_keluar);
        assert.ok((isP ? usedP : usedK).has(key), `Lot FGW ${key} harus ada di pemakaian_kemasan_t${tower} (0% kontaminasi)`);
      }
    }
  });
});
