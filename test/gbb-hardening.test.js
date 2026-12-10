const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const {
  excelDateToISO,
  excelTimeToHHMMSS,
  parseGbbInboundRows,
  parseGbbOutboundRows,
} = require('../server/services/gbbDataParser');

describe('GBB Hardening — Header Mapping, Time Parser & Anti-Halusinasi', () => {
  test('GBB-1: excelTimeToHHMMSS mengonversi pecahan waktu Excel dan teks jam dengan benar', () => {
    assert.strictEqual(excelTimeToHHMMSS(0.6847222222222222), '16:26:00');
    assert.strictEqual(excelTimeToHHMMSS(0.3125), '07:30:00');
    assert.strictEqual(excelTimeToHHMMSS('8:05'), '08:05:00');
    assert.strictEqual(excelTimeToHHMMSS('14.45.10'), '14:45:10');
    assert.strictEqual(excelTimeToHHMMSS('#REF!'), null);
    assert.strictEqual(excelTimeToHHMMSS(''), null);
  });

  test('GBB-2: excelDateToISO menolak formula error dan mendukung serial Excel / ISO / DD-MM-YYYY', () => {
    assert.strictEqual(excelDateToISO(45796), '2025-05-19');
    assert.strictEqual(excelDateToISO('2026-08-15T00:00:00Z'), '2026-08-15');
    assert.strictEqual(excelDateToISO('19/05/2025'), '2025-05-19');
    assert.strictEqual(excelDateToISO('#VALUE!'), null);
  });

  test('GBB-3: parseGbbInboundRows membaca berdasarkan nama Header meski urutan kolom digeser & tidak hardcode 100%', () => {
    const rows = [
      ['SURAT_JALAN', 'ID_LOT', 'TANGGAL_MASUK', 'JENIS_KOPI', 'NO_PALET', 'BERAT_PALLET_KOSONG', 'BERAT NETTO (Kg)', 'STATUS_MUTU', 'KETERANGAN', 'PIC_RMW'],
      ['SJ-001', 'G137-LOT1-P01', 45796, '18SK', 'P01', 97.5, '2429,5', '', 'Aman', 'Budi'],
      ['SJ-002', 'G137-LOT2-P02', 45796, '18SB', 'P02', '#REF!', 1500, '100%', '#N/A', ''],
    ];
    const { validRows, sheetNums } = parseGbbInboundRows(rows);
    assert.strictEqual(validRows.length, 2);
    assert.deepStrictEqual(sheetNums, [2, 3]);

    // Row 1: status_mutu kosong harus tetap null (bukan hardcode '100%')
    assert.strictEqual(validRows[0][0], 'G137-LOT1-P01');
    assert.strictEqual(validRows[0][1], '2025-05-19');
    assert.strictEqual(validRows[0][5], '18SK');
    assert.strictEqual(validRows[0][9], 'P01');
    assert.strictEqual(validRows[0][10], 97.5);
    assert.strictEqual(validRows[0][13], 2429.5);
    assert.strictEqual(validRows[0][15], 'SJ-001');
    assert.strictEqual(validRows[0][16], null);
    assert.strictEqual(validRows[0][17], 'Aman');
    assert.strictEqual(validRows[0][18], 'Budi');

    // Row 2: formula error #REF! & #N/A dibersihkan menjadi null
    assert.strictEqual(validRows[1][10], null);
    assert.strictEqual(validRows[1][16], '100%');
    assert.strictEqual(validRows[1][17], null);
  });

  test('GBB-4: parseGbbOutboundRows memetakan semua kolom baru dan menormalkan JAM_KELUAR', () => {
    const rows = [
      ['ID_KELUAR', 'ID_PERMINTAAN', 'TANGGAL_KELUAR', 'JAM_KELUAR', 'SHIFT_KELUAR', 'ID_LOT', 'ID_LOKASI', 'NO_PALET', 'JENIS_KOPI', 'KARUNG_KELUAR', 'KG_KELUAR', 'STATUS_FIFO', 'TUJUAN', 'KOMPOSISI'],
      ['OUT-01', 'REQ-01', 46183, 0.6847222222222222, 'Shift 1', 'G137-LOT1-P01', 'SJA3-02C', '28815', '19VP', 35, 2700, 'FIFO', 'UPBM', 'Blend A'],
    ];
    const { validRows, sheetNums } = parseGbbOutboundRows(rows);
    assert.strictEqual(validRows.length, 1);
    assert.deepStrictEqual(sheetNums, [2]);
    assert.strictEqual(validRows[0][0], 'OUT-01');
    assert.strictEqual(validRows[0][3], '16:26:00');
    assert.strictEqual(validRows[0][5], 'G137-LOT1-P01');
    assert.strictEqual(validRows[0][6], 'SJA3-02C');
    assert.strictEqual(validRows[0][9], 35);
    assert.strictEqual(validRows[0][10], 2700);
    assert.strictEqual(validRows[0][11], 'FIFO');
    assert.strictEqual(validRows[0][12], 'UPBM');
    assert.strictEqual(validRows[0][13], 'Blend A');
  });
});
