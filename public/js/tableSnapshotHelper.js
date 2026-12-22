window.sjaTableSnapshot = (function () {
  function defaultFormat(val, col) {
    if (val === null || val === undefined || val === '') return '-';
    const s = String(val).trim();
    const lc = String(col || '').toLowerCase();
    if (!isNaN(Number(s)) && Number(s) > 30000 && Number(s) < 60000 && (lc.includes('tanggal') || lc.includes('stamp'))) {
      const d = new Date(Math.round((Number(s) - 25569) * 86400 * 1000));
      const p = (n) => String(n).padStart(2, '0');
      return lc.includes('stamp')
        ? `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
        : `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
    }
    return s;
  }

  function wrapHeader(ctx, text, maxW) {
    const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
    const maxLines = 4;
    const lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxW && cur) {
        if (lines.length === maxLines - 1) {
          cur = `${cur} ${words.slice(i).join(' ')}`;
          break;
        }
        lines.push(cur);
        cur = w;
      } else cur = test;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  function measureSection(ctx, cols, rows, fmt, padX) {
    const hdrFont = 'bold 10.5px Consolas, Arial, sans-serif';
    const bodyFont = '10.5px Consolas, Arial, sans-serif';
    ctx.font = bodyFont;
    const charW = ctx.measureText('0').width || 6.1;
    const formattedRows = rows.map((r) => cols.map((c) => String(fmt(r[c], c) ?? '-')));
    const colWidths = cols.map((c, ci) => {
      const hdrW = Math.min(135, Math.max(48, String(c).length * charW * 0.65 + padX * 2));
      let maxLen = 0;
      for (let ri = 0; ri < formattedRows.length; ri++) {
        const len = formattedRows[ri][ci].length;
        if (len > maxLen) maxLen = len;
      }
      const bodyW = Math.min(200, maxLen * charW + padX * 2);
      return Math.ceil(Math.max(hdrW, bodyW));
    });
    ctx.font = hdrFont;
    const hdrLines = cols.map((c, ci) => wrapHeader(ctx, c, colWidths[ci] - padX * 2));
    const hdrH = Math.max(24, Math.max(...hdrLines.map((l) => l.length)) * 13 + 10);
    const rowH = 19;
    const width = colWidths.reduce((a, b) => a + b, 0);
    const height = hdrH + rows.length * rowH;
    return { cols, formattedRows, colWidths, hdrLines, hdrH, rowH, width, height };
  }

  function drawSection(ctx, sec, startY, padX) {
    const hdrFont = 'bold 10.5px Consolas, Arial, sans-serif';
    const bodyFont = '10.5px Consolas, Arial, sans-serif';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(1, startY, sec.width, sec.hdrH);
    ctx.font = hdrFont;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F172A';
    let x = 1;
    const colX = [];
    sec.cols.forEach((_, ci) => {
      const w = sec.colWidths[ci];
      colX.push(x);
      const lines = sec.hdrLines[ci];
      for (let li = 0; li < lines.length; li++) {
        ctx.fillText(lines[li], x + padX, startY + (sec.hdrH / (lines.length + 1)) * (li + 1), w - padX * 2);
      }
      x += w;
    });
    colX.push(x);

    // Batched zebra stripes
    ctx.fillStyle = '#F8FAFC';
    for (let ri = 1; ri < sec.formattedRows.length; ri += 2) {
      ctx.fillRect(1, startY + sec.hdrH + ri * sec.rowH, sec.width, sec.rowH);
    }

    // Batched body grid lines (1 stroke instead of rows*cols strokeRect calls)
    const bodyTop = startY + sec.hdrH;
    const bodyBot = startY + sec.height;
    ctx.beginPath();
    for (let ri = 1; ri <= sec.formattedRows.length; ri++) {
      const y = bodyTop + ri * sec.rowH;
      ctx.moveTo(1, y); ctx.lineTo(1 + sec.width, y);
    }
    for (let ci = 0; ci < colX.length; ci++) {
      ctx.moveTo(colX[ci], bodyTop); ctx.lineTo(colX[ci], bodyBot);
    }
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Batched header grid lines
    ctx.beginPath();
    ctx.rect(1, startY, sec.width, sec.hdrH);
    for (let ci = 1; ci < colX.length - 1; ci++) {
      ctx.moveTo(colX[ci], startY); ctx.lineTo(colX[ci], bodyTop);
    }
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Body text
    ctx.font = bodyFont;
    ctx.fillStyle = '#0F172A';
    for (let ri = 0; ri < sec.formattedRows.length; ri++) {
      const fr = sec.formattedRows[ri];
      const ty = bodyTop + ri * sec.rowH + sec.rowH / 2;
      for (let ci = 0; ci < fr.length; ci++) {
        ctx.fillText(fr[ci], colX[ci] + padX, ty, sec.colWidths[ci] - padX * 2);
      }
    }
  }

  function renderTablePng(columns = [], rawRows = [], formatFn, options = {}) {
    const cols = (columns || []).filter((c) => c && !['id', 'sheet_row', '_machine'].includes(String(c).toLowerCase()));
    if (!cols.length || !rawRows?.length) return null;

    const MAX_ROWS = 300;
    const rows = rawRows.slice(0, MAX_ROWS);
    const extraCount = Math.max(0, rawRows.length - MAX_ROWS);
    const fmt = typeof formatFn === 'function' ? formatFn : defaultFormat;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const padX = 7;

    let colGroups = [cols];
    if (options.splitColumns && cols.length > 16) {
      const mid = Math.ceil(cols.length / 2);
      colGroups = [cols.slice(0, mid), cols.slice(mid)];
    }

    const sections = colGroups.map((cg) => measureSection(ctx, cg, rows, fmt, padX));
    const gapH = sections.length > 1 ? 22 : 0;
    const footerH = extraCount > 0 ? 20 : 0;
    const totalW = Math.max(...sections.map((s) => s.width)) + 2;
    const totalH = sections.reduce((sum, s) => sum + s.height, 0) + gapH * (sections.length - 1) + footerH + 2;

    const scale = Math.min(1.3, Math.max(0.85, 1900 / Math.max(1, totalW)));
    canvas.width = Math.ceil(totalW * scale);
    canvas.height = Math.ceil(totalH * scale);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, totalW, totalH);

    let curY = 1;
    sections.forEach((sec, idx) => {
      if (idx > 0) {
        ctx.fillStyle = '#F1F5F9';
        ctx.fillRect(1, curY + 2, totalW - 2, gapH - 4);
        ctx.fillStyle = '#334155';
        ctx.font = 'bold 10px Arial, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(`Lanjutan Kolom (${idx + 1}/${sections.length})`, 8, curY + gapH / 2);
        curY += gapH;
      }
      drawSection(ctx, sec, curY, padX);
      curY += sec.height;
    });

    if (extraCount > 0) {
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(1, curY, totalW - 2, footerH);
      ctx.fillStyle = '#334155';
      ctx.font = 'italic 10px Arial, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(`... dan +${extraCount} baris lainnya (total ${rawRows.length} baris di sistem)`, 8, curY + footerH / 2);
      ctx.strokeStyle = '#94A3B8';
      ctx.strokeRect(1, curY, totalW - 2, footerH);
    }

    const dataUrl = canvas.toDataURL('image/png');
    return {
      imageBase64: dataUrl.replace(/^data:image\/png;base64,/, ''),
      imageWidth: Math.round(totalW),
      imageHeight: Math.round(totalH),
    };
  }

  return { renderTablePng };
})();
