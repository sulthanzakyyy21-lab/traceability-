window.sjaFormDownload = (function () {
  function sanitizePart(val) {
    return String(val || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  function buildBaseFilename({ batch, woCode } = {}) {
    const parts = ['Form_F-QC-01.030'];
    const b = sanitizePart(batch);
    const w = sanitizePart(woCode);
    if (b) parts.push(b);
    if (w) parts.push(w);
    return parts.join('_');
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getExportStyles(forWord) {
    return `
      @page { size: A4 portrait; margin: 10mm; }
      * { box-sizing: border-box; }
      body { margin: 0; padding: ${forWord ? '0' : '16px'}; background: #ffffff; color: #000000; font-family: 'Times New Roman', Times, serif; font-size: 10.5pt; line-height: 1.35; }
      #form-document { width: 100%; background: #ffffff; color: #000000; border: 1.5px solid #000000; padding: 12px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
      .doc-top-table td, .doc-subtable td, .doc-subtable th, .flow-table td, .flow-table th, .sig-table td { border: 1px solid #000000; padding: 4px 6px; vertical-align: top; color: #000000; font-size: 9.5pt; }
      .doc-top-table td { vertical-align: middle; }
      .bg-cell-header { background: #e5e5e5; font-weight: bold; text-transform: uppercase; text-align: left; }
      .flow-table { table-layout: fixed; }
      .flow-table th { background: #000000; color: #ffffff; font-weight: bold; text-align: center; padding: 5px 4px; }
      .flow-name-cell { background: #f5f5f5; font-weight: bold; vertical-align: top; }
      .proc-header-cell { background: #f5f5f5; }
      .proc-header-title { font-weight: bold; text-decoration: underline; }
      ${forWord ? '.proc-row-line { display: block; margin: 0; } .proc-label { font-weight: normal; } .proc-colon { font-weight: bold; margin: 0 3px; } .proc-value-active { font-weight: bold; }' : '.proc-row-line { display: flex; align-items: baseline; width: 100%; } .proc-label { width: 34%; flex-shrink: 0; } .proc-colon { width: 12px; text-align: center; font-weight: bold; flex-shrink: 0; } .proc-value { flex: 1; } .proc-value-active { font-weight: 600; }'}
      .proc-checklist-block { display: block; width: 100%; }
      .proc-checklist-header { display: block; }
      .proc-checklist-header .proc-label { width: auto; }
      .proc-checklist-lines { margin-top: 3px; }
      ${forWord ? '.proc-checklist-item { display: block; padding: 1px 0; border-bottom: 1px dotted #cccccc; font-size: 9pt; } .pci-name { font-weight: bold; } .pci-date { margin: 0 6px; font-family: Consolas, monospace; } .pci-metrics { font-family: Consolas, monospace; }' : '.proc-checklist-item { display: grid; grid-template-columns: minmax(105px, 1.4fr) 70px minmax(135px, 1.25fr); column-gap: 8px; align-items: baseline; padding: 2px 0; border-bottom: 1px dotted #cccccc; font-size: 8.8pt; line-height: 1.35; } .proc-checklist-item:last-child { border-bottom: none; } .pci-name { font-weight: 600; } .pci-date, .pci-metrics { font-family: Consolas, monospace; white-space: nowrap; }'}
      .batch-badge-pill { display: inline-block; padding: 0 4px; font-size: 8.5pt; font-weight: bold; border: 1px solid #000000; margin-left: 4px; }
      .doc-badge-item { margin-bottom: 2px; }
      .pic-cell, .temuan-cell, .saran-cell { text-align: center; vertical-align: middle; }
      .pic-tag { font-weight: bold; text-transform: uppercase; }
      .sig-table td { width: 25%; text-align: center; padding: 6px; }
      .sig-space { height: 48px; border-bottom: 1px solid #000000; margin: 6px 0; }
      .text-center { text-align: center; }
      .text-left { text-align: left; }
      .font-bold, .font-semibold, strong { font-weight: bold; }
      .italic { font-style: italic; }
      .uppercase { text-transform: uppercase; }
      .whitespace-pre-line { white-space: pre-line; }
      .mt-1 { margin-top: 4px; }
      .mt-3 { margin-top: 10px; }
      .mt-4 { margin-top: 12px; }
      .mb-4 { margin-bottom: 12px; }
      .print-only { display: inline !important; }
      .no-print { display: none !important; }
      .doc-toolbar { margin-bottom: 12px; text-align: right; font-family: sans-serif; }
      .doc-print-btn { padding: 7px 14px; font-size: 12px; font-weight: bold; background: #0f625c; color: #ffffff; border: none; border-radius: 6px; cursor: pointer; }
      @media print { .doc-toolbar { display: none !important; } body { padding: 0; } }
    `;
  }

  function cloneFormDocument(forWord) {
    const src = document.getElementById('form-document');
    if (!src) throw new Error('Elemen dokumen Form F/QC/01.030 tidak ditemukan.');
    const clone = src.cloneNode(true);
    clone.querySelectorAll('.no-print').forEach((el) => el.remove());
    clone.querySelectorAll('.print-only').forEach((el) => {
      el.dataset.printOnly = '1';
      el.classList.remove('print-only');
      el.style.display = 'inline';
    });
    if (forWord) {
      clone.querySelectorAll('.sig-table .h-14').forEach((el) => {
        el.classList.add('sig-space');
        el.innerHTML = '&nbsp;';
      });
      clone.querySelectorAll('.doc-top-table .flex').forEach((el) => {
        const spans = el.querySelectorAll('span');
        if (spans.length === 2) {
          el.className = '';
          el.innerHTML = `<span>${escapeHtml(spans[0].textContent)} </span><strong>${escapeHtml(spans[1].textContent)}</strong>`;
        }
      });
    }
    return clone;
  }

  function downloadFormWord(ctx = {}) {
    const clone = cloneFormDocument(true);
    const title = escapeHtml(buildBaseFilename(ctx));
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${title}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->
<style>${getExportStyles(true)}</style></head>
<body>${clone.outerHTML}</body></html>`;
    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    triggerBlobDownload(blob, `${buildBaseFilename(ctx)}.doc`);
  }

  function downloadFormHtml(ctx = {}) {
    const clone = cloneFormDocument(false);
    const title = escapeHtml(buildBaseFilename(ctx));
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${title}</title>
<style>${getExportStyles(false)}</style></head>
<body><div class="doc-toolbar"><button type="button" class="doc-print-btn" onclick="window.print()">Cetak / Simpan PDF</button></div>${clone.outerHTML}</body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    triggerBlobDownload(blob, `${buildBaseFilename(ctx)}.html`);
  }

  function downloadFormPdf(ctx = {}) {
    const clone = cloneFormDocument(false);
    const baseName = buildBaseFilename(ctx);
    const title = escapeHtml(baseName);
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${title}</title>
<style>${getExportStyles(false)}
@media print {
  @page { size: A4 portrait; margin: 10mm; }
  body { margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
</style></head>
<body>${clone.outerHTML}</body></html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const prevTitle = document.title;
    const cleanup = () => {
      document.title = prevTitle;
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 600);
    };

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    setTimeout(() => {
      try {
        document.title = baseName;
        iframe.contentWindow.focus();
        iframe.contentWindow.onafterprint = cleanup;
        iframe.contentWindow.print();
        setTimeout(cleanup, 4000);
      } catch (err) {
        cleanup();
        throw err;
      }
    }, 180);
  }

  function cleanTextPreserveNewlines(el) {
    if (!el) return '';
    const html = String(el.innerHTML || '').replace(/<br\s*\/?>/gi, '\n');
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return String(tmp.innerText || tmp.textContent || '')
      .replace(/\r/g, '')
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').replace(/\s+,/g, ',').trim())
      .filter(Boolean)
      .join('\n');
  }

  function extractTableRows(tableEl) {
    return Array.from(tableEl?.querySelectorAll('tr') || []).map((tr) =>
      Array.from(tr.children).map((td) => cleanTextPreserveNewlines(td))
    );
  }

  function buildExcelPayload(ctx = {}, deferImages = false) {
    const clone = cloneFormDocument(false);
    const subtables = clone.querySelectorAll('.doc-subtable');
    const infoRaw = extractTableRows(subtables[0]).slice(1);
    const idRaw = extractTableRows(subtables[1]).slice(1);
    const pad4 = (rows) => rows.map((r) => [r[0] || '', r[1] || '', r[2] || '', r[3] || '']);

    const flowTable = clone.querySelector('.flow-table');
    const flowTrs = Array.from(flowTable?.querySelectorAll('tbody tr') || []);
    let curFlow = '', curDocs = '', curPic = '';
    const flowRows = flowTrs.map((tr) => {
      const flowCell = tr.querySelector('.flow-name-cell');
      const docCell = tr.querySelector('.doc-cell');
      const picCell = tr.querySelector('.pic-cell');
      const procCell = tr.querySelector('.proc-cell');
      if (flowCell) curFlow = flowCell.textContent.replace(/\s+/g, ' ').trim();
      if (docCell) curDocs = Array.from(docCell.querySelectorAll('.doc-badge-item')).map((d) => d.textContent.trim()).join('\n');
      if (picCell) curPic = picCell.textContent.replace(/\s+/g, ' ').trim();

      const headerTitle = procCell?.querySelector('.proc-header-title');
      let label = '', value = '', isHeader = false;
      if (headerTitle) {
        isHeader = true;
        label = headerTitle.textContent.replace(/\s+/g, ' ').trim();
      } else if (procCell) {
        const lblEl = procCell.querySelector('.proc-label');
        if (lblEl) {
          const lblClone = lblEl.cloneNode(true);
          const badgeEl = lblClone.querySelector('.batch-badge-pill');
          const badgeTxt = badgeEl ? badgeEl.textContent.replace(/\s+/g, ' ').trim() : '';
          if (badgeEl) badgeEl.remove();
          const baseLbl = lblClone.textContent.replace(/\s+/g, ' ').trim();
          label = badgeTxt ? `${baseLbl} [${badgeTxt}]` : baseLbl;
        }
        const checklistEl = procCell.querySelector('.proc-checklist-lines');
        value = checklistEl
          ? (checklistEl.getAttribute('data-export-text') || checklistEl.textContent).replace(/\r/g, '').trim()
          : (procCell.querySelector('.proc-value')?.textContent.replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim() || procCell.querySelector('[data-print-only="1"], .print-only')?.textContent.replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim() || '-');
      }
      const paramKey = procCell?.getAttribute('data-param-key');
      const paramBatch = procCell?.getAttribute('data-param-batch') || '';
      let imgPayload = {};
      if (paramKey && deferImages) {
        imgPayload = { _paramKey: paramKey, _paramBatch: paramBatch };
      } else if (paramKey && typeof ctx.getParamTable === 'function' && window.sjaTableSnapshot) {
        const images = [];
        const rawTbl = ctx.getParamTable(paramKey, paramBatch);
        const tblList = Array.isArray(rawTbl) ? rawTbl : (rawTbl ? [rawTbl] : []);
        for (const tbl of tblList) {
          if (!tbl?.rows?.length) continue;
          const snap = window.sjaTableSnapshot.renderTablePng(tbl.columns, tbl.rows, ctx.formatParamCell, {
            splitColumns: paramKey === 'dryer_parameter_kritis',
          });
          if (snap) {
            images.push({
              title: tbl.title || '',
              imageBase64: snap.imageBase64,
              imageWidth: snap.imageWidth,
              imageHeight: snap.imageHeight,
            });
          }
        }
        imgPayload = images.length === 1 && !images[0].title
          ? { imageBase64: images[0].imageBase64, imageWidth: images[0].imageWidth, imageHeight: images[0].imageHeight }
          : (images.length ? { images } : {});
      }
      return {
        flowName: flowCell ? curFlow : '',
        flowRowSpan: flowCell ? (parseInt(flowCell.getAttribute('rowspan') || '1', 10) || 1) : 0,
        blockRowSpan: docCell ? (parseInt(docCell.getAttribute('rowspan') || '1', 10) || 1) : 0,
        isHeader,
        label,
        value,
        docs: docCell ? curDocs : '',
        pic: picCell ? curPic : '',
        ...imgPayload,
      };
    });

    const sigCells = Array.from(clone.querySelectorAll('.sig-table td'));
    const signatures = sigCells.map((td) => {
      const divs = td.querySelectorAll('div');
      return {
        role: divs[0]?.textContent.trim() || '',
        name: divs[2]?.textContent.trim() || '-',
        title: divs[3]?.textContent.trim() || '',
      };
    });

    const footerEl = clone.lastElementChild;
    return {
      filenameBase: buildBaseFilename(ctx),
      woCode: ctx.woCode || '',
      batch: ctx.batch || '',
      infoRows: pad4(infoRaw),
      identityRows: pad4(idRaw),
      flowRows,
      signatures,
      footerText: footerEl?.textContent.replace(/\s+/g, ' ').trim() || '',
    };
  }

  async function buildExcelPayloadAsync(ctx = {}) {
    const payload = buildExcelPayload(ctx, true);
    if (typeof ctx.getParamTable === 'function' && window.sjaTableSnapshot) {
      for (const row of payload.flowRows) {
        if (!row._paramKey) continue;
        await new Promise((r) => setTimeout(r, 0));
        const rawTbl = ctx.getParamTable(row._paramKey, row._paramBatch || '');
        const tblList = Array.isArray(rawTbl) ? rawTbl : (rawTbl ? [rawTbl] : []);
        const images = [];
        for (const tbl of tblList) {
          if (!tbl?.rows?.length) continue;
          const snap = window.sjaTableSnapshot.renderTablePng(tbl.columns, tbl.rows, ctx.formatParamCell, {
            splitColumns: row._paramKey === 'dryer_parameter_kritis',
          });
          if (snap) {
            images.push({
              title: tbl.title || '',
              imageBase64: snap.imageBase64,
              imageWidth: snap.imageWidth,
              imageHeight: snap.imageHeight,
            });
          }
        }
        if (images.length === 1 && !images[0].title) {
          row.imageBase64 = images[0].imageBase64;
          row.imageWidth = images[0].imageWidth;
          row.imageHeight = images[0].imageHeight;
        } else if (images.length) {
          row.images = images;
        }
        delete row._paramKey;
        delete row._paramBatch;
      }
    }
    return payload;
  }

  async function downloadFormExcel(ctx = {}, authHeaders = {}) {
    const payload = await buildExcelPayloadAsync(ctx);
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 90000) : null;
    let res;
    try {
      res = await fetch('/api/trace/export-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(payload),
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw new Error('Waktu unduh Excel habis (>90 detik). Pastikan server aktif dan coba lagi.');
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Gagal mengunduh Excel Form F/QC/01.030 (HTTP ${res.status}).`);
    }
    const blob = await res.blob();
    triggerBlobDownload(blob, `${buildBaseFilename(ctx)}.xlsx`);
  }

  return { buildBaseFilename, downloadFormWord, downloadFormHtml, downloadFormPdf, downloadFormExcel };
})();
