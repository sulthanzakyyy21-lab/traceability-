const ExcelJS = require('exceljs');
const {
  FONT_NAME, THIN, MED, BORDER, GRAY_FILL, SUB_FILL, BATCH_FILL,
  cleanPunct, styleCell, styleRange, countWrappedLines, distributeMergedHeight,
  addTwoColumnBlock, addStackedIdentityBlock, expandFlowRows, placeImageInRows,
} = require('./formExcelHelpers');

async function buildFormWorkbook(data) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('1', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true } });
  const colWidths = [26, 118, 38, 27, 20, 22];
  ws.columns = colWidths.map((width) => ({ width }));

  ws.addRow(['PT. SANTOS JAYA ABADI', 'FORM', '', '', 'Dokumen No.', ': F/QC/01.030']);
  ws.addRow(['', '', '', '', 'Rev. No.', ': 01']);
  ws.addRow([`LAPORAN TRACEABILITY${data.woCode ? ` — ${data.woCode}` : ''}${data.batch ? ` (${data.batch})` : ''}`, '', '', '', 'Halaman', ': 1/2']);
  ws.addRow(['', '', '', '', 'Berlaku Tgl.', ': 15/06/2026']);
  styleRange(ws, 1, 1, 4, 6, { size: 11 });
  ws.mergeCells('A1:A2'); ws.mergeCells('B1:D2'); ws.mergeCells('A3:D4');
  styleCell(ws.getCell('A1'), { bold: true, size: 12, align: 'center' });
  styleCell(ws.getCell('B1'), { bold: true, size: 14, align: 'center' });
  styleCell(ws.getCell('A3'), { bold: true, size: 14, align: 'center' });
  for (let r = 1; r <= 4; r++) { styleCell(ws.getCell(r, 5), { bold: true, size: 10.5 }); styleCell(ws.getCell(r, 6), { bold: r === 1, size: 10.5 }); ws.getRow(r).height = 20; }
  ws.addRow([]).height = 8;

  addTwoColumnBlock(ws, 'Informasi Pelaksanaan Traceability', 'Approval', data.infoRows, colWidths);
  ws.addRow([]).height = 8;
  addStackedIdentityBlock(ws, data.identityRows, colWidths);
  ws.addRow([]).height = 10;

  const tblHdr = ws.addRow(['Flow Process', 'Penjelasan Proses', 'Nomor & Judul\nDokumen', 'PIC', 'Temuan', 'Saran Perbaikan']);
  styleRange(ws, tblHdr.number, 1, tblHdr.number, 6, { bold: true, size: 11, fill: GRAY_FILL, align: 'center' });
  tblHdr.height = 34;

  const expanded = expandFlowRows(data.flowRows || [], Math.round(colWidths[1] * 6.8));
  const maxChkLen = Math.max(0, ...expanded.filter((r) => r._mono).map((r) => r._desc.length));
  if (maxChkLen > 0) ws.getColumn(2).width = Math.min(176, Math.max(118, maxChkLen + 8));
  const col2W = ws.getColumn(2).width;

  const flowStart = tblHdr.number + 1;
  for (let i = 0; i < expanded.length; i++) {
    const fr = expanded[i];
    const row = ws.addRow([fr.flowName || '', fr._desc, cleanPunct(fr.docs), cleanPunct(fr.pic), '', '']);
    styleRange(ws, row.number, 1, row.number, 6, { size: 10 });
    styleCell(ws.getCell(row.number, 1), { bold: true, size: 11, align: 'center' });
    const isImgRow = Boolean(fr._imgH);
    const isSubImg = Boolean(fr._subImgLbl);
    const b2 = (fr._mono || isImgRow || isSubImg) ? { left: THIN, right: THIN, ...(fr._chkLast ? { bottom: THIN } : {}) } : (fr._chkHdr ? { top: THIN, left: THIN, right: THIN } : BORDER);
    const c2 = ws.getCell(row.number, 2);
    const isBatchRow = !fr.isHeader && !fr._mono && !isImgRow && !isSubImg && cleanPunct(fr.label) === 'No. Batch';
    styleCell(c2, { font: fr._mono ? 'Consolas' : FONT_NAME, bold: Boolean(fr.isHeader || isBatchRow || isSubImg), italic: isSubImg, size: fr._mono ? 9 : (isSubImg ? 9.5 : 10), fill: isBatchRow ? BATCH_FILL : (fr.isHeader ? SUB_FILL : null), indent: (fr._mono || isSubImg) ? 1 : 0, border: b2 });
    if (fr._rich) c2.value = { richText: fr._rich };
    row.height = isImgRow ? fr._imgH : (isSubImg ? 18 : (fr._mono ? Math.max(14.5, countWrappedLines(fr._desc, col2W - 4, true) * 13 + 2) : Math.max(isBatchRow ? 28 : (fr.isHeader ? 21 : 17), countWrappedLines(fr._desc, col2W, false) * 14.5 + 3)));
    styleCell(ws.getCell(row.number, 3), { size: 9.5, indent: 1 });
    styleCell(ws.getCell(row.number, 4), { bold: true, size: 10, align: 'center' });
  }

  const flowEnd = flowStart + expanded.length - 1;
  let lastFlowEnd = flowStart - 1, lastBlkEnd = flowStart - 1;
  for (let i = 0; i < expanded.length; i++) {
    const fr = expanded[i], rIdx = flowStart + i;
    if (fr._imgMerge > 1) ws.mergeCells(rIdx, 2, Math.min(flowEnd, rIdx + fr._imgMerge - 1), 2);
    if (fr.flowRowSpan > 1 && rIdx > lastFlowEnd) {
      const endR = Math.min(flowEnd, rIdx + fr.flowRowSpan - 1);
      if (endR > rIdx) { ws.mergeCells(rIdx, 1, endR, 1); lastFlowEnd = endR; }
      for (let c = 1; c <= 6; c++) { ws.getCell(rIdx, c).border = { ...ws.getCell(rIdx, c).border, top: MED }; ws.getCell(endR, c).border = { ...ws.getCell(endR, c).border, bottom: MED }; }
    }
    if (fr.blockRowSpan > 1 && rIdx > lastBlkEnd) {
      const endR = Math.min(flowEnd, rIdx + fr.blockRowSpan - 1);
      if (endR > rIdx) { [3, 4, 5, 6].forEach((c) => ws.mergeCells(rIdx, c, endR, c)); lastBlkEnd = endR; distributeMergedHeight(ws, rIdx, endR, countWrappedLines(fr.docs, colWidths[2]) * 16 + 10); }
    }
  }
  expanded.forEach((fr, i) => { if (fr._img) placeImageInRows(wb, ws, fr._img, flowStart + i, 1); });
  ws.addRow([]).height = 12;

  if (Array.isArray(data.signatures) && data.signatures.length) {
    const fmtSig = (s) => `${cleanPunct(s.role)}\n\n\n( ${cleanPunct(s.name) || '-'} )\n${cleanPunct(s.title)}`;
    const sigs = data.signatures.slice(0, 4);
    const sigRow = ws.addRow(sigs.length === 4 ? [fmtSig(sigs[0]), fmtSig(sigs[1]), fmtSig(sigs[2]), fmtSig(sigs[3]), '', ''] : sigs.map(fmtSig));
    styleRange(ws, sigRow.number, 1, sigRow.number, 6, { size: 10, align: 'center', vAlign: 'middle' });
    if (sigs.length === 4) ws.mergeCells(sigRow.number, 4, sigRow.number, 6);
    sigRow.height = Math.max(108, Math.max(...sigs.map((s) => countWrappedLines(fmtSig(s), 26))) * 16 + 18);
  }
  if (data.footerText) {
    const fRow = ws.addRow([cleanPunct(data.footerText)]);
    ws.mergeCells(fRow.number, 1, fRow.number, 6);
    fRow.getCell(1).font = { name: FONT_NAME, size: 9, italic: true };
    fRow.height = 18;
  }

  const wsRmw = wb.addWorksheet('RMW'); wsRmw.columns = [{ width: 48 }, { width: 48 }];
  styleRange(wsRmw, 1, 1, 1, 2, { bold: true, size: 10, fill: GRAY_FILL, align: 'center' });
  wsRmw.getRow(1).values = ['BUKTI PENERIMAAN BAHAN, SURAT JALAN TRUCK, FORM PENGECEKAN BAHAN', 'BUKTI SERAH TERIMA BAHAN KE UPBM & FORM PENGAMBILAN BARANG GBB'];
  wsRmw.getRow(1).height = 28;
  const wsFgw = wb.addWorksheet('FGW'); wsFgw.columns = [{ width: 34 }, { width: 48 }, { width: 34 }];
  wsFgw.addRow(['1. Surat Jalan Antar Gudang', '2. F-SC-02.2 Rencana Pengiriman & Pengambilan Barang Jadi', '3. F-SC-02.4 Checklist Pengiriman']).height = 28;
  styleRange(wsFgw, 1, 1, 1, 3, { bold: true, size: 10, fill: GRAY_FILL, align: 'center' });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
module.exports = { buildFormWorkbook };
