import React from 'react';
import { AlertTriangle, Download, Loader2, Save } from 'lucide-react';
import type { ProcesoCompleto } from '@shared/types';
import { horaLocalDeGuardado, seccionesDistintas } from '@shared/conflicto';

interface ConflictoModalProps {
  /** Lo que tú tienes en pantalla (con tus cambios sin guardar). */
  local: ProcesoCompleto;
  /** Lo que otra persona dejó guardado. */
  guardada: ProcesoCompleto;
  ocupado: boolean;
  onCargarGuardada: () => void;
  onSobrescribir: () => void;
}

/**
 * Aviso de conflicto al guardar. No se puede cerrar sin decidir: mientras está abierto no se guarda
 * nada, para no pisar el trabajo de nadie por accidente.
 */
export const ConflictoModal: React.FC<ConflictoModalProps> = ({
  local,
  guardada,
  ocupado,
  onCargarGuardada,
  onSobrescribir,
}) => {
  const secciones = seccionesDistintas(local, guardada);
  const hora = horaLocalDeGuardado(guardada.ficha.actualizado_en);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="conflicto-titulo"
      aria-describedby="conflicto-descripcion"
    >
      <div className="w-full max-w-lg rounded-2xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center gap-2 border-b border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-5 py-3.5 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4" />
          <h2 id="conflicto-titulo" className="text-sm font-bold">
            Otra persona guardó este proceso
          </h2>
        </div>

        <div className="p-5 space-y-4 text-sm">
          <p id="conflicto-descripcion" className="text-slate-600 dark:text-slate-300">
            Mientras editabas <span className="font-semibold">{guardada.ficha.codigo || guardada.ficha.nombre || 'este proceso'}</span>,
            alguien más guardó cambios{hora ? <> (a las <span className="font-semibold">{hora}</span>)</> : null}.
            Tus cambios <span className="font-semibold">todavía no están guardados</span>. Elige qué versión conservar:
          </p>

          {secciones.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
              Secciones que difieren entre tu versión y la guardada:{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">{secciones.join(', ')}</span>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onCargarGuardada}
              disabled={ocupado}
              className="w-full flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
            >
              <Download className="w-4 h-4 mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>
                <span className="block font-semibold text-slate-800 dark:text-slate-100">Cargar la versión guardada</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Conservas lo que guardó la otra persona y descartas tus cambios sin guardar.
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={onSobrescribir}
              disabled={ocupado}
              className="w-full flex items-start gap-3 rounded-xl border border-amber-300 dark:border-amber-800 px-4 py-3 text-left hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-60"
            >
              {ocupado ? (
                <Loader2 className="w-4 h-4 mt-0.5 shrink-0 animate-spin text-amber-600" />
              ) : (
                <Save className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <span>
                <span className="block font-semibold text-slate-800 dark:text-slate-100">Guardar mis cambios de todos modos</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Reemplazas lo que guardó la otra persona con tu versión. Sus pasos quedan en el Historial para poder recuperarlos.
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
