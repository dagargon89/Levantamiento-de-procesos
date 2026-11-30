import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { createDatabase, initSchema } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import type { ProcesoCompleto } from '../src/shared/types.js';

const json = { 'Content-Type': 'application/json' };

function setup() {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const app = createApp(db, { aiClient: null });
  const crear = async (body: Record<string, unknown>) =>
    (await (await app.request('/api/procesos', { method: 'POST', headers: json, body: JSON.stringify(body) })).json()) as ProcesoCompleto;
  const guardar = async (p: ProcesoCompleto) =>
    (await (await app.request(`/api/procesos/${p.ficha.id}`, { method: 'PUT', headers: json, body: JSON.stringify(p) })).json()) as ProcesoCompleto;
  return { db, app, crear, guardar };
}

describe('Nombre de quien creó el proceso', () => {
  it('queda guardado al crear, sin espacios de más', async () => {
    const { crear } = setup();
    const p = await crear({ nombre: 'Compras', creado_por: '  Ana   Pérez ' });
    expect(p.ficha.creado_por).toBe('Ana Pérez');
  });

  it('si no se manda, queda vacío (procesos anteriores o creados por la API)', async () => {
    const { crear, app } = setup();
    expect((await crear({ nombre: 'Sin autor' })).ficha.creado_por).toBe('');
    const ejemplo = (await (await app.request('/api/procesos/proc-ejemplo-fcfn-adm-01')).json()) as ProcesoCompleto;
    expect(ejemplo.ficha.creado_por).toBe('');
  });

  it('se recorta a 80 caracteres y se ignoran valores que no son texto', async () => {
    const { crear } = setup();
    expect((await crear({ creado_por: 'x'.repeat(200) })).ficha.creado_por).toHaveLength(80);
    expect((await crear({ creado_por: 123 })).ficha.creado_por).toBe('');
  });

  it('se puede corregir al guardar el proceso', async () => {
    const { crear, guardar } = setup();
    const p = await crear({ creado_por: 'Ana' });
    const editado = await guardar({ ...p, ficha: { ...p.ficha, creado_por: 'Beto' } });
    expect(editado.ficha.creado_por).toBe('Beto');
  });

  it('si el guardado no trae el campo, conserva el que ya había', async () => {
    const { crear, guardar } = setup();
    const p = await crear({ creado_por: 'Ana' });
    const { creado_por: _quitado, ...fichaSinAutor } = p.ficha;
    const guardado = await guardar({ ...p, ficha: fichaSinAutor as ProcesoCompleto['ficha'] });
    expect(guardado.ficha.creado_por).toBe('Ana');
  });

  it('una base anterior se migra sin perder datos', () => {
    const db = new DatabaseSync(':memory:');
    initSchema(db);
    seedDatabase(db);
    db.exec('ALTER TABLE procesos DROP COLUMN creado_por');
    initSchema(db);
    const fila = db.prepare('SELECT nombre, creado_por FROM procesos WHERE id = ?').get('proc-ejemplo-fcfn-adm-01') as {
      nombre: string;
      creado_por: string;
    };
    expect(fila.creado_por).toBe('');
    expect(fila.nombre).toBeTruthy();
  });
});

describe('Lista de procesos con su autor', () => {
  it('cada proceso de la lista trae quién lo creó (vacío si no se registró)', async () => {
    const { crear, app } = setup();
    const ana = await crear({ nombre: 'De Ana', creado_por: 'Ana Pérez' });
    const sin = await crear({ nombre: 'Sin autor' });
    const lista = (await (await app.request('/api/procesos')).json()) as Array<{ id: string; creado_por: string }>;
    expect(lista.find((p) => p.id === ana.ficha.id)?.creado_por).toBe('Ana Pérez');
    expect(lista.find((p) => p.id === sin.ficha.id)?.creado_por).toBe('');
    expect(lista.find((p) => p.id === 'proc-ejemplo-fcfn-adm-01')?.creado_por).toBe('');
  });

  it('un cambio de autor al guardar se refleja en la lista', async () => {
    const { crear, guardar, app } = setup();
    const p = await crear({ creado_por: 'Ana' });
    await guardar({ ...p, ficha: { ...p.ficha, creado_por: 'Beto Ruiz' } });
    const lista = (await (await app.request('/api/procesos')).json()) as Array<{ id: string; creado_por: string }>;
    expect(lista.find((x) => x.id === p.ficha.id)?.creado_por).toBe('Beto Ruiz');
  });
});
