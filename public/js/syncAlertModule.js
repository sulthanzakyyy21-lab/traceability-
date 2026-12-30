window.useSyncAlerts = function useSyncAlerts({ authIsLoggedIn, isAdmin, copiedToast, onAfterRetry } = {}) {
  const { ref, computed } = Vue;

  const syncFailures = ref([]);
  const syncAlertOpen = ref(false);
  const syncAlertLoading = ref(false);
  const syncAlertRetrying = ref('');

  const syncFailureCount = computed(() => syncFailures.value.length);

  function authHeaders() {
    return window.sjaAuth && typeof window.sjaAuth.getAuthHeaders === 'function'
      ? window.sjaAuth.getAuthHeaders()
      : {};
  }

  function showToast(msg, duration = 4000) {
    if (!copiedToast) return;
    copiedToast.value = msg;
    setTimeout(() => {
      if (copiedToast.value === msg) copiedToast.value = '';
    }, duration);
  }

  async function fetchSyncFailures() {
    if (authIsLoggedIn && !authIsLoggedIn.value) {
      syncFailures.value = [];
      return [];
    }
    syncAlertLoading.value = true;
    try {
      const res = await fetch('/api/gsheet/failures', {
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (!res.ok) return syncFailures.value;
      const json = await res.json();
      if (json.success && Array.isArray(json.failures)) {
        syncFailures.value = json.failures;
        if (json.failures.length === 0) syncAlertOpen.value = false;
      }
      return syncFailures.value;
    } catch {
      return syncFailures.value;
    } finally {
      syncAlertLoading.value = false;
    }
  }

  function toggleSyncAlertMenu() {
    syncAlertOpen.value = !syncAlertOpen.value;
    if (syncAlertOpen.value) fetchSyncFailures();
  }

  async function retryFailedTable(item) {
    if (!isAdmin?.value || !item?.table_name || syncAlertRetrying.value) return;
    syncAlertRetrying.value = item.table_name;
    try {
      const res = await fetch(`/api/gsheet/sync/${encodeURIComponent(item.table_name)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ force: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || data.message || `Gagal menarik ${item.label || item.table_name}.`);
      }
      await fetchSyncFailures();
      if (typeof onAfterRetry === 'function') await onAfterRetry();
      showToast(`✓ ${item.label || item.table_name} berhasil ditarik ulang.`, 3500);
    } catch (err) {
      await fetchSyncFailures();
      showToast(`Gagal tarik ulang ${item.label || item.table_name}: ${err.message}`, 5000);
    } finally {
      syncAlertRetrying.value = '';
    }
  }

  async function retryAllFailedTables() {
    if (!isAdmin?.value || syncAlertRetrying.value || syncFailures.value.length === 0) return;
    syncAlertRetrying.value = '__ALL__';
    const snapshot = [...syncFailures.value];
    let okCount = 0;
    let failCount = 0;
    try {
      for (const item of snapshot) {
        try {
          const res = await fetch(`/api/gsheet/sync/${encodeURIComponent(item.table_name)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
            body: JSON.stringify({ force: true }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.success !== false) okCount++;
          else failCount++;
        } catch {
          failCount++;
        }
      }
      await fetchSyncFailures();
      if (typeof onAfterRetry === 'function') await onAfterRetry();
      if (failCount === 0) {
        showToast(`✓ Seluruh ${okCount} tabel berhasil ditarik ulang.`, 4000);
      } else {
        showToast(`Tarik ulang selesai: ${okCount} berhasil, ${failCount} masih gagal.`, 5000);
      }
    } finally {
      syncAlertRetrying.value = '';
    }
  }

  async function dismissSyncFailureItem(tableName) {
    if (!isAdmin?.value || !tableName) return;
    try {
      const res = await fetch(`/api/gsheet/failures/${encodeURIComponent(tableName)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) await fetchSyncFailures();
    } catch {}
  }

  function formatSyncFailTime(ts) {
    if (!ts) return '-';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return String(ts);
    return d.toLocaleString('id-ID', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    }) + ' WIB';
  }

  function formatSyncTriggerLabel(src) {
    if (src === 'daily_auto') return 'DailySync Otomatis';
    if (src === 'daily_catchup') return 'DailySync Catch-Up';
    if (src === 'single') return 'Sync Per Tabel';
    return 'Sync Manual';
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('click', (e) => {
      const wrap = document.getElementById('sync-failure-alert-container');
      if (wrap && !wrap.contains(e.target)) syncAlertOpen.value = false;
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') syncAlertOpen.value = false;
    });
  }

  return {
    syncFailures,
    syncFailureCount,
    syncAlertOpen,
    syncAlertLoading,
    syncAlertRetrying,
    fetchSyncFailures,
    toggleSyncAlertMenu,
    retryFailedTable,
    retryAllFailedTables,
    dismissSyncFailureItem,
    formatSyncFailTime,
    formatSyncTriggerLabel,
  };
};
