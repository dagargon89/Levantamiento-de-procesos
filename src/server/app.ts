import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DatabaseSync } from 'node:sqlite';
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
  listAllEnlaces,
  listProcesos,
  saveProceso,
} from './services/procesosService.js';
import {
  buildFichasCsv,
  buildPasosCsv,
  getProcesosByAreaFilter,
} from './services/exportService.js';
import type { ProcesoCompleto, RamaEnlace, TipoEnlace, TipoProceso } from '../shared/types.js';

export function createApp(db: DatabaseSync) {
  const app = new Hono();

  app.use('/api/*', cors());

  app.get('/api/health', (c) => c.json({ ok: true }));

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
      };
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
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.delete('/api/procesos/:id', (c) => {
    const result = deleteProceso(db, c.req.param('id'));
    return c.json(result);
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
