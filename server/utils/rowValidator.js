/**
 * rowValidator.js
 * Validasi baris tunggal & konsisten untuk Import Rejection & Scanner.
 * Memastikan baris template kosong & data Hari Ini (H) tidak spamming error.
 * Standar SJA-PRAS v1.0: < 200 baris.
 */

const { getTodayWibDateString, parseNormalizedDate, isCorruptedDateString } = require('../services/scannerHelpers');

function isTemplateOrEmptyCell(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  if (!s || s === '-' || /^0+(?:[.,]0+)?\s*%?$/.test(s) || s === '00:00:00' || s === '0:00:00') return true;
  if (s.startsWith('=') || s.startsWith('1899') || s.startsWith('1900') || s.startsWith('0000-00-00')) return true;
  if (s.startsWith('30/12/1899') || s.startsWith('12/30/1899') || s.startsWith('00/01/1900') || s.startsWith('1/0/1900')) return true;
  if (s === '1/0/00' || s === '0/0/00' || s.includes('/00/') || /^\d{4}-00(-00)?/.test(s) || /-00-/.test(s) || s.endsWith('-00')) return true;
  return false;
}

function isSequenceNumberColumn(colName) {
  if (!colName) return false;
  const c = colName.toLowerCase().trim();
  return c === 'id_no' || c === 'no' || c === 'no.' || c === 'nomor' || c === 'no_urut' || c === '#' || c === 'seq' || c === 'id_keluar' || c === 'id_masuk';
}

function isCarryForwardBalanceColumn(colName) {
  if (!colName) return false;
  const c = colName.toLowerCase().trim().replace(/\s+/g, '_');
  return /^(karton|plastik|inner).*(awal|akhir)$/.test(c) || /^saldo/.test(c);
}

function hasRealOperationalData(rowVals, columns) {
  if (!Array.isArray(rowVals)) return false;
  const cols = Array.isArray(columns) ? columns : [];
  
  let nonSequenceMeaningfulCount = 0;
  let hasBatchOrProduct = false;
  let hasMeasurement = false;

  for (let i = 0; i < rowVals.length; i++) {
    const val = rowVals[i];
    if (isTemplateOrEmptyCell(val)) continue;

    const colName = (cols[i] || '').toLowerCase().trim();
    if (isSequenceNumberColumn(colName) || isCarryForwardBalanceColumn(colName)) {
      continue;
    }

    if (colName.includes('tanggal') || colName.includes('date') || colName.includes('tgl') || colName.includes('stamp')) {
      const s = String(val).trim();
      if (s.startsWith('1899') || s.startsWith('1900') || s.startsWith('30/12/1899') || s.startsWith('00/01/1900') || s.startsWith('1/0/1900') || s.startsWith('0000-00-00')) {
        continue;
      }
    }

    nonSequenceMeaningfulCount++;

    if (colName.includes('batch') || colName.includes('produk') || colName.includes('product') || colName.includes('item')) {
      hasBatchOrProduct = true;
    }
    if (
      colName.includes('ph') || colName.includes('ts') || colName.includes('tds') ||
      colName.includes('brix') || colName.includes('mesh') || colName.includes('suhu') ||
      colName.includes('temp') || colName.includes('kadar') || colName.includes('air') ||
      colName.includes('level') || colName.includes('box') || colName.includes('kg') ||
      colName.includes('volume') || colName.includes('tekanan') || colName.includes('flow')
    ) {
      hasMeasurement = true;
    }
  }

  return hasBatchOrProduct || hasMeasurement || nonSequenceMeaningfulCount >= 2;
}

function isPureTemplateRow(rowVals, columns) {
  if (!Array.isArray(rowVals)) return true;
  if (!columns || columns.length === 0) {
    let count = 0;
    for (const v of rowVals) {
      if (!isTemplateOrEmptyCell(v)) count++;
    }
    return count === 0;
  }
  return !hasRealOperationalData(rowVals, columns);
}

function countMeaningfulCells(rowVals) {
  if (!Array.isArray(rowVals)) return 0;
  let count = 0;
  for (const v of rowVals) {
    if (!isTemplateOrEmptyCell(v)) count++;
  }
  return count;
}

function isValidStamp(val) {
  if (!val) return false;
  const s = String(val).trim();
  if (isTemplateOrEmptyCell(s)) return false;
  return /^\d{4}-\d{2}-\d{2}/.test(s) && !s.startsWith('1899') && !s.startsWith('1900') && !s.includes('/0/');
}

function hasKeyProductionData(rowVals, columns) {
  return hasRealOperationalData(rowVals, columns);
}

function shouldLogImportRejection({ rowVals, columns, effDate, todayStr = getTodayWibDateString() }) {
  if (isPureTemplateRow(rowVals, columns)) return false;
  if (effDate && todayStr && effDate >= todayStr) return false;
  return hasRealOperationalData(rowVals, columns);
}

function isNonProductionEventRow(tableName, rawCells, columns) {
  if (!tableName || !Array.isArray(rawCells) || !Array.isArray(columns)) return false;
  const getVal = (re) => {
    const idx = columns.findIndex((c) => re.test(String(c || '').trim()));
    return idx !== -1 && rawCells[idx] != null ? String(rawCells[idx]).trim() : '';
  };
  const hasPosNum = (re) => columns.some((c, idx) => {
    if (!re.test(String(c || '').trim()) || rawCells[idx] == null) return false;
    const n = parseFloat(String(rawCells[idx]).replace(',', '.'));
    return Number.isFinite(n) && n > 0;
  });

  if (tableName.startsWith('extraction_')) {
    if (hasPosNum(/(amount|ts).*(aroma|hydrolysis)/i)) return false;
    const eventText = [
      getVal(/^mode$/i), getVal(/^degassing$/i), getVal(/^perculator$/i),
      getVal(/^batch of extraction$/i), getVal(/destination tank/i), getVal(/keter/i),
    ].join(' ');
    return /\b(stop|stop\s*total|stopntotal|klik\s*start|start\s*ekstraksi|off|cip)\b/i.test(eventText)
      || /^start$/i.test(getVal(/^degassing$/i));
  }

  if (tableName.startsWith('evaporation_')) {
    const sepTank = getVal(/^separated\s*tank$/i);
    if (/^(cip|h20|h2o|stop|off|air)$/i.test(sepTank)) return true;
    const ket = getVal(/keter/i);
    if (/\b(cip|change\s*mode|changemode|stop|flushing)\b/i.test(ket) && !hasPosNum(/^(ts\s|pure aroma)/i)) {
      return true;
    }
  }
  return false;
}

module.exports = {
  isTemplateOrEmptyCell,
  countMeaningfulCells,
  isPureTemplateRow,
  isValidStamp,
  hasKeyProductionData,
  hasRealOperationalData,
  shouldLogImportRejection,
  isNonProductionEventRow,
};
