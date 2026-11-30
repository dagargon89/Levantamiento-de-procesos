import React, {
  Suspense,
  lazy,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Sparkles, Trash2, X } from 'lucide-react';
import {
  BLOCK_DEFINITIONS,
  type BlockKey,
  type Catalogos,
  type EnlaceProceso,
  type GenerarPasosResponse,
  type PanelAccesos,
  type ProcesoCompleto,
  type ProcesoResumen,
  type RamaEnlace,
  type TipoEnlace,
} from '@shared/types';
import { computeBlockCompletion, validateProceso } from '@shared/validation';
import { api, ConflictoGuardadoError } from './api';
import { TopBar } from './components/TopBar';
import { ConflictoModal } from './components/ConflictoModal';
import { NombreModal } from './components/NombreModal';
import { AdminLoginModal } from './components/AdminLoginModal';
import { BlockNav, type WorkspaceLayoutMode } from './components/BlockNav';
import { DiagramPanel } from './components/DiagramPanel';
import { ContextoBlock } from './components/blocks/ContextoBlock';
import { SipocBlock } from './components/blocks/SipocBlock';
import { PasosBlock } from './components/blocks/PasosBlock';
import { ExcepcionesBlock } from './components/blocks/ExcepcionesBlock';
import { GestionBlock } from './components/blocks/GestionBlock';
import { ValidacionBlock } from './components/blocks/ValidacionBlock';
import type { DiagramImportPreset, DiagramImportRequest } from './components/DiagramImportModal';
import type { PasosCaptureMode } from './components/blocks/PasosBlock';
import type { SelectOption } from './components/InlineCreatableSelect';

// Modals are only downloaded the first time they are opened.
const MacroMapModal = lazy(() =>
  import('./components/MacroMapModal').then((m) => ({ default: m.MacroMapModal }))
);
const ExportModal = lazy(() => import('./components/ExportModal').then((m) => ({ default: m.ExportModal })));
const DiagramImportModal = lazy(() => import('./components/DiagramImportModal'));
const HistorialModal = lazy(() => import('./components/HistorialModal'));
const AccesosModal = lazy(() => import('./components/AccesosModal'));

const EMPTY_COMPLETION = {
  contexto: false,
  sipoc: false,
  pasos: false,
  excepciones: false,
  gestion: false,
  validacion: false,
};

function sameLinks(a: EnlaceProceso[], b: EnlaceProceso[]): boolean {
  return (
    a.length === b.length &&
    a.every((l, i) => {
      const o = b[i];
      return (
        l.id === o.id &&
        l.origen_paso_id === o.origen_paso_id &&
        l.destino_codigo === o.destino_codigo &&
        l.destino_nombre === o.destino_nombre &&
        l.destino_estado === o.destino_estado &&
        l.origen_codigo === o.origen_codigo &&
        l.origen_nombre === o.origen_nombre
      );
    })
  );
}

const CLAVE_NOMBRE = 'procesos-nombre';

/** Nombre que esta persona escribió en este navegador (no hay cuentas; solo se usa como autor de lo que crea). */
function leerNombreGuardado(): string {
  try {
    return localStorage.getItem(CLAVE_NOMBRE) ?? '';
  } catch {
    return '';
  }
}

function guardarNombre(nombre: string) {
  try {
    localStorage.setItem(CLAVE_NOMBRE, nombre);
  } catch {
    // Sin almacenamiento (modo privado): se vuelve a pedir la próxima vez.
  }
}

/** Copies the server-owned fields of a save response, keeping object identity when nothing changed. */
function mergeServerFields(curr: ProcesoCompleto | null, saved: ProcesoCompleto): ProcesoCompleto | null {
  if (!curr || curr.ficha.id !== saved.ficha.id) return curr;
  const f = curr.ficha;
  const s = saved.ficha;
  const fichaSame =
    f.revision === s.revision &&
    f.codigo === s.codigo &&
    f.prefijo === s.prefijo &&
    f.consecutivo === s.consecutivo &&
    f.codigo_congelado === s.codigo_congelado &&
    f.estado === s.estado &&
    f.entidad_nombre === s.entidad_nombre &&
    f.area_nombre === s.area_nombre;
  const outSame = sameLinks(curr.enlaces_salientes, saved.enlaces_salientes);
  const inSame = sameLinks(curr.enlaces_entrantes, saved.enlaces_entrantes);
  if (fichaSame && outSame && inSame) return curr;
  return {
    ...curr,
    ficha: fichaSame
      ? f
      : {
          ...f,
          codigo: s.codigo,
          revision: s.revision,
          prefijo: s.prefijo,
          consecutivo: s.consecutivo,
          codigo_congelado: s.codigo_congelado,
          estado: s.estado,
          entidad_nombre: s.entidad_nombre,
          area_nombre: s.area_nombre,
        },
    enlaces_salientes: outSame ? curr.enlaces_salientes : saved.enlaces_salientes,
    enlaces_entrantes: inSame ? curr.enlaces_entrantes : saved.enlaces_entrantes,
  };
}

/** True when the process uses a role/tool/funder the server will add to the catalogs on save. */
function hasNewCatalogNames(proc: ProcesoCompleto, cats: Catalogos): boolean {
  const norm = (s: string) => s.trim().toLowerCase();
  const known = (list: Array<{ nombre: string }>) => new Set(list.map((i) => norm(i.nombre)));
  const roles = known(cats.roles);
  const tools = known(cats.herramientas);
  const funders = known(cats.financiadores);
  const isNew = (name: string, set: Set<string>) => Boolean(name.trim()) && !set.has(norm(name));
  return (
    isNew(proc.ficha.dueno_rol, roles) ||
    isNew(proc.ficha.suplente_rol, roles) ||
    proc.pasos.some((p) => isNew(p.rol, roles) || (p.tipo === 'tarea' && isNew(p.herramienta, tools))) ||
    proc.excepciones.some((e) => isNew(e.rol_decide, roles)) ||
    isNew(proc.campos_gestion.financiador, funders)
  );
}

export interface AppProps {
  /** Quién es esta persona según el servidor: administrador o empleado con acceso aprobado. */
  sesion: { rol: 'admin' | 'usuario'; nombre: string };
  /** Pide volver a consultar la sesión (después de entrar o salir como administrador). */
  onSesionCambio: () => void;
}

export const App: React.FC<AppProps> = ({ sesion, onSesionCambio }) => {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('procesos-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [catalogos, setCatalogos] = useState<Catalogos>({
    entidades: [],
    areas: [],
    roles: [],
    herramientas: [],
    financiadores: [],
  });
  const [procesos, setProcesos] = useState<ProcesoResumen[]>([]);
  const [allEnlaces, setAllEnlaces] = useState<EnlaceProceso[]>([]);
  const [proceso, setProceso] = useState<ProcesoCompleto | null>(null);
  const [activeBlock, setActiveBlock] = useState<BlockKey>('contexto');
  const [focusedStepId, setFocusedStepId] = useState<string | null>(null);
  const [activeStepId, setActiveStepId] = useState<string | null>(null);
  const [forcedDiagramMode, setForcedDiagramMode] = useState<'single' | 'unified' | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error' | 'conflict'>('idle');
  const [layoutMode, setLayoutMode] = useState<WorkspaceLayoutMode>('split');
  const [macroMapOpen, setMacroMapOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [importPreset, setImportPreset] = useState<DiagramImportPreset | null>(null);
  const [pasosCaptureMode, setPasosCaptureMode] = useState<PasosCaptureMode>('manual');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  /** Versión que otra persona guardó mientras editábamos; mientras exista no se guarda nada. */
  const [conflicto, setConflicto] = useState<ProcesoCompleto | null>(null);
  const [resolviendoConflicto, setResolviendoConflicto] = useState(false);
  const conflictoRef = useRef(false);

  // --- Quién captura (sin cuentas) y administrador ---
  // Quien entró con aprobación usa el nombre que dio al pedir acceso; el administrador usa el que guarde en este navegador.
  const [nombreUsuario, setNombreUsuario] = useState(() => (sesion.rol === 'usuario' ? sesion.nombre : leerNombreGuardado()));
  const nombreRef = useRef(nombreUsuario);
  nombreRef.current = nombreUsuario;
  const [nombreModal, setNombreModal] = useState(false);
  const nombreResolverRef = useRef<((nombre: string | null) => void) | null>(null);
  const esAdmin = sesion.rol === 'admin';
  const [accesosOpen, setAccesosOpen] = useState(false);
  const [accesosPanel, setAccesosPanel] = useState<PanelAccesos | null>(null);
  const [adminLoginOpen, setAdminLoginOpen] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  /** Incremented on every local edit; a save only clears `dirty` if no edit happened meanwhile. */
  const editVersionRef = useRef(0);
  const inFlightSaveRef = useRef<Promise<boolean> | null>(null);
  const latestProcesoRef = useRef<ProcesoCompleto | null>(null);
  const catalogosRef = useRef(catalogos);
  catalogosRef.current = catalogos;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('procesos-theme', darkMode ? 'dark' : 'light');
    } catch {
      // Storage unavailable (private mode): theme just isn't remembered.
    }
  }, [darkMode]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3500);
  }, []);

  const refreshMetadata = useCallback(async () => {
    const [cats, list, links] = await Promise.all([
      api.getCatalogos(),
      api.listProcesos(),
      api.listEnlaces(),
    ]);
    setCatalogos(cats);
    setProcesos(list);
    setAllEnlaces(links);
    return { cats, list, links };
  }, []);

  const loadProceso = useCallback((loaded: ProcesoCompleto) => {
    setProceso(loaded);
    latestProcesoRef.current = loaded;
    dirtyRef.current = false;
    conflictoRef.current = false;
    setConflicto(null);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { list } = await refreshMetadata();
        if (list.length > 0) {
          loadProceso(await api.getProceso(list[0].id));
        } else {
          loadProceso(await api.createProceso({ creado_por: nombreRef.current }));
          await refreshMetadata();
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshMetadata, loadProceso]);

  // El administrador ve en vivo las solicitudes de acceso: se consultan cada pocos segundos.
  useEffect(() => {
    if (!esAdmin) return;
    let vigente = true;
    let previas = -1;
    const cargar = async () => {
      try {
        const panel = await api.adminAccesos();
        if (!vigente) return;
        setAccesosPanel(panel);
        if (previas >= 0 && panel.pendientes.length > previas) {
          const nuevos = panel.pendientes.length - previas;
          showToast(
            nuevos === 1
              ? `Solicitud de acceso: ${panel.pendientes[panel.pendientes.length - 1].nombre}`
              : `${nuevos} solicitudes de acceso nuevas`
          );
        }
        previas = panel.pendientes.length;
      } catch (err) {
        console.error(err);
      }
    };
    void cargar();
    const t = setInterval(cargar, 5000);
    return () => {
      vigente = false;
      clearInterval(t);
    };
  }, [esAdmin, showToast]);

  /** Devuelve el nombre de quien captura; si no lo hay, lo pide. `null` si la persona cancela. */
  const pedirNombre = useCallback((cambiar = false): Promise<string | null> => {
    if (nombreRef.current && !cambiar) return Promise.resolve(nombreRef.current);
    if (sesion.rol === 'usuario') return Promise.resolve(sesion.nombre);
    nombreResolverRef.current?.(null);
    return new Promise((resolve) => {
      nombreResolverRef.current = resolve;
      setNombreModal(true);
    });
  }, []);

  const cerrarNombre = useCallback((nombre: string | null) => {
    if (nombre) {
      guardarNombre(nombre);
      nombreRef.current = nombre;
      setNombreUsuario(nombre);
    }
    nombreResolverRef.current?.(nombre);
    nombreResolverRef.current = null;
    setNombreModal(false);
  }, []);

  /**
   * Saves the latest local version if it has unsaved edits. Saves never overlap:
   * a call made while another save is running waits for it and then saves what
   * is still pending. Resolves to false if the save failed.
   */
  const flushSave = useCallback(async (): Promise<boolean> => {
    while (inFlightSaveRef.current) await inFlightSaveRef.current;
    // Con un conflicto sin resolver no se guarda nada: la persona debe decidir qué versión conservar.
    if (conflictoRef.current) return false;
    const procToSave = latestProcesoRef.current;
    if (!procToSave || !dirtyRef.current) return true;

    const version = editVersionRef.current;
    setSaveStatus('saving');
    const run = (async () => {
      try {
        const saved = await api.saveProceso(procToSave.ficha.id, procToSave);
        setProceso((curr) => {
          const merged = mergeServerFields(curr, saved);
          if (merged && merged.ficha.id === procToSave.ficha.id) latestProcesoRef.current = merged;
          return merged;
        });
        if (editVersionRef.current === version) {
          dirtyRef.current = false;
          setSaveStatus('saved');
        }
        // Only refresh the metadata this save can have changed.
        const refreshes: Array<Promise<unknown>> = [api.listProcesos().then(setProcesos)];
        if (hasNewCatalogNames(procToSave, catalogosRef.current)) {
          refreshes.push(api.getCatalogos().then(setCatalogos));
        }
        if (
          !sameLinks(procToSave.enlaces_salientes, saved.enlaces_salientes) ||
          !sameLinks(procToSave.enlaces_entrantes, saved.enlaces_entrantes)
        ) {
          refreshes.push(api.listEnlaces().then(setAllEnlaces));
        }
        await Promise.all(refreshes);
        return true;
      } catch (err) {
        if (err instanceof ConflictoGuardadoError && err.actual.ficha.id === procToSave.ficha.id) {
          conflictoRef.current = true;
          setConflicto(err.actual);
          setSaveStatus('conflict');
          return false;
        }
        console.error(err);
        setSaveStatus('error');
        return false;
      }
    })();
    inFlightSaveRef.current = run;
    try {
      return await run;
    } finally {
      inFlightSaveRef.current = null;
    }
  }, []);

  /** Cancels the debounce timer and saves pending edits right away. */
  const flushPending = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    return flushSave();
  }, [flushSave]);

  /** Como flushPending, pero indica si se puede seguir: es false si el guardado chocó con otra persona. */
  const flushPendingSafe = useCallback(async (): Promise<boolean> => {
    await flushPending();
    return !conflictoRef.current;
  }, [flushPending]);

  const handleChangeProceso = useCallback(
    (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => {
      setProceso((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        latestProcesoRef.current = next;
        return next;
      });
      dirtyRef.current = true;
      editVersionRef.current += 1;
      if (conflictoRef.current) return;
      setSaveStatus('saving');
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void flushSave();
      }, 500);
    },
    [flushSave]
  );

  const handleSelectProceso = useCallback(
    async (id: string, openUnified = false) => {
      if (!(await flushPendingSafe())) return;
      loadProceso(await api.getProceso(id));
      setActiveStepId(null);
      setSaveStatus('idle');
      if (openUnified) {
        setForcedDiagramMode('unified');
        setLayoutMode('diagram');
      }
    },
    [flushPendingSafe, loadProceso]
  );

  const reloadCurrentProceso = useCallback(async () => {
    const current = latestProcesoRef.current;
    if (current) loadProceso(await api.getProceso(current.ficha.id));
  }, [loadProceso]);

  const handleNewProceso = useCallback(async () => {
    if (!(await flushPendingSafe())) return;
    const creador = await pedirNombre();
    if (!creador) return;
    const current = latestProcesoRef.current;
    const created = await api.createProceso({
      entidad_id: current?.ficha.entidad_id ?? null,
      area_id: current?.ficha.area_id ?? null,
      creado_por: creador,
    });
    await refreshMetadata();
    loadProceso(created);
    setActiveBlock('contexto');
    setActiveStepId(null);
    setLayoutMode((m) => (m === 'diagram' ? 'split' : m));
    showToast('Nuevo proceso creado');
  }, [flushPendingSafe, pedirNombre, refreshMetadata, loadProceso, showToast]);

  // --- Conflicto de guardado (otra persona guardó antes) ---
  const cargarVersionGuardada = useCallback(async () => {
    if (!conflicto) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    loadProceso(conflicto);
    setActiveStepId(null);
    setSaveStatus('idle');
    try {
      await refreshMetadata();
    } catch (err) {
      console.error(err);
    }
    showToast('Se cargó la versión que guardó la otra persona');
  }, [conflicto, loadProceso, refreshMetadata, showToast]);

  const sobrescribirConMisCambios = useCallback(async () => {
    const guardada = conflicto;
    const local = latestProcesoRef.current;
    if (!guardada || !local) return;
    setResolviendoConflicto(true);
    try {
      // Los pasos de la otra persona quedan en el Historial por si hay que recuperarlos.
      await api.guardarVersion(guardada.ficha.id, {
        origen: 'manual',
        descripcion: 'Versión de otra persona, antes de guardar los cambios propios encima',
      });
      // Se parte de la revisión vigente para que este guardado sí se acepte.
      const rebasada: ProcesoCompleto = { ...local, ficha: { ...local.ficha, revision: guardada.ficha.revision } };
      latestProcesoRef.current = rebasada;
      setProceso(rebasada);
      conflictoRef.current = false;
      setConflicto(null);
      dirtyRef.current = true;
      editVersionRef.current += 1;
      if (await flushSave()) showToast('Tus cambios se guardaron');
    } catch (err) {
      console.error(err);
      showToast('No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setResolviendoConflicto(false);
    }
  }, [conflicto, flushSave, showToast]);

  const confirmDeleteProceso = useCallback(async () => {
    const current = latestProcesoRef.current;
    if (!current) return;
    setDeleteConfirmOpen(false);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const teniaCambios = dirtyRef.current;
    dirtyRef.current = false;
    while (inFlightSaveRef.current) await inFlightSaveRef.current;
    try {
      const { nextProcesoId } = await api.deleteProceso(current.ficha.id);
      await refreshMetadata();
      loadProceso(await api.getProceso(nextProcesoId));
      setActiveStepId(null);
      showToast('Proceso eliminado');
    } catch (err) {
      // Lo más probable: la sesión de administrador venció. El proceso sigue intacto.
      console.error(err);
      dirtyRef.current = teniaCambios;
      showToast(err instanceof Error ? err.message : 'No se pudo eliminar el proceso.');
      onSesionCambio();
    }
  }, [refreshMetadata, loadProceso, showToast, onSesionCambio]);

  // --- Administrador ---
  const handleAdminClick = useCallback(async () => {
    if (esAdmin) {
      try {
        await api.salirAdmin();
      } catch (err) {
        console.error(err);
      }
      onSesionCambio();
    } else {
      setAdminLoginOpen(true);
    }
  }, [esAdmin, onSesionCambio]);

  const entrarComoAdmin = useCallback(
    async (contrasena: string) => {
      await api.entrarAdmin(contrasena); // si falla, el modal muestra el mensaje
      setAdminLoginOpen(false);
      onSesionCambio();
    },
    [onSesionCambio]
  );

  const cambiarNombre = useCallback(() => void pedirNombre(true), [pedirNombre]);

  // --- Inline catalog creators ---
  const handleCreateEntidad = useCallback(
    async (nombre: string, abbr?: string): Promise<SelectOption | null> => {
      const created = await api.createEntidad(nombre, abbr);
      await refreshMetadata();
      showToast(`Entidad "${created.nombre}" (${created.abreviatura}) agregada`);
      return { value: created.id, label: created.nombre, badge: created.abreviatura };
    },
    [refreshMetadata, showToast]
  );

  const handleCreateArea = useCallback(
    async (nombre: string, abbr?: string): Promise<SelectOption | null> => {
      const { area, abbrCollisionWith } = await api.createArea(nombre, abbr);
      await refreshMetadata();
      showToast(
        abbrCollisionWith
          ? `Área "${area.nombre}" (${area.abreviatura}) creada. Aviso: misma sigla que "${abbrCollisionWith}".`
          : `Área "${area.nombre}" (${area.abreviatura}) agregada`
      );
      return { value: area.id, label: area.nombre, badge: area.abreviatura };
    },
    [refreshMetadata, showToast]
  );

  const createCatalogItem = useCallback(
    async (tipo: 'rol' | 'herramienta' | 'financiador', nombre: string): Promise<SelectOption | null> => {
      const item = await api.createCatalogoItem(tipo, nombre);
      setCatalogos(await api.getCatalogos());
      return { value: item.nombre, label: item.nombre };
    },
    []
  );
  const handleCreateRol = useCallback((nombre: string) => createCatalogItem('rol', nombre), [createCatalogItem]);
  const handleCreateHerramienta = useCallback(
    (nombre: string) => createCatalogItem('herramienta', nombre),
    [createCatalogItem]
  );
  const handleCreateFinanciador = useCallback(
    (nombre: string) => createCatalogItem('financiador', nombre),
    [createCatalogItem]
  );

  // --- Cross-area link handlers ---
  const handleCreateEnlaceForCurrent = useCallback(
    async (input: {
      origen_paso_id: string | null;
      rama?: RamaEnlace;
      destino_proceso_id: string;
      tipo_enlace: TipoEnlace;
      nota?: string;
    }) => {
      const current = latestProcesoRef.current;
      if (!current) return;
      if (!(await flushPendingSafe())) return;
      await api.createEnlace({ origen_proceso_id: current.ficha.id, ...input });
      await reloadCurrentProceso();
      await refreshMetadata();
      showToast('Procesos enlazados correctamente');
    },
    [flushPendingSafe, reloadCurrentProceso, refreshMetadata, showToast]
  );

  const handleCreateDraftAndLink = useCallback(
    async (input: {
      origen_paso_id: string;
      rama: RamaEnlace;
      nombre: string;
      area_id: string | null;
      tipo_enlace: TipoEnlace;
      nota?: string;
    }) => {
      const current = latestProcesoRef.current;
      if (!current) return;
      if (!(await flushPendingSafe())) return;
      const creador = await pedirNombre();
      if (!creador) return;
      const draft = await api.createProceso({
        nombre: input.nombre,
        entidad_id: current.ficha.entidad_id,
        area_id: input.area_id,
        estado: 'borrador',
        withInitialStep: false,
        creado_por: creador,
      });
      await api.createEnlace({
        origen_proceso_id: current.ficha.id,
        origen_paso_id: input.origen_paso_id,
        rama: input.rama,
        destino_proceso_id: draft.ficha.id,
        tipo_enlace: input.tipo_enlace,
        nota: input.nota,
      });
      await reloadCurrentProceso();
      await refreshMetadata();
      showToast(`Borrador "${draft.ficha.codigo || draft.ficha.nombre}" creado y enlazado inline`);
    },
    [flushPendingSafe, pedirNombre, reloadCurrentProceso, refreshMetadata, showToast]
  );

  const handleCreateEnlaceGlobal = useCallback(
    async (input: {
      origen_proceso_id: string;
      origen_paso_id: string | null;
      destino_proceso_id: string;
      tipo_enlace: TipoEnlace;
      nota?: string;
    }) => {
      if (!(await flushPendingSafe())) return;
      await api.createEnlace(input);
      await refreshMetadata();
      await reloadCurrentProceso();
      showToast('Conexión creada en el mapa de red');
    },
    [flushPendingSafe, refreshMetadata, reloadCurrentProceso, showToast]
  );

  const handleDeleteEnlace = useCallback(
    async (id: string) => {
      if (!(await flushPendingSafe())) return;
      await api.deleteEnlace(id);
      await refreshMetadata();
      await reloadCurrentProceso();
      showToast('Enlace eliminado');
    },
    [flushPendingSafe, refreshMetadata, reloadCurrentProceso, showToast]
  );

  // --- Diagram import ---
  const handleImportDiagram = useCallback(
    async ({ modo, pasos, nombre, origen }: DiagramImportRequest) => {
      if (!latestProcesoRef.current) return;

      // Pending edits are saved first so the history snapshot (and the new steps) start from them.
      if (!(await flushPending())) throw new Error('No se pudieron guardar los cambios del proceso actual.');
      const current = latestProcesoRef.current;
      if (!current) return;

      if (modo === 'nuevo') {
        const creador = await pedirNombre();
        if (!creador) throw new Error('Escribe tu nombre para crear el proceso nuevo.');
        const created = await api.createProceso({
          nombre,
          entidad_id: current.ficha.entidad_id,
          area_id: current.ficha.area_id,
          withInitialStep: false,
          creado_por: creador,
        });
        const saved = await api.saveProceso(created.ficha.id, {
          ...created,
          pasos: pasos.map((p, i) => ({ ...p, orden: i + 1 })),
        });
        await refreshMetadata();
        loadProceso(saved);
        setActiveStepId(null);
        setSaveStatus('saved');
        showToast(`Proceso "${saved.ficha.codigo || saved.ficha.nombre}" creado con ${pasos.length} pasos importados`);
        return;
      }

      // Keep the current design in the history so this change can be undone.
      await api.guardarVersion(current.ficha.id, {
        origen: origen === 'ia' ? 'ia' : 'importacion',
        descripcion:
          origen === 'ia'
            ? `Antes de ${modo === 'agregar' ? 'agregar' : 'aplicar'} ${pasos.length} pasos generados con IA`
            : `Antes de ${modo === 'agregar' ? 'agregar' : 'importar'} ${pasos.length} pasos`,
      });

      const merged = modo === 'agregar' ? [...current.pasos, ...pasos] : pasos;
      const next: ProcesoCompleto = { ...current, pasos: merged.map((p, i) => ({ ...p, orden: i + 1 })) };
      latestProcesoRef.current = next;
      dirtyRef.current = true;
      editVersionRef.current += 1;
      setProceso(next);
      setActiveStepId(null);
      if (!(await flushSave())) throw new Error('No se pudo guardar el proceso con los pasos importados.');
      showToast(
        modo === 'agregar'
          ? `${pasos.length} pasos importados agregados al final`
          : `Pasos reemplazados por ${pasos.length} pasos importados`
      );
    },
    [flushPending, flushSave, pedirNombre, refreshMetadata, loadProceso, showToast]
  );

  // --- Stable callbacks for memoized children ---
  const toggleDark = useCallback(() => setDarkMode((d) => !d), []);
  const selectProceso = useCallback((id: string) => void handleSelectProceso(id), [handleSelectProceso]);
  const selectProcesoFromMap = useCallback(
    (id: string, openUnified?: boolean) => void handleSelectProceso(id, openUnified),
    [handleSelectProceso]
  );
  const newProceso = useCallback(() => void handleNewProceso(), [handleNewProceso]);
  const openMacroMap = useCallback(() => setMacroMapOpen(true), []);
  const closeMacroMap = useCallback(() => setMacroMapOpen(false), []);
  const openExport = useCallback(() => setExportOpen(true), []);
  const closeExport = useCallback(() => setExportOpen(false), []);
  const openHistory = useCallback(() => setHistoryOpen(true), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);
  const saveBeforeSnapshot = useCallback(() => flushPending(), [flushPending]);
  const handleRestoreVersion = useCallback(
    async (versionId: string) => {
      if (!(await flushPending())) throw new Error('No se pudieron guardar los cambios pendientes.');
      const current = latestProcesoRef.current;
      if (!current) return;
      const restored = await api.restaurarVersion(current.ficha.id, versionId);
      loadProceso(restored);
      setActiveStepId(null);
      setSaveStatus('saved');
      await refreshMetadata();
      showToast('Versión restaurada. El diseño anterior quedó guardado en el historial.');
    },
    [flushPending, loadProceso, refreshMetadata, showToast]
  );

  const openImport = useCallback(() => {
    setImportPreset(null);
    setImportOpen(true);
  }, []);
  const closeImport = useCallback(() => {
    setImportOpen(false);
    setImportPreset(null);
  }, []);
  /** AI-generated steps open in the import preview so they are reviewed before applying. */
  const reviewGeneratedSteps = useCallback((result: GenerarPasosResponse) => {
    setImportPreset({
      text: JSON.stringify(result.diagrama, null, 2),
      origen: 'ia',
      notas: result.supuestos,
      modelo: result.modelo,
    });
    setImportOpen(true);
  }, []);
  const confirmImport = useCallback(
    async (request: DiagramImportRequest) => {
      await handleImportDiagram(request);
      // Show the resulting steps for manual fine-tuning.
      setPasosCaptureMode('manual');
    },
    [handleImportDiagram]
  );
  const openDeleteConfirm = useCallback(() => setDeleteConfirmOpen(true), []);
  const clearFocus = useCallback(() => setFocusedStepId(null), []);
  const clearForcedDiagramMode = useCallback(() => setForcedDiagramMode(null), []);
  const jumpToIssue = useCallback((block: BlockKey, stepId?: string) => {
    setActiveBlock(block);
    if (stepId) {
      setFocusedStepId(stepId);
      setActiveStepId(stepId);
    }
  }, []);
  const clickDiagramStep = useCallback((stepId: string) => {
    setActiveBlock('pasos');
    setFocusedStepId(stepId);
    setActiveStepId(stepId);
    setLayoutMode((m) => (m === 'diagram' ? 'split' : m));
  }, []);

  const roleOptions: SelectOption[] = useMemo(() => {
    const seen = new Set<string>();
    const result: SelectOption[] = [];
    const addRole = (name: string, sublabel?: string) => {
      const clean = name.trim();
      if (!clean || seen.has(clean.toLowerCase())) return;
      seen.add(clean.toLowerCase());
      result.push({ value: clean, label: clean, sublabel });
    };

    if (proceso) {
      addRole(proceso.ficha.dueno_rol, 'Dueño de este proceso');
      addRole(proceso.ficha.suplente_rol, 'Suplente de este proceso');
      for (const p of proceso.pasos) addRole(p.rol, 'Usado en este proceso');
    }
    for (const r of catalogos.roles) addRole(r.nombre);
    return result;
  }, [proceso, catalogos.roles]);

  const toolOptions: SelectOption[] = useMemo(
    () => catalogos.herramientas.map((h) => ({ value: h.nombre, label: h.nombre })),
    [catalogos.herramientas]
  );

  // Validation walks the step graph: run it at low priority so typing stays fluid.
  const deferredProceso = useDeferredValue(proceso);

  const issues = useMemo(
    () => (deferredProceso ? validateProceso(deferredProceso, procesos) : []),
    [deferredProceso, procesos]
  );

  const completion = useMemo(
    () => (deferredProceso ? computeBlockCompletion(deferredProceso) : EMPTY_COMPLETION),
    [deferredProceso]
  );

  const issueCountByBlock = useMemo(() => {
    const counts: Partial<Record<BlockKey, number>> = {};
    for (const issue of issues) {
      if (issue.severity === 'error' || issue.severity === 'warning') {
        counts[issue.block] = (counts[issue.block] ?? 0) + 1;
      }
    }
    return counts;
  }, [issues]);

  if (loading || !proceso) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Cargando levantamiento de procesos...
      </div>
    );
  }

  const activeIdx = BLOCK_DEFINITIONS.findIndex((b) => b.key === activeBlock);
  const prevBlock = activeIdx > 0 ? BLOCK_DEFINITIONS[activeIdx - 1] : null;
  const nextBlock =
    activeIdx < BLOCK_DEFINITIONS.length - 1 ? BLOCK_DEFINITIONS[activeIdx + 1] : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <TopBar
        proceso={proceso}
        procesos={procesos}
        totalEnlaces={allEnlaces.length}
        saveStatus={saveStatus}
        darkMode={darkMode}
        esAdmin={esAdmin}
        nombreUsuario={nombreUsuario}
        nombreEditable={sesion.rol === 'admin'}
        pendientesAcceso={accesosPanel?.pendientes.length ?? 0}
        onAbrirAccesos={() => setAccesosOpen(true)}
        onAdminClick={() => void handleAdminClick()}
        onCambiarNombre={cambiarNombre}
        onToggleDark={toggleDark}
        onSelectProceso={selectProceso}
        onNewProceso={newProceso}
        onOpenMacroMap={openMacroMap}
        onOpenExport={openExport}
        onDeleteProceso={openDeleteConfirm}
      />

      <main className="flex-1 max-w-[1680px] w-full mx-auto px-4 py-3.5 space-y-3.5">
        {/* Sample process notice */}
        {proceso.ficha.es_ejemplo && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300/70 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>Proceso de muestra:</strong> Explora el formato, edítalo o crea uno nuevo con <strong>+ Nuevo</strong>.
              </span>
            </div>
          </div>
        )}

        {/* Draft notice */}
        {proceso.ficha.estado === 'borrador' && !proceso.ficha.es_ejemplo && (
          <div className="flex items-center gap-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 px-3.5 py-2 text-xs text-indigo-900 dark:text-indigo-200">
            <AlertTriangle className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>
              <strong>Proceso en borrador:</strong> Aún no tiene pasos capturados. Completa sus bloques durante la junta con el área correspondiente, o importa un diagrama desde el panel <strong>Diagrama en vivo</strong>.
            </span>
          </div>
        )}

        {/* Progress + View Mode + 6-Block Stepper */}
        <BlockNav
          activeBlock={activeBlock}
          onSelect={setActiveBlock}
          completion={completion}
          issueCountByBlock={issueCountByBlock}
          layoutMode={layoutMode}
          onChangeLayoutMode={setLayoutMode}
        />

        {/* Main Workspace */}
        <div
          className={`grid gap-4 items-start ${
            layoutMode === 'split' ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'
          }`}
        >
          {/* Capture Panel */}
          {layoutMode !== 'diagram' && (
            <section
              className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs p-4 sm:p-5 space-y-4 ${
                layoutMode === 'split' ? 'xl:col-span-6' : 'max-w-4xl mx-auto w-full'
              }`}
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <div>
                  <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {BLOCK_DEFINITIONS[activeIdx].index}. {BLOCK_DEFINITIONS[activeIdx].title}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {BLOCK_DEFINITIONS[activeIdx].description}
                  </p>
                </div>
              </div>

              {activeBlock === 'contexto' && (
                <ContextoBlock
                  proceso={proceso}
                  catalogos={catalogos}
                  roleOptions={roleOptions}
                  onChange={handleChangeProceso}
                  onCreateEntidad={handleCreateEntidad}
                  onCreateArea={handleCreateArea}
                  onCreateRol={handleCreateRol}
                />
              )}

              {activeBlock === 'sipoc' && (
                <SipocBlock
                  proceso={proceso}
                  procesos={procesos}
                  onChange={handleChangeProceso}
                  onCreateEnlace={handleCreateEnlaceForCurrent}
                  onDeleteEnlace={handleDeleteEnlace}
                  onNavigateProceso={selectProceso}
                />
              )}

              {activeBlock === 'pasos' && (
                <PasosBlock
                  proceso={proceso}
                  procesos={procesos}
                  catalogos={catalogos}
                  roleOptions={roleOptions}
                  toolOptions={toolOptions}
                  focusedStepId={focusedStepId}
                  activeStepId={activeStepId}
                  onActiveStepChange={setActiveStepId}
                  onClearFocus={clearFocus}
                  onChange={handleChangeProceso}
                  onCreateRol={handleCreateRol}
                  onCreateHerramienta={handleCreateHerramienta}
                  onCreateArea={handleCreateArea}
                  onCreateDraftAndLink={handleCreateDraftAndLink}
                  onCreateEnlace={handleCreateEnlaceForCurrent}
                  onDeleteEnlace={handleDeleteEnlace}
                  onNavigateProceso={selectProceso}
                  captureMode={pasosCaptureMode}
                  onCaptureModeChange={setPasosCaptureMode}
                  onGeneratedSteps={reviewGeneratedSteps}
                />
              )}

              {activeBlock === 'excepciones' && (
                <ExcepcionesBlock
                  proceso={proceso}
                  roleOptions={roleOptions}
                  onChange={handleChangeProceso}
                  onCreateRol={handleCreateRol}
                />
              )}

              {activeBlock === 'gestion' && (
                <GestionBlock
                  proceso={proceso}
                  catalogos={catalogos}
                  onChange={handleChangeProceso}
                  onCreateEntidad={handleCreateEntidad}
                  onCreateFinanciador={handleCreateFinanciador}
                />
              )}

              {activeBlock === 'validacion' && (
                <ValidacionBlock
                  proceso={proceso}
                  issues={issues}
                  onChange={handleChangeProceso}
                  onJumpToIssue={jumpToIssue}
                />
              )}

              {/* Block footer navigation */}
              <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                {prevBlock ? (
                  <button
                    type="button"
                    onClick={() => setActiveBlock(prevBlock.key)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    {prevBlock.index}. {prevBlock.shortTitle}
                  </button>
                ) : (
                  <span />
                )}

                {nextBlock && (
                  <button
                    type="button"
                    onClick={() => setActiveBlock(nextBlock.key)}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white px-3.5 py-1.5 text-xs font-semibold"
                  >
                    {nextBlock.index}. {nextBlock.shortTitle}
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Live Diagram Panel */}
          {layoutMode !== 'capture' && (
            <aside className={layoutMode === 'split' ? 'xl:col-span-6 xl:sticky xl:top-16' : 'w-full'}>
              <DiagramPanel
                proceso={proceso}
                darkMode={darkMode}
                activeStepId={activeStepId}
                forcedViewMode={forcedDiagramMode}
                onClearForcedViewMode={clearForcedDiagramMode}
                onClickStep={clickDiagramStep}
                onNavigateProceso={selectProceso}
                onOpenImport={openImport}
                onOpenHistory={openHistory}
              />
            </aside>
          )}
        </div>
      </main>

      <Suspense fallback={null}>
        {accesosOpen && esAdmin && (
          <AccesosModal panel={accesosPanel} onPanel={setAccesosPanel} onCerrar={() => setAccesosOpen(false)} />
        )}
        {macroMapOpen && (
          <MacroMapModal
            open
            onClose={closeMacroMap}
            procesos={procesos}
            enlaces={allEnlaces}
            catalogos={catalogos}
            currentProcesoId={proceso.ficha.id}
            onSelectProceso={selectProcesoFromMap}
            onCreateEnlace={handleCreateEnlaceGlobal}
            onDeleteEnlace={handleDeleteEnlace}
          />
        )}

        {exportOpen && <ExportModal open onClose={closeExport} catalogos={catalogos} procesos={procesos} />}

        {importOpen && (
          <DiagramImportModal
            proceso={proceso}
            darkMode={darkMode}
            onClose={closeImport}
            onConfirm={confirmImport}
            preset={importPreset}
          />
        )}

        {historyOpen && (
          <HistorialModal
            proceso={proceso}
            darkMode={darkMode}
            onClose={closeHistory}
            onRestore={handleRestoreVersion}
            onBeforeSnapshot={saveBeforeSnapshot}
          />
        )}
      </Suspense>

      {/* In-app Delete Confirmation Modal (Rule 6.4) */}
      {nombreModal && (
        <NombreModal inicial={nombreUsuario} onGuardar={(n) => cerrarNombre(n)} onCancelar={() => cerrarNombre(null)} />
      )}

      {adminLoginOpen && <AdminLoginModal onEntrar={entrarComoAdmin} onCerrar={() => setAdminLoginOpen(false)} />}

      {conflicto && proceso && (
        <ConflictoModal
          local={proceso}
          guardada={conflicto}
          ocupado={resolviendoConflicto}
          onCargarGuardada={() => void cargarVersionGuardada()}
          onSobrescribir={() => void sobrescribirConMisCambios()}
        />
      )}

      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <Trash2 className="w-4 h-4" />
                <h2 className="text-sm font-bold">Eliminar proceso</h2>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm">
              <p className="text-slate-600 dark:text-slate-300">
                ¿Confirmas que deseas eliminar definitivamente este proceso?
              </p>
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2.5">
                <div className="font-mono text-xs font-bold text-red-700 dark:text-red-300">
                  {proceso.ficha.codigo || 'Sin código'}
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {proceso.ficha.nombre || 'Proceso sin nombre'}
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Se borrarán su ficha, SIPOC, pasos, excepciones y enlaces. Esta acción no se puede deshacer.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 px-5 py-3 bg-slate-50 dark:bg-slate-900/60">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmDeleteProceso()}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 text-xs font-semibold"
              >
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white px-4 py-2.5 text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
};
