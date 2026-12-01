function validateExcelMagicBytes(buffer) {
  if (!buffer || buffer.length < 4) return false;
  // ZIP / OpenXML (XLSX, XLSM): 50 4B 03 04
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4B && buffer[2] === 0x03 && buffer[3] === 0x04;
  // OLE2 Compound File (XLS): D0 CF 11 E0
  const isOle = buffer[0] === 0xD0 && buffer[1] === 0xCF && buffer[2] === 0x11 && buffer[3] === 0xE0;
  return isZip || isOle;
}

function isCsvFilename(originalname = '') {
  return String(originalname || '').trim().toLowerCase().endsWith('.csv');
}

function validateCsvBuffer(buffer) {
  if (!buffer || buffer.length === 0 || validateExcelMagicBytes(buffer)) return false;
  const sampleLen = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0x00) return false;
  }
  const head = buffer.slice(0, sampleLen).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (!head) return false;
  const lower = head.slice(0, 64).toLowerCase();
  if (lower.startsWith('<?php') || lower.startsWith('<!doctype') || lower.startsWith('<html') || lower.startsWith('<script') || head.startsWith('MZ')) {
    return false;
  }
  return head.includes(',') || head.includes(';') || head.includes('\t');
}

function validateSpreadsheetUpload(buffer, originalname = '') {
  return isCsvFilename(originalname) ? validateCsvBuffer(buffer) : validateExcelMagicBytes(buffer);
}

module.exports = { validateExcelMagicBytes, validateCsvBuffer, validateSpreadsheetUpload, isCsvFilename };
