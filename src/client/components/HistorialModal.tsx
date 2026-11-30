import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, History, Loader2, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type { OrigenVersion, Paso, ProcesoCompleto, VersionPasos } from '@shared/types';
import { computeSingleDiagramLayout } from '@shared/diagram';
import { api } from '../api';
import { DiagramSvg } from './DiagramSvg';

interface HistorialModalProps {
  proceso: ProcesoCompleto;
  darkMode: boolean;
  onClose: () => void;
  /** Restores a version; resolves when the process has been reloaded. */
  onRestore: (versionId: string) => Promise<void>;
  /** Saves pending edits so the history and "Actual" reflect them. */
  onBeforeSnapshot: () => Promise<unknown>;
}

const ORIGEN_LABEL: Record<OrigenVersion, { label: string; className: string }> = {
  manual: { label: 'Guardada', className: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' },
  auto: { label: 'Autoguardado', className: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  importacion: { label: 'Antes de importar', className: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' },
  ia: { label: 'Antes de aplicar IA', className: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' },
  restauracion: {
    label: 'Antes de restaurar',
    className: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  },
};

const dateFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

function formatFecha(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateFormat.format(d);
}

function haceCuanto(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '';
  const min = Math.round(diff / 60000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} día${d === 1 ? '' : 's'}`;
}

const PREVIEW_WIDTH = 640;

export default function HistorialModal({ proceso, darkMode, onClose, onRestore, onBeforeSnapshot }: HistorialModalProps) {
  const procesoId = proceso.ficha.id;
  const [versiones, setVersiones] = useState<VersionPasos[] | null>(null);
  const [selectedId, setSelectedId] = useState<string>('actual');
  const [detalle, setDetalle] = useState<{ id: string; pasos: Paso[] } | null>(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [nombre, setNombre] = useState('');
  const [busy, setBusy] = useState<null | 'guardar' | 'restaurar' | 'eliminar'>(null);
  const [confirmando, setConfirmando] = useState<null | 'restaurar' | 'eliminar'>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargarLista = useCallback(async () => {
    try {
      setVersiones(await api.listVersiones(procesoId));
    } catch (err) {
      setError((err as Error).message);
      setVersiones([]);
    }
  }, [procesoId]);

  useEffect(() => {
    void (async () => {
      await onBeforeSnapshot().catch(() => undefined);
      await cargarLista();
    })();
  }, [cargarLista, onBeforeSnapshot]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  useEffect(() => {
    setConfirmando(null);
    setAviso(null);
    if (selectedId === 'actual') {
      setDetalle(null);
      return;
    }
    let cancelled = false;
    setCargandoDetalle(true);
    api
      .getVersion(procesoId, selectedId)
      .then((v) => !cancelled && setDetalle({ id: v.id, pasos: v.pasos }))
      .catch((err: unknown) => !cancelled && setError((err as Error).message))
      .finally(() => !cancelled && setCargandoDetalle(false));
    return () => {
      cancelled = true;
    };
  }, [procesoId, selectedId]);

  const pasosPreview = selectedId === 'actual' ? proceso.pasos : detalle?.id === selectedId ? detalle.pasos : null;

  const layout = useMemo(() => {
    if (!pasosPreview) return null;
    const isActual = selectedId === 'actual';
    return computeSingleDiagramLayout({
      ...proceso,
      pasos: pasosPreview,
      enlaces_salientes: isActual ? proceso.enlaces_salientes : [],
      enlaces_entrantes: [],
    });
  }, [pasosPreview, proceso, selectedId]);

  const seleccionada = versiones?.find((v) => v.id === selectedId) ?? null;

  const guardar = async () => {
    setBusy('guardar');
    setError(null);
    setAviso(null);
    try {
      await onBeforeSnapshot();
      const { version } = await api.guardarVersion(procesoId, {
        origen: 'manual',
        descripcion: nombre.trim() || 'Versión guardada manualmente',
      });
      setNombre('');
      await cargarLista();
      if (version) setSelectedId(version.id);
      else setAviso('No hay pasos con contenido para guardar.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const restaurar = async () => {
    if (!seleccionada) return;
    if (confirmando !== 'restaurar') {
      setConfirmando('restaurar');
      return;
    }
    setBusy('restaurar');
    setError(null);
    try {
      await onRestore(seleccionada.id);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  };

  const eliminar = async () => {
    if (!seleccionada) return;
    if (confirmando !== 'eliminar') {
      setConfirmando('eliminar');
      return;
    }
    setBusy('eliminar');
    setError(null);
    try {
      await api.eliminarVersion(procesoId, seleccionada.id);
      setSelectedId('actual');
      await cargarLista();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
      setConfirmando(null);
    }
  };

  const previewScale = layout ? Math.min(1, Math.max(0.3, PREVIEW_WIDTH / layout.width)) : 1;
  const itemClass = (active: boolean) =>
    `w-full text-left rounded-xl border px-3 py-2 text-xs transition-colors ${
      active
        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-6xl max-h-[92dvh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
            <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-bold">Historial del diagrama</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {proceso.ficha.codigo || proceso.ficha.nombre || 'Proceso'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy !== null}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 grid md:grid-cols-[300px_1fr]">
          {/* Version list */}
          <div className="border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 p-3 space-y-3 overflow-y-auto max-h-[40vh] md:max-h-none">
            <div className="space-y-1.5">
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void guardar()}
                placeholder="Nombre de la versión (opcional)"
                maxLength={200}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void guardar()}
                disabled={busy !== null}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-semibold"
              >
                {busy === 'guardar' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Guardar versión actual
              </button>
            </div>

            <button type="button" className={itemClass(selectedId === 'actual')} onClick={() => setSelectedId('actual')}>
              <span className="font-semibold text-slate-800 dark:text-slate-100">Versión actual</span>
              <span className="block text-slate-500 dark:text-slate-400">{proceso.pasos.length} pasos · en edición</span>
            </button>

            {versiones === null ? (
              <div className="py-6 text-center text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin inline" /> Cargando historial…
              </div>
            ) : versiones.length === 0 ? (
              <p className="px-1 text-xs text-slate-500 dark:text-slate-400">
                Aún no hay versiones. Se guardan solas antes de importar, aplicar IA o restaurar, y cada
                10 minutos mientras editas los pasos. También puedes guardar una ahora.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {versiones.map((v) => {
                  const origen = ORIGEN_LABEL[v.origen];
                  return (
                    <li key={v.id}>
                      <button type="button" className={itemClass(selectedId === v.id)} onClick={() => setSelectedId(v.id)}>
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">{formatFecha(v.creado_en)}</span>
                          <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${origen.className}`}>
                            {origen.label}
                          </span>
                        </span>
                        {v.descripcion && (
                          <span className="block text-slate-600 dark:text-slate-300 truncate">{v.descripcion}</span>
                        )}
                        <span className="block text-slate-400">
                          {v.num_pasos} pasos · {haceCuanto(v.creado_en)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Preview */}
          <div className="flex flex-col min-h-0 p-4 gap-3 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {selectedId === 'actual' ? (
                  <span className="font-semibold">Así está el diagrama ahora.</span>
                ) : seleccionada ? (
                  <>
                    <span className="font-semibold">{formatFecha(seleccionada.creado_en)}</span> ·{' '}
                    {ORIGEN_LABEL[seleccionada.origen].label} · {seleccionada.num_pasos} pasos
                  </>
                ) : null}
              </div>
              {seleccionada && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void eliminar()}
                    disabled={busy !== null}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      confirmando === 'eliminar'
                        ? 'border-red-500 bg-red-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {confirmando === 'eliminar' ? '¿Eliminar? Confirmar' : 'Eliminar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void restaurar()}
                    disabled={busy !== null || !detalle}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                      confirmando === 'restaurar' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    {busy === 'restaurar' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    {confirmando === 'restaurar' ? 'Confirmar restauración' : 'Restaurar esta versión'}
                  </button>
                </div>
              )}
            </div>

            {confirmando === 'restaurar' && (
              <p className="rounded-xl border border-amber-300/70 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                Los pasos actuales ({proceso.pasos.length}) se reemplazarán por los de esta versión. Antes se guardan en
                el historial como «Antes de restaurar», así que puedes deshacerlo.
              </p>
            )}

            {(error || aviso) && (
              <div
                className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
                  error
                    ? 'border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-200'
                    : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {error && <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{error ?? aviso}</span>
              </div>
            )}

            <div className="flex-1 min-h-[240px] rounded-xl border border-slate-200 dark:border-slate-800 overflow-auto p-2 bg-white dark:bg-slate-950">
              {cargandoDetalle || !layout ? (
                <div className="py-16 text-center text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin inline" /> Cargando versión…
                </div>
              ) : (
                <DiagramSvg layout={layout} darkMode={darkMode} scale={previewScale} idPrefix="history" />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
