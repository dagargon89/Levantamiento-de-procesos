import React, { useMemo, useState } from 'react';
import { ArrowRight, GitFork, Layers, Link2, Plus, Trash2, X } from 'lucide-react';
import type {
  Catalogos,
  EnlaceProceso,
  ProcesoResumen,
  TipoEnlace,
} from '@shared/types';
import { getAreaColor } from '@shared/diagram';

interface MacroMapModalProps {
  open: boolean;
  onClose: () => void;
  procesos: ProcesoResumen[];
  enlaces: EnlaceProceso[];
  catalogos: Catalogos;
  currentProcesoId: string;
  onSelectProceso: (id: string, openUnified?: boolean) => void;
  onCreateEnlace: (input: {
    origen_proceso_id: string;
    origen_paso_id: string | null;
    destino_proceso_id: string;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) => Promise<void>;
  onDeleteEnlace: (id: string) => Promise<void>;
}

export const MacroMapModal: React.FC<MacroMapModalProps> = ({
  open,
  onClose,
  procesos,
  enlaces,
  catalogos,
  currentProcesoId,
  onSelectProceso,
  onCreateEnlace,
  onDeleteEnlace,
}) => {
  const [filterEntidad, setFilterEntidad] = useState<string>('all');
  const [originId, setOriginId] = useState<string>('');
  const [targetId, setTargetId] = useState<string>('');
  const [tipoEnlace, setTipoEnlace] = useState<TipoEnlace>('continua');
  const [nota, setNota] = useState('');
  const [saving, setSaving] = useState(false);

  const filteredProcesos = useMemo(() => {
    if (filterEntidad === 'all') return procesos;
    return procesos.filter((p) => p.entidad_id === filterEntidad);
  }, [procesos, filterEntidad]);

  const byArea = useMemo(() => {
    const map = new Map<string, ProcesoResumen[]>();
    for (const p of filteredProcesos) {
      const key = p.area_nombre || 'Sin área asignada';
      const list = map.get(key) ?? [];
      list.push(p);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [filteredProcesos]);

  if (!open) return null;

  const handleConnect = async () => {
    if (!originId || !targetId || originId === targetId || saving) return;
    setSaving(true);
    try {
      await onCreateEnlace({
        origen_proceso_id: originId,
        origen_paso_id: null,
        destino_proceso_id: targetId,
        tipo_enlace: tipoEnlace,
        nota,
      });
      setOriginId('');
      setTargetId('');
      setNota('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-6xl max-h-[90dvh] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-indigo-100 dark:bg-indigo-950 p-2 text-indigo-600 dark:text-indigo-400">
              <GitFork className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Mapa de Red y Conexiones entre Áreas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Visualiza todos los procesos agrupados por área, únelos y abre su diagrama unido End-to-End.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={filterEntidad}
              onChange={(e) => setFilterEntidad(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="all">Todas las entidades</option>
              {catalogos.entidades.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre} ({e.abreviatura})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Quick inline link creator */}
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/30 p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-200">
              <Link2 className="w-4 h-4" />
              <span>Unir dos procesos (incluso de áreas distintas)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
              <select
                value={originId}
                onChange={(e) => setOriginId(e.target.value)}
                className="md:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              >
                <option value="">Proceso origen...</option>
                {procesos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo || 'BORRADOR'} · {p.nombre || 'Sin nombre'} [{p.area_nombre || 'Sin área'}]
                  </option>
                ))}
              </select>
              <select
                value={tipoEnlace}
                onChange={(e) => setTipoEnlace(e.target.value as TipoEnlace)}
                className="md:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
              >
                <option value="continua">Continúa en →</option>
                <option value="subproceso">Subproceso ↻</option>
                <option value="alimenta">Alimenta (SIPOC) ⇢</option>
              </select>
              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="md:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              >
                <option value="">Proceso destino...</option>
                {procesos
                  .filter((p) => p.id !== originId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo || 'BORRADOR'} · {p.nombre || 'Sin nombre'} [{p.area_nombre || 'Sin área'}]
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!originId || !targetId || originId === targetId || saving}
                onClick={() => void handleConnect()}
                className="md:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white px-3 py-1.5 text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Unir
              </button>
            </div>
          </div>

          {/* Active connections list */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Conexiones activas entre procesos ({enlaces.length})
            </h3>
            {enlaces.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-400">
                Aún no hay procesos unidos. Puedes unirlos aquí arriba o directamente desde el destino de cualquier paso.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {enlaces.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProceso(l.origen_proceso_id, false);
                          onClose();
                        }}
                        className="font-semibold text-slate-800 dark:text-slate-100 hover:text-indigo-600 truncate"
                      >
                        <span className="font-mono text-indigo-600 dark:text-indigo-400">
                          {l.origen_codigo || 'BORR'}
                        </span>{' '}
                        {l.origen_nombre}
                      </button>
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                        <ArrowRight className="w-3 h-3" />
                        {l.tipo_enlace}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProceso(l.destino_proceso_id, false);
                          onClose();
                        }}
                        className="font-semibold text-slate-800 dark:text-slate-100 hover:text-indigo-600 truncate"
                      >
                        <span className="font-mono text-indigo-600 dark:text-indigo-400">
                          {l.destino_codigo || 'BORR'}
                        </span>{' '}
                        {l.destino_nombre}
                      </button>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProceso(l.origen_proceso_id, true);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2 py-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100"
                        title="Abrir diagrama unido End-to-End"
                      >
                        <Layers className="w-3 h-3" />
                        Ver unido
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteEnlace(l.id)}
                        className="text-slate-400 hover:text-red-500 p-1"
                        title="Eliminar enlace"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Processes grouped by Area */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Procesos por Área ({filteredProcesos.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {byArea.map(([areaName, list]) => {
                const color = getAreaColor(areaName);
                return (
                  <div
                    key={areaName}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
                  >
                    <div
                      className="px-3.5 py-2 text-xs font-bold flex items-center justify-between"
                      style={{ backgroundColor: `${color}16`, color }}
                    >
                      <span>{areaName}</span>
                      <span className="rounded-full bg-white/80 dark:bg-slate-900/80 px-2 py-0.5 text-[10px]">
                        {list.length}
                      </span>
                    </div>
                    <div className="p-2.5 space-y-2 bg-white dark:bg-slate-900 flex-1">
                      {list.map((p) => {
                        const isCurrent = p.id === currentProcesoId;
                        const hasLinks = p.num_enlaces_salientes > 0 || p.num_enlaces_entrantes > 0;
                        return (
                          <div
                            key={p.id}
                            className={`rounded-lg border p-2.5 transition-all ${
                              isCurrent
                                ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40'
                                : 'border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onSelectProceso(p.id, false);
                                onClose();
                              }}
                              className="w-full text-left"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                                  {p.codigo || 'SIN-COD'}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                    p.estado === 'validado'
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                      : p.estado === 'borrador'
                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {p.estado === 'validado'
                                    ? 'Validado'
                                    : p.estado === 'borrador'
                                      ? 'Borrador'
                                      : 'En captura'}
                                </span>
                              </div>
                              <div className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-2">
                                {p.nombre || 'Proceso sin nombre'}
                              </div>
                              <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                                <span>
                                  {p.entidad_nombre || 'Sin entidad'} · {p.num_pasos} pasos
                                </span>
                                {hasLinks && (
                                  <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                                    {p.num_enlaces_entrantes}↙ {p.num_enlaces_salientes}↗
                                  </span>
                                )}
                              </div>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
