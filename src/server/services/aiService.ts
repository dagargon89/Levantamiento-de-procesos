import Anthropic from '@anthropic-ai/sdk';
import type { Catalogos, GenerarPasosResponse, ProcesoCompleto } from '../../shared/types.js';
import { DIAGRAM_JSON_FORMAT } from '../../shared/diagramImport.js';

/** Model chosen for step generation. Override with ANTHROPIC_MODEL if needed. */
export const AI_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

const MAX_DESCRIPCION = 30_000;

/** Error with an HTTP status the route can return as-is (message is shown to the user). */
export class AiServiceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 422 | 429 | 502 | 503
  ) {
    super(message);
    this.name = 'AiServiceError';
  }
}

/** Minimal surface of the SDK client used here (lets tests inject a fake). */
export type AiClient = Pick<Anthropic, 'beta'>;

export function hasAnthropicCredentials(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function createAiClient(): AiClient | null {
  if (!hasAnthropicCredentials()) return null;
  return new Anthropic({ timeout: 120_000, maxRetries: 2 });
}

// ---------------------------------------------------------------------------
// Prompt and output schema
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `Eres especialista en levantamiento y mapeo de procesos para organizaciones de la sociedad civil, fundaciones y sus áreas administrativas. Conviertes lo que un área cuenta de su proceso (notas de junta, transcripciones, viñetas desordenadas) en una secuencia de pasos lista para un diagrama de carriles (swimlane), donde cada carril es un rol.

Cómo redactar los pasos:
- Cada paso es una actividad concreta que empieza con un verbo en infinitivo ("Revisar comprobantes", "Enviar expediente al financiador").
- "rol" es el puesto o función que la ejecuta, nunca el nombre de una persona. Si en el contexto aparece una lista de roles o el dueño del proceso, reutiliza exactamente esos nombres cuando correspondan, para no duplicar carriles.
- Usa "decision" solo cuando el flujo realmente se bifurca; redáctala como pregunta cerrada ("¿Los comprobantes están completos?") y define sus dos ramas en "si" y "no".
- "herramienta" es el sistema, formato o medio usado (correo, Excel, sistema contable…); "evidencia" es el registro que deja el paso (formato firmado, correo enviado, póliza…). Déjalos vacíos si no se mencionan y no se pueden inferir con seguridad.
- "automatizable" es true solo para tareas repetitivas, basadas en reglas y con datos digitales.
- Captura el camino normal de inicio a fin. Las excepciones que impliquen regresar a un paso anterior se modelan con una decisión cuya rama apunta a ese paso.
- No inventes actividades que el relato no sugiere. Si algo es ambiguo, toma la opción más razonable y anótala en "supuestos" como pregunta concreta para confirmar con el área.

Cómo referenciar el flujo:
- Numera los pasos con "id" consecutivo desde 1, en el orden del camino normal.
- En tareas, "siguiente" vale "next" (continúa con el paso siguiente), "fin" (termina el proceso) o el id de otro paso como texto ("5"). En decisiones usa "next".
- En decisiones, "si" y "no" valen "fin" o el id de un paso como texto. En tareas déjalos como "".
- Escribe todo en español.`;

const PASO_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'integer', description: 'Número consecutivo del paso, desde 1.' },
    tipo: { type: 'string', enum: ['tarea', 'decision'] },
    actividad: { type: 'string', description: 'Verbo en infinitivo; en decisiones, pregunta cerrada.' },
    rol: { type: 'string', description: 'Puesto o función que ejecuta el paso.' },
    herramienta: { type: 'string' },
    evidencia: { type: 'string' },
    automatizable: { type: 'boolean' },
    siguiente: { type: 'string', description: '"next", "fin" o el id de un paso como texto.' },
    si: { type: 'string', description: 'Solo decisiones: "fin" o id de paso. En tareas "".' },
    no: { type: 'string', description: 'Solo decisiones: "fin" o id de paso. En tareas "".' },
  },
  required: ['id', 'tipo', 'actividad', 'rol', 'herramienta', 'evidencia', 'automatizable', 'siguiente', 'si', 'no'],
  additionalProperties: false,
} as const;

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    nombre_sugerido: { type: 'string', description: 'Nombre corto del proceso.' },
    pasos: { type: 'array', items: PASO_SCHEMA },
    supuestos: {
      type: 'array',
      items: { type: 'string' },
      description: 'Supuestos hechos y preguntas concretas para validar con el área.',
    },
  },
  required: ['nombre_sugerido', 'pasos', 'supuestos'],
  additionalProperties: false,
} as const;

interface ModelOutput {
  nombre_sugerido: string;
  pasos: Array<Record<string, unknown>>;
  supuestos: string[];
}

function line(label: string, value: string | undefined | null): string | null {
  const v = (value ?? '').trim();
  return v ? `- ${label}: ${v}` : null;
}

/** Builds the context block from what is already captured, so the model reuses names. */
export function buildContexto(proceso: ProcesoCompleto, catalogos: Catalogos, usarPasosActuales: boolean): string {
  const { ficha, sipoc } = proceso;
  const parts: string[] = [];
  const fichaLines = [
    line('Nombre', ficha.nombre),
    line('Entidad', ficha.entidad_nombre),
    line('Área', ficha.area_nombre),
    line('Tipo', ficha.tipo),
    line('Dueño (rol)', ficha.dueno_rol),
    line('Suplente (rol)', ficha.suplente_rol),
    line('Frecuencia', ficha.frecuencia),
    line('Inicia cuando', ficha.inicia_cuando),
    line('Termina cuando', ficha.termina_cuando),
    line('Objetivo', ficha.objetivo),
    line('Proveedores', sipoc.proveedores),
    line('Entradas', sipoc.entradas),
    line('Salidas', sipoc.salidas),
    line('Clientes', sipoc.clientes),
  ].filter(Boolean);
  if (fichaLines.length > 0) parts.push(`Ficha del proceso:\n${fichaLines.join('\n')}`);

  const roles = catalogos.roles.map((r) => r.nombre).slice(0, 80);
  if (roles.length > 0) parts.push(`Roles ya registrados en la organización: ${roles.join('; ')}`);
  const tools = catalogos.herramientas.map((h) => h.nombre).slice(0, 80);
  if (tools.length > 0) parts.push(`Herramientas ya registradas: ${tools.join('; ')}`);

  const pasosConTexto = proceso.pasos.filter((p) => p.actividad.trim());
  if (usarPasosActuales && pasosConTexto.length > 0) {
    const idx = (target: string) => {
      const i = proceso.pasos.findIndex((p) => p.id === target);
      return i >= 0 ? String(i + 1) : target;
    };
    const lista = proceso.pasos
      .map((p, i) => {
        const flujo =
          p.tipo === 'decision'
            ? `si → ${idx(p.si_paso_id) || '—'}, no → ${idx(p.no_paso_id) || '—'}`
            : `siguiente → ${idx(p.siguiente || 'next')}`;
        return `${i + 1}. [${p.tipo}] ${p.actividad || '(vacío)'} | rol: ${p.rol || '—'} | herramienta: ${p.herramienta || '—'} | evidencia: ${p.evidencia || '—'} | ${flujo}`;
      })
      .join('\n');
    parts.push(
      `Pasos capturados hasta ahora (corrígelos y complétalos con la descripción; conserva lo que siga siendo correcto):\n${lista}`
    );
  }
  return parts.join('\n\n');
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

export async function generarPasos(
  client: AiClient | null,
  input: { proceso: ProcesoCompleto; catalogos: Catalogos; descripcion: string; usarPasosActuales: boolean }
): Promise<GenerarPasosResponse> {
  if (!client) {
    throw new AiServiceError(
      'La generación con IA no está configurada: agrega ANTHROPIC_API_KEY (archivo .env o variable de entorno del servidor) y reinicia la API.',
      503
    );
  }
  const descripcion = input.descripcion.trim();
  const tienePasos = input.proceso.pasos.some((p) => p.actividad.trim());
  if (!descripcion && !(input.usarPasosActuales && tienePasos)) {
    throw new AiServiceError('Describe el proceso (o usa los pasos actuales como base) para poder generar los pasos.', 400);
  }
  if (descripcion.length > MAX_DESCRIPCION) {
    throw new AiServiceError('La descripción es demasiado larga (máximo 30,000 caracteres).', 400);
  }

  const contexto = buildContexto(input.proceso, input.catalogos, input.usarPasosActuales);
  const userContent = [
    contexto ? `<contexto>\n${contexto}\n</contexto>` : null,
    descripcion
      ? `<descripcion_del_area>\n${descripcion}\n</descripcion_del_area>`
      : '<descripcion_del_area>(sin descripción nueva: mejora los pasos capturados)</descripcion_del_area>',
    'Genera los pasos del proceso.',
  ]
    .filter(Boolean)
    .join('\n\n');

  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: AI_MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: OUTPUT_SCHEMA },
      },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userContent }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new AiServiceError('La API key de Anthropic no es válida o no tiene permiso para este modelo.', 401);
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AiServiceError('Se alcanzó el límite de uso de la API. Intenta de nuevo en un momento.', 429);
    }
    if (err instanceof Anthropic.BadRequestError) {
      throw new AiServiceError(`La API rechazó la solicitud: ${err.message}`, 502);
    }
    if (err instanceof Anthropic.APIConnectionError) {
      throw new AiServiceError('No se pudo conectar con la API de Anthropic. Revisa la conexión a internet.', 502);
    }
    if (err instanceof Anthropic.APIError) {
      throw new AiServiceError(`Error de la API de Anthropic (${err.status ?? 'sin estado'}). Intenta de nuevo.`, 502);
    }
    throw err;
  }

  if (response.stop_reason === 'refusal') {
    throw new AiServiceError(
      'El modelo no pudo procesar esta descripción. Reformúlala enfocándote en las actividades del proceso.',
      422
    );
  }
  if (response.stop_reason === 'max_tokens') {
    throw new AiServiceError('La respuesta quedó incompleta. Divide la descripción en partes más pequeñas.', 502);
  }

  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let output: ModelOutput;
  try {
    output = JSON.parse(text) as ModelOutput;
  } catch {
    throw new AiServiceError('La respuesta del modelo no tuvo el formato esperado. Intenta de nuevo.', 502);
  }
  if (!Array.isArray(output.pasos) || output.pasos.length === 0) {
    throw new AiServiceError('El modelo no generó pasos. Agrega más detalle a la descripción.', 422);
  }

  return {
    diagrama: {
      formato: DIAGRAM_JSON_FORMAT,
      version: 1,
      nombre: output.nombre_sugerido || input.proceso.ficha.nombre,
      pasos: output.pasos,
    },
    supuestos: Array.isArray(output.supuestos) ? output.supuestos.filter((s) => typeof s === 'string' && s.trim()) : [],
    modelo: response.model,
  };
}
