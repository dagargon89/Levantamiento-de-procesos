import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import { MAX_VERSIONES } from '../src/server/services/versionesService.js';
import type { ProcesoCompleto, VersionPasos, VersionPasosDetalle } from '../src/shared/types.js';

const ID = 'proc-ejemplo-fcfn-adm-01';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

function setup() {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const app = createApp(db, { aiClient: null });
  const get = async <T>(url: string) => (await (await app.request(url)).json()) as T;
  const send = (url: string, method: string, body?: unknown) =>
    app.request(url, { method, headers: JSON_HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
  return {
    db,
    app,
    getProceso: () => get<ProcesoCompleto>(`/api/procesos/${ID}`),
    versiones: () => get<VersionPasos[]>(`/api/procesos/${ID}/versiones`),
    save: (p: ProcesoCompleto) => send(`/api/procesos/${ID}`, 'PUT', p),
    send,
  };
}

const sinOrden = (p: ProcesoCompleto) => p.pasos.map(({ orden: _o, ...rest }) => rest);

describe('Historial de pasos (versiones del diagrama)', () => {
  it('guarda una versión manual con su nombre y la devuelve con sus pasos', async () => {
    const t = setup();
    const res = await t.send(`/api/procesos/${ID}/versiones`, 'POST', { descripcion: 'Antes de la junta' });
    expect(res.status).toBe(201);
    const [v] = await t.versiones();
    expect(v).toMatchObject({ origen: 'manual', descripcion: 'Antes de la junta', num_pasos: 6 });
    const detalle = (await (await t.app.request(`/api/procesos/${ID}/versiones/${v.id}`)).json()) as VersionPasosDetalle;
    expect(detalle.pasos).toEqual((await t.getProceso()).pasos);
  });

  it('al guardar cambios en los pasos conserva automáticamente el diseño anterior (máximo uno cada 10 min)', async () => {
    const t = setup();
    const original = await t.getProceso();

    // Editing only the ficha does not create a version. Each save starts from the revision the previous one returned.
    const tras1 = (await (await t.save({ ...original, ficha: { ...original.ficha, objetivo: 'Otro objetivo' } })).json()) as ProcesoCompleto;
    expect(await t.versiones()).toHaveLength(0);

    const res2 = await t.save({ ...tras1, pasos: original.pasos.slice(0, 3) });
    expect(res2.status).toBe(200);
    const tras2 = (await res2.json()) as ProcesoCompleto;
    let versiones = await t.versiones();
    expect(versiones).toHaveLength(1);
    expect(versiones[0]).toMatchObject({ origen: 'auto', num_pasos: 6 });

    // A second change right away does not pile up another snapshot.
    expect((await t.save({ ...tras2, pasos: tras2.pasos.slice(0, 2) })).status).toBe(200);
    versiones = await t.versiones();
    expect(versiones).toHaveLength(1);
  });

  it('restaura una versión y guarda antes el diseño actual para poder deshacerlo', async () => {
    const t = setup();
    const original = await t.getProceso();
    await t.send(`/api/procesos/${ID}/versiones`, 'POST', { origen: 'ia', descripcion: 'Antes de aplicar IA' });
    const [antesIA] = await t.versiones();

    const generado = {
      ...original,
      pasos: [{ ...original.pasos[0], id: 'p-nuevo-1', actividad: 'Paso generado', siguiente: 'fin' }],
    };
    await t.save(generado);
    expect((await t.getProceso()).pasos).toHaveLength(1);

    const res = await t.send(`/api/procesos/${ID}/versiones/${antesIA.id}/restaurar`, 'POST');
    expect(res.status).toBe(200);
    const restaurado = (await res.json()) as ProcesoCompleto;
    expect(sinOrden(restaurado)).toEqual(sinOrden(original));

    const [ultima] = await t.versiones();
    expect(ultima).toMatchObject({ origen: 'restauracion', num_pasos: 1 });

    // Undo the restore.
    await t.send(`/api/procesos/${ID}/versiones/${ultima.id}/restaurar`, 'POST');
    expect((await t.getProceso()).pasos.map((p) => p.actividad)).toEqual(['Paso generado']);
  });

  it('al restaurar convierte en flujo normal los enlaces a otros procesos que ya no existen', async () => {
    const t = setup();
    const otro = (await (
      await t.send('/api/procesos', 'POST', { nombre: 'Otro', withInitialStep: false })
    ).json()) as ProcesoCompleto;
    const original = await t.getProceso();
    const pasoId = original.pasos[0].id;
    const linkRes = await t.send('/api/enlaces', 'POST', {
      origen_proceso_id: ID,
      origen_paso_id: pasoId,
      destino_proceso_id: otro.ficha.id,
      tipo_enlace: 'continua',
    });
    const link = (await linkRes.json()) as { id: string };
    await t.send(`/api/procesos/${ID}/versiones`, 'POST', { descripcion: 'Con enlace' });
    const [conEnlace] = await t.versiones();
    await t.send(`/api/enlaces/${link.id}`, 'DELETE');

    const restaurado = (await (
      await t.send(`/api/procesos/${ID}/versiones/${conEnlace.id}/restaurar`, 'POST')
    ).json()) as ProcesoCompleto;
    expect(restaurado.pasos[0].siguiente).toBe('next');
  });

  it('no permite que un guardado tome pasos de otro proceso', async () => {
    const t = setup();
    const original = await t.getProceso();
    const otro = (await (
      await t.send('/api/procesos', 'POST', { nombre: 'Otro', withInitialStep: false })
    ).json()) as ProcesoCompleto;
    const res = await t.app.request(`/api/procesos/${otro.ficha.id}`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ ...otro, pasos: [original.pasos[0]] }),
    });
    expect(res.status).toBe(400);
    expect((await t.getProceso()).pasos).toEqual(original.pasos);
  });

  it(`conserva como máximo ${MAX_VERSIONES} versiones por proceso`, async () => {
    const t = setup();
    for (let i = 0; i < MAX_VERSIONES + 5; i++) {
      await t.send(`/api/procesos/${ID}/versiones`, 'POST', { descripcion: `v${i}` });
    }
    const versiones = await t.versiones();
    expect(versiones).toHaveLength(MAX_VERSIONES);
    expect(versiones[0].descripcion).toBe(`v${MAX_VERSIONES + 4}`);
    expect(versiones.at(-1)!.descripcion).toBe('v5');
  });

  it('elimina una versión', async () => {
    const t = setup();
    await t.send(`/api/procesos/${ID}/versiones`, 'POST', {});
    const [v] = await t.versiones();
    expect((await t.send(`/api/procesos/${ID}/versiones/${v.id}`, 'DELETE')).status).toBe(200);
    expect(await t.versiones()).toHaveLength(0);
  });
});
