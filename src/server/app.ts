import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DatabaseSync } from 'node:sqlite';
import { registrarRutasAdmin, soloAdministradora, type AdminConfig } from './auth.js';
import { compuertaApi, registrarRutasAcceso, resolverSesion } from './accesos.js';
import {
  createAreaInline,
  createCatalogoItemInline,
  createEnlace,
  createEntidadInline,
  createProceso,
  deleteEnlace,
  deleteProceso,
  getCatalogos,
  getConnectedChain,
  getProcesoById,
  guardarVersion,
  listAllEnlaces,
  listProcesos,
  restaurarVersion,
  saveProceso,
  ConflictoGuardadoError,
} from './services/procesosService.js';
import { eliminarVersion, getVersion, listVersiones } from './services/versionesService.js';
import {
  buildFichasCsv,
  buildPasosCsv,
  getProcesosByAreaFilter,
} from './services/exportService.js';
import {
  AI_MODEL,
  AiServiceError,
  createAiClient,
  generarPasos,
  type AiClient,
} from './services/aiService.js';
import type {
  ConflictoGuardado,
  EstadoIA,
  GenerarPasosRequest,
  ProcesoCompleto,
  RamaEnlace,
  TipoEnlace,
  TipoProceso,
} from '../shared/types.js';

export interface AppOptions {
  /** Anthropic client for AI features; `null` disables them. Defaults to one built from the environment. */
  aiClient?: AiClient | null;
  /**
   * Quién puede hacer acciones de administradora (borrar procesos). Omitido = cualquiera (desarrollo y pruebas).
   * El resto de la app es abierta: no se pide contraseña para consultar, crear ni editar.
   */
  admin?: AdminConfig;
  /** Reloj inyectable (pruebas de vencimientos). */
  ahora?: () => number;
}

export function createApp(db: DatabaseSync, options: AppOptions = {}) {
  const app = new Hono();
  const admin: AdminConfig = options.admin ?? { tipo: 'todos' };
  const ahora = options.ahora ?? Date.now;
  let aiClient: AiClient | null | undefined = options.aiClient;
  const getAiClient = () => {
    if (aiClient === undefined) aiClient = createAiClient();
    return aiClient;
  };

  app.use('/api/*', cors());

  // Desde aquí, toda la API exige ser administradora o empleado aprobado (salvo las rutas públicas).
  app.use('/api/*', compuertaApi(db, admin, ahora));

  app.get('/api/health', (c) => c.json({ ok: true }));
  registrarRutasAdmin(app, admin, ahora);
  registrarRutasAcceso(app, db, admin, ahora);

  // --- IA ---
  app.get('/api/ia/estado', (c) => {
    const disponible = getAiClient() !== null;
    const estado: EstadoIA = {
      disponible,
      modelo: AI_MODEL,
      motivo: disponible ? undefined : 'Falta configurar ANTHROPIC_API_KEY (archivo .env o variable de entorno del servidor).',
    };
    return c.json(estado);
  });

  app.post('/api/procesos/:id/ia/pasos', async (c) => {
    const proceso = getProcesoById(db, c.req.param('id'));
    if (!proceso) return c.json({ error: 'Proceso no encontrado' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as Partial<GenerarPasosRequest>;
    try {
      const result = await generarPasos(getAiClient(), {
        proceso,
        catalogos: getCatalogos(db),
        descripcion: typeof body.descripcion === 'string' ? body.descripcion : '',
        usarPasosActuales: Boolean(body.usarPasosActuales),
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof AiServiceError) return c.json({ error: err.message }, err.status);
      console.error(err);
      return c.json({ error: 'Error inesperado al generar los pasos.' }, 500);
    }
  });

  // --- Catálogos ---
  app.get('/api/catalogos', (c) => {
    return c.json(getCatalogos(db));
  });

  app.post('/api/catalogos/entidades', async (c) => {
    try {
      const body = (await c.req.json()) as { nombre: string; abreviatura?: string };
      const entidad = createEntidadInline(db, body.nombre, body.abreviatura);
      return c.json(entidad, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/api/catalogos/areas', async (c) => {
    try {
      const body = (await c.req.json()) as { nombre: string; abreviatura?: string };
      const result = createAreaInline(db, body.nombre, body.abreviatura);
      return c.json(result, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/api/catalogos/items', async (c) => {
    try {
      const body = (await c.req.json()) as {
        tipo: 'rol' | 'herramienta' | 'financiador';
        nombre: string;
      };
      const item = createCatalogoItemInline(db, body.tipo, body.nombre);
      return c.json(item, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  // --- Procesos ---
  app.get('/api/procesos', (c) => {
    return c.json(listProcesos(db));
  });

  app.post('/api/procesos', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as {
        nombre?: string;
        entidad_id?: string | null;
        area_id?: string | null;
        tipo?: TipoProceso;
        estado?: 'borrador' | 'en_captura' | 'validado';
        withInitialStep?: boolean;
        creado_por?: string;
      };
      // Quien entró con aprobación queda como autor con el nombre que dio: no puede poner otro.
      const sesion = resolverSesion(db, admin, c, ahora());
      if (sesion.rol === 'usuario') body.creado_por = sesion.nombre;
      const proceso = createProceso(db, body);
      return c.json(proceso, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.get('/api/procesos/:id', (c) => {
    const proc = getProcesoById(db, c.req.param('id'));
    if (!proc) return c.json({ error: 'Proceso no encontrado' }, 404);
    return c.json(proc);
  });

  app.put('/api/procesos/:id', async (c) => {
    try {
      const body = (await c.req.json()) as ProcesoCompleto;
      const updated = saveProceso(db, c.req.param('id'), body);
      return c.json(updated);
    } catch (err) {
      if (err instanceof ConflictoGuardadoError) {
        const actual = getProcesoById(db, err.procesoId);
        if (actual) {
          const conflicto: ConflictoGuardado = { error: err.message, codigo: 'conflicto', actual };
          return c.json(conflicto, 409);
        }
      }
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  // Solo la administradora puede borrar procesos.
  app.delete('/api/procesos/:id', soloAdministradora(admin, ahora), (c) => {
    const result = deleteProceso(db, c.req.param('id'));
    return c.json(result);
  });

  // --- Historial de pasos (versiones del diagrama) ---
  app.get('/api/procesos/:id/versiones', (c) => {
    const id = c.req.param('id');
    if (!getProcesoById(db, id)) return c.json({ error: 'Proceso no encontrado' }, 404);
    return c.json(listVersiones(db, id));
  });

  app.post('/api/procesos/:id/versiones', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { origen?: string; descripcion?: string };
    const origen = body.origen === 'ia' || body.origen === 'importacion' ? body.origen : 'manual';
    try {
      const version = guardarVersion(db, c.req.param('id'), origen, body.descripcion ?? '');
      // null: the steps are empty or identical to the latest version, nothing new to keep.
      return c.json({ version }, version ? 201 : 200);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 404);
    }
  });

  app.get('/api/procesos/:id/versiones/:versionId', (c) => {
    const version = getVersion(db, c.req.param('id'), c.req.param('versionId'));
    if (!version) return c.json({ error: 'Versión no encontrada' }, 404);
    return c.json(version);
  });

  app.post('/api/procesos/:id/versiones/:versionId/restaurar', (c) => {
    try {
      return c.json(restaurarVersion(db, c.req.param('id'), c.req.param('versionId')));
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.delete('/api/procesos/:id/versiones/:versionId', (c) => {
    const ok = eliminarVersion(db, c.req.param('id'), c.req.param('versionId'));
    return ok ? c.json({ ok: true }) : c.json({ error: 'Versión no encontrada' }, 404);
  });

  app.get('/api/procesos/:id/cadena', (c) => {
    const chain = getConnectedChain(db, c.req.param('id'));
    return c.json(chain);
  });

  // --- Enlaces entre procesos ---
  app.get('/api/enlaces', (c) => {
    return c.json(listAllEnlaces(db));
  });

  app.post('/api/enlaces', async (c) => {
    try {
      const body = (await c.req.json()) as {
        origen_proceso_id: string;
        origen_paso_id: string | null;
        rama?: RamaEnlace;
        destino_proceso_id: string;
        tipo_enlace: TipoEnlace;
        nota?: string;
      };
      const enlace = createEnlace(db, body);
      return c.json(enlace, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.delete('/api/enlaces/:id', (c) => {
    deleteEnlace(db, c.req.param('id'));
    return c.json({ ok: true });
  });

  // --- Exportaciones ---
  app.get('/api/export/area', (c) => {
    const area = c.req.query('area') ?? 'all';
    const format = c.req.query('format') ?? 'json';
    const procesos = getProcesosByAreaFilter(db, area);

    if (format === 'fichas-csv') {
      const csv = buildFichasCsv(procesos);
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="fichas-${area}.csv"`,
        },
      });
    }
    if (format === 'pasos-csv') {
      const csv = buildPasosCsv(procesos);
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="pasos-${area}.csv"`,
        },
      });
    }

    return c.json({
      exportado_en: new Date().toISOString(),
      filtro_area: area,
      total_procesos: procesos.length,
      procesos,
    });
  });

  app.get('/api/export/proceso/:id', (c) => {
    const proc = getProcesoById(db, c.req.param('id'));
    if (!proc) return c.json({ error: 'Proceso no encontrado' }, 404);
    const format = c.req.query('format') ?? 'json';
    if (format === 'pasos-csv') {
      const csv = buildPasosCsv([proc]);
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${proc.ficha.codigo || 'proceso'}-pasos.csv"`,
        },
      });
    }
    return c.json(proc);
  });

  return app;
}
