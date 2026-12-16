const xlsx = require('xlsx');
const { TABLE_COLUMNS_MAP } = require('../tableConfig');
const { SEQUENTIAL_BATCH_TABLES } = require('../config/scannerCatalog');
const { excelValueToString, findSheetAndColMapping } = require('../utils/inspectHelper');
const {
  MIN_SCAN_YEAR, isSpreadsheetFormulaError, isCorruptedDateString, extractYear,
  extractYearHintFromBatch, isRealNonEmptyValue, makeIssue,
  getTodayWibDateString, parseNormalizedDate,
} = require('./scannerHelpers');
const { isPureTemplateRow, isNonProductionEventRow } = require('../utils/rowValidator');
const { parseStrictSequentialBatch, analyzeBatchSequence } = require('./batchAnomalyDetector');

function readCellInfo(cell) {
  if (!cell) return { raw: null, parsed: null, formulaErr: false };
  if (cell.t === 'e') return { raw: cell.w || String(cell.v || '#ERROR!'), parsed: null, formulaErr: true };
  const rawW = cell.w != null ? String(cell.w).trim() : null;
  const rawV = cell.v instanceof Date
    ? (excelValueToString(cell.v) || `${cell.v.getFullYear()}-${String(cell.v.getMonth() + 1).padStart(2, '0')}-${String(cell.v.getDate()).padStart(2, '0')}`)
    : (cell.v != null ? String(cell.v).trim() : null);
  const raw = rawW || rawV;
  if (isSpreadsheetFormulaError(raw)) return { raw, parsed: null, formulaErr: true };
  let parsed = null;
  if (cell.v instanceof Date) {
    parsed = excelValueToString(cell.v);
  } else if (rawW && !isCorruptedDateString(rawW)) {
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(rawW)) {
      const tp = rawW.split(':');
      parsed = `${tp[0].padStart(2, '0')}:${tp[1].padStart(2, '0')}:${(tp[2] || '00').padStart(2, '0')}`;
    } else {
      parsed = excelValueToString(rawW) || excelValueToString(cell.v);
    }
  } else {
    parsed = excelValueToString(cell.v);
  }
  return { raw, parsed, formulaErr: false };
}

function detectDateColIdx(columns) {
  const tgl = columns.findIndex((c) => /^(tanggal|tgl)/i.test(c.trim()));
  if (tgl !== -1) return tgl;
  const dt = columns.findIndex((c) => /(tanggal|date|waktu)/i.test(c));
  return dt !== -1 ? dt : columns.findIndex((c) => /^stamp$/i.test(c.trim()));
}

function detectBatchColIdx(tableName, columns) {
  if (tableName.startsWith('packing_')) return 6;
  return columns.findIndex((c) => /^(batch|nomor batch|no\.?\s*batch|batch finished good)$/i.test(c.trim()));
}

function scanExcelTable(item, workbook) {
  const columns = TABLE_COLUMNS_MAP[item.key] || [];
  const { sheet, headerRow, colMapping } = findSheetAndColMapping(workbook, item.key, columns, item.sheetName);

  if (!sheet || !sheet['!ref']) {
    return { sheetName: item.sheetName || '-', totalRowsScanned: 0, issues: [makeIssue(item, item.sheetName, 1, 'error', null, null, 'Sheet atau struktur kolom tabel tidak ditemukan di spreadsheet.')] };
  }

  const actualSheetName = workbook.SheetNames.find((n) => workbook.Sheets[n] === sheet) || item.sheetName || '-';
  const range = xlsx.utils.decode_range(sheet['!ref']);
  const dateColIdx = detectDateColIdx(columns);
  const batchColIdx = detectBatchColIdx(item.key, columns);
  const isPacking = item.key.startsWith('packing_');
  const isExtraction = item.key.startsWith('extraction_');
  const checkBatchSeq = SEQUENTIAL_BATCH_TABLES.has(item.key) && batchColIdx !== -1;

  const issues = [];
  const seqEntries = [];
  let totalRowsScanned = 0;
  let lastSeenYear = null;
  let lastSeenDate = null;
  const todayStr = getTodayWibDateString();

  for (let R = headerRow + 1; R <= range.e.r; R++) {
    const excelRow = R + 1;
    const rawCells = [];
    const parsedVals = [];
    const formulaErrors = [];
    let meaningfulCount = 0;
    let nonEmptyRaw = 0;

    for (let colIdx = 0; colIdx < columns.length; colIdx++) {
      const fileCol = colMapping[colIdx];
      if (fileCol === -1 || fileCol === undefined) {
        rawCells.push(null);
        parsedVals.push(null);
        continue;
      }
      const cell = sheet[xlsx.utils.encode_cell({ r: R, c: fileCol })];
      const info = readCellInfo(cell);
      rawCells.push(info.raw);
      parsedVals.push(info.parsed);
      if (info.raw !== null && info.raw !== '') nonEmptyRaw++;
      if (info.formulaErr) formulaErrors.push({ col: columns[colIdx], raw: info.raw, colLetter: xlsx.utils.encode_col(fileCol) });
      if (isRealNonEmptyValue(info.parsed)) meaningfulCount++;
    }

    if (nonEmptyRaw === 0) continue;
    if (isPureTemplateRow(rawCells, columns)) continue;

    const rowNormDate = dateColIdx !== -1 ? (parseNormalizedDate(parsedVals[dateColIdx]) || parseNormalizedDate(rawCells[dateColIdx])) : null;
    if (rowNormDate) lastSeenDate = rowNormDate;
    const effDate = rowNormDate || lastSeenDate;

    let rowYear = dateColIdx !== -1 ? (extractYear(rawCells[dateColIdx]) || extractYear(parsedVals[dateColIdx])) : null;
    if (!rowYear && batchColIdx !== -1) rowYear = extractYearHintFromBatch(rawCells[batchColIdx]);
    if (!rowYear) {
      for (let i = 0; i < Math.min(3, parsedVals.length); i++) {
        rowYear = extractYear(parsedVals[i]);
        if (rowYear) break;
      }
    }
    if (rowYear) lastSeenYear = rowYear;

    const effectiveYear = rowYear || (effDate ? parseInt(effDate.slice(0, 4), 10) : null) || lastSeenYear;
    if (effectiveYear !== null && effectiveYear < MIN_SCAN_YEAR) continue;
    if (effectiveYear === null && dateColIdx !== -1) continue;
    const hasRawDate = dateColIdx !== -1 && isRealNonEmptyValue(rawCells[dateColIdx]);
    const isTodayOrFuture = (rowNormDate && rowNormDate >= todayStr)
      || (!rowNormDate && !hasRawDate && formulaErrors.length === 0 && lastSeenDate && lastSeenDate >= todayStr);
    if (isTodayOrFuture) continue;

    if (meaningfulCount === 0 && formulaErrors.length === 0) continue;
    totalRowsScanned++;
    const rowBatchStrict = checkBatchSeq ? parseStrictSequentialBatch(parsedVals[batchColIdx] || rawCells[batchColIdx]) : null;
    const rowBatchCtx = rowBatchStrict && rowBatchStrict.num ? String(rowBatchStrict.num) : null;
    const pushIssue = (sev, col, raw, msg, colLetter = null, ctxOverride = undefined) =>
      issues.push(makeIssue(item, actualSheetName, excelRow, sev, col, raw, msg, colLetter, effectiveYear, ctxOverride !== undefined ? ctxOverride : rowBatchCtx));

    for (const fe of formulaErrors) {
      pushIssue('error', fe.col, fe.raw, `Kesalahan rumus spreadsheet (${fe.raw}) pada kolom "${fe.col}".`, fe.colLetter);
    }

    if (dateColIdx !== -1 && rawCells[dateColIdx]) {
      const rawDate = rawCells[dateColIdx];
      const isDateColStamp = /^stamp$/i.test(columns[dateColIdx]);
      const isBadTimeOnly = isDateColStamp && /^\d{1,2}:\d{2}(:\d{2})?$/.test(rawDate);
      if (isCorruptedDateString(rawDate) || isBadTimeOnly || (!extractYear(parsedVals[dateColIdx]) && !extractYear(rawDate) && !isSpreadsheetFormulaError(rawDate))) {
        const cLetter = colMapping[dateColIdx] !== -1 ? xlsx.utils.encode_col(colMapping[dateColIdx]) : null;
        pushIssue('error', columns[dateColIdx], rawDate, `Format tanggal tidak valid ("${rawDate}") pada kolom "${columns[dateColIdx]}".`, cLetter);
      }
    } else if (dateColIdx !== -1 && meaningfulCount >= 3 && (!item.key.startsWith('evaporation_') || isCorruptedDateString(rawCells[0]))) {
      const cLetter = colMapping[dateColIdx] !== -1 ? xlsx.utils.encode_col(colMapping[dateColIdx]) : null;
      pushIssue('warning', columns[dateColIdx], rawCells[0] || null, `Kolom "${columns[dateColIdx]}" kosong pada baris aktif${rawCells[0] ? ` (Stamp: "${rawCells[0]}")` : ''} — data tetap ditarik, harap lengkapi di Sheet.`, cLetter);
    }

    if (meaningfulCount < 3) {
      const hasKey = (batchColIdx !== -1 && isRealNonEmptyValue(rawCells[batchColIdx])) || (dateColIdx !== -1 && isRealNonEmptyValue(rawCells[dateColIdx]));
      if (hasKey) {
        const cLetter = dateColIdx !== -1 && colMapping[dateColIdx] !== -1 ? xlsx.utils.encode_col(colMapping[dateColIdx]) : 'A';
        pushIssue('warning', null, rawCells[dateColIdx] || rawCells[batchColIdx], `Baris tidak lengkap (hanya ${meaningfulCount} kolom terisi, minimal 3) — dilewati saat sinkronisasi database.`, cLetter);
      }
      continue;
    }

    if (isExtraction && (!parsedVals[0] || String(parsedVals[0]).trim() === '')) {
      const cLetter = colMapping[0] !== -1 ? xlsx.utils.encode_col(colMapping[0]) : null;
      pushIssue('error', columns[0], rawCells[0], `Kolom kunci "${columns[0]}" kosong — baris dilewati oleh sinkronisasi database.`, cLetter);
    }

    let hasPackingOutput = false;
    if (isPacking) {
      for (let c = 9; c <= 16; c++) {
        const rv = rawCells[c];
        if (rv && rv !== '-' && !isSpreadsheetFormulaError(rv)) {
          const p = parseFloat(String(rv).replace(',', '.'));
          if (isNaN(p)) {
            const numLetter = colMapping[c] !== -1 ? xlsx.utils.encode_col(colMapping[c]) : null;
            pushIssue('warning', columns[c], rv, `Nilai kolom "${columns[c]}" bukan angka ("${rv}"), sistem akan menganggapnya 0.`, numLetter);
            if (c <= 12 && !/^(off|stop|libur)$/i.test(String(rv).trim())) hasPackingOutput = true;
          } else if (c <= 12 && p > 0) {
            hasPackingOutput = true;
          }
        }
      }
    }

    if (checkBatchSeq) {
      const hasBatchFormulaErr = formulaErrors.some((fe) => fe.col === columns[batchColIdx]);
      const isBatchEmpty = !isRealNonEmptyValue(rawCells[batchColIdx]) && !hasBatchFormulaErr;
      const isNonProdStop = isBatchEmpty && ((isPacking && !hasPackingOutput) || isNonProductionEventRow(item.key, rawCells, columns));
      if (!isNonProdStop) {
        seqEntries.push({
          excelRow, rawBatch: rawCells[batchColIdx], parsedBatch: parsedVals[batchColIdx],
          effectiveYear, meaningfulCount, hasBatchFormulaErr,
        });
      }
    }
  }

  if (checkBatchSeq && seqEntries.length > 0) {
    analyzeBatchSequence(seqEntries, columns, batchColIdx, colMapping, (entry, sev, col, raw, msg, colLetter, batchCtx) => {
      issues.push(makeIssue(item, actualSheetName, entry.excelRow, sev, col, raw, msg, colLetter, entry.effectiveYear, batchCtx));
    });
  }

  return { sheetName: actualSheetName, totalRowsScanned, issues };
}

module.exports = { scanExcelTable };
