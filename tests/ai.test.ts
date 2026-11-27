import { describe, expect, it } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { createDatabase } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import type { AiClient } from '../src/server/services/aiService.js';
import { importDiagram } from '../src/shared/diagramImport.js';
import type { EstadoIA, GenerarPasosResponse } from '../src/shared/types.js';

const PROCESO_ID = 'proc-ejemplo-fcfn-adm-01';

const MODEL_OUTPUT = {
  nombre_sugerido: 'Comprobación de gastos',
  pasos: [
    { id: 1, tipo: 'tarea', actividad: 'Reunir comprobantes', rol: 'Coordinación de proyecto', herramienta: 'Correo', evidencia: 'Correo con comprobantes', automatizable: false, siguiente: 'next', si: '', no: '' },
    { id: 2, tipo: 'decision', actividad: '¿Están completos?', rol: 'Coordinación administrativa', herramienta: '', evidencia: '', automatizable: false, siguiente: 'next', si: '4', no: '3' },
    { id: 3, tipo: 'tarea', actividad: 'Solicitar faltantes', rol: 'Coordinación administrativa', herramienta: 'Correo', evidencia: 'Solicitud enviada', automatizable: true, siguiente: '1', si: '', no: '' },
    { id: 4, tipo: 'tarea', actividad: 'Registrar en contabilidad', rol: 'Coordinación administrativa', herramienta: 'Sistema contable', evidencia: 'Póliza', automatizable: false, siguiente: 'fin', si: '', no: '' },
  ],
  supuestos: ['¿Quién autoriza el expediente antes de enviarlo?'],
};

type CreateParams = Anthropic.Beta.MessageCreateParamsNonStreaming;

function fakeClient(respond: (params: CreateParams) => Partial<Anthropic.Beta.BetaMessage> | Error) {
  const calls: CreateParams[] = [];
  const client = {
    beta: {
      messages: {
        create: async (params: CreateParams) => {
          calls.push(params);
          const r = respond(params);
          if (r instanceof Error) throw r;
          return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [], ...r };
        },
      },
    },
  } as unknown as AiClient;
  return { client, calls };
}

const textResponse = (obj: unknown): Partial<Anthropic.Beta.BetaMessage> => ({
  content: [{ type: 'text', text: JSON.stringify(obj), citations: null } as Anthropic.Beta.BetaTextBlock],
});

function setup(aiClient: AiClient | null) {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  return createApp(db, { aiClient });
}

const generar = (app: ReturnType<typeof setup>, body: unknown) =>
  app.request(`/api/procesos/${PROCESO_ID}/ia/pasos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('Generación de pasos con IA', () => {
  it('informa que la IA no está disponible sin credenciales', async () => {
    const app = setup(null);
    const estado = (await (await app.request('/api/ia/estado')).json()) as EstadoIA;
    expect(estado.disponible).toBe(false);
    expect(estado.modelo).toBe('claude-sonnet-5-5');
    const res = await generar(app, { descripcion: 'algo' });
    expect(res.status).toBe(503);
  });

  it('pide a Sonnet 5.5 una salida estructurada con el contexto del proceso y devuelve un diagrama importable', async () => {
    const { client, calls } = fakeClient(() => textResponse(MODEL_OUTPUT));
    const app = setup(client);

    const res = await generar(app, { descripcion: 'Juntan comprobantes y administración los revisa.', usarPasosActuales: true });
    expect(res.status).toBe(200);
    const body = (await res.json()) as GenerarPasosResponse;

    const params = calls[0];
    expect(params.model).toBe('claude-sonnet-5-5');
    expect(params.fallbacks).toBe('default');
    expect(params.betas).toContain('server-side-fallback-2026-07-01');
    expect(params.output_config?.format?.type).toBe('json_schema');
    const prompt = JSON.stringify(params.messages);
    expect(prompt).toContain('Comprobación de gastos de proyecto'); // ficha
    expect(prompt).toContain('Pasos capturados hasta ahora'); // existing steps as base
    expect(prompt).toContain('Juntan comprobantes');

    expect(body.supuestos).toEqual(MODEL_OUTPUT.supuestos);
    const imported = importDiagram(JSON.stringify(body.diagrama));
    expect(imported.warnings).toEqual([]);
    const [p1, p2, p3, p4] = imported.pasos;
    expect(p1.siguiente).toBe('next');
    expect(p2).toMatchObject({ tipo: 'decision', si_paso_id: p4.id, no_paso_id: p3.id });
    expect(p3.siguiente).toBe(p1.id);
    expect(p4.siguiente).toBe('fin');
  });

  it('no incluye los pasos actuales si no se pide', async () => {
    const { client, calls } = fakeClient(() => textResponse(MODEL_OUTPUT));
    await generar(setup(client), { descripcion: 'Proceso nuevo' });
    expect(JSON.stringify(calls[0].messages)).not.toContain('Pasos capturados hasta ahora');
  });

  it('valida la descripción antes de llamar a la API', async () => {
    const { client, calls } = fakeClient(() => textResponse(MODEL_OUTPUT));
    const res = await generar(setup(client), { descripcion: '   ' });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('traduce rechazos y errores de la API a mensajes claros', async () => {
    const refusal = fakeClient(() => ({ stop_reason: 'refusal', content: [] }));
    expect((await generar(setup(refusal.client), { descripcion: 'x' })).status).toBe(422);

    const auth = fakeClient(
      () => new Anthropic.AuthenticationError(401, { type: 'error' }, 'invalid x-api-key', new Headers())
    );
    const authRes = await generar(setup(auth.client), { descripcion: 'x' });
    expect(authRes.status).toBe(401);
    expect(((await authRes.json()) as { error: string }).error).toMatch(/API key/);

    const truncated = fakeClient(() => ({ stop_reason: 'max_tokens', content: [] }));
    expect((await generar(setup(truncated.client), { descripcion: 'x' })).status).toBe(502);

    const garbage = fakeClient(() => ({ content: [{ type: 'text', text: 'no es json', citations: null }] as Anthropic.Beta.BetaTextBlock[] }));
    expect((await generar(setup(garbage.client), { descripcion: 'x' })).status).toBe(502);
  });
});
