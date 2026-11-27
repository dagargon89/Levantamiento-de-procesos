import React, { useState } from 'react';
import { ArrowRight, Link2, Plus, Trash2 } from 'lucide-react';
import {
  BLOCK_DEFINITIONS,
  type ProcesoCompleto,
  type ProcesoResumen,
  type TipoEnlace,
} from '@shared/types';
import { SuggestedQuestions } from '../SuggestedQuestions';

interface SipocBlockProps {
  proceso: ProcesoCompleto;
  procesos: ProcesoResumen[];
  onChange: (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => void;
  onCreateEnlace: (input: {
    origen_paso_id: string | null;
    destino_proceso_id: string;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) => Promise<void>;
  onDeleteEnlace: (id: string) => Promise<void>;
  onNavigateProceso: (id: string) => void;
}

const SipocBlockInner: React.FC<SipocBlockProps> = ({
  proceso,
  procesos,
  onChange,
  onCreateEnlace,
  onDeleteEnlace,
  onNavigateProceso,
}) => {
  const def = BLOCK_DEFINITIONS[1];
  const { sipoc, pasos } = proceso;
  const [targetId, setTargetId] = useState('');
  const [nota, setNota] = useState('');
  const [linking, setLinking] = useState(false);

  const otherProcesos = procesos.filter((p) => p.id !== proceso.ficha.id);
  const processLevelLinks = proceso.enlaces_salientes.filter((l) => !l.origen_paso_id);

  const updateSipoc = (patch: Partial<ProcesoCompleto['sipoc']>) => {
    onChange((prev) => ({
      ...prev,
      sipoc: { ...prev.sipoc, ...patch },
    }));
  };

  const handleAddSipocLink = async () => {
    if (!targetId || linking) return;
    setLinking(true);
    try {
      await onCreateEnlace({
        origen_paso_id: null,
        destino_proceso_id: targetId,
        tipo_enlace: 'alimenta',
        nota,
      });
      setTargetId('');
      setNota('');
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="space-y-4">
      <SuggestedQuestions questions={def.questions} minutes={def.minutes} />

      {/* Visual S → I → P → O → C Flow Strip */}
      <div className="grid grid-cols-5 gap-2 text-center">
        {[
          { letter: 'S', label: 'Proveedores', filled: Boolean(sipoc.proveedores.trim()), color: 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/50 dark:text-blue-300' },
          { letter: 'I', label: 'Entradas', filled: Boolean(sipoc.entradas.trim()), color: 'border-cyan-400 bg-cyan-50 text-cyan-700 dark:border-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300' },
          { letter: 'P', label: `${pasos.length} Pasos`, filled: pasos.length > 0, color: 'border-indigo-500 bg-indigo-100/80 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300' },
          { letter: 'O', label: 'Salidas', filled: Boolean(sipoc.salidas.trim()), color: 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
          { letter: 'C', label: 'Clientes', filled: Boolean(sipoc.clientes.trim()), color: 'border-violet-400 bg-violet-50 text-violet-700 dark:border-violet-700 dark:bg-violet-950/50 dark:text-violet-300' },
        ].map((item) => (
          <div
            key={item.letter}
            className={`rounded-xl border-2 px-2 py-2 transition-colors ${
              item.filled
                ? item.color
                : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-400'
            }`}
          >
            <div className="text-base font-black">{item.letter}</div>
            <div className="text-[10px] font-bold truncate opacity-90">{item.label}</div>
          </div>
        ))}
      </div>

      {/* Derived P summary */}
      {pasos.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-500">Flujo (P):</span>
          <span className="rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-slate-700 dark:text-slate-200">
            1. {pasos[0].actividad || '(sin descripción)'}
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
          <span className="rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-slate-700 dark:text-slate-200">
            {pasos.length}. {pasos[pasos.length - 1].actividad || '(sin descripción)'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-900/50 space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-[11px]">
              S
            </span>
            Proveedores <span className="text-red-500">*</span>
          </label>
          <textarea
            rows={3}
            value={sipoc.proveedores}
            onChange={(e) => updateSipoc({ proveedores: e.target.value })}
            placeholder="¿Quién entrega las entradas? (áreas, entidades, proveedores externos)"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950"
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-900/50 space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-[11px]">
              I
            </span>
            Entradas <span className="text-red-500">*</span>
          </label>
          <textarea
            rows={3}
            value={sipoc.entradas}
            onChange={(e) => updateSipoc({ entradas: e.target.value })}
            placeholder="Documentos, solicitudes, datos o materiales necesarios para iniciar"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950"
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-900/50 space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-[11px]">
              O
            </span>
            Salidas <span className="text-red-500">*</span>
          </label>
          <textarea
            rows={3}
            value={sipoc.salidas}
            onChange={(e) => updateSipoc({ salidas: e.target.value })}
            placeholder="Entregables, reportes, expedientes o resultados finales"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950"
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-900/50 space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-[11px]">
              C
            </span>
            Clientes <span className="text-red-500">*</span>
          </label>
          <textarea
            rows={3}
            value={sipoc.clientes}
            onChange={(e) => updateSipoc({ clientes: e.target.value })}
            placeholder="¿Quién recibe o usa las salidas? (otra área, dirección, financiador, cliente)"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-950"
          />
        </div>
      </div>

      {/* Cross-area SIPOC link section */}
      <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/70 bg-indigo-50/30 dark:bg-indigo-950/20 p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800 dark:text-indigo-300">
          <Link2 className="w-4 h-4" />
          <span>¿La salida de este proceso alimenta a otro proceso de otra área?</span>
        </div>

        {processLevelLinks.length > 0 && (
          <div className="space-y-1.5">
            {processLevelLinks.map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onNavigateProceso(l.destino_proceso_id)}
                  className="flex items-center gap-2 text-left hover:underline text-indigo-700 dark:text-indigo-300 font-medium"
                >
                  <span className="font-mono font-bold">{l.destino_codigo || 'BORRADOR'}</span>
                  <span>{l.destino_nombre}</span>
                  {l.destino_area_nombre && (
                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                      {l.destino_area_nombre}
                    </span>
                  )}
                  {l.nota && <span className="text-slate-400">· {l.nota}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteEnlace(l.id)}
                  className="text-slate-400 hover:text-red-500 p-1"
                  title="Quitar enlace"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
          >
            <option value="">Seleccionar proceso destino...</option>
            {otherProcesos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.codigo ? `${p.codigo} · ` : ''}{p.nombre || 'Sin nombre'}{' '}
                {p.area_nombre ? `[${p.area_nombre}]` : ''}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Nota opcional (ej. insumo mensual)"
            className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={!targetId || linking}
            onClick={() => void handleAddSipocLink()}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white px-3 py-1.5 text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Enlazar salida
          </button>
        </div>
      </div>
    </div>
  );
};

export const SipocBlock = React.memo(SipocBlockInner);
