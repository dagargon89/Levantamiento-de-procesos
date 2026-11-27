import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ChevronDown,
  Download,
  History,
  Layers,
  Maximize,
  Upload,
  Workflow,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { EnlaceProceso, ProcesoCompleto } from '@shared/types';
import {
  computeSingleDiagramLayout,
  computeUnifiedDiagramLayout,
  DIAGRAM_METRICS,
  renderExportSvgString,
} from '@shared/diagram';
import { exportDiagramJson, exportDiagramMermaid } from '@shared/diagramImport';
import { slugifyFilename } from '@shared/coding';
import { api, downloadPng2xFile, downloadSvgFile, triggerBlobDownload } from '../api';
import { DiagramSvg } from './DiagramSvg';

interface DiagramPanelProps {
  proceso: ProcesoCompleto;
  darkMode: boolean;
  activeStepId: string | null;
  forcedViewMode?: 'single' | 'unified' | null;
  onClearForcedViewMode?: () => void;
  onClickStep: (stepId: string) => void;
  onNavigateProceso: (id: string) => void;
  onOpenImport: () => void;
  onOpenHistory: () => void;
}

const linkSignature = (links: EnlaceProceso[]) => links.map((l) => `${l.id}:${l.destino_proceso_id}`).join('|');

export const DiagramPanel = memo(function DiagramPanel({
  proceso,
  darkMode,
  activeStepId,
  forcedViewMode,
  onClearForcedViewMode,
  onClickStep,
  onNavigateProceso,
  onOpenImport,
  onOpenHistory,
}: DiagramPanelProps) {
  const [viewMode, setViewMode] = useState<'single' | 'unified'>('single');
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [manualScale, setManualScale] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(640);
  const canvasRef = useRef<HTMLDivElement>(null);
  const downloadMenuRef = useRef<HTMLDetailsElement>(null);

  const [chainData, setChainData] = useState<{
    rootId: string;
    processes: ProcesoCompleto[];
    links: EnlaceProceso[];
  } | null>(null);
  const [loadingChain, setLoadingChain] = useState(false);

  // Layout work runs at low priority so typing in the capture blocks stays fluid.
  const deferred = useDeferredValue(proceso);
  const { pasos, enlaces_salientes, enlaces_entrantes } = deferred;
  const fichaId = deferred.ficha.id;
  const fichaCodigo = deferred.ficha.codigo;

  const hasConnections = proceso.enlaces_salientes.length > 0 || proceso.enlaces_entrantes.length > 0;
  const chainSignature = `${linkSignature(proceso.enlaces_salientes)}#${linkSignature(proceso.enlaces_entrantes)}`;

  useEffect(() => {
    if (forcedViewMode) {
      setViewMode(forcedViewMode);
      onClearForcedViewMode?.();
    }
  }, [forcedViewMode, onClearForcedViewMode]);

  useEffect(() => {
    if (!hasConnections && viewMode === 'unified') {
      setViewMode('single');
    }
  }, [hasConnections, viewMode]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(Math.max(320, entry.contentRect.width - 24));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The chain only changes when links change; edits to the current process are
  // patched in locally below, so typing never triggers a refetch.
  useEffect(() => {
    if (viewMode !== 'unified') return;
    const controller = new AbortController();
    const rootId = proceso.ficha.id;
    setLoadingChain(true);
    api
      .getCadena(rootId, controller.signal)
      .then((data) => setChainData({ rootId, ...data }))
      .catch((err: unknown) => {
        if ((err as Error).name !== 'AbortError') console.error(err);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingChain(false);
      });
    return () => controller.abort();
  }, [viewMode, proceso.ficha.id, chainSignature]);

  const singleLayout = useMemo(
    () => computeSingleDiagramLayout(deferred),
    // Only the fields the layout reads: editing Contexto/SIPOC does not recompute it.
    [pasos, enlaces_salientes, enlaces_entrantes, fichaId, fichaCodigo]
  );

  const unifiedChain = useMemo(() => {
    if (!chainData || chainData.rootId !== fichaId) return null;
    return {
      processes: chainData.processes.map((p) => (p.ficha.id === fichaId ? deferred : p)),
      links: chainData.links,
    };
  }, [chainData, deferred, fichaId]);

  const layout = useMemo(() => {
    if (viewMode === 'unified' && unifiedChain && unifiedChain.processes.length > 1) {
      return computeUnifiedDiagramLayout(unifiedChain.processes, unifiedChain.links);
    }
    return singleLayout;
  }, [viewMode, unifiedChain, singleLayout]);

  const effectiveScale = useMemo(() => {
    if (zoomMode === 'fit') {
      const fit = containerWidth / Math.max(layout.width, 1);
      return Math.min(1.05, Math.max(0.42, fit));
    }
    return manualScale;
  }, [zoomMode, containerWidth, layout.width, manualScale]);

  const processBaseName = proceso.ficha.codigo || slugifyFilename(proceso.ficha.nombre);
  const baseFileName = viewMode === 'unified' ? `${processBaseName}-unido` : processBaseName;

  const exportTitle =
    viewMode === 'unified' && unifiedChain
      ? `Cadena unida: ${unifiedChain.processes.map((p) => p.ficha.codigo || p.ficha.nombre).join(' → ')}`
      : undefined;

  const closeDownloadMenu = () => downloadMenuRef.current?.removeAttribute('open');

  const handleDownloadSvg = () => {
    closeDownloadMenu();
    downloadSvgFile(renderExportSvgString(layout, proceso, exportTitle), baseFileName);
  };

  const handleDownloadPng = async () => {
    closeDownloadMenu();
    const svg = renderExportSvgString(layout, proceso, exportTitle);
    await downloadPng2xFile(svg, Math.max(layout.width, 640), layout.height + DIAGRAM_METRICS.HEADER_HEIGHT, baseFileName);
  };

  const handleDownloadJson = () => {
    closeDownloadMenu();
    const json = JSON.stringify(exportDiagramJson(proceso), null, 2);
    triggerBlobDownload(new Blob([json], { type: 'application/json;charset=utf-8' }), `${processBaseName}-diagrama.json`);
  };

  const handleDownloadMermaid = () => {
    closeDownloadMenu();
    triggerBlobDownload(
      new Blob([exportDiagramMermaid(proceso)], { type: 'text/plain;charset=utf-8' }),
      `${processBaseName}-diagrama.mmd`
    );
  };

  const handleStepClick = useCallback((stepId: string) => onClickStep(stepId), [onClickStep]);

  const menuItemClass =
    'block w-full text-left rounded-md px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700';
  const toolbarButtonClass =
    'inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col overflow-hidden">
      {/* Crisp Single-Row Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3.5 py-2 bg-slate-50/80 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Workflow className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            Diagrama en vivo
          </h2>

          {hasConnections && (
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  viewMode === 'single'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Actual
              </button>
              <button
                type="button"
                onClick={() => setViewMode('unified')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  viewMode === 'unified'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3 h-3" />
                Unido
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Zoom & Auto-Fit Controls */}
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setZoomMode('manual');
                setManualScale(Math.max(0.4, +(effectiveScale - 0.15).toFixed(2)));
              }}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
              title="Alejar"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoomMode('fit')}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold transition-colors ${
                zoomMode === 'fit'
                  ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
              title="Ajustar todo el diagrama al ancho visible"
            >
              <Maximize className="w-3 h-3" />
              {zoomMode === 'fit' ? 'Ajustar' : `${Math.round(effectiveScale * 100)}%`}
            </button>
            <button
              type="button"
              onClick={() => {
                setZoomMode('manual');
                setManualScale(Math.min(1.6, +(effectiveScale + 0.15).toFixed(2)));
              }}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
              title="Acercar"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenImport}
            className={toolbarButtonClass}
            title="Importar pasos desde un JSON o un diagrama Mermaid"
          >
            <Upload className="w-3 h-3" /> Importar
          </button>

          <button
            type="button"
            onClick={onOpenHistory}
            className={toolbarButtonClass}
            title="Ver versiones anteriores del diagrama y restaurarlas"
          >
            <History className="w-3 h-3" /> Historial
          </button>

          <details ref={downloadMenuRef} className="relative">
            <summary className={`${toolbarButtonClass} list-none [&::-webkit-details-marker]:hidden`}>
              <Download className="w-3 h-3" /> Descargar <ChevronDown className="w-3 h-3" />
            </summary>
            <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1 shadow-lg">
              <button type="button" className={menuItemClass} onClick={handleDownloadSvg}>
                SVG vectorial <span className="text-slate-400">(tema claro)</span>
              </button>
              <button type="button" className={menuItemClass} onClick={() => void handleDownloadPng()}>
                PNG 2x <span className="text-slate-400">(tema claro)</span>
              </button>
              <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
              <button type="button" className={menuItemClass} onClick={handleDownloadJson}>
                JSON <span className="text-slate-400">(reimportable)</span>
              </button>
              <button type="button" className={menuItemClass} onClick={handleDownloadMermaid}>
                Mermaid .mmd <span className="text-slate-400">(reimportable)</span>
              </button>
            </div>
          </details>
        </div>
      </div>

      {/* Incoming links banner */}
      {viewMode === 'single' && proceso.enlaces_entrantes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/30 px-3.5 py-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-300">
            <ArrowDownLeft className="w-3.5 h-3.5" /> Recibe flujo de:
          </span>
          {proceso.enlaces_entrantes.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => onNavigateProceso(l.origen_proceso_id)}
              className="rounded-full bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
            >
              {l.origen_codigo || 'Borrador'} · {l.origen_nombre} ({l.origen_area_nombre || 'Sin área'})
            </button>
          ))}
        </div>
      )}

      {/* Interactive SVG Canvas */}
      <div ref={canvasRef} className="overflow-auto p-3 flex-1 min-h-[280px]">
        {loadingChain && viewMode === 'unified' && !unifiedChain ? (
          <div className="py-16 text-center text-xs text-slate-400">Ensamblando cadena unida de procesos...</div>
        ) : (
          <DiagramSvg
            layout={layout}
            darkMode={darkMode}
            scale={effectiveScale}
            activeStepId={activeStepId}
            currentProcessId={proceso.ficha.id}
            onStepClick={handleStepClick}
            onNavigateProceso={onNavigateProceso}
          />
        )}
      </div>

      {/* Legend + Hint */}
      <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border border-emerald-700 inline-block" />
            Inicio
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-2.5 rounded-xs bg-white dark:bg-slate-800 border border-slate-400 inline-block" />
            Tarea
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rotate-45 bg-amber-100 dark:bg-amber-900 border border-amber-500 inline-block" />
            Decisión
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-100 border-2 border-red-600 inline-block" />
            Fin
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded bg-blue-100 dark:bg-blue-900/70 text-blue-700 dark:text-blue-300 px-1 font-bold text-[9px]">
              auto
            </span>
            Auto
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-2.5 rounded-xs border border-dashed border-indigo-500 bg-indigo-500/10 inline-block" />
            Enlace
          </span>
        </div>
        <span className="text-[10px] text-slate-400 hidden sm:inline">Clic en un nodo para editarlo</span>
      </div>
    </div>
  );
});
