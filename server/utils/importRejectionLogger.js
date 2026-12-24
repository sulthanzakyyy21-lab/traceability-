/**
 * importRejectionLogger.js
 * - writeImportRejections: Catat baris ditolak/peringatan import ke scan_error_logs
 * - parseSheetRowsWithRejections: Baca baris sheet, terapkan Opsi A (tarik data aktif + catat peringatan), dan rekam sheet_row asli.
 * Standar SJA-PRAS v1.0: < 200 baris.
 */

const pool = require('../db');
const { getTodayWibDateString, parseNormalizedDate, isCorruptedDateString, extractYear } = require('../services/scannerHelpers');
const { initScannerTables } = require('../services/scannerStorageService');
const { getWhitelistKeySet, makeWhitelistKey } = require('../services/scannerWhitelistService');
const { isPureTemplateRow, isTemplateOrEmptyCell, isValidStamp, countMeaningfulCells, hasKeyProductionData } = require('./rowValidator');

const IMPORT_REJECTION_SOURCE = 'IMPORT';

async function writeImportRejections(tableName, rejected, meta = {}) {
  try {
    await initScannerTables();
    await pool.execute("DELETE FROM scan_error_logs WHERE table_name = ? AND reason LIKE '[IMPORT]%'", [tableName]);
    if (!rejected || rejected.length === 0) return;
    const wlKeys = await getWhitelistKeySet(tableName);
    const activeRejected = rejected.filter((r) => !wlKeys.has(makeWhitelistKey(tableName, r.rowIndex, r.column, r.rawValue)));
    if (activeRejected.length === 0) return;
    const division = meta.division || 'Produksi';
    const pic = meta.pic || '-';
    const tableLabel = meta.label || tableName;
    const sheetName = meta.sheetName || null;
    const sheetUrl = meta.sheetUrl || null;

    const toStore = activeRejected.slice(0, 150);
    for (let i = 0; i < toStore.length; i += 100) {
      const chunk = toStore.slice(i, i + 100);
      const ph = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      const params = chunk.flatMap((r) => {
        const rowUrl = sheetUrl && r.rowIndex
          ? (sheetUrl.includes('#gid=') ? `${sheetUrl}&range=A${r.rowIndex}` : `${sheetUrl}#gid=0&range=A${r.rowIndex}`)
          : sheetUrl;
        return [
          tableName, division, pic, tableLabel, sheetName, rowUrl,
          r.rowIndex, r.issueYear || null, r.severity || 'warning', r.column || null,
          String(r.rawValue ?? '').slice(0, 255),
          `[${IMPORT_REJECTION_SOURCE}] ${r.reason}`,
        ];
      });
      await pool.execute(
        `INSERT INTO scan_error_logs
         (table_name, division, pic, table_label, sheet_name, sheet_url,
          excel_row, issue_year, severity, column_name, raw_value, reason)
         VALUES ${ph}`,
        params
      );
    }
  } catch (err) {
    console.warn(`[ImportRejectionLogger] Gagal catat baris di ${tableName}:`, err.message);
  }
}

function isBadDateText(val) {
  return typeof val === 'string' && (/^\d{4}-00(-00)?/.test(val) || /-00-/.test(val) || val.endsWith('-00') || val.startsWith('0000-00-00'));
}

function parseSheetRowsWithRejections(sheet, columns, colMapping, startRow, endRow, { xlsx, isPacking, isExtraction, isEvap, isFgwDistribusi, isFgwIncomingKemas, isTransferKopi, isQcRoasting, isPa, sanitizePackingRow, sanitizeFgwDistribusiRow, sanitizeFgwIncomingKemasRow, sanitizeTransferKopiRow, sanitizeQcRoastingRow, excelCellToString }) {
  const incomingRows = [], sheetRowNumbers = [], rejectedRows = [];
  const minMeaningfulCols = isPa ? 2 : 3;
  const todayStr = getTodayWibDateString();
  const stampIdx = columns.findIndex((c) => c.toLowerCase().trim() === 'stamp');
  const tglIdx = columns.findIndex((c) => /^(tanggal|tgl)/i.test(c.trim()));
  const waktuIdx = columns.findIndex((c) => /^(waktu|jam)$/i.test(c.trim()));
  const batchIdx = isPacking ? 6 : columns.findIndex((c) => /^(batch|nomor batch|no\.?\s*batch)/i.test(c.trim()));
  const shiftIdx = columns.findIndex((c) => /^shift$/i.test(c.trim()));
  const teamIdx = columns.findIndex((c) => /^team$/i.test(c.trim()));

  let pDate = null, pShift = null, pTeam = null, pBatch = null;
  const qcRoastCtx = { pDate: null, pSilo: null, pShift: null };

  for (let R = startRow; R <= endRow; R++) {
    const rawSnapshot = {};
    let rowVals = columns.map((col, colIdx) => {
      const fileCol = colMapping[colIdx];
      if (fileCol === -1 || fileCol === undefined) return null;
      const cell = sheet[xlsx.utils.encode_cell({ r: R, c: fileCol })];
      const val = cell ? excelCellToString(cell) : null;
      rawSnapshot[col] = val;
      return val;
    });

    if (isPureTemplateRow(rowVals, columns)) continue;

    const rawStamp = stampIdx !== -1 ? rowVals[stampIdx] : null;
    const rawTgl = tglIdx !== -1 ? rowVals[tglIdx] : null;
    const rowNormDate = parseNormalizedDate(rawTgl) || parseNormalizedDate(rawStamp);
    const rowBatch = batchIdx !== -1 ? rowVals[batchIdx] : null;
    const isToday = (rowNormDate || pDate) ? (rowNormDate || pDate) >= todayStr : false;

    if (rowNormDate) {
      pDate = rowNormDate;
      if (rowBatch) pBatch = String(rowBatch).trim();
      if (shiftIdx !== -1 && rowVals[shiftIdx]) pShift = rowVals[shiftIdx];
      if (teamIdx !== -1 && rowVals[teamIdx]) pTeam = rowVals[teamIdx];
    }

    const stampBad = stampIdx !== -1 && !isValidStamp(rawStamp);
    const tglBad = tglIdx !== -1 && (!rawTgl || String(rawTgl).trim() === '' || isCorruptedDateString(rawTgl) || isBadDateText(rawTgl));
    let rowWarned = false;

    const canCarryForward = !rowNormDate && pDate && (batchIdx === -1 || (rowBatch && pBatch && String(rowBatch).trim() === pBatch));
    const effectiveDate = rowNormDate || (canCarryForward ? pDate : null);
    const issueYear = effectiveDate ? parseInt(effectiveDate.slice(0, 4), 10) : (extractYear(rawStamp) || extractYear(rawTgl) || extractYear(pDate));

    if (effectiveDate && (stampBad || tglBad)) {
      const waktuVal = (waktuIdx !== -1 && rowVals[waktuIdx] && /^\d{1,2}:\d{2}/.test(String(rowVals[waktuIdx]))) ? rowVals[waktuIdx] : '00:00:00';
      if (tglBad) rowVals[tglIdx] = effectiveDate;
      if (stampBad) rowVals[stampIdx] = `${effectiveDate} ${waktuVal}`;
      if ((rawStamp || tglBad) && !isToday) {
        const msg = rowNormDate
          ? `Stamp tidak valid ("${rawStamp}")`
          : `Tanggal/Stamp kosong (${rawStamp || '-'})`;
        rejectedRows.push({ rowIndex: R + 1, issueYear, reason: msg, rawValue: String(rawStamp || rawTgl || ''), column: columns[stampIdx !== -1 ? stampIdx : tglIdx], severity: 'warning' });
        rowWarned = true;
      }
    }

    rowVals = rowVals.map((val, idx) => {
      if (idx === stampIdx && !isValidStamp(val)) {
        if (val && !isTemplateOrEmptyCell(val) && !rowWarned && !isToday && hasKeyProductionData(rowVals, columns)) {
          rejectedRows.push({ rowIndex: R + 1, issueYear, reason: `Stamp tidak valid ("${val}")`, rawValue: String(val), column: columns[idx], severity: 'warning' });
          rowWarned = true;
        }
        return null;
      }
      if (idx === tglIdx && val && isBadDateText(val)) return null;
      if (isBadDateText(val)) return null;
      return val === '' || val === undefined ? null : val;
    });

    if (isEvap && rowVals[4] && rowVals[4] === pBatch) {
      if (!rowVals[2] && pShift) rowVals[2] = pShift;
      if (!rowVals[3] && pTeam) rowVals[3] = pTeam;
    }

    const meaningfulCount = countMeaningfulCells(rowVals);
    if (meaningfulCount < minMeaningfulCols) {
      if (!rowWarned && !isToday && !isQcRoasting && hasKeyProductionData(rowVals, columns)) {
        rejectedRows.push({ rowIndex: R + 1, issueYear, reason: `Baris tidak lengkap (${meaningfulCount}/${minMeaningfulCols} kolom)`, rawValue: Object.values(rawSnapshot).filter(Boolean).join(' | ').slice(0, 200), column: 'stamp', severity: 'warning' });
      }
      continue;
    }

    if (isExtraction && (!rowVals[0] || String(rowVals[0]).trim() === '')) {
      if (!isToday) rejectedRows.push({ rowIndex: R + 1, issueYear, reason: 'ID_No kosong', rawValue: String(Object.values(rawSnapshot).filter(Boolean)[0] ?? ''), column: columns[0], severity: 'warning' });
      continue;
    }

    if (isPacking) {
      const before = [...rowVals];
      rowVals = sanitizePackingRow(rowVals);
      if (!rowVals) {
        if (!isToday) rejectedRows.push({ rowIndex: R + 1, issueYear, reason: 'Batch & nama produk kosong', rawValue: String(before[8] || before[3] || ''), column: 'batch', severity: 'warning' });
        continue;
      }
      const hasPackingOutput = (rowVals[9] || 0) > 0 || (rowVals[10] || 0) > 0 || (rowVals[11] || 0) > 0 || (rowVals[12] || 0) > 0;
      if (!rowVals[6] && hasPackingOutput && !isToday) {
        rejectedRows.push({ rowIndex: R + 1, issueYear, reason: 'Nomor Batch kosong / bukan angka', rawValue: String(before[6] || ''), column: 'batch', severity: 'warning' });
      }
    }

    if (isFgwDistribusi && typeof sanitizeFgwDistribusiRow === 'function') {
      rowVals = sanitizeFgwDistribusiRow(rowVals);
      if (!rowVals) continue;
    }

    if (isFgwIncomingKemas && typeof sanitizeFgwIncomingKemasRow === 'function') {
      rowVals = sanitizeFgwIncomingKemasRow(rowVals);
      if (!rowVals) continue;
    }

    if (isTransferKopi && typeof sanitizeTransferKopiRow === 'function') {
      rowVals = sanitizeTransferKopiRow(rowVals);
      if (!rowVals) continue;
    }

    if (isQcRoasting && typeof sanitizeQcRoastingRow === 'function') {
      rowVals = sanitizeQcRoastingRow(rowVals, qcRoastCtx);
      if (!rowVals) continue;
    }

    incomingRows.push(rowVals);
    sheetRowNumbers.push(R + 1);
  }

  return { incomingRows, sheetRowNumbers, rejectedRows };
}

module.exports = { writeImportRejections, parseSheetRowsWithRejections };
