import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let dbInstance: DatabaseSync | null = null;

export function createDatabase(dbPath?: string): DatabaseSync {
  // DB_PATH permite guardar la base fuera del código (p. ej. en un volumen de Docker).
  const target = dbPath ?? process.env.DB_PATH ?? path.resolve(process.cwd(), 'data', 'procesos.db');
  if (target !== ':memory:') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new DatabaseSync(target);
  db.exec('PRAGMA foreign_keys = ON;');
  if (target !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  initSchema(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = createDatabase();
  }
  return dbInstance;
}

export function setDbForTesting(db: DatabaseSync) {
  dbInstance = db;
}

export function initSchema(db: DatabaseSync): void {
  migrarTipoSustantivoAOperativo(db);

  db.exec(`
    CREATE TABLE IF NOT EXISTS entidades (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      nombre_norm TEXT NOT NULL UNIQUE,
      abreviatura TEXT NOT NULL,
      predefinida INTEGER NOT NULL DEFAULT 0,
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS areas (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      nombre_norm TEXT NOT NULL UNIQUE,
      abreviatura TEXT NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS catalogo_items (
      id TEXT PRIMARY KEY,
      tipo TEXT NOT NULL CHECK(tipo IN ('rol', 'herramienta', 'financiador')),
      nombre TEXT NOT NULL,
      nombre_norm TEXT NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(tipo, nombre_norm)
    );

    CREATE TABLE IF NOT EXISTS prefijo_contadores (
      prefijo TEXT PRIMARY KEY,
      ultimo_consecutivo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS procesos (
      id TEXT PRIMARY KEY,
      codigo TEXT NOT NULL DEFAULT '',
      codigo_congelado INTEGER NOT NULL DEFAULT 0,
      prefijo TEXT NOT NULL DEFAULT '',
      consecutivo INTEGER,
      estado TEXT NOT NULL DEFAULT 'en_captura' CHECK(estado IN ('borrador', 'en_captura', 'validado')),
      es_ejemplo INTEGER NOT NULL DEFAULT 0,
      nombre TEXT NOT NULL DEFAULT '',
      entidad_id TEXT REFERENCES entidades(id) ON DELETE SET NULL,
      area_id TEXT REFERENCES areas(id) ON DELETE SET NULL,
      tipo TEXT NOT NULL DEFAULT 'Operativo' CHECK(tipo IN ('Estratégico', 'Operativo', 'De apoyo')),
      dueno_rol TEXT NOT NULL DEFAULT '',
      suplente_rol TEXT NOT NULL DEFAULT '',
      frecuencia TEXT NOT NULL DEFAULT '',
      inicia_cuando TEXT NOT NULL DEFAULT '',
      termina_cuando TEXT NOT NULL DEFAULT '',
      objetivo TEXT NOT NULL DEFAULT '',

      sipoc_proveedores TEXT NOT NULL DEFAULT '',
      sipoc_entradas TEXT NOT NULL DEFAULT '',
      sipoc_salidas TEXT NOT NULL DEFAULT '',
      sipoc_clientes TEXT NOT NULL DEFAULT '',

      gestion_financiador TEXT NOT NULL DEFAULT '',
      gestion_datos_personales INTEGER NOT NULL DEFAULT 0,
      gestion_datos_detalle TEXT NOT NULL DEFAULT '',
      gestion_indicador TEXT NOT NULL DEFAULT '',

      val_check_diagrama INTEGER NOT NULL DEFAULT 0,
      val_check_roles INTEGER NOT NULL DEFAULT 0,
      val_check_evidencias INTEGER NOT NULL DEFAULT 0,
      val_check_suplente INTEGER NOT NULL DEFAULT 0,
      val_validado_por TEXT NOT NULL DEFAULT '',
      val_fecha TEXT NOT NULL DEFAULT '',

      creado_en TEXT NOT NULL DEFAULT (datetime('now')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
      -- Sube en cada guardado: detecta que otra persona guardó antes (control de concurrencia optimista).
      revision INTEGER NOT NULL DEFAULT 1,
      -- Nombre de quien creó el proceso (texto libre: no hay cuentas de usuario).
      creado_por TEXT NOT NULL DEFAULT ''
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_procesos_prefijo_consecutivo
      ON procesos(prefijo, consecutivo)
      WHERE prefijo != '' AND consecutivo IS NOT NULL;

    CREATE TABLE IF NOT EXISTS proceso_entidades_red (
      proceso_id TEXT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
      entidad_id TEXT NOT NULL REFERENCES entidades(id) ON DELETE CASCADE,
      PRIMARY KEY (proceso_id, entidad_id)
    );

    CREATE TABLE IF NOT EXISTS pasos (
      id TEXT PRIMARY KEY,
      proceso_id TEXT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
      orden INTEGER NOT NULL,
      tipo TEXT NOT NULL DEFAULT 'tarea' CHECK(tipo IN ('tarea', 'decision')),
      actividad TEXT NOT NULL DEFAULT '',
      rol TEXT NOT NULL DEFAULT '',
      herramienta TEXT NOT NULL DEFAULT '',
      evidencia TEXT NOT NULL DEFAULT '',
      automatizable INTEGER NOT NULL DEFAULT 0,
      siguiente TEXT NOT NULL DEFAULT 'next',
      si_paso_id TEXT NOT NULL DEFAULT '',
      no_paso_id TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_pasos_proceso ON pasos(proceso_id, orden);

    CREATE TABLE IF NOT EXISTS excepciones (
      id TEXT PRIMARY KEY,
      proceso_id TEXT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
      orden INTEGER NOT NULL,
      situacion TEXT NOT NULL DEFAULT '',
      accion TEXT NOT NULL DEFAULT '',
      rol_decide TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_excepciones_proceso ON excepciones(proceso_id, orden);

    CREATE TABLE IF NOT EXISTS enlaces_proceso (
      id TEXT PRIMARY KEY,
      origen_proceso_id TEXT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
      origen_paso_id TEXT REFERENCES pasos(id) ON DELETE CASCADE,
      rama TEXT NOT NULL DEFAULT 'default' CHECK(rama IN ('default', 'si', 'no')),
      destino_proceso_id TEXT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
      tipo_enlace TEXT NOT NULL DEFAULT 'continua' CHECK(tipo_enlace IN ('continua', 'subproceso', 'alimenta')),
      nota TEXT NOT NULL DEFAULT '',
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_enlaces_origen ON enlaces_proceso(origen_proceso_id);
    CREATE INDEX IF NOT EXISTS idx_enlaces_destino ON enlaces_proceso(destino_proceso_id);
    -- Deleting a step cascades through enlaces_proceso.origen_paso_id: index it to avoid full scans.
    CREATE INDEX IF NOT EXISTS idx_enlaces_origen_paso ON enlaces_proceso(origen_paso_id);
    CREATE INDEX IF NOT EXISTS idx_procesos_area ON procesos(area_id);
    CREATE INDEX IF NOT EXISTS idx_procesos_entidad ON procesos(entidad_id);

    -- Historial de pasos (el diagrama): instantáneas para poder regresar a un diseño anterior.
    CREATE TABLE IF NOT EXISTS pasos_versiones (
      id TEXT PRIMARY KEY,
      proceso_id TEXT NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
      origen TEXT NOT NULL CHECK(origen IN ('manual', 'auto', 'importacion', 'ia', 'restauracion')),
      descripcion TEXT NOT NULL DEFAULT '',
      num_pasos INTEGER NOT NULL,
      pasos_json TEXT NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pasos_versiones_proceso ON pasos_versiones(proceso_id, creado_en);

    -- Acceso por invitación: cada dispositivo que pide entrar queda aquí hasta que el administrador decide.
    CREATE TABLE IF NOT EXISTS accesos (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      estado TEXT NOT NULL CHECK(estado IN ('pendiente', 'aprobado', 'rechazado', 'revocado')),
      secreto_hash TEXT NOT NULL,
      dispositivo TEXT NOT NULL DEFAULT '',
      creado_en TEXT NOT NULL,
      resuelto_en TEXT,
      expira_en TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_accesos_estado ON accesos(estado);

    -- Una sola invitación vigente a la vez (la del QR); generar otra invalida la anterior.
    CREATE TABLE IF NOT EXISTS invitacion (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      token TEXT NOT NULL,
      creado_en TEXT NOT NULL,
      expira_en TEXT NOT NULL
    );
  `);

  // Bases creadas antes de existir estas columnas: se agregan sin tocar los datos.
  agregarColumnaSiFalta(db, 'procesos', 'revision', 'INTEGER NOT NULL DEFAULT 1');
  agregarColumnaSiFalta(db, 'procesos', 'creado_por', "TEXT NOT NULL DEFAULT ''");
}

function agregarColumnaSiFalta(db: DatabaseSync, tabla: string, columna: string, definicion: string): void {
  const columnas = db.prepare(`PRAGMA table_info(${tabla})`).all() as Array<{ name: string }>;
  if (!columnas.some((c) => c.name === columna)) {
    db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
  }
}

/**
 * El tipo «Sustantivo» pasó a llamarse «Operativo». SQLite no permite cambiar un CHECK con ALTER TABLE,
 * así que las bases anteriores se reconstruyen con el procedimiento oficial: tabla nueva, copiar, borrar
 * la vieja y renombrar. Con las llaves foráneas apagadas para que borrar la tabla vieja no arrastre
 * (ON DELETE CASCADE) los pasos, excepciones y enlaces de cada proceso. Todo en una transacción.
 */
function migrarTipoSustantivoAOperativo(db: DatabaseSync): void {
  const fila = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'procesos'").get() as
    | { sql: string }
    | undefined;
  if (!fila || !fila.sql.includes("'Sustantivo'")) return;

  const columnas = (db.prepare('PRAGMA table_info(procesos)').all() as Array<{ name: string }>).map((c) => c.name);
  const seleccion = columnas
    .map((c) => (c === 'tipo' ? "CASE tipo WHEN 'Sustantivo' THEN 'Operativo' ELSE tipo END" : c))
    .join(', ');
  const sqlNueva = fila.sql
    .replace(/^CREATE TABLE\s+"?procesos"?/i, 'CREATE TABLE procesos_nueva')
    .replaceAll("'Sustantivo'", "'Operativo'");

  db.exec('PRAGMA foreign_keys = OFF'); // no surte efecto dentro de una transacción: va antes de BEGIN
  try {
    db.exec('BEGIN');
    try {
      db.exec('DROP TABLE IF EXISTS procesos_nueva');
      db.exec(sqlNueva);
      db.exec(`INSERT INTO procesos_nueva (${columnas.join(', ')}) SELECT ${seleccion} FROM procesos`);
      db.exec('DROP TABLE procesos');
      db.exec('ALTER TABLE procesos_nueva RENAME TO procesos');
      const huerfanos = db.prepare('PRAGMA foreign_key_check').all();
      if (huerfanos.length > 0) throw new Error('La migración del tipo de proceso dejó referencias rotas; se canceló.');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}
