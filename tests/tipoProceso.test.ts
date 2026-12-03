import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabase, initSchema } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import { AYUDA_TIPO_PROCESO, TIPOS_PROCESO, type ProcesoCompleto } from '../src/shared/types.js';

const json = { 'Content-Type': 'application/json' };

describe('Tipo de proceso: Operativo', () => {
  it('los tipos son Estratégico, Operativo y De apoyo, y cada uno tiene su texto de ayuda', () => {
    expect(TIPOS_PROCESO).toEqual(['Estratégico', 'Operativo', 'De apoyo']);
    for (const t of TIPOS_PROCESO) {
      expect(AYUDA_TIPO_PROCESO[t].resumen.length).toBeGreaterThan(20);
      expect(AYUDA_TIPO_PROCESO[t].ejemplos).toBeTruthy();
      expect(AYUDA_TIPO_PROCESO[t].pregunta).toBeTruthy();
    }
  });

  it('un proceso nuevo queda como Operativo y se puede cambiar', async () => {
    const db = createDatabase(':memory:');
    seedDatabase(db);
    const app = createApp(db, { aiClient: null });
    const p = (await (await app.request('/api/procesos', { method: 'POST', headers: json, body: '{}' })).json()) as ProcesoCompleto;
    expect(p.ficha.tipo).toBe('Operativo');
    const res = await app.request(`/api/procesos/${p.ficha.id}`, {
      method: 'PUT',
      headers: json,
      body: JSON.stringify({ ...p, ficha: { ...p.ficha, tipo: 'Estratégico' } }),
    });
    expect(((await res.json()) as ProcesoCompleto).ficha.tipo).toBe('Estratégico');
  });

  it('no acepta el nombre anterior «Sustantivo»', () => {
    const db = createDatabase(':memory:');
    expect(() => db.prepare("INSERT INTO procesos (id, tipo) VALUES ('x', 'Sustantivo')").run()).toThrow();
    expect(() => db.prepare("INSERT INTO procesos (id, tipo) VALUES ('y', 'Operativo')").run()).not.toThrow();
  });
});

describe('Migración de «Sustantivo» a «Operativo» en una base anterior', () => {
  /** Crea una base en archivo con el esquema viejo (CHECK con «Sustantivo») y datos en cada tabla hija. */
  function baseAnterior() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipo-'));
    const archivo = path.join(dir, 'vieja.db');
    const nueva = new DatabaseSync(archivo);
    initSchema(nueva);
    seedDatabase(nueva);
    nueva.exec("PRAGMA writable_schema = ON");
    nueva.exec(
      "UPDATE sqlite_master SET sql = replace(sql, 'Operativo', 'Sustantivo') WHERE type = 'table' AND name = 'procesos'"
    );
    nueva.exec('PRAGMA writable_schema = OFF');
    nueva.close();

    const vieja = new DatabaseSync(archivo);
    vieja.exec('PRAGMA foreign_keys = ON');
    vieja.exec("UPDATE procesos SET tipo = 'Sustantivo' WHERE id = 'proc-ejemplo-fcfn-adm-01'");
    vieja.exec(
      "INSERT INTO procesos (id, nombre, tipo, creado_por, revision) VALUES ('proc-a', 'A', 'Sustantivo', 'Ana', 7), ('proc-b', 'B', 'Estratégico', 'Beto', 3)"
    );
    vieja.exec(
      "INSERT INTO pasos (id, proceso_id, orden, tipo, actividad) VALUES ('paso-a1', 'proc-a', 1, 'tarea', 'Hacer algo'), ('paso-a2', 'proc-a', 2, 'tarea', 'Y luego esto')"
    );
    vieja.exec("INSERT INTO excepciones (id, proceso_id, orden, situacion) VALUES ('exc-a', 'proc-a', 1, 'Si falla')");
    vieja.exec("INSERT INTO enlaces_proceso (id, origen_proceso_id, destino_proceso_id) VALUES ('enl-ab', 'proc-a', 'proc-b')");
    expect(() => vieja.prepare("INSERT INTO procesos (id, tipo) VALUES ('z', 'Operativo')").run()).toThrow();
    return { vieja, dir };
  }

  const contar = (db: DatabaseSync, tabla: string) =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n;

  it('renombra el tipo, conserva todos los datos y deja el esquema nuevo', () => {
    const { vieja, dir } = baseAnterior();
    const antes = {
      procesos: contar(vieja, 'procesos'),
      pasos: contar(vieja, 'pasos'),
      excepciones: contar(vieja, 'excepciones'),
      enlaces: contar(vieja, 'enlaces_proceso'),
    };

    initSchema(vieja);

    expect(contar(vieja, 'procesos')).toBe(antes.procesos);
    expect(contar(vieja, 'pasos')).toBe(antes.pasos);
    expect(contar(vieja, 'excepciones')).toBe(antes.excepciones);
    expect(contar(vieja, 'enlaces_proceso')).toBe(antes.enlaces);
    expect(vieja.prepare("SELECT COUNT(*) AS n FROM procesos WHERE tipo = 'Sustantivo'").get()).toEqual({ n: 0 });
    const a = vieja.prepare("SELECT tipo, creado_por, revision FROM procesos WHERE id = 'proc-a'").get();
    expect(a).toEqual({ tipo: 'Operativo', creado_por: 'Ana', revision: 7 });
    expect(vieja.prepare("SELECT tipo FROM procesos WHERE id = 'proc-b'").get()).toEqual({ tipo: 'Estratégico' });
    expect(vieja.prepare("SELECT tipo FROM procesos WHERE id = 'proc-ejemplo-fcfn-adm-01'").get()).toEqual({ tipo: 'Operativo' });

    // Esquema nuevo: acepta Operativo, rechaza Sustantivo, el valor por omisión es Operativo.
    expect(() => vieja.prepare("INSERT INTO procesos (id, tipo) VALUES ('n1', 'Sustantivo')").run()).toThrow();
    vieja.prepare("INSERT INTO procesos (id) VALUES ('n2')").run();
    expect(vieja.prepare("SELECT tipo FROM procesos WHERE id = 'n2'").get()).toEqual({ tipo: 'Operativo' });

    // Las llaves foráneas siguen activas y las tablas hijas siguen enlazadas (borrar en cascada funciona).
    expect(vieja.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    expect(vieja.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    vieja.prepare("DELETE FROM procesos WHERE id = 'proc-a'").run();
    expect(vieja.prepare("SELECT COUNT(*) AS n FROM pasos WHERE proceso_id = 'proc-a'").get()).toEqual({ n: 0 });
    expect(vieja.prepare("SELECT COUNT(*) AS n FROM enlaces_proceso WHERE id = 'enl-ab'").get()).toEqual({ n: 0 });

    // Los índices se recrearon.
    const indices = (vieja.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'procesos'").all() as Array<{ name: string }>).map((i) => i.name);
    expect(indices).toEqual(expect.arrayContaining(['idx_procesos_prefijo_consecutivo', 'idx_procesos_area', 'idx_procesos_entidad']));
    vieja.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }, 30_000);

  it('es idempotente: repetir el arranque no cambia nada', () => {
    const { vieja, dir } = baseAnterior();
    initSchema(vieja);
    const despues = vieja.prepare('SELECT id, tipo, revision, creado_por FROM procesos ORDER BY id').all();
    initSchema(vieja);
    initSchema(vieja);
    expect(vieja.prepare('SELECT id, tipo, revision, creado_por FROM procesos ORDER BY id').all()).toEqual(despues);
    vieja.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }, 30_000);
});
