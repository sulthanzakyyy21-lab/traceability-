// Maps each Pemeriksaan Departemen block 1-to-1 to Batch Traceability Inspect buttons & pop-ups.
(function (window) {
  const cleanTitle = (s) => String(s || '').replace(/^\s*\d+\.\s*/, '').trim();

  function findFlowByNumber(clusterData, flowNumber) {
    if (!clusterData || !flowNumber) return null;
    const target = String(flowNumber).trim().toLowerCase();
    for (const cluster of Object.values(clusterData)) {
      const hit = (cluster?.subflows || []).find(
        (f) => String(f?.flowNumber || '').trim().toLowerCase() === target
      );
      if (hit) return hit;
    }
    return null;
  }

  function pushTableBtn(list, { key, label, rows, kind, payload }) {
    const count = rows?.length || 0;
    list.push({ key, label, badge: `${count} Baris`, disabled: count === 0, kind, payload });
  }

  function collectProdButtons(flow, role, sectionId, list) {
    if (Array.isArray(flow.prodTables) && flow.prodTables.length > 1) {
      flow.prodTables.forEach((pt, i) => pushTableBtn(list, {
        key: `prodTables-${i}-${pt.tableName || i}`,
        label: pt.buttonLabel || `Inspect Data (${flow.prodRole})`,
        rows: pt.rows,
        kind: 'prod',
        payload: { ...flow, prodTable: pt },
      }));
    } else if (flow.prodTable) {
      pushTableBtn(list, {
        key: `prodTable-${flow.prodTable.tableName || sectionId}`,
        label: flow.prodTable.buttonLabel || `Inspect Data (${flow.prodRole || role.toUpperCase()})`,
        rows: flow.prodTable.rows,
        kind: 'prod',
        payload: flow,
      });
    }

    (flow.sections || []).forEach((sec, i) => {
      if (!sec?.prodTable) return;
      pushTableBtn(list, {
        key: `prodSec-${i}-${sec.prodTable.tableName || i}`,
        label: sec.prodTable.buttonLabel || `Inspect ${cleanTitle(sec.title)}`,
        rows: sec.prodTable.rows,
        kind: 'prod',
        payload: sec,
      });
    });
  }

  function collectPaButtons(flow, sectionId, list) {
    const sections = Array.isArray(flow.paSections) ? flow.paSections : [];
    if (sections.length > 0) {
      const multiCip = sections.filter(
        (s) => s.cipChecklist || /cip/i.test(`${s.badge || ''} ${s.title || ''}`)
      ).length > 1;

      sections.forEach((sec, i) => {
        const meta = `${sec.badge || ''} ${sec.title || ''}`.toLowerCase();
        const isCop = String(sec.badge || '').toLowerCase() === 'cop' || meta.includes('cop');
        if (isCop || 'cipChecklist' in sec) {
          const cl = sec.cipChecklist;
          const label = isCop ? 'Inspect Checklist COP' : (multiCip ? `Inspect Checklist CIP (${sec.badge || cleanTitle(sec.title)})` : 'Inspect Checklist CIP');
          list.push({ key: `pa-cip-${i}`, label, badge: cl ? `${cl.recordedItems ?? 0} / ${cl.totalItems ?? (cl.items?.length || 0)} Titik` : 'Data tidak ditemukan', disabled: !cl, kind: 'cip', payload: cl, title: `Checklist ${sec.title}` });
        } else if ('empInternalChecklist' in sec || meta.includes('internal')) {
          const cl = sec.empInternalChecklist;
          list.push({ key: `pa-emp-int-${i}`, label: 'Inspect Checklist Internal', badge: cl ? `${cl.items?.length || 0} Titik` : 'Data tidak ditemukan', disabled: !cl, kind: 'emp_internal', payload: cl, title: 'Checklist Environmental Swab Internal (Non Pathogen)' });
        } else if ('empExternalChecklist' in sec || meta.includes('eksternal')) {
          const cl = sec.empExternalChecklist;
          list.push({ key: `pa-emp-ext-${i}`, label: 'Inspect Checklist Eksternal', badge: cl ? `${cl.items?.length || 0} Titik` : 'Data tidak ditemukan', disabled: !cl, kind: 'emp_external', payload: cl, title: 'Checklist Environmental Swab Eksternal (Pathogen)' });
        } else if ('abeChecklist' in sec || meta.includes('abe') || meta.includes('air bacteria')) {
          const cl = sec.abeChecklist;
          list.push({ key: `pa-abe-${i}`, label: 'Inspect Checklist ABE', badge: cl ? `${cl.items?.length || 0} Titik` : 'Data tidak ditemukan', disabled: !cl, kind: 'abe', payload: cl, title: 'Checklist Air Bacteria Exposed' });
        } else if (sec.paTable) {
          pushTableBtn(list, { key: `pa-tbl-${i}`, label: `Inspect Table ${sec.badge || cleanTitle(sec.title)}`, rows: sec.paTable.rows, kind: 'pa', payload: sec.paTable });
        }
      });
      return;
    }

    if (flow.cipChecklist) {
      const fn = String(flow.flowNumber || '');
      const isFlow2 = fn.includes('2');
      const isFlow4 = fn.includes('4');
      list.push({
        key: `pa-cip-main-${sectionId}`,
        label: isFlow2 ? 'Inspect Checklist COP' : 'Inspect Checklist CIP',
        badge: `${flow.cipChecklist.recordedItems ?? 0} / ${flow.cipChecklist.totalItems ?? (flow.cipChecklist.items?.length || 0)} Titik`,
        disabled: false,
        kind: 'cip',
        payload: flow.cipChecklist,
        title: isFlow2
          ? 'Checklist COP & Sanitasi Area Packing'
          : (isFlow4 ? 'Checklist CIP & Flushing Area Dryer' : 'Checklist CIP & Flushing Area Extraction'),
      });
    }
    if (flow.paTable) {
      pushTableBtn(list, {
        key: `pa-raw-${sectionId}`,
        label: 'Inspect Raw Data PA',
        rows: flow.paTable.rows,
        kind: 'pa',
        payload: flow,
      });
    }
  }

  function collectQcButtons(flow, sectionId, list) {
    (flow.qcTables || []).forEach((qt, i) => pushTableBtn(list, {
      key: `qc-multi-${i}-${qt.tableName || i}`,
      label: `Inspect QC ${qt.badge || cleanTitle(qt.title)}`,
      rows: qt.rows,
      kind: 'qc',
      payload: qt,
    }));
    if (flow.qcTable) {
      pushTableBtn(list, {
        key: `qc-main-${flow.qcTable.tableName || sectionId}`,
        label: `Inspect Table ${flow.qcTable.badge || 'QC'}`,
        rows: flow.qcTable.rows,
        kind: 'qc',
        payload: flow,
      });
    }
    (flow.qcSections || []).forEach((sec, i) => {
      if (!sec?.qcTable) return;
      pushTableBtn(list, {
        key: `qc-sec-${i}-${sec.qcTable.tableName || i}`,
        label: `Inspect Table ${sec.badge || cleanTitle(sec.title)}`,
        rows: sec.qcTable.rows,
        kind: 'qc',
        payload: sec.qcTable,
      });
    });
  }

  function buildReviewInspectButtons(clusterData, section) {
    if (!section) return [];
    const role = String(section.role || '').toLowerCase();
    const flow = findFlowByNumber(clusterData, section.flowNumber);
    const list = [];

    if (flow) {
      const prodRole = String(flow.prodRole || '').toLowerCase();
      if (role && role === prodRole) collectProdButtons(flow, role, section.id, list);
      if (role === 'pa' && prodRole !== 'pa') collectPaButtons(flow, section.id, list);
      if (role === 'qc') collectQcButtons(flow, section.id, list);
    }

    if (list.length === 0 && Array.isArray(section.rows) && section.rows.length > 0) {
      pushTableBtn(list, {
        key: `fallback-raw-${section.id}`,
        label: `Inspect Data (${role.toUpperCase()})`,
        rows: section.rows,
        kind: 'raw',
        payload: section,
      });
    }
    return list;
  }

  window.buildReviewInspectButtons = buildReviewInspectButtons;
})(window);
