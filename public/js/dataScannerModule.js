window.useDataScanner = function useDataScanner({ copiedToast, allowedDivision } = {}) {
  const { ref, reactive, computed } = Vue;
  const nextTick = Vue.nextTick || ((fn) => Promise.resolve().then(fn));
  const ALL_DIVISIONS = ['Produksi', 'QC', 'PA', 'RMW', 'FGW'];

  function getAllowedDivisions() {
    const v = allowedDivision && allowedDivision.value !== undefined ? allowedDivision.value : allowedDivision;
    if (!v || v === 'all') return v === '' ? [] : ALL_DIVISIONS;
    return ALL_DIVISIONS.includes(v) ? [v] : [];
  }

  function getFixedDivision() {
    const list = getAllowedDivisions();
    if (list.length === 1) return list[0];
    if (list.length === 0) return '__NONE__';
    return null;
  }

  const scanCatalogGrouped = ref([]);
  const scanScope = ref('all');
  const scanLoading = ref(false);
  const scanCancelling = ref(false);
  const scanningSingleTable = ref('');
  const scanError = ref('');
  const scanData = ref(null);
  const scanActiveDivision = ref('all');
  const scanActiveYear = ref('all');
  const scanViewFilter = ref('problems');
  const scanSearchQuery = ref('');
  const scanExpandedTables = reactive({});
  const scanTableRowLimits = reactive({});

  // ── Option C: Slide-over Drawer State ──
  const scanDrawerOpen = ref(false);
  const scanDrawerTableKey = ref('');
  const scanDrawerSearch = ref('');
  const scanDrawerLvl = ref('all'); // 'all' | 'error' | 'warning'
  const scanDrawerVisibleLimit = ref(60);

  // ── Scan Division Picker Dropdown State ──
  const scanDropdownOpen = ref(false);
  const scanProgress = reactive({
    isScanning: false,
    cancelling: false,
    completedCount: 0,
    totalCount: 0,
    currentTable: null,
    currentLabel: null,
  });

  let progressTimer = null;
  let scanAbortController = null;

  function showToast(msg, duration = 3500) {
    if (!copiedToast) return;
    copiedToast.value = msg;
    setTimeout(() => {
      if (copiedToast.value === msg) copiedToast.value = '';
    }, duration);
  }

  function getAuthHeaders() {
    return window.sjaAuth && typeof window.sjaAuth.getAuthHeaders === 'function'
      ? window.sjaAuth.getAuthHeaders()
      : {};
  }

  function syncExpandedDefaults(data) {
    if (!data || !Array.isArray(data.tables)) return;
    for (const t of data.tables) {
      // Default tertutup rapi: semua tabel collapsed agar UI tidak berantakan
      scanExpandedTables[t.table_name] = false;
    }
  }

  async function loadScannerCatalog() {
    try {
      const res = await fetch('/api/scanner/catalog', { headers: getAuthHeaders() });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && Array.isArray(json.grouped)) {
        scanCatalogGrouped.value = json.grouped;
      }
    } catch (err) {
      console.warn('[Scanner] Catalog load error:', err.message);
    }
  }

  let _loadResultsPromise = null;
  let isEntranceRunning = false;

  function getScanDataFingerprint(d) {
    if (!d) return '';
    return `${d.totalErrors || 0}|${d.totalWarnings || 0}|${d.scannedTables || 0}|${d.problemTables || 0}|${d.lastScannedAt || ''}`;
  }

  async function loadScannerResults(options = {}) {
    const { silent = false, animate = null } = options || {};
    if (_loadResultsPromise) return _loadResultsPromise;

    const hadDataBefore = Boolean(
      scanData.value && Array.isArray(scanData.value.tables) && scanData.value.tables.length > 0
    );
    const prevFp = getScanDataFingerprint(scanData.value);

    _loadResultsPromise = (async () => {
      try {
        const res = await fetch('/api/scanner/results', { cache: 'no-store', headers: getAuthHeaders() });
        if (!res.ok) return;
        const json = await res.json();
        if (json.success && json.data) {
          const nextFp = getScanDataFingerprint(json.data);
          const dataChanged = prevFp !== nextFp;

          if (silent && isEntranceRunning && !dataChanged) {
            return;
          }

          scanData.value = json.data;
          syncExpandedDefaults(json.data);
          const shouldAnimate = animate === true || (animate !== false && !silent && !hadDataBefore);
          if (shouldAnimate || (isEntranceRunning && dataChanged)) {
            triggerDashboardEntranceAnimations({ replayCascade: false, force: true });
          } else {
            syncLiveDiagrams(yearFilteredScanData.value, false);
          }
        }
        if (json.success && json.progress && json.progress.isScanning) {
          scanLoading.value = true;
          Object.assign(scanProgress, json.progress);
          startProgressPolling();
        }
      } catch (err) {
        console.warn('[Scanner] Results load error:', err.message);
      } finally {
        _loadResultsPromise = null;
      }
    })();

    return _loadResultsPromise;
  }

  function startProgressPolling() {
    stopProgressPolling();
    progressTimer = setInterval(async () => {
      try {
        const res = await fetch('/api/scanner/progress', { cache: 'no-store', headers: getAuthHeaders() });
        if (!res.ok) return;
        const json = await res.json();
        if (json.success && json.progress) {
          Object.assign(scanProgress, json.progress);
          if (json.data) {
            scanData.value = json.data;
            syncLiveDiagrams(yearFilteredScanData.value, false);
          }
          if (!json.progress.isScanning) {
            stopProgressPolling();
            scanLoading.value = false;
            scanningSingleTable.value = '';
            await loadScannerResults({ silent: true });
          }
        }
      } catch { }
    }, 800);
  }

  function stopProgressPolling() {
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
    scanProgress.isScanning = false;
    scanProgress.cancelling = false;
    scanProgress.currentTable = null;
    scanProgress.currentLabel = null;
  }

  async function cancelDataScan() {
    if (!scanLoading.value || scanCancelling.value) return;
    scanCancelling.value = true;
    scanProgress.cancelling = true;
    scanProgress.currentLabel = 'Membatalkan pemindaian...';
    try {
      const res = await fetch('/api/scanner/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Gagal membatalkan pemindaian.');
      }
      if (!json.cancelled) {
        // Jika backend sudah selesai lebih dulu
        stopProgressPolling();
        scanLoading.value = false;
        scanCancelling.value = false;
        await loadScannerResults();
      }
    } catch (err) {
      if (scanAbortController) {
        try { scanAbortController.abort(); } catch { }
      }
      showToast(err.message || 'Permintaan batal pemindaian dikirim.', 3000);
    }
  }

  async function runDataScan(customTableName = null) {
    const fixedDiv = getFixedDivision();
    if (scanLoading.value || fixedDiv === '__NONE__') return;
    scanError.value = '';
    scanLoading.value = true;
    scanCancelling.value = false;
    scanningSingleTable.value = customTableName || '';
    scanAbortController = new AbortController();

    let payload = { scope: 'all' };
    if (customTableName) {
      payload = { tableName: customTableName };
    } else if (fixedDiv) {
      payload = { division: fixedDiv };
    } else if (scanScope.value.startsWith('div:')) {
      payload = { division: scanScope.value.slice(4) };
    } else if (scanScope.value.startsWith('tbl:')) {
      payload = { tableName: scanScope.value.slice(4) };
    }

    scanProgress.isScanning = true;
    scanProgress.completedCount = 0;
    scanProgress.totalCount = customTableName || payload.tableName ? 1 : (fixedDiv ? (scanData.value?.totalTables || 1) : 59);
    scanProgress.currentLabel = customTableName ? customTableName : 'Menghubungkan ke Google Sheets...';
    if (!customTableName && (!payload.division || payload.division === 'all')) {
      const resetData = {
        totalErrors: 0,
        totalWarnings: 0,
        scannedTables: 0,
        problemTables: 0,
        totalTables: 59,
        divisionSummary: ALL_DIVISIONS.map((d) => ({
          division: d,
          errorCount: 0,
          warningCount: 0,
          scannedTables: 0,
          problemTables: 0,
        })),
        tables: (scanData.value?.tables || []).map((t) => ({ ...t, status: 'unscanned', error_count: 0, warning_count: 0, issues: [] })),
      };
      scanData.value = resetData;
      syncLiveDiagrams(yearFilteredScanData.value, true);
    }
    startProgressPolling();

    try {
      const res = await fetch('/api/scanner/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(payload),
        signal: scanAbortController ? scanAbortController.signal : undefined,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Gagal menjalankan pemindaian data.');
      }
      scanData.value = json.data;
      if (customTableName) {
        const tbl = json.data?.tables?.find((t) => t.table_name === customTableName);
        if (tbl) {
          scanExpandedTables[customTableName] = tbl.error_count > 0 || tbl.warning_count > 0 || tbl.status === 'failed';
        }
      } else {
        for (const k of Object.keys(scanExpandedTables)) delete scanExpandedTables[k];
        syncExpandedDefaults(json.data);
      }
      syncLiveDiagrams(yearFilteredScanData.value, false);

      if (json.cancelled) {
        showToast(`Pemindaian dibatalkan (${json.scannedTableCount || 0} tabel sempat dipindai & disimpan).`, 4000);
      } else {
        const totalFound = (json.scannedErrors || 0) + (json.scannedWarnings || 0);
        if (totalFound > 0) {
          showToast(`Pemindaian selesai (${json.durationSeconds}): ditemukan ${json.scannedErrors} error & ${json.scannedWarnings} peringatan di ${json.affectedTables} tabel.`, 4500);
        } else {
          showToast(`Pemindaian selesai (${json.durationSeconds}): seluruh ${json.scannedTableCount} tabel bersih tanpa error.`, 4000);
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError' || scanCancelling.value) {
        showToast('Pemindaian data dibatalkan oleh pengguna.', 3500);
        await loadScannerResults();
      } else {
        scanError.value = err.message || 'Gagal memindai Google Sheets.';
        showToast(scanError.value, 4000);
      }
    } finally {
      stopProgressPolling();
      scanLoading.value = false;
      scanCancelling.value = false;
      scanAbortController = null;
      scanningSingleTable.value = '';
    }
  }

  async function clearScannerResults() {
    if (scanLoading.value) return;
    if (!confirm('Bersihkan seluruh riwayat hasil pemindaian dari tampilan? (Tidak mengubah data database produksi)')) return;
    try {
      const res = await fetch('/api/scanner/results', {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Gagal membersihkan hasil.');
      scanData.value = json.data;
      for (const k of Object.keys(scanExpandedTables)) delete scanExpandedTables[k];
      syncLiveDiagrams(yearFilteredScanData.value, true);
      showToast('Hasil pemindaian berhasil dibersihkan.', 3000);
    } catch (err) {
      scanError.value = err.message;
    }
  }

  const scanTableSwitching = ref(false);
  let switchTableTimer = null;
  let kpiResizeObserver = null;
  let resizeRafId = null;

  function updateSlidingPill(containerId, indicatorId, activeSelector, { instant = false } = {}) {
    if (typeof document === 'undefined') return;
    const container = document.getElementById(containerId);
    const indicator = document.getElementById(indicatorId);
    if (!container || !indicator) return;
    const activeBtn = container.querySelector(activeSelector);
    if (!activeBtn) return;

    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    if (width <= 0) return;

    if (instant || indicator.dataset.ready !== '1') {
      indicator.style.transition = 'none';
      indicator.style.transform = `translate3d(${left}px, 0, 0)`;
      indicator.style.width = `${width}px`;
      indicator.style.opacity = '1';
      indicator.dataset.ready = '1';
      void indicator.offsetWidth;
      indicator.style.transition = '';
      return;
    }

    indicator.style.transform = `translate3d(${left}px, 0, 0)`;
    if (indicator.dataset.w !== String(width)) {
      indicator.style.width = `${width}px`;
      indicator.dataset.w = String(width);
    }
    indicator.style.opacity = '1';
  }

  function getActiveChartDivision() {
    const fixed = getFixedDivision();
    if (fixed && fixed !== '__NONE__') return fixed;
    return scanActiveDivision.value && scanActiveDivision.value !== 'all' ? scanActiveDivision.value : '';
  }

  function positionCardSlider(gridId, sliderId, cardSelector, { visible = true, instant = false } = {}) {
    if (typeof document === 'undefined') return;
    const grid = document.getElementById(gridId);
    const slider = document.getElementById(sliderId);
    if (!grid || !slider) return;

    if (!visible) {
      slider.style.opacity = '0';
      slider.dataset.visible = '0';
      return;
    }

    const card = grid.querySelector(cardSelector);
    if (!card || card.offsetWidth <= 0 || card.offsetHeight <= 0) return;

    const x = card.offsetLeft;
    const y = card.offsetTop;
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const wasVisible = slider.dataset.visible === '1';

    if (instant || !wasVisible) {
      slider.style.transition = 'none';
      slider.style.width = `${w}px`;
      slider.style.height = `${h}px`;
      slider.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      slider.dataset.w = String(w);
      slider.dataset.h = String(h);
      if (instant) {
        slider.style.opacity = '1';
        slider.dataset.visible = '1';
        void slider.offsetWidth;
        slider.style.transition = '';
        return;
      }
      // Snap coordinates silently while invisible, then fade smoothly into place
      void slider.offsetWidth;
      slider.style.transition = '';
      slider.style.opacity = '1';
      slider.dataset.visible = '1';
      return;
    }

    if (slider.dataset.w !== String(w)) {
      slider.style.width = `${w}px`;
      slider.dataset.w = String(w);
    }
    if (slider.dataset.h !== String(h)) {
      slider.style.height = `${h}px`;
      slider.dataset.h = String(h);
    }
    slider.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    slider.style.opacity = '1';
    slider.dataset.visible = '1';
  }

  function updateKpiSlider(targetDivOverride, { instant = false } = {}) {
    const fixed = getFixedDivision();
    const activeDiv = targetDivOverride !== undefined ? targetDivOverride : scanActiveDivision.value;
    if (!fixed && activeDiv === 'all') {
      positionCardSlider('bentoKpiGrid', 'kpiSliderIndicator', '', { visible: false, instant });
      return;
    }
    const targetDiv = fixed && fixed !== '__NONE__' ? fixed : activeDiv;
    positionCardSlider('bentoKpiGrid', 'kpiSliderIndicator', `[data-kpi-div="${targetDiv}"]`, {
      visible: true,
      instant,
    });
  }

  function setScanDivision(div) {
    const fixed = getFixedDivision();
    if (fixed && fixed !== '__NONE__') {
      div = fixed;
    } else if (!div) {
      div = 'all';
    }
    const prevDiv = scanActiveDivision.value;

    // 1. Kick off GPU-composited sliders IMMEDIATELY (0ms delay, before Vue DOM patch)
    updateSlidingPill('topbarBentoNav', 'topbarPillIndicator', `button[data-div="${div}"]`);
    updateKpiSlider(div);

    scanActiveDivision.value = div;

    // Sync scope parameter untuk tombol scan
    if (div === 'all') {
      scanScope.value = 'all';
    } else {
      scanScope.value = 'div:' + div;
    }

    // Silky table crossfade transition (220ms)
    if (switchTableTimer) clearTimeout(switchTableTimer);
    scanTableSwitching.value = true;
    switchTableTimer = setTimeout(() => {
      scanTableSwitching.value = false;
      switchTableTimer = null;
    }, 220);

    // Replay bar chart & donut ring smoothly after slider launches on GPU
    if (scanData.value && prevDiv !== div) {
      triggerDashboardEntranceAnimations({ replayCascade: false, chartsOnly: true, force: true });
    } else {
      syncLiveDiagrams(yearFilteredScanData.value, false);
    }
  }

  function toggleScanDivisionFilter(div) {
    if (getFixedDivision()) return;
    const next = scanActiveDivision.value === div ? 'all' : div;
    setScanDivision(next);
  }

  function setScanYear(year) {
    const prevYear = scanActiveYear.value;
    scanActiveYear.value = year || 'all';
    if (switchTableTimer) clearTimeout(switchTableTimer);
    scanTableSwitching.value = true;
    switchTableTimer = setTimeout(() => {
      scanTableSwitching.value = false;
      switchTableTimer = null;
    }, 220);
    if (scanData.value && prevYear !== scanActiveYear.value) {
      triggerDashboardEntranceAnimations({ replayCascade: false, chartsOnly: false, force: true });
    } else {
      syncLiveDiagrams(yearFilteredScanData.value, false);
    }
  }

  function updateAreaKpiSlider(targetFilterOverride, { instant = false } = {}) {
    const tabs = ['error', 'warning', 'problems', 'all'];
    const raw = targetFilterOverride !== undefined ? targetFilterOverride : scanViewFilter.value;
    const cur = tabs.includes(raw) ? raw : 'problems';
    positionCardSlider('areaKpiGrid', 'areaKpiSlider', `[data-area-kpi="${cur}"]`, {
      visible: true,
      instant,
    });
  }

  function setScanViewFilter(filter) {
    updateSlidingPill('tableBentoTabs', 'tabsPillIndicator', `button[data-tab="${filter}"]`);
    updateAreaKpiSlider(filter);

    scanViewFilter.value = filter;
    if (switchTableTimer) clearTimeout(switchTableTimer);
    scanTableSwitching.value = true;
    switchTableTimer = setTimeout(() => {
      scanTableSwitching.value = false;
      switchTableTimer = null;
    }, 220);
  }

  function syncAllBentoSlidersNow({ instant = false } = {}) {
    updateSlidingPill('topbarBentoNav', 'topbarPillIndicator', `button[data-div="${scanActiveDivision.value}"]`, { instant });
    updateSlidingPill('tableBentoTabs', 'tabsPillIndicator', `button[data-tab="${scanViewFilter.value}"]`, { instant });
    updateKpiSlider(scanActiveDivision.value, { instant });
    updateAreaKpiSlider(scanViewFilter.value, { instant });
  }

  function observeKpiGrids() {
    if (typeof ResizeObserver === 'undefined' || typeof document === 'undefined') return;
    if (!kpiResizeObserver) {
      kpiResizeObserver = new ResizeObserver(() => {
        if (resizeRafId) cancelAnimationFrame(resizeRafId);
        resizeRafId = requestAnimationFrame(() => {
          resizeRafId = null;
          syncAllBentoSlidersNow({ instant: true });
        });
      });
    }
    ['bentoKpiGrid', 'areaKpiGrid', 'topbarBentoNav'].forEach((id) => {
      const el = document.getElementById(id);
      if (el && el.dataset.roObserved !== '1') {
        kpiResizeObserver.observe(el);
        el.dataset.roObserved = '1';
      }
    });
  }

  function initBentoAnimations() {
    observeKpiGrids();
    syncAllBentoSlidersNow({ instant: true });
    requestAnimationFrame(() => syncAllBentoSlidersNow({ instant: true }));
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        syncAllBentoSlidersNow({ instant: true });
      });
    });
  }

  function toggleScanTableExpand(tableName) {
    scanExpandedTables[tableName] = !scanExpandedTables[tableName];
  }

  function getScanRowLimit(tableName) {
    return scanTableRowLimits[tableName] || 25;
  }

  function showMoreScanRows(tableName) {
    scanTableRowLimits[tableName] = (scanTableRowLimits[tableName] || 25) + 50;
  }

  function formatScanTimestamp(ts) {
    if (!ts) return 'Belum pernah dipindai';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return String(ts);
    return d.toLocaleString('id-ID', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }) + ' WIB';
  }

  function resolveIssueYear(iss) {
    if (!iss) return null;
    const maxYr = new Date().getFullYear();
    const yr = Number(iss.issue_year);
    if (yr >= 2025 && yr <= maxYr) return String(yr);
    const txt = `${iss.raw_value || ''} ${iss.reason || ''}`;
    const y4 = txt.match(/\b(202[5-9])\b/);
    if (y4 && Number(y4[1]) <= maxYr) return y4[1];
    const ySlash = txt.match(/\/\s*(2[5-9])(?:\b|[\s._-]*[A-Za-z])/);
    if (ySlash && Number(`20${ySlash[1]}`) <= maxYr) return `20${ySlash[1]}`;
    return null;
  }

  const availableScanYears = computed(() => {
    const set = new Set();
    const curYr = new Date().getFullYear();
    const tables = scanData.value?.tables || [];
    for (const t of tables) {
      for (const iss of (t.issues || [])) {
        const yr = resolveIssueYear(iss);
        if (yr && Number(yr) >= 2025 && Number(yr) <= curYr) set.add(yr);
      }
    }
    if (curYr >= 2025) set.add(String(curYr));
    set.add('2025');
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  });

  const yearFilteredScanData = computed(() => {
    const raw = scanData.value;
    if (!raw || !Array.isArray(raw.tables)) return raw;
    const allowedDivs = getAllowedDivisions();
    const baseTables = raw.tables.filter((t) => allowedDivs.includes(t.division));
    if (scanActiveYear.value === 'all' && allowedDivs.length === ALL_DIVISIONS.length) return raw;

    const targetYr = scanActiveYear.value;
    const tables = baseTables.map((t) => {
      if (targetYr === 'all') return t;
      const filteredIssues = (t.issues || []).filter((iss) => resolveIssueYear(iss) === targetYr);
      const errCount = filteredIssues.filter((x) => x.severity === 'error').length;
      const warnCount = filteredIssues.filter((x) => x.severity === 'warning').length;
      const status = (t.status === 'failed' || t.status === 'unscanned')
        ? t.status
        : (errCount > 0 ? 'error' : (warnCount > 0 ? 'warning' : 'clean'));
      const filteredWl = (t.whitelisted_issues || []).filter((w) => !resolveIssueYear(w) || resolveIssueYear(w) === targetYr);
      return { ...t, issues: filteredIssues, error_count: errCount, warning_count: warnCount, status, whitelisted_issues: filteredWl, whitelisted_count: filteredWl.length };
    });

    const divisionSummary = allowedDivs.map((div) => {
      const list = tables.filter((t) => t.division === div);
      return {
        division: div,
        totalTables: list.length,
        scannedTables: list.filter((t) => t.status !== 'unscanned').length,
        problemTables: list.filter((t) => t.error_count > 0 || t.warning_count > 0 || t.status === 'failed').length,
        errorCount: list.reduce((s, t) => s + t.error_count, 0),
        warningCount: list.reduce((s, t) => s + t.warning_count, 0),
        failedCount: list.filter((t) => t.status === 'failed').length,
      };
    });

    return {
      ...raw,
      totalTables: tables.length,
      scannedTables: tables.filter((t) => t.status !== 'unscanned').length,
      problemTables: tables.filter((t) => t.error_count > 0 || t.warning_count > 0 || t.status === 'failed').length,
      totalErrors: tables.reduce((s, t) => s + t.error_count, 0),
      totalWarnings: tables.reduce((s, t) => s + t.warning_count, 0),
      divisionSummary,
      tables,
    };
  });

  const scanDivisionCards = computed(() => {
    const allowedDivs = getAllowedDivisions();
    const data = yearFilteredScanData.value;
    if (data && Array.isArray(data.divisionSummary)) {
      return data.divisionSummary.filter((d) => allowedDivs.includes(d.division));
    }
    return allowedDivs.map((division) => ({
      division,
      totalTables: 0,
      scannedTables: 0,
      problemTables: 0,
      errorCount: 0,
      warningCount: 0,
      failedCount: 0,
    }));
  });

  const scanHasAnyScanned = computed(() => Boolean(yearFilteredScanData.value && yearFilteredScanData.value.scannedTables > 0));

  const areaSummary = computed(() => {
    const activeDiv = getActiveChartDivision();
    const data = yearFilteredScanData.value;
    const allTables = (data && Array.isArray(data.tables)) ? data.tables : [];
    const divTables = activeDiv
      ? allTables.filter((t) => t.division === activeDiv)
      : allTables;
    const totalTables = divTables.length;
    const scannedTables = divTables.filter((t) => t.status && t.status !== 'unscanned').length;
    const errorCount = divTables.reduce((s, t) => s + Number(t.error_count || 0), 0);
    const warningCount = divTables.reduce((s, t) => s + Number(t.warning_count || 0), 0);
    const totalAnomalies = errorCount + warningCount;
    const problemTables = divTables.filter((t) => Number(t.error_count || 0) > 0 || Number(t.warning_count || 0) > 0 || t.status === 'failed').length;
    const cleanTables = divTables.filter((t) => t.status === 'clean' || (t.status && t.status !== 'unscanned' && t.status !== 'failed' && Number(t.error_count || 0) === 0 && Number(t.warning_count || 0) === 0)).length;
    const fmtPct = (num, den) => (den > 0 ? ((num / den) * 100).toFixed(1).replace('.', ',') + '%' : '0%');
    return {
      division: activeDiv,
      totalTables,
      scannedTables,
      problemTables,
      cleanTables,
      errorCount,
      warningCount,
      totalAnomalies,
      warnPctText: fmtPct(warningCount, totalAnomalies),
      problemPctText: fmtPct(problemTables, totalTables),
      cleanPctText: fmtPct(cleanTables, totalTables),
    };
  });

  const areaTopProblemTables = computed(() => {
    const activeDiv = getActiveChartDivision();
    const data = yearFilteredScanData.value;
    if (!data || !Array.isArray(data.tables)) return [];
    const divTables = activeDiv
      ? data.tables.filter((t) => t.division === activeDiv)
      : data.tables;
    const ranked = divTables
      .filter((t) => Number(t.error_count || 0) > 0 || Number(t.warning_count || 0) > 0)
      .sort((a, b) => (Number(b.error_count || 0) + Number(b.warning_count || 0)) - (Number(a.error_count || 0) + Number(a.warning_count || 0)))
      .slice(0, 5);
    const maxVal = Math.max(1, ...ranked.map((t) => Number(t.error_count || 0) + Number(t.warning_count || 0)));
    return ranked.map((t) => {
      const err = Number(t.error_count || 0);
      const warn = Number(t.warning_count || 0);
      return {
        ...t,
        errorPct: err > 0 ? Math.max(4, Math.round((err / maxVal) * 100)) : 0,
        warningPct: warn > 0 ? Math.max(4, Math.round((warn / maxVal) * 100)) : 0,
      };
    });
  });

  const scanFilteredGroups = computed(() => {
    const data = yearFilteredScanData.value;
    if (!data || !Array.isArray(data.tables)) return [];
    const allowedDivs = getAllowedDivisions();
    const divs = scanActiveDivision.value === 'all'
      ? allowedDivs
      : allowedDivs.filter((d) => d === scanActiveDivision.value);
    const q = (scanSearchQuery.value || '').trim().toLowerCase();

    return divs.map((div) => {
      const divTables = data.tables.filter((t) => t.division === div);
      const filteredTables = divTables
        .map((t) => {
          let filteredIssues = t.issues || [];
          if (scanViewFilter.value === 'error') {
            filteredIssues = filteredIssues.filter((i) => i.severity === 'error');
          } else if (scanViewFilter.value === 'warning') {
            filteredIssues = filteredIssues.filter((i) => i.severity === 'warning');
          }
          if (q) {
            filteredIssues = filteredIssues.filter((i) =>
              (i.column_name || '').toLowerCase().includes(q) ||
              (i.reason || '').toLowerCase().includes(q) ||
              String(i.excel_row || '').includes(q) ||
              (i.raw_value || '').toLowerCase().includes(q)
            );
          }
          return { ...t, filteredIssues };
        })
        .filter((t) => {
          if (q) {
            const matchTable = (t.label || '').toLowerCase().includes(q) ||
              (t.sheet_name || '').toLowerCase().includes(q) ||
              (t.pic || '').toLowerCase().includes(q) ||
              t.filteredIssues.length > 0;
            if (!matchTable) return false;
          }
          if (scanViewFilter.value === 'all') return true;
          if (scanViewFilter.value === 'error') return t.error_count > 0 || t.status === 'failed';
          if (scanViewFilter.value === 'warning') return t.warning_count > 0;
          return t.error_count > 0 || t.warning_count > 0 || t.status === 'failed';
        });

      const totalErr = divTables.reduce((s, t) => s + t.error_count, 0);
      const totalWarn = divTables.reduce((s, t) => s + t.warning_count, 0);
      const scannedCount = divTables.filter((t) => t.status !== 'unscanned').length;

      return {
        division: div,
        totalTables: divTables.length,
        scannedCount,
        errorCount: totalErr,
        warningCount: totalWarn,
        tables: filteredTables,
      };
    }).filter((g) => g.tables.length > 0 || scanViewFilter.value === 'all');
  });

  const scanMaxDivisionIssues = computed(() => {
    const cards = scanDivisionCards.value || [];
    let max = 1;
    for (const c of cards) {
      const sum = (c.errorCount || 0) + (c.warningCount || 0);
      if (sum > max) max = sum;
    }
    return max;
  });

  const scanRingStats = computed(() => {
    const data = yearFilteredScanData.value;
    const activeDiv = getActiveChartDivision();
    const divCard = activeDiv ? (data?.divisionSummary || []).find((c) => c.division === activeDiv) : null;
    const sc = divCard ? (divCard.scannedTables || 0) : (data?.scannedTables || 0);
    const pr = divCard ? (divCard.problemTables || 0) : (data?.problemTables || 0);
    const totalTables = divCard ? (divCard.totalTables || 0) : (data?.totalTables || 0);
    const totalAnomalies = divCard
      ? ((divCard.errorCount || 0) + (divCard.warningCount || 0))
      : ((data?.totalErrors || 0) + (data?.totalWarnings || 0));
    const percentFloat = sc > 0 ? (pr / sc) * 100 : 0;
    const percent = Math.round(percentFloat);
    const offset = Math.round(339.29 - (339.29 * (percentFloat / 100)));
    return {
      totalTables,
      scanned: sc,
      problem: pr,
      clean: Math.max(0, sc - pr),
      percent,
      percentFloat: Number(percentFloat.toFixed(1)),
      dashOffset: Math.max(0, Math.min(339.29, offset)),
      totalAnomalies,
    };
  });

  const scanProgressPercent = computed(() => {
    if (!scanProgress.totalCount) return 0;
    return Math.min(100, Math.round((scanProgress.completedCount / scanProgress.totalCount) * 100));
  });

  // ── Entrance & Tab-Switch Animated Telemetry ──
  const animKpiValues = reactive(
    Object.fromEntries(ALL_DIVISIONS.map((d) => [d, { error: 0, warning: 0 }]))
  );

  const animRingStats = reactive({
    totalTables: 0,
    problem: 0,
    clean: 0,
    percent: 0,
    percentText: '0%',
    totalAnomalies: 0,
    dashOffset: 339.29,
  });

  const animTotalErrors = ref(0);
  const animTotalWarnings = ref(0);

  const animBarWidths = reactive(
    Object.fromEntries(ALL_DIVISIONS.flatMap((d) => [[`${d}_error`, 0], [`${d}_warning`, 0]]))
  );

  let activeAnimRaf = null;
  let activeAnimRaf2 = null;
  let activeAnimTimer = null;
  let activeBarCleanupTimer = null;
  let lastEntranceAt = 0;

  function cancelActiveAnimation() {
    isEntranceRunning = false;
    if (activeAnimRaf) {
      cancelAnimationFrame(activeAnimRaf);
      activeAnimRaf = null;
    }
    if (activeAnimRaf2) {
      cancelAnimationFrame(activeAnimRaf2);
      activeAnimRaf2 = null;
    }
    if (activeAnimTimer) {
      clearTimeout(activeAnimTimer);
      activeAnimTimer = null;
    }
    if (activeBarCleanupTimer) {
      clearTimeout(activeBarCleanupTimer);
      activeBarCleanupTimer = null;
    }
    if (typeof document !== 'undefined') {
      const container = document.getElementById('dashboard-view-container');
      if (container) {
        container.querySelectorAll('.bento-track-fill').forEach((el) => {
          el.classList.remove('is-bar-reset', 'is-bar-entering');
        });
      }
    }
  }

  function prepareDashboardForEntrance() {
    if (typeof document === 'undefined') return;
    const prefersReduced = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    cancelActiveAnimation();
    const container = document.getElementById('dashboard-view-container');
    if (container) {
      container.querySelectorAll('.bento-track-fill').forEach((el) => {
        el.classList.remove('is-bar-entering');
        el.classList.add('is-bar-reset');
      });
    }
    const ringEl = document.getElementById('bentoScanRing');
    if (ringEl) {
      ringEl.style.transition = 'none';
      ringEl.style.strokeDashoffset = '339.29';
    }
  }

  function syncLiveDiagrams(data, immediate = false, { skipCancel = false, skipDom = false } = {}) {
    if (!data) return;
    if (!skipCancel) cancelActiveAnimation();

    const cards = data.divisionSummary || [];
    const activeDiv = getActiveChartDivision();
    const divCard = activeDiv ? cards.find((c) => c.division === activeDiv) : null;
    const sc = divCard ? (divCard.scannedTables || 0) : (data.scannedTables || 0);
    const pr = divCard ? (divCard.problemTables || 0) : (data.problemTables || 0);
    const totalTables = divCard ? (divCard.totalTables || 0) : (data.totalTables || 0);
    const percentFloat = sc > 0 ? (pr / sc) * 100 : 0;
    const percent = Math.round(percentFloat);
    const offset = Math.round(339.29 - (339.29 * (percentFloat / 100)));
    const dashOffset = Math.max(0, Math.min(339.29, offset));
    const totalAnomalies = divCard
      ? ((divCard.errorCount || 0) + (divCard.warningCount || 0))
      : ((data.totalErrors || 0) + (data.totalWarnings || 0));

    let maxIssues = 1;
    for (const c of cards) {
      const sum = (c.errorCount || 0) + (c.warningCount || 0);
      if (sum > maxIssues) maxIssues = sum;
    }

    const tgtErrors = data.totalErrors || 0;
    const tgtWarnings = data.totalWarnings || 0;

    animTotalErrors.value = tgtErrors;
    animTotalWarnings.value = tgtWarnings;

    ALL_DIVISIONS.forEach((div) => {
      const card = cards.find((c) => c.division === div);
      const e = card?.errorCount || 0;
      const w = card?.warningCount || 0;
      animKpiValues[div].error = e;
      animKpiValues[div].warning = w;
      animBarWidths[div + '_error'] = e > 0 ? Math.max(3, Math.round((e / maxIssues) * 100)) : 0;
      animBarWidths[div + '_warning'] = w > 0 ? Math.max(3, Math.round((w / maxIssues) * 100)) : 0;
    });

    animRingStats.totalTables = totalTables;
    animRingStats.problem = pr;
    animRingStats.clean = Math.max(0, sc - pr);
    animRingStats.percent = percent;
    const pFloatNum = Number(percentFloat.toFixed(1));
    animRingStats.percentText = (pFloatNum % 1 === 0 ? pFloatNum : pFloatNum.toFixed(1)).toString().replace('.', ',') + '%';
    animRingStats.totalAnomalies = totalAnomalies;
    animRingStats.dashOffset = dashOffset;

    if (!skipDom && typeof document !== 'undefined') {
      const ringEl = document.getElementById('bentoScanRing');
      if (ringEl) {
        if (immediate) {
          ringEl.style.transition = 'none';
          ringEl.style.strokeDashoffset = String(dashOffset);
        } else {
          ringEl.style.transition = '';
          ringEl.style.strokeDashoffset = String(dashOffset);
        }
      }
    }
  }

  function getAnimKpiNum(card) {
    if (!card || card.scannedTables === 0) return 0;
    const div = card.division;
    if (card.errorCount > 0) return animKpiValues[div]?.error ?? card.errorCount;
    if (card.warningCount > 0) return animKpiValues[div]?.warning ?? card.warningCount;
    return 0;
  }

  function triggerDashboardEntranceAnimations({ replayCascade = false, chartsOnly = false, force = false } = {}) {
    if (!scanData.value) return;
    const container = typeof document !== 'undefined' ? document.getElementById('dashboard-view-container') : null;
    if (typeof document !== 'undefined' && (!container || container.offsetParent === null)) return;

    const nowTs = Date.now();
    if (!force && nowTs - lastEntranceAt < 350) return;
    lastEntranceAt = nowTs;

    cancelActiveAnimation();
    isEntranceRunning = true;

    // Sync all reactive targets ONCE (final state) — zero Vue mutations per frame
    const filteredData = yearFilteredScanData.value;
    syncLiveDiagrams(filteredData, true, { skipCancel: true, skipDom: true });

    const prefersReduced = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      isEntranceRunning = false;
      initBentoAnimations();
      return;
    }

    // Optionally restart CSS slideUpFade cascade using a single batched reflow
    if (replayCascade && container) {
      const cascadeEls = container.querySelectorAll('.cascade-entry');
      cascadeEls.forEach((el) => {
        el.style.animation = 'none';
      });
      void container.offsetWidth;
      cascadeEls.forEach((el) => {
        el.style.animation = '';
      });
    }

    const summary = scanDivisionCards.value || [];
    const ring = scanRingStats.value || { problem: 0, clean: 0, percent: 0, percentFloat: 0, totalAnomalies: 0, dashOffset: 339.29 };
    const tgtErrors = filteredData?.totalErrors || 0;
    const tgtWarnings = filteredData?.totalWarnings || 0;
    const targetPercent = ring.percentFloat || ring.percent || 0;
    const finalPercentText = (targetPercent % 1 === 0 ? targetPercent : targetPercent.toFixed(1)).toString().replace('.', ',') + '%';

    const targets = Object.fromEntries(ALL_DIVISIONS.map((d) => [d, { error: 0, warning: 0, kpi: 0 }]));
    summary.forEach((c) => {
      if (targets[c.division]) {
        const err = c.errorCount || 0;
        const warn = c.warningCount || 0;
        targets[c.division].error = err;
        targets[c.division].warning = warn;
        targets[c.division].kpi = c.scannedTables === 0 ? 0 : (err > 0 ? err : (warn > 0 ? warn : 0));
      }
    });

    nextTick(() => {
      if (!container) return;
      const barFills = container.querySelectorAll('.bento-track-fill');
      const ringEl = document.getElementById('bentoScanRing');

      // Cache DOM nodes for zero-VDOM direct textContent count-up
      const kpiNodes = {};
      const barErrNodes = {};
      const barWarnNodes = {};
      if (!chartsOnly) {
        container.querySelectorAll('[data-anim-kpi]').forEach((el) => {
          kpiNodes[el.getAttribute('data-anim-kpi')] = el;
        });
      }
      container.querySelectorAll('[data-anim-bar-err]').forEach((el) => {
        barErrNodes[el.getAttribute('data-anim-bar-err')] = el;
      });
      container.querySelectorAll('[data-anim-bar-warn]').forEach((el) => {
        barWarnNodes[el.getAttribute('data-anim-bar-warn')] = el;
      });
      const countNodes = Array.from(container.querySelectorAll('[data-anim-count]')).map((el) => ({
        el,
        target: Number(el.getAttribute('data-anim-count')) || 0,
      }));
      const totalErrNodes = container.querySelectorAll('[data-anim-total="errors"]');
      const totalWarnNodes = container.querySelectorAll('[data-anim-total="warnings"]');
      const ringProblemNodes = container.querySelectorAll('[data-anim-ring="problem"]');
      const ringCleanNodes = container.querySelectorAll('[data-anim-ring="clean"]');
      const ringTotalNodes = container.querySelectorAll('[data-anim-ring="totalAnomalies"]');
      const ringPctNodes = container.querySelectorAll('[data-anim-ring="percentText"]');

      const applyCounts = (ease, isDone = false) => {
        ALL_DIVISIONS.forEach((div) => {
          const t = targets[div];
          if (!chartsOnly && kpiNodes[div]) kpiNodes[div].textContent = String(isDone ? t.kpi : Math.round(t.kpi * ease));
          if (barErrNodes[div]) barErrNodes[div].textContent = String(isDone ? t.error : Math.round(t.error * ease));
          if (barWarnNodes[div]) barWarnNodes[div].textContent = String(isDone ? t.warning : Math.round(t.warning * ease));
        });
        countNodes.forEach(({ el, target }) => {
          el.textContent = String(isDone ? target : Math.round(target * ease));
        });
        const eVal = String(isDone ? tgtErrors : Math.round(tgtErrors * ease));
        const wVal = String(isDone ? tgtWarnings : Math.round(tgtWarnings * ease));
        const pVal = String(isDone ? ring.problem : Math.round(ring.problem * ease));
        const cVal = String(isDone ? ring.clean : Math.round(ring.clean * ease));
        const aVal = String(isDone ? ring.totalAnomalies : Math.round(ring.totalAnomalies * ease));
        const pctVal = isDone ? finalPercentText : ((targetPercent * ease).toFixed(1).replace('.', ',') + '%');

        totalErrNodes.forEach((el) => { el.textContent = eVal; });
        totalWarnNodes.forEach((el) => { el.textContent = wVal; });
        ringProblemNodes.forEach((el) => { el.textContent = pVal; });
        ringCleanNodes.forEach((el) => { el.textContent = cVal; });
        ringTotalNodes.forEach((el) => { el.textContent = aVal; });
        ringPctNodes.forEach((el) => { el.textContent = pctVal; });
      };

      // Snap initial visual state to empty/0 without transition
      barFills.forEach((el) => {
        el.classList.remove('is-bar-entering');
        el.classList.add('is-bar-reset');
      });
      if (ringEl) {
        ringEl.style.transition = 'none';
        ringEl.style.strokeDashoffset = '339.29';
      }
      applyCounts(0, false);

      // Only force synchronous reflow on full entrance; chartsOnly relies on double-rAF to avoid blocking the KPI slider
      if (!chartsOnly) {
        void container.offsetWidth;
      }

      const startEntrance = () => {
        activeAnimRaf = requestAnimationFrame(() => {
          activeAnimRaf2 = requestAnimationFrame(() => {
            activeAnimRaf2 = null;

            // GPU-composited staggered bar entrance (scaleX + opacity only)
            barFills.forEach((el) => {
              el.classList.remove('is-bar-reset');
              el.classList.add('is-bar-entering');
            });

            if (ringEl) {
              ringEl.style.transition = '';
              ringEl.style.strokeDashoffset = String(ring.dashOffset);
            }

            // Lightweight direct-DOM count-up (650ms, cubic ease-out)
            const duration = 650;
            const startTime = performance.now();

            function step(now) {
              const progress = Math.min((now - startTime) / duration, 1);
              const ease = 1 - Math.pow(1 - progress, 3);
              if (progress < 1) {
                applyCounts(ease, false);
                activeAnimRaf = requestAnimationFrame(step);
              } else {
                applyCounts(1, true);
                activeAnimRaf = null;
              }
            }

            activeAnimRaf = requestAnimationFrame(step);

            activeBarCleanupTimer = setTimeout(() => {
              barFills.forEach((el) => {
                el.classList.remove('is-bar-entering');
              });
              isEntranceRunning = false;
              if (!chartsOnly) {
                initBentoAnimations();
              }
              activeBarCleanupTimer = null;
            }, 900);
          });
        });
      };

      const startDelay = replayCascade ? 140 : (chartsOnly ? 60 : 0);
      if (startDelay > 0) {
        activeAnimTimer = setTimeout(() => {
          activeAnimTimer = null;
          startEntrance();
        }, startDelay);
      } else {
        startEntrance();
      }
    });
  }

  // ── Option C: Slide-over Drawer Methods ──
  const scanDrawerTable = computed(() => {
    if (!scanDrawerTableKey.value) return null;
    const list = yearFilteredScanData.value?.tables || [];
    return list.find((t) => t.table_name === scanDrawerTableKey.value) || null;
  });

  function openScanDrawer(tbl) {
    if (!tbl) return;
    scanDrawerTableKey.value = tbl.table_name;
    scanDrawerSearch.value = '';
    scanDrawerLvl.value = 'all';
    scanDrawerVisibleLimit.value = 60;
    scanDrawerOpen.value = true;
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
  }

  function closeScanDrawer() {
    scanDrawerOpen.value = false;
    if (typeof document !== 'undefined') {
      document.body.style.overflow = '';
    }
  }

  function setScanDrawerLvl(lvl) {
    scanDrawerLvl.value = lvl;
    scanDrawerVisibleLimit.value = 60;
  }

  function showMoreScanDrawerIssues(showAll = false) {
    scanDrawerVisibleLimit.value = showAll ? Math.max(scanDrawerIssues.value.length, 60) : (scanDrawerVisibleLimit.value + 60);
  }

  const ROLE_TO_AREA = { produksi: 'Produksi', qc: 'QC', pa: 'PA', rmw: 'RMW', fgw: 'FGW' };
  const whitelistingKey = ref('');

  function canMarkScanValid(tbl) {
    if (!tbl) return false;
    const role = window.sjaAuth?.state?.user?.role || window.sjaAuth?.currentRole?.value || '';
    if (role === 'admin') return true;
    return Boolean(ROLE_TO_AREA[role] && ROLE_TO_AREA[role] === tbl.division);
  }

  async function markScanIssueValid(tbl, iss) {
    if (!tbl || !iss || whitelistingKey.value) return;
    const key = `${iss.table_name || tbl.table_name}:${iss.excel_row}:${iss.column_name || ''}`;
    whitelistingKey.value = key;
    try {
      const res = await fetch('/api/scanner/whitelist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          table_name: iss.table_name || tbl.table_name,
          excel_row: iss.excel_row,
          column_name: iss.column_name || '',
          raw_value: iss.raw_value ?? '',
          severity: iss.severity === 'warning' ? 'warning' : 'error',
          reason: iss.reason || '',
          issue_year: iss.issue_year || null,
          batch_context: iss.batch_context || null,
          sheet_url: iss.sheet_url || tbl.sheet_url || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Gagal menandai data valid.');
      if (json.data) {
        scanData.value = json.data;
        syncLiveDiagrams(yearFilteredScanData.value, false);
      }
      showToast(`Baris #${iss.excel_row} ditandai "Data Tidak Error" (tidak muncul lagi saat scan ulang).`, 3000);
      return true;
    } catch (err) {
      showToast(err.message || 'Gagal menandai data tidak error.', 3500);
      return false;
    } finally {
      whitelistingKey.value = '';
    }
  }

  async function restoreWhitelistedIssue(tbl, wlItem) {
    if (!wlItem?.id || whitelistingKey.value) return;
    whitelistingKey.value = `wl:${wlItem.id}`;
    try {
      const res = await fetch(`/api/scanner/whitelist/${wlItem.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Gagal mengembalikan error.');
      if (json.data) {
        scanData.value = json.data;
        syncLiveDiagrams(yearFilteredScanData.value, false);
      }
      const nextTbl = (yearFilteredScanData.value?.tables || []).find((t) => t.table_name === scanDrawerTableKey.value);
      if (scanDrawerLvl.value === 'whitelisted' && !(nextTbl?.whitelisted_issues?.length)) {
        scanDrawerLvl.value = 'all';
      }
      showToast(`Baris #${wlItem.excel_row} dikembalikan ke daftar error aktif.`, 3000);
    } catch (err) {
      showToast(err.message || 'Gagal membatalkan tanda valid.', 3500);
    } finally {
      whitelistingKey.value = '';
    }
  }

  const scanDrawerIssues = computed(() => {
    const tbl = scanDrawerTable.value;
    if (!tbl) return [];
    const lvl = scanDrawerLvl.value;
    const q = (scanDrawerSearch.value || '').trim().toLowerCase();

    if (lvl === 'whitelisted') {
      const wl = Array.isArray(tbl.whitelisted_issues) ? tbl.whitelisted_issues : [];
      return wl.filter((iss) => {
        if (!q) return true;
        return (
          String(iss.excel_row || '').toLowerCase().includes(q) ||
          (iss.column_name || '').toLowerCase().includes(q) ||
          (iss.reason || '').toLowerCase().includes(q) ||
          (iss.raw_value || '').toLowerCase().includes(q) ||
          (iss.approved_by || '').toLowerCase().includes(q)
        );
      });
    }

    if (!Array.isArray(tbl.issues)) return [];
    return tbl.issues.filter((iss) => {
      const isImport = (iss.reason || '').startsWith('[IMPORT]');
      if (lvl === 'import') {
        if (!isImport) return false;
      } else if (lvl === 'scanner') {
        if (isImport) return false;
      } else if (lvl !== 'all') {
        if (iss.severity !== lvl) return false;
      }
      if (!q) return true;
      return (
        String(iss.excel_row || '').toLowerCase().includes(q) ||
        (iss.column_name || '').toLowerCase().includes(q) ||
        (iss.reason || '').toLowerCase().includes(q) ||
        (iss.raw_value || '').toLowerCase().includes(q)
      );
    }).sort((a, b) => (Number(b.excel_row || 0) - Number(a.excel_row || 0)) || (Number(b.id || 0) - Number(a.id || 0)));
  });

  const scanDrawerVisibleIssues = computed(() => scanDrawerIssues.value.slice(0, scanDrawerVisibleLimit.value));

  function copyScanAnomalyInfo(tblLabel, iss) {
    const text = `[PT. SJA Traceability - Anomali Data]\nTabel: ${tblLabel || '-'}\nLokasi: Baris ${iss.excel_row || '-'} (Kolom: ${iss.column_name || '-'})\nTingkat: ${iss.severity === 'error' ? 'Error' : 'Peringatan'}\nMasalah: ${iss.reason || '-'}\nNilai Mentah: ${iss.raw_value || '-'}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(`Info Baris ${iss.excel_row} disalin ke clipboard!`, 2500);
      }).catch(() => {
        showToast(`Info Baris ${iss.excel_row} disalin!`, 2500);
      });
    } else {
      showToast(`Info Baris ${iss.excel_row} disalin!`, 2500);
    }
  }

  // ── Scan Division Picker Dropdown Methods ──
  function toggleScanDropdown() {
    if (scanLoading.value) return;
    scanDropdownOpen.value = !scanDropdownOpen.value;
  }

  function closeScanDropdown() {
    scanDropdownOpen.value = false;
  }

  function startScanWithScope(scopeStr) {
    scanDropdownOpen.value = false;
    scanScope.value = scopeStr;
    if (scopeStr.startsWith('div:')) {
      const divName = scopeStr.slice(4);
      setScanDivision(divName);
    } else if (scopeStr === 'all') {
      setScanDivision('all');
    }
    runDataScan();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('click', (e) => {
      const scanBtnWrap = document.getElementById('scanBtnWrap');
      if (scanBtnWrap && !scanBtnWrap.contains(e.target)) {
        scanDropdownOpen.value = false;
      }
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (scanDrawerOpen.value) closeScanDrawer();
        if (scanDropdownOpen.value) closeScanDropdown();
      }
    });
  }

  function resolveIssueSheetUrl(iss, table) {
    if (!iss) return table?.sheet_url || null;
    if (iss.sheet_url && iss.sheet_url.includes('&range=')) return iss.sheet_url;
    const base = iss.sheet_url || table?.sheet_url;
    if (!base) return null;
    if (iss.excel_row) {
      const sep = base.includes('#') ? '&' : '#';
      return `${base}${sep}range=A${iss.excel_row}`;
    }
    return base;
  }

  // Hitung berapa baris import rejection vs scanner anomaly di suatu tabel
  function countImportRejections(tbl) {
    if (!tbl || !Array.isArray(tbl.issues)) return 0;
    return tbl.issues.filter((i) => (i.reason || '').startsWith('[IMPORT]')).length;
  }

  function isScannerIssue(iss) {
    return !(iss.reason || '').startsWith('[IMPORT]');
  }

  function isImportIssue(iss) {
    return (iss.reason || '').startsWith('[IMPORT]');
  }

  return {
    scanCatalogGrouped,
    resolveIssueSheetUrl,
    scanScope,
    scanLoading,
    scanCancelling,
    scanningSingleTable,
    scanError,
    scanData,
    yearFilteredScanData,
    scanActiveDivision,
    scanActiveYear,
    availableScanYears,
    scanViewFilter,
    scanSearchQuery,
    scanExpandedTables,
    scanProgress,
    scanProgressPercent,
    scanDivisionCards,
    scanMaxDivisionIssues,
    scanRingStats,
    scanHasAnyScanned,
    areaSummary,
    areaTopProblemTables,
    scanFilteredGroups,
    loadScannerCatalog,
    loadScannerResults,
    runDataScan,
    cancelDataScan,
    clearScannerResults,
    toggleScanDivisionFilter,
    setScanDivision,
    setScanYear,
    setScanViewFilter,
    scanTableSwitching,
    initBentoAnimations,
    toggleScanTableExpand,
    getScanRowLimit,
    showMoreScanRows,
    formatScanTimestamp,
    // Option C Exports
    scanDrawerOpen,
    scanDrawerTable,
    scanDrawerSearch,
    scanDrawerLvl,
    scanDrawerIssues,
    scanDrawerVisibleIssues,
    scanDrawerVisibleLimit,
    showMoreScanDrawerIssues,
    openScanDrawer,
    closeScanDrawer,
    setScanDrawerLvl,
    copyScanAnomalyInfo,
    whitelistingKey,
    canMarkScanValid,
    markScanIssueValid,
    restoreWhitelistedIssue,
    // Animated Telemetry Exports
    syncLiveDiagrams,
    animKpiValues,
    animRingStats,
    animBarWidths,
    animTotalErrors,
    animTotalWarnings,
    getAnimKpiNum,
    prepareDashboardForEntrance,
    triggerDashboardEntranceAnimations,
    // Scan Dropdown Exports
    scanDropdownOpen,
    toggleScanDropdown,
    closeScanDropdown,
    startScanWithScope,
    // Import Rejection Helpers
    countImportRejections,
    isScannerIssue,
    isImportIssue,
  };
};
