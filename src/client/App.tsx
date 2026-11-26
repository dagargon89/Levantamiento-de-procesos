import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Sparkles, Trash2, X } from 'lucide-react';
import {
  BLOCK_DEFINITIONS,
  type BlockKey,
  type Catalogos,
  type EnlaceProceso,
  type ProcesoCompleto,
  type ProcesoResumen,
  type RamaEnlace,
  type TipoEnlace,
} from '@shared/types';
import { computeBlockCompletion, validateProceso } from '@shared/validation';
import { api } from './api';
import { TopBar } from './components/TopBar';
import { BlockNav, type WorkspaceLayoutMode } from './components/BlockNav';
import { DiagramPanel } from './components/DiagramPanel';
import { ContextoBlock } from './components/blocks/ContextoBlock';
import { SipocBlock } from './components/blocks/SipocBlock';
import { PasosBlock } from './components/blocks/PasosBlock';
import { ExcepcionesBlock } from './components/blocks/ExcepcionesBlock';
import { GestionBlock } from './components/blocks/GestionBlock';
import { ValidacionBlock } from './components/blocks/ValidacionBlock';
import { MacroMapModal } from './components/MacroMapModal';
import { ExportModal } from './components/ExportModal';
import type { SelectOption } from './components/InlineCreatableSelect';

export const App: React.FC = () => {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('procesos-theme') === 'dark';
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
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [layoutMode, setLayoutMode] = useState<WorkspaceLayoutMode>('split');
  const [macroMapOpen, setMacroMapOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const latestProcesoRef = useRef<ProcesoCompleto | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('procesos-theme', darkMode ? 'dark' : 'light');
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

  useEffect(() => {
    (async () => {
      try {
        const { list } = await refreshMetadata();
        if (list.length > 0) {
          const first = await api.getProceso(list[0].id);
          setProceso(first);
          latestProcesoRef.current = first;
        } else {
          const created = await api.createProceso();
          setProceso(created);
          latestProcesoRef.current = created;
          await refreshMetadata();
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshMetadata]);

  const flushSave = useCallback(
    async (procToSave: ProcesoCompleto) => {
      setSaveStatus('saving');
      try {
        const saved = await api.saveProceso(procToSave.ficha.id, procToSave);
        setProceso((curr) => {
          if (!curr || curr.ficha.id !== saved.ficha.id) return curr;
          return {
            ...curr,
            ficha: {
              ...curr.ficha,
              codigo: saved.ficha.codigo,
              prefijo: saved.ficha.prefijo,
              consecutivo: saved.ficha.consecutivo,
              codigo_congelado: saved.ficha.codigo_congelado,
              estado: saved.ficha.estado,
              entidad_nombre: saved.ficha.entidad_nombre,
              area_nombre: saved.ficha.area_nombre,
            },
            enlaces_salientes: saved.enlaces_salientes,
            enlaces_entrantes: saved.enlaces_entrantes,
          };
        });
        dirtyRef.current = false;
        setSaveStatus('saved');
        await refreshMetadata();
      } catch (err) {
        console.error(err);
        setSaveStatus('error');
      }
    },
    [refreshMetadata]
  );

  const handleChangeProceso = useCallback(
    (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => {
      setProceso((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        latestProcesoRef.current = next;
        dirtyRef.current = true;
        setSaveStatus('saving');
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
          if (latestProcesoRef.current) {
            void flushSave(latestProcesoRef.current);
          }
        }, 500);
        return next;
      });
    },
    [flushSave]
  );

  const handleSelectProceso = useCallback(
    async (id: string, openUnified = false) => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (dirtyRef.current && latestProcesoRef.current) {
        await flushSave(latestProcesoRef.current);
      }
      const loaded = await api.getProceso(id);
      setProceso(loaded);
      latestProcesoRef.current = loaded;
      setActiveStepId(null);
      setSaveStatus('idle');
      if (openUnified) {
        setForcedDiagramMode('unified');
        setLayoutMode('diagram');
      }
    },
    [flushSave]
  );

  const handleNewProceso = async () => {
    if (dirtyRef.current && latestProcesoRef.current) {
      await flushSave(latestProcesoRef.current);
    }
    const created = await api.createProceso({
      entidad_id: proceso?.ficha.entidad_id ?? null,
      area_id: proceso?.ficha.area_id ?? null,
    });
    await refreshMetadata();
    setProceso(created);
    latestProcesoRef.current = created;
    setActiveBlock('contexto');
    setActiveStepId(null);
    if (layoutMode === 'diagram') setLayoutMode('split');
    showToast('Nuevo proceso creado');
  };

  const confirmDeleteProceso = async () => {
    if (!proceso) return;
    setDeleteConfirmOpen(false);
    const { nextProcesoId } = await api.deleteProceso(proceso.ficha.id);
    await refreshMetadata();
    const next = await api.getProceso(nextProcesoId);
    setProceso(next);
    latestProcesoRef.current = next;
    setActiveStepId(null);
    showToast('Proceso eliminado');
  };

  // --- Inline catalog creators ---
  const handleCreateEntidad = async (
    nombre: string,
    abbr?: string
  ): Promise<SelectOption | null> => {
    const created = await api.createEntidad(nombre, abbr);
    await refreshMetadata();
    showToast(`Entidad "${created.nombre}" (${created.abreviatura}) agregada`);
    return { value: created.id, label: created.nombre, badge: created.abreviatura };
  };

  const handleCreateArea = async (nombre: string, abbr?: string): Promise<SelectOption | null> => {
    const { area, abbrCollisionWith } = await api.createArea(nombre, abbr);
    await refreshMetadata();
    showToast(
      abbrCollisionWith
        ? `Área "${area.nombre}" (${area.abreviatura}) creada. Aviso: misma sigla que "${abbrCollisionWith}".`
        : `Área "${area.nombre}" (${area.abreviatura}) agregada`
    );
    return { value: area.id, label: area.nombre, badge: area.abreviatura };
  };

  const handleCreateRol = async (nombre: string): Promise<SelectOption | null> => {
    const item = await api.createCatalogoItem('rol', nombre);
    await refreshMetadata();
    return { value: item.nombre, label: item.nombre };
  };

  const handleCreateHerramienta = async (nombre: string): Promise<SelectOption | null> => {
    const item = await api.createCatalogoItem('herramienta', nombre);
    await refreshMetadata();
    return { value: item.nombre, label: item.nombre };
  };

  const handleCreateFinanciador = async (nombre: string): Promise<SelectOption | null> => {
    const item = await api.createCatalogoItem('financiador', nombre);
    await refreshMetadata();
    return { value: item.nombre, label: item.nombre };
  };

  // --- Cross-area link handlers ---
  const handleCreateEnlaceForCurrent = async (input: {
    origen_paso_id: string | null;
    rama?: RamaEnlace;
    destino_proceso_id: string;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) => {
    if (!proceso) return;
    if (dirtyRef.current && latestProcesoRef.current) {
      await flushSave(latestProcesoRef.current);
    }
    await api.createEnlace({
      origen_proceso_id: proceso.ficha.id,
      ...input,
    });
    const refreshed = await api.getProceso(proceso.ficha.id);
    setProceso(refreshed);
    latestProcesoRef.current = refreshed;
    await refreshMetadata();
    showToast('Procesos enlazados correctamente');
  };

  const handleCreateDraftAndLink = async (input: {
    origen_paso_id: string;
    rama: RamaEnlace;
    nombre: string;
    area_id: string | null;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) => {
    if (!proceso) return;
    if (dirtyRef.current && latestProcesoRef.current) {
      await flushSave(latestProcesoRef.current);
    }
    const draft = await api.createProceso({
      nombre: input.nombre,
      entidad_id: proceso.ficha.entidad_id,
      area_id: input.area_id,
      estado: 'borrador',
      withInitialStep: false,
    });
    await api.createEnlace({
      origen_proceso_id: proceso.ficha.id,
      origen_paso_id: input.origen_paso_id,
      rama: input.rama,
      destino_proceso_id: draft.ficha.id,
      tipo_enlace: input.tipo_enlace,
      nota: input.nota,
    });
    const refreshed = await api.getProceso(proceso.ficha.id);
    setProceso(refreshed);
    latestProcesoRef.current = refreshed;
    await refreshMetadata();
    showToast(
      `Borrador "${draft.ficha.codigo || draft.ficha.nombre}" creado y enlazado inline`
    );
  };

  const handleCreateEnlaceGlobal = async (input: {
    origen_proceso_id: string;
    origen_paso_id: string | null;
    destino_proceso_id: string;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) => {
    await api.createEnlace(input);
    await refreshMetadata();
    if (proceso) {
      const refreshed = await api.getProceso(proceso.ficha.id);
      setProceso(refreshed);
      latestProcesoRef.current = refreshed;
    }
    showToast('Conexión creada en el mapa de red');
  };

  const handleDeleteEnlace = async (id: string) => {
    await api.deleteEnlace(id);
    await refreshMetadata();
    if (proceso) {
      const refreshed = await api.getProceso(proceso.ficha.id);
      setProceso(refreshed);
      latestProcesoRef.current = refreshed;
    }
    showToast('Enlace eliminado');
  };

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

  const issues = useMemo(
    () => (proceso ? validateProceso(proceso, procesos) : []),
    [proceso, procesos]
  );

  const completion = useMemo(
    () =>
      proceso
        ? computeBlockCompletion(proceso)
        : {
            contexto: false,
            sipoc: false,
            pasos: false,
            excepciones: false,
            gestion: false,
            validacion: false,
          },
    [proceso]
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
        onToggleDark={() => setDarkMode((d) => !d)}
        onSelectProceso={(id) => void handleSelectProceso(id)}
        onNewProceso={() => void handleNewProceso()}
        onOpenMacroMap={() => setMacroMapOpen(true)}
        onOpenExport={() => setExportOpen(true)}
        onDeleteProceso={() => setDeleteConfirmOpen(true)}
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
              <strong>Proceso en borrador:</strong> Aún no tiene pasos capturados. Completa sus bloques durante la junta con el área correspondiente.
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
                  onNavigateProceso={(id) => void handleSelectProceso(id)}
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
                  onClearFocus={() => setFocusedStepId(null)}
                  onChange={handleChangeProceso}
                  onCreateRol={handleCreateRol}
                  onCreateHerramienta={handleCreateHerramienta}
                  onCreateArea={handleCreateArea}
                  onCreateDraftAndLink={handleCreateDraftAndLink}
                  onCreateEnlace={handleCreateEnlaceForCurrent}
                  onDeleteEnlace={handleDeleteEnlace}
                  onNavigateProceso={(id) => void handleSelectProceso(id)}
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
                  onJumpToIssue={(block, stepId) => {
                    setActiveBlock(block);
                    if (stepId) {
                      setFocusedStepId(stepId);
                      setActiveStepId(stepId);
                    }
                  }}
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
                onClearForcedViewMode={() => setForcedDiagramMode(null)}
                onClickStep={(stepId) => {
                  setActiveBlock('pasos');
                  setFocusedStepId(stepId);
                  setActiveStepId(stepId);
                  if (layoutMode === 'diagram') setLayoutMode('split');
                }}
                onNavigateProceso={(id) => void handleSelectProceso(id)}
              />
            </aside>
          )}
        </div>
      </main>

      <MacroMapModal
        open={macroMapOpen}
        onClose={() => setMacroMapOpen(false)}
        procesos={procesos}
        enlaces={allEnlaces}
        catalogos={catalogos}
        currentProcesoId={proceso.ficha.id}
        onSelectProceso={(id, openUnified) => void handleSelectProceso(id, openUnified)}
        onCreateEnlace={handleCreateEnlaceGlobal}
        onDeleteEnlace={handleDeleteEnlace}
      />

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        catalogos={catalogos}
        procesos={procesos}
      />

      {/* In-app Delete Confirmation Modal (Rule 6.4) */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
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
