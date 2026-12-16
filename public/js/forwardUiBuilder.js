(function () {
  const NOT_FOUND = 'Data tidak ditemukan';
  const fmtNum = (n) => (n !== null && n !== undefined && !isNaN(Number(n)) ? Number(n).toLocaleString('id-ID') : '-');

  const FORWARD_STAGE_CONFIG = [
    { key: 'raw-material', name: 'UPBM & Incoming Bahan', flows: ['Flow 11', 'Flow 9'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/></svg>' },
    { key: 'roasting', name: 'Roasting', flows: ['Flow 8'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>' },
    { key: 'extraction', name: 'Extraction & Water Process', flows: ['Flow 6', 'Flow 7'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v7.31"/><path d="M14 9.3V2"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/></svg>' },
    { key: 'evaporasi', name: 'Evaporation', flows: ['Flow 5'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 12.5-8.58 3.91a2 2 0 0 1-1.66 0L2.6 12.5"/><path d="m22 17.5-8.58 3.91a2 2 0 0 1-1.66 0L2.6 17.5"/></svg>' },
    { key: 'dryer', name: 'Dryer', flows: ['Flow 4'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/></svg>' },
    { key: 'rework', name: 'Rework', flows: ['Flow 3'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>' },
    { key: 'packing', name: 'Packing', flows: ['Flow 2'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 16 2 2 4-4"/><path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14"/><path d="m7.5 4.27 9 5.15"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" x2="12" y1="22" y2="12"/></svg>' },
    { key: 'incoming-kemas', name: 'Incoming Bahan Kemas', flows: ['Flow 12'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 8Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>' },
    { key: 'distribusi', name: 'Distribusi (FGW)', flows: ['Flow 1'], iconSvg: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>' },
  ];

  // Urutan resmi Form F/QC/01.030 dibalik persis dari Hulu -> Hilir
  const FORWARD_DOC_ORDER = [
    'INCOMING BAHAN',
    'UPBM',
    'ROASTING',
    'MASS BALANCE PRODUKSI',
    'WATER PROCESS',
    'EXTRACTION',
    'EVAPORATION',
    'DRYER',
    'REWORK',
    'PACKING',
    'INCOMING BAHAN KEMAS',
    'DISTRIBUSI',
  ];

  function resolveValueFromTrace(key, traceObj) {
    if (!key || !traceObj) return '-';
    if (typeof window.getTraceItemValue === 'function') {
      const v = window.getTraceItemValue(key, traceObj);
      if (v !== undefined && v !== null && v !== '') return String(v);
    }
    if (traceObj.qc && traceObj.qc[key] !== undefined && traceObj.qc[key] !== null && traceObj.qc[key] !== '') {
      return String(traceObj.qc[key]);
    }
    return '-';
  }

  function resolvePaChecklist(key, traceObj) {
    if (!key || !traceObj || typeof window.getPaChecklistRows !== 'function') return [];
    return window.getPaChecklistRows(key, traceObj) || [];
  }

  function expandBlockForBatches(block, batches, batchDetailsMap, blankAll) {
    const templateItems = block.items || [];
    if (blankAll || !batches.length) {
      return {
        pic: block.pic || '-',
        docs: block.docs || [],
        items: templateItems.map((it) => ({
          label: it.label,
          key: it.key || '',
          isHeader: Boolean(it.isHeader),
          value: it.isHeader ? '' : '-',
          paChecklistRows: [],
        })),
      };
    }

    const outItems = [];
    batches.forEach((b, bIdx) => {
      const detail = batchDetailsMap?.[b.noBatchFull];
      const trace = detail?.trace || null;
      const badge = batches.length > 1 ? `${b.noBatchFull} (T${b.tower})` : b.noBatchFull;
      let firstNonHeader = true;

      templateItems.forEach((it, iIdx) => {
        const isLast = iIdx === templateItems.length - 1 && bIdx < batches.length - 1;
        if (it.isHeader) {
          outItems.push({
            label: batches.length > 1 && iIdx === 0 ? `${it.label} — ${badge}` : it.label,
            key: it.key || '',
            isHeader: true,
            value: '',
            paChecklistRows: [],
            isLastOfBatch: isLast,
          });
          return;
        }
        const paRows = trace ? resolvePaChecklist(it.key, trace) : [];
        const val = trace ? resolveValueFromTrace(it.key, trace) : (detail?.loading ? 'Memuat...' : '-');
        outItems.push({
          label: it.label,
          key: it.key || '',
          isHeader: false,
          value: val,
          paChecklistRows: paRows,
          batchBadge: firstNonHeader ? badge : '',
          isLastOfBatch: isLast,
        });
        firstNonHeader = false;
      });
    });

    return { pic: block.pic || '-', docs: block.docs || [], items: outItems };
  }

  function buildIncomingBahanSection(baseSec, res, firstTrace) {
    const rmwBlock = baseSec.blocks?.[0] || { pic: 'RMW', docs: [] };
    const qcBlock = baseSec.blocks?.[1] || null;
    const handovers = res.source?.raw_material_handovers || [];
    const supplierName = res.input?.supplier || (res.source?.suppliers || []).join(', ') || '-';
    const rmwItems = [];

    if (handovers.length) {
      handovers.forEach((rm, idx) => {
        const badge = handovers.length > 1 ? `Armada #${idx + 1} (${rm.no_truk})` : rm.no_truk;
        rmwItems.push(
          { label: 'Tanggal kedatangan', value: rm.tanggal_kedatangan || '-', batchBadge: badge },
          { label: 'Jenis bahan', value: rm.jenis_bahan || '-' },
          { label: 'Nama supplier', value: supplierName },
          { label: 'Nomor truk', value: rm.no_truk || '-' },
          { label: 'Nomor Surat Jalan', value: rm.no_sj || '-' },
          { label: 'Jumlah (kg)', value: `${fmtNum(rm.jumlah_kg)} KG (${rm.palet_count} palet)` },
          { label: 'Verifikasi kondisi truk', value: rm.status || 'OK' },
          { label: 'Tanggal serah terima ke UPBM', value: rm.tgl_serah_terima_upbm || '-', isLastOfBatch: idx < handovers.length - 1 }
        );
      });
    } else {
      rmwItems.push({ label: 'Status Data Incoming', value: NOT_FOUND });
    }

    const blocks = [{ pic: rmwBlock.pic || 'RMW', docs: rmwBlock.docs || [], items: rmwItems }];
    if (qcBlock) {
      blocks.push({
        pic: qcBlock.pic || 'QC',
        docs: qcBlock.docs || [],
        items: (qcBlock.items || []).map((it) => ({
          label: it.label,
          key: it.key || '',
          isHeader: Boolean(it.isHeader),
          value: it.isHeader ? '' : (firstTrace ? resolveValueFromTrace(it.key, firstTrace) : '-'),
          paChecklistRows: [],
        })),
      });
    }
    const totalRows = blocks.reduce((s, b) => s + b.items.length, 0);
    return { name: baseSec.name, totalRows, blocks };
  }

  function buildForwardDocumentSections(res, batchDetailsMap = {}, selectedBatch = '') {
    if (!res || !res.found) return [];
    const baseList = window.FLOW_SECTIONS || [];
    const byName = new Map(baseList.map((s) => [s.name, s]));

    const allRaw = res.affected_batches || [];
    const allBatches = selectedBatch ? allRaw.filter((b) => b.noBatchFull === selectedBatch) : allRaw;
    const primary = allBatches.filter((b) => b.generation === 1);
    const rework = allBatches.filter((b) => b.generation === 2);
    const firstTrace = allBatches.map((b) => batchDetailsMap?.[b.noBatchFull]?.trace).find(Boolean) || null;

    const sections = [];
    for (const secName of FORWARD_DOC_ORDER) {
      const baseSec = byName.get(secName);
      if (!baseSec) continue;

      if (secName === 'INCOMING BAHAN') {
        sections.push(buildIncomingBahanSection(baseSec, res, firstTrace));
        continue;
      }

      if (secName === 'MASS BALANCE PRODUKSI') {
        const blocks = (baseSec.blocks || []).map((blk) => expandBlockForBatches(blk, [], batchDetailsMap, true));
        sections.push({ name: baseSec.name, totalRows: blocks.reduce((s, b) => s + b.items.length, 0), blocks });
        continue;
      }

      let targetBatches = allBatches;
      if (secName === 'UPBM' || secName === 'ROASTING') {
        targetBatches = primary.length ? primary : allBatches;
      } else if (['WATER PROCESS', 'EXTRACTION', 'EVAPORATION', 'DRYER'].includes(secName)) {
        targetBatches = primary;
      } else if (secName === 'REWORK') {
        targetBatches = rework;
      }

      const blocks = (baseSec.blocks || []).map((blk) => {
        if (secName === 'DISTRIBUSI' && blk === baseSec.blocks[0] && targetBatches.length) {
          const outItems = [];
          targetBatches.forEach((b, bIdx) => {
            const trace = batchDetailsMap?.[b.noBatchFull]?.trace || null;
            const dist = trace?.distribusi || b.distribusi;
            const badge = targetBatches.length > 1 ? `${b.noBatchFull} (T${b.tower})` : b.noBatchFull;
            let tpl = [...(blk.items || [])];
            if (dist && dist.status_pengiriman !== 'BELUM_DIKIRIM') {
              const shippedKeys = new Set(['dist_posisi_produk', 'dist_waktu_pengiriman', 'dist_no_sj', 'dist_no_truk', 'dist_jumlah', 'dist_tujuan']);
              tpl = tpl.filter((it) => shippedKeys.has(it.key));
            }
            tpl.forEach((it, iIdx) => {
              outItems.push({
                label: it.label,
                key: it.key || '',
                isHeader: false,
                value: trace ? resolveValueFromTrace(it.key, trace) : '-',
                paChecklistRows: [],
                batchBadge: iIdx === 0 ? badge : '',
                isLastOfBatch: iIdx === tpl.length - 1 && bIdx < targetBatches.length - 1,
              });
            });
          });
          return { pic: blk.pic || 'FGW', docs: blk.docs || [], items: outItems };
        }
        return expandBlockForBatches(blk, targetBatches, batchDetailsMap, false);
      });

      sections.push({
        name: baseSec.name,
        totalRows: blocks.reduce((s, b) => s + b.items.length, 0),
        blocks,
      });
    }
    return sections;
  }

  window.FORWARD_STAGE_CONFIG = FORWARD_STAGE_CONFIG;
  window.buildForwardDocumentSections = buildForwardDocumentSections;
})();
