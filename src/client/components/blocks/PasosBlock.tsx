import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Cpu,
  Diamond,
  ExternalLink,
  GripVertical,
  Link2,
  PenLine,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  BLOCK_DEFINITIONS,
  type Catalogos,
  type EnlaceProceso,
  type GenerarPasosResponse,
  type Paso,
  type ProcesoCompleto,
  type ProcesoResumen,
  type RamaEnlace,
  type TipoEnlace,
} from '@shared/types';
import { computeAreaAbbr } from '@shared/coding';
import { getAreaColor } from '@shared/diagram';
import { InlineCreatableSelect, type SelectOption } from '../InlineCreatableSelect';
import { SuggestedQuestions } from '../SuggestedQuestions';
import { PasosIAPanel } from './PasosIAPanel';

interface PasosBlockProps {
  proceso: ProcesoCompleto;
  procesos: ProcesoResumen[];
  catalogos: Catalogos;
  roleOptions: SelectOption[];
  toolOptions: SelectOption[];
  focusedStepId: string | null;
  activeStepId: string | null;
  onActiveStepChange: (stepId: string | null) => void;
  onClearFocus: () => void;
  onChange: (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => void;
  onCreateRol: (nombre: string) => Promise<SelectOption | null>;
  onCreateHerramienta: (nombre: string) => Promise<SelectOption | null>;
  onCreateArea: (nombre: string, abbr?: string) => Promise<SelectOption | null>;
  onCreateDraftAndLink: (input: {
    origen_paso_id: string;
    rama: RamaEnlace;
    nombre: string;
    area_id: string | null;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) => Promise<void>;
  onCreateEnlace: (input: {
    origen_paso_id: string | null;
    rama?: RamaEnlace;
    destino_proceso_id: string;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) => Promise<void>;
  onDeleteEnlace: (id: string) => Promise<void>;
  onNavigateProceso: (id: string) => void;
  captureMode: PasosCaptureMode;
  onCaptureModeChange: (mode: PasosCaptureMode) => void;
  onGeneratedSteps: (result: GenerarPasosResponse) => void;
}

export type PasosCaptureMode = 'manual' | 'ia';

const PasosBlockInner: React.FC<PasosBlockProps> = ({
  proceso,
  procesos,
  catalogos,
  roleOptions,
  toolOptions,
  focusedStepId,
  activeStepId,
  onActiveStepChange,
  onClearFocus,
  onChange,
  onCreateRol,
  onCreateHerramienta,
  onCreateArea,
  onCreateDraftAndLink,
  onCreateEnlace,
  onDeleteEnlace,
  onNavigateProceso,
  captureMode,
  onCaptureModeChange,
  onGeneratedSteps,
}) => {
  const def = BLOCK_DEFINITIONS[2];
  const { pasos, enlaces_salientes } = proceso;
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const [linkEditor, setLinkEditor] = useState<{
    stepId: string;
    rama: RamaEnlace;
    mode: 'existing' | 'new_draft';
    targetProcesoId: string;
    draftName: string;
    draftAreaId: string | null;
    tipoEnlace: TipoEnlace;
    nota: string;
  } | null>(null);
  const [savingLink, setSavingLink] = useState(false);

  const procesoId = proceso.ficha.id;
  const otherProcesos = useMemo(() => procesos.filter((p) => p.id !== procesoId), [procesos, procesoId]);
  const areaOptions: SelectOption[] = useMemo(
    () => catalogos.areas.map((a) => ({ value: a.id, label: a.nombre, badge: a.abreviatura })),
    [catalogos.areas]
  );
  const linksByStepId = useMemo(() => {
    const map = new Map<string, typeof enlaces_salientes>();
    for (const l of enlaces_salientes) {
      if (!l.origen_paso_id) continue;
      const list = map.get(l.origen_paso_id);
      if (list) list.push(l);
      else map.set(l.origen_paso_id, [l]);
    }
    return map;
  }, [enlaces_salientes]);

  useEffect(() => {
    const id = pendingFocusId || focusedStepId;
    if (id && inputRefs.current[id]) {
      inputRefs.current[id]?.focus();
      inputRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onActiveStepChange(id);
      if (pendingFocusId) setPendingFocusId(null);
      if (focusedStepId) onClearFocus();
    }
  }, [pendingFocusId, focusedStepId, pasos.length, onClearFocus, onActiveStepChange]);

  const addPaso = (tipo: 'tarea' | 'decision') => {
    const newId = `p-${Math.random().toString(36).slice(2, 9)}`;
    onChange((prev) => {
      const lastRol = prev.pasos[prev.pasos.length - 1]?.rol || prev.ficha.dueno_rol || '';
      const newPaso: Paso = {
        id: newId,
        orden: prev.pasos.length + 1,
        tipo,
        actividad: '',
        rol: lastRol,
        herramienta: '',
        evidencia: '',
        automatizable: false,
        siguiente: 'next',
        si_paso_id: '',
        no_paso_id: '',
      };
      return { ...prev, pasos: [...prev.pasos, newPaso] };
    });
    setPendingFocusId(newId);
  };

  const duplicatePaso = (idx: number) => {
    const src = pasos[idx];
    if (!src) return;
    const newId = `p-${Math.random().toString(36).slice(2, 9)}`;
    onChange((prev) => {
      const clone: Paso = {
        ...src,
        id: newId,
        siguiente: src.tipo === 'tarea' ? 'next' : 'next',
      };
      const next = [...prev.pasos];
      next.splice(idx + 1, 0, clone);
      return { ...prev, pasos: next.map((p, i) => ({ ...p, orden: i + 1 })) };
    });
    setPendingFocusId(newId);
  };

  const updatePaso = (stepId: string, patch: Partial<Paso>) => {
    onChange((prev) => ({
      ...prev,
      pasos: prev.pasos.map((p, idx) => {
        if (p.id !== stepId) return p;
        const updated = { ...p, ...patch };
        if (patch.tipo === 'decision' && p.tipo !== 'decision') {
          const nextStep = prev.pasos[idx + 1];
          updated.si_paso_id = updated.si_paso_id || (nextStep ? nextStep.id : 'fin');
        }
        return updated;
      }),
    }));
  };

  const deletePaso = (stepId: string) => {
    onChange((prev) => ({
      ...prev,
      pasos: prev.pasos
        .filter((p) => p.id !== stepId)
        .map((p, idx) => ({
          ...p,
          orden: idx + 1,
          siguiente: p.siguiente === stepId ? 'next' : p.siguiente,
          si_paso_id: p.si_paso_id === stepId ? '' : p.si_paso_id,
          no_paso_id: p.no_paso_id === stepId ? '' : p.no_paso_id,
        })),
    }));
  };

  const movePaso = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= pasos.length || fromIdx === toIdx) return;
    onChange((prev) => {
      const next = [...prev.pasos];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return {
        ...prev,
        pasos: next.map((p, idx) => ({ ...p, orden: idx + 1 })),
      };
    });
  };

  const getStepLink = (stepId: string, rama: RamaEnlace): EnlaceProceso | undefined =>
    enlaces_salientes.find((l) => l.origen_paso_id === stepId && l.rama === rama);

  const openLinkEditor = (stepId: string, rama: RamaEnlace) => {
    const existing = getStepLink(stepId, rama);
    setLinkEditor({
      stepId,
      rama,
      mode: otherProcesos.length > 0 ? 'existing' : 'new_draft',
      targetProcesoId: existing?.destino_proceso_id || otherProcesos[0]?.id || '',
      draftName: '',
      draftAreaId: null,
      tipoEnlace: existing?.tipo_enlace || 'continua',
      nota: existing?.nota || '',
    });
  };

  const handleSaveInlineLink = async () => {
    if (!linkEditor || savingLink) return;
    setSavingLink(true);
    try {
      if (linkEditor.mode === 'existing') {
        if (!linkEditor.targetProcesoId) return;
        await onCreateEnlace({
          origen_paso_id: linkEditor.stepId,
          rama: linkEditor.rama,
          destino_proceso_id: linkEditor.targetProcesoId,
          tipo_enlace: linkEditor.tipoEnlace,
          nota: linkEditor.nota,
        });
      } else {
        if (!linkEditor.draftName.trim()) return;
        await onCreateDraftAndLink({
          origen_paso_id: linkEditor.stepId,
          rama: linkEditor.rama,
          nombre: linkEditor.draftName.trim(),
          area_id: linkEditor.draftAreaId,
          tipo_enlace: linkEditor.tipoEnlace,
          nota: linkEditor.nota,
        });
      }
      setLinkEditor(null);
    } finally {
      setSavingLink(false);
    }
  };

  const renderTargetSelect = (
    paso: Paso,
    rama: RamaEnlace,
    currentVal: string,
    onSelectVal: (val: string) => void
  ) => {
    const existingLink = getStepLink(paso.id, rama);

    return (
      <div className="flex items-center gap-1.5">
        <select
          value={currentVal}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '__link__') {
              openLinkEditor(paso.id, rama);
            } else {
              onSelectVal(v);
              if (existingLink && v !== 'enlace') {
                void onDeleteEnlace(existingLink.id);
              }
            }
          }}
          className="w-full min-w-0 truncate rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
        >
          {paso.tipo === 'tarea' ? (
            <option value="next">Siguiente paso</option>
          ) : (
            <option value="">Elegir destino...</option>
          )}
          <option value="fin">Fin del proceso</option>
          {pasos.map((other, idx) =>
            other.id === paso.id ? null : (
              <option key={other.id} value={other.id}>
                {idx + 1}. {other.actividad || '(sin descripción)'}
              </option>
            )
          )}
          {existingLink && (
            <option value="enlace">
              ↗ {existingLink.destino_codigo || 'Borrador'} · {existingLink.destino_nombre}
            </option>
          )}
          <option value="__link__">↗ Enlazar con otro proceso / área...</option>
        </select>
        <button
          type="button"
          onClick={() => openLinkEditor(paso.id, rama)}
          className="shrink-0 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 p-1.5 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
          title="Enlazar con otro proceso de otra área"
        >
          <Link2 className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div
      className="space-y-3.5"
      onKeyDown={(e) => {
        if (captureMode === 'manual' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          addPaso(e.shiftKey ? 'decision' : 'tarea');
        }
      }}
    >
      <SuggestedQuestions questions={def.questions} minutes={def.minutes} />

      {/* Capture mode: manual editing or AI-assisted generation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={captureMode === 'manual'}
            onClick={() => onCaptureModeChange('manual')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              captureMode === 'manual'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <PenLine className="w-3.5 h-3.5" /> Manual
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={captureMode === 'ia'}
            onClick={() => onCaptureModeChange('ia')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              captureMode === 'ia'
                ? 'bg-violet-600 text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-violet-700 dark:hover:text-violet-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> Con IA
          </button>
        </div>
        {captureMode === 'ia' && pasos.length > 0 && (
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            El proceso tiene {pasos.length} paso(s); podrás elegir reemplazarlos o agregar los nuevos al final.
          </span>
        )}
      </div>

      {captureMode === 'ia' ? (
        <PasosIAPanel proceso={proceso} onGenerated={onGeneratedSteps} />
      ) : (
      <>
      <div className="space-y-2.5">
        {pasos.map((paso, idx) => {
          const isEditingLink = linkEditor?.stepId === paso.id;
          const isActive = activeStepId === paso.id;
          const stepLinks = linksByStepId.get(paso.id) ?? [];
          const roleColor = paso.tipo === 'decision' ? '#d97706' : getAreaColor(paso.rol || 'Sin rol');

          return (
            <div
              key={paso.id}
              draggable
              onClick={() => onActiveStepChange(paso.id)}
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIndex !== null && dragIndex !== idx) {
                  movePaso(dragIndex, idx);
                }
                setDragIndex(null);
              }}
              style={{ borderLeftColor: roleColor }}
              className={`rounded-2xl border border-l-[5px] p-3.5 transition-all ${
                isActive
                  ? paso.tipo === 'decision'
                    ? 'border-amber-500 dark:border-amber-500 bg-amber-50/80 dark:bg-amber-950/35 ring-2 ring-amber-400/40 shadow-md'
                    : 'border-indigo-500 dark:border-indigo-500 bg-indigo-50/30 dark:bg-slate-900 ring-2 ring-indigo-500/30 shadow-md'
                  : paso.tipo === 'decision'
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50/55 dark:bg-amber-950/20 hover:border-amber-400'
                    : 'border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-300 dark:hover:border-indigo-700 shadow-2xs'
              }`}
            >
              {/* Header Row: Grip + Number + Type + Activity + Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="flex items-center gap-1 text-slate-500 cursor-grab shrink-0"
                  title="Arrastra para reordenar"
                >
                  <GripVertical className="w-4 h-4" />
                  <span
                    style={{ backgroundColor: roleColor }}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono font-bold text-white shadow-2xs"
                  >
                    {idx + 1}
                  </span>
                </div>

                {/* Tipo toggle */}
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => updatePaso(paso.id, { tipo: 'tarea' })}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      paso.tipo === 'tarea'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    <Square className="w-3 h-3" /> Tarea
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePaso(paso.id, { tipo: 'decision' })}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      paso.tipo === 'decision'
                        ? 'bg-amber-500 text-white shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    <Diamond className="w-3 h-3" /> Decisión
                  </button>
                </div>

                {/* Activity input */}
                <input
                  ref={(el) => {
                    inputRefs.current[paso.id] = el;
                  }}
                  type="text"
                  value={paso.actividad}
                  onFocus={() => onActiveStepChange(paso.id)}
                  onChange={(e) => updatePaso(paso.id, { actividad: e.target.value })}
                  placeholder={
                    paso.tipo === 'decision'
                      ? '¿Pregunta de decisión? (ej. ¿Documentación completa?)'
                      : 'Verbo + objeto (ej. Valida CFDI ante el SAT)'
                  }
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />

                {/* Quick Actions */}
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => movePaso(idx, idx - 1)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                    title="Subir paso"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === pasos.length - 1}
                    onClick={() => movePaso(idx, idx + 1)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                    title="Bajar paso"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicatePaso(idx)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-indigo-600"
                    title="Duplicar paso"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePaso(paso.id)}
                    className="rounded-md p-1 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-500"
                    title="Eliminar paso"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Spacious 2-Column Fields Layout */}
              {paso.tipo === 'tarea' ? (
                <div className="mt-3 pl-7 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Rol (carril)
                    </label>
                    <InlineCreatableSelect
                      compact
                      options={roleOptions}
                      value={paso.rol}
                      onChange={(val) => updatePaso(paso.id, { rol: val })}
                      onCreate={onCreateRol}
                      placeholder="Puesto o función..."
                      createLabelPrefix="Crear rol"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Continúa en
                    </label>
                    {renderTargetSelect(paso, 'default', paso.siguiente || 'next', (v) =>
                      updatePaso(paso.id, { siguiente: v })
                    )}
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Herramienta
                    </label>
                    <InlineCreatableSelect
                      compact
                      options={toolOptions}
                      value={paso.herramienta}
                      onChange={(val) => updatePaso(paso.id, { herramienta: val })}
                      onCreate={onCreateHerramienta}
                      placeholder="Sistema o medio..."
                      createLabelPrefix="Crear herramienta"
                      allowClear
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Evidencia y automatización
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={paso.evidencia}
                        onChange={(e) => updatePaso(paso.id, { evidencia: e.target.value })}
                        placeholder="Documento o registro"
                        className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updatePaso(paso.id, { automatizable: !paso.automatizable })
                        }
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                          paso.automatizable
                            ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 hover:text-blue-600 hover:border-blue-400'
                        }`}
                        title="Marcar como candidato a automatización (ej. n8n)"
                      >
                        <Cpu className="w-3.5 h-3.5" />
                        auto
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-3 pl-7 space-y-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Rol que decide (carril)
                    </label>
                    <InlineCreatableSelect
                      compact
                      options={roleOptions}
                      value={paso.rol}
                      onChange={(val) => updatePaso(paso.id, { rol: val })}
                      onCreate={onCreateRol}
                      placeholder="Puesto o función..."
                      createLabelPrefix="Crear rol"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border-2 border-emerald-400 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/35 p-2.5">
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 mb-1">
                        ✓ Si responde SÍ →
                      </label>
                      {renderTargetSelect(paso, 'si', paso.si_paso_id, (v) =>
                        updatePaso(paso.id, { si_paso_id: v })
                      )}
                    </div>
                    <div className="rounded-xl border-2 border-rose-400 dark:border-rose-700 bg-rose-50/80 dark:bg-rose-950/35 p-2.5">
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-rose-800 dark:text-rose-300 mb-1">
                        ✕ Si responde NO →
                      </label>
                      {renderTargetSelect(paso, 'no', paso.no_paso_id, (v) =>
                        updatePaso(paso.id, { no_paso_id: v })
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Full-width Crisp Cross-Area Link Banners (Zero truncation!) */}
              {stepLinks.length > 0 && (
                <div className="mt-3 ml-7 space-y-1.5">
                  {stepLinks.map((link) => (
                    <div
                      key={link.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="rounded-md bg-indigo-600 text-white px-1.5 py-0.5 text-[10px] font-bold">
                          {link.rama !== 'default' ? `${link.rama.toUpperCase()} · ` : ''}
                          {link.tipo_enlace === 'subproceso' ? 'Subproceso' : 'Continúa en'}
                        </span>
                        <span className="font-mono font-bold text-indigo-800 dark:text-indigo-200">
                          {link.destino_codigo || 'BORRADOR'}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {link.destino_nombre}
                        </span>
                        <span className="rounded-full bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                          {link.destino_area_nombre || 'Sin área'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigateProceso(link.destino_proceso_id);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Abrir
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteEnlace(link.id);
                          }}
                          className="rounded-lg p-1 text-indigo-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-500"
                          title="Quitar enlace"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Inline Cross-Area Process Link Drawer */}
              {isEditingLink && linkEditor && (
                <div className="mt-3 ml-7 rounded-xl border border-indigo-300 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5" />
                      <span>
                        Unir paso {idx + 1}
                        {linkEditor.rama !== 'default' ? ` (rama ${linkEditor.rama.toUpperCase()})` : ''}{' '}
                        con proceso de otra área
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLinkEditor(null)}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setLinkEditor({ ...linkEditor, mode: 'existing' })}
                      className={`rounded-lg px-2.5 py-1 font-medium ${
                        linkEditor.mode === 'existing'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      Proceso existente ({otherProcesos.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkEditor({ ...linkEditor, mode: 'new_draft' })}
                      className={`rounded-lg px-2.5 py-1 font-medium ${
                        linkEditor.mode === 'new_draft'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      + Crear borrador inline
                    </button>
                  </div>

                  {linkEditor.mode === 'existing' ? (
                    <select
                      value={linkEditor.targetProcesoId}
                      onChange={(e) =>
                        setLinkEditor({ ...linkEditor, targetProcesoId: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Selecciona el proceso destino...</option>
                      {otherProcesos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.codigo ? `${p.codigo} · ` : ''}{p.nombre || 'Sin nombre'}{' '}
                          {p.area_nombre ? `[${p.area_nombre}]` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={linkEditor.draftName}
                        onChange={(e) =>
                          setLinkEditor({ ...linkEditor, draftName: e.target.value })
                        }
                        placeholder="Nombre del nuevo proceso (ej. Pago a proveedor)"
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <InlineCreatableSelect
                        compact
                        options={areaOptions}
                        value={linkEditor.draftAreaId}
                        onChange={(val) =>
                          setLinkEditor({ ...linkEditor, draftAreaId: val || null })
                        }
                        onCreate={onCreateArea}
                        placeholder="Área del nuevo proceso (o créala)..."
                        createLabelPrefix="Crear área"
                        withAbbreviation
                        computeDefaultAbbr={computeAreaAbbr}
                        existingAbbrs={catalogos.areas.map((a) => ({
                          abbr: a.abreviatura,
                          name: a.nombre,
                        }))}
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={linkEditor.tipoEnlace}
                      onChange={(e) =>
                        setLinkEditor({
                          ...linkEditor,
                          tipoEnlace: e.target.value as TipoEnlace,
                        })
                      }
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="continua">Continúa en (handoff hacia otra área)</option>
                      <option value="subproceso">Invoca subproceso (espera y regresa)</option>
                    </select>
                    <input
                      type="text"
                      value={linkEditor.nota}
                      onChange={(e) => setLinkEditor({ ...linkEditor, nota: e.target.value })}
                      placeholder="Nota opcional"
                      className="flex-1 min-w-[140px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={
                        savingLink ||
                        (linkEditor.mode === 'existing'
                          ? !linkEditor.targetProcesoId
                          : !linkEditor.draftName.trim())
                      }
                      onClick={() => void handleSaveInlineLink()}
                      className="rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white px-3.5 py-1.5 text-xs font-semibold"
                    >
                      {savingLink ? 'Enlazando...' : 'Guardar enlace'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add step bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => addPaso('tarea')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            Agregar tarea
          </button>
          <button
            type="button"
            onClick={() => addPaso('decision')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 px-3.5 py-2 text-xs font-semibold transition-colors"
          >
            <Diamond className="w-3.5 h-3.5" />
            Agregar decisión
          </button>
        </div>
        <span className="text-[11px] text-slate-400">
          Atajos:{' '}
          <kbd className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono">
            Ctrl+Enter
          </kbd>{' '}
          tarea ·{' '}
          <kbd className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono">
            Ctrl+Shift+Enter
          </kbd>{' '}
          decisión
        </span>
      </div>
      </>
      )}
    </div>
  );
};

export const PasosBlock = React.memo(PasosBlockInner);
