(function () {
  function authHeaders() {
    return window.sjaAuth && typeof window.sjaAuth.getAuthHeaders === 'function'
      ? window.sjaAuth.getAuthHeaders()
      : {};
  }

  function buildForwardCode(fwd) {
    const jk = String(fwd?.jenisKopi || '').replace(/\s+/g, '').replace(/^0+/, '').toUpperCase();
    const tgl = String(fwd?.tanggalMasuk || '').trim();
    const pol = String(fwd?.noPol || '').replace(/\s+/g, '').toUpperCase();
    if (!jk || !tgl) return '';
    const base = `FWD:${jk}@${tgl}`;
    return pol ? `${base}#${pol}`.slice(0, 62) : base;
  }

  window.useForwardTrace = function useForwardTrace({ Vue, draftSession, showNewSessionModal, activeSession, activeTab, traceForm, getTraceForm, traceResult, doTrace }) {
    const { ref, reactive, computed, watch, nextTick } = Vue;

    const forwardOptions = reactive({
      years: [], suppliers: [], jenisKopiList: [], arrivals: [], trucks: [], loading: false,
    });
    const forwardVerifyState = reactive({
      status: 'idle', key: '', data: null, message: '',
    });
    const forwardTracing = ref(false);
    const forwardError = ref('');
    const forwardResult = ref(null);
    const forwardDrillBatch = ref(null);
    const selectedForwardStage = ref('raw-material');
    const forwardBatchSearch = ref('');
    const forwardBatchFilter = ref('all'); // 'all' | 'primary' | 'rework' | 'shipped' | 'gbj'
    const forwardSourceExpanded = ref(true);
    const expandedForwardTrucks = reactive({});
    const expandedForwardBatches = reactive({});
    const forwardBatchDetails = reactive({});
    const forwardReportBatchFilter = ref('');
    const forwardReportLoading = ref(false);
    let verifyTimer = null;

    function resetForwardDetailCache() {
      Object.keys(expandedForwardTrucks).forEach((k) => delete expandedForwardTrucks[k]);
      Object.keys(expandedForwardBatches).forEach((k) => delete expandedForwardBatches[k]);
      Object.keys(forwardBatchDetails).forEach((k) => delete forwardBatchDetails[k]);
      forwardReportBatchFilter.value = '';
    }

    const forwardReportLoadedCount = computed(() => {
      const list = forwardResult.value?.affected_batches || [];
      return list.filter((b) => Boolean(forwardBatchDetails[b.noBatchFull]?.trace)).length;
    });

    async function ensureAllForwardBatchDetails() {
      const list = forwardResult.value?.affected_batches || [];
      const pending = list.filter((b) => !forwardBatchDetails[b.noBatchFull]?.trace && !forwardBatchDetails[b.noBatchFull]?.loading);
      if (!pending.length) return;
      forwardReportLoading.value = true;
      try {
        let idx = 0;
        const worker = async () => {
          while (idx < pending.length) {
            const item = pending[idx++];
            await loadForwardBatchDetail(item);
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
      } finally {
        forwardReportLoading.value = false;
      }
    }

    async function loadForwardBatchDetail(batchItem) {
      const key = batchItem?.noBatchFull;
      if (!key) return null;
      if (forwardBatchDetails[key]?.clusters || forwardBatchDetails[key]?.loading) return forwardBatchDetails[key];
      forwardBatchDetails[key] = { loading: true, error: '', trace: null, clusters: null };
      try {
        const params = new URLSearchParams({
          noBatch: key,
          tower: String(batchItem.tower || '1'),
          tahun: String(batchItem.tahun || 2026),
        });
        const res = await fetch(`/api/trace?${params.toString()}`, { headers: authHeaders(), cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) throw new Error(data.error || 'Gagal memuat detail Produksi, QC, dan PA.');
        const clusters = typeof window.buildClusterData === 'function'
          ? window.buildClusterData(data, String(batchItem.tower || '1'))
          : {};
        forwardBatchDetails[key] = { loading: false, error: '', trace: data, clusters };
        return forwardBatchDetails[key];
      } catch (err) {
        forwardBatchDetails[key] = { loading: false, error: err.message || 'Gagal memuat detail batch.', trace: null, clusters: null };
        return forwardBatchDetails[key];
      }
    }

    function toggleForwardBatch(batchItem) {
      const key = batchItem?.noBatchFull;
      if (!key) return;
      const next = !expandedForwardBatches[key];
      expandedForwardBatches[key] = next;
      if (next && !forwardBatchDetails[key]?.clusters && !forwardBatchDetails[key]?.loading) {
        loadForwardBatchDetail(batchItem);
      }
    }

    async function expandAllForwardBatches() {
      const list = filteredForwardBatches.value || [];
      list.forEach((b) => { expandedForwardBatches[b.noBatchFull] = true; });
      const pending = list.filter((b) => !forwardBatchDetails[b.noBatchFull]?.clusters && !forwardBatchDetails[b.noBatchFull]?.loading);
      let idx = 0;
      const worker = async () => {
        while (idx < pending.length) {
          const item = pending[idx++];
          await loadForwardBatchDetail(item);
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, pending.length) }, worker));
    }

    function collapseAllForwardBatches() {
      Object.keys(expandedForwardBatches).forEach((k) => { expandedForwardBatches[k] = false; });
    }

    function getForwardBatchSubflows(batchItem, stageKey) {
      const key = batchItem?.noBatchFull;
      const stg = stageKey || selectedForwardStage.value;
      const subflows = forwardBatchDetails[key]?.clusters?.[stg]?.subflows || [];
      if (stg === 'roasting') {
        return subflows.filter((sf) => !String(sf.flowNumber || '').includes('10'));
      }
      return subflows;
    }

    const forwardStageConfig = window.FORWARD_STAGE_CONFIG || [];
    const forwardDocumentSections = computed(() => {
      // Touch reactive cache counter so sections update live as each batch finishes loading
      const _loaded = forwardReportLoadedCount.value;
      const _filter = forwardReportBatchFilter.value;
      if (typeof window.buildForwardDocumentSections !== 'function') return [];
      return window.buildForwardDocumentSections(forwardResult.value, forwardBatchDetails, _filter, _loaded);
    });
    const forwardAllExpanded = computed(() => {
      const list = filteredForwardBatches.value || [];
      return list.length > 0 && list.some((b) => Boolean(expandedForwardBatches[b.noBatchFull]));
    });
    const filteredForwardBatches = computed(() => {
      const list = forwardResult.value?.affected_batches || [];
      const q = String(forwardBatchSearch.value || '').trim().toLowerCase();
      return list.filter((b) => {
        if (selectedForwardStage.value === 'rework' && b.generation !== 2) return false;
        if (!q) return true;
        return [b.noBatchFull, b.nama_produk, b.distribusi?.tujuan, b.distribusi?.no_sj, b.parent_batch]
          .some((v) => String(v || '').toLowerCase().includes(q));
      });
    });
    function updateForwardStagePill() {
      nextTick(() => {
        const container = document.getElementById('forward-stage-chips-container');
        const pill = document.getElementById('forward-stage-active-pill');
        if (!container || !pill) return;
        const targetBtn = container.querySelector(`[data-forward-stage="${selectedForwardStage.value}"]`);
        if (!targetBtn || !targetBtn.offsetWidth || !targetBtn.offsetHeight) {
          pill.style.opacity = '0';
          return;
        }
        let offsetX = targetBtn.offsetLeft;
        let offsetY = targetBtn.offsetTop;
        if (targetBtn.offsetParent !== container) {
          const cRect = container.getBoundingClientRect();
          const bRect = targetBtn.getBoundingClientRect();
          offsetX = Math.round(bRect.left - cRect.left + (container.scrollLeft || 0));
          offsetY = Math.round(bRect.top - cRect.top + (container.scrollTop || 0));
        }
        pill.style.width = `${targetBtn.offsetWidth}px`;
        pill.style.height = `${targetBtn.offsetHeight}px`;
        pill.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
        pill.style.opacity = '1';
      });
    }

    function selectForwardStage(key) {
      selectedForwardStage.value = key;
      updateForwardStagePill();
      setTimeout(updateForwardStagePill, 40);
      setTimeout(updateForwardStagePill, 120);
    }

    const currentForwardKey = computed(() => {
      const f = draftSession.forward || {};
      if (!f.supplier || !f.jenisKopi || !f.tanggalMasuk) return '';
      return `${String(f.supplier).trim().toUpperCase()}|${String(f.jenisKopi).trim().toUpperCase()}|${String(f.tanggalMasuk).trim()}|${String(f.noPol || '').trim().toUpperCase()}`;
    });

    async function fetchForwardOptions() {
      const f = draftSession.forward || {};
      forwardOptions.loading = true;
      try {
        const params = new URLSearchParams();
        if (f.tahunKedatangan) params.set('tahun', String(f.tahunKedatangan));
        if (f.supplier) params.set('supplier', String(f.supplier));
        if (f.jenisKopi) params.set('jenisKopi', String(f.jenisKopi));
        if (f.tanggalMasuk) params.set('tanggalMasuk', String(f.tanggalMasuk));
        const res = await fetch(`/api/trace/forward/options?${params.toString()}`, { headers: authHeaders(), cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          forwardOptions.years = data.years || [];
          forwardOptions.suppliers = data.suppliers || [];
          forwardOptions.jenisKopiList = data.jenisKopiList || [];
          forwardOptions.arrivals = data.arrivals || [];
          forwardOptions.trucks = data.trucks || [];
          if (f.jenisKopi && forwardOptions.suppliers.length === 1 && !f.supplier) {
            draftSession.forward.supplier = forwardOptions.suppliers[0].label;
          }
        }
      } catch (_) {
        // Keep previous options
      } finally {
        forwardOptions.loading = false;
      }
    }

    async function verifyDraftForwardNow() {
      const f = draftSession.forward || {};
      const key = currentForwardKey.value;
      if (!key) {
        forwardVerifyState.status = 'idle'; forwardVerifyState.key = '';
        forwardVerifyState.data = null; forwardVerifyState.message = '';
        return false;
      }
      forwardVerifyState.status = 'checking';
      forwardVerifyState.key = key;
      try {
        const params = new URLSearchParams({
          supplier: String(f.supplier).trim(),
          jenisKopi: String(f.jenisKopi).trim(),
          tanggalMasuk: String(f.tanggalMasuk).trim(),
          noPol: String(f.noPol || '').trim(),
          _t: String(Date.now()),
        });
        const res = await fetch(`/api/trace/forward/check?${params.toString()}`, { headers: authHeaders(), cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (key !== currentForwardKey.value) return false;
        if (res.ok && data.exists) {
          forwardVerifyState.status = 'found';
          forwardVerifyState.data = data;
          forwardVerifyState.message = '';
          const gdg = (data.gudangList || []).join(', ');
          draftSession.forward.namaBahan = `Biji Kopi Mentah ${data.normalizedCoffee || f.jenisKopi}`;
          draftSession.forward.supplierBahan = data.supplier || (data.suppliers || []).join(', ');
          draftSession.forward.tglKedatangan = data.tanggalDmy || f.tanggalMasuk;
          draftSession.forward.tanggalDmy = data.tanggalDmy || f.tanggalMasuk;
          draftSession.forward.lokasiBahan = gdg ? `Gudang Bahan Baku (${gdg})` : 'Gudang Bahan Baku';
          draftSession.forward.suratJalanList = (data.suratJalanList || []).join(', ');
          return true;
        }
        forwardVerifyState.status = res.ok ? 'not_found' : 'error';
        forwardVerifyState.data = data;
        forwardVerifyState.message = data.message || data.error || 'Data tidak ditemukan di gbb_penerimaan.';
        return false;
      } catch (err) {
        if (key !== currentForwardKey.value) return false;
        forwardVerifyState.status = 'error'; forwardVerifyState.data = null;
        forwardVerifyState.message = err.message || 'Gagal memeriksa database MySQL.';
        return false;
      }
    }

    function selectForwardArrival(arr) {
      if (!arr) return;
      draftSession.forward.tanggalMasuk = arr.tanggalMasuk;
      draftSession.forward.tanggalDmy = arr.tanggalDmy;
      draftSession.forward.noPol = '';
    }

    function resetForwardDraftState() {
      forwardVerifyState.status = 'idle'; forwardVerifyState.key = '';
      forwardVerifyState.data = null; forwardVerifyState.message = '';
      forwardOptions.suppliers = []; forwardOptions.jenisKopiList = [];
      forwardOptions.arrivals = []; forwardOptions.trucks = [];
    }

    async function runForwardTrace(fwdCfg) {
      const cfg = fwdCfg || activeSession.value?.forward;
      if (!cfg?.jenisKopi || !cfg?.tanggalMasuk) {
        forwardResult.value = null;
        forwardError.value = 'Konfigurasi supplier, jenis kopi, dan tanggal kedatangan belum lengkap.';
        return null;
      }
      forwardTracing.value = true; forwardError.value = ''; forwardDrillBatch.value = null;
      resetForwardDetailCache();
      try {
        const params = new URLSearchParams({
          supplier: String(cfg.supplier || cfg.supplierBahan || '').trim(),
          jenisKopi: String(cfg.jenisKopi).trim(),
          tanggalMasuk: String(cfg.tanggalMasuk).trim(),
          noPol: String(cfg.noPol || '').trim(),
          _t: String(Date.now()),
        });
        const res = await fetch(`/api/trace/forward?${params.toString()}`, { headers: authHeaders(), cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menjalankan penelusuran forward.');
        forwardResult.value = data;
        if (activeSession.value) activeSession.value.forwardResult = data;
        if (data.affected_batches?.length) {
          const first = data.affected_batches[0];
          expandedForwardBatches[first.noBatchFull] = true;
          loadForwardBatchDetail(first);
        }
        return data;
      } catch (err) {
        forwardResult.value = null;
        forwardError.value = err.message || 'Gagal menjalankan penelusuran forward.';
        return null;
      } finally {
        forwardTracing.value = false;
      }
    }

    async function openForwardBatchDetail(batchItem) {
      if (!batchItem?.noBatchFull) return;
      forwardDrillBatch.value = batchItem;
      const tf = typeof getTraceForm === 'function' ? getTraceForm() : traceForm;
      if (tf) { tf.noBatch = batchItem.noBatchFull; tf.tower = String(batchItem.tower || '1'); tf.tahun = Number(batchItem.tahun || 2026); }
      traceResult.value = null;
      if (typeof doTrace === 'function') await doTrace(false);
    }

    function closeForwardBatchDetail() { forwardDrillBatch.value = null; traceResult.value = null; }

    watch(
      [() => activeTab?.value, () => activeSession.value?.jenis, () => forwardResult.value],
      ([tab, jenis, res]) => {
        if (tab === 'report' && jenis === 'Forward' && res?.found && res.affected_batches?.length) {
          ensureAllForwardBatchDetails();
        }
      }
    );

    watch(
      () => forwardResult.value,
      (res) => {
        if (!res?.found) return;
        updateForwardStagePill();
        setTimeout(updateForwardStagePill, 80);
        if (!res.affected_batches?.length) return;
        const first = res.affected_batches[0];
        if (!Object.keys(expandedForwardBatches).length) {
          expandedForwardBatches[first.noBatchFull] = true;
          loadForwardBatchDetail(first);
        }
      }
    );

    watch(
      () => activeTab?.value,
      (tab) => {
        if (tab === 'pipeline' && activeSession.value?.jenis === 'Forward') {
          updateForwardStagePill();
          setTimeout(updateForwardStagePill, 80);
        }
      }
    );

    watch(
      [() => showNewSessionModal.value, () => draftSession.jenis, () => draftSession.forward?.tahunKedatangan, () => draftSession.forward?.supplier, () => draftSession.forward?.jenisKopi, () => draftSession.forward?.tanggalMasuk, () => draftSession.forward?.noPol],
      () => {
        if (!showNewSessionModal.value || draftSession.jenis !== 'Forward') return;
        fetchForwardOptions();
        if (verifyTimer) clearTimeout(verifyTimer);
        if (!currentForwardKey.value) {
          forwardVerifyState.status = 'idle'; forwardVerifyState.key = '';
          forwardVerifyState.data = null; forwardVerifyState.message = '';
          return;
        }
        forwardVerifyState.status = 'checking';
        verifyTimer = setTimeout(() => { verifyDraftForwardNow(); }, 200);
      }
    );

    function groupForwardTruckLots(lots = []) {
      const toIso = (d) => {
        const m = String(d || '').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        return m ? `${m[3]}-${m[2]}-${m[1]}` : '9999-99-99';
      };
      const map = new Map();
      (lots || []).forEach((lot) => {
        const isSisa = lot.sumber_jejak === 'SISA_GBB';
        const key = isSisa ? '__SISA_GBB__' : (lot.tgl_serah_terima || '-');
        if (!map.has(key)) {
          map.set(key, {
            key, isSisa, sortKey: isSisa ? '9999-99-99' : toIso(key),
            label: isSisa ? 'Belum Diserahkan ke UPBM (Sisa GBB)' : key,
            masukKg: 0, keluarKg: 0, items: [],
          });
        }
        const g = map.get(key);
        g.masukKg = Number((g.masukKg + (Number(lot.berat_masuk_kg) || 0)).toFixed(1));
        g.keluarKg = Number((g.keluarKg + (Number(lot.berat_keluar_kg) || 0)).toFixed(1));
        g.items.push(lot);
      });
      return [...map.values()].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    }

    return {
      forwardOptions, forwardVerifyState, forwardTracing, forwardError, forwardResult, forwardDrillBatch,
      selectedForwardStage, forwardStageConfig, forwardBatchSearch, forwardBatchFilter,
      forwardSourceExpanded, expandedForwardTrucks, expandedForwardBatches, forwardBatchDetails,
      toggleForwardTruck: (idx) => { expandedForwardTrucks[idx] = !expandedForwardTrucks[idx]; },
      groupForwardTruckLots,
      forwardReportBatchFilter, forwardReportLoading, forwardReportLoadedCount, ensureAllForwardBatchDetails,
      filteredForwardBatches, forwardAllExpanded,
      forwardDocumentSections, selectForwardStage, updateForwardStagePill,
      loadForwardBatchDetail, toggleForwardBatch, expandAllForwardBatches, collapseAllForwardBatches, getForwardBatchSubflows,
      currentForwardKey, buildForwardCode, fetchForwardOptions, verifyDraftForwardNow,
      selectForwardArrival, resetForwardDraftState,
      runForwardTrace, openForwardBatchDetail, closeForwardBatchDetail,
    };
  };
})();
