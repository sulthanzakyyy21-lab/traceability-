const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const pool = require('../server/db');
const { assertIsolatedTestDb } = require('./helpers/testDbGuard');
const { migrateFgwDistribusiTable } = require('../server/db/migrations/createFgwDistribusiTable');
const { validateSpreadsheetUpload, validateCsvBuffer } = require('../server/utils/excelMagic');
const { excelValueToString } = require('../server/utils/excelDateHelper');
const { sanitizeFgwDistribusiRow } = require('../server/utils/distribusiImportHelper');
const { getDistribusiFlow } = require('../server/services/distribusiService');
const { inspectExcelWorkbook, bulkInsertExcelData } = require('../server/services/excelService');
const { TABLE_COLUMNS_MAP } = require('../server/tableConfig');

const CSV_HEADERS = [
  'ASAL BARANG', 'TANGGAL PRODUKSI', 'NAMA BARANG', 'STATUS', 'KODE BO', 'BATCH',
  'PALLET', 'LOKASI', 'JUMLAH IN (BOX)', 'BERAT IN (KG)', 'START_NO', ' - ', 'END_NO',
  'no KARTON BARU', 'NO. URUT', 'PLAN KIRIM', 'plan_1', 'plan_2', 'plan_3', 'DIALOKASI UNTUK',
  'INFO PERUBAHAN', 'Batch Rework', 'TANGGAL KELUAR', 'NO POL', 'NO CONTAINER',
  'NAMA TRANSPORTER', 'NO. SJ', 'NO PO', 'TUJUAN', 'JUMLAH OUT (BOX)', 'BERAT OUT (KG)',
  'STOCK', 'BULAN PRODUKSI', 'TAHUN PRODUKSI', 'BULAN KELUAR', 'TAHUN KELUAR',
  'TANGGAL BEST BEFORE', 'PENYEBARAN', 'Keterangan', 'Sisa Box',
  'month_to_best_before', 'wo', 'palet_awal', 'rak', 'rak2', 'rework_flag',
  'opname', 'bo', 'rework_status', 'wo_2021', 'ddd', 'open_no'
];
const CSV_HEADER_LINE = CSV_HEADERS.join(';');

function makeCsvRow(fields) {
  return CSV_HEADERS.map((h) => (fields[h] !== undefined && fields[h] !== null ? String(fields[h]) : '')).join(';');
}

describe('Flow 1 Distribusi (FGW) & Upload CSV Verification', () => {
  before(async () => {
    assertIsolatedTestDb();
    await migrateFgwDistribusiTable();
  });

  after(async () => {
    try { await pool.end(); } catch {}
  });

  test('DIST-1: Validasi CSV Aman vs Polyglot & Parsing Tanggal d-MMM-yy', () => {
    const validCsv = Buffer.from(`\uFEFF${CSV_HEADER_LINE}\nPACKING 1;29-Aug-26;SIC 18 T;OK;;A370/26;066;G.3E;15;450\n`, 'utf8');
    assert.strictEqual(validateSpreadsheetUpload(validCsv, 'distribusi.csv'), true);

    const phpPolyglot = Buffer.from('<?php echo "evil"; ?>', 'utf8');
    assert.strictEqual(validateSpreadsheetUpload(phpPolyglot, 'distribusi.csv'), false);
    assert.strictEqual(validateCsvBuffer(Buffer.from([0x50, 0x4b, 0x03, 0x04])), false);

    assert.strictEqual(excelValueToString('29-Aug-26'), '2026-08-29');
    assert.strictEqual(excelValueToString('3-Nov-26'), '2026-11-03');
    assert.strictEqual(excelValueToString('2-Jan-25'), '2025-01-02');
  });

  test('DIST-2: Auto-detect inspectExcelWorkbook & Sanitasi Baris CSV fgw_distribusi', () => {
    const csvRows = [
      '1;2;3',
      ';OPER GUDANG;',
      CSV_HEADER_LINE,
      'PACKING 1;29-Aug-26;SIC 18 T;OK;;A370/26;066;G.3E;15;450;126;-;140;126-140;100;;;;;;;-;-;;;;;;0;0;ADA;8;2026;-;-;27-Aug-28;SJA 3;;15',
      'PACKING 1;29-Aug-26;SIC 18 T;OK;;A370/26;K367;G.2M;10;300;041;-;050;041-050;101;;;;;;;3-Nov-26;W 9931 PB;;SJA 3;FGW/26/XI/005;;SJA 1;10;300;HABIS;8;2026;11;2026;27-Aug-28;SJA 3;;0',
    ].join('\n');
    const res = inspectExcelWorkbook(Buffer.from(csvRows, 'utf8'), null, null);
    assert.strictEqual(res.detected, true);
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.table, 'fgw_distribusi');
    assert.strictEqual(res.matchPercentage, 100);
    assert.strictEqual(res.totalRows, 2);

    const rawTemplateRow = new Array(TABLE_COLUMNS_MAP.fgw_distribusi.length).fill(null);
    rawTemplateRow[0] = 'PACKING 1';
    rawTemplateRow[1] = '29-Aug-26';
    rawTemplateRow[5] = 'a370/26';
    rawTemplateRow[8] = '15';
    rawTemplateRow[15] = '-';
    rawTemplateRow[24] = 'ADA';
    rawTemplateRow[27] = '-';
    rawTemplateRow[28] = '-';
    const cleaned = sanitizeFgwDistribusiRow(rawTemplateRow);
    assert.strictEqual(cleaned[1], '2026-08-29');
    assert.strictEqual(cleaned[5], 'A370/26');
    assert.strictEqual(cleaned[15], null);
    assert.strictEqual(cleaned[27], null);
    assert.strictEqual(cleaned[28], null);
  });

  test('DIST-3: Impor CSV ke DB & Logika ALL ADA, Multi-SJ HABIS, Campuran (ADA+HABIS), dan Pemisahan BO/PRODUKSI', async () => {
    const csvLines = [
      '1;2;3',
      ';OPER GUDANG;',
      CSV_HEADER_LINE,
      // 1) A395/26 -> ALL ADA (belum dikirim)
      makeCsvRow({ 'ASAL BARANG': 'PACKING 1', 'TANGGAL PRODUKSI': '15-Sep-26', 'NAMA BARANG': 'SIC 18 T', STATUS: 'OK', BATCH: 'A395/26', PALLET: 'K101', LOKASI: 'G.1A', 'JUMLAH IN (BOX)': 15, 'BERAT IN (KG)': 450, 'NO. URUT': 1, 'TANGGAL KELUAR': '-', 'JUMLAH OUT (BOX)': 0, 'BERAT OUT (KG)': 0, STOCK: 'ADA', 'BULAN PRODUKSI': 9, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': '-', 'TAHUN KELUAR': '-', PENYEBARAN: 'SJA 3', 'Sisa Box': 15 }),
      makeCsvRow({ 'ASAL BARANG': 'PACKING 1', 'TANGGAL PRODUKSI': '15-Sep-26', 'NAMA BARANG': 'SIC 18 T', STATUS: 'OK', BATCH: 'A395/26', PALLET: 'K102', LOKASI: 'G.1B', 'JUMLAH IN (BOX)': 10, 'BERAT IN (KG)': 300, 'NO. URUT': 2, 'TANGGAL KELUAR': '-', 'JUMLAH OUT (BOX)': 0, 'BERAT OUT (KG)': 0, STOCK: 'ADA', 'BULAN PRODUKSI': 9, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': '-', 'TAHUN KELUAR': '-', PENYEBARAN: 'SJA 3', 'Sisa Box': 10 }),
      // 2) A370/26 -> ALL HABIS multi-SJ & multi-truk
      makeCsvRow({ 'ASAL BARANG': 'PACKING 1', 'TANGGAL PRODUKSI': '29-Aug-26', 'NAMA BARANG': 'SIC 18 T', STATUS: 'OK', BATCH: 'A370/26', PALLET: 'K367', LOKASI: 'G.2M', 'JUMLAH IN (BOX)': 10, 'BERAT IN (KG)': 300, 'NO. URUT': 3, 'TANGGAL KELUAR': '3-Nov-26', 'NO POL': 'W 9931 PB', 'NO. SJ': 'FGW/26/XI/005', TUJUAN: 'SJA 1', 'JUMLAH OUT (BOX)': 10, 'BERAT OUT (KG)': 300, STOCK: 'HABIS', 'BULAN PRODUKSI': 8, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': 11, 'TAHUN KELUAR': 2026, PENYEBARAN: 'SJA 3', 'Sisa Box': 0 }),
      makeCsvRow({ 'ASAL BARANG': 'PACKING 1', 'TANGGAL PRODUKSI': '29-Aug-26', 'NAMA BARANG': 'SIC 18 T', STATUS: 'OK', BATCH: 'A370/26', PALLET: '237', LOKASI: 'H.1A', 'JUMLAH IN (BOX)': 15, 'BERAT IN (KG)': 450, 'NO. URUT': 4, 'TANGGAL KELUAR': '26-Oct-26', 'NO POL': 'W 8462 PS', 'NO. SJ': 'FGW/26/X/075', TUJUAN: 'SJA 1', 'JUMLAH OUT (BOX)': 15, 'BERAT OUT (KG)': 450, STOCK: 'HABIS', 'BULAN PRODUKSI': 8, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': 10, 'TAHUN KELUAR': 2026, PENYEBARAN: 'SJA 3', 'Sisa Box': 0 }),
      // 3) A374/26 -> MIXED (1 ADA + 1 HABIS)
      makeCsvRow({ 'ASAL BARANG': 'PACKING 1', 'TANGGAL PRODUKSI': '1-Sep-26', 'NAMA BARANG': 'SIC 01 PC', STATUS: 'OK', BATCH: 'A374/26', PALLET: 'K579', LOKASI: 'E.1L', 'JUMLAH IN (BOX)': 15, 'BERAT IN (KG)': 450, 'NO. URUT': 5, 'TANGGAL KELUAR': '-', 'JUMLAH OUT (BOX)': 0, 'BERAT OUT (KG)': 0, STOCK: 'ADA', 'BULAN PRODUKSI': 9, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': '-', 'TAHUN KELUAR': '-', PENYEBARAN: 'SJA 3', 'Sisa Box': 15 }),
      makeCsvRow({ 'ASAL BARANG': 'PACKING 1', 'TANGGAL PRODUKSI': '1-Sep-26', 'NAMA BARANG': 'SIC 01 PC', STATUS: 'OK', BATCH: 'A374/26', PALLET: 'FG889', LOKASI: 'E.5M', 'JUMLAH IN (BOX)': 138, 'BERAT IN (KG)': 4140, 'NO. URUT': 6, 'TANGGAL KELUAR': '14-Oct-26', 'NO POL': 'W 9931 PB', 'NO. SJ': 'FGW/26/X/045', TUJUAN: 'SJA 1', 'JUMLAH OUT (BOX)': 138, 'BERAT OUT (KG)': 4140, STOCK: 'HABIS', 'BULAN PRODUKSI': 9, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': 10, 'TAHUN KELUAR': 2026, PENYEBARAN: 'SJA 3', 'Sisa Box': 0 }),
      // 4) B080/26 -> OK ke SJA 2 + BO ke PRODUKSI (wajib dipisah)
      makeCsvRow({ 'ASAL BARANG': 'PACKING 2', 'TANGGAL PRODUKSI': '23-Feb-26', 'NAMA BARANG': 'SIC 18 C1', STATUS: 'OK', BATCH: 'B080/26', PALLET: 'K827', LOKASI: 'A.1A', 'JUMLAH IN (BOX)': 10, 'BERAT IN (KG)': 300, 'NO. URUT': 7, 'TANGGAL KELUAR': '9-Apr-26', 'NO POL': 'B 9060 UXU', 'NO. SJ': 'FGW/26/IV/023', TUJUAN: 'SJA 2', 'JUMLAH OUT (BOX)': 10, 'BERAT OUT (KG)': 300, STOCK: 'HABIS', 'BULAN PRODUKSI': 2, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': 4, 'TAHUN KELUAR': 2026, PENYEBARAN: 'SJA 3', 'Sisa Box': 0 }),
      makeCsvRow({ 'ASAL BARANG': 'PACKING 2', 'TANGGAL PRODUKSI': '23-Feb-26', 'NAMA BARANG': 'SIC 18 C1', STATUS: 'BO', 'KODE BO': 'FINE POWDER', BATCH: 'B080/26', PALLET: '639', LOKASI: 'B.1B', 'JUMLAH IN (BOX)': 15, 'BERAT IN (KG)': 450, 'NO. URUT': 8, 'Batch Rework': 'B362/26', 'TANGGAL KELUAR': '5-Aug-26', 'NO. SJ': '26/GBJ/VIII/005', TUJUAN: 'PRODUKSI', 'JUMLAH OUT (BOX)': 15, 'BERAT OUT (KG)': 450, STOCK: 'HABIS', 'BULAN PRODUKSI': 2, 'TAHUN PRODUKSI': 2026, 'BULAN KELUAR': 8, 'TAHUN KELUAR': 2026, PENYEBARAN: 'SJA 3', 'Sisa Box': 0 }),
    ].join('\n');

    await pool.query('DELETE FROM `fgw_distribusi` WHERE `batch` IN (?, ?, ?, ?)', ['A395/26', 'A370/26', 'A374/26', 'B080/26']);
    try {
      const imp = await bulkInsertExcelData('fgw_distribusi', Buffer.from(csvLines, 'utf8'));
      assert.strictEqual(imp.imported, 8);

      // 1) ALL ADA
      const dAllAda = await getDistribusiFlow('A395/26', 2026);
      assert.strictEqual(dAllAda.status_pengiriman, 'BELUM_DIKIRIM');
      assert.strictEqual(dAllAda.posisi_produk, 'SJA 3');
      assert.strictEqual(dAllAda.waktu_pengiriman, 'Belum dikirim');
      assert.strictEqual(dAllAda.no_sj, '-');
      assert.strictEqual(dAllAda.jumlah, '25 Box');
      assert.strictEqual(dAllAda.lokasi_gudang, 'GBJ SJA 3');
      assert.strictEqual(dAllAda.nomer_rak, 'G.1A, G.1B');
      assert.strictEqual(dAllAda.nomer_pallet, 'K101, K102');
      assert.strictEqual(dAllAda.pic_fgw, 'Data tidak ditemukan');
      assert.strictEqual(dAllAda.no_coa, 'Data tidak ditemukan');

      // 2) ALL HABIS multi-SJ
      const d370 = await getDistribusiFlow('A370/26', 2026);
      assert.strictEqual(d370.status_pengiriman, 'TERKIRIM_SEMUA');
      assert.strictEqual(d370.posisi_produk, 'Produk sudah dikirim');
      assert.strictEqual(d370.waktu_pengiriman, '03/11/2026, 26/10/2026');
      assert.strictEqual(d370.no_sj, 'FGW/26/XI/005, FGW/26/X/075');
      assert.strictEqual(d370.no_truk, 'W 9931 PB, W 8462 PS');
      assert.strictEqual(d370.jumlah, '25 Box');
      assert.strictEqual(d370.tujuan, 'SJA 1');
      assert.strictEqual(d370.lokasi_gudang, '');
      assert.strictEqual(d370.nomer_rak, '');
      assert.strictEqual(d370.nomer_pallet, '');
      assert.strictEqual(d370.shipment_breakdown.length, 2);

      // 3) MIXED (A374/26)
      const d374 = await getDistribusiFlow('A374/26', 2026);
      assert.strictEqual(d374.status_pengiriman, 'TERKIRIM_SEBAGIAN');
      assert.strictEqual(d374.posisi_produk, 'Produk sudah dikirim');
      assert.strictEqual(d374.jumlah, '138 Box');
      assert.strictEqual(d374.sisa_box, 15);
      assert.ok(d374.sisa_stok_info.includes('15 Box'));
      assert.ok(d374.sisa_stok_info.includes('E.1L'));
      assert.ok(d374.sisa_stok_info.includes('K579'));

      // 4) BO / PRODUKSI separated (B080/26)
      const dB080 = await getDistribusiFlow('B080/26', 2026);
      assert.strictEqual(dB080.jumlah, '10 Box');
      assert.strictEqual(dB080.tujuan, 'SJA 2');
      assert.strictEqual(dB080.no_sj, 'FGW/26/IV/023');
      assert.strictEqual(dB080.rework_box, 15);
      assert.ok(dB080.rework_info.includes('26/GBJ/VIII/005'));
      assert.ok(dB080.rework_info.includes('B362/26'));

      // Year isolation: 2025 must NOT match /26 batch
      const dWrongYear = await getDistribusiFlow('A370/26', 2025);
      assert.strictEqual(dWrongYear, null);
    } finally {
      await pool.query('DELETE FROM `fgw_distribusi` WHERE `batch` IN (?, ?, ?, ?)', ['A395/26', 'A370/26', 'A374/26', 'B080/26']);
    }
  });
});
