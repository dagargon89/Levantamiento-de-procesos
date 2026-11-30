import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { createDatabase, initSchema } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import { horaLocalDeGuardado, seccionesDistintas } from '../src/shared/conflicto.js';
import type { ConflictoGuardado, ProcesoCompleto } from '../src/shared/types.js';

const ID = 'proc-ejemplo-fcfn-adm-01';
const json = { 'Content-Type': 'application/json' };

function setup() {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const app = createApp(db);
  const get = async () => (await (await app.request(`/api/procesos/${ID}`)).json()) as ProcesoCompleto;
  const put = (p: ProcesoCompleto) =>
    app.request(`/api/procesos/${ID}`, { method: 'PUT', headers: json, body: JSON.stringify(p) });
  return { db, app, get, put };
}

const conNombre = (p: ProcesoCompleto, nombre: string): ProcesoCompleto => ({
  ...p,
  ficha: { ...p.ficha, nombre },
});

describe('Aviso de conflicto al guardar (control de revisión)', () => {
  it('cada guardado sube la revisión y la devuelve al cliente', async () => {
    const { get, put } = setup();
    const inicial = await get();
    expect(inicial.ficha.revision).toBe(1);

    const res = await put(conNombre(inicial, 'Primer cambio'));
    expect(res.status).toBe(200);
    const guardado = (await res.json()) as ProcesoCompleto;
    expect(guardado.ficha.revision).toBe(2);
    expect((await get()).ficha.revision).toBe(2);
  });

  it('guardados consecutivos con la revisión que devolvió el servidor no chocan', async () => {
    const { get, put } = setup();
    let actual = await get();
    for (const nombre of ['Uno', 'Dos', 'Tres']) {
      const res = await put(conNombre(actual, nombre));
      expect(res.status).toBe(200);
      actual = (await res.json()) as ProcesoCompleto;
    }
    expect(actual.ficha.revision).toBe(4);
    expect(actual.ficha.nombre).toBe('Tres');
  });

  it('si otra persona guardó antes, responde 409 con el estado actual y no sobrescribe nada', async () => {
    const { get, put } = setup();
    // Ana y Beto abren el mismo proceso en la misma revisión.
    const deAna = await get();
    const deBeto = await get();

    // Ana guarda primero.
    expect((await put(conNombre(deAna, 'Cambio de Ana'))).status).toBe(200);

    // Beto guarda después, partiendo de la revisión vieja.
    const res = await put(conNombre(deBeto, 'Cambio de Beto'));
    expect(res.status).toBe(409);
    const cuerpo = (await res.json()) as ConflictoGuardado;
    expect(cuerpo.codigo).toBe('conflicto');
    expect(cuerpo.error).toMatch(/otra persona/i);
    expect(cuerpo.actual.ficha.nombre).toBe('Cambio de Ana');
    expect(cuerpo.actual.ficha.revision).toBe(2);

    // Lo de Ana sigue intacto y la revisión no avanzó por el intento rechazado.
    const enBase = await get();
    expect(enBase.ficha.nombre).toBe('Cambio de Ana');
    expect(enBase.ficha.revision).toBe(2);
  });

  it('un guardado rechazado no escribe pasos ni historial', async () => {
    const { get, put } = setup();
    const deAna = await get();
    const deBeto = await get();
    await put(conNombre(deAna, 'Cambio de Ana'));

    const pasosBeto = deBeto.pasos.map((p, i) => ({ ...p, actividad: `Beto ${i}` }));
    const res = await put({ ...deBeto, pasos: pasosBeto });
    expect(res.status).toBe(409);

    const enBase = await get();
    expect(enBase.pasos.map((p) => p.actividad)).toEqual(deAna.pasos.map((p) => p.actividad));
  });

  it('tras un 409 se puede guardar sobre la revisión actual (sobrescribir a propósito)', async () => {
    const { get, put } = setup();
    const deAna = await get();
    const deBeto = await get();
    await put(conNombre(deAna, 'Cambio de Ana'));

    const rechazado = await put(conNombre(deBeto, 'Cambio de Beto'));
    const { actual } = (await rechazado.json()) as ConflictoGuardado;

    // Beto decide conservar lo suyo: reaplica su edición sobre la revisión vigente.
    const reintento = await put({ ...conNombre(deBeto, 'Cambio de Beto'), ficha: { ...deBeto.ficha, nombre: 'Cambio de Beto', revision: actual.ficha.revision } });
    expect(reintento.status).toBe(200);
    const final = (await reintento.json()) as ProcesoCompleto;
    expect(final.ficha.nombre).toBe('Cambio de Beto');
    expect(final.ficha.revision).toBe(3);
  });

  it('restaurar una versión del historial también sube la revisión', async () => {
    const { app, get } = setup();
    const antes = await get();
    const { version } = (await (
      await app.request(`/api/procesos/${ID}/versiones`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ origen: 'manual', descripcion: 'punto' }),
      })
    ).json()) as { version: { id: string } };
    const res = await app.request(`/api/procesos/${ID}/versiones/${version.id}/restaurar`, { method: 'POST' });
    expect(res.status).toBe(200);
    expect((await get()).ficha.revision).toBe(antes.ficha.revision + 1);
  });

  it('una base creada antes de existir `revision` se migra sin perder datos', () => {
    const db = new DatabaseSync(':memory:');
    initSchema(db);
    seedDatabase(db);
    db.exec('ALTER TABLE procesos DROP COLUMN revision');
    const sinColumna = db.prepare('PRAGMA table_info(procesos)').all() as Array<{ name: string }>;
    expect(sinColumna.some((c) => c.name === 'revision')).toBe(false);

    initSchema(db); // lo que pasa al arrancar el servidor nuevo sobre la base vieja
    const fila = db.prepare('SELECT nombre, revision FROM procesos WHERE id = ?').get(ID) as {
      nombre: string;
      revision: number;
    };
    expect(fila.revision).toBe(1);
    expect(fila.nombre).toBeTruthy();
  });
});

describe('Resumen de diferencias entre dos versiones', () => {
  const base = async () => {
    const t = setup();
    return t.get();
  };

  it('no marca nada cuando las dos versiones capturan lo mismo', async () => {
    const a = await base();
    const b = { ...a, ficha: { ...a.ficha, revision: 9, actualizado_en: 'otra' } };
    expect(seccionesDistintas(a, b)).toEqual([]);
  });

  it('señala solo las secciones que difieren', async () => {
    const a = await base();
    const b: ProcesoCompleto = {
      ...a,
      ficha: { ...a.ficha, objetivo: 'Otro objetivo' },
      pasos: a.pasos.slice(0, 2),
      validacion: { ...a.validacion, validado_por: 'Alguien' },
    };
    expect(seccionesDistintas(a, b)).toEqual(['Ficha', 'Pasos', 'Validación']);
  });

  it('convierte la hora UTC del servidor a la hora local', () => {
    expect(horaLocalDeGuardado('2026-11-30 18:05:09')).toMatch(/\d{1,2}:\d{2}/);
    expect(horaLocalDeGuardado('basura')).toBe('');
  });
});
