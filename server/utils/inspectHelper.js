const xlsx = require('xlsx');
const { TABLE_COLUMNS_MAP, TABLE_METADATA } = require('../tableConfig');
const { normHeader, matchColumns1to1, scoreTableMatch } = require('./headerMatcher');
const { excelValueToString } = require('./excelDateHelper');
const { validateExcelMagicBytes } = require('./excelMagic');
const { resolveTwinTableByContent, getSiblingTables } = require('./uploadTowerDetector');

function findSheetAndColMapping(workbook, tableName, expectedCols, targetSheetName) {
  let bestSheet = null;
  let bestHeaderRow = 0;
  let bestColMapping = [];
  let bestMatchCount = -1;
  const normExpected = expectedCols.map(normHeader);

  const preferredSheet = targetSheetName || TABLE_METADATA[tableName]?.targetSheet;
  let candidateSheets = workbook.SheetNames;
  if (preferredSheet && workbook.SheetNames.includes(preferredSheet)) {
    candidateSheets = [preferredSheet];
  } else if (preferredSheet) {
    const found = workbook.SheetNames.find(s => s.toLowerCase().trim() === preferredSheet.toLowerCase().trim())
      || workbook.SheetNames.find(s => s.toLowerCase().includes(preferredSheet.toLowerCase()));
    if (found) candidateSheets = [found];
  }

  for (const sName of candidateSheets) {
    const sheet = workbook.Sheets[sName];
    if (!sheet || !sheet['!ref']) continue;
    const range = xlsx.utils.decode_range(sheet['!ref']);
    const maxR = Math.min(range.e.r, range.s.r + 15);

    for (let R = range.s.r; R <= maxR; R++) {
      const fileHeaders = [];
      for (let C = range.s.c; C <= range.e.c; C++) {
        const cell = sheet[xlsx.utils.encode_cell({ r: R, c: C })];
        fileHeaders.push({ col: C, norm: normHeader(cell ? String(cell.v).trim() : '') });
      }

      const normFile = fileHeaders.map((h) => h.norm);
      const { mapping, totalMatched } = matchColumns1to1(normExpected, normFile);

      // Translate file index back to absolute column C
      const colMapping = mapping.map((fIdx) => (fIdx !== -1 ? fileHeaders[fIdx].col : -1));

      if (totalMatched > bestMatchCount) {
        bestMatchCount = totalMatched;
        bestSheet = sheet;
        bestHeaderRow = R;
        bestColMapping = colMapping;
      }
    }
  }

  return { sheet: bestSheet, headerRow: bestHeaderRow, colMapping: bestColMapping, matchedCount: bestMatchCount };
}

function inspectExcelWorkbook(buffer, pic, tower, fileName = '', overrideTable = null) {
  const isCsv = !validateExcelMagicBytes(buffer);
  const workbook = isCsv ? xlsx.read(buffer.toString('utf8').replace(/^\uFEFF/, ''), { type: 'string', sheetRows: 40, raw: true }) : xlsx.read(buffer, { type: 'buffer', sheetRows: 40, cellDates: true, cellNF: true, cellText: true });
  const csvLineCount = isCsv ? buffer.toString('utf8').split(/\r?\n/).filter((l) => l.trim() !== '').length : 0;
  const candidates = (overrideTable && TABLE_METADATA[overrideTable]) ? [TABLE_METADATA[overrideTable]] : Object.values(TABLE_METADATA);
  const activePic = pic && pic !== 'Semua' ? String(pic).toLowerCase() : null;
  const activeTower = tower && tower !== 'Semua' && tower !== 'Non-Tower' && tower !== 'Non-Tower / Semua' ? String(tower).toLowerCase() : null;

  let best = { table: null, score: -999, sheetName: '', headerRow: 0, rawHeaders: [], totalRows: 0 };

  for (const sName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sName];
    if (!sheet || !sheet['!ref']) continue;
    const range = xlsx.utils.decode_range(sheet['!ref']);
    const fullRange = sheet['!fullref'] ? xlsx.utils.decode_range(sheet['!fullref']) : range;
    const maxR = Math.min(range.e.r, range.s.r + 15);

    for (let R = range.s.r; R <= maxR; R++) {
      const headers = [];
      for (let C = range.s.c; C <= range.e.c; C++) {
        const cell = sheet[xlsx.utils.encode_cell({ r: R, c: C })];
        headers.push(cell ? String(cell.v).trim() : '');
      }
      const normHeaders = headers.map(normHeader);
      if (normHeaders.filter(Boolean).length === 0) continue;

      for (const cand of candidates) {
        const expectedCols = TABLE_COLUMNS_MAP[cand.key] || [];
        const matchResult = scoreTableMatch(cand, expectedCols, normHeaders, sName, activePic, activeTower, fileName);

        if (matchResult.score > best.score) {
          best = {
            table: cand,
            score: matchResult.score,
            matchPercentage: matchResult.matchPercentage,
            matchedCount: matchResult.totalMatched,
            missingCount: matchResult.missingCount,
            sheetName: sName,
            headerRow: R,
            rawHeaders: headers,
            totalRows: (!sheet['!fullref'] && isCsv) ? Math.max(0, csvLineCount - (R + 1)) : Math.max(0, fullRange.e.r - R),
          };
        }
      }
    }
  }

  if (!best.table || best.score < 10) {
    return {
      detected: false,
      valid: false,
      message: 'Format file tidak cocok dengan data tabel manapun.',
      warning: 'Peringatan: Struktur kolom tidak dikenali. Pastikan file sesuai format template PIC Santos Jaya Abadi.',
      sheetName: workbook.SheetNames[0] || '',
      totalRows: 0,
      colCount: 0,
      headers: [],
    };
  }

  if (!overrideTable && (best.table.key === 'transfer_kopi_t1' || best.table.key === 'transfer_kopi_t2')) {
    const { detectTransferKopiTowerFromSheet } = require('./transferKopiHelper');
    const resolvedKey = detectTransferKopiTowerFromSheet(workbook.Sheets[best.sheetName], best.headerRow, best.rawHeaders, xlsx);
    if (resolvedKey && TABLE_METADATA[resolvedKey]) best.table = TABLE_METADATA[resolvedKey];
  } else if (!overrideTable) {
    const resolvedTwin = resolveTwinTableByContent(best.table.key, workbook.Sheets[best.sheetName], best.headerRow, best.rawHeaders, xlsx, TABLE_METADATA);
    if (resolvedTwin && TABLE_METADATA[resolvedTwin]) best.table = TABLE_METADATA[resolvedTwin];
  }

  const expectedCols = TABLE_COLUMNS_MAP[best.table.key] || [];
  const normExpected = expectedCols.map(normHeader);
  const normHeaders = best.rawHeaders.map(normHeader);
  const { mapping } = matchColumns1to1(normExpected, normHeaders);

  const matchedCols = [];
  const missingCols = [];
  for (let i = 0; i < expectedCols.length; i++) {
    if (mapping[i] !== -1) matchedCols.push(expectedCols[i]);
    else missingCols.push(expectedCols[i]);
  }

  const matchPercentage = expectedCols.length > 0 ? Math.round((matchedCols.length / expectedCols.length) * 100) : 0;
  let warning = null;
  let isValid = true;

  if (matchPercentage < 40) {
    isValid = false;
    warning = `Peringatan: Kolom tidak cocok (${matchPercentage}% kesesuaian). ${missingCols.length} kolom wajib tidak ditemukan.`;
  } else if (missingCols.length > 0) {
    const sample = missingCols.slice(0, 4).join(', ');
    const more = missingCols.length > 4 ? ` (+${missingCols.length - 4} kolom lainnya)` : '';
    warning = `Peringatan: ${missingCols.length} kolom tidak ditemukan: ${sample}${more}`;
  }

  // Extract up to 5 genuine sample rows from the detected sheet
  const sampleRows = [];
  const targetSheet = workbook.Sheets[best.sheetName];
  if (targetSheet && targetSheet['!ref']) {
    const range = xlsx.utils.decode_range(targetSheet['!ref']);
    const startR = best.headerRow + 1;
    const maxR = Math.min(range.e.r, startR + 4);
    for (let R = startR; R <= maxR; R++) {
      const rowObj = { _status: 'new' };
      let hasData = false;
      for (let C = range.s.c; C <= range.e.c; C++) {
        const headerName = best.rawHeaders[C - range.s.c];
        if (!headerName) continue;
        const cell = targetSheet[xlsx.utils.encode_cell({ r: R, c: C })];
        const val = cell ? excelValueToString(cell.v) : '';
        if (val) hasData = true;
        rowObj[headerName] = val;
      }
      if (hasData) {
        sampleRows.push(rowObj);
      }
    }
  }

  return {
    detected: true, valid: isValid, table: best.table.key, label: best.table.label,
    flow: best.table.flow, pic: best.table.pic, tower: best.table.tower,
    sheetName: best.sheetName, headerRow: best.headerRow, totalRows: best.totalRows,
    colCount: best.rawHeaders.length, expectedColCount: expectedCols.length,
    matchPercentage, matchedCount: matchedCols.length, missingCount: missingCols.length,
    missingColumns: missingCols.slice(0, 8), warning, score: best.score,
    columns: best.rawHeaders.filter(Boolean),
    siblingTables: getSiblingTables(best.table.key, TABLE_METADATA),
    sampleRows,
    message: isValid
      ? `Terdeteksi ${best.table.pic} (${best.table.tower}) - ${best.table.label} [${matchPercentage}% cocok]`
      : `Format kolom tidak sesuai dengan ${best.table.label} (${matchPercentage}% cocok)`,
  };
}

module.exports = {
  excelValueToString,
  inspectExcelWorkbook,
  findSheetAndColMapping,
  normHeader,
};
