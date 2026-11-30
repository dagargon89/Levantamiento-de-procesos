import React, { useEffect, useState } from 'react';
import { Clock, Loader2, Lock, QrCode, ShieldCheck, XCircle } from 'lucide-react';
import type { SesionInfo } from '@shared/types';
import { api } from '../api';

interface PantallaAccesoProps {
  sesion: SesionInfo;
  /** Vuelve a consultar al servidor quién es esta persona. */
  onCambio: () => void;
}

const campo =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20';

const Tarjeta: React.FC<{ icono: React.ReactNode; titulo: string; children: React.ReactNode }> = ({ icono, titulo, children }) => (
  <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
    <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
      <div className="px-6 pt-6 pb-2 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300">
          {icono}
        </div>
        <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{titulo}</h1>
        <p className="text-[11px] text-slate-400 mt-0.5">Levantamiento de Procesos</p>
      </div>
      <div className="px-6 pb-6 pt-3 space-y-3 text-sm">{children}</div>
    </div>
  </div>
);

/** Todo lo que se ve antes de entrar: pedir acceso con el QR, esperar aprobación o entrar como administrador. */
export const PantallaAcceso: React.FC<PantallaAccesoProps> = ({ sesion, onCambio }) => {
  const token = new URLSearchParams(window.location.search).get('acceso') ?? '';
  const [verAdmin, setVerAdmin] = useState(false);
  const [reintentar, setReintentar] = useState(false);

  // Mientras espera, se pregunta cada pocos segundos si ya la aprobaron.
  useEffect(() => {
    if (sesion.rol !== 'pendiente') return;
    const t = setInterval(onCambio, 3000);
    return () => clearInterval(t);
  }, [sesion.rol, onCambio]);

  if (!sesion.configurada) {
    return (
      <Tarjeta icono={<Lock className="w-5 h-5" />} titulo="Acceso no configurado">
        <p className="text-slate-600 dark:text-slate-300">
          El servidor no tiene definida la contraseña del administrador, así que por ahora nadie puede entrar.
        </p>
      </Tarjeta>
    );
  }

  if (sesion.rol === 'pendiente') {
    return (
      <Tarjeta icono={<Clock className="w-5 h-5" />} titulo="Esperando aprobación">
        <p className="text-slate-600 dark:text-slate-300">
          Hola, <span className="font-semibold">{sesion.nombre}</span>. El administrador recibió tu solicitud. Esta pantalla se abrirá sola
          cuando te apruebe.
        </p>
        <div className="flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> Esperando…
        </div>
      </Tarjeta>
    );
  }

  if (sesion.rol === 'rechazado' && !reintentar) {
    return (
      <Tarjeta icono={<XCircle className="w-5 h-5" />} titulo="Solicitud no aprobada">
        <p className="text-slate-600 dark:text-slate-300">El administrador no aprobó tu solicitud. Si crees que es un error, habla con él.</p>
        {token && (
          <button type="button" onClick={() => setReintentar(true)} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
            Volver a pedir acceso
          </button>
        )}
      </Tarjeta>
    );
  }

  return (
    <>
      {verAdmin ? (
        <FormularioAdmin onEntro={onCambio} onVolver={() => setVerAdmin(false)} />
      ) : token ? (
        <FormularioSolicitud token={token} onListo={onCambio} onAdmin={() => setVerAdmin(true)} />
      ) : (
        <Tarjeta icono={<QrCode className="w-5 h-5" />} titulo="Acceso con invitación">
          <p className="text-slate-600 dark:text-slate-300">
            Esta aplicación es privada. Escanea el código QR que te comparta el administrador para pedir acceso.
          </p>
          <button type="button" onClick={() => setVerAdmin(true)} className="w-full py-2 text-center text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
            Soy el administrador
          </button>
        </Tarjeta>
      )}
    </>
  );
};

const FormularioSolicitud: React.FC<{ token: string; onListo: () => void; onAdmin: () => void }> = ({ token, onListo, onAdmin }) => {
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const limpio = nombre.replace(/\s+/g, ' ').trim();

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (limpio.length < 2 || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await api.solicitarAcceso(token, limpio);
      onListo();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Tarjeta icono={<QrCode className="w-5 h-5" />} titulo="Pedir acceso">
      <form onSubmit={enviar} className="space-y-3">
        <p className="text-slate-600 dark:text-slate-300">
          Escribe tu nombre. El administrador lo verá y aprobará tu acceso; no necesitas cuenta ni contraseña.
        </p>
        <input
          type="text"
          autoFocus
          value={nombre}
          maxLength={80}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Nombre y apellido"
          aria-label="Tu nombre"
          className={campo}
        />
        {error && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={limpio.length < 2 || enviando}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {enviando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Pedir acceso
        </button>
      </form>
      <button type="button" onClick={onAdmin} className="w-full py-2 text-center text-xs font-medium text-slate-500 hover:underline">
        Soy el administrador
      </button>
    </Tarjeta>
  );
};

const FormularioAdmin: React.FC<{ onEntro: () => void; onVolver: () => void }> = ({ onEntro, onVolver }) => {
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contrasena || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await api.entrarAdmin(contrasena);
      onEntro();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar.');
      setContrasena('');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Tarjeta icono={<ShieldCheck className="w-5 h-5" />} titulo="Entrar como administrador">
      <form onSubmit={enviar} className="space-y-3">
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={contrasena}
          onChange={(e) => setContrasena(e.target.value)}
          placeholder="Contraseña"
          aria-label="Contraseña de administrador"
          className={campo}
        />
        {error && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={!contrasena || enviando}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {enviando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Entrar
        </button>
      </form>
      <button type="button" onClick={onVolver} className="w-full py-2 text-center text-xs font-medium text-slate-500 hover:underline">
        Volver
      </button>
    </Tarjeta>
  );
};
