import React, { useEffect, useState } from 'react';
import { CloudDownload, ExternalLink, RefreshCw } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface SyncStatusState {
  isSyncing?: boolean;
  lastSyncTime?: string | null;
  lastSummary?: { totalImported?: number; totalDuplicates?: number } | null;
}

export const SyncStatusView: React.FC = () => {
  const [status, setStatus] = useState<SyncStatusState | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleReload = () => {
    setLoading(true);
    setErrorMsg(null);
    fetch('/api/gsheet/status')
      .then((res) => {
        if (!res.ok) throw new Error('Koneksi gagal membaca status sinkronisasi.');
        return res.json();
      })
      .then((data) => setStatus(data))
      .catch((err) => {
        setStatus(null);
        setErrorMsg(err instanceof Error ? err.message : 'Koneksi gagal.');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    fetch('/api/gsheet/status')
      .then((res) => {
        if (!res.ok) throw new Error('Koneksi gagal membaca status sinkronisasi.');
        return res.json();
      })
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch((err) => {
        if (active) {
          setStatus(null);
          setErrorMsg(err instanceof Error ? err.message : 'Koneksi gagal.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <section aria-label="Data Ingestion Status" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-stone-900 tracking-tight flex items-center gap-2">
            <CloudDownload className="w-5 h-5 text-coffee-800" />
            Data Ingestion & Cloud Sync
          </h2>
          <p className="text-xs text-stone-500">
            Pemantauan status sinkronisasi Google Sheets ke MySQL. Operasi unggah dan sinkronisasi penuh memerlukan autentikasi admin.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleReload} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan Status
          </Button>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl bg-coffee-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-coffee-900 transition-colors"
          >
            <span>Buka Portal Unggah (/)</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {errorMsg ? (
        <Card className="border-red-200 bg-red-50/60">
          <CardContent className="p-6 text-sm text-red-800 font-semibold">{errorMsg}</CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold text-stone-900">Status Layanan Sinkronisasi</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <span className="text-stone-500">Status Berjalan</span>
              <Badge variant={status?.isSyncing ? 'default' : 'outline'}>
                {loading ? 'Memeriksa...' : status?.isSyncing ? 'Sedang Sinkronisasi' : 'Siaga (Idle)'}
              </Badge>
            </div>
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <span className="text-stone-500">Sinkronisasi Terakhir</span>
              <span className="font-mono font-semibold text-stone-900">
                {status?.lastSyncTime || 'Data tidak ditemukan'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-stone-500">Ringkasan Impor Terakhir</span>
              <span className="font-mono font-semibold text-stone-900">
                {status?.lastSummary
                  ? `${status.lastSummary.totalImported ?? 0} baru / ${status.lastSummary.totalDuplicates ?? 0} duplikat`
                  : 'Data tidak ditemukan'}
              </span>
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
};
