import React, { useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';

interface AdminLoginModalProps {
  /** Intenta entrar; debe lanzar un Error con el mensaje a mostrar si la contraseña no sirve. */
  onEntrar: (contrasena: string) => Promise<void>;
  onCerrar: () => void;
}

/** Entrada del administrador: es la única que puede borrar procesos. */
export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({ onEntrar, onCerrar }) => {
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contrasena || ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      await onEntrar(contrasena);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar.');
      setContrasena('');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-titulo"
    >
      <form
        onSubmit={enviar}
        className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="w-4 h-4" />
          <h2 id="admin-titulo" className="text-sm font-bold">
            Entrar como administrador
          </h2>
        </div>
        <div className="p-5 space-y-3 text-sm">
          <p className="text-slate-600 dark:text-slate-300">
            Solo el administrador puede borrar procesos. Para todo lo demás no necesitas contraseña.
          </p>
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
            placeholder="Contraseña"
            aria-label="Contraseña de administrador"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
          />
          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!contrasena || ocupado}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {ocupado && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Entrar
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
