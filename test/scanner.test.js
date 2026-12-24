const { test, describe } = require('node:test');
const assert = require('node:assert');
const xlsx = require('xlsx');
const fs = require('node:fs');
const path = require('node:path');

const { DIVISIONS, SCANNER_CATALOG, SCANNER_CATALOG_MAP } = require('../server/config/scannerCatalog');
const { scanExcelTable } = require('../server/services/scannerExcelEngine');
const { scanGbbTable } = require('../server/services/scannerGbbEngine');
const { resolveTargetItems } = require('../server/services/scannerService');
const { TABLE_COLUMNS_MAP } = require('../server/tableConfig');

describe('Scan Data Error - Catalog, Validation & Read-Only Integrity', () => {

  test('SCAN-1: Katalog mencakup tepat 59 tabel dalam 5 divisi (termasuk FGW, Printer Label, Transfer Kopi T1/T2, QC BKM & QC Roasting)', () => {
    assert.strictEqual(SCANNER_CATALOG.length, 59, 'Katalog harus mencakup tepat 59 tabel');
    assert.deepStrictEqual(DIVISIONS, ['Produksi', 'QC', 'PA', 'RMW', 'FGW']);

    const byDiv = {};
    for (const item of SCANNER_CATALOG) {
      byDiv[item.division] = (byDiv[item.division] || 0) + 1;
      if (item.pipeline !== 'fgw' && item.pipeline !== 'transfer_kopi') {
        assert.ok(item.sheetUrl && item.sheetUrl.startsWith('https://docs.google.com/spreadsheets/d/'), `sheetUrl wajib valid untuk ${item.key}`);
      }
    }

    assert.strictEqual(byDiv.Produksi, 20);
    assert.strictEqual(byDiv.QC, 26);
    assert.strictEqual(byDiv.PA, 8);
    assert.strictEqual(byDiv.RMW, 3);
    assert.strictEqual(byDiv.FGW, 2);

    assert.strictEqual(SCANNER_CATALOG_MAP.qc_bkm.pic, 'QC');
    assert.strictEqual(SCANNER_CATALOG_MAP.qc_bkm.pipeline, 'qc_bkm');
    assert.strictEqual(SCANNER_CATALOG_MAP.qc_roasting_probat.pic, 'QC');
    assert.strictEqual(SCANNER_CATALOG_MAP.qc_roasting_probat.pipeline, 'qc_roasting');
    assert.strictEqual(SCANNER_CATALOG_MAP.qc_roasting_scolari_1.pipeline, 'qc_roasting');
    assert.strictEqual(SCANNER_CATALOG_MAP.qc_roasting_scolari_2.pipeline, 'qc_roasting');

    assert.strictEqual(SCANNER_CATALOG_MAP.transfer_kopi_t1.pic, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.transfer_kopi_t1.pipeline, 'transfer_kopi');
    assert.strictEqual(SCANNER_CATALOG_MAP.transfer_kopi_t2.pic, 'Produksi');

    assert.strictEqual(SCANNER_CATALOG_MAP.dryer_tower_1.pic, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.roasting_probat.pic, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.pemakaian_kemasan_t1.pic, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.proses_rework_t1.pic, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.printer_label_t1.pic, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.printer_label_t1.pipeline, 'printer_label');
    assert.strictEqual(SCANNER_CATALOG_MAP.upbm_pengisian_silo.pic, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.upbm_pengisian_silo.division, 'Produksi');
    assert.strictEqual(SCANNER_CATALOG_MAP.qc_dryer_t1.pic, 'QC');
    assert.strictEqual(SCANNER_CATALOG_MAP.pa_fwt_t1.pic, 'PA');
    assert.strictEqual(SCANNER_CATALOG_MAP.gbb_penerimaan.pic, 'RMW');
    assert.strictEqual(SCANNER_CATALOG_MAP.upbm_data_kopi_mentah.pic, 'RMW');
    assert.strictEqual(SCANNER_CATALOG_MAP.fgw_distribusi.pic, 'FGW');
    assert.strictEqual(SCANNER_CATALOG_MAP.fgw_incoming_kemas.pic, 'FGW');
  });

  test('SCAN-2: Resolve scope mendukung Semua (59), per divisi, dan per 1 tabel spesifik', () => {
    assert.strictEqual(resolveTargetItems({ scope: 'all' }).length, 59);
    assert.strictEqual(resolveTargetItems({ division: 'QC' }).length, 26);
    assert.strictEqual(resolveTargetItems({ division: 'Produksi' }).length, 20);
    assert.strictEqual(resolveTargetItems({ division: 'RMW' }).length, 3);
    assert.strictEqual(resolveTargetItems({ division: 'FGW' }).length, 2);
    const single = resolveTargetItems({ tableName: 'packing_tower_1' });
    assert.strictEqual(single.length, 1);
    assert.strictEqual(single[0].key, 'packing_tower_1');
  });

  test('SCAN-3: Excel scanner menyaring tahun < 2025 & mendeteksi batch kosong, batch mundur, tanggal rusak, dan #VALUE!', () => {
    const cols = TABLE_COLUMNS_MAP.packing_tower_1;
    const makeRow = (stamp, tgl, shift, prod, batch, okBox) => {
      const r = new Array(cols.length).fill('');
      r[0] = stamp; r[1] = tgl; r[2] = shift; r[3] = prod;
      r[6] = batch; r[9] = okBox;
      return r;
    };

    const aoa = [
      cols,
      makeRow('2024-12-01 08:00:00', '2024-12-01', '1', 'SIC 18', '', '100'),          // Row 2: 2024 -> harus diabaikan
      makeRow('2025-01-10 08:00:00', '2025-01-10', '1', 'SIC 18', '10', '100'),        // Row 3: 2025 valid
      makeRow('2025-01-11 08:00:00', '2025-01-11', '1', 'SIC 18', '15', '120'),        // Row 4: Batch melompat 10 -> 15 (error - pabrik tidak skip batch)
      makeRow('2025-01-12 08:00:00', '2025-01-12', '1', 'SIC 18', '12', '120'),        // Row 5: Batch mundur 15 -> 12 (error)
      makeRow('2026-02-01 08:00:00', '1/0/00', '1', 'SIC 18', '', 'abc'),              // Row 6: Tanggal rusak + batch kosong + non-numeric okBox
      makeRow('#VALUE!', '2026-02-02', '1', 'SIC 18', '20', '100'),                    // Row 7: Formula error #VALUE!
    ];

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.aoa_to_sheet(aoa);
    xlsx.utils.book_append_sheet(wb, ws, 'Laporan Hasil Produksi - T1');

    const res = scanExcelTable(SCANNER_CATALOG_MAP.packing_tower_1, wb);
    assert.strictEqual(res.totalRowsScanned, 5, 'Baris 2024 harus diabaikan, 5 baris >= 2025 dipindai');
    assert.ok(!res.issues.some((i) => i.excel_row === 2), 'Baris 2024 tidak boleh dilaporkan');
    assert.ok(res.issues.some((i) => i.excel_row === 4 && i.severity === 'error' && i.reason.includes('melompat')));
    assert.ok(res.issues.some((i) => i.excel_row === 5 && i.severity === 'error' && i.reason.includes('mundur')));
    assert.ok(res.issues.some((i) => i.excel_row === 6 && i.severity === 'error' && i.reason.includes('tanggal')));
    assert.ok(res.issues.some((i) => i.excel_row === 6 && i.severity === 'error' && i.reason.includes('Batch kosong')));
    assert.ok(res.issues.some((i) => i.excel_row === 7 && i.severity === 'error' && i.reason.includes('#VALUE!')));
  });

  test('SCAN-4: GBB scanner mendeteksi ID Lot kosong & tanggal rusak pada data >= 2025', () => {
    const aoa = [
      ['id_lot', 'tanggal_masuk', 'gudang', 'id_lokasi', 'no_lot', 'jenis_kopi', 'kadar_air', 'no_pol', 'supplier', 'no_palet', 'unused', 'karung', 'bruto', 'netto'],
      ['LOT-24', '2024-05-01', 'G1', 'L1', '1', 'Robusta', '12', 'L1234', 'SupA', 'P1', '', '50', '3000', '2950'],
      ['LOT-25', '2025-06-01', 'G1', 'L1', '2', 'Robusta', '12', 'L1234', 'SupA', 'P2', '', '50', '3000', '2950'],
      ['', '2026-01-15', 'G1', 'L1', '3', 'Arabica', '11', 'L9999', 'SupB', 'P3', '', '40', '2400', 'bukan_angka'],
    ];
    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.aoa_to_sheet(aoa);
    xlsx.utils.book_append_sheet(wb, ws, 'INPUT_PENERIMAAN_KOPI');

    const res = scanGbbTable(SCANNER_CATALOG_MAP.gbb_penerimaan, wb);
    assert.strictEqual(res.totalRowsScanned, 2);
    assert.ok(res.issues.some((i) => i.excel_row === 4 && i.severity === 'error' && i.reason.includes('ID Lot')));
    assert.ok(res.issues.some((i) => i.excel_row === 4 && i.severity === 'warning' && i.reason.includes('Berat Netto')));
  });

  test('SCAN-5: Jaminan Isolasi Read-Only (file scanner tidak pernah menulis ke tabel operasional/produksi)', () => {
    const scannerFiles = [
      '../server/services/scannerService.js',
      '../server/services/scannerExcelEngine.js',
      '../server/services/scannerRoastingUpbmEngine.js',
      '../server/services/scannerGbbEngine.js',
      '../server/services/scannerStorageService.js',
    ];
    for (const rel of scannerFiles) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
      assert.strictEqual(src.includes('bulkInsertExcelData'), false, `${rel} dilarang memanggil bulkInsertExcelData`);
      assert.strictEqual(src.includes('syncRoasting'), false, `${rel} dilarang memanggil syncRoasting`);
      assert.strictEqual(src.includes('syncGbbData'), false, `${rel} dilarang memanggil syncGbbData`);
      assert.strictEqual(src.includes('syncAllUpbm'), false, `${rel} dilarang memanggil syncAllUpbm`);
    }
  });

  test('SCAN-6: Cut-Off H-1 Otomatis (baris bertanggal Hari Ini atau Masa Depan otomatis dilewati)', () => {
    const { getTodayWibDateString, isRowFromTodayOrFuture, parseNormalizedDate } = require('../server/services/scannerHelpers');
    const today = getTodayWibDateString();
    assert.match(today, /^\d{4}-\d{2}-\d{2}$/, 'Today WIB harus berformat YYYY-MM-DD');

    assert.strictEqual(isRowFromTodayOrFuture(today, today), true, 'Tanggal hari ini wajib di-skip');
    assert.strictEqual(isRowFromTodayOrFuture('2026-11-18', '2026-11-19'), false, 'Tanggal H-1 tidak boleh di-skip');
    assert.strictEqual(isRowFromTodayOrFuture('18/11/2026', '2026-11-19'), false, 'Tanggal H-1 format DMY tidak boleh di-skip');
    assert.strictEqual(isRowFromTodayOrFuture('19/11/2026', '2026-11-19'), true, 'Tanggal hari ini format DMY wajib di-skip');
    assert.strictEqual(isRowFromTodayOrFuture('1102026', today), false, 'Format tanggal rusak tidak boleh di-skip (harus tetap tertangkap)');
  });

  test('SCAN-7: Parsing Alphanumeric Batch & Trial Remarks (Sub-batch 276A/276B, 493 trial, Prefix Tower)', () => {
    const { parseBatchNumber } = require('../server/services/scannerHelpers');
    assert.strictEqual(parseBatchNumber('275'), 275);
    assert.strictEqual(parseBatchNumber('276A'), 276);
    assert.strictEqual(parseBatchNumber('276B'), 276);
    assert.strictEqual(parseBatchNumber('276-A'), 276);
    assert.strictEqual(parseBatchNumber('276 A'), 276);
    assert.strictEqual(parseBatchNumber('B276'), 276);
    assert.strictEqual(parseBatchNumber('A334/26'), 334);
    assert.strictEqual(parseBatchNumber('276A/25'), 276);
    assert.strictEqual(parseBatchNumber('277'), 277);
    assert.strictEqual(parseBatchNumber('488 trial'), 488);
    assert.strictEqual(parseBatchNumber('493 trial'), 493);
    assert.strictEqual(parseBatchNumber('493-trial'), 493);
    assert.strictEqual(parseBatchNumber('493 (trial)'), 493);
    assert.strictEqual(parseBatchNumber('trial 493'), 493);
    assert.strictEqual(parseBatchNumber('SIC 18'), null);
    assert.strictEqual(parseBatchNumber('abc'), null);
    assert.strictEqual(parseBatchNumber('-'), null);
    assert.strictEqual(parseBatchNumber('30/12/1899'), null);
    assert.strictEqual(parseBatchNumber('19/11/2026'), null);
  });

  test('SCAN-8: Baris template kosong di ekor sheet dan baris kerja hari ini tidak bocor ke hasil scan', () => {
    const { scanExcelTable } = require('../server/services/scannerExcelEngine');
    const cols = TABLE_COLUMNS_MAP.extraction_tower_2;
    const makeRow = (id, stamp, tgl, shift, team, batch, perc) => {
      const r = new Array(cols.length).fill('');
      r[0] = id; r[1] = stamp; r[2] = tgl; r[3] = shift; r[4] = team; r[5] = batch; r[8] = perc;
      return r;
    };

    const aoa = [
      cols,
      makeRow('15862', '2026-11-18', '2026-11-18', 'Shift 1', 'Team A', '570', '1'),
      makeRow('15863', '2026-11-19', '2026-11-19', 'Shift 2', 'Team B', '571', '1'), // Hari ini -> skip
      makeRow('15864', '30/12/1899', '', '', '', '', '4'), // Baris template lanjutan hari ini -> skip
      makeRow('15865', '30/12/1899', '', '', '', '', '5'), // Baris template lanjutan hari ini -> skip
    ];

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.aoa_to_sheet(aoa);
    xlsx.utils.book_append_sheet(wb, ws, 'Checklist Tower 2 (Ekstraksi)');

    const res = scanExcelTable(SCANNER_CATALOG_MAP.extraction_tower_2, wb);
    assert.strictEqual(res.issues.length, 0, 'Baris template kosong lanjutan hari ini tidak boleh menghasilkan error/warning');
  });

  test('SCAN-9: Import rejection logger menerapkan filter baris template kosong & Cut-Off H-1 konsisten', () => {
    const { parseSheetRowsWithRejections } = require('../server/utils/importRejectionLogger');
    const { getTodayWibDateString } = require('../server/services/scannerHelpers');
    const today = getTodayWibDateString();

    const cols = TABLE_COLUMNS_MAP.dryer_tower_1;
    const makeRow = (stamp, tgl, waktu, nama, shift, team, batch) => {
      const r = new Array(cols.length).fill('');
      r[0] = stamp; r[1] = tgl; r[2] = waktu; r[3] = nama; r[4] = shift; r[5] = team; r[6] = batch;
      return r;
    };

    const aoa = [
      cols,
      makeRow('2026-11-20 08:00:00', '2026-11-20', '08:00', 'Budi', 'Shift 1', 'Team A', '500-A'), // Valid H-1 -> masuk incoming
      makeRow('1/0/1900 0:00:00', '2026-11-20', '10:00', 'Andi', 'Shift 1', 'Team A', '501-A'),    // Corrupt stamp pd data aktif -> masuk rejected
      makeRow(`${today} 07:00:00`, today, '07:00', 'Candra', 'Shift 1', 'Team B', '502-A'),        // Valid Hari Ini -> masuk incoming (sync normal)
      makeRow(`${today} 08:00:00`, today, '', '', '', '', ''),                                     // Incomplete Hari Ini (sedang diisi) -> tidak di-log
      makeRow('30/12/1899 0:00:00', '', '', '', '', '', ''),                                       // Template kosong -> silent skip
      makeRow('1/0/1900 0:00:00', '', '', '', '', '', ''),                                         // Template kosong -> silent skip
    ];

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.aoa_to_sheet(aoa);
    const colMapping = cols.map((_, i) => i);

    const { incomingRows, sheetRowNumbers, rejectedRows } = parseSheetRowsWithRejections(
      ws, cols, colMapping, 1, 6,
      {
        xlsx,
        isPacking: false,
        isExtraction: false,
        isEvap: false,
        sanitizePackingRow: (r) => r,
        excelCellToString: (c) => (c ? String(c.v ?? '') : null),
      }
    );

    assert.strictEqual(incomingRows.length, 3, 'Opsi A: 3 baris aktif masuk incoming (termasuk Andi dgn stamp corrupt agar pelacakan utuh)');
    assert.deepStrictEqual(sheetRowNumbers, [2, 3, 4], 'Nomor sheet_row harus identik dengan baris sheet (header=1, data=2,3,4)');
    assert.strictEqual(rejectedRows.length, 1, 'Tetap catat 1 peringatan anomali untuk baris 3 Andi');
    assert.strictEqual(rejectedRows[0].rowIndex, 3, 'Baris 3 (data aktif dengan stamp corrupt) yang di-log');
    assert.ok(rejectedRows[0].reason.includes('Stamp tidak valid'), 'Alasan harus menyebut stamp tidak valid');
  });

  test('SCAN-10: Opsi A Carry-Forward Tanggal pd Batch Sama & Smart Diff Sync (332->322, sheet_row, arsip lama aman)', async () => {
    const { parseSheetRowsWithRejections } = require('../server/utils/importRejectionLogger');
    const { computeExcelDiff } = require('../server/services/excelDiffSync');
    const pool = require('../server/db');

    // A. Opsi A: Baris Batch 431 tanpa Tanggal + Stamp 30/12/1899 tetap ditarik memakai tanggal baris atasnya + tetap muncul warning
    const cols = TABLE_COLUMNS_MAP.packing_tower_1;
    const makePack = (stamp, tgl, waktu, nama, batch, pin, okBox) => {
      const r = new Array(cols.length).fill('');
      r[0] = stamp; r[1] = tgl; r[2] = waktu; r[3] = nama; r[4] = 'Shift 2'; r[5] = 'Team C';
      r[6] = batch; r[7] = pin; r[8] = 'SIC 25 BR'; r[9] = okBox;
      return r;
    };
    const aoa = [
      cols,
      makePack('2025-10-22 16:00:00', '2025-10-22', '16:00:00', 'SUPANDI', '431', '121', '11'),
      makePack('30/12/1899 17:00:00', '', '17:00:00', 'SUPANDI', '431', '121', '12'),
      makePack('30/12/1899 18:00:00', '', '18:00:00', 'SUPANDI', '431', '121', '12'),
    ];
    const ws = xlsx.utils.aoa_to_sheet(aoa);
    const { incomingRows, sheetRowNumbers, rejectedRows } = parseSheetRowsWithRejections(
      ws, cols, cols.map((_, i) => i), 1, 3,
      { xlsx, isPacking: true, isExtraction: false, isEvap: false, sanitizePackingRow: (r) => r, excelCellToString: (c) => (c ? String(c.v ?? '') : null) }
    );
    assert.strictEqual(incomingRows.length, 3, 'Semua 3 baris Batch 431 wajib ditarik agar 11+12+12 box terlacak utuh');
    assert.strictEqual(incomingRows[1][1], '2025-10-22', 'Tanggal baris 3 mewarisi konteks baris atasnya (Batch 431)');
    assert.strictEqual(incomingRows[2][0], '2025-10-22 18:00:00', 'Stamp baris 4 terbentuk valid untuk MySQL DATETIME');
    assert.deepStrictEqual(sheetRowNumbers, [2, 3, 4]);
    assert.strictEqual(rejectedRows.length, 2, 'Baris 3 & 4 wajib tetap memunculkan peringatan di Scanner');

    // B. Smart Diff Sync: Ganti batch 332 -> 322, update sheet_row, tapi lindungi arsip lama (< minSheetDate)
    const origQuery = pool.query;
    pool.query = async () => [[
      { id: 1, sheet_row: 99, Tanggal: '2023-05-01', Waktu: '08:00', Batch: '10', Nama: 'Arsip' },      // Arsip lama < minDate -> AMAN
      { id: 2, sheet_row: null, Tanggal: '2025-10-20', Waktu: '08:00', Batch: '321', Nama: 'Budi' },   // Sama, sheet_row berubah
      { id: 3, sheet_row: 3, Tanggal: '2025-10-20', Waktu: '09:00', Batch: '332', Nama: 'Andi' },      // Salah ketik 332 -> hapus & ganti
    ]];
    try {
      const diffCols = ['Tanggal', 'Waktu', 'Batch', 'Nama'];
      const sheetRows = [
        ['2025-10-20', '08:00', '321', 'Budi'],
        ['2025-10-20', '09:00', '322', 'Andi'],
      ];
      const diff = await computeExcelDiff('dummy_tbl', diffCols, sheetRows, [2, 3], { fullSheetSync: true });
      assert.strictEqual(diff.toInsert.length, 1);
      assert.strictEqual(diff.toInsert[0].values[2], '322');
      assert.strictEqual(diff.toInsert[0].sheetRow, 3);
      assert.deepStrictEqual(diff.toDeleteIds, [3], 'Hanya ID 3 (332 lama) yg dihapus; arsip 2023 (ID 1) wajib terlindungi');
      assert.deepStrictEqual(diff.sheetRowUpdates, [{ id: 2, sheetRow: 2 }], 'ID 2 harus diperbarui sheet_row-nya menjadi 2');
    } finally {
      pool.query = origQuery;
    }
  });

  test('SCAN-11: Roasting carry-forward tanggal & specialSyncHelper reconcile sheet_row + hapus key usang', async () => {
    const { mapProbatRow } = require('../server/services/roastingDataMapper');
    const { reconcileAndUpsertRows } = require('../server/services/specialSyncHelper');
    const pool = require('../server/db');

    const ctx = { pDate: null, pBatch: null };
    const r1 = mapProbatRow(['2026-11-20 08:00:00', '2026-11-20', 'Shift 1', 'A', '401', 'IC1', '1', '08:00:00'], ctx);
    const r2 = mapProbatRow(['', '', 'Shift 1', 'A', '401', 'IC1', '1', '08:30:00'], ctx); // Tanggal kosong, batch sama 401
    assert.ok(r1 && r2, 'Baris roasting bertanggal kosong pd batch sama wajib terpetakan (Opsi A)');
    assert.strictEqual(r2[1], '2026-11-20', 'Tanggal r2 wajib mewarisi 2026-11-20');

    const executedSql = [];
    const origQuery = pool.query;
    const origGetConn = pool.getConnection;
    pool.query = async () => [[
      { id: 10, sheet_row: null, Tanggal: '2026-11-20', Batch: '401', Start: '08:00:00', Warna: 'OK' }, // Sama -> update sheet_row
      { id: 11, sheet_row: 3, Tanggal: '2026-11-20', Batch: '999', Start: '08:30:00', Warna: 'OK' },    // Salah batch 999 -> hapus
    ]];
    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      execute: async (sql, params) => { executedSql.push({ sql, params }); return [{ affectedRows: 1 }]; },
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    });
    try {
      const cols = ['Tanggal', 'Batch', 'Start', 'Warna'];
      const res = await reconcileAndUpsertRows(
        'roasting_probat',
        cols,
        [['2026-11-20', '401', '08:00:00', 'OK'], ['2026-11-20', '402', '08:30:00', 'OK']],
        [2, 3],
        { keyCols: ['Tanggal', 'Batch', 'Start'], dateColName: 'Tanggal', fullSheetSync: true }
      );
      assert.strictEqual(res.deleted, 1, 'Batch lama 999 wajib terhapus');
      assert.strictEqual(res.inserted, 1, 'Batch baru 402 wajib ter-insert');
      assert.ok(executedSql.some((e) => e.sql.includes('DELETE FROM `roasting_probat`')), 'Harus eksekusi DELETE baris usang');
      assert.ok(executedSql.some((e) => e.sql.includes('SET `sheet_row` = CASE id')), 'Harus eksekusi update sheet_row utk ID 10');
    } finally {
      pool.query = origQuery;
      pool.getConnection = origGetConn;
    }
  });

  test('SCAN-12: Deteksi batch lompat pada Dryer & QC (28 tabel) serta suffix A064/26 A & 313.A + issue_year', () => {
    const { parseBatchNumber, extractYearHintFromBatch } = require('../server/services/scannerHelpers');
    assert.strictEqual(parseBatchNumber('A064/26 A'), 64);
    assert.strictEqual(parseBatchNumber('B110/26 C'), 110);
    assert.strictEqual(parseBatchNumber('A434/26 - A'), 434);
    assert.strictEqual(parseBatchNumber('313.A'), 313);
    assert.strictEqual(extractYearHintFromBatch('A064/26 A'), 2026);

    // Dryer Tower 1: 517-A -> 527-A (jump warning) -> 527-B -> 517-C (backward error)
    const dCols = TABLE_COLUMNS_MAP.dryer_tower_1;
    const mkDryer = (tgl, batch) => {
      const r = new Array(dCols.length).fill('');
      r[0] = `${tgl} 08:00:00`; r[1] = tgl; r[2] = '08:00'; r[3] = 'Operator'; r[4] = 'Shift 1'; r[5] = 'Team A'; r[6] = batch;
      return r;
    };
    const wbDryer = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbDryer, xlsx.utils.aoa_to_sheet([
      dCols,
      mkDryer('2026-11-27', '517-A'),
      mkDryer('2026-11-28', '527-A'),
      mkDryer('2026-11-28', '527-B'),
      mkDryer('2026-11-27', '517-C'),
    ]), 'DRYER T1');
    const resDryer = scanExcelTable(SCANNER_CATALOG_MAP.dryer_tower_1, wbDryer);
    assert.ok(resDryer.issues.some((i) => i.excel_row === 3 && i.severity === 'error' && i.reason.includes('melompat') && i.batch_context === '527,517' && i.issue_year === 2026));
    assert.ok(resDryer.issues.some((i) => i.excel_row === 4 && i.severity === 'error' && i.batch_context === '527,517'));

    // QC Feed Tank T1: A064/26 A -> A064/26 B -> A065/26 A aman, lalu A065/26 A -> A068/26 A terdeteksi lompat
    const qCols = TABLE_COLUMNS_MAP.qc_feed_tank_t1;
    const mkQc = (tgl, batch) => {
      const r = new Array(qCols.length).fill('');
      r[0] = `${tgl} 08:00:00`; r[1] = 'IC3'; r[2] = 'FTC01'; r[3] = batch; r[4] = tgl; r[5] = '08:00';
      return r;
    };
    const wbQc = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbQc, xlsx.utils.aoa_to_sheet([
      qCols,
      mkQc('2026-02-10', 'A064/26 A'),
      mkQc('2026-02-10', 'A064/26 B'),
      mkQc('2026-02-11', 'A065/26 A'),
      mkQc('2026-02-12', 'A068/26 A'),
    ]), 'FEED TANK');
    const resQc = scanExcelTable(SCANNER_CATALOG_MAP.qc_feed_tank_t1, wbQc);
    assert.strictEqual(resQc.issues.length, 1);
    assert.strictEqual(resQc.issues[0].excel_row, 5);
    assert.strictEqual(resQc.issues[0].issue_year, 2026);
    assert.ok(resQc.issues[0].reason.includes('melompat'));
  });

  test('SCAN-13: Baris template kosong dgn ID_No & Stamp 30/12/1899 (00:00:00) pada Extraction T2 tidak masuk peringatan import', () => {
    const { parseSheetRowsWithRejections } = require('../server/utils/importRejectionLogger');
    const cols = TABLE_COLUMNS_MAP.extraction_tower_2;
    const mkExt = (id, stamp, tgl, batch) => {
      const r = new Array(cols.length).fill('');
      r[0] = id; r[1] = stamp; r[2] = tgl;
      if (batch) { r[3] = 'Shift 2'; r[4] = 'Team D'; r[5] = batch; r[6] = 'IC1 SD'; r[8] = '5'; }
      return r;
    };
    const ws = xlsx.utils.aoa_to_sheet([
      cols,
      mkExt('16328', '2026-11-30 19:35:00', '2026-11-30', '592'),
      mkExt('16333', '00:00:00', '', ''),
      mkExt('16334', '30/12/1899 0:00:00', '', ''),
    ]);
    const { incomingRows, rejectedRows } = parseSheetRowsWithRejections(
      ws, cols, cols.map((_, i) => i), 1, 3,
      { xlsx, isPacking: false, isExtraction: true, isEvap: false, sanitizePackingRow: (r) => r, excelCellToString: (c) => (c ? String(c.v ?? '') : null) }
    );
    assert.strictEqual(incomingRows.length, 1, 'Hanya baris aktif 16328 yang masuk database');
    assert.strictEqual(rejectedRows.length, 0, 'Baris template kosong 16333/16334 tidak boleh masuk peringatan [IMPORT]');
  });

  test('SCAN-14: Dashboard /api/scanner membatasi katalog & scan per area sesuai role akun', async (t) => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-isolated-unit-suite';
    const express = require('express');
    const jwt = require('jsonwebtoken');
    const pool = require('../server/db');
    const scannerRouter = require('../server/routes/scanner');

    const mockUsers = {
      1: { id: 1, username: 'admin1', role: 'admin', is_active: 1 },
      2: { id: 2, username: 'qc_user', role: 'qc', is_active: 1 },
      3: { id: 3, username: 'fgw_user', role: 'fgw', is_active: 1 },
    };
    t.mock.method(pool, 'query', async (sql, params) => {
      if (String(sql).includes('FROM `users`')) return [[mockUsers[params[0]]]];
      return [[]];
    });

    const app = express();
    app.use(express.json());
    app.use('/api/scanner', scannerRouter);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    t.after(() => server.close());

    const base = `http://127.0.0.1:${server.address().port}/api/scanner`;
    const req = (uid, p, body) => fetch(base + p, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(uid ? { Authorization: 'Bearer ' + jwt.sign({ id: uid }, process.env.JWT_SECRET) } : {}),
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    assert.strictEqual((await req(null, '/catalog')).status, 401);
    const adminCat = await (await req(1, '/catalog')).json();
    assert.strictEqual(adminCat.totalTables, 59);
    assert.deepStrictEqual(adminCat.divisions, ['Produksi', 'QC', 'PA', 'RMW', 'FGW']);

    const qcCat = await (await req(2, '/catalog')).json();
    assert.strictEqual(qcCat.totalTables, 26);
    assert.deepStrictEqual(qcCat.divisions, ['QC']);

    const fgwCat = await (await req(3, '/catalog')).json();
    assert.strictEqual(fgwCat.totalTables, 2);
    assert.deepStrictEqual(fgwCat.divisions, ['FGW']);

    const crossScan = await req(2, '/run', { division: 'Produksi' });
    assert.strictEqual(crossScan.status, 403);

    const fgwCrossScan = await req(3, '/run', { division: 'Produksi' });
    assert.strictEqual(fgwCrossScan.status, 403);
  });

  test('SCAN-15: Tanggal rusak setelah baris hari ini tetap ter-scan & FGW menolak Live Sync', async () => {
    const { getTodayWibDateString } = require('../server/services/scannerHelpers');
    const todayStr = getTodayWibDateString();
    const cols = TABLE_COLUMNS_MAP.dryer_tower_1;
    const mkDry = (tgl, batch) => {
      const r = new Array(cols.length).fill('');
      r[0] = tgl; r[1] = 'Shift 1'; r[2] = 'Team A'; r[3] = batch; r[4] = '100';
      return r;
    };
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([
      cols,
      mkDry(todayStr, '200'),
      mkDry('31/02/2026', '201'),
    ]), 'Checklist Scada Dryer - T1');
    const res = scanExcelTable(SCANNER_CATALOG_MAP.dryer_tower_1, wb);
    assert.strictEqual(res.issues.length >= 1, true, 'Baris tanggal rusak setelah hari ini wajib tetap ter-scan');
    assert.ok(res.issues.some((i) => i.excel_row === 3 && i.severity === 'error'));

    const { syncUnifiedTables, syncSingleTable } = require('../server/services/googleSheetService');
    const fgwUnified = await syncUnifiedTables({ division: 'fgw', force: true });
    assert.strictEqual(fgwUnified.success, false);
    assert.ok(String(fgwUnified.error).includes('Upload File'));
    await assert.rejects(() => syncSingleTable('fgw_distribusi', null, true), /Upload File/);
    await assert.rejects(() => syncSingleTable('fgw_incoming_kemas', null, true), /Upload File/);
  });

  test('SCAN-16: Sanitizer fgw_incoming_kemas & deteksi anomali FGW (distribusi & kemas)', () => {
    const { sanitizeFgwIncomingKemasRow } = require('../server/utils/distribusiImportHelper');
    const { scanFgwRows } = require('../server/services/scannerFgwEngine');

    const badKemas = ['2026-03-10', 'Plastik', 'OK', 'PO-1', 'SJ-1', 'Supplier A', 'B-01', 'L 1234', '-', '1,500', 'PCS', '-', 'BON-1', 'PACKING', '#VALUE!', '-', 'ada', 'Mar', '2026', '2026', 'Mar', 'ok'];
    const cleaned = sanitizeFgwIncomingKemasRow(badKemas);
    assert.strictEqual(cleaned[0], '2026-03-10');
    assert.strictEqual(cleaned[9], 1500);
    assert.strictEqual(cleaned[11], null);
    assert.strictEqual(cleaned[14], null);
    assert.strictEqual(cleaned[16], 'ADA');

    const distRes = scanFgwRows(SCANNER_CATALOG_MAP.fgw_distribusi, [
      { _rowNo: 5, tanggal_produksi: '2026-02-10', batch: 'A100/26', nama_barang: 'SIC 01', asal_barang: 'PACKING 1', jumlah_in_box: 10, jumlah_out_box: 4, sisa_box: 5, tanggal_keluar: '2026-02-09', no_sj: '', tujuan: '', stock: 'HABIS' },
    ], 'DATABASE');
    assert.strictEqual(distRes.totalRowsScanned, 1);
    assert.ok(distRes.issues.some((i) => i.column_name === 'tanggal_keluar' && i.severity === 'error'));
    assert.ok(distRes.issues.some((i) => i.column_name === 'sisa_box' && i.severity === 'error'));
    assert.ok(distRes.issues.some((i) => i.column_name === 'stock' && i.severity === 'warning'));

    const kemasRes = scanFgwRows(SCANNER_CATALOG_MAP.fgw_incoming_kemas, [
      { _rowNo: 9, tgl_kedatangan: '2026-03-10', nama_barang: 'Karton', suplier: 'PT ABC', no_batch: '', no_surat_jalan: '', jumlah_barang: 100, jumlah_keluar: 20, sisa_saldo: 80, tanggal_keluar: '2026-03-08', no_bon_packing: '', tujuan: 'PACKING', stock: 'ADA' },
    ], 'DATA KEMAS PACKING');
    assert.strictEqual(kemasRes.totalRowsScanned, 1);
    assert.ok(kemasRes.issues.some((i) => i.column_name === 'no_batch' && i.severity === 'error'));
    assert.ok(kemasRes.issues.some((i) => i.column_name === 'tanggal_keluar' && i.severity === 'error'));
    assert.ok(kemasRes.issues.some((i) => i.column_name === 'no_surat_jalan' && i.severity === 'warning'));
  });

  test('SCAN-17: Dashboard animBarWidths & animKpiValues menghitung lebar bar FGW (tidak 0% saat ada anomali)', () => {
    const fs = require('fs');
    const path = require('path');
    const vm = require('vm');
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'dataScannerModule.js'), 'utf8');
    const sandbox = {
      window: { addEventListener: () => {} },
      Vue: {
        ref: (v) => ({ value: v }),
        reactive: (v) => v,
        computed: (fn) => ({ get value() { return fn(); } }),
      },
      setTimeout,
      clearTimeout,
      cancelAnimationFrame: () => {},
      requestAnimationFrame: () => 0,
      performance: { now: () => 0 },
      console,
    };
    vm.runInNewContext(src, sandbox);
    const scanner = sandbox.window.useDataScanner({});
    scanner.syncLiveDiagrams({
      scannedTables: 53,
      problemTables: 10,
      totalErrors: 169,
      totalWarnings: 150,
      divisionSummary: [
        { division: 'Produksi', errorCount: 100, warningCount: 100 },
        { division: 'QC', errorCount: 0, warningCount: 0 },
        { division: 'PA', errorCount: 0, warningCount: 0 },
        { division: 'RMW', errorCount: 0, warningCount: 0 },
        { division: 'FGW', errorCount: 69, warningCount: 50 },
      ],
    }, true);

    assert.strictEqual(scanner.animKpiValues.FGW.error, 69);
    assert.strictEqual(scanner.animKpiValues.FGW.warning, 50);
    assert.strictEqual(scanner.animBarWidths.FGW_error, 35);
    assert.strictEqual(scanner.animBarWidths.FGW_warning, 25);
    assert.strictEqual(scanner.animBarWidths.Produksi_error, 50);
  });

  test('SCAN-18: Upload diff by sheet_row akurat untuk file identik (0 baru), edit kolom (update), dan baris baru', async () => {
    const db = require('../server/db');
    const origQuery = db.query;
    const cols = ['tgl_kedatangan', 'nama_barang', 'sisa_saldo', 'tanggal_keluar'];
    const mockExisting = [
      { id: 101, sheet_row: 5, tgl_kedatangan: '2026-03-01', nama_barang: 'Plastik', sisa_saldo: '100.00', tanggal_keluar: null },
      { id: 102, sheet_row: 6, tgl_kedatangan: '2026-03-02', nama_barang: 'Karton', sisa_saldo: '50.00', tanggal_keluar: null },
    ];
    db.query = async (sql) => {
      if (/SHOW COLUMNS/i.test(sql) || /INFORMATION_SCHEMA/i.test(sql)) return [[{ COLUMN_NAME: 'sheet_row' }]];
      return [mockExisting];
    };
    try {
      const { computeUploadDiffBySheetRow } = require('../server/services/excelUploadDiffService');

      // 1. File sama persis -> 0 baru, 0 update, 2 duplikat
      const same = await computeUploadDiffBySheetRow('fgw_incoming_kemas', cols, [
        ['2026-03-01', 'Plastik', 100, null],
        ['2026-03-02', 'Karton', 50, null],
      ], [5, 6]);
      assert.strictEqual(same.toInsert.length, 0);
      assert.strictEqual(same.toUpdateRows.length, 0);
      assert.strictEqual(same.dbDuplicates, 2);

      // 2. Edit baris #6 + tambah baris #7 -> 1 baru, 1 update (kolom sisa_saldo & tanggal_keluar), 1 tidak berubah
      const mixed = await computeUploadDiffBySheetRow('fgw_incoming_kemas', cols, [
        ['2026-03-01', 'Plastik', 100, null],
        ['2026-03-02', 'Karton', 30, '2026-03-10'],
        ['2026-03-11', 'Kabelties', 200, null],
      ], [5, 6, 7]);
      assert.strictEqual(mixed.dbDuplicates, 1);
      assert.strictEqual(mixed.toUpdateRows.length, 1);
      assert.strictEqual(mixed.toUpdateRows[0].id, 102);
      assert.deepStrictEqual(mixed.toUpdateRows[0].changedCols.map((c) => c.col), ['sisa_saldo', 'tanggal_keluar']);
      assert.strictEqual(mixed.toInsert.length, 1);
      assert.strictEqual(mixed.toInsert[0].sheetRow, 7);
    } finally {
      db.query = origQuery;
    }
  });

  test('SCAN-19: Deteksi t28, 339->341->340, & spike 517->527->517 tidak menyeret batch 518..526', () => {
    const dCols = TABLE_COLUMNS_MAP.dryer_tower_1;
    const mk = (tgl, batch) => {
      const r = new Array(dCols.length).fill('');
      r[0] = `${tgl} 08:00:00`; r[1] = tgl; r[2] = '08:00'; r[3] = 'Operator'; r[4] = 'Shift 1'; r[5] = 'Team A'; r[6] = batch;
      return r;
    };
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([
      dCols,
      mk('2026-08-11', '339'),
      mk('2026-08-12', '341'), // Row 3: mendahului 340
      mk('2026-08-12', '340'),
      mk('2026-08-12', '341'),
    ]), 'DRYER T1');
    const res = scanExcelTable(SCANNER_CATALOG_MAP.dryer_tower_1, wb);
    assert.strictEqual(res.issues.length, 1);
    assert.strictEqual(res.issues[0].excel_row, 3);
    assert.strictEqual(res.issues[0].severity, 'error');
    assert.ok(res.issues[0].batch_context.includes('341') && res.issues[0].batch_context.includes('340'));

    const wbSpike = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbSpike, xlsx.utils.aoa_to_sheet([
      dCols,
      mk('2026-11-27', '517-A'),
      mk('2026-11-28', '527-A'), // Row 3: typo spike 527 di tengah 517
      mk('2026-11-27', '517-C'),
      mk('2026-11-27', '518-A'),
    ]), 'DRYER T1');
    const resSpike = scanExcelTable(SCANNER_CATALOG_MAP.dryer_tower_1, wbSpike);
    assert.strictEqual(resSpike.issues.length, 1);
    assert.strictEqual(resSpike.issues[0].batch_context, '527,517', 'Batch 518..526 tidak boleh ikut terseret ke batch_context');

    const wbTypo = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbTypo, xlsx.utils.aoa_to_sheet([
      dCols,
      mk('2026-12-04', '528'),
      mk('2026-12-05', 't28'), // Row 3: typo t28
      mk('2026-12-05', '529'),
    ]), 'DRYER T1');
    const resTypo = scanExcelTable(SCANNER_CATALOG_MAP.dryer_tower_1, wbTypo);
    assert.strictEqual(resTypo.issues.length, 1);
    assert.strictEqual(resTypo.issues[0].raw_value, 't28');
    assert.strictEqual(resTypo.issues[0].batch_context, '528');
  });

  test('SCAN-20: checkBatchErrorGate akurat per tower/tahun dan mengabaikan non-batch raw_value & warning', async () => {
    const { checkBatchErrorGate } = require('../server/services/batchErrorGateService');
    const mockDb = (rows) => ({ query: async () => [rows] });

    const sampleRows = [
      { id: 1, table_name: 'dryer_tower_1', division: 'Produksi', pic: 'Produksi', table_label: 'Dryer Tower 1', sheet_name: 'Dryer', sheet_url: 'https://sheet#gid=1&range=G2537', excel_row: 2537, issue_year: 2026, batch_context: '528', severity: 'error', column_name: 'Batch', raw_value: 't28', reason: 'Format invalid t28' },
      { id: 2, table_name: 'qc_dryer_t1', division: 'QC', pic: 'QC', table_label: 'QC Dryer T1', sheet_name: 'QC', sheet_url: 'https://sheet#gid=2&range=D10', excel_row: 10, issue_year: 2026, batch_context: null, severity: 'error', column_name: 'Density', raw_value: '462', reason: 'Nilai density error (bukan kolom batch)' },
      { id: 3, table_name: 'packing_tower_1', division: 'Produksi', pic: 'Produksi', table_label: 'Packing Tower 1', sheet_name: 'Packing', sheet_url: 'https://sheet#gid=3&range=G10', excel_row: 10, issue_year: 2026, batch_context: '700', severity: 'warning', column_name: 'OK Box', raw_value: 'abc', reason: 'Warning non-blocking' },
    ];

    const g528 = await checkBatchErrorGate(528, '1', 2026, mockDb(sampleRows));
    const g462 = await checkBatchErrorGate(462, '1', 2026, mockDb(sampleRows));
    const g700 = await checkBatchErrorGate(700, '1', 2026, mockDb(sampleRows));

    assert.strictEqual(g528.blocked, true, 'Batch 528 harus terdeteksi anomali');
    assert.strictEqual(g462.blocked, false, 'Nilai raw Density=462 tidak boleh memblokir Batch 462');
    assert.strictEqual(g700.blocked, false, 'Warning saja tidak boleh mengunci batch');
  });

  test('SCAN-21: scanPrinterLabelRows mendeteksi batch kosong, batch rusak, tanggal invalid, #VALUE!, & abaikan template 1899', () => {
    const { scanPrinterLabelRows } = require('../server/services/scannerPrinterLabelEngine');
    const item = SCANNER_CATALOG_MAP.printer_label_t1;
    const rows = [
      ['26/10/2026 21:50:00', 'SIC 25 BR', 'Shift 2', 'Team B', '539', '26/10/2026', 'A462/26 : C01', '172', '30,00', '30,00', '21:50:00'], // valid
      ['26/10/2026 21:55:00', 'SIC 25 BR', 'Shift 2', 'Team B', '539', '26/10/2026', '', '173', '30,00', '30,00', '21:55:00'],              // batch kosong
      ['26/10/2026 22:00:00', 'SIC 25 BR', 'Shift 2', 'Team B', '539', '26/10/2026', 'abc', '174', '30,00', '30,00', '22:00:00'],           // batch format rusak
      ['26/10/2026 22:05:00', 'SIC 25 BR', 'Shift 2', 'Team B', '539', '1/0/00', 'A462/26 : C01', '175', '30,00', '30,00', '22:05:00'],     // tanggal rusak
      ['#VALUE!', 'SIC 25 BR', 'Shift 2', 'Team B', '539', '26/10/2026', 'A462/26 : C01', '176', '30,00', '30,00', '22:10:00'],             // formula #VALUE!
      ['30/12/1899 0:00:00', '', '', '', '', '', '', '', '', '', ''],                                                                        // template 1899 -> skip
    ];
    const res = scanPrinterLabelRows(item, rows, 2, '2026-12-11');
    assert.strictEqual(res.totalRowsScanned, 5);
    assert.strictEqual(res.issues.length, 4);
    assert.ok(res.issues.some((x) => x.excel_row === 3 && x.batch_context === null && x.reason.includes('Batch kosong')));
    assert.ok(res.issues.some((x) => x.excel_row === 4 && x.batch_context === '462' && x.reason.includes('tidak valid')));
    assert.ok(res.issues.some((x) => x.excel_row === 5 && x.batch_context === '462' && x.reason.includes('tanggal')));
    assert.ok(res.issues.some((x) => x.excel_row === 6 && x.batch_context === '462' && x.reason.includes('#VALUE!')));
  });

  test('SCAN-22: Akurasi FGW issue_year/cutoff/split-batch, parseTime >=24:00, GBB DMY date, & Transfer Kopi T1/T2', () => {
    const { scanFgwRows } = require('../server/services/scannerFgwEngine');
    const { parseTime } = require('../server/services/roastingDataMapper');
    const { scanTransferKopiRows } = require('../server/services/scannerTransferKopiEngine');

    assert.strictEqual(parseTime(1), '00:00:00');
    assert.strictEqual(parseTime(1.0034722222222223), '00:05:00');
    assert.strictEqual(parseTime(1.9777777777777779), '23:28:00');
    assert.strictEqual(parseTime(25.275), null);

    const fgwSplit = scanFgwRows(SCANNER_CATALOG_MAP.fgw_distribusi, [
      { _rowNo: 28519, tanggal_produksi: '2026-05-09', batch: 'A188/26', nama_barang: 'SIC 18 T', jumlah_in_box: 4, jumlah_out_box: 4, sisa_box: 10, tanggal_keluar: '2026-07-18', no_sj: 'FGW/26/VII/043', tujuan: 'SJA 1', stock: 'HABIS' },
      { _rowNo: 28520, tanggal_produksi: '2026-12-14', batch: '', nama_barang: 'SIC 18 T', jumlah_in_box: 10, jumlah_out_box: 0, sisa_box: 10, stock: 'ADA' },
    ], 'DATABASE', '2026-12-14');
    assert.strictEqual(fgwSplit.totalRowsScanned, 1, 'Baris hari H harus dilewati cutoff');
    assert.strictEqual(fgwSplit.issues.length, 0, 'Baris split-batch HABIS tidak boleh false positive');

    const fgwYr = scanFgwRows(SCANNER_CATALOG_MAP.fgw_distribusi, [
      { _rowNo: 10, tanggal_produksi: '2026-05-09', batch: '', nama_barang: 'SIC 18 T', jumlah_in_box: 10, jumlah_out_box: 0, sisa_box: 10, stock: 'ADA' },
    ], 'DATABASE', '2026-12-14');
    assert.strictEqual(fgwYr.issues[0].issue_year, 2026, 'issue_year FGW harus terisi benar (bukan null)');

    const gbbWb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(gbbWb, xlsx.utils.aoa_to_sheet([
      ['id_lot', 'tanggal_masuk', 'gudang', 'id_lokasi', 'no_lot', 'jenis_kopi', 'kadar_air', 'no_pol', 'supplier', 'no_palet', 'unused', 'karung', 'bruto', 'netto'],
      ['LOT-DMY', '14/06/2026', 'G1', 'L1', '1', 'Robusta', '12', 'L1', 'SupA', 'P1', '', '50', '3000', '2950'],
    ]), 'INPUT_PENERIMAAN_KOPI');
    const gbbRes = scanGbbTable(SCANNER_CATALOG_MAP.gbb_penerimaan, gbbWb);
    assert.strictEqual(gbbRes.issues.length, 0, 'Tanggal DD/MM/YYYY di GBB harus valid');

    const tkRes = scanTransferKopiRows(SCANNER_CATALOG_MAP.transfer_kopi_t1, [
      { id: 1, sheet_row: 2, tanggal: '2026-10-10', jam: '08:00:00', sumber: '2', tujuan: '1', berat: 100.5 },
      { id: 2, sheet_row: 3, tanggal: '2026-10-10', jam: null, sumber: '2', tujuan: '2', berat: 0 },
      { id: 3, sheet_row: 4, tanggal: '2026-12-14', jam: null, sumber: '2', tujuan: '1', berat: 0 },
    ], 'Sheet1', '2026-12-14');
    assert.strictEqual(tkRes.totalRowsScanned, 2);
    assert.ok(tkRes.issues.some((x) => x.excel_row === 3 && x.column_name === 'berat' && x.severity === 'error'));
    assert.ok(tkRes.issues.some((x) => x.excel_row === 3 && x.column_name === 'tujuan' && x.severity === 'error'));

    const meshCols = TABLE_COLUMNS_MAP.qc_mesh_t1;
    const mkMesh = (stamp, tgl, batch, p1, p2, p3) => {
      const r = new Array(meshCols.length).fill('');
      r[0] = stamp; r[2] = tgl; r[4] = batch;
      r[16] = p1; r[17] = p2; r[18] = p3;
      return r;
    };
    const wbMesh = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbMesh, xlsx.utils.aoa_to_sheet([
      meshCols,
      mkMesh('2026-12-10 08:00:00', '2026-12-10', 'A530/26', '10.00%', '80.00%', '10.00%'),
      mkMesh('1/0/1900 0:00:00', '', '', '0.00%', '0.00%', '0.00%'),
      mkMesh('1/0/1900 0:00:00', '', '', '0.00', '0,00%', '0%'),
    ]), 'Mesh');
    const meshRes = scanExcelTable(SCANNER_CATALOG_MAP.qc_mesh_t1, wbMesh);
    assert.strictEqual(meshRes.totalRowsScanned, 1, 'Baris ekor template 0.00%/0.00 dengan Stamp 1/0/1900 wajib diabaikan');
    assert.strictEqual(meshRes.issues.length, 0);

    const pCols = TABLE_COLUMNS_MAP.packing_tower_1;
    const mkPack = (tgl, waktu, batch, prod, okBox, holdBox) => {
      const r = new Array(pCols.length).fill('');
      r[0] = `${tgl} ${waktu}`; r[1] = tgl; r[2] = waktu; r[3] = 'SUPANDI'; r[4] = 'Shift 3'; r[5] = 'Team C';
      r[6] = batch; r[8] = prod; r[9] = okBox; r[10] = holdBox;
      return r;
    };
    const wbPack = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbPack, xlsx.utils.aoa_to_sheet([
      pCols,
      mkPack('2026-12-13', '21:00:00', '542', 'SIC 25 BR', '17', '0'),
      mkPack('2026-12-13', '22:00:00', '', '', '', '0'),                // Jam Stop Packing (output 0) -> tidak error
      mkPack('2026-12-13', '23:00:00', '', 'SIC 25 BR', '0', '0'),      // Jam Stop Packing (output 0) -> tidak error
      mkPack('2026-12-14', '04:00:00', '', 'SIC 25 BR', '7', '0'),      // Ada output 7 box tapi Batch kosong -> ERROR
      mkPack('2026-12-14', '05:00:00', '542', 'SIC 25 BR', '13', '0'),
    ]), 'Laporan Hasil Produksi - T1');
    const packRes = scanExcelTable(SCANNER_CATALOG_MAP.packing_tower_1, wbPack);
    assert.strictEqual(packRes.issues.length, 1, 'Hanya baris dengan output > 0 tanpa batch yang boleh error');
    assert.strictEqual(packRes.issues[0].excel_row, 5);

    const extCols = TABLE_COLUMNS_MAP.extraction_tower_1;
    const mkExt = (id, tgl, batch, mode, deg, perc, aromaAmt, ket) => {
      const r = new Array(extCols.length).fill('');
      r[0] = id; r[1] = `${tgl} 08:00:00`; r[2] = tgl; r[3] = 'Shift 1'; r[4] = 'Team A';
      r[5] = batch; r[6] = mode; r[7] = deg; r[8] = perc; r[11] = aromaAmt; r[extCols.length - 1] = ket;
      return r;
    };
    const wbExt = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbExt, xlsx.utils.aoa_to_sheet([
      extCols,
      mkExt('1', '2026-11-10', '500', 'IC2', '1', '1', '2000', ''),
      mkExt('2', '2026-11-10', '', 'STOP', 'Stop', 'Stop', '', 'STOP TOTAL'), // Stop event -> tidak error
      mkExt('3', '2026-11-10', '', 'IC2', '1', '1', '2219', ''),              // Ada hasil ekstrak tapi batch kosong -> ERROR
      mkExt('4', '2026-11-10', '501', 'IC2', '1', '1', '2100', ''),
    ]), 'Checklist Hasil Ekstraksi');
    const extRes = scanExcelTable(SCANNER_CATALOG_MAP.extraction_tower_1, wbExt);
    assert.strictEqual(extRes.issues.length, 1, 'Hanya baris ekstraksi ber-output tanpa batch yang boleh error');
    assert.strictEqual(extRes.issues[0].excel_row, 4);

    const evCols = TABLE_COLUMNS_MAP.evaporation_tower_1;
    const mkEv = (tgl, batch, sepTank, tsSep, ket) => {
      const r = new Array(evCols.length).fill('');
      r[0] = `${tgl} 08:00:00`; r[1] = tgl; r[2] = 'Shift 1'; r[3] = 'Team A'; r[4] = batch;
      r[6] = sepTank; r[8] = tsSep; r[18] = ket;
      return r;
    };
    const wbEv = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wbEv, xlsx.utils.aoa_to_sheet([
      evCols,
      mkEv('2026-11-10', '500', 'C01', '11.2', ''),
      mkEv('2026-11-10', '', 'CIP', '', 'change mode'),  // CIP -> tidak error
      mkEv('2026-11-10', '', 'H20', '', ''),             // H20 -> tidak error
      mkEv('2026-11-10', '', 'C0800', '11.25', ''),      // Produksi nyata tanpa batch -> ERROR
      mkEv('2026-11-10', '501', 'C02', '11.0', ''),
    ]), 'Checklist Hasil Evaporasi');
    const evRes = scanExcelTable(SCANNER_CATALOG_MAP.evaporation_tower_1, wbEv);
    assert.strictEqual(evRes.issues.length, 1, 'Hanya baris evaporasi produk nyata tanpa batch yang boleh error');
    assert.strictEqual(evRes.issues[0].excel_row, 5);
  });

  test('SCAN-23: Tahun rusak (mis. 17/12/2825) tidak pernah diubah paksa menjadi tahun sekarang dan wajib tertangkap Scanner', () => {
    const { excelValueToString } = require('../server/utils/excelDateHelper');
    assert.strictEqual(excelValueToString('17/12/2825'), null);
    assert.strictEqual(excelValueToString(new Date(2825, 11, 17, 23, 59, 0)), null);
    assert.strictEqual(excelValueToString('17/12/2025'), '2025-12-17');

    const pCols = TABLE_COLUMNS_MAP.packing_tower_2;
    const mkP = (tgl, nama, batch, box) => {
      const r = new Array(pCols.length).fill('');
      r[0] = `${tgl} 23:00:00`; r[1] = tgl; r[2] = '23:00:00'; r[3] = nama; r[4] = 'Shift 3'; r[5] = 'Team D'; r[6] = batch; r[7] = '221'; r[8] = 'SIC 18 C1'; r[9] = box;
      return r;
    };
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet([
      pCols,
      mkP('17/12/2025', 'EKO', '580', 30),
      mkP('17/12/2825', 'ANANG ZK', '580', 28), // Row 3: typo tahun 2825
      mkP('18/12/2025', 'ANANG ZK', '580', 28),
    ]), 'Laporan Hasil Produksi - T2');
    const res = scanExcelTable(SCANNER_CATALOG_MAP.packing_tower_2, wb);
    const dateErr = res.issues.find((i) => i.excel_row === 3 && i.severity === 'error');
    assert.ok(dateErr, 'Baris dengan tahun rusak 17/12/2825 wajib tertangkap sebagai Error Kritis');
    assert.ok(dateErr.reason.includes('17/12/2825'));
  });

  test('SCAN-24: Tabel PA (FWT) dengan 2 kolom terisi (Tanggal & Waktu + 1 parameter harian/mingguan) valid saat scan & import', () => {
    const { parseSheetRowsWithRejections } = require('../server/utils/importRejectionLogger');
    const { excelValueToString } = require('../server/utils/excelDateHelper');
    const excelCellToString = (cell) => (cell ? excelValueToString(cell.v) : null);
    const fwtItem = SCANNER_CATALOG_MAP.pa_fwt_t1;
    const fwtCols = TABLE_COLUMNS_MAP.pa_fwt_t1;

    const mkFwt = (ts, ph, kesadahan, noted) => {
      const r = new Array(fwtCols.length).fill('');
      r[0] = ts;
      if (ph !== undefined) r[1] = ph;
      if (kesadahan !== undefined) r[4] = kesadahan;
      if (noted !== undefined) r[fwtCols.length - 1] = noted;
      return r;
    };

    const wb = xlsx.utils.book_new();
    const sheet = xlsx.utils.aoa_to_sheet([
      fwtCols,
      mkFwt('2026-06-15 08:00:00', '7.2'),            // Row 2: 2 kolom (Tanggal & Waktu + pH) -> VALID
      mkFwt('2026-06-15 10:00:00', undefined, '45'),  // Row 3: 2 kolom (Tanggal & Waktu + Kesadahan mingguan) -> VALID
      mkFwt('2026-06-15 12:00:00'),                   // Row 4: 1 kolom (hanya Tanggal & Waktu) -> warning minimal 2
    ]);
    xlsx.utils.book_append_sheet(wb, sheet, fwtItem.sheetName);

    const scanRes = scanExcelTable(fwtItem, wb);
    assert.strictEqual(scanRes.issues.length, 0, 'Baris FWT dengan 2 kolom terisi tidak boleh memicu warning dan baris timestamp-only dilewati sebagai template');

    const colMapping = fwtCols.map((_, idx) => idx);
    const { incomingRows, rejectedRows } = parseSheetRowsWithRejections(sheet, fwtCols, colMapping, 1, 3, {
      xlsx,
      isPa: true,
      excelCellToString,
    });
    assert.strictEqual(incomingRows.length, 2, 'Dua baris FWT dengan 2 kolom terisi wajib lolos import');
    assert.strictEqual(rejectedRows.length, 0, 'Tidak boleh ada penolakan import untuk baris FWT valid 2 kolom');
  });

  test('SCAN-25: Pemakaian Kemasan baris kosong dengan rumus saldo (karton_awal/akhir & 00:00:00) diabaikan sebagai template, typo tanggal nyata tetap tertangkap', () => {
    const { parseSheetRowsWithRejections } = require('../server/utils/importRejectionLogger');
    const { excelValueToString } = require('../server/utils/excelDateHelper');
    const excelCellToString = (cell) => (cell ? excelValueToString(cell.v) : null);
    const kemasItem = SCANNER_CATALOG_MAP.pemakaian_kemasan_t1;
    const kemasCols = TABLE_COLUMNS_MAP.pemakaian_kemasan_t1;

    const mkKemas = (patch) => {
      const r = new Array(kemasCols.length).fill('');
      for (const [k, v] of Object.entries(patch)) {
        const idx = kemasCols.indexOf(k);
        if (idx !== -1) r[idx] = v;
      }
      return r;
    };

    const wb = xlsx.utils.book_new();
    const sheet = xlsx.utils.aoa_to_sheet([
      kemasCols,
      mkKemas({ stamp: '2026-11-17 08:00:00', tanggal: '17/11/2026', nama: 'Budi', shift: '1', penggunaan_box: '100', karton_awal: '500', karton_akhir: '400' }),
      mkKemas({ stamp: '2026-11-17 09:00:00', tanggal: '17/11/5025', nama: 'Budi', shift: '1', penggunaan_box: '20', karton_awal: '400', karton_akhir: '380' }), // Real typo -> error!
      mkKemas({ stamp: '00:00:00', karton_awal: '380', karton_akhir: '380' }), // Template carry-forward -> SKIP!
      mkKemas({ stamp: '00:00:00', karton_awal: '380', karton_akhir: '380', plastik_awal: '500', plastik_akhir: '500' }), // 4 rumus saldo saja -> SKIP!
    ]);
    xlsx.utils.book_append_sheet(wb, sheet, kemasItem.sheetName);

    const scanRes = scanExcelTable(kemasItem, wb);
    assert.strictEqual(scanRes.totalRowsScanned, 2, 'Hanya 2 baris nyata yang boleh dipindai; 2 baris rumus saldo wajib dilewati');
    assert.strictEqual(scanRes.issues.length, 1, 'Hanya typo tanggal 17/11/5025 yang boleh jadi error');
    assert.strictEqual(scanRes.issues[0].excel_row, 3);

    const colMapping = kemasCols.map((_, idx) => idx);
    const { incomingRows, rejectedRows } = parseSheetRowsWithRejections(sheet, kemasCols, colMapping, 1, 4, { xlsx, excelCellToString });
    assert.strictEqual(incomingRows.length, 2);
    assert.strictEqual(rejectedRows.filter((r) => r.rowIndex >= 4).length, 0, 'Baris kosong dengan rumus saldo (380 | 380) tidak boleh dicatat sebagai [IMPORT] Baris tidak lengkap');
  });

});
