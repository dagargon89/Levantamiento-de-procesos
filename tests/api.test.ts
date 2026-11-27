import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import { exportDiagramJson, importDiagram } from '../src/shared/diagramImport.js';
import type { ProcesoCompleto } from '../src/shared/types.js';

function setupTestApp() {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const app = createApp(db);
  return { db, app };
}

describe('API + SQLite Integración', () => {
  it('precarga catálogos y proceso de ejemplo FCFN-ADM-01', async () => {
    const { app } = setupTestApp();
    const res = await app.request('/api/procesos');
    expect(res.status).toBe(200);
    const list = (await res.json()) as Array<{ codigo: string; es_ejemplo: boolean }>;
    expect(list).toHaveLength(1);
    expect(list[0].codigo).toBe('FCFN-ADM-01');
    expect(list[0].es_ejemplo).toBe(true);
  });

  it('crea entidades y áreas inline sin duplicar por acentos ni mayúsculas', async () => {
    const { app } = setupTestApp();
    const r1 = await app.request('/api/catalogos/entidades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: 'Empresa  Chihuahua Norte' }),
    });
    expect(r1.status).toBe(201);
    const e1 = (await r1.json()) as { id: string; nombre: string; abreviatura: string };
    expect(e1.nombre).toBe('Empresa Chihuahua Norte');
    expect(e1.abreviatura).toBe('ECN');

    const r2 = await app.request('/api/catalogos/entidades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: 'empresa chihuahua norte' }),
    });
    const e2 = (await r2.json()) as { id: string };
    expect(e2.id).toBe(e1.id);
  });

  it('nunca reutiliza consecutivos al eliminar el proceso más alto y crea uno en blanco si borra el último', async () => {
    const { app } = setupTestApp();
    // Create second process in FCFN-ADM -> should get FCFN-ADM-02
    const c1 = await app.request('/api/procesos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: 'Temp', entidad_id: 'ent-fcfn', area_id: 'area-adm' }),
    });
    const p2 = (await c1.json()) as { ficha: { id: string; codigo: string } };
    expect(p2.ficha.codigo).toBe('FCFN-ADM-02');

    // Delete FCFN-ADM-02
    await app.request(`/api/procesos/${p2.ficha.id}`, { method: 'DELETE' });

    // Create another in FCFN-ADM -> must be FCFN-ADM-03 (never reuse 02!)
    const c2 = await app.request('/api/procesos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: 'Nuevo', entidad_id: 'ent-fcfn', area_id: 'area-adm' }),
    });
    const p3 = (await c2.json()) as { ficha: { id: string; codigo: string } };
    expect(p3.ficha.codigo).toBe('FCFN-ADM-03');

    // Delete both remaining processes -> deleting last auto-creates a blank one
    await app.request(`/api/procesos/${p3.ficha.id}`, { method: 'DELETE' });
    const delLast = await app.request('/api/procesos/proc-ejemplo-fcfn-adm-01', {
      method: 'DELETE',
    });
    const { nextProcesoId } = (await delLast.json()) as { nextProcesoId: string };
    expect(nextProcesoId).toBeTruthy();

    const listAfter = (await (await app.request('/api/procesos')).json()) as unknown[];
    expect(listAfter).toHaveLength(1);
  });

  it('permite enlazar procesos de áreas distintas, consultar la cadena unida y exportar CSV con destinos resueltos', async () => {
    const { app } = setupTestApp();

    // Create process in Proyectos
    const resNew = await app.request('/api/procesos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre: 'Solicitud de gasto',
        entidad_id: 'ent-fcfn',
        area_id: 'area-pro',
      }),
    });
    const procPro = (await resNew.json()) as {
      ficha: { id: string; codigo: string };
      pasos: Array<{ id: string }>;
    };
    expect(procPro.ficha.codigo).toBe('FCFN-PRO-01');

    // Link step 1 of Proyectos -> FCFN-ADM-01 (Administración)
    const resLink = await app.request('/api/enlaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origen_proceso_id: procPro.ficha.id,
        origen_paso_id: procPro.pasos[0].id,
        destino_proceso_id: 'proc-ejemplo-fcfn-adm-01',
        tipo_enlace: 'continua',
      }),
    });
    expect(resLink.status).toBe(201);

    // Query connected chain from Administration process
    const resChain = await app.request('/api/procesos/proc-ejemplo-fcfn-adm-01/cadena');
    const chain = (await resChain.json()) as {
      processes: Array<{ ficha: { codigo: string } }>;
      links: unknown[];
    };
    expect(chain.processes.map((p) => p.ficha.codigo)).toEqual(['FCFN-PRO-01', 'FCFN-ADM-01']);
    expect(chain.links).toHaveLength(1);

    // Export CSV pasos and verify resolved continua_en (numbers & link code, never raw "next")
    const csvRes = await app.request('/api/export/area?area=all&format=pasos-csv');
    const csvText = await csvRes.text();
    expect(csvText).toContain('→ FCFN-ADM-01 (Administración)');
    expect(csvText).toContain(',Fin,');
    expect(csvText).not.toContain(',next,');
  });

  it('importa el JSON exportado de un proceso en otro sin tocar el original', async () => {
    const { app } = setupTestApp();
    const json = { 'Content-Type': 'application/json' };
    const original = (await (await app.request('/api/procesos/proc-ejemplo-fcfn-adm-01')).json()) as ProcesoCompleto;

    const exported = JSON.stringify(exportDiagramJson(original));
    const imported = importDiagram(exported);

    const created = (await (
      await app.request('/api/procesos', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ nombre: 'Copia importada', withInitialStep: false }),
      })
    ).json()) as ProcesoCompleto;
    const saveRes = await app.request(`/api/procesos/${created.ficha.id}`, {
      method: 'PUT',
      headers: json,
      body: JSON.stringify({ ...created, pasos: imported.pasos }),
    });
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as ProcesoCompleto;

    const after = (await (await app.request('/api/procesos/proc-ejemplo-fcfn-adm-01')).json()) as ProcesoCompleto;
    expect(after.pasos).toEqual(original.pasos);
    expect(saved.pasos.map((p) => p.actividad)).toEqual(original.pasos.map((p) => p.actividad));
    const originalIds = new Set(original.pasos.map((p) => p.id));
    expect(saved.pasos.some((p) => originalIds.has(p.id))).toBe(false);
  });

  it('revierte todo el guardado si falla una escritura (transacción)', async () => {
    const { app } = setupTestApp();
    const original = (await (await app.request('/api/procesos/proc-ejemplo-fcfn-adm-01')).json()) as ProcesoCompleto;
    const broken = {
      ...original,
      ficha: { ...original.ficha, nombre: 'Nombre que no debe guardarse' },
      pasos: [...original.pasos, { ...original.pasos[0], id: 'paso-invalido', tipo: 'otro' }],
    };
    const res = await app.request(`/api/procesos/${original.ficha.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(broken),
    });
    expect(res.status).toBe(400);
    const after = (await (await app.request('/api/procesos/proc-ejemplo-fcfn-adm-01')).json()) as ProcesoCompleto;
    expect(after.ficha.nombre).toBe(original.ficha.nombre);
    expect(after.pasos).toEqual(original.pasos);
  });
});
