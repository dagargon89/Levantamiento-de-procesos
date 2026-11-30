import React, { useState } from 'react';
import { UserRound } from 'lucide-react';

interface NombreModalProps {
  /** Nombre que ya estaba guardado en este navegador (si lo hay). */
  inicial: string;
  onGuardar: (nombre: string) => void;
  onCancelar: () => void;
}

/** Pide el nombre de quien captura. No hay cuentas: el nombre solo queda como autor de los procesos que cree. */
export const NombreModal: React.FC<NombreModalProps> = ({ inicial, onGuardar, onCancelar }) => {
  const [nombre, setNombre] = useState(inicial);
  const limpio = nombre.replace(/\s+/g, ' ').trim();
  const valido = limpio.length >= 2;

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (valido) onGuardar(limpio);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nombre-titulo"
    >
      <form
        onSubmit={enviar}
        className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 text-indigo-700 dark:text-indigo-300">
          <UserRound className="w-4 h-4" />
          <h2 id="nombre-titulo" className="text-sm font-bold">
            ¿Quién eres?
          </h2>
        </div>
        <div className="p-5 space-y-3 text-sm">
          <p className="text-slate-600 dark:text-slate-300">
            Escribe tu nombre: quedará registrado como quien creó el proceso. No necesitas cuenta ni contraseña.
          </p>
          <input
            type="text"
            autoFocus
            value={nombre}
            maxLength={80}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Nombre y apellido"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancelar}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!valido}
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Continuar
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
