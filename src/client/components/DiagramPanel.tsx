import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  Download,
  Image as ImageIcon,
  Layers,
  Maximize,
  Workflow,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { EnlaceProceso, ProcesoCompleto } from '@shared/types';
import {
  computeSingleDiagramLayout,
  computeUnifiedDiagramLayout,
  DIAGRAM_METRICS,
  getAreaColor,
  renderExportSvgString,
  wrapText,
} from '@shared/diagram';
import { slugifyFilename } from '@shared/coding';
import { api, downloadPng2xFile, downloadSvgFile } from '../api';

interface DiagramPanelProps {
  proceso: ProcesoCompleto;
  darkMode: boolean;
  activeStepId: string | null;
  forcedViewMode?: 'single' | 'unified' | null;
  onClearForcedViewMode?: () => void;
  onClickStep: (stepId: string) => void;
  onNavigateProceso: (id: string) => void;
}

export const DiagramPanel: React.FC<DiagramPanelProps> = ({
  proceso,
  darkMode,
  activeStepId,
  forcedViewMode,
  onClearForcedViewMode,
  onClickStep,
  onNavigateProceso,
}) => {
  const [viewMode, setViewMode] = useState<'single' | 'unified'>('single');
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [manualScale, setManualScale] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(640);
  const canvasRef = useRef<HTMLDivElement>(null);

  const [chainData, setChainData] = useState<{
    processes: ProcesoCompleto[];
    links: EnlaceProceso[];
  } | null>(null);
  const [loadingChain, setLoadingChain] = useState(false);

  const hasConnections =
    proceso.enlaces_salientes.length > 0 || proceso.enlaces_entrantes.length > 0;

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

  useEffect(() => {
    if (viewMode !== 'unified') return;
    let cancelled = false;
    setLoadingChain(true);
    api
      .getCadena(proceso.ficha.id)
      .then((data) => {
        if (!cancelled) {
          const patched = data.processes.map((p) =>
            p.ficha.id === proceso.ficha.id ? proceso : p
          );
          setChainData({ processes: patched, links: data.links });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingChain(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    viewMode,
    proceso.ficha.id,
    proceso.enlaces_salientes.length,
    proceso.enlaces_entrantes.length,
    proceso.pasos,
  ]);

  const layout = useMemo(() => {
    if (viewMode === 'unified' && chainData && chainData.processes.length > 1) {
      return computeUnifiedDiagramLayout(chainData.processes, chainData.links);
    }
    return computeSingleDiagramLayout(proceso);
  }, [viewMode, chainData, proceso]);

  const M = DIAGRAM_METRICS;

  const effectiveScale = useMemo(() => {
    if (zoomMode === 'fit') {
      const fit = containerWidth / Math.max(layout.width, 1);
      return Math.min(1.05, Math.max(0.42, fit));
    }
    return manualScale;
  }, [zoomMode, containerWidth, layout.width, manualScale]);

  const baseFileName =
    viewMode === 'unified'
      ? `${proceso.ficha.codigo || slugifyFilename(proceso.ficha.nombre)}-unido`
      : proceso.ficha.codigo || slugifyFilename(proceso.ficha.nombre);

  const exportTitle =
    viewMode === 'unified' && chainData
      ? `Cadena unida: ${chainData.processes.map((p) => p.ficha.codigo || p.ficha.nombre).join(' → ')}`
      : undefined;

  const handleDownloadSvg = () => {
    const svg = renderExportSvgString(layout, proceso, exportTitle);
    downloadSvgFile(svg, baseFileName);
  };

  const handleDownloadPng = async () => {
    const svg = renderExportSvgString(layout, proceso, exportTitle);
    await downloadPng2xFile(
      svg,
      Math.max(layout.width, 640),
      layout.height + M.HEADER_HEIGHT,
      baseFileName
    );
  };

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
                setManualScale((s) => Math.max(0.4, +(effectiveScale - 0.15).toFixed(2)));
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
                setManualScale((s) => Math.min(1.6, +(effectiveScale + 0.15).toFixed(2)));
              }}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
              title="Acercar"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200"
            title="Descargar SVG vectorial (siempre en tema claro)"
          >
            <Download className="w-3 h-3" /> SVG
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200"
            title="Descargar PNG doble resolución (2x, tema claro)"
          >
            <ImageIcon className="w-3 h-3" /> PNG
          </button>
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
        {loadingChain && viewMode === 'unified' ? (
          <div className="py-16 text-center text-xs text-slate-400">
            Ensamblando cadena unida de procesos...
          </div>
        ) : (
          <svg
            width={Math.round(layout.width * effectiveScale)}
            height={Math.round(layout.height * effectiveScale)}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="block select-none mx-auto"
          >
            <defs>
              <filter id="node-shadow" x="-10%" y="-10%" width="120%" height="130%">
                <feDropShadow dx="0" dy="1.5" stdDeviation="2" floodColor="#0f172a" floodOpacity="0.08" />
              </filter>
              <marker
                id="live-arrow-normal"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={darkMode ? '#94a3b8' : '#475569'} />
              </marker>
              <marker
                id="live-arrow-si"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
              </marker>
              <marker
                id="live-arrow-no"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
              </marker>
              <marker
                id="live-arrow-cross"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#6366f1" />
              </marker>
            </defs>

            {/* Section banners (Unified mode) */}
            {layout.sections.map((sec) => (
              <g
                key={sec.processId}
                className="cursor-pointer"
                onClick={() => onNavigateProceso(sec.processId)}
              >
                <rect
                  x={sec.x}
                  y={6}
                  width={sec.width}
                  height={26}
                  rx={6}
                  fill={`${sec.color}1a`}
                  stroke={sec.color}
                  strokeWidth={1.2}
                />
                <text
                  x={sec.x + 10}
                  y={23}
                  fontSize={11}
                  fontWeight={700}
                  fill={sec.color}
                >
                  {sec.code} · {sec.areaNombre}
                </text>
              </g>
            ))}

            {/* Swimlanes */}
            {layout.lanes.map((lane) => {
              const accent = lane.areaColor || '#4f46e5';
              const rowBg = darkMode
                ? lane.index % 2 === 0
                  ? '#0f172a'
                  : '#1e293b88'
                : lane.index % 2 === 0
                  ? '#f8fafc'
                  : '#ffffff';
              const labelBg = darkMode ? `${accent}26` : `${accent}18`;
              const strokeCol = darkMode ? '#334155' : '#cbd5e1';
              const labelLines = wrapText(lane.label, 15, 2);
              const startY =
                lane.y + lane.height / 2 - (labelLines.length - 1) * 7 + (lane.sublabel ? -4 : 3);

              return (
                <g key={`${lane.index}-${lane.label}`}>
                  <rect
                    x={0}
                    y={lane.y}
                    width={layout.width}
                    height={lane.height}
                    fill={rowBg}
                    stroke={strokeCol}
                    strokeWidth={1.2}
                  />
                  <rect
                    x={0}
                    y={lane.y}
                    width={M.LANE_LABEL_WIDTH}
                    height={lane.height}
                    fill={labelBg}
                    stroke={strokeCol}
                    strokeWidth={1.2}
                  />
                  <rect x={0} y={lane.y} width={6} height={lane.height} fill={accent} />
                  {labelLines.map((line, i) => (
                    <text
                      key={i}
                      x={M.LANE_LABEL_WIDTH / 2 + 3}
                      y={startY + i * 14}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={700}
                      fill={darkMode ? '#f8fafc' : '#0f172a'}
                    >
                      {line}
                    </text>
                  ))}
                  {lane.sublabel && (
                    <text
                      x={M.LANE_LABEL_WIDTH / 2 + 3}
                      y={startY + labelLines.length * 14 + 2}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      fill={accent}
                    >
                      {lane.sublabel}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Arrows */}
            {layout.arrows.map((arrow) => {
              const stroke =
                arrow.kind === 'si'
                  ? '#059669'
                  : arrow.kind === 'no'
                    ? '#dc2626'
                    : arrow.kind === 'cross_process'
                      ? '#4f46e5'
                      : darkMode
                        ? '#cbd5e1'
                        : '#334155';
              const marker =
                arrow.kind === 'si'
                  ? 'url(#live-arrow-si)'
                  : arrow.kind === 'no'
                    ? 'url(#live-arrow-no)'
                    : arrow.kind === 'cross_process'
                      ? 'url(#live-arrow-cross)'
                      : 'url(#live-arrow-normal)';

              return (
                <g key={arrow.id}>
                  <path
                    d={arrow.d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={arrow.kind === 'cross_process' ? 2.5 : 2.1}
                    strokeDasharray={arrow.kind === 'cross_process' ? '5 3' : undefined}
                    markerEnd={marker}
                  />
                  {arrow.label && arrow.labelX !== undefined && arrow.labelY !== undefined && (
                    <text
                      x={arrow.labelX}
                      y={arrow.labelY}
                      fontSize={10.5}
                      fontWeight={800}
                      fill={stroke}
                    >
                      {arrow.label}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {layout.nodes.map((node) => {
              const isSelected = Boolean(
                activeStepId && node.stepId === activeStepId && node.processId === proceso.ficha.id
              );
              const laneAccent = layout.lanes[node.laneIndex]?.areaColor || '#4f46e5';

              if (node.kind === 'start') {
                return (
                  <circle
                    key={node.id}
                    cx={node.x}
                    cy={node.y}
                    r={M.CIRCLE_R}
                    fill="#10b981"
                    stroke="#047857"
                    strokeWidth={2.5}
                  />
                );
              }
              if (node.kind === 'end') {
                return (
                  <circle
                    key={node.id}
                    cx={node.x}
                    cy={node.y}
                    r={M.CIRCLE_R}
                    fill={darkMode ? '#7f1d1d' : '#fecaca'}
                    stroke="#dc2626"
                    strokeWidth={4}
                  />
                );
              }
              if (node.kind === 'tarea') {
                const rx = node.x - M.TASK_W / 2;
                const ry = node.y - M.TASK_H / 2;
                const lineH = 12;
                const baseTextY = node.y - ((node.lines.length - 1) * lineH) / 2 + 5;
                return (
                  <g
                    key={node.id}
                    className="cursor-pointer group"
                    filter="url(#node-shadow)"
                    onClick={() => {
                      if (node.processId !== proceso.ficha.id) {
                        onNavigateProceso(node.processId);
                      } else if (node.stepId) {
                        onClickStep(node.stepId);
                      }
                    }}
                  >
                    <title>Clic para editar paso {node.orderNumber}</title>
                    {isSelected && (
                      <rect
                        x={rx - 4}
                        y={ry - 4}
                        width={M.TASK_W + 8}
                        height={M.TASK_H + 8}
                        rx={M.TASK_RX + 3}
                        fill="none"
                        stroke="#4f46e5"
                        strokeWidth={3}
                        opacity={0.65}
                      />
                    )}
                    <rect
                      x={rx}
                      y={ry}
                      width={M.TASK_W}
                      height={M.TASK_H}
                      rx={M.TASK_RX}
                      fill={darkMode ? '#1e293b' : '#ffffff'}
                      stroke={isSelected ? '#4f46e5' : laneAccent}
                      strokeWidth={isSelected ? 2.4 : 1.8}
                      className="group-hover:stroke-indigo-600 transition-colors"
                    />
                    {node.orderNumber !== undefined && (
                      <text
                        x={rx + 7}
                        y={ry + 12}
                        fontSize={9.5}
                        fontWeight={800}
                        fill={isSelected ? '#4f46e5' : laneAccent}
                      >
                        {node.orderNumber}
                      </text>
                    )}
                    {node.automatizable && (
                      <>
                        <rect
                          x={rx + M.TASK_W - 34}
                          y={ry + 3}
                          width={30}
                          height={14}
                          rx={4}
                          fill="#2563eb"
                        />
                        <text
                          x={rx + M.TASK_W - 19}
                          y={ry + 13}
                          textAnchor="middle"
                          fontSize={8.5}
                          fontWeight={800}
                          fill="#ffffff"
                        >
                          auto
                        </text>
                      </>
                    )}
                    {node.lines.map((line, i) => (
                      <text
                        key={i}
                        x={node.x}
                        y={baseTextY + i * lineH}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={600}
                        fill={darkMode ? '#f8fafc' : '#0f172a'}
                      >
                        {line}
                      </text>
                    ))}
                  </g>
                );
              }
              if (node.kind === 'decision') {
                const pts = `${node.x},${node.y - M.DECISION_RY} ${node.x + M.DECISION_RX},${node.y} ${node.x},${node.y + M.DECISION_RY} ${node.x - M.DECISION_RX},${node.y}`;
                const lineH = 11.5;
                const baseTextY = node.y - ((node.lines.length - 1) * lineH) / 2 + 4;
                return (
                  <g
                    key={node.id}
                    className="cursor-pointer group"
                    filter="url(#node-shadow)"
                    onClick={() => {
                      if (node.processId !== proceso.ficha.id) {
                        onNavigateProceso(node.processId);
                      } else if (node.stepId) {
                        onClickStep(node.stepId);
                      }
                    }}
                  >
                    <title>Clic para editar decisión {node.orderNumber}</title>
                    <polygon
                      points={pts}
                      fill={darkMode ? '#78350f' : '#fde68a'}
                      stroke={isSelected ? '#4f46e5' : '#d97706'}
                      strokeWidth={isSelected ? 2.8 : 2}
                      className="group-hover:stroke-amber-500"
                    />
                    {node.orderNumber !== undefined && (
                      <text
                        x={node.x}
                        y={node.y - M.DECISION_RY + 12}
                        textAnchor="middle"
                        fontSize={9}
                        fontWeight={800}
                        fill={darkMode ? '#fde68a' : '#92400e'}
                      >
                        {node.orderNumber}
                      </text>
                    )}
                    {node.lines.map((line, i) => (
                      <text
                        key={i}
                        x={node.x}
                        y={baseTextY + i * lineH}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={700}
                        fill={darkMode ? '#fef3c7' : '#78350f'}
                      >
                        {line}
                      </text>
                    ))}
                  </g>
                );
              }
              // external_link
              const rx = node.x - M.TASK_W / 2;
              const ry = node.y - M.TASK_H / 2;
              const color = getAreaColor(node.linkedAreaName || '');
              const lineH = 12;
              const baseTextY = node.y + 4 - ((node.lines.length - 1) * lineH) / 2 + 3;
              return (
                <g
                  key={node.id}
                  className="cursor-pointer"
                  onClick={() => {
                    if (node.linkedProcessId) onNavigateProceso(node.linkedProcessId);
                  }}
                >
                  <title>Clic para abrir el proceso enlazado</title>
                  <rect
                    x={rx}
                    y={ry}
                    width={M.TASK_W}
                    height={M.TASK_H}
                    rx={M.TASK_RX}
                    fill={`${color}24`}
                    stroke={color}
                    strokeWidth={2.2}
                    strokeDasharray="5 3"
                  />
                  <text x={rx + 7} y={ry + 12} fontSize={8.5} fontWeight={800} fill={color}>
                    ↗ {node.linkedAreaName || 'Otra área'}
                  </text>
                  {node.lines.map((line, i) => (
                    <text
                      key={i}
                      x={node.x}
                      y={baseTextY + i * lineH}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={700}
                      fill={darkMode ? '#f8fafc' : '#0f172a'}
                    >
                      {line}
                    </text>
                  ))}
                </g>
              );
            })}
          </svg>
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
        <span className="text-[10px] text-slate-400 hidden sm:inline">
          Clic en un nodo para editarlo
        </span>
      </div>
    </div>
  );
};
