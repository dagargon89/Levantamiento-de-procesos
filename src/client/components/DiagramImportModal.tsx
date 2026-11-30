import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, FileUp, Info, Sparkles, Upload, X } from 'lucide-react';
import type { Paso, ProcesoCompleto } from '@shared/types';
import { computeSingleDiagramLayout } from '@shared/diagram';
import {
  DIAGRAM_JSON_TEMPLATE,
  DIAGRAM_MERMAID_EXAMPLE,
  importDiagram,
  type DiagramImportResult,
} from '@shared/diagramImport';
import { validateProceso } from '@shared/validation';
import { triggerBlobDownload } from '../api';
import { DiagramSvg } from './DiagramSvg';

export type DiagramImportMode = 'reemplazar' | 'agregar' | 'nuevo';

export interface DiagramImportRequest {
  modo: DiagramImportMode;
  pasos: Paso[];
  nombre: string;
  /** Where the steps come from (labels the history snapshot taken before applying). */
  origen: 'ia' | 'archivo';
}

interface DiagramImportModalProps {
  proceso: ProcesoCompleto;
  darkMode: boolean;
  onClose: () => void;
  onConfirm: (request: DiagramImportRequest) => Promise<void>;
  /** Preloaded content (e.g. steps generated with AI) to review before applying. */
  preset?: DiagramImportPreset | null;
}

export interface DiagramImportPreset {
  text: string;
  origen: 'ia';
  /** Assumptions / questions to confirm, shown above the preview. */
  notas: string[];
  modelo?: string;
}

const PREVIEW_WIDTH = 860;

const MODE_OPTIONS: Array<{ value: DiagramImportMode; label: string; description: string }> = [
  { value: 'reemplazar', label: 'Reemplazar pasos', description: 'Sustituye los pasos del proceso actual.' },
  { value: 'agregar', label: 'Agregar al final', description: 'Conserva los pasos actuales y añade los importados.' },
  { value: 'nuevo', label: 'Crear proceso nuevo', description: 'No toca el proceso actual.' },
];

export default function DiagramImportModal({ proceso, darkMode, onClose, onConfirm, preset }: DiagramImportModalProps) {
  const fromAI = preset?.origen === 'ia';
  const [text, setText] = useState(preset?.text ?? '');
  const [fileName, setFileName] = useState<string | null>(null);
  const [procesoIndex, setProcesoIndex] = useState(0);
  const [modo, setModo] = useState<DiagramImportMode>('reemplazar');
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [nombreEditado, setNombreEditado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const deferredText = useDeferredValue(text);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const parsed = useMemo((): { result: DiagramImportResult | null; error: string | null } => {
    if (!deferredText.trim()) return { result: null, error: null };
    try {
      return { result: importDiagram(deferredText, { procesoIndex }), error: null };
    } catch (err) {
      return { result: null, error: (err as Error).message };
    }
  }, [deferredText, procesoIndex]);

  const result = parsed.result;

  useEffect(() => {
    if (!nombreEditado) {
      setNombreNuevo(result?.nombre || `${proceso.ficha.nombre || 'Proceso'} (importado)`);
    }
  }, [result?.nombre, proceso.ficha.nombre, nombreEditado]);

  const previewProceso = useMemo((): ProcesoCompleto | null => {
    if (!result) return null;
    if (modo === 'agregar') {
      return { ...proceso, pasos: [...proceso.pasos, ...result.pasos] };
    }
    return {
      ...proceso,
      ficha: { ...proceso.ficha, id: 'preview', nombre: modo === 'nuevo' ? nombreNuevo : proceso.ficha.nombre },
      pasos: result.pasos,
      enlaces_salientes: [],
      enlaces_entrantes: [],
    };
  }, [result, modo, proceso, nombreNuevo]);

  const layout = useMemo(() => (previewProceso ? computeSingleDiagramLayout(previewProceso) : null), [previewProceso]);

  const stepIssues = useMemo(
    () =>
      previewProceso
        ? validateProceso(previewProceso, []).filter((i) => i.block === 'pasos' && i.severity !== 'info')
        : [],
    [previewProceso]
  );

  const stats = useMemo(() => {
    if (!result) return null;
    const roles = new Set(result.pasos.map((p) => p.rol.trim()).filter(Boolean));
    return {
      pasos: result.pasos.length,
      decisiones: result.pasos.filter((p) => p.tipo === 'decision').length,
      roles: roles.size,
    };
  }, [result]);

  const stepLinksLost = proceso.enlaces_salientes.filter((l) => l.origen_paso_id).length;

  const loadFile = async (file: File) => {
    if (file.size > 600_000) {
      setText('');
      setFileName(file.name);
      setSubmitError('El archivo es demasiado grande (máximo 500 KB).');
      return;
    }
    setSubmitError(null);
    setFileName(file.name);
    setProcesoIndex(0);
    setText(await file.text());
  };

  const handleConfirm = async () => {
    if (!result) return;
    setBusy(true);
    setSubmitError(null);
    try {
      await onConfirm({
        modo,
        pasos: result.pasos,
        nombre: nombreNuevo.trim() || 'Proceso importado',
        origen: fromAI ? 'ia' : 'archivo',
      });
      onClose();
    } catch (err) {
      setSubmitError((err as Error).message || 'No se pudo importar el diagrama.');
    } finally {
      setBusy(false);
    }
  };

  const previewScale = layout ? Math.min(1, Math.max(0.35, PREVIEW_WIDTH / layout.width)) : 1;
  const linkClass = 'font-semibold text-indigo-600 dark:text-indigo-400 hover:underline';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
            {fromAI ? (
              <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400" />
            ) : (
              <Upload className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            )}
            <h2 className="text-sm font-bold">{fromAI ? 'Revisar pasos generados con IA' : 'Importar diagrama'}</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {fromAI ? (preset?.modelo ?? '') : 'JSON o Mermaid (flowchart)'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
          {fromAI && preset && preset.notas.length > 0 && (
            <div className="rounded-xl border border-violet-200 dark:border-violet-900/60 bg-violet-50/70 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs text-violet-900 dark:text-violet-200">
              <div className="flex items-center gap-1.5 font-semibold mb-1">
                <Sparkles className="w-3.5 h-3.5" /> Supuestos y preguntas para confirmar con el área
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {preset.notas.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Source (collapsed when reviewing AI output) */}
          <details open={!fromAI} className="group">
            <summary className={fromAI ? 'cursor-pointer text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2' : 'hidden'}>
              Ver o editar el JSON generado
            </summary>
          <div
            className={`rounded-xl border-2 border-dashed p-3 space-y-2 transition-colors ${
              dragOver
                ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40'
                : 'border-slate-200 dark:border-slate-700'
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files[0];
              if (file) void loadFile(file);
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  <FileUp className="w-3.5 h-3.5" /> Elegir archivo
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {fileName ? fileName : 'o arrástralo aquí, o pega el contenido abajo'}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.mmd,.mermaid,.md,.txt,application/json,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void loadFile(file);
                    e.target.value = '';
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => {
                    setFileName(null);
                    setText(JSON.stringify(DIAGRAM_JSON_TEMPLATE, null, 2));
                  }}
                >
                  Ejemplo JSON
                </button>
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => {
                    setFileName(null);
                    setText(DIAGRAM_MERMAID_EXAMPLE);
                  }}
                >
                  Ejemplo Mermaid
                </button>
                <button
                  type="button"
                  className={linkClass}
                  onClick={() =>
                    triggerBlobDownload(
                      new Blob([JSON.stringify(DIAGRAM_JSON_TEMPLATE, null, 2)], {
                        type: 'application/json;charset=utf-8',
                      }),
                      'plantilla-diagrama.json'
                    )
                  }
                >
                  Descargar plantilla
                </button>
              </div>
            </div>
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFileName(null);
              }}
              spellCheck={false}
              rows={8}
              placeholder={'{ "pasos": [ { "tipo": "tarea", "actividad": "…", "rol": "…" } ] }\n\no bien:\n\nflowchart LR\n  A[Recibir solicitud] --> B{¿Completa?}'}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          </details>

          {parsed.error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parsed.error}</span>
            </div>
          )}

          {result && stats && layout && (
            <>
              {result.procesosDisponibles && result.procesosDisponibles.length > 1 && (
                <label className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Proceso a importar:</span>
                  <select
                    value={result.procesoIndex ?? 0}
                    onChange={(e) => setProcesoIndex(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1"
                  >
                    {result.procesosDisponibles.map((name, i) => (
                      <option key={i} value={i}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2.5 py-0.5 font-semibold">
                  {result.formato === 'json' ? 'JSON' : 'Mermaid'}
                </span>
                <span className="text-slate-600 dark:text-slate-300">
                  {stats.pasos} pasos · {stats.decisiones} decisiones · {stats.roles} roles
                </span>
              </div>

              {result.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-300/70 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <div className="flex items-center gap-1.5 font-semibold mb-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Ajustes durante la importación
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {result.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-auto max-h-[42vh] p-2 bg-white dark:bg-slate-950">
                <DiagramSvg layout={layout} darkMode={darkMode} scale={previewScale} idPrefix="preview" />
              </div>

              {stepIssues.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                  <div className="flex items-center gap-1.5 font-semibold mb-1">
                    <Info className="w-3.5 h-3.5" /> Revisiones pendientes (se pueden corregir después en el bloque Pasos)
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {stepIssues.slice(0, 8).map((issue, i) => (
                      <li key={i}>{issue.message}</li>
                    ))}
                    {stepIssues.length > 8 && <li>… y {stepIssues.length - 8} más</li>}
                  </ul>
                </div>
              )}

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  ¿Qué hacer con el proceso actual ({proceso.ficha.codigo || proceso.ficha.nombre || 'sin nombre'})?
                </legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {MODE_OPTIONS.map((opt) => (
                    <label
                      key={opt.value}
                      className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                        modo === opt.value
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <input
                        type="radio"
                        name="import-mode"
                        value={opt.value}
                        checked={modo === opt.value}
                        onChange={() => setModo(opt.value)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="block font-semibold text-slate-800 dark:text-slate-100">{opt.label}</span>
                        <span className="text-slate-500 dark:text-slate-400">{opt.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {modo === 'reemplazar' && proceso.pasos.length > 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Se reemplazarán {proceso.pasos.length} paso(s) actuales
                    {stepLinksLost > 0 ? ` y se eliminarán ${stepLinksLost} enlace(s) que salen de esos pasos` : ''}.
                    {' '}El diseño actual queda guardado en el Historial y puedes restaurarlo.
                  </p>
                )}
                {modo === 'nuevo' && (
                  <label className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">Nombre del proceso nuevo:</span>
                    <input
                      value={nombreNuevo}
                      onChange={(e) => {
                        setNombreNuevo(e.target.value);
                        setNombreEditado(true);
                      }}
                      className="flex-1 min-w-[240px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1"
                    />
                  </label>
                )}
              </fieldset>
            </>
          )}

          {submitError && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2 text-xs text-red-800 dark:text-red-200">
              {submitError}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 px-5 py-3 bg-slate-50 dark:bg-slate-900/60">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={!result || busy}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-3.5 py-1.5 text-xs font-semibold"
          >
            {busy ? 'Aplicando…' : `${fromAI ? 'Aplicar' : 'Importar'} ${stats ? `${stats.pasos} pasos` : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}
