import React, { useState, useEffect, useMemo } from 'react';
import { Table2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CipChecklistTable } from './CipChecklistTable';
import type { InspectModalState } from '@/types/traceability';

interface Props {
  data: InspectModalState | null;
  onClose: () => void;
}

function getColLetter(index: number): string {
  let letter = '';
  let temp = index;
  while (temp >= 0) {
    letter = String.fromCharCode((temp % 26) + 65) + letter;
    temp = Math.floor(temp / 26) - 1;
  }
  return letter || 'A';
}

export const UnifiedInspectDialog: React.FC<Props> = ({ data, onClose }) => {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [cipFilter, setCipFilter] = useState<'all' | 'lt1' | 'lt2' | 'lt3' | 'swab'>('all');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);

  const filteredCipItems = useMemo(() => {
    if (!data?.cipChecklist?.items) return [];
    return data.cipChecklist.items.filter((item) => {
      const matchSearch = !debouncedSearch ||
        item.area.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
        item.lokasi.toLowerCase().includes(debouncedSearch.toLowerCase());
      if (!matchSearch) return false;
      if (cipFilter === 'lt1') return item.lokasi.includes('Lt. 1');
      if (cipFilter === 'lt2') return item.lokasi.includes('Lt. 2');
      if (cipFilter === 'lt3') return !item.lokasi.includes('Lt. 1') && !item.lokasi.includes('Lt. 2');
      if (cipFilter === 'swab') return item.swab_required;
      return true;
    });
  }, [data?.cipChecklist, debouncedSearch, cipFilter]);

  const filteredRows = useMemo(() => {
    if (!data?.rows) return [];
    if (!debouncedSearch) return data.rows;
    return data.rows.filter((r) =>
      Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(debouncedSearch.toLowerCase()))
    );
  }, [data?.rows, debouncedSearch]);

  if (!data) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 md:p-8 bg-slate-900/45 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-2xl max-w-5xl xl:max-w-6xl w-full max-h-[82vh] flex flex-col overflow-hidden text-slate-800 my-auto">
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-blue-50/80 via-white to-blue-50/40 border-b border-blue-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-100/90 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0 shadow-2xs">
              <Table2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="blueSolid" className="uppercase font-mono text-[10px]">
                  INSPECT {data.type.toUpperCase()}
                </Badge>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight truncate">
                  {data.title}
                </h3>
                {data.refForm && <Badge variant="blue" className="font-mono">{data.refForm}</Badge>}
                {data.tableName && <Badge variant="secondary" className="font-mono">MySQL: {data.tableName}</Badge>}
              </div>
              {data.subtitle && <p className="text-[11.5px] text-slate-500 mt-0.5 truncate">{data.subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="text"
              placeholder="Cari data..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-36 sm:w-56 h-8 text-xs bg-white"
            />
            <Button variant="secondary" size="sm" onClick={onClose} className="gap-1">
              <X className="w-3.5 h-3.5" /> Tutup
            </Button>
          </div>
        </div>

        {/* CIP Contextual Toolbar */}
        {data.type === 'cip' && (
          <div className="px-5 py-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="success" className="gap-1.5 py-1">
                <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                Terverifikasi DB: {data.recordedItems} / {data.totalItems} Titik
              </Badge>
              <Badge variant="warning" className="py-1">
                Belum Tercatat: {(data.totalItems || 0) - (data.recordedItems || 0)} Titik (-)
              </Badge>
              <Badge variant="outline" className="font-mono py-1">
                Sesi Terakhir: {data.latestCipDate}
              </Badge>
            </div>
            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs">
              {(['all', 'lt1', 'lt2', 'lt3', 'swab'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setCipFilter(f)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    cipFilter === f ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-blue-50'
                  }`}
                >
                  {f === 'all' ? `Semua (${data.totalItems})` : f === 'lt1' ? 'Lt. 1' : f === 'lt2' ? 'Lt. 2' : f === 'lt3' ? 'Lt. 3+' : 'Khusus Swab'}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Body Table Container */}
        <div className="flex-1 overflow-auto bg-slate-100/70 p-3 sm:p-4">
          {data.type === 'cip' ? (
            <CipChecklistTable items={filteredCipItems} />
          ) : (
            <div className="overflow-auto rounded-xl border border-slate-300 bg-white shadow-xs">
              {filteredRows.length > 0 ? (
                <table className="w-full text-left text-xs border-collapse bg-white">
                  <thead className="sticky top-0 z-20 bg-slate-100 border-b-2 border-slate-300 text-slate-700 font-extrabold uppercase text-[10px] tracking-wider select-none">
                    <tr>
                      <th className="sticky left-0 z-30 bg-slate-100 py-2.5 px-3 whitespace-nowrap text-left border-r-2 border-slate-300 w-14">
                        <span className="text-slate-400 text-[9px] font-mono mr-1">A</span>NO
                      </th>
                      {data.columns?.filter((c) => c !== 'id' && c !== 'sheet_row').map((col, idx) => (
                        <th key={col} className="py-2 px-2.5 text-left border-r border-slate-200 last:border-r-0 whitespace-nowrap text-slate-800">
                          <span className="text-slate-400 text-[9px] font-mono mr-1">{getColLetter(idx + 1)}</span>
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-emerald-50/40 transition-colors">
                        <td className="sticky left-0 z-10 bg-white py-2 px-3 whitespace-nowrap font-mono font-bold text-slate-500 border-r-2 border-slate-200 w-14">
                          {row.sheet_row ?? row.id ?? rIdx + 1}
                        </td>
                        {data.columns?.filter((c) => c !== 'id' && c !== 'sheet_row').map((col) => (
                          <td key={col} className="py-2 px-2.5 whitespace-nowrap text-slate-800 border-r border-slate-100 last:border-r-0 font-medium">
                            {row[col] ?? '-'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  {data.averages && Object.keys(data.averages).length > 0 && (
                    <tfoot className="sticky bottom-0 z-20">
                      <tr className="bg-slate-50 font-bold border-t-2 border-slate-300 text-slate-800">
                        <td className="sticky left-0 z-30 bg-slate-100 py-1.5 px-3 text-center font-extrabold uppercase text-[10px] border-r-2 border-slate-300">Avg</td>
                        {data.columns?.filter((c) => c !== 'id' && c !== 'sheet_row').map((col) => (
                          <td key={col} className="py-1.5 px-2.5 border-r border-slate-200 last:border-r-0 font-semibold text-[11px]">
                            {data.averages?.[col] !== undefined ? (
                              <Badge variant="success" className="font-mono">x̄ = {data.averages[col]}</Badge>
                            ) : '-'}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              ) : (
                <div className="p-10 text-center text-xs text-slate-500">
                  <div className="text-sm font-extrabold text-slate-800 mb-1">Data tidak ditemukan</div>
                  <div>Belum ada rekaman data yang sesuai.</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            <span className="font-mono text-[11px]">Single Source of Truth: MySQL db_traceability_sja</span>
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>Tutup</Button>
        </div>
      </div>
    </div>
  );
};
