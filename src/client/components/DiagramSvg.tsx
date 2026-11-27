import React, { memo } from 'react';
import { DIAGRAM_METRICS, getAreaColor, wrapText, type DiagramLayout, type DiagramNode } from '@shared/diagram';

interface DiagramSvgProps {
  layout: DiagramLayout;
  darkMode: boolean;
  scale: number;
  activeStepId?: string | null;
  /** Process being edited: clicks on its nodes edit the step, others navigate. */
  currentProcessId?: string;
  /** Prefix for marker/filter ids so several SVGs can live on one page. */
  idPrefix?: string;
  onStepClick?: (stepId: string) => void;
  onNavigateProceso?: (id: string) => void;
}

const M = DIAGRAM_METRICS;

/** Pure SVG renderer of a computed diagram layout (live panel and import preview). */
export const DiagramSvg = memo(function DiagramSvg({
  layout,
  darkMode,
  scale,
  activeStepId = null,
  currentProcessId,
  idPrefix = 'live',
  onStepClick,
  onNavigateProceso,
}: DiagramSvgProps) {
  const interactive = Boolean(onStepClick || onNavigateProceso);
  const markerId = (kind: string) => `${idPrefix}-arrow-${kind}`;
  const shadowId = `${idPrefix}-node-shadow`;

  const handleNodeClick = (node: DiagramNode) => {
    if (currentProcessId && node.processId !== currentProcessId) {
      onNavigateProceso?.(node.processId);
    } else if (node.stepId) {
      onStepClick?.(node.stepId);
    }
  };

  return (
    <svg
      width={Math.round(layout.width * scale)}
      height={Math.round(layout.height * scale)}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className="block select-none mx-auto"
    >
      <defs>
        <filter id={shadowId} x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="2" floodColor="#0f172a" floodOpacity="0.08" />
        </filter>
        {(
          [
            ['normal', darkMode ? '#94a3b8' : '#475569', 6],
            ['si', '#10b981', 6],
            ['no', '#ef4444', 6],
            ['cross', '#6366f1', 7],
          ] as const
        ).map(([kind, fill, size]) => (
          <marker
            key={kind}
            id={markerId(kind)}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth={size}
            markerHeight={size}
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill={fill} />
          </marker>
        ))}
      </defs>

      {/* Section banners (Unified mode) */}
      {layout.sections.map((sec) => (
        <g
          key={sec.processId}
          className={onNavigateProceso ? 'cursor-pointer' : undefined}
          onClick={() => onNavigateProceso?.(sec.processId)}
        >
          <rect x={sec.x} y={6} width={sec.width} height={26} rx={6} fill={`${sec.color}1a`} stroke={sec.color} strokeWidth={1.2} />
          <text x={sec.x + 10} y={23} fontSize={11} fontWeight={700} fill={sec.color}>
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
        const startY = lane.y + lane.height / 2 - (labelLines.length - 1) * 7 + (lane.sublabel ? -4 : 3);

        return (
          <g key={`${lane.index}-${lane.label}`}>
            <rect x={0} y={lane.y} width={layout.width} height={lane.height} fill={rowBg} stroke={strokeCol} strokeWidth={1.2} />
            <rect x={0} y={lane.y} width={M.LANE_LABEL_WIDTH} height={lane.height} fill={labelBg} stroke={strokeCol} strokeWidth={1.2} />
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
            ? markerId('si')
            : arrow.kind === 'no'
              ? markerId('no')
              : arrow.kind === 'cross_process'
                ? markerId('cross')
                : markerId('normal');

        return (
          <g key={arrow.id}>
            <path
              d={arrow.d}
              fill="none"
              stroke={stroke}
              strokeWidth={arrow.kind === 'cross_process' ? 2.5 : 2.1}
              strokeDasharray={arrow.kind === 'cross_process' ? '5 3' : undefined}
              markerEnd={`url(#${marker})`}
            />
            {arrow.label && arrow.labelX !== undefined && arrow.labelY !== undefined && (
              <text x={arrow.labelX} y={arrow.labelY} fontSize={10.5} fontWeight={800} fill={stroke}>
                {arrow.label}
              </text>
            )}
          </g>
        );
      })}

      {/* Nodes */}
      {layout.nodes.map((node) => {
        const isSelected = Boolean(
          activeStepId && node.stepId === activeStepId && (!currentProcessId || node.processId === currentProcessId)
        );
        const laneAccent = layout.lanes[node.laneIndex]?.areaColor || '#4f46e5';

        if (node.kind === 'start') {
          return <circle key={node.id} cx={node.x} cy={node.y} r={M.CIRCLE_R} fill="#10b981" stroke="#047857" strokeWidth={2.5} />;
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
              className={interactive ? 'cursor-pointer group' : undefined}
              filter={`url(#${shadowId})`}
              onClick={interactive ? () => handleNodeClick(node) : undefined}
            >
              {interactive && <title>Clic para editar paso {node.orderNumber}</title>}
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
                className={interactive ? 'group-hover:stroke-indigo-600 transition-colors' : undefined}
              />
              {node.orderNumber !== undefined && (
                <text x={rx + 7} y={ry + 12} fontSize={9.5} fontWeight={800} fill={isSelected ? '#4f46e5' : laneAccent}>
                  {node.orderNumber}
                </text>
              )}
              {node.automatizable && (
                <>
                  <rect x={rx + M.TASK_W - 34} y={ry + 3} width={30} height={14} rx={4} fill="#2563eb" />
                  <text x={rx + M.TASK_W - 19} y={ry + 13} textAnchor="middle" fontSize={8.5} fontWeight={800} fill="#ffffff">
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
              className={interactive ? 'cursor-pointer group' : undefined}
              filter={`url(#${shadowId})`}
              onClick={interactive ? () => handleNodeClick(node) : undefined}
            >
              {interactive && <title>Clic para editar decisión {node.orderNumber}</title>}
              <polygon
                points={pts}
                fill={darkMode ? '#78350f' : '#fde68a'}
                stroke={isSelected ? '#4f46e5' : '#d97706'}
                strokeWidth={isSelected ? 2.8 : 2}
                className={interactive ? 'group-hover:stroke-amber-500' : undefined}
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
            className={onNavigateProceso ? 'cursor-pointer' : undefined}
            onClick={() => {
              if (node.linkedProcessId) onNavigateProceso?.(node.linkedProcessId);
            }}
          >
            {onNavigateProceso && <title>Clic para abrir el proceso enlazado</title>}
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
  );
});
