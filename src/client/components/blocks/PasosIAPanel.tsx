import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Sparkles, X } from 'lucide-react';
import type { EstadoIA, GenerarPasosResponse, ProcesoCompleto } from '@shared/types';
import { api } from '../../api';

interface PasosIAPanelProps {
  proceso: ProcesoCompleto;
  /** Called with the generated diagram so the user can review it before applying. */
  onGenerated: (result: GenerarPasosResponse) => void;
}

const draftKey = (procesoId: string) => `pasos-ia-borrador:${procesoId}`;

function readDraft(procesoId: string): string {
  try {
    return sessionStorage.getItem(draftKey(procesoId)) ?? '';
  } catch {
    return '';
  }
}

function writeDraft(procesoId: string, text: string) {
  try {
    if (text) sessionStorage.setItem(draftKey(procesoId), text);
    else sessionStorage.removeItem(draftKey(procesoId));
  } catch {
    // Storage unavailable: the draft just isn't kept between blocks.
  }
}

let estadoCache: Promise<EstadoIA> | null = null;
const getEstado = () => {
  estadoCache ??= api.getEstadoIA().catch((err: unknown) => {
    estadoCache = null;
    throw err;
  });
  return estadoCache;
};

const PLACEHOLDER = `Ejemplo: Al cierre de mes la coordinación de proyecto junta los comprobantes y los manda por correo a administración. La coordinadora administrativa revisa que estén completos y que cumplan con el financiador; si falta algo, los regresa pidiendo lo faltante. Cuando están bien, los registra en el sistema contable y arma el expediente. La dirección lo autoriza y se envía al financiador…`;

export const PasosIAPanel: React.FC<PasosIAPanelProps> = ({ proceso, onGenerated }) => {
  const procesoId = proceso.ficha.id;
  const [descripcion, setDescripcion] = useState(() => readDraft(procesoId));
  const tienePasos = proceso.pasos.some((p) => p.actividad.trim());
  const [usarPasosActuales, setUsarPasosActuales] = useState(false);
  const [estado, setEstado] = useState<EstadoIA | null>(null);
  const [generando, setGenerando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setDescripcion(readDraft(procesoId));
    setError(null);
  }, [procesoId]);

  useEffect(() => {
    let cancelled = false;
    getEstado()
      .then((e) => !cancelled && setEstado(e))
      .catch(() => !cancelled && setEstado({ disponible: false, modelo: '', motivo: 'No se pudo consultar la API.' }));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!generando) return;
    setSegundos(0);
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [generando]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const puedeGenerar =
    Boolean(estado?.disponible) && !generando && (descripcion.trim().length > 0 || (usarPasosActuales && tienePasos));

  const generar = async () => {
    if (!puedeGenerar) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerando(true);
    setError(null);
    try {
      const result = await api.generarPasosIA(
        procesoId,
        { descripcion, usarPasosActuales: usarPasosActuales && tienePasos },
        controller.signal
      );
      onGenerated(result);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError((err as Error).message);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setGenerando(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-violet-200 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/20 p-4">
      <div className="flex items-start gap-2">
        <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <p className="font-semibold text-slate-800 dark:text-slate-100">
            Describe el proceso como te lo cuentan y la IA arma los pasos.
          </p>
          <p>
            Incluye quién hace cada cosa (el puesto), con qué herramienta, qué evidencia queda y qué pasa cuando algo
            falla. Se usa también lo ya capturado en Contexto y SIPOC. Siempre revisas el resultado antes de aplicarlo.
          </p>
        </div>
      </div>

      {estado && !estado.disponible && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300/70 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            La IA no está disponible: {estado.motivo ?? 'falta configuración.'} Mientras tanto puedes capturar en modo
            manual.
          </span>
        </div>
      )}

      <textarea
        value={descripcion}
        onChange={(e) => {
          setDescripcion(e.target.value);
          writeDraft(procesoId, e.target.value);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            void generar();
          }
        }}
        disabled={generando}
        rows={9}
        placeholder={PLACEHOLDER}
        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:opacity-60"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          {tienePasos && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={usarPasosActuales}
                onChange={(e) => setUsarPasosActuales(e.target.checked)}
                disabled={generando}
              />
              Usar los {proceso.pasos.length} pasos actuales como base (corregirlos y completarlos)
            </label>
          )}
          <span className="text-[11px] text-slate-400">
            {estado?.modelo ? `Modelo: ${estado.modelo} · ` : ''}
            <kbd className="rounded bg-slate-100 dark:bg-slate-800 px-1 font-mono">Ctrl+Enter</kbd> para generar
          </span>
        </div>

        <div className="flex items-center gap-2">
          {generando && (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
            >
              <X className="w-3.5 h-3.5" /> Cancelar
            </button>
          )}
          <button
            type="button"
            onClick={() => void generar()}
            disabled={!puedeGenerar}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2 text-xs font-semibold shadow-xs"
          >
            {generando ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Generando… {segundos}s
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" /> Generar pasos con IA
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3 py-2 text-xs text-red-800 dark:text-red-200">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
