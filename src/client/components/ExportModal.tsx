import React, { useMemo, useState } from 'react';
import { Download, FileJson, FileSpreadsheet, X } from 'lucide-react';
import type { Catalogos, ProcesoResumen } from '@shared/types';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  catalogos: Catalogos;
  procesos: ProcesoResumen[];
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  catalogos,
  procesos,
}) => {
  const [areaFilter, setAreaFilter] = useState<string>('all');

  const count = useMemo(() => {
    if (areaFilter === 'all') return procesos.length;
    if (areaFilter === 'none') return procesos.filter((p) => !p.area_id).length;
    return procesos.filter((p) => p.area_id === areaFilter).length;
  }, [areaFilter, procesos]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Exportar procesos por área
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Filtrar por área
            </label>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="all">Todas las áreas ({procesos.length})</option>
              {catalogos.areas.map((a) => {
                const c = procesos.filter((p) => p.area_id === a.id).length;
                return (
                  <option key={a.id} value={a.id}>
                    {a.nombre} ({a.abreviatura}) — {c}
                  </option>
                );
              })}
              <option value="none">
                Sin área ({procesos.filter((p) => !p.area_id).length})
              </option>
            </select>
            <p className="mt-1.5 text-xs text-slate-500">
              Se incluirán <strong>{count}</strong> proceso(s) en la descarga.
            </p>
          </div>

          <div className="space-y-2">
            <a
              href={`/api/export/area?area=${encodeURIComponent(areaFilter)}&format=fichas-csv`}
              download
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-400 bg-slate-50 dark:bg-slate-800/70 px-4 py-3 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>
                  <span className="block font-semibold">Fichas (CSV)</span>
                  <span className="block text-[11px] text-slate-400">
                    Una fila por proceso con SIPOC, gestión y validación
                  </span>
                </span>
              </span>
              <Download className="w-4 h-4 text-slate-400" />
            </a>

            <a
              href={`/api/export/area?area=${encodeURIComponent(areaFilter)}&format=pasos-csv`}
              download
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-400 bg-slate-50 dark:bg-slate-800/70 px-4 py-3 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-4 h-4 text-blue-600" />
                <span>
                  <span className="block font-semibold">Pasos (CSV)</span>
                  <span className="block text-[11px] text-slate-400">
                    Una fila por paso con destinos resueltos y enlaces
                  </span>
                </span>
              </span>
              <Download className="w-4 h-4 text-slate-400" />
            </a>

            <a
              href={`/api/export/area?area=${encodeURIComponent(areaFilter)}&format=json`}
              download={`respaldo-${areaFilter}.json`}
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-400 bg-slate-50 dark:bg-slate-800/70 px-4 py-3 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <FileJson className="w-4 h-4 text-amber-600" />
                <span>
                  <span className="block font-semibold">Respaldo completo (JSON)</span>
                  <span className="block text-[11px] text-slate-400">
                    Todos los objetos con pasos, excepciones y enlaces
                  </span>
                </span>
              </span>
              <Download className="w-4 h-4 text-slate-400" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
