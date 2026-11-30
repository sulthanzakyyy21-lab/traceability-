function validateExcelMagicBytes(buffer) {
  if (!buffer || buffer.length < 4) return false;
  // ZIP / OpenXML (XLSX, XLSM): 50 4B 03 04
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4B && buffer[2] === 0x03 && buffer[3] === 0x04;
  // OLE2 Compound File (XLS): D0 CF 11 E0
  const isOle = buffer[0] === 0xD0 && buffer[1] === 0xCF && buffer[2] === 0x11 && buffer[3] === 0xE0;
  return isZip || isOle;
}

module.exports = { validateExcelMagicBytes };
