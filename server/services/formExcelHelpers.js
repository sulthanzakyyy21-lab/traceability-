const FONT_NAME = 'Times New Roman';
const THIN = { style: 'thin', color: { argb: 'FF000000' } };
const MED = { style: 'medium', color: { argb: 'FF000000' } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const GRAY_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD8D8D8' } };
const SUB_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
const BATCH_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF08A' } };
const NOTE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
const cleanPunct = (s) => String(s || '').replace(/\r/g, '').replace(/[ \t]+,/g, ',').replace(/[ \t]+$/gm, '').trim();
const fmtListVal = (s) => cleanPunct(s).replace(/,\s+/g, ',  ');

function styleCell(cell, { font = FONT_NAME, bold = false, italic = false, size = 10, fill = null, align = 'left', vAlign = 'middle', indent = 0, border = BORDER } = {}) {
  cell.border = border;
  cell.font = { name: font, size, bold, italic };
  cell.alignment = { horizontal: align, vertical: vAlign, wrapText: true, ...(indent ? { indent } : {}) };
  if (fill) cell.fill = fill;
}

function styleRange(ws, r1, c1, r2, c2, opts) {
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) styleCell(ws.getCell(r, c), opts);
}

function countWrappedLines(text, colWidth, isMono = false) {
  const s = String(text || '');
  if (!s) return 1;
  const effW = Math.max(10, Math.floor(colWidth * (isMono ? 0.9 : 1.08)));
  return s.split(/\r?\n/).reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / effW)), 0);
}

function distributeMergedHeight(ws, rStart, rEnd, neededH) {
  let curH = 0;
  for (let r = rStart; r <= rEnd; r++) curH += ws.getRow(r).height || 20;
  if (neededH > curH) {
    const extra = Math.ceil((neededH - curH) / (rEnd - rStart + 1));
    for (let r = rStart; r <= rEnd; r++) ws.getRow(r).height = (ws.getRow(r).height || 20) + extra;
  }
}

function addTwoColumnBlock(ws, leftTitle, rightTitle, rows, colWidths) {
  const hdrRow = ws.addRow([leftTitle, '', '', rightTitle, '', '']);
  const hNum = hdrRow.number;
  styleRange(ws, hNum, 1, hNum, 6, { bold: true, size: 11, fill: GRAY_FILL });
  ws.mergeCells(hNum, 1, hNum, 3); ws.mergeCells(hNum, 4, hNum, 6);
  hdrRow.height = 22;

  const startNum = hNum + 1, list = rows || [], rightSpans = [];
  for (let i = 0; i < list.length; i++) {
    const [r0 = '', r1 = '', r2 = '', r3 = ''] = list[i] || [];
    const lLbl = cleanPunct(r0), lVal = fmtListVal(r1), rLbl = cleanPunct(r2), rVal = fmtListVal(r3);
    const isSpanRight = Boolean(rLbl && !rVal && i + 1 < list.length && !list[i + 1][2] && !list[i + 1][3]);
    const isCovRight = !rLbl && !rVal && rightSpans.some((sp) => i > sp.startIdx && i <= sp.endIdx);
    if (isSpanRight) {
      let endIdx = i;
      while (endIdx + 1 < list.length && !list[endIdx + 1][2] && !list[endIdx + 1][3]) endIdx++;
      rightSpans.push({ startIdx: i, endIdx, text: rLbl });
    }
    const row = ws.addRow([lLbl, lVal ? `: ${lVal}` : (lLbl ? ': -' : ''), '', isSpanRight ? rLbl : (isCovRight ? '' : rLbl), isSpanRight || isCovRight ? '' : (rVal ? `: ${rVal}` : (rLbl ? ': -' : '')), '']);
    styleRange(ws, row.number, 1, row.number, 6, { size: 10 });
    if (lLbl) styleCell(ws.getCell(row.number, 1), { bold: true, size: 10, fill: GRAY_FILL });
    if (!isSpanRight && !isCovRight && rLbl) styleCell(ws.getCell(row.number, 4), { bold: true, size: 10, fill: GRAY_FILL });
    const maxL = Math.max(countWrappedLines(lLbl, colWidths[0]), countWrappedLines(lVal, colWidths[1] + colWidths[2]), !isSpanRight && !isCovRight ? countWrappedLines(rLbl, colWidths[3]) : 1, !isSpanRight && !isCovRight ? countWrappedLines(rVal, colWidths[4] + colWidths[5]) : 1);
    row.height = Math.max(21, maxL * 16 + 6);
  }
  for (let i = 0; i < list.length; i++) {
    const rNum = startNum + i;
    ws.mergeCells(rNum, 2, rNum, 3);
    const span = rightSpans.find((sp) => sp.startIdx === i), cov = rightSpans.some((sp) => i > sp.startIdx && i <= sp.endIdx);
    if (span) {
      const endR = startNum + span.endIdx;
      ws.mergeCells(rNum, 4, endR, 6);
      styleCell(ws.getCell(rNum, 4), { size: 9.5, italic: true, fill: NOTE_FILL, vAlign: 'top' });
      distributeMergedHeight(ws, rNum, endR, countWrappedLines(span.text, colWidths[3] + colWidths[4] + colWidths[5]) * 16 + 10);
    } else if (!cov) ws.mergeCells(rNum, 5, rNum, 6);
  }
}

function addStackedIdentityBlock(ws, rows, colWidths) {
  const list = rows || [];
  const addGrp = (title, items) => {
    const hdr = ws.addRow([title, '', '', '', '', '']);
    ws.mergeCells(hdr.number, 1, hdr.number, 6);
    styleRange(ws, hdr.number, 1, hdr.number, 6, { bold: true, size: 11, fill: GRAY_FILL });
    hdr.height = 22;
    for (const [lbl, val] of items) {
      const l = cleanPunct(lbl), v = fmtListVal(val);
      if (!l && !v) continue;
      if (l.startsWith('Note:')) {
        const nr = ws.addRow([l, '', '', '', '', '']);
        ws.mergeCells(nr.number, 1, nr.number, 6);
        styleRange(ws, nr.number, 1, nr.number, 6, { size: 9.5, italic: true, fill: NOTE_FILL, vAlign: 'top' });
        nr.height = Math.max(38, countWrappedLines(l, 180, false) * 15 + 8);
        continue;
      }
      const r = ws.addRow([l, v ? `: ${v}` : ': -', '', '', '', '']);
      ws.mergeCells(r.number, 2, r.number, 6);
      styleRange(ws, r.number, 1, r.number, 6, { size: 10 });
      styleCell(ws.getCell(r.number, 1), { bold: true, size: 10, fill: GRAY_FILL });
      r.height = Math.max(20, countWrappedLines(v, colWidths[1] + 60, false) * 15 + 5);
    }
  };
  addGrp('Identitas Produk (Backward)', list.map((r) => [r[0], r[1]]));
  ws.addRow([]).height = 8;
  addGrp('Identitas Bahan / Proses (Forward)', list.map((r) => [r[2], r[3]]));
}

function formatChecklistLines(lines) {
  const parsed = lines.map((ln) => {
    const m = String(ln || '').match(/^(.+?)\s+—\s+(.+)$/);
    return m ? { left: m[1].trim(), right: m[2].trim() } : { left: String(ln || '').trim(), right: '' };
  });
  const targetCol = Math.min(92, Math.max(50, ...parsed.filter((p) => p.right).map((p) => p.left.length))) + 3;
  return parsed.map((p) => (!p.right ? `   ${p.left}` : `   ${p.left}${' '.repeat(Math.max(2, targetCol - p.left.length))}${p.right}`));
}

function expandFlowRows(flowRows, maxImgPxW = 860) {
  const out = [], spanMap = new Array(flowRows.length).fill(1);
  for (let i = 0; i < flowRows.length; i++) {
    const fr = flowRows[i], lbl = cleanPunct(fr.label), val = fmtListVal(fr.value || '-');
    const imgs = Array.isArray(fr.images) && fr.images.length
      ? fr.images.filter((im) => im?.imageBase64 && im.imageWidth && im.imageHeight)
      : (fr.imageBase64 && fr.imageWidth && fr.imageHeight ? [{ title: '', imageBase64: fr.imageBase64, imageWidth: fr.imageWidth, imageHeight: fr.imageHeight }] : []);
    if (imgs.length) {
      let added = 1;
      out.push({ ...fr, _desc: `${lbl} :`, _mono: false, _chkHdr: true, _origIdx: i });
      imgs.forEach((im, mIdx) => {
        const ratio = Math.min(1, maxImgPxW / im.imageWidth);
        const drawW = Math.round(im.imageWidth * ratio), drawH = Math.round(im.imageHeight * ratio);
        const neededPt = Math.round(drawH * 0.75) + 24;
        const imgRows = Math.max(1, Math.ceil(neededPt / 300)), eachH = Math.ceil(neededPt / imgRows);
        if (im.title) {
          out.push({ flowName: '', flowRowSpan: 0, blockRowSpan: 0, isHeader: false, _desc: `Mesin: ${cleanPunct(im.title)}`, _subImgLbl: true, _mono: false, docs: '', pic: '', _origIdx: -1 });
          added += 1;
        }
        for (let k = 0; k < imgRows; k++) {
          out.push({
            flowName: '', flowRowSpan: 0, blockRowSpan: 0, isHeader: false, _desc: '', _mono: false,
            _imgH: eachH, _imgMerge: k === 0 ? imgRows : 0, _chkLast: mIdx === imgs.length - 1 && k === imgRows - 1,
            ...(k === 0 ? { _img: { base64: im.imageBase64, drawW, drawH, rows: imgRows } } : {}),
            docs: '', pic: '', _origIdx: -1,
          });
        }
        added += imgRows;
      });
      spanMap[i] = added;
      continue;
    }
    const lines = !fr.isHeader && val.includes('\n') ? val.split('\n').map((l) => l.trim()).filter(Boolean) : null;
    if (!lines || lines.length <= 1) {
      const isBoldVal = !fr.isHeader && val !== '-' && !val.startsWith('Data tidak ditemukan');
      const _rich = !fr.isHeader ? [{ text: `${lbl} : `, font: { name: FONT_NAME, size: 10, bold: false } }, { text: val, font: { name: FONT_NAME, size: 10, bold: isBoldVal } }] : null;
      out.push({ ...fr, _desc: fr.isHeader ? lbl : `${lbl} : ${val}`, _rich, _mono: false, _origIdx: i });
    } else {
      spanMap[i] = 1 + lines.length;
      out.push({ ...fr, _desc: `${lbl} :`, _mono: false, _chkHdr: true, _origIdx: i });
      formatChecklistLines(lines).forEach((ln, lIdx) => out.push({ flowName: '', flowRowSpan: 0, blockRowSpan: 0, isHeader: false, _desc: ln, _mono: true, _chkLast: lIdx === lines.length - 1, docs: '', pic: '', _origIdx: -1 }));
    }
  }
  const startOfOrig = [];
  out.forEach((r, idx) => { if (r._origIdx >= 0) startOfOrig[r._origIdx] = idx; });
  for (let i = 0; i < flowRows.length; i++) {
    const o = out[startOfOrig[i]];
    if (flowRows[i].flowRowSpan > 0) o.flowRowSpan = spanMap.slice(i, i + flowRows[i].flowRowSpan).reduce((a, b) => a + b, 0);
    if (flowRows[i].blockRowSpan > 0) o.blockRowSpan = spanMap.slice(i, i + flowRows[i].blockRowSpan).reduce((a, b) => a + b, 0);
  }
  return out;
}

const EMU_PX = 9525;
function placeImageInRows(wb, ws, img, startRow, colIdx0) {
  const imgId = wb.addImage({ base64: img.base64, extension: 'png' });
  const colPx = Math.floor((ws.getColumn(colIdx0 + 1).width || 10) * 7 + 5);
  const wPx = Math.min(img.drawW, colPx - 10);
  const hPx = img.drawH;
  let remaining = 4 + hPx, r = startRow, endOff = 0;
  const lastRow = startRow + (img.rows || 1) - 1;
  for (; r <= lastRow; r++) {
    const rowPx = Math.round(((ws.getRow(r).height || 20) * 4) / 3);
    if (remaining <= rowPx - 3 || r === lastRow) { endOff = Math.min(remaining, rowPx - 3); break; }
    remaining -= rowPx;
  }
  ws.addImage(imgId, {
    tl: { nativeCol: colIdx0, nativeColOff: 5 * EMU_PX, nativeRow: startRow - 1, nativeRowOff: 4 * EMU_PX },
    br: { nativeCol: colIdx0, nativeColOff: (5 + wPx) * EMU_PX, nativeRow: r - 1, nativeRowOff: Math.max(EMU_PX, endOff * EMU_PX) },
    editAs: 'twoCell',
  });
}

module.exports = {
  FONT_NAME, THIN, MED, BORDER, GRAY_FILL, SUB_FILL, BATCH_FILL,
  cleanPunct, styleCell, styleRange, countWrappedLines, distributeMergedHeight,
  addTwoColumnBlock, addStackedIdentityBlock, expandFlowRows, placeImageInRows,
};
