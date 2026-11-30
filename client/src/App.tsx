import { useState, useEffect, useRef, useCallback } from 'react';
import { SidebarNav } from '@/components/layout/SidebarNav';
import { TopHeader } from '@/components/layout/TopHeader';
import { UnifiedInspectDialog } from '@/components/modals/UnifiedInspectDialog';
import { ReportView, type LoadedTraceState, type SearchErrorState } from '@/features/views/ReportView';
import { DashboardView } from '@/features/views/DashboardView';
import { BatchDirectoryView } from '@/features/views/BatchDirectoryView';
import { SyncStatusView } from '@/features/views/SyncStatusView';
import { DataExplorerView } from '@/features/views/DataExplorerView';
import type { TraceResult, InspectModalState } from '@/types/traceability';

const VALID_TABS = new Set(['dashboard', 'pipeline', 'report', 'sync', 'pic']);

function normalizeTab(raw: string | undefined): string {
  const cleaned = String(raw || '').replace('#', '').trim();
  return VALID_TABS.has(cleaned) ? cleaned : 'report';
}

function hasAnyProductionData(data: TraceResult | null): boolean {
  if (!data) return false;
  const stages = [data.packing, data.dryer, data.evaporation, data.extraction, data.roasting, data.upbm];
  return stages.some((stage) => stage && typeof stage === 'object' && !stage.error);
}

export function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(() => normalizeTab(window.location.hash));
  const [batchInput, setBatchInput] = useState('A370/26');
  const [tower, setTower] = useState('1');
  const [loading, setLoading] = useState(false);
  const [dbConnected, setDbConnected] = useState(false);
  const [loadedTrace, setLoadedTrace] = useState<LoadedTraceState | null>(null);
  const [searchError, setSearchError] = useState<SearchErrorState | null>(null);
  const [inspectModal, setInspectModal] = useState<InspectModalState | null>(null);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const executeTraceSearch = useCallback(async (targetBatch: string, targetTower: string) => {
    const trimmed = targetBatch.trim();
    if (!trimmed) {
      setLoadedTrace(null);
      setSearchError({
        kind: 'not_found',
        message: 'Data tidak ditemukan: nomor batch wajib diisi.',
        queryBatch: targetBatch,
        queryTower: targetTower,
      });
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoadedTrace(null);
    setSearchError(null);
    setLoading(true);

    try {
      const url = `/api/trace?noBatchFull=${encodeURIComponent(trimmed)}&tower=${encodeURIComponent(targetTower)}`;
      const res = await fetch(url, { signal: controller.signal });
      if (seq !== requestSeqRef.current) return;

      const payload = await res.json().catch(() => null);

      if (!res.ok) {
        if (res.status >= 500) {
          setDbConnected(false);
          setSearchError({
            kind: 'connection',
            message: payload?.error || 'Koneksi gagal: gangguan server atau database MySQL.',
            queryBatch: trimmed,
            queryTower: targetTower,
          });
        } else {
          setSearchError({
            kind: 'not_found',
            message: payload?.error || 'Data tidak ditemukan di database.',
            queryBatch: trimmed,
            queryTower: targetTower,
          });
        }
        return;
      }

      if (!hasAnyProductionData(payload)) {
        setDbConnected(true);
        setSearchError({
          kind: 'not_found',
          message: `Data tidak ditemukan untuk batch ${payload?.input?.noBatchFull || trimmed} di database.`,
          queryBatch: trimmed,
          queryTower: targetTower,
        });
        return;
      }

      setDbConnected(true);
      setLoadedTrace({ queryBatch: trimmed, queryTower: targetTower, result: payload });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== requestSeqRef.current) return;
      setDbConnected(false);
      setSearchError({
        kind: 'connection',
        message: 'Koneksi gagal: tidak dapat menghubungi server atau database MySQL.',
        queryBatch: trimmed,
        queryTower: targetTower,
      });
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      if (inspectModal) {
        setInspectModal(null);
        return;
      }
      const tab = normalizeTab(e.state?.tab || window.location.hash);
      setActiveTab(tab);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [inspectModal]);

  const handleTabChange = (tab: string) => {
    const nextTab = normalizeTab(tab);
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    window.history.pushState({ tab: nextTab }, '', `#${nextTab}`);
  };

  useEffect(() => {
    let active = true;
    fetch('/api/health/db')
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })).catch(() => ({ ok: false, data: null })))
      .then(({ ok, data }) => {
        if (!active) return;
        const ready = Boolean(ok && data?.db === 'connected');
        setDbConnected(ready);
        if (ready) {
          void executeTraceSearch('A370/26', '1');
        } else {
          setSearchError({
            kind: 'connection',
            message: data?.error || 'Koneksi gagal: database MySQL tidak terhubung.',
            queryBatch: 'A370/26',
            queryTower: '1',
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setDbConnected(false);
        setSearchError({
          kind: 'connection',
          message: 'Koneksi gagal: endpoint pemeriksaan database tidak merespons.',
          queryBatch: 'A370/26',
          queryTower: '1',
        });
      });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [executeTraceSearch]);

  const handleSearchSubmit = () => {
    if (activeTab !== 'report') {
      handleTabChange('report');
    }
    void executeTraceSearch(batchInput, tower);
  };

  const handleSelectBatchFromDirectory = (selectedBatch: string, selectedTower: string) => {
    setBatchInput(selectedBatch);
    setTower(selectedTower);
    handleTabChange('report');
    void executeTraceSearch(selectedBatch, selectedTower);
  };

  return (
    <div className="min-h-screen bg-[#fbfaf8] text-stone-900 flex flex-row font-sans">
      <SidebarNav
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        dbConnected={dbConnected}
      />

      <div className="main-content-wrap flex-1 flex flex-col min-w-0 min-h-screen">
        <TopHeader
          batchInput={batchInput}
          setBatchInput={setBatchInput}
          tower={tower}
          setTower={setTower}
          onSearch={handleSearchSubmit}
          loading={loading}
          dbConnected={dbConnected}
        />

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          {activeTab === 'dashboard' && (
            <DashboardView dbConnected={dbConnected} onNavigateTab={handleTabChange} />
          )}
          {activeTab === 'pipeline' && (
            <BatchDirectoryView tower={tower} onSelectBatch={handleSelectBatchFromDirectory} />
          )}
          {activeTab === 'sync' && <SyncStatusView />}
          {activeTab === 'pic' && <DataExplorerView />}
          {activeTab === 'report' && (
            <ReportView
              loading={loading}
              batchInput={batchInput}
              tower={tower}
              loadedTrace={loadedTrace}
              searchError={searchError}
              onRetry={() => void executeTraceSearch(batchInput, tower)}
              onOpenInspect={(modal) => setInspectModal(modal)}
            />
          )}
        </main>
      </div>

      <UnifiedInspectDialog data={inspectModal} onClose={() => setInspectModal(null)} />
    </div>
  );
}

export default App;
