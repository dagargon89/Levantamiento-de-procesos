import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Download,
  GitFork,
  Loader2,
  Moon,
  Pause,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Lock,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
  UserRound,
} from 'lucide-react';
import { TOTAL_MEETING_MINUTES, type ProcesoCompleto, type ProcesoResumen } from '@shared/types';
import { normalizeText } from '@shared/coding';
import { getAreaColor } from '@shared/diagram';

interface TopBarProps {
  proceso: ProcesoCompleto;
  procesos: ProcesoResumen[];
  totalEnlaces: number;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
  darkMode: boolean;
  /** Solo el administrador ve el botón de borrar. */
  esAdmin: boolean;
  nombreUsuario: string;
  /** Quien entró con aprobación no cambia su nombre: es el que dio al pedir acceso. */
  nombreEditable: boolean;
  /** Solicitudes de acceso en espera (solo se muestran al administrador). */
  pendientesAcceso: number;
  onAbrirAccesos: () => void;
  onAdminClick: () => void;
  onCambiarNombre: () => void;
  onToggleDark: () => void;
  onSelectProceso: (id: string) => void;
  onNewProceso: () => void;
  onOpenMacroMap: () => void;
  onOpenExport: () => void;
  onDeleteProceso: () => void;
}

const TopBarInner: React.FC<TopBarProps> = ({
  proceso,
  procesos,
  totalEnlaces,
  saveStatus,
  darkMode,
  esAdmin,
  nombreUsuario,
  nombreEditable,
  pendientesAcceso,
  onAbrirAccesos,
  onAdminClick,
  onCambiarNombre,
  onToggleDark,
  onSelectProceso,
  onNewProceso,
  onOpenMacroMap,
  onOpenExport,
  onDeleteProceso,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [running, setRunning] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [search, setSearch] = useState('');
  const switcherRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (switcherOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [switcherOpen]);

  const filteredProcesos = useMemo(() => {
    const q = normalizeText(search);
    if (!q) return procesos;
    return procesos.filter(
      (p) =>
        normalizeText(p.nombre).includes(q) ||
        normalizeText(p.codigo).includes(q) ||
        normalizeText(p.area_nombre).includes(q) ||
        normalizeText(p.entidad_nombre).includes(q) ||
        normalizeText(p.creado_por).includes(q)
    );
  }, [procesos, search]);

  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const formattedTime = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const isOvertime = mins >= TOTAL_MEETING_MINUTES;
  const isWarning = mins >= 45 && !isOvertime;

  const statusBadge =
    proceso.ficha.estado === 'validado'
      ? { text: 'Validado', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' }
      : proceso.ficha.estado === 'borrador'
        ? { text: 'Borrador', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' }
        : { text: 'En captura', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' };

  return (
    <header className="sticky top-0 z-30 border-b-2 border-indigo-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
      <div className="h-1 w-full bg-gradient-to-r from-indigo-600 via-violet-600 to-emerald-500" />
      <div className="max-w-[1680px] mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Rich Searchable Process Switcher */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 sm:min-w-[19rem]">
          <div ref={switcherRef} className="relative min-w-0 max-w-[460px] w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setSwitcherOpen((o) => !o)}
              className="w-full sm:w-auto max-w-[460px] flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/80 hover:border-indigo-400 dark:hover:border-indigo-500 px-2.5 py-1.5 text-left transition-colors"
            >
              <span className="shrink-0 rounded-md bg-indigo-600 text-white px-2 py-0.5 text-[11px] font-mono font-bold tracking-tight">
                {proceso.ficha.codigo || 'SIN-COD'}
              </span>
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {proceso.ficha.nombre || 'Proceso sin nombre'}
              </span>
              <span className={`hidden md:inline-block shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}>
                {statusBadge.text}
              </span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                  switcherOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {switcherOpen && (
              <div className="absolute left-0 mt-1.5 w-[340px] sm:w-[420px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden z-50">
                <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5">
                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Buscar por nombre, código, entidad, área o autor..."
                      className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 outline-none placeholder:text-slate-400"
                    />
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto py-1 divide-y divide-slate-100 dark:divide-slate-800/60">
                  {filteredProcesos.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-slate-400">
                      No se encontraron procesos
                    </div>
                  ) : (
                    filteredProcesos.map((p) => {
                      const active = p.id === proceso.ficha.id;
                      const areaColor = getAreaColor(p.area_nombre);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            onSelectProceso(p.id);
                            setSwitcherOpen(false);
                            setSearch('');
                          }}
                          className={`w-full px-3 py-2 text-left flex items-start justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-indigo-50/80 dark:bg-indigo-950/50'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                                {p.codigo || 'SIN-COD'}
                              </span>
                              <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                                {p.nombre || 'Proceso sin nombre'}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                              {p.area_nombre && (
                                <span
                                  className="inline-flex items-center gap-1 font-medium"
                                  style={{ color: areaColor }}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{ backgroundColor: areaColor }}
                                  />
                                  {p.area_nombre}
                                </span>
                              )}
                              {p.entidad_nombre && <span>· {p.entidad_nombre}</span>}
                              <span>· {p.num_pasos} pasos</span>
                              {p.creado_por ? (
                                <span title="Quién creó el proceso">· Creado por {p.creado_por}</span>
                              ) : (
                                <span className="italic text-slate-400" title="Este proceso no tiene autor registrado; se puede escribir en Contexto">
                                  · Sin autor
                                </span>
                              )}
                              {(p.num_enlaces_salientes > 0 || p.num_enlaces_entrantes > 0) && (
                                <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                                  · {p.num_enlaces_entrantes}↙ {p.num_enlaces_salientes}↗
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                p.estado === 'validado'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                  : p.estado === 'borrador'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {p.estado === 'validado'
                                ? 'Validado'
                                : p.estado === 'borrador'
                                  ? 'Borrador'
                                  : 'Captura'}
                            </span>
                            {active && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
                <div className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      onNewProceso();
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white py-1.5 text-xs font-semibold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Crear nuevo proceso
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Save status pill */}
          <div className="hidden lg:flex items-center gap-1 text-[11px] text-slate-400">
            {saveStatus === 'saving' && (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                <span>Guardando...</span>
              </>
            )}
            {saveStatus === 'saved' && (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span>Guardado</span>
              </>
            )}
            {saveStatus === 'error' && (
              <span className="text-red-500 font-medium">Error al guardar</span>
            )}
            {saveStatus === 'conflict' && (
              <span className="text-amber-600 dark:text-amber-400 font-medium">Conflicto: falta decidir cómo guardar</span>
            )}
          </div>
        </div>

        {/* Right: Timer + Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 55 min meeting timer */}
          <div
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-mono ${
              isOvertime
                ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300'
                : isWarning
                  ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
            title="Cronómetro de junta (meta: 55 minutos)"
          >
            <Clock className="w-3.5 h-3.5" />
            <span className="font-semibold">{formattedTime}</span>
            <span className="text-[10px] opacity-60">/ {TOTAL_MEETING_MINUTES}:00</span>
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="ml-0.5 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
              title={running ? 'Pausar cronómetro' : 'Iniciar cronómetro'}
            >
              {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            {elapsedSec > 0 && (
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setElapsedSec(0);
                }}
                className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                title="Reiniciar cronómetro"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onNewProceso}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nuevo</span>
          </button>

          <button
            type="button"
            onClick={onOpenMacroMap}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 px-3 py-1.5 text-xs font-semibold transition-colors"
          >
            <GitFork className="w-3.5 h-3.5" />
            <span>Mapa de red</span>
            {totalEnlaces > 0 && (
              <span className="rounded-full bg-indigo-600 text-white px-1.5 py-0.2 text-[10px]">
                {totalEnlaces}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 text-xs font-medium transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exportar</span>
          </button>

          {nombreEditable ? (
            <button
              type="button"
              onClick={onCambiarNombre}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 text-xs font-medium transition-colors max-w-[8rem] xl:max-w-[11rem]"
              title="Tu nombre: queda como autor de los procesos que crees. Clic para cambiarlo."
              aria-label={`Tu nombre: ${nombreUsuario || 'sin nombre'}. Clic para cambiarlo.`}
            >
              <UserRound className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline truncate">{nombreUsuario || 'Poner mi nombre'}</span>
            </button>
          ) : (
            <div
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 text-xs font-medium max-w-[8rem] xl:max-w-[11rem]"
              title="Entraste con este nombre"
              aria-label={`Entraste con el nombre ${nombreUsuario}`}
            >
              <UserRound className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline truncate">{nombreUsuario}</span>
            </div>
          )}

          {esAdmin && (
            <button
              type="button"
              onClick={onAbrirAccesos}
              className="relative inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 px-2.5 py-1.5 text-xs font-medium transition-colors"
              title="Invitación por QR y solicitudes de acceso"
              aria-label="Acceso: invitación por QR y solicitudes"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Acceso</span>
              {pendientesAcceso > 0 && (
                <span
                  className="absolute -top-1.5 -right-1.5 min-w-[1.1rem] rounded-full bg-red-500 px-1 text-center text-[10px] font-bold leading-[1.1rem] text-white"
                  aria-label={`${pendientesAcceso} solicitudes en espera`}
                >
                  {pendientesAcceso}
                </span>
              )}
            </button>
          )}

          {esAdmin && (
            <button
              type="button"
              onClick={onDeleteProceso}
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-red-300 hover:text-red-600 dark:hover:text-red-400 text-slate-500 dark:text-slate-400 p-1.5 transition-colors"
              title="Eliminar proceso"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onAdminClick}
            className={`inline-flex items-center justify-center rounded-xl border p-1.5 transition-colors ${
              esAdmin
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400'
            }`}
            title={esAdmin ? 'Administrador: clic para salir' : 'Entrar como administrador (para borrar procesos)'}
          >
            {esAdmin ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 p-1.5 transition-colors"
            title={darkMode ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </header>
  );
};

export const TopBar = React.memo(TopBarInner);
