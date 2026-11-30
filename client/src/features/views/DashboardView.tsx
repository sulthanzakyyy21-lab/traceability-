import React, { useEffect, useState } from 'react';
import { Database, AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface Props {
  dbConnected: boolean;
  onNavigateTab: (tab: string) => void;
}

interface ScanSummary {
  totalIssues?: number;
  criticalCount?: number;
  lastScannedAt?: string;
}

export const DashboardView: React.FC<Props> = ({ dbConnected, onNavigateTab }) => {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [scanSummary, setScanSummary] = useState<ScanSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchOverviewData = async () => {
    const [cntRes, scanRes] = await Promise.all([
      fetch('/api/import/all/counts'),
      fetch('/api/scanner/results'),
    ]);
    if (!cntRes.ok) throw new Error('Koneksi gagal memuat ringkasan tabel MySQL.');
    const cntJson = await cntRes.json();
    let nextScan: ScanSummary | null = null;
    if (scanRes.ok) {
      const scanJson = await scanRes.json();
      nextScan = scanJson?.data?.summary || scanJson?.data || null;
    }
    return { nextCounts: cntJson?.counts || null, nextScan };
  };

  const handleReload = () => {
    setLoading(true);
    setErrorMsg(null);
    fetchOverviewData()
      .then(({ nextCounts, nextScan }) => {
        setCounts(nextCounts);
        setScanSummary(nextScan);
      })
      .catch((err) => {
        setCounts(null);
        setErrorMsg(err instanceof Error ? err.message : 'Koneksi gagal.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    fetchOverviewData()
      .then(({ nextCounts, nextScan }) => {
        if (!active) return;
        setCounts(nextCounts);
        setScanSummary(nextScan);
      })
      .catch((err) => {
        if (!active) return;
        setCounts(null);
        setErrorMsg(err instanceof Error ? err.message : 'Koneksi gagal.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const entries = counts ? Object.entries(counts) : [];
  const totalRows = entries.reduce((sum, [, n]) => sum + (Number(n) || 0), 0);
  const populatedTables = entries.filter(([, n]) => Number(n) > 0).length;

  return (
    <section aria-label="Operations Overview" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-stone-900 tracking-tight">
            Operations Overview
          </h2>
          <p className="text-xs text-stone-500">
            Ringkasan rekaman aktual dari database MySQL db_traceability_sja.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleReload} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </Button>
          <Button type="button" size="sm" onClick={() => onNavigateTab('report')}>
            Buka Laporan Audit
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <Card className="border-red-200 bg-red-50/60">
          <CardContent className="p-6 text-sm text-red-800 font-semibold">{errorMsg}</CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase text-stone-500 flex items-center gap-2">
                <Database className="w-4 h-4 text-coffee-800" />
                Total Baris Database
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-mono font-extrabold text-stone-900">
                {loading ? '...' : entries.length > 0 ? totalRows.toLocaleString('id-ID') : 'Data tidak ditemukan'}
              </p>
              <p className="text-xs text-stone-500 mt-1">
                {populatedTables} dari {entries.length} tabel terisi
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase text-stone-500 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Status Koneksi MySQL
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Badge variant={dbConnected ? 'success' : 'destructive'} className="font-mono text-xs">
                {dbConnected ? 'DB Terhubung' : 'DB Terputus'}
              </Badge>
              <p className="text-xs text-stone-500 mt-2">
                Diperiksa melalui endpoint kesiapan database.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase text-stone-500 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Ringkasan Scanner Data
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-mono font-extrabold text-stone-900">
                {scanSummary?.totalIssues !== undefined
                  ? Number(scanSummary.totalIssues).toLocaleString('id-ID')
                  : 'Data tidak ditemukan'}
              </p>
              <p className="text-xs text-stone-500 mt-1">
                Temuan anomali tercatat di scan_error_logs
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
};
