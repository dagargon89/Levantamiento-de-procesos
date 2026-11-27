import type { Paso, ProcesoCompleto, TipoPaso } from './types.js';

/**
 * Import / export of the live diagram.
 *
 * The live diagram is derived from `proceso.pasos`, so importing a diagram
 * means producing a fresh list of `Paso` objects. Every import generates NEW
 * step ids (step ids are a global primary key on the server) and remaps every
 * reference (`siguiente`, `si_paso_id`, `no_paso_id`) to those new ids.
 */

export const DIAGRAM_JSON_FORMAT = 'levantamiento-procesos/diagrama';

export const IMPORT_LIMITS = {
  MAX_TEXT_LENGTH: 500_000,
  MAX_PASOS: 300,
} as const;

export class DiagramImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DiagramImportError';
  }
}

export type DiagramFormat = 'json' | 'mermaid';

export interface DiagramImportOptions {
  /** Id generator for the new steps (inject a deterministic one in tests). */
  newId?: () => string;
  /** When the JSON holds several processes (area export), which one to import. */
  procesoIndex?: number;
}

export interface DiagramImportResult {
  formato: DiagramFormat;
  nombre?: string;
  pasos: Paso[];
  warnings: string[];
  /** Names of the processes found when the JSON holds several (area export). */
  procesosDisponibles?: string[];
  procesoIndex?: number;
}

type RawRef = string | number | null | undefined;

interface RawStep {
  key?: string;
  label: string;
  tipo: TipoPaso;
  actividad: string;
  rol: string;
  herramienta: string;
  evidencia: string;
  automatizable: boolean;
  siguiente: RawRef;
  si: RawRef;
  no: RawRef;
}

function defaultNewId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const rand = c?.randomUUID ? c.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `p-${rand}`;
}

function normalizeWord(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Pulls the Mermaid source out of a ```mermaid fenced block (e.g. a .md file). */
function extractMermaidSource(text: string): string {
  const fenced = /```\s*mermaid\s*\n([\s\S]*?)```/i.exec(text);
  let src = fenced ? fenced[1] : text;
  // Drop a YAML front-matter block (Mermaid config / title).
  src = src.replace(/^\s*---\n[\s\S]*?\n---\s*\n/, '');
  return src;
}

export function detectDiagramFormat(text: string): DiagramFormat | null {
  const t = stripBom(text).trim();
  if (!t) return null;
  if (t.startsWith('{') || t.startsWith('[')) return 'json';
  const src = extractMermaidSource(t);
  if (/^\s*(flowchart|graph)\b/im.test(src)) return 'mermaid';
  return null;
}

export function importDiagram(text: string, opts: DiagramImportOptions = {}): DiagramImportResult {
  if (text.length > IMPORT_LIMITS.MAX_TEXT_LENGTH) {
    throw new DiagramImportError('El archivo es demasiado grande (máximo 500 KB).');
  }
  const format = detectDiagramFormat(text);
  if (format === 'json') return importDiagramJson(text, opts);
  if (format === 'mermaid') return importDiagramMermaid(text, opts);
  throw new DiagramImportError(
    'No se reconoce el formato. Usa un JSON (empieza con { o [) o un diagrama Mermaid (empieza con "flowchart" o "graph").'
  );
}

// ---------------------------------------------------------------------------
// Shared: resolve raw references into final Paso objects with fresh ids
// ---------------------------------------------------------------------------

function finalizeSteps(raw: RawStep[], warnings: string[], newId: () => string): Paso[] {
  if (raw.length === 0) {
    throw new DiagramImportError('El diagrama no contiene pasos.');
  }
  if (raw.length > IMPORT_LIMITS.MAX_PASOS) {
    throw new DiagramImportError(
      `El diagrama tiene ${raw.length} pasos; el máximo permitido es ${IMPORT_LIMITS.MAX_PASOS}.`
    );
  }

  const ids = raw.map(() => newId());
  const keyToIndex = new Map<string, number>();
  raw.forEach((s, i) => {
    if (s.key === undefined) return;
    if (keyToIndex.has(s.key)) {
      warnings.push(`El id "${s.key}" está repetido; las referencias apuntarán al primero.`);
      return;
    }
    keyToIndex.set(s.key, i);
  });

  type Resolved = { kind: 'next' } | { kind: 'fin' } | { kind: 'empty' } | { kind: 'index'; index: number };

  const resolve = (ref: RawRef, idx: number, field: 'siguiente' | 'si' | 'no'): Resolved => {
    const step = raw[idx];
    const where = `Paso ${idx + 1} ("${step.label}")`;
    if (ref === null || ref === undefined || (typeof ref === 'string' && ref.trim() === '')) {
      return field === 'siguiente' ? { kind: 'next' } : { kind: 'empty' };
    }
    const asString = String(ref).trim();
    if (keyToIndex.has(asString)) {
      return { kind: 'index', index: keyToIndex.get(asString)! };
    }
    const word = normalizeWord(asString);
    if (['next', 'siguiente', 'continua'].includes(word)) return { kind: 'next' };
    if (['fin', 'end', 'final', 'termina'].includes(word)) return { kind: 'fin' };
    if (word === 'enlace') {
      warnings.push(
        `${where}: el enlace a otro proceso no se puede importar; se reemplazó por ${
          field === 'siguiente' ? '"continúa al siguiente"' : 'una rama vacía'
        }. Vuelve a crear el enlace desde el bloque Pasos.`
      );
      return field === 'siguiente' ? { kind: 'next' } : { kind: 'empty' };
    }
    if (/^\d+$/.test(asString)) {
      const n = Number(asString);
      if (n >= 1 && n <= raw.length) return { kind: 'index', index: n - 1 };
    }
    warnings.push(`${where}: no se encontró el destino "${asString}"; se ignoró.`);
    return field === 'siguiente' ? { kind: 'next' } : { kind: 'empty' };
  };

  return raw.map((s, idx) => {
    let siguiente = 'next';
    let si = '';
    let no = '';

    if (s.tipo === 'tarea') {
      const r = resolve(s.siguiente, idx, 'siguiente');
      if (r.kind === 'fin') siguiente = 'fin';
      else if (r.kind === 'index') {
        if (r.index === idx) {
          warnings.push(`Paso ${idx + 1} ("${s.label}") apunta a sí mismo; se cambió a "continúa al siguiente".`);
        } else if (r.index !== idx + 1) {
          siguiente = ids[r.index];
        }
      }
    } else {
      for (const field of ['si', 'no'] as const) {
        const r = resolve(s[field], idx, field);
        let value = '';
        if (r.kind === 'fin') value = 'fin';
        else if (r.kind === 'next') value = idx + 1 < raw.length ? ids[idx + 1] : 'fin';
        else if (r.kind === 'index') {
          if (r.index === idx) {
            warnings.push(`Decisión ${idx + 1} ("${s.label}") apunta a sí misma en la rama ${field === 'si' ? 'Sí' : 'No'}; se dejó vacía.`);
          } else {
            value = ids[r.index];
          }
        }
        if (field === 'si') si = value;
        else no = value;
      }
    }

    return {
      id: ids[idx],
      orden: idx + 1,
      tipo: s.tipo,
      actividad: s.actividad,
      rol: s.rol,
      herramienta: s.tipo === 'tarea' ? s.herramienta : '',
      evidencia: s.tipo === 'tarea' ? s.evidencia : '',
      automatizable: s.tipo === 'tarea' && s.automatizable,
      siguiente,
      si_paso_id: si,
      no_paso_id: no,
    };
  });
}

// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pick(obj: JsonObject, keys: string[]): unknown {
  for (const k of keys) {
    if (obj[k] !== undefined) return obj[k];
  }
  return undefined;
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

function asRef(value: unknown): RawRef {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number' || typeof value === 'string') return value;
  return String(value);
}

function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return ['si', 'sí', 'true', '1', 'yes', 'x'].includes(value.trim().toLowerCase());
  return false;
}

function parseTipo(value: unknown, hasBranches: boolean, where: string, warnings: string[]): TipoPaso {
  if (value === undefined || value === null || value === '') return hasBranches ? 'decision' : 'tarea';
  const word = normalizeWord(String(value));
  if (['tarea', 'task', 'actividad', 'activity', 'paso', 'step'].includes(word)) return 'tarea';
  if (['decision', 'gateway', 'condicion', 'pregunta'].includes(word)) return 'decision';
  warnings.push(`${where}: tipo "${String(value)}" desconocido; se tomó como tarea.`);
  return 'tarea';
}

function rawStepFromJson(item: unknown, idx: number, warnings: string[]): RawStep | null {
  if (!isObject(item)) {
    warnings.push(`El elemento ${idx + 1} de "pasos" no es un objeto; se omitió.`);
    return null;
  }
  const key = pick(item, ['id', 'n', 'clave']);
  const actividad = asText(pick(item, ['actividad', 'descripcion', 'descripción', 'texto', 'label', 'nombre']));
  const si = asRef(pick(item, ['si', 'sí', 'si_paso_id', 'yes']));
  const no = asRef(pick(item, ['no', 'no_paso_id']));
  const label = actividad.length > 40 ? `${actividad.slice(0, 39)}…` : actividad || `#${idx + 1}`;
  const tipo = parseTipo(item.tipo, si !== undefined || no !== undefined, `Paso ${idx + 1} ("${label}")`, warnings);

  return {
    key: key === undefined || key === null ? undefined : String(key).trim(),
    label,
    tipo,
    actividad,
    rol: asText(pick(item, ['rol', 'responsable', 'role', 'carril'])),
    herramienta: asText(pick(item, ['herramienta', 'tool', 'sistema'])),
    evidencia: asText(pick(item, ['evidencia', 'evidence', 'registro'])),
    automatizable: asBool(item.automatizable),
    siguiente: asRef(pick(item, ['siguiente', 'next', 'continua_en'])),
    si,
    no,
  };
}

function procesoLabel(p: unknown, idx: number): string {
  if (!isObject(p)) return `Proceso ${idx + 1}`;
  const ficha = isObject(p.ficha) ? p.ficha : p;
  const codigo = asText(ficha.codigo);
  const nombre = asText(ficha.nombre) || `Proceso ${idx + 1}`;
  return codigo ? `${codigo} · ${nombre}` : nombre;
}

export function importDiagramJson(text: string, opts: DiagramImportOptions = {}): DiagramImportResult {
  let data: unknown;
  try {
    data = JSON.parse(stripBom(text));
  } catch (err) {
    throw new DiagramImportError(`El JSON no es válido: ${(err as Error).message}`);
  }

  const warnings: string[] = [];
  let nombre: string | undefined;
  let items: unknown;
  let procesosDisponibles: string[] | undefined;
  let procesoIndex: number | undefined;

  if (Array.isArray(data)) {
    items = data;
  } else if (isObject(data) && Array.isArray(data.procesos)) {
    const list = data.procesos as unknown[];
    if (list.length === 0) throw new DiagramImportError('El archivo no contiene procesos.');
    procesosDisponibles = list.map(procesoLabel);
    procesoIndex = Math.min(Math.max(opts.procesoIndex ?? 0, 0), list.length - 1);
    const chosen = list[procesoIndex];
    if (!isObject(chosen)) throw new DiagramImportError('El proceso seleccionado no es válido.');
    items = chosen.pasos;
    nombre = asText(isObject(chosen.ficha) ? chosen.ficha.nombre : chosen.nombre) || undefined;
  } else if (isObject(data)) {
    items = pick(data, ['pasos', 'steps']);
    nombre =
      asText(data.nombre) || asText(isObject(data.ficha) ? data.ficha.nombre : undefined) || undefined;
    if (data.formato !== undefined && data.formato !== DIAGRAM_JSON_FORMAT) {
      warnings.push(`Formato "${String(data.formato)}" no reconocido; se intentó leer de todos modos.`);
    }
  }

  if (!Array.isArray(items)) {
    throw new DiagramImportError('No se encontró la lista de pasos (campo "pasos").');
  }

  const raw = items
    .map((item, idx) => rawStepFromJson(item, idx, warnings))
    .filter((s): s is RawStep => s !== null);

  const pasos = finalizeSteps(raw, warnings, opts.newId ?? defaultNewId);
  return { formato: 'json', nombre, pasos, warnings, procesosDisponibles, procesoIndex };
}

// ---------------------------------------------------------------------------
// Mermaid (flowchart / graph subset)
// ---------------------------------------------------------------------------

type MermaidShape = 'task' | 'decision' | 'terminal';

interface MermaidNode {
  id: string;
  text: string;
  shape: MermaidShape;
  shaped: boolean;
  rol: string;
  declIndex: number;
}

interface MermaidEdge {
  from: string;
  to: string;
  label: string;
}

const NODE_ID_RE = /^[\p{L}\p{N}_]+/u;
// [open, close, shape] — order matters: longest openers first.
const SHAPES: Array<[string, string, MermaidShape]> = [
  ['(((', ')))', 'terminal'],
  ['((', '))', 'terminal'],
  ['([', '])', 'terminal'],
  ['[[', ']]', 'task'],
  ['[(', ')]', 'task'],
  ['{{', '}}', 'task'],
  ['[/', '/]', 'task'],
  ['[\\', '\\]', 'task'],
  ['[/', '\\]', 'task'],
  ['[\\', '/]', 'task'],
  ['{', '}', 'decision'],
  ['[', ']', 'task'],
  ['(', ')', 'task'],
  ['>', ']', 'task'],
];
const ARROW_RE = /^\s*<?(?:-{2,}>|-{3,}|={2,}>|={3,}|-\.+->|-\.+-|--[xo]|==[xo]|~~~)\s*/;
const LABELED_ARROW_RE = /^\s*(?:--|==|-\.)\s+(.+?)\s+(?:-{2,}>|-{3,}|={2,}>|={3,}|\.+->|\.+-)\s*/;
const PIPE_LABEL_RE = /^\|([^|]*)\|\s*/;
const IGNORED_RE = /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr|title)\b/i;

function decodeMermaidText(text: string): string {
  let t = text.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1);
  if (t.length >= 2 && t.startsWith('`') && t.endsWith('`')) t = t.slice(1, -1);
  return t
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/#quot;|&quot;/g, '"')
    .replace(/#35;/g, '#')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits a line on `;` that are outside brackets and quotes. */
function splitStatements(line: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inQuote = false;
  let current = '';
  for (const ch of line) {
    if (ch === '"') inQuote = !inQuote;
    else if (!inQuote && '[({'.includes(ch)) depth++;
    else if (!inQuote && '])}'.includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === ';' && depth === 0 && !inQuote) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}

function parseSubgraphTitle(rest: string): string {
  const r = rest.trim();
  const bracket = /^[\p{L}\p{N}_-]+\s*\[(.*)\]\s*$/u.exec(r);
  if (bracket) return decodeMermaidText(bracket[1]);
  return decodeMermaidText(r);
}

function classifyBranch(label: string): 'si' | 'no' | null {
  const w = normalizeWord(label).replace(/[¿?¡!.:]/g, '');
  if (['si', 's', 'yes', 'y', 'true', 'verdadero', 'cumple', 'aprobado', 'correcto'].includes(w)) return 'si';
  if (['no', 'n', 'false', 'falso', 'no cumple', 'rechazado', 'incorrecto'].includes(w)) return 'no';
  return null;
}

export function importDiagramMermaid(text: string, opts: DiagramImportOptions = {}): DiagramImportResult {
  const warnings: string[] = [];
  const src = extractMermaidSource(stripBom(text));
  const nodes = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];
  const subgraphStack: string[] = [];
  let headerSeen = false;
  let usedSubgraph = false;
  let title: string | undefined;

  const titleMatch = /^\s*title:\s*(.+)$/m.exec(stripBom(text));
  if (titleMatch) title = titleMatch[1].trim();

  const touchNode = (id: string, text?: string, shape?: MermaidShape) => {
    let node = nodes.get(id);
    if (!node) {
      node = {
        id,
        text: id,
        shape: 'task',
        shaped: false,
        rol: subgraphStack[subgraphStack.length - 1] ?? '',
        declIndex: nodes.size,
      };
      nodes.set(id, node);
    }
    if (shape && text !== undefined) {
      node.text = text;
      node.shape = shape;
      node.shaped = true;
    }
    return node;
  };

  /** Parses `id`, `id[text]`, `id{text}`… at s[pos]; returns ids and new position. */
  const parseNode = (s: string, pos: number): { id: string; pos: number } | null => {
    const rest = s.slice(pos);
    const idMatch = NODE_ID_RE.exec(rest);
    if (!idMatch) return null;
    const id = idMatch[0];
    let p = pos + id.length;
    const after = s.slice(p);
    for (const [open, close, shape] of SHAPES) {
      if (!after.startsWith(open)) continue;
      const bodyStart = p + open.length;
      let closeIdx: number;
      if (s[bodyStart] === '"') {
        const endQuote = s.indexOf('"', bodyStart + 1);
        closeIdx = endQuote < 0 ? -1 : s.indexOf(close, endQuote + 1);
      } else {
        closeIdx = s.indexOf(close, bodyStart);
      }
      if (closeIdx < 0) continue;
      touchNode(id, decodeMermaidText(s.slice(bodyStart, closeIdx)), shape);
      p = closeIdx + close.length;
      break;
    }
    const cls = /^:::[\w-]+/.exec(s.slice(p));
    if (cls) p += cls[0].length;
    touchNode(id);
    return { id, pos: p };
  };

  const parseGroup = (s: string, pos: number): { ids: string[]; pos: number } | null => {
    const ids: string[] = [];
    let p = pos;
    while (true) {
      while (s[p] === ' ' || s[p] === '\t') p++;
      const n = parseNode(s, p);
      if (!n) return ids.length ? { ids, pos: p } : null;
      ids.push(n.id);
      p = n.pos;
      const amp = /^\s*&\s*/.exec(s.slice(p));
      if (!amp) break;
      p += amp[0].length;
    }
    return { ids, pos: p };
  };

  const lines = src.split(/\r?\n/);
  for (const rawLine of lines) {
    let line = rawLine.replace(/%%.*$/, '').trim();
    if (!line) continue;

    if (!headerSeen) {
      const header = /^(?:flowchart|graph)\b(?:\s+(?:TB|TD|BT|RL|LR)\b)?\s*;?(.*)$/i.exec(line);
      if (!header) {
        throw new DiagramImportError('El diagrama Mermaid debe empezar con "flowchart" o "graph".');
      }
      headerSeen = true;
      line = header[1].trim();
      if (!line) continue;
    }

    for (const stmt of splitStatements(line)) {
      const sub = /^subgraph\b(.*)$/i.exec(stmt);
      if (sub) {
        usedSubgraph = true;
        subgraphStack.push(parseSubgraphTitle(sub[1]));
        continue;
      }
      if (/^end$/i.test(stmt)) {
        if (subgraphStack.length === 0) warnings.push('Hay un "end" sin "subgraph"; se ignoró.');
        subgraphStack.pop();
        continue;
      }
      if (IGNORED_RE.test(stmt)) continue;

      let left = parseGroup(stmt, 0);
      if (!left) {
        warnings.push(`Línea no reconocida: "${stmt}"`);
        continue;
      }
      let p = left.pos;
      while (p < stmt.length) {
        const rest = stmt.slice(p);
        if (!rest.trim()) break;
        let label = '';
        const labeled = LABELED_ARROW_RE.exec(rest);
        const arrow = labeled ? null : ARROW_RE.exec(rest);
        if (labeled) {
          label = decodeMermaidText(labeled[1]);
          p += labeled[0].length;
        } else if (arrow) {
          p += arrow[0].length;
          const pipe = PIPE_LABEL_RE.exec(stmt.slice(p));
          if (pipe) {
            label = decodeMermaidText(pipe[1]);
            p += pipe[0].length;
          }
        } else {
          warnings.push(`No se entendió parte de la línea: "${rest.trim()}"`);
          break;
        }
        const right = parseGroup(stmt, p);
        if (!right) {
          warnings.push(`Flecha sin destino en: "${stmt}"`);
          break;
        }
        for (const from of left.ids) {
          for (const to of right.ids) edges.push({ from, to, label });
        }
        left = right;
        p = right.pos;
      }
    }
  }

  if (!headerSeen) {
    throw new DiagramImportError('El diagrama Mermaid debe empezar con "flowchart" o "graph".');
  }
  if (subgraphStack.length > 0) warnings.push('Falta cerrar un "subgraph" con "end".');

  const allNodes = Array.from(nodes.values());
  const isStep = (id: string) => {
    const n = nodes.get(id);
    return Boolean(n && n.shape !== 'terminal');
  };
  const steps = allNodes.filter((n) => n.shape !== 'terminal');
  if (steps.length === 0) {
    throw new DiagramImportError('El diagrama Mermaid no contiene tareas ni decisiones.');
  }

  const outEdges = new Map<string, MermaidEdge[]>();
  const stepIncoming = new Map<string, number>();
  const anyIncoming = new Set<string>();
  for (const e of edges) {
    if (!outEdges.has(e.from)) outEdges.set(e.from, []);
    outEdges.get(e.from)!.push(e);
    anyIncoming.add(e.to);
    if (isStep(e.from) && isStep(e.to)) stepIncoming.set(e.to, (stepIncoming.get(e.to) ?? 0) + 1);
  }

  // --- First step: reached from a start terminal, else the first without incoming steps.
  const startTerminals = allNodes.filter((n) => n.shape === 'terminal' && !anyIncoming.has(n.id));
  let first: string | undefined;
  for (const t of startTerminals) {
    first = (outEdges.get(t.id) ?? []).map((e) => e.to).find(isStep);
    if (first) break;
  }
  first ??= steps.find((n) => !stepIncoming.has(n.id))?.id ?? steps[0].id;

  // --- Order: topological sort ignoring back edges; ties broken by the order in
  // which each node first appears as an edge target (keeps the author's flow order).
  const stepEdges = edges.filter((e) => isStep(e.from) && isStep(e.to) && e.from !== e.to);
  const succ = new Map<string, string[]>();
  for (const e of stepEdges) {
    if (!succ.has(e.from)) succ.set(e.from, []);
    succ.get(e.from)!.push(e.to);
  }
  const backEdges = new Set<string>();
  const state = new Map<string, 1 | 2>(); // 1 = on stack, 2 = done
  const reachable = new Set<string>();
  const dfs = (id: string, fromStart: boolean) => {
    state.set(id, 1);
    if (fromStart) reachable.add(id);
    for (const to of succ.get(id) ?? []) {
      const st = state.get(to);
      if (st === 1) backEdges.add(`${id}->${to}`);
      else if (st === undefined) dfs(to, fromStart);
    }
    state.set(id, 2);
  };
  dfs(first, true);
  for (const n of steps) if (!state.has(n.id)) dfs(n.id, false);

  const rank = new Map<string, number>();
  rank.set(first, -1);
  stepEdges.forEach((e, i) => {
    if (!rank.has(e.to)) rank.set(e.to, i);
  });
  const rankOf = (id: string) => rank.get(id) ?? stepEdges.length + nodes.get(id)!.declIndex;

  const indegree = new Map<string, number>(steps.map((n) => [n.id, 0]));
  for (const e of stepEdges) {
    if (!backEdges.has(`${e.from}->${e.to}`)) indegree.set(e.to, indegree.get(e.to)! + 1);
  }
  const ready = steps.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => rankOf(a) - rankOf(b));
    const id = ready.shift()!;
    order.push(id);
    for (const to of succ.get(id) ?? []) {
      if (backEdges.has(`${id}->${to}`)) continue;
      const d = indegree.get(to)! - 1;
      indegree.set(to, d);
      if (d === 0) ready.push(to);
    }
  }

  const unreachable = steps.filter((n) => !reachable.has(n.id));
  if (unreachable.length > 0) {
    warnings.push(
      `${unreachable.length} paso(s) no se alcanzan desde el inicio y se colocaron al final: ${unreachable
        .map((n) => `"${n.text}"`)
        .join(', ')}.`
    );
  }
  if (!usedSubgraph) {
    warnings.push('El diagrama no usa "subgraph", así que los pasos quedaron sin rol. Asígnalos en el bloque Pasos o agrupa los nodos con "subgraph Rol … end".');
  } else {
    const sinRol = steps.filter((n) => !n.rol).length;
    if (sinRol > 0) warnings.push(`${sinRol} paso(s) quedaron fuera de un subgraph y no tienen rol.`);
  }

  // --- Build raw steps with references by node id.
  const targetRef = (to: string): RawRef => (isStep(to) ? to : 'fin');
  const raw: RawStep[] = order.map((id) => {
    const node = nodes.get(id)!;
    const outs = (outEdges.get(id) ?? []).filter((e) => e.to !== id);
    const label = node.text.length > 40 ? `${node.text.slice(0, 39)}…` : node.text;
    const base: RawStep = {
      key: id,
      label,
      tipo: node.shape === 'decision' ? 'decision' : 'tarea',
      actividad: node.text,
      rol: node.rol,
      herramienta: '',
      evidencia: '',
      automatizable: false,
      siguiente: undefined,
      si: undefined,
      no: undefined,
    };

    if (base.tipo === 'tarea') {
      if (outs.length === 0) base.siguiente = 'fin';
      else {
        base.siguiente = targetRef(outs[0].to);
        if (outs.length > 1) {
          warnings.push(`La tarea "${label}" tiene ${outs.length} salidas; se usó la primera. Si es una bifurcación, usa una decisión {…}.`);
        }
      }
      return base;
    }

    const unlabeled: MermaidEdge[] = [];
    for (const e of outs) {
      const branch = classifyBranch(e.label);
      if (branch && base[branch] === undefined) base[branch] = targetRef(e.to);
      else if (branch) warnings.push(`La decisión "${label}" tiene más de una salida "${branch === 'si' ? 'Sí' : 'No'}"; se ignoró la extra.`);
      else unlabeled.push(e);
    }
    for (const e of unlabeled) {
      const slot = base.si === undefined ? 'si' : base.no === undefined ? 'no' : null;
      if (!slot) {
        warnings.push(`La decisión "${label}" tiene más de dos salidas; se ignoraron las extra.`);
        break;
      }
      base[slot] = targetRef(e.to);
      warnings.push(
        `La decisión "${label}" tiene una salida ${e.label ? `con etiqueta "${e.label}"` : 'sin etiqueta'}; se tomó como "${slot === 'si' ? 'Sí' : 'No'}".`
      );
    }
    return base;
  });

  const pasos = finalizeSteps(raw, warnings, opts.newId ?? defaultNewId);
  return { formato: 'mermaid', nombre: title, pasos, warnings };
}

// ---------------------------------------------------------------------------
// Export (round-trip)
// ---------------------------------------------------------------------------

export interface DiagramJsonExport {
  formato: typeof DIAGRAM_JSON_FORMAT;
  version: 1;
  nombre: string;
  codigo?: string;
  exportado_en?: string;
  pasos: Array<{
    id: number;
    tipo: TipoPaso;
    actividad: string;
    rol: string;
    herramienta?: string;
    evidencia?: string;
    automatizable?: boolean;
    siguiente?: string | number;
    si?: string | number;
    no?: string | number;
  }>;
}

function refForExport(target: string, pasos: Paso[]): string | number | undefined {
  if (!target) return undefined;
  if (target === 'next' || target === 'fin' || target === 'enlace') return target;
  const idx = pasos.findIndex((p) => p.id === target);
  return idx >= 0 ? idx + 1 : undefined;
}

export function exportDiagramJson(proceso: ProcesoCompleto): DiagramJsonExport {
  const { pasos } = proceso;
  return {
    formato: DIAGRAM_JSON_FORMAT,
    version: 1,
    nombre: proceso.ficha.nombre,
    codigo: proceso.ficha.codigo || undefined,
    exportado_en: new Date().toISOString(),
    pasos: pasos.map((p, i) =>
      p.tipo === 'tarea'
        ? {
            id: i + 1,
            tipo: p.tipo,
            actividad: p.actividad,
            rol: p.rol,
            herramienta: p.herramienta,
            evidencia: p.evidencia,
            automatizable: p.automatizable,
            siguiente: refForExport(p.siguiente || 'next', pasos) ?? 'next',
          }
        : {
            id: i + 1,
            tipo: p.tipo,
            actividad: p.actividad,
            rol: p.rol,
            si: refForExport(p.si_paso_id, pasos),
            no: refForExport(p.no_paso_id, pasos),
          }
    ),
  };
}

function mermaidQuote(text: string): string {
  return `"${(text || ' ').replace(/"/g, '#quot;').replace(/\s+/g, ' ').trim()}"`;
}

export function exportDiagramMermaid(proceso: ProcesoCompleto): string {
  const { pasos } = proceso;
  const nodeId = (idx: number) => `P${idx + 1}`;
  const lines: string[] = [];
  if (proceso.ficha.nombre) {
    lines.push('---', `title: ${proceso.ficha.nombre.replace(/\n/g, ' ')}`, '---');
  }
  lines.push('flowchart LR');
  lines.push('  inicio([Inicio])');

  const nodeDecl = (p: Paso, i: number) =>
    p.tipo === 'decision' ? `${nodeId(i)}{${mermaidQuote(p.actividad)}}` : `${nodeId(i)}[${mermaidQuote(p.actividad)}]`;

  const roles: string[] = [];
  for (const p of pasos) {
    const rol = p.rol.trim();
    if (rol && !roles.includes(rol)) roles.push(rol);
  }
  roles.forEach((rol, laneIdx) => {
    lines.push(`  subgraph L${laneIdx + 1} [${mermaidQuote(rol)}]`);
    pasos.forEach((p, i) => {
      if (p.rol.trim() === rol) lines.push(`    ${nodeDecl(p, i)}`);
    });
    lines.push('  end');
  });
  pasos.forEach((p, i) => {
    if (!p.rol.trim()) lines.push(`  ${nodeDecl(p, i)}`);
  });
  lines.push('  fin([Fin])');

  const targetNode = (target: string, i: number): string | null => {
    if (!target) return null;
    if (target === 'fin') return 'fin';
    if (target === 'next' || target === 'enlace') return i + 1 < pasos.length ? nodeId(i + 1) : 'fin';
    const idx = pasos.findIndex((p) => p.id === target);
    return idx >= 0 ? nodeId(idx) : null;
  };
  const targetIndex = (node: string) => (node === 'fin' ? Number.MAX_SAFE_INTEGER : Number(node.slice(1)));

  if (pasos.length > 0) lines.push(`  inicio --> ${nodeId(0)}`);
  pasos.forEach((p, i) => {
    if (p.tipo === 'tarea') {
      const to = targetNode(p.siguiente || 'next', i);
      if (to) {
        lines.push(`  ${nodeId(i)} --> ${to}${p.siguiente === 'enlace' ? ' %% enlace a otro proceso' : ''}`);
      }
      return;
    }
    const branches = (
      [
        ['Sí', targetNode(p.si_paso_id, i)],
        ['No', targetNode(p.no_paso_id, i)],
      ] as Array<[string, string | null]>
    ).filter((b): b is [string, string] => b[1] !== null);
    // Emit the branch that continues closest first so re-import keeps the order.
    branches.sort((a, b) => targetIndex(a[1]) - targetIndex(b[1]));
    for (const [label, to] of branches) lines.push(`  ${nodeId(i)} -->|${label}| ${to}`);
  });

  return lines.join('\n') + '\n';
}

export const DIAGRAM_JSON_TEMPLATE: DiagramJsonExport = {
  formato: DIAGRAM_JSON_FORMAT,
  version: 1,
  nombre: 'Comprobación de gastos',
  pasos: [
    {
      id: 1,
      tipo: 'tarea',
      actividad: 'Recibir comprobantes del proyecto',
      rol: 'Coordinación de proyecto',
      herramienta: 'Correo',
      evidencia: 'Comprobantes digitalizados',
      automatizable: false,
      siguiente: 'next',
    },
    {
      id: 2,
      tipo: 'decision',
      actividad: '¿Los comprobantes están completos?',
      rol: 'Coordinación administrativa',
      si: 4,
      no: 3,
    },
    {
      id: 3,
      tipo: 'tarea',
      actividad: 'Solicitar comprobantes faltantes',
      rol: 'Coordinación administrativa',
      herramienta: 'Correo',
      evidencia: 'Correo de solicitud',
      automatizable: true,
      siguiente: 1,
    },
    {
      id: 4,
      tipo: 'tarea',
      actividad: 'Registrar gasto en contabilidad',
      rol: 'Coordinación administrativa',
      herramienta: 'Sistema contable',
      evidencia: 'Póliza registrada',
      automatizable: false,
      siguiente: 'fin',
    },
  ],
};

export const DIAGRAM_MERMAID_EXAMPLE = `flowchart LR
  inicio([Inicio])
  subgraph proyecto [Coordinación de proyecto]
    A[Recibir comprobantes del proyecto]
  end
  subgraph admin [Coordinación administrativa]
    B{¿Los comprobantes están completos?}
    C[Solicitar comprobantes faltantes]
    D[Registrar gasto en contabilidad]
  end
  fin([Fin])
  inicio --> A
  A --> B
  B -->|Sí| D
  B -->|No| C
  C --> A
  D --> fin
`;
