import React from 'react';
import { AlertCircle, WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { KpiSummaryCards } from '@/features/traceability/KpiSummaryCards';
import { ProcessSectionCard } from '@/features/traceability/ProcessSectionCard';
import { FLOW_SECTIONS } from '@/constants/flowSections';
import type { TraceResult, InspectModalState } from '@/types/traceability';

export interface SearchErrorState {
  kind: 'not_found' | 'connection';
  message: string;
  queryBatch: string;
  queryTower: string;
}

export interface LoadedTraceState {
  queryBatch: string;
  queryTower: string;
  result: TraceResult;
}

interface Props {
  loading: boolean;
  batchInput: string;
  tower: string;
  loadedTrace: LoadedTraceState | null;
  searchError: SearchErrorState | null;
  onRetry: () => void;
  onOpenInspect: (modal: InspectModalState) => void;
}

export const ReportView: React.FC<Props> = ({
  loading,
  batchInput,
  tower,
  loadedTrace,
  searchError,
  onRetry,
  onOpenInspect,
}) => {
  if (loading) {
    return (
      <Card>
        <CardContent className="p-8 flex items-center gap-3 text-sm text-stone-600">
          <RefreshCw className="w-4 h-4 animate-spin text-coffee-800" />
          <span>Memuat data traceability batch <strong className="font-mono">{batchInput}</strong> (Tower {tower})...</span>
        </CardContent>
      </Card>
    );
  }

  if (searchError) {
    const isConnection = searchError.kind === 'connection';
    return (
      <Card className={isConnection ? 'border-red-200 bg-red-50/70' : 'border-amber-200 bg-amber-50/70'}>
        <CardContent className="p-6 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {isConnection ? (
              <WifiOff className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <div className={`text-sm font-extrabold ${isConnection ? 'text-red-900' : 'text-amber-900'}`}>
                {isConnection ? 'Koneksi gagal' : 'Data tidak ditemukan'}
              </div>
              <p className={`text-xs ${isConnection ? 'text-red-800' : 'text-amber-800'}`}>
                {searchError.message}
              </p>
              <p className="text-[11px] font-mono text-stone-500">
                Pencarian: {searchError.queryBatch} · Tower {searchError.queryTower}
              </p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            Coba Lagi
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!loadedTrace) {
    return (
      <Card>
        <CardContent className="p-8 text-sm font-semibold text-stone-600">
          Data tidak ditemukan. Masukkan nomor batch dan klik Cari Batch untuk memuat laporan.
        </CardContent>
      </Card>
    );
  }

  const { result } = loadedTrace;
  const cipChecklist = result.pa?.extraction_cip_checklist || result.extraction?.cipChecklist;
  const inputModified =
    batchInput.trim().toUpperCase() !== loadedTrace.queryBatch.toUpperCase() ||
    tower !== loadedTrace.queryTower;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="text-stone-600">Laporan terikat pada batch:</span>
          <Badge variant="outline" className="font-mono font-bold text-coffee-800">
            {result.input.noBatchFull} · Tower {result.input.tower}
          </Badge>
        </div>
        {inputModified && (
          <span className="text-[11px] font-semibold text-amber-700">
            Input berubah ({batchInput} · Tower {tower}) — klik Cari Batch untuk memuat ulang.
          </span>
        )}
      </div>

      <KpiSummaryCards data={result} />

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-stone-900 tracking-tight">
              Alur Proses Form F/QC/01.030
            </h2>
            <p className="text-xs text-stone-500">
              Data penelusuran multi-echelon terverifikasi MySQL db_traceability_sja.
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-coffee-800 bg-coffee-100/70 px-2.5 py-1 rounded-xl">
            {FLOW_SECTIONS.length} Tahapan Proses
          </span>
        </div>

        <div className="space-y-3.5">
          {FLOW_SECTIONS.map((section, idx) => (
            <ProcessSectionCard
              key={section.name}
              section={section}
              index={idx}
              traceResult={result}
              cipChecklist={section.name === 'EKSTRAKSI' ? cipChecklist : undefined}
              onOpenInspect={onOpenInspect}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
