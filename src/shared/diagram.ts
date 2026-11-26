import type { EnlaceProceso, Paso, ProcesoCompleto } from './types.js';
import { isProcessValidated } from './validation.js';

export const DIAGRAM_METRICS = {
  LANE_LABEL_WIDTH: 130,
  COL_WIDTH: 172,
  LANE_HEIGHT: 100,
  MARGIN_Y: 46,
  START_OFFSET_X: 128,
  TASK_W: 140,
  TASK_H: 52,
  TASK_RX: 7,
  DECISION_RX: 64,
  DECISION_RY: 32,
  CIRCLE_R: 11,
  HEADER_HEIGHT: 60,
  JUMP_STEP: 8,
} as const;

export interface DiagramLane {
  index: number;
  label: string;
  sublabel?: string;
  areaColor?: string;
  y: number;
  height: number;
}

export interface DiagramNode {
  id: string;
  processId: string;
  processCode: string;
  stepId?: string;
  kind: 'start' | 'end' | 'tarea' | 'decision' | 'external_link';
  col: number;
  laneIndex: number;
  x: number;
  y: number;
  orderNumber?: number;
  label: string;
  lines: string[];
  automatizable?: boolean;
  linkedProcessId?: string;
  linkedProcessCode?: string;
  linkedAreaName?: string;
  linkType?: 'continua' | 'subproceso' | 'alimenta';
}

export interface DiagramArrow {
  id: string;
  d: string;
  label?: string;
  labelX?: number;
  labelY?: number;
  kind: 'normal' | 'si' | 'no' | 'cross_process';
}

export interface DiagramSectionBanner {
  processId: string;
  code: string;
  nombre: string;
  areaNombre: string;
  color: string;
  x: number;
  width: number;
}

export interface DiagramLayout {
  mode: 'single' | 'unified';
  width: number;
  height: number;
  topOffset: number;
  lanes: DiagramLane[];
  nodes: DiagramNode[];
  arrows: DiagramArrow[];
  sections: DiagramSectionBanner[];
  incomingLinks: EnlaceProceso[];
}

const AREA_COLORS = [
  '#2563eb', // blue
  '#059669', // emerald
  '#7c3aed', // violet
  '#d97706', // amber
  '#db2777', // pink
  '#0891b2', // cyan
  '#4f46e5', // indigo
  '#dc2626', // red
];

export function getAreaColor(areaName: string): string {
  const key = (areaName || 'Sin área').trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return AREA_COLORS[hash % AREA_COLORS.length];
}

export function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return ['(Sin descripción)'];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        // Single long word
        lines.push(word.slice(0, maxCharsPerLine - 1) + '…');
        current = '';
      }
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1];
        if (!last.endsWith('…')) {
          lines[maxLines - 1] =
            last.length >= maxCharsPerLine
              ? last.slice(0, maxCharsPerLine - 1) + '…'
              : last + '…';
        }
        return lines;
      }
    }
  }

  if (current) {
    if (lines.length < maxLines) {
      lines.push(current.length > maxCharsPerLine ? current.slice(0, maxCharsPerLine - 1) + '…' : current);
    } else {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length >= maxCharsPerLine ? last.slice(0, maxCharsPerLine - 1) + '…' : last + '…';
    }
  }

  return lines.length > 0 ? lines : ['(Sin descripción)'];
}

function getNodeExitPoint(node: DiagramNode, direction: 'right' | 'bottom' | 'top'): { x: number; y: number } {
  const M = DIAGRAM_METRICS;
  if (node.kind === 'start' || node.kind === 'end') {
    if (direction === 'right') return { x: node.x + M.CIRCLE_R, y: node.y };
    if (direction === 'bottom') return { x: node.x, y: node.y + M.CIRCLE_R };
    return { x: node.x, y: node.y - M.CIRCLE_R };
  }
  if (node.kind === 'decision') {
    if (direction === 'right') return { x: node.x + M.DECISION_RX, y: node.y };
    if (direction === 'bottom') return { x: node.x, y: node.y + M.DECISION_RY };
    return { x: node.x, y: node.y - M.DECISION_RY };
  }
  // tarea or external_link
  const halfW = M.TASK_W / 2;
  const halfH = M.TASK_H / 2;
  if (direction === 'right') return { x: node.x + halfW, y: node.y };
  if (direction === 'bottom') return { x: node.x, y: node.y + halfH };
  return { x: node.x, y: node.y - halfH };
}

function getNodeEntryPoint(node: DiagramNode, direction: 'left' | 'bottom' | 'top'): { x: number; y: number } {
  const M = DIAGRAM_METRICS;
  if (node.kind === 'start' || node.kind === 'end') {
    if (direction === 'left') return { x: node.x - M.CIRCLE_R, y: node.y };
    if (direction === 'bottom') return { x: node.x, y: node.y + M.CIRCLE_R };
    return { x: node.x, y: node.y - M.CIRCLE_R };
  }
  if (node.kind === 'decision') {
    if (direction === 'left') return { x: node.x - M.DECISION_RX, y: node.y };
    if (direction === 'bottom') return { x: node.x, y: node.y + M.DECISION_RY };
    return { x: node.x, y: node.y - M.DECISION_RY };
  }
  const halfW = M.TASK_W / 2;
  const halfH = M.TASK_H / 2;
  if (direction === 'left') return { x: node.x - halfW, y: node.y };
  if (direction === 'bottom') return { x: node.x, y: node.y + halfH };
  return { x: node.x, y: node.y - halfH };
}

function buildArrowPath(
  from: DiagramNode,
  to: DiagramNode,
  bottomY: number,
  topY: number,
  jumpCounter: { forward: number; backward: number },
  label?: string
): { d: string; labelX?: number; labelY?: number } {
  const colDiff = to.col - from.col;

  // Case 1 & 2: Next column
  if (colDiff === 1 || (from.kind === 'start' && to.col === 1) || (to.kind === 'end' && colDiff <= 1 && colDiff > 0)) {
    const start = getNodeExitPoint(from, 'right');
    const end = getNodeEntryPoint(to, 'left');
    if (from.laneIndex === to.laneIndex) {
      return {
        d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`,
        labelX: start.x + 14,
        labelY: start.y - 7,
      };
    }
    const midX = (start.x + end.x) / 2;
    return {
      d: `M ${start.x} ${start.y} L ${midX} ${start.y} L ${midX} ${end.y} L ${end.x} ${end.y}`,
      labelX: start.x + 12,
      labelY: start.y - 7,
    };
  }

  // Case 3: Jump forward skipping columns -> route below
  if (colDiff > 1) {
    const idx = jumpCounter.forward++;
    const railY = bottomY - idx * DIAGRAM_METRICS.JUMP_STEP;
    const start = getNodeExitPoint(from, 'bottom');
    const end = getNodeEntryPoint(to, 'bottom');
    return {
      d: `M ${start.x} ${start.y} L ${start.x} ${railY} L ${end.x} ${railY} L ${end.x} ${end.y}`,
      labelX: start.x + 12,
      labelY: start.y + 14,
    };
  }

  // Case 4: Jump backward or same column -> route above
  const idx = jumpCounter.backward++;
  const railY = topY + idx * DIAGRAM_METRICS.JUMP_STEP;
  const start = getNodeExitPoint(from, 'top');
  const end = getNodeEntryPoint(to, 'top');
  return {
    d: `M ${start.x} ${start.y} L ${start.x} ${railY} L ${end.x} ${railY} L ${end.x} ${end.y}`,
    labelX: start.x + 12,
    labelY: start.y - 8,
  };
}

/**
 * Pure layout calculation for a single process swimlane diagram (Section 9).
 */
export function computeSingleDiagramLayout(proceso: ProcesoCompleto): DiagramLayout {
  const M = DIAGRAM_METRICS;
  const pasos = proceso.pasos;
  const topOffset = 0;

  if (pasos.length === 0) {
    return {
      mode: 'single',
      width: 520,
      height: M.LANE_HEIGHT + M.MARGIN_Y * 2,
      topOffset,
      lanes: [{ index: 0, label: 'Sin pasos', y: M.MARGIN_Y, height: M.LANE_HEIGHT }],
      nodes: [],
      arrows: [],
      sections: [],
      incomingLinks: proceso.enlaces_entrantes,
    };
  }

  // Unique roles in order of first appearance
  const roleOrder: string[] = [];
  const roleToLane = new Map<string, number>();
  for (const p of pasos) {
    const roleName = p.rol.trim() || 'Sin rol';
    if (!roleToLane.has(roleName)) {
      roleToLane.set(roleName, roleOrder.length);
      roleOrder.push(roleName);
    }
  }

  // Check if there are external links on steps to add a final column for link pills if needed
  const stepLinksMap = new Map<string, EnlaceProceso[]>();
  for (const link of proceso.enlaces_salientes) {
    if (link.origen_paso_id) {
      const list = stepLinksMap.get(link.origen_paso_id) ?? [];
      list.push(link);
      stepLinksMap.set(link.origen_paso_id, list);
    }
  }

  const lanes: DiagramLane[] = roleOrder.map((label, index) => ({
    index,
    label,
    areaColor: getAreaColor(label),
    y: M.MARGIN_Y + index * M.LANE_HEIGHT,
    height: M.LANE_HEIGHT,
  }));

  const laneCenterY = (laneIdx: number) => M.MARGIN_Y + laneIdx * M.LANE_HEIGHT + M.LANE_HEIGHT / 2;
  const stepCenterX = (colIndex1Based: number) =>
    M.LANE_LABEL_WIDTH + M.START_OFFSET_X + (colIndex1Based - 1) * M.COL_WIDTH;

  const nodes: DiagramNode[] = [];
  const nodeByStepId = new Map<string, DiagramNode>();

  // Start node before col 1, in first step's lane
  const firstLane = roleToLane.get(pasos[0].rol.trim() || 'Sin rol') ?? 0;
  const startNode: DiagramNode = {
    id: 'start',
    processId: proceso.ficha.id,
    processCode: proceso.ficha.codigo,
    kind: 'start',
    col: 0,
    laneIndex: firstLane,
    x: M.LANE_LABEL_WIDTH + 34,
    y: laneCenterY(firstLane),
    label: 'Inicio',
    lines: ['Inicio'],
  };
  nodes.push(startNode);

  // Step nodes
  pasos.forEach((paso, idx) => {
    const col = idx + 1;
    const laneIndex = roleToLane.get(paso.rol.trim() || 'Sin rol') ?? 0;
    const node: DiagramNode = {
      id: `step-${paso.id}`,
      processId: proceso.ficha.id,
      processCode: proceso.ficha.codigo,
      stepId: paso.id,
      kind: paso.tipo,
      col,
      laneIndex,
      x: stepCenterX(col),
      y: laneCenterY(laneIndex),
      orderNumber: col,
      label: paso.actividad,
      lines: wrapText(paso.actividad, paso.tipo === 'decision' ? 16 : 20, paso.tipo === 'decision' ? 2 : 3),
      automatizable: paso.tipo === 'tarea' && paso.automatizable,
    };
    nodes.push(node);
    nodeByStepId.set(paso.id, node);
  });

  // External link pill nodes (for outgoing links from steps)
  const externalLinkNodes = new Map<string, DiagramNode>();
  let extraCol = pasos.length + 1;
  const usedExtraByLane = new Map<number, number>();

  for (const link of proceso.enlaces_salientes) {
    if (!link.origen_paso_id) continue;
    const originNode = nodeByStepId.get(link.origen_paso_id);
    if (!originNode) continue;
    const targetCol = Math.max(extraCol, originNode.col + 1);
    const laneIdx = originNode.laneIndex;
    const colForPill = Math.max(targetCol, (usedExtraByLane.get(laneIdx) ?? pasos.length) + 1);
    usedExtraByLane.set(laneIdx, colForPill);
    extraCol = Math.max(extraCol, colForPill);

    const pillLabel = `${link.destino_codigo || 'Borrador'}: ${link.destino_nombre || 'Proceso'}`;
    const pillNode: DiagramNode = {
      id: `ext-${link.id}`,
      processId: proceso.ficha.id,
      processCode: proceso.ficha.codigo,
      kind: 'external_link',
      col: colForPill,
      laneIndex: laneIdx,
      x: stepCenterX(colForPill),
      y: laneCenterY(laneIdx),
      label: pillLabel,
      lines: wrapText(pillLabel, 20, 2),
      linkedProcessId: link.destino_proceso_id,
      linkedProcessCode: link.destino_codigo,
      linkedAreaName: link.destino_area_nombre || 'Otra área',
      linkType: link.tipo_enlace,
    };
    nodes.push(pillNode);
    externalLinkNodes.set(link.id, pillNode);
  }

  // End node after last step column (in last step's lane)
  const lastStep = pasos[pasos.length - 1];
  const lastLane = roleToLane.get(lastStep.rol.trim() || 'Sin rol') ?? 0;
  const maxStepCol = Math.max(pasos.length, ...Array.from(externalLinkNodes.values()).map((n) => n.col));
  const endCol = maxStepCol + 1;
  const endNode: DiagramNode = {
    id: 'end',
    processId: proceso.ficha.id,
    processCode: proceso.ficha.codigo,
    kind: 'end',
    col: endCol,
    laneIndex: lastLane,
    x: stepCenterX(maxStepCol) + M.TASK_W / 2 + 54,
    y: laneCenterY(lastLane),
    label: 'Fin',
    lines: ['Fin'],
  };
  nodes.push(endNode);

  const totalHeight = M.MARGIN_Y * 2 + lanes.length * M.LANE_HEIGHT;
  const totalWidth = endNode.x + 48;
  const bottomRailY = totalHeight - 14;
  const topRailY = 14;
  const jumpCounter = { forward: 0, backward: 0 };

  const arrows: DiagramArrow[] = [];

  // Start -> Step 1
  const firstStepNode = nodeByStepId.get(pasos[0].id);
  if (firstStepNode) {
    const startToFirst = buildArrowPath(startNode, firstStepNode, bottomRailY, topRailY, jumpCounter);
    arrows.push({ id: 'arrow-start', d: startToFirst.d, kind: 'normal' });
  }

  const addTransition = (
    fromNode: DiagramNode,
    target: string,
    stepIdx: number,
    rama: 'default' | 'si' | 'no',
    label?: string
  ) => {
    const stepLinks = stepLinksMap.get(fromNode.stepId!) ?? [];
    const matchingLink = stepLinks.find((l) => l.rama === rama);

    if (target === 'enlace' && matchingLink) {
      const extNode = externalLinkNodes.get(matchingLink.id);
      if (extNode) {
        const path = buildArrowPath(fromNode, extNode, bottomRailY, topRailY, jumpCounter, label);
        arrows.push({
          id: `arrow-${fromNode.id}-${rama}-ext`,
          d: path.d,
          label,
          labelX: path.labelX,
          labelY: path.labelY,
          kind: 'cross_process',
        });
      }
      // If it's a subproceso, also connect to next step
      if (matchingLink.tipo_enlace === 'subproceso') {
        const nextPaso = pasos[stepIdx + 1];
        const nextNode = nextPaso ? nodeByStepId.get(nextPaso.id) : endNode;
        if (nextNode && extNode) {
          const ret = buildArrowPath(extNode, nextNode, bottomRailY, topRailY, jumpCounter);
          arrows.push({
            id: `arrow-${fromNode.id}-${rama}-return`,
            d: ret.d,
            kind: 'normal',
          });
        }
      }
      return;
    }

    let toNode: DiagramNode | undefined;
    if (target === 'fin') {
      toNode = endNode;
    } else if (target === 'next') {
      const nextPaso = pasos[stepIdx + 1];
      toNode = nextPaso ? nodeByStepId.get(nextPaso.id) : endNode;
    } else if (target) {
      toNode = nodeByStepId.get(target);
    }

    if (!toNode) return;
    const path = buildArrowPath(fromNode, toNode, bottomRailY, topRailY, jumpCounter, label);
    arrows.push({
      id: `arrow-${fromNode.id}-${rama}-${toNode.id}`,
      d: path.d,
      label,
      labelX: path.labelX,
      labelY: path.labelY,
      kind: rama === 'si' ? 'si' : rama === 'no' ? 'no' : 'normal',
    });
  };

  pasos.forEach((paso, idx) => {
    const fromNode = nodeByStepId.get(paso.id);
    if (!fromNode) return;
    if (paso.tipo === 'tarea') {
      addTransition(fromNode, paso.siguiente || 'next', idx, 'default');
    } else {
      if (paso.si_paso_id) addTransition(fromNode, paso.si_paso_id, idx, 'si', 'Sí');
      if (paso.no_paso_id) addTransition(fromNode, paso.no_paso_id, idx, 'no', 'No');
    }
  });

  return {
    mode: 'single',
    width: totalWidth,
    height: totalHeight,
    topOffset,
    lanes,
    nodes,
    arrows,
    sections: [],
    incomingLinks: proceso.enlaces_entrantes,
  };
}

/**
 * Computes a Unified End-to-End Swimlane Diagram across a chain of connected processes from different areas!
 */
export function computeUnifiedDiagramLayout(
  processes: ProcesoCompleto[],
  links: EnlaceProceso[]
): DiagramLayout {
  const M = DIAGRAM_METRICS;
  const nonEmpty = processes.filter((p) => p.pasos.length > 0);
  if (nonEmpty.length === 0) {
    return computeSingleDiagramLayout(processes[0]);
  }
  if (nonEmpty.length === 1) {
    return computeSingleDiagramLayout(nonEmpty[0]);
  }

  const BANNER_H = 38;
  const topOffset = BANNER_H;

  // Build unique lanes keyed by (Area + Role) in order of appearance
  const laneKeyToIndex = new Map<string, number>();
  const lanes: DiagramLane[] = [];
  for (const proc of nonEmpty) {
    const areaName = proc.ficha.area_nombre || 'Sin área';
    const areaColor = getAreaColor(areaName);
    for (const paso of proc.pasos) {
      const roleName = paso.rol.trim() || 'Sin rol';
      const key = `${areaName}|||${roleName}`;
      if (!laneKeyToIndex.has(key)) {
        const index = lanes.length;
        laneKeyToIndex.set(key, index);
        lanes.push({
          index,
          label: roleName,
          sublabel: areaName,
          areaColor,
          y: topOffset + M.MARGIN_Y + index * M.LANE_HEIGHT,
          height: M.LANE_HEIGHT,
        });
      }
    }
  }

  const laneCenterY = (idx: number) => topOffset + M.MARGIN_Y + idx * M.LANE_HEIGHT + M.LANE_HEIGHT / 2;
  const colCenterX = (col1Based: number) =>
    M.LANE_LABEL_WIDTH + 16 + M.START_OFFSET_X + (col1Based - 1) * M.COL_WIDTH;

  const nodes: DiagramNode[] = [];
  const nodeByCompositeKey = new Map<string, DiagramNode>(); // `${processId}:${stepId}`
  const firstStepByProcessId = new Map<string, DiagramNode>();
  const sections: DiagramSectionBanner[] = [];

  let currentCol = 1;
  for (const proc of nonEmpty) {
    const areaName = proc.ficha.area_nombre || 'Sin área';
    const areaColor = getAreaColor(areaName);
    const startCol = currentCol;

    proc.pasos.forEach((paso, idx) => {
      const col = currentCol++;
      const roleName = paso.rol.trim() || 'Sin rol';
      const laneIndex = laneKeyToIndex.get(`${areaName}|||${roleName}`) ?? 0;
      const node: DiagramNode = {
        id: `u-${proc.ficha.id}-${paso.id}`,
        processId: proc.ficha.id,
        processCode: proc.ficha.codigo,
        stepId: paso.id,
        kind: paso.tipo,
        col,
        laneIndex,
        x: colCenterX(col),
        y: laneCenterY(laneIndex),
        orderNumber: idx + 1,
        label: paso.actividad,
        lines: wrapText(paso.actividad, paso.tipo === 'decision' ? 16 : 20, paso.tipo === 'decision' ? 2 : 3),
        automatizable: paso.tipo === 'tarea' && paso.automatizable,
      };
      nodes.push(node);
      nodeByCompositeKey.set(`${proc.ficha.id}:${paso.id}`, node);
      if (idx === 0) firstStepByProcessId.set(proc.ficha.id, node);
    });

    const endCol = currentCol - 1;
    const xStart = colCenterX(startCol) - M.COL_WIDTH / 2 + 6;
    const xEnd = colCenterX(endCol) + M.COL_WIDTH / 2 - 6;
    sections.push({
      processId: proc.ficha.id,
      code: proc.ficha.codigo || 'SIN-COD',
      nombre: proc.ficha.nombre || 'Sin nombre',
      areaNombre: areaName,
      color: areaColor,
      x: xStart,
      width: Math.max(120, xEnd - xStart),
    });
  }

  // Global start and end nodes
  const firstNode = firstStepByProcessId.get(nonEmpty[0].ficha.id)!;
  const startNode: DiagramNode = {
    id: 'u-start',
    processId: nonEmpty[0].ficha.id,
    processCode: nonEmpty[0].ficha.codigo,
    kind: 'start',
    col: 0,
    laneIndex: firstNode.laneIndex,
    x: M.LANE_LABEL_WIDTH + 44,
    y: laneCenterY(firstNode.laneIndex),
    label: 'Inicio',
    lines: ['Inicio'],
  };
  nodes.unshift(startNode);

  const lastProc = nonEmpty[nonEmpty.length - 1];
  const lastPaso = lastProc.pasos[lastProc.pasos.length - 1];
  const lastNode = nodeByCompositeKey.get(`${lastProc.ficha.id}:${lastPaso.id}`)!;
  const endNode: DiagramNode = {
    id: 'u-end',
    processId: lastProc.ficha.id,
    processCode: lastProc.ficha.codigo,
    kind: 'end',
    col: currentCol,
    laneIndex: lastNode.laneIndex,
    x: colCenterX(currentCol - 1) + M.TASK_W / 2 + 54,
    y: laneCenterY(lastNode.laneIndex),
    label: 'Fin',
    lines: ['Fin'],
  };
  nodes.push(endNode);

  const totalHeight = topOffset + M.MARGIN_Y * 2 + lanes.length * M.LANE_HEIGHT;
  const totalWidth = endNode.x + 48;
  const bottomRailY = totalHeight - 14;
  const topRailY = topOffset + 14;
  const jumpCounter = { forward: 0, backward: 0 };
  const arrows: DiagramArrow[] = [];

  // Start -> first node
  const sPath = buildArrowPath(startNode, firstNode, bottomRailY, topRailY, jumpCounter);
  arrows.push({ id: 'u-arrow-start', d: sPath.d, kind: 'normal' });

  const includedProcessIds = new Set(nonEmpty.map((p) => p.ficha.id));

  for (const proc of nonEmpty) {
    const procLinks = links.filter((l) => l.origen_proceso_id === proc.ficha.id);
    // Process-level handoff (origen_paso_id === null) connects from last step to next process
    const processLevelLink = procLinks.find(
      (l) => !l.origen_paso_id && includedProcessIds.has(l.destino_proceso_id)
    );

    proc.pasos.forEach((paso, idx) => {
      const fromNode = nodeByCompositeKey.get(`${proc.ficha.id}:${paso.id}`);
      if (!fromNode) return;

      const handle = (target: string, rama: 'default' | 'si' | 'no', label?: string) => {
        const stepLink = procLinks.find(
          (l) =>
            l.origen_paso_id === paso.id &&
            l.rama === rama &&
            includedProcessIds.has(l.destino_proceso_id)
        );

        if (target === 'enlace' && stepLink) {
          const targetFirst = firstStepByProcessId.get(stepLink.destino_proceso_id);
          if (targetFirst) {
            const p = buildArrowPath(fromNode, targetFirst, bottomRailY, topRailY, jumpCounter, label);
            arrows.push({
              id: `u-cross-${fromNode.id}-${targetFirst.id}`,
              d: p.d,
              label: label || (stepLink.tipo_enlace === 'subproceso' ? 'Subproceso' : 'Continúa'),
              labelX: p.labelX,
              labelY: p.labelY,
              kind: 'cross_process',
            });
          }
          return;
        }

        let toNode: DiagramNode | undefined;
        let isCross = false;
        if (target === 'fin') {
          if (processLevelLink) {
            toNode = firstStepByProcessId.get(processLevelLink.destino_proceso_id);
            isCross = true;
          } else if (proc.ficha.id === lastProc.ficha.id) {
            toNode = endNode;
          }
        } else if (target === 'next') {
          const nextP = proc.pasos[idx + 1];
          if (nextP) {
            toNode = nodeByCompositeKey.get(`${proc.ficha.id}:${nextP.id}`);
          } else if (processLevelLink) {
            toNode = firstStepByProcessId.get(processLevelLink.destino_proceso_id);
            isCross = true;
          } else if (proc.ficha.id === lastProc.ficha.id) {
            toNode = endNode;
          }
        } else if (target) {
          toNode = nodeByCompositeKey.get(`${proc.ficha.id}:${target}`);
        }

        if (!toNode) return;
        const p = buildArrowPath(fromNode, toNode, bottomRailY, topRailY, jumpCounter, label);
        arrows.push({
          id: `u-arrow-${fromNode.id}-${rama}-${toNode.id}`,
          d: p.d,
          label,
          labelX: p.labelX,
          labelY: p.labelY,
          kind: isCross ? 'cross_process' : rama === 'si' ? 'si' : rama === 'no' ? 'no' : 'normal',
        });
      };

      if (paso.tipo === 'tarea') {
        handle(paso.siguiente || 'next', 'default');
      } else {
        if (paso.si_paso_id) handle(paso.si_paso_id, 'si', 'Sí');
        if (paso.no_paso_id) handle(paso.no_paso_id, 'no', 'No');
      }
    });
  }

  return {
    mode: 'unified',
    width: totalWidth,
    height: totalHeight,
    topOffset,
    lanes,
    nodes,
    arrows,
    sections,
    incomingLinks: [],
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a standalone Light-Mode SVG string with the 60px header (Section 10.3) for SVG/PNG export.
 */
export function renderExportSvgString(
  layout: DiagramLayout,
  proceso: ProcesoCompleto,
  titleOverride?: string
): string {
  const M = DIAGRAM_METRICS;
  const headerH = M.HEADER_HEIGHT;
  const totalW = Math.max(layout.width, 640);
  const totalH = layout.height + headerH;

  const validated = isProcessValidated(proceso);
  const statusText = validated
    ? `Validado por ${proceso.validacion.validado_por}${proceso.validacion.fecha ? ` (${proceso.validacion.fecha})` : ''}`
    : 'Sin validar';

  const title =
    titleOverride ||
    `${proceso.ficha.codigo ? `${proceso.ficha.codigo} · ` : ''}${proceso.ficha.nombre || 'Proceso sin nombre'}`;
  const subtitle = [
    proceso.ficha.entidad_nombre || 'Sin entidad',
    proceso.ficha.area_nombre || 'Sin área',
    proceso.ficha.dueno_rol ? `Dueño: ${proceso.ficha.dueno_rol}` : null,
    statusText,
  ]
    .filter(Boolean)
    .join('  •  ');

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif">`
  );
  parts.push(`<defs>
    <marker id="arrow-normal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
    </marker>
    <marker id="arrow-si" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
    </marker>
    <marker id="arrow-no" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
    </marker>
    <marker id="arrow-cross" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#4f46e5" />
    </marker>
  </defs>`);

  // White background
  parts.push(`<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="#ffffff" />`);

  // 60px Header
  parts.push(`<rect x="0" y="0" width="${totalW}" height="${headerH}" fill="#f8fafc" />`);
  parts.push(`<line x1="0" y1="${headerH}" x2="${totalW}" y2="${headerH}" stroke="#e2e8f0" stroke-width="1" />`);
  parts.push(
    `<text x="16" y="25" font-size="15" font-weight="700" fill="#0f172a">${escapeXml(title)}</text>`
  );
  parts.push(
    `<text x="16" y="45" font-size="11" fill="#475569">${escapeXml(subtitle)}</text>`
  );

  // Diagram body shifted by headerH
  parts.push(`<g transform="translate(0, ${headerH})">`);

  // Section banners (unified mode)
  for (const sec of layout.sections) {
    parts.push(
      `<rect x="${sec.x}" y="6" width="${sec.width}" height="26" rx="6" fill="${sec.color}18" stroke="${sec.color}" stroke-width="1" />`
    );
    parts.push(
      `<text x="${sec.x + 10}" y="23" font-size="11" font-weight="600" fill="${sec.color}">${escapeXml(`${sec.code} · ${sec.areaNombre}`)}</text>`
    );
  }

  // Swimlanes
  for (const lane of layout.lanes) {
    const bg = lane.index % 2 === 0 ? '#f8fafc' : '#ffffff';
    const accent = lane.areaColor || '#4f46e5';
    parts.push(
      `<rect x="0" y="${lane.y}" width="${totalW}" height="${lane.height}" fill="${bg}" stroke="#cbd5e1" stroke-width="1.2" />`
    );
    parts.push(
      `<rect x="0" y="${lane.y}" width="${M.LANE_LABEL_WIDTH}" height="${lane.height}" fill="${accent}18" stroke="#cbd5e1" stroke-width="1.2" />`
    );
    parts.push(`<rect x="0" y="${lane.y}" width="6" height="${lane.height}" fill="${accent}" />`);
    const labelLines = wrapText(lane.label, 15, 2);
    const startY = lane.y + lane.height / 2 - (labelLines.length - 1) * 7 + (lane.sublabel ? -4 : 3);
    labelLines.forEach((line, i) => {
      parts.push(
        `<text x="${M.LANE_LABEL_WIDTH / 2 + 3}" y="${startY + i * 14}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">${escapeXml(line)}</text>`
      );
    });
    if (lane.sublabel) {
      parts.push(
        `<text x="${M.LANE_LABEL_WIDTH / 2 + 3}" y="${startY + labelLines.length * 14 + 2}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${accent}">${escapeXml(lane.sublabel)}</text>`
      );
    }
  }

  // Arrows
  for (const arrow of layout.arrows) {
    const stroke =
      arrow.kind === 'si'
        ? '#059669'
        : arrow.kind === 'no'
          ? '#dc2626'
          : arrow.kind === 'cross_process'
            ? '#4f46e5'
            : '#334155';
    const marker =
      arrow.kind === 'si'
        ? 'url(#arrow-si)'
        : arrow.kind === 'no'
          ? 'url(#arrow-no)'
          : arrow.kind === 'cross_process'
            ? 'url(#arrow-cross)'
            : 'url(#arrow-normal)';
    const dash = arrow.kind === 'cross_process' ? ' stroke-dasharray="5 3"' : '';
    parts.push(
      `<path d="${arrow.d}" fill="none" stroke="${stroke}" stroke-width="2.2"${dash} marker-end="${marker}" />`
    );
    if (arrow.label && arrow.labelX !== undefined && arrow.labelY !== undefined) {
      parts.push(
        `<text x="${arrow.labelX}" y="${arrow.labelY}" font-size="10.5" font-weight="800" fill="${stroke}">${escapeXml(arrow.label)}</text>`
      );
    }
  }

  // Nodes
  for (const node of layout.nodes) {
    if (node.kind === 'start') {
      parts.push(
        `<circle cx="${node.x}" cy="${node.y}" r="${M.CIRCLE_R}" fill="#10b981" stroke="#047857" stroke-width="2.5" />`
      );
    } else if (node.kind === 'end') {
      parts.push(
        `<circle cx="${node.x}" cy="${node.y}" r="${M.CIRCLE_R}" fill="#fecaca" stroke="#dc2626" stroke-width="4" />`
      );
    } else if (node.kind === 'tarea') {
      const rx = node.x - M.TASK_W / 2;
      const ry = node.y - M.TASK_H / 2;
      const laneAccent = layout.lanes[node.laneIndex]?.areaColor || '#4f46e5';
      parts.push(
        `<rect x="${rx}" y="${ry}" width="${M.TASK_W}" height="${M.TASK_H}" rx="${M.TASK_RX}" fill="#ffffff" stroke="${laneAccent}" stroke-width="1.8" />`
      );
      if (node.orderNumber !== undefined) {
        parts.push(
          `<text x="${rx + 7}" y="${ry + 12}" font-size="9.5" font-weight="800" fill="${laneAccent}">${node.orderNumber}</text>`
        );
      }
      if (node.automatizable) {
        parts.push(
          `<rect x="${rx + M.TASK_W - 34}" y="${ry + 3}" width="30" height="14" rx="4" fill="#2563eb" />`
        );
        parts.push(
          `<text x="${rx + M.TASK_W - 19}" y="${ry + 13}" text-anchor="middle" font-size="8.5" font-weight="800" fill="#ffffff">auto</text>`
        );
      }
      const lineH = 12;
      const baseTextY = node.y - ((node.lines.length - 1) * lineH) / 2 + 5;
      node.lines.forEach((line, i) => {
        parts.push(
          `<text x="${node.x}" y="${baseTextY + i * lineH}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#0f172a">${escapeXml(line)}</text>`
        );
      });
    } else if (node.kind === 'decision') {
      const pts = `${node.x},${node.y - M.DECISION_RY} ${node.x + M.DECISION_RX},${node.y} ${node.x},${node.y + M.DECISION_RY} ${node.x - M.DECISION_RX},${node.y}`;
      parts.push(`<polygon points="${pts}" fill="#fde68a" stroke="#d97706" stroke-width="2" />`);
      if (node.orderNumber !== undefined) {
        parts.push(
          `<text x="${node.x}" y="${node.y - M.DECISION_RY + 12}" text-anchor="middle" font-size="9" font-weight="800" fill="#92400e">${node.orderNumber}</text>`
        );
      }
      const lineH = 11.5;
      const baseTextY = node.y - ((node.lines.length - 1) * lineH) / 2 + 4;
      node.lines.forEach((line, i) => {
        parts.push(
          `<text x="${node.x}" y="${baseTextY + i * lineH}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#78350f">${escapeXml(line)}</text>`
        );
      });
    } else if (node.kind === 'external_link') {
      const rx = node.x - M.TASK_W / 2;
      const ry = node.y - M.TASK_H / 2;
      const color = getAreaColor(node.linkedAreaName || '');
      parts.push(
        `<rect x="${rx}" y="${ry}" width="${M.TASK_W}" height="${M.TASK_H}" rx="${M.TASK_RX}" fill="${color}22" stroke="${color}" stroke-width="2.2" stroke-dasharray="5 3" />`
      );
      parts.push(
        `<text x="${rx + 7}" y="${ry + 12}" font-size="8.5" font-weight="800" fill="${color}">↗ ${escapeXml(node.linkedAreaName || 'Otra área')}</text>`
      );
      const lineH = 12;
      const baseTextY = node.y + 4 - ((node.lines.length - 1) * lineH) / 2 + 3;
      node.lines.forEach((line, i) => {
        parts.push(
          `<text x="${node.x}" y="${baseTextY + i * lineH}" text-anchor="middle" font-size="10" font-weight="700" fill="#0f172a">${escapeXml(line)}</text>`
        );
      });
    }
  }

  parts.push(`</g></svg>`);
  return parts.join('\n');
}
