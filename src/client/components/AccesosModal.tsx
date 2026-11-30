import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Loader2, Maximize2, QrCode, UserCheck, UserX, X } from 'lucide-react';
import type { AccesoResumen, PanelAccesos } from '@shared/types';
import { api } from '../api';

interface AccesosModalProps {
  panel: PanelAccesos | null;
  /** Se llama con el panel actualizado después de cada acción. */
  onPanel: (panel: PanelAccesos) => void;
  onCerrar: () => void;
}

const DURACIONES = [
  { horas: 2, etiqueta: '2 horas' },
  { horas: 8, etiqueta: '8 horas' },
  { horas: 24, etiqueta: '24 horas' },
];

function hace(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  return `hace ${h} h`;
}

function venceEn(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return 'vencida';
  const horas = ms / 3600000;
  if (horas < 1) return `vence en ${Math.max(1, Math.round(ms / 60000))} min`;
  if (horas < 48) return `vence en ${Math.round(horas)} h`;
  return `vence en ${Math.round(horas / 24)} días`;
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

const Fila: React.FC<{ a: AccesoResumen; detalle: string; children: React.ReactNode }> = ({ a, detalle, children }) => (
  <li className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
    <div className="min-w-0">
      <div className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{a.nombre}</div>
      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
        {[a.dispositivo, detalle].filter(Boolean).join(' · ')}
      </div>
    </div>
    <div className="flex shrink-0 gap-1.5">{children}</div>
  </li>
);

export const AccesosModal: React.FC<AccesosModalProps> = ({ panel, onPanel, onCerrar }) => {
  const [horas, setHoras] = useState(8);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [grande, setGrande] = useState(false);
  const [qr, setQr] = useState<string | null>(null);

  const invitacion = panel?.invitacion ?? null;
  const enlace = invitacion ? `${window.location.origin}/?acceso=${invitacion.token}` : '';

  useEffect(() => {
    if (!enlace) {
      setQr(null);
      return;
    }
    let vigente = true;
    QRCode.toDataURL(enlace, { margin: 1, width: 640, errorCorrectionLevel: 'M' })
      .then((url) => vigente && setQr(url))
      .catch(() => vigente && setQr(null));
    return () => {
      vigente = false;
    };
  }, [enlace]);

  const accion = async (clave: string, fn: () => Promise<PanelAccesos | void>) => {
    setOcupado(clave);
    setError(null);
    try {
      const nuevo = await fn();
      onPanel(nuevo ?? (await api.adminAccesos()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setOcupado(null);
    }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(enlace);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setError('No se pudo copiar. Selecciona el enlace y cópialo a mano.');
    }
  };

  const pendientes = panel?.pendientes ?? [];
  const activos = panel?.activos ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="accesos-titulo"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
            <QrCode className="w-4 h-4" />
            <h2 id="accesos-titulo" className="text-sm font-bold">
              Acceso a la aplicación
            </h2>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid flex-1 gap-5 overflow-y-auto p-5 md:grid-cols-2">
          {/* Invitación */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Invitación</h3>
            {invitacion ? (
              <>
                <div className="flex justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white p-3">
                  {qr ? (
                    <img
                      src={qr}
                      alt="Código QR de la invitación"
                      className={grande ? 'h-[26rem] w-[26rem] max-w-full' : 'h-56 w-56'}
                    />
                  ) : (
                    <div className="flex h-56 w-56 items-center justify-center text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  )}
                </div>
                <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                  Vence a las <span className="font-semibold text-slate-700 dark:text-slate-200">{hora(invitacion.expira_en)}</span> ({venceEn(invitacion.expira_en).replace('vence ', '')})
                </p>
                <div className="flex gap-1.5">
                  <input
                    readOnly
                    value={enlace}
                    aria-label="Enlace de la invitación"
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300"
                  />
                  <button type="button" onClick={copiar} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    {copiado ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiado ? 'Copiado' : 'Copiar'}
                  </button>
                  <button type="button" onClick={() => setGrande((g) => !g)} title="Agrandar el QR para proyectarlo" aria-label="Agrandar el QR" className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={horas}
                    onChange={(e) => setHoras(Number(e.target.value))}
                    aria-label="Duración del código nuevo"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                  >
                    {DURACIONES.map((d) => (
                      <option key={d.horas} value={d.horas}>
                        {d.etiqueta}
                      </option>
                    ))}
                  </select>
                  <button type="button" disabled={ocupado !== null} onClick={() => accion('nueva', async () => { await api.crearInvitacion(horas); })} className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50">
                    Generar código nuevo
                  </button>
                  <button type="button" disabled={ocupado !== null} onClick={() => accion('cerrar', async () => { await api.cerrarInvitacion(); })} className="rounded-lg border border-red-200 dark:border-red-900 px-2.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50">
                    Cerrar invitación
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">Un código nuevo invalida el anterior. Quienes ya entraron conservan su acceso.</p>
              </>
            ) : (
              <div className="space-y-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-300">No hay una invitación abierta. Nadie puede pedir acceso por ahora.</p>
                <div className="flex items-center justify-center gap-2">
                  <select
                    value={horas}
                    onChange={(e) => setHoras(Number(e.target.value))}
                    aria-label="Duración de la invitación"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                  >
                    {DURACIONES.map((d) => (
                      <option key={d.horas} value={d.horas}>
                        {d.etiqueta}
                      </option>
                    ))}
                  </select>
                  <button type="button" disabled={ocupado !== null} onClick={() => accion('nueva', async () => { await api.crearInvitacion(horas); })} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                    {ocupado === 'nueva' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Abrir invitación
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Solicitudes y accesos */}
          <section className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  En espera{pendientes.length > 0 ? ` (${pendientes.length})` : ''}
                </h3>
                {pendientes.length > 1 && (
                  <button type="button" disabled={ocupado !== null} onClick={() => accion('todos', () => api.aprobarTodosAccesos())} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                    Aprobar a todos
                  </button>
                )}
              </div>
              {pendientes.length === 0 ? (
                <p className="text-xs text-slate-400">Nadie está esperando. Cuando alguien escanee el QR aparecerá aquí.</p>
              ) : (
                <ul className="space-y-1.5">
                  {pendientes.map((a) => (
                    <Fila key={a.id} a={a} detalle={hace(a.creado_en)}>
                      <button type="button" disabled={ocupado !== null} onClick={() => accion(a.id, () => api.decidirAcceso(a.id, 'aprobar'))} title="Aprobar" aria-label={`Aprobar a ${a.nombre}`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                        <UserCheck className="w-3.5 h-3.5" /> Aprobar
                      </button>
                      <button type="button" disabled={ocupado !== null} onClick={() => accion(a.id, () => api.decidirAcceso(a.id, 'rechazar'))} title="Rechazar" aria-label={`Rechazar a ${a.nombre}`} className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:border-red-300 hover:text-red-600 disabled:opacity-50">
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                    </Fila>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Con acceso{activos.length > 0 ? ` (${activos.length})` : ''}
              </h3>
              {activos.length === 0 ? (
                <p className="text-xs text-slate-400">Todavía no has aprobado a nadie.</p>
              ) : (
                <ul className="max-h-56 space-y-1.5 overflow-y-auto">
                  {activos.map((a) => (
                    <Fila key={a.id} a={a} detalle={a.expira_en ? venceEn(a.expira_en) : ''}>
                      <button type="button" disabled={ocupado !== null} onClick={() => accion(a.id, () => api.decidirAcceso(a.id, 'revocar'))} aria-label={`Quitar el acceso a ${a.nombre}`} className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-red-300 hover:text-red-600 disabled:opacity-50">
                        Quitar acceso
                      </button>
                    </Fila>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {error && (
          <p role="alert" className="border-t border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-5 py-2 text-xs font-medium text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
};

export default AccesosModal;
