import React, { useEffect, useState } from 'react';
import { Database, ExternalLink } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface CatalogTable {
  key: string;
  label: string;
  pic: string;
  tower: string;
}

interface CatalogGroup {
  division: string;
  tables: CatalogTable[];
}

export const DataExplorerView: React.FC = () => {
  const [groups, setGroups] = useState<CatalogGroup[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/scanner/catalog').then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch('/api/import/all/counts').then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
    ])
      .then(([catRes, cntRes]) => {
        if (!active) return;
        if (!catRes.ok || !cntRes.ok) {
          setErrorMsg('Koneksi gagal memuat katalog tabel MySQL.');
          return;
        }
        setGroups(Array.isArray(catRes.d?.grouped) ? catRes.d.grouped : []);
        setCounts(cntRes.d?.counts || {});
      })
      .catch(() => {
        if (active) setErrorMsg('Koneksi gagal memuat katalog tabel MySQL.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <section aria-label="Data Explorer Catalog" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-stone-900 tracking-tight flex items-center gap-2">
            <Database className="w-5 h-5 text-coffee-800" />
            Data Explorer (Katalog & Jumlah Baris MySQL)
          </h2>
          <p className="text-xs text-stone-500">
            Jumlah baris aktual per tabel di db_traceability_sja. Inspeksi baris rinci tersedia di Portal Utama terautentikasi.
          </p>
        </div>
        <a
          href="/"
          className="inline-flex items-center gap-1.5 rounded-xl bg-coffee-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-coffee-900 transition-colors"
        >
          <span>Buka Data Explorer Rinci (/)</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {errorMsg ? (
        <Card className="border-red-200 bg-red-50/60">
          <CardContent className="p-6 text-sm text-red-800 font-semibold">{errorMsg}</CardContent>
        </Card>
      ) : loading ? (
        <Card><CardContent className="p-6 text-xs text-stone-500">Memuat katalog tabel dari MySQL...</CardContent></Card>
      ) : groups.length === 0 ? (
        <Card><CardContent className="p-6 text-sm font-semibold text-stone-600">Data tidak ditemukan</CardContent></Card>
      ) : (
        <div className="space-y-4">
          {groups.map((grp) => (
            <Card key={grp.division}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-extrabold text-coffee-800">
                  Divisi {grp.division} ({grp.tables.length} Tabel)
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {grp.tables.map((tbl) => {
                  const rowCount = counts[tbl.key];
                  return (
                    <div
                      key={tbl.key}
                      className="p-3 rounded-xl border border-stone-200 bg-stone-50/50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-stone-900 truncate">{tbl.label}</div>
                        <div className="text-[10.5px] font-mono text-stone-500 truncate">
                          {tbl.key} · {tbl.tower}
                        </div>
                      </div>
                      <Badge variant={rowCount > 0 ? 'success' : 'outline'} className="font-mono text-[10px] shrink-0">
                        {rowCount !== undefined ? `${rowCount.toLocaleString('id-ID')} baris` : 'Data tidak ditemukan'}
                      </Badge>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
};
