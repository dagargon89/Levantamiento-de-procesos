import React, { useCallback, useEffect, useState } from 'react';
import type { SesionInfo } from '@shared/types';
import { api, EVENTO_SIN_ACCESO } from './api';
import { App } from './App';
import { PantallaAcceso } from './components/PantallaAcceso';

/**
 * Decide si se muestra la app o la pantalla de acceso, según la sesión que reconoce el servidor
 * (administradora, empleada aprobada, en espera o sin acceso).
 */
export const AccesoGate: React.FC = () => {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);

  const refrescar = useCallback(async () => {
    try {
      setSesion(await api.getSesion());
    } catch {
      setSesion({ rol: 'sin_acceso', configurada: true });
    }
  }, []);

  useEffect(() => {
    // El tema oscuro también aplica a la pantalla de acceso, que se ve antes que la app.
    try {
      document.documentElement.classList.toggle('dark', localStorage.getItem('procesos-theme') === 'dark');
    } catch {
      // Sin almacenamiento: queda el tema claro.
    }
    void refrescar();
  }, [refrescar]);

  // Si en cualquier momento el servidor dice que ya no hay sesión (acceso revocado o vencido), se vuelve a la pantalla de acceso.
  useEffect(() => {
    const alPerderAcceso = () => void refrescar();
    window.addEventListener(EVENTO_SIN_ACCESO, alPerderAcceso);
    return () => window.removeEventListener(EVENTO_SIN_ACCESO, alPerderAcceso);
  }, [refrescar]);

  const dentro = sesion?.rol === 'admin' || sesion?.rol === 'usuario';
  useEffect(() => {
    // Ya dentro, el código de invitación no tiene por qué seguir en la dirección.
    if (dentro && new URLSearchParams(window.location.search).has('acceso')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [dentro]);

  if (!sesion) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">Cargando…</div>;
  }
  if (sesion.rol === 'admin' || sesion.rol === 'usuario') {
    return <App sesion={{ rol: sesion.rol, nombre: sesion.nombre ?? '' }} onSesionCambio={() => void refrescar()} />;
  }
  return <PantallaAcceso sesion={sesion} onCambio={() => void refrescar()} />;
};
