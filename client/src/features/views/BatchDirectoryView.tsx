import React, { useEffect, useState } from 'react';
import { GitBranch, ArrowRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface BatchEntry {
  batch: string | number;
  noBatchFull?: string;
  nama_produk?: string;
  tanggal?: string;
  tower?: string;
}

interface Props {
  tower: string;
  onSelectBatch: (batchFull: string, tower: string) => void;
}

export const BatchDirectoryView: React.FC<Props> = ({ tower, onSelectBatch }) => {
  const [years, setYears] = useState<number[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [batches, setBatches] = useState<BatchEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/trace/years')
      .then((res) => res.json().then((d) => ({ ok: res.ok, d })))
      .then(({ ok, d }) => {
        if (!active) return;
        if (!ok || !d?.success) {
          setYears([]);
          setErrorMsg(d?.error || 'Koneksi gagal memuat tahun produksi.');
          return;
        }
        const list = Array.isArray(d.years) ? d.years : [];
        setYears(list);
        if (list.length > 0) setSelectedYear(String(list[0]));
        else setLoading(false);
      })
      .catch(() => {
        if (active) {
          setYears([]);
          setErrorMsg('Koneksi gagal memuat tahun produksi.');
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedYear) return;
    let active = true;
    fetch(`/api/trace/batches?tower=${encodeURIComponent(tower)}&tahun=${encodeURIComponent(selectedYear)}`)
      .then((res) => res.json().then((d) => ({ ok: res.ok, d })))
      .then(({ ok, d }) => {
        if (!active) return;
        if (!ok || !d?.success) {
          setBatches([]);
          setErrorMsg(d?.error || 'Koneksi gagal memuat daftar batch.');
        } else {
          setErrorMsg(null);
          setBatches(Array.isArray(d.batches) ? d.batches : []);
        }
      })
      .catch(() => {
        if (active) {
          setBatches([]);
          setErrorMsg('Koneksi gagal memuat daftar batch.');
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tower, selectedYear]);

  return (
    <section aria-label="Batch Traceability Directory" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-stone-900 tracking-tight flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-coffee-800" />
            Direktori Batch Traceability (Tower {tower})
          </h2>
          <p className="text-xs text-stone-500">
            Pilih tahun dan batch produksi aktual dari MySQL untuk membuka laporan Form F/QC/01.030.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {years.length > 0 ? years.map((yr) => (
            <Button
              key={yr}
              type="button"
              size="sm"
              variant={String(yr) === selectedYear ? 'default' : 'outline'}
              onClick={() => {
                setLoading(true);
                setErrorMsg(null);
                setSelectedYear(String(yr));
              }}
              className="font-mono text-xs"
            >
              {yr}
            </Button>
          )) : (
            <Badge variant="outline" className="text-xs">Tahun: Data tidak ditemukan</Badge>
          )}
        </div>
      </div>

      {errorMsg ? (
        <Card className="border-red-200 bg-red-50/60">
          <CardContent className="p-6 text-sm text-red-800 font-semibold">{errorMsg}</CardContent>
        </Card>
      ) : loading ? (
        <Card><CardContent className="p-6 text-xs text-stone-500">Memuat daftar batch dari MySQL...</CardContent></Card>
      ) : batches.length === 0 ? (
        <Card><CardContent className="p-6 text-sm font-semibold text-stone-600">Data tidak ditemukan</CardContent></Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {batches.slice(0, 60).map((item, idx) => {
            const label = item.noBatchFull || String(item.batch);
            return (
              <Card key={`${label}-${idx}`} className="border-stone-200/90">
                <CardContent className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono font-extrabold text-sm text-coffee-800 truncate">{label}</div>
                    <div className="text-xs text-stone-700 font-semibold truncate">
                      {item.nama_produk || 'Data tidak ditemukan'}
                    </div>
                    <div className="text-[11px] font-mono text-stone-400">
                      {item.tanggal || 'Tanggal tidak tercatat'}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onSelectBatch(label, item.tower || tower)}
                    className="shrink-0 gap-1"
                  >
                    <span>Lihat</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
};
