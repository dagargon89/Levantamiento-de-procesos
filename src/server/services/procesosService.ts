import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import crypto from 'node:crypto';
import { idList, prepared, withTransaction } from '../db/stmt.js';
import { crearVersion, getVersion, snapshotAntesDeGuardar } from './versionesService.js';
import {
  buildPrefix,
  cleanDisplayName,
  computeAreaAbbr,
  computeEntityAbbr,
  formatCode,
  normalizeText,
} from '../../shared/coding.js';
import type {
  Area,
  CatalogoItem,
  Catalogos,
  EnlaceProceso,
  Entidad,
  EstadoProceso,
  Excepcion,
  Paso,
  ProcesoCompleto,
  ProcesoResumen,
  RamaEnlace,
  TipoEnlace,
  TipoProceso,
} from '../../shared/types.js';
import { isProcessValidated } from '../../shared/validation.js';

export function getCatalogos(db: DatabaseSync): Catalogos {
  const entidades = (
    prepared(db, 'SELECT id, nombre, abreviatura, predefinida FROM entidades ORDER BY predefinida DESC, nombre ASC').all() as Array<{
      id: string;
      nombre: string;
      abreviatura: string;
      predefinida: number;
    }>
  ).map((r) => ({
    id: r.id,
    nombre: r.nombre,
    abreviatura: r.abreviatura,
    predefinida: Boolean(r.predefinida),
  }));

  const areas = prepared(db, 'SELECT id, nombre, abreviatura FROM areas ORDER BY nombre ASC')
    .all() as unknown as Area[];

  const items = prepared(db, 'SELECT id, tipo, nombre FROM catalogo_items ORDER BY nombre ASC')
    .all() as unknown as CatalogoItem[];

  return {
    entidades,
    areas,
    roles: items.filter((i) => i.tipo === 'rol'),
    herramientas: items.filter((i) => i.tipo === 'herramienta'),
    financiadores: items.filter((i) => i.tipo === 'financiador'),
  };
}

export function createEntidadInline(
  db: DatabaseSync,
  rawNombre: string,
  rawAbreviatura?: string
): Entidad {
  const nombre = cleanDisplayName(rawNombre);
  if (!nombre) throw new Error('El nombre de la entidad es obligatorio.');
  const norm = normalizeText(nombre);

  const existing = prepared(db, 'SELECT id, nombre, abreviatura, predefinida FROM entidades WHERE nombre_norm = ?')
    .get(norm) as { id: string; nombre: string; abreviatura: string; predefinida: number } | undefined;

  if (existing) {
    return {
      id: existing.id,
      nombre: existing.nombre,
      abreviatura: existing.abreviatura,
      predefinida: Boolean(existing.predefinida),
    };
  }

  const abbr = (rawAbreviatura ? cleanDisplayName(rawAbreviatura) : computeEntityAbbr(nombre))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);

  const id = `ent-${crypto.randomUUID().slice(0, 8)}`;
  prepared(db, 
    'INSERT INTO entidades (id, nombre, nombre_norm, abreviatura, predefinida) VALUES (?, ?, ?, ?, 0)'
  ).run(id, nombre, norm, abbr || 'ENT');

  return { id, nombre, abreviatura: abbr || 'ENT', predefinida: false };
}

export function createAreaInline(
  db: DatabaseSync,
  rawNombre: string,
  rawAbreviatura?: string
): { area: Area; abbrCollisionWith?: string } {
  const nombre = cleanDisplayName(rawNombre);
  if (!nombre) throw new Error('El nombre del área es obligatorio.');
  const norm = normalizeText(nombre);

  const existing = prepared(db, 'SELECT id, nombre, abreviatura FROM areas WHERE nombre_norm = ?')
    .get(norm) as Area | undefined;

  if (existing) {
    return { area: existing };
  }

  const abbr = (rawAbreviatura ? cleanDisplayName(rawAbreviatura) : computeAreaAbbr(nombre))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);

  const collision = prepared(db, 'SELECT nombre FROM areas WHERE abreviatura = ?')
    .get(abbr) as { nombre: string } | undefined;

  const id = `area-${crypto.randomUUID().slice(0, 8)}`;
  prepared(db, 'INSERT INTO areas (id, nombre, nombre_norm, abreviatura) VALUES (?, ?, ?, ?)').run(
    id,
    nombre,
    norm,
    abbr || 'ARE'
  );

  return {
    area: { id, nombre, abreviatura: abbr || 'ARE' },
    abbrCollisionWith: collision?.nombre,
  };
}

export function createCatalogoItemInline(
  db: DatabaseSync,
  tipo: 'rol' | 'herramienta' | 'financiador',
  rawNombre: string
): CatalogoItem {
  const nombre = cleanDisplayName(rawNombre);
  if (!nombre) throw new Error('El nombre es obligatorio.');
  const norm = normalizeText(nombre);

  const existing = prepared(db, 'SELECT id, tipo, nombre FROM catalogo_items WHERE tipo = ? AND nombre_norm = ?')
    .get(tipo, norm) as CatalogoItem | undefined;

  if (existing) return existing;

  const id = crypto.randomUUID();
  prepared(db, 'INSERT INTO catalogo_items (id, tipo, nombre, nombre_norm) VALUES (?, ?, ?, ?)').run(
    id,
    tipo,
    nombre,
    norm
  );
  return { id, tipo, nombre };
}

function registerCatalogSilently(
  db: DatabaseSync,
  tipo: 'rol' | 'herramienta' | 'financiador',
  rawNombre: string
): void {
  const nombre = cleanDisplayName(rawNombre);
  if (!nombre) return;
  const norm = normalizeText(nombre);
  prepared(db, 
    'INSERT OR IGNORE INTO catalogo_items (id, tipo, nombre, nombre_norm) VALUES (?, ?, ?, ?)'
  ).run(crypto.randomUUID(), tipo, nombre, norm);
}

/**
 * Allocates the next persistent consecutive number for a (entity, area) prefix.
 * Never reuses deleted numbers.
 */
export function allocateCode(
  db: DatabaseSync,
  entidadId: string | null,
  areaId: string | null
): { prefijo: string; consecutivo: number | null; codigo: string } {
  if (!entidadId || !areaId) {
    return { prefijo: '', consecutivo: null, codigo: '' };
  }
  const ent = prepared(db, 'SELECT abreviatura FROM entidades WHERE id = ?').get(entidadId) as
    | { abreviatura: string }
    | undefined;
  const area = prepared(db, 'SELECT abreviatura FROM areas WHERE id = ?').get(areaId) as
    | { abreviatura: string }
    | undefined;

  if (!ent || !area) {
    return { prefijo: '', consecutivo: null, codigo: '' };
  }

  const prefijo = buildPrefix(ent.abreviatura, area.abreviatura);
  if (!prefijo) return { prefijo: '', consecutivo: null, codigo: '' };

  const row = prepared(db, 'SELECT ultimo_consecutivo FROM prefijo_contadores WHERE prefijo = ?')
    .get(prefijo) as { ultimo_consecutivo: number } | undefined;

  const nextNum = (row?.ultimo_consecutivo ?? 0) + 1;
  prepared(db, 
    `INSERT INTO prefijo_contadores (prefijo, ultimo_consecutivo) VALUES (?, ?)
     ON CONFLICT(prefijo) DO UPDATE SET ultimo_consecutivo = excluded.ultimo_consecutivo`
  ).run(prefijo, nextNum);

  return {
    prefijo,
    consecutivo: nextNum,
    codigo: formatCode(prefijo, nextNum),
  };
}

export function listProcesos(db: DatabaseSync): ProcesoResumen[] {
  const rows = prepared(db, `
      SELECT
        p.id,
        p.codigo,
        p.nombre,
        p.estado,
        p.es_ejemplo,
        p.entidad_id,
        COALESCE(e.nombre, '') AS entidad_nombre,
        p.area_id,
        COALESCE(a.nombre, '') AS area_nombre,
        p.tipo,
        p.dueno_rol,
        p.creado_por,
        p.val_validado_por AS validado_por,
        p.actualizado_en,
        (SELECT COUNT(*) FROM pasos s WHERE s.proceso_id = p.id) AS num_pasos,
        (SELECT COUNT(*) FROM excepciones ex WHERE ex.proceso_id = p.id) AS num_excepciones,
        (SELECT COUNT(*) FROM enlaces_proceso l WHERE l.origen_proceso_id = p.id) AS num_enlaces_salientes,
        (SELECT COUNT(*) FROM enlaces_proceso l WHERE l.destino_proceso_id = p.id) AS num_enlaces_entrantes
      FROM procesos p
      LEFT JOIN entidades e ON e.id = p.entidad_id
      LEFT JOIN areas a ON a.id = p.area_id
      ORDER BY p.es_ejemplo DESC, p.actualizado_en DESC
    `)
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    codigo: String(r.codigo ?? ''),
    nombre: String(r.nombre ?? ''),
    estado: r.estado as EstadoProceso,
    es_ejemplo: Boolean(r.es_ejemplo),
    entidad_id: (r.entidad_id as string | null) ?? null,
    entidad_nombre: String(r.entidad_nombre ?? ''),
    area_id: (r.area_id as string | null) ?? null,
    area_nombre: String(r.area_nombre ?? ''),
    tipo: r.tipo as TipoProceso,
    dueno_rol: String(r.dueno_rol ?? ''),
    creado_por: String(r.creado_por ?? ''),
    num_pasos: Number(r.num_pasos ?? 0),
    num_excepciones: Number(r.num_excepciones ?? 0),
    num_enlaces_salientes: Number(r.num_enlaces_salientes ?? 0),
    num_enlaces_entrantes: Number(r.num_enlaces_entrantes ?? 0),
    validado_por: String(r.validado_por ?? ''),
    actualizado_en: String(r.actualizado_en ?? ''),
  }));
}

function hydrateEnlaces(db: DatabaseSync, whereSql: string, ...params: SQLInputValue[]): EnlaceProceso[] {
  const sql = `
    SELECT
      l.id,
      l.origen_proceso_id,
      l.origen_paso_id,
      l.rama,
      l.destino_proceso_id,
      l.tipo_enlace,
      l.nota,
      po.codigo AS origen_codigo,
      po.nombre AS origen_nombre,
      COALESCE(ao.nombre, '') AS origen_area_nombre,
      COALESCE(eo.nombre, '') AS origen_entidad_nombre,
      pd.codigo AS destino_codigo,
      pd.nombre AS destino_nombre,
      pd.estado AS destino_estado,
      COALESCE(ad.nombre, '') AS destino_area_nombre,
      COALESCE(ed.nombre, '') AS destino_entidad_nombre,
      (SELECT COUNT(*) FROM pasos s WHERE s.proceso_id = pd.id) AS destino_num_pasos
    FROM enlaces_proceso l
    JOIN procesos po ON po.id = l.origen_proceso_id
    LEFT JOIN areas ao ON ao.id = po.area_id
    LEFT JOIN entidades eo ON eo.id = po.entidad_id
    JOIN procesos pd ON pd.id = l.destino_proceso_id
    LEFT JOIN areas ad ON ad.id = pd.area_id
    LEFT JOIN entidades ed ON ed.id = pd.entidad_id
    ${whereSql}
    ORDER BY l.creado_en ASC
  `;
  const rows = prepared(db, sql).all(...params) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    origen_proceso_id: String(r.origen_proceso_id),
    origen_paso_id: (r.origen_paso_id as string | null) ?? null,
    rama: r.rama as RamaEnlace,
    destino_proceso_id: String(r.destino_proceso_id),
    tipo_enlace: r.tipo_enlace as TipoEnlace,
    nota: String(r.nota ?? ''),
    origen_codigo: String(r.origen_codigo ?? ''),
    origen_nombre: String(r.origen_nombre ?? ''),
    origen_area_nombre: String(r.origen_area_nombre ?? ''),
    origen_entidad_nombre: String(r.origen_entidad_nombre ?? ''),
    destino_codigo: String(r.destino_codigo ?? ''),
    destino_nombre: String(r.destino_nombre ?? ''),
    destino_area_nombre: String(r.destino_area_nombre ?? ''),
    destino_entidad_nombre: String(r.destino_entidad_nombre ?? ''),
    destino_estado: r.destino_estado as EstadoProceso,
    destino_num_pasos: Number(r.destino_num_pasos ?? 0),
  }));
}

const IN_IDS = 'IN (SELECT value FROM json_each(?))';

function groupByProceso<T>(rows: Array<Record<string, unknown>>, map: (r: Record<string, unknown>) => T): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const r of rows) {
    const key = String(r.proceso_id);
    const list = grouped.get(key);
    if (list) list.push(map(r));
    else grouped.set(key, [map(r)]);
  }
  return grouped;
}

/**
 * Loads several complete processes with a fixed number of queries (no N+1),
 * returned in the order of `ids`. Missing ids are skipped.
 */
export function getProcesosByIds(db: DatabaseSync, ids: readonly string[]): ProcesoCompleto[] {
  if (ids.length === 0) return [];
  const list = idList(ids);
  const idSet = new Set(ids);

  const rows = prepared(db, `
      SELECT
        p.*,
        COALESCE(e.nombre, '') AS entidad_nombre,
        COALESCE(e.abreviatura, '') AS entidad_abreviatura,
        COALESCE(a.nombre, '') AS area_nombre,
        COALESCE(a.abreviatura, '') AS area_abreviatura
      FROM procesos p
      LEFT JOIN entidades e ON e.id = p.entidad_id
      LEFT JOIN areas a ON a.id = p.area_id
      WHERE p.id ${IN_IDS}
    `).all(list) as Array<Record<string, unknown>>;
  if (rows.length === 0) return [];

  const pasosBy = groupByProceso(
    prepared(db, `SELECT * FROM pasos WHERE proceso_id ${IN_IDS} ORDER BY proceso_id, orden ASC`).all(list) as Array<
      Record<string, unknown>
    >,
    (s): Paso => ({
      id: String(s.id),
      orden: Number(s.orden),
      tipo: s.tipo as 'tarea' | 'decision',
      actividad: String(s.actividad ?? ''),
      rol: String(s.rol ?? ''),
      herramienta: String(s.herramienta ?? ''),
      evidencia: String(s.evidencia ?? ''),
      automatizable: Boolean(s.automatizable),
      siguiente: String(s.siguiente ?? 'next'),
      si_paso_id: String(s.si_paso_id ?? ''),
      no_paso_id: String(s.no_paso_id ?? ''),
    })
  );

  const excepcionesBy = groupByProceso(
    prepared(db, `SELECT * FROM excepciones WHERE proceso_id ${IN_IDS} ORDER BY proceso_id, orden ASC`).all(
      list
    ) as Array<Record<string, unknown>>,
    (ex): Excepcion => ({
      id: String(ex.id),
      orden: Number(ex.orden),
      situacion: String(ex.situacion ?? ''),
      accion: String(ex.accion ?? ''),
      rol_decide: String(ex.rol_decide ?? ''),
    })
  );

  const entRedBy = groupByProceso(
    prepared(db, `
      SELECT pe.proceso_id, pe.entidad_id, e.nombre
      FROM proceso_entidades_red pe
      JOIN entidades e ON e.id = pe.entidad_id
      WHERE pe.proceso_id ${IN_IDS}
      ORDER BY e.nombre ASC
    `).all(list) as Array<Record<string, unknown>>,
    (r) => ({ entidad_id: String(r.entidad_id), nombre: String(r.nombre) })
  );

  const salientesBy = new Map<string, EnlaceProceso[]>();
  const entrantesBy = new Map<string, EnlaceProceso[]>();
  const links = hydrateEnlaces(
    db,
    `WHERE l.origen_proceso_id ${IN_IDS} OR l.destino_proceso_id ${IN_IDS}`,
    list,
    list
  );
  const push = (map: Map<string, EnlaceProceso[]>, key: string, link: EnlaceProceso) => {
    const list = map.get(key);
    if (list) list.push(link);
    else map.set(key, [link]);
  };
  for (const l of links) {
    if (idSet.has(l.origen_proceso_id)) push(salientesBy, l.origen_proceso_id, l);
    if (idSet.has(l.destino_proceso_id)) push(entrantesBy, l.destino_proceso_id, l);
  }

  const rowById = new Map(rows.map((r) => [String(r.id), r]));
  const result: ProcesoCompleto[] = [];
  for (const id of ids) {
    const row = rowById.get(id);
    if (!row) continue;
    result.push(
      mapProcesoRow(
        row,
        pasosBy.get(id) ?? [],
        excepcionesBy.get(id) ?? [],
        entRedBy.get(id) ?? [],
        salientesBy.get(id) ?? [],
        entrantesBy.get(id) ?? []
      )
    );
  }
  return result;
}

export function getProcesoById(db: DatabaseSync, id: string): ProcesoCompleto | null {
  return getProcesosByIds(db, [id])[0] ?? null;
}

function mapProcesoRow(
  row: Record<string, unknown>,
  pasos: Paso[],
  excepciones: Excepcion[],
  entRedRows: Array<{ entidad_id: string; nombre: string }>,
  enlaces_salientes: EnlaceProceso[],
  enlaces_entrantes: EnlaceProceso[]
): ProcesoCompleto {
  return {
    ficha: {
      id: String(row.id),
      codigo: String(row.codigo ?? ''),
      codigo_congelado: Boolean(row.codigo_congelado),
      prefijo: String(row.prefijo ?? ''),
      consecutivo: row.consecutivo !== null && row.consecutivo !== undefined ? Number(row.consecutivo) : null,
      estado: row.estado as EstadoProceso,
      es_ejemplo: Boolean(row.es_ejemplo),
      nombre: String(row.nombre ?? ''),
      entidad_id: (row.entidad_id as string | null) ?? null,
      entidad_nombre: String(row.entidad_nombre ?? ''),
      entidad_abreviatura: String(row.entidad_abreviatura ?? ''),
      area_id: (row.area_id as string | null) ?? null,
      area_nombre: String(row.area_nombre ?? ''),
      area_abreviatura: String(row.area_abreviatura ?? ''),
      tipo: row.tipo as TipoProceso,
      dueno_rol: String(row.dueno_rol ?? ''),
      suplente_rol: String(row.suplente_rol ?? ''),
      frecuencia: String(row.frecuencia ?? ''),
      inicia_cuando: String(row.inicia_cuando ?? ''),
      termina_cuando: String(row.termina_cuando ?? ''),
      objetivo: String(row.objetivo ?? ''),
      creado_en: String(row.creado_en ?? ''),
      actualizado_en: String(row.actualizado_en ?? ''),
      revision: Number(row.revision ?? 1),
      creado_por: String(row.creado_por ?? ''),
    },
    sipoc: {
      proveedores: String(row.sipoc_proveedores ?? ''),
      entradas: String(row.sipoc_entradas ?? ''),
      salidas: String(row.sipoc_salidas ?? ''),
      clientes: String(row.sipoc_clientes ?? ''),
    },
    pasos,
    excepciones,
    campos_gestion: {
      financiador: String(row.gestion_financiador ?? ''),
      entidades_red: entRedRows.map((r) => r.entidad_id),
      entidades_red_nombres: entRedRows.map((r) => r.nombre),
      datos_personales: Boolean(row.gestion_datos_personales),
      datos_detalle: String(row.gestion_datos_detalle ?? ''),
      indicador: String(row.gestion_indicador ?? ''),
    },
    validacion: {
      check_diagrama: Boolean(row.val_check_diagrama),
      check_roles: Boolean(row.val_check_roles),
      check_evidencias: Boolean(row.val_check_evidencias),
      check_suplente: Boolean(row.val_check_suplente),
      validado_por: String(row.val_validado_por ?? ''),
      fecha: String(row.val_fecha ?? ''),
    },
    enlaces_salientes,
    enlaces_entrantes,
  };
}

function createProcesoImpl(
  db: DatabaseSync,
  opts?: {
    nombre?: string;
    entidad_id?: string | null;
    area_id?: string | null;
    tipo?: TipoProceso;
    estado?: EstadoProceso;
    withInitialStep?: boolean;
    creado_por?: string;
  }
): ProcesoCompleto {
  const id = `proc-${crypto.randomUUID().slice(0, 8)}`;
  const entidadId = opts?.entidad_id ?? null;
  const areaId = opts?.area_id ?? null;
  const codeInfo = allocateCode(db, entidadId, areaId);
  const estado: EstadoProceso = opts?.estado ?? 'en_captura';
  const tipo: TipoProceso = opts?.tipo ?? 'Sustantivo';
  const nombre = cleanDisplayName(opts?.nombre ?? '');
  const creadoPor = limpiarNombrePersona(opts?.creado_por);

  prepared(db, `
    INSERT INTO procesos (
      id, codigo, codigo_congelado, prefijo, consecutivo, estado, es_ejemplo,
      nombre, entidad_id, area_id, tipo, creado_por
    ) VALUES (?, ?, 0, ?, ?, ?, 0, ?, ?, ?, ?, ?)
  `).run(
    id,
    codeInfo.codigo,
    codeInfo.prefijo,
    codeInfo.consecutivo,
    estado,
    nombre,
    entidadId,
    areaId,
    tipo,
    creadoPor
  );

  if (opts?.withInitialStep !== false && estado !== 'borrador') {
    prepared(db, 
      `INSERT INTO pasos (id, proceso_id, orden, tipo, actividad, rol, siguiente)
       VALUES (?, ?, 1, 'tarea', '', '', 'next')`
    ).run(`paso-${crypto.randomUUID().slice(0, 8)}`, id);
  }

  return getProcesoById(db, id)!;
}

/** Nombre de una persona escrito a mano: sin espacios de más y de largo razonable. */
export function limpiarNombrePersona(valor: unknown): string {
  return typeof valor === 'string' ? cleanDisplayName(valor).slice(0, 80) : '';
}

/** Otra persona guardó el proceso después de que quien intenta guardar lo abrió. */
export class ConflictoGuardadoError extends Error {
  constructor(public readonly procesoId: string) {
    super('Otra persona guardó cambios en este proceso mientras lo editabas.');
    this.name = 'ConflictoGuardadoError';
  }
}

function saveProcesoImpl(
  db: DatabaseSync,
  id: string,
  payload: ProcesoCompleto
): ProcesoCompleto {
  const existing = prepared(db, 'SELECT id, codigo, codigo_congelado, prefijo, consecutivo, entidad_id, area_id, revision FROM procesos WHERE id = ?')
    .get(id) as
    | {
        id: string;
        codigo: string;
        codigo_congelado: number;
        prefijo: string;
        consecutivo: number | null;
        entidad_id: string | null;
        area_id: string | null;
        revision: number;
      }
    | undefined;

  if (!existing) {
    throw new Error('Proceso no encontrado');
  }
  // Control de concurrencia: si quien guarda partió de una revisión anterior, alguien guardó antes.
  // Se comprueba antes de escribir nada. Sin `revision` en el cuerpo (llamadas internas) no se valida.
  const revisionBase = payload.ficha.revision;
  if (typeof revisionBase === 'number' && revisionBase !== Number(existing.revision)) {
    throw new ConflictoGuardadoError(id);
  }

  const { ficha, sipoc, pasos, excepciones, campos_gestion, validacion } = payload;

  // Determine code changes
  let codigo = existing.codigo;
  let prefijo = existing.prefijo;
  let consecutivo = existing.consecutivo;
  let codigoCongelado = ficha.codigo_congelado;

  const entidadChanged = (ficha.entidad_id ?? null) !== (existing.entidad_id ?? null);
  const areaChanged = (ficha.area_id ?? null) !== (existing.area_id ?? null);

  if (!codigoCongelado) {
    if (!ficha.entidad_id || !ficha.area_id) {
      codigo = '';
      prefijo = '';
      consecutivo = null;
    } else if (entidadChanged || areaChanged || !existing.codigo) {
      const ent = prepared(db, 'SELECT abreviatura FROM entidades WHERE id = ?').get(ficha.entidad_id) as
        | { abreviatura: string }
        | undefined;
      const area = prepared(db, 'SELECT abreviatura FROM areas WHERE id = ?').get(ficha.area_id) as
        | { abreviatura: string }
        | undefined;
      const newPrefix = ent && area ? buildPrefix(ent.abreviatura, area.abreviatura) : '';
      if (newPrefix !== existing.prefijo || !existing.codigo) {
        const allocated = allocateCode(db, ficha.entidad_id, ficha.area_id);
        codigo = allocated.codigo;
        prefijo = allocated.prefijo;
        consecutivo = allocated.consecutivo;
      }
    }
  }

  const validated = isProcessValidated(payload);
  let estado: EstadoProceso = ficha.estado;
  if (validated) {
    estado = 'validado';
    // Auto-freeze code upon validation if not explicitly unlocked by caller
    if (!existing.codigo_congelado && codigo) {
      codigoCongelado = true;
    }
  } else if (pasos.length > 0 && pasos.some((p) => p.actividad.trim())) {
    estado = 'en_captura';
  } else {
    estado = 'borrador';
  }

  // Writes (and the code allocation above) run inside the transaction opened by saveProceso().
  {
    prepared(db, `
      UPDATE procesos SET
        codigo = ?,
        codigo_congelado = ?,
        prefijo = ?,
        consecutivo = ?,
        estado = ?,
        nombre = ?,
        entidad_id = ?,
        area_id = ?,
        tipo = ?,
        dueno_rol = ?,
        suplente_rol = ?,
        frecuencia = ?,
        inicia_cuando = ?,
        termina_cuando = ?,
        objetivo = ?,
        sipoc_proveedores = ?,
        sipoc_entradas = ?,
        sipoc_salidas = ?,
        sipoc_clientes = ?,
        gestion_financiador = ?,
        gestion_datos_personales = ?,
        gestion_datos_detalle = ?,
        gestion_indicador = ?,
        val_check_diagrama = ?,
        val_check_roles = ?,
        val_check_evidencias = ?,
        val_check_suplente = ?,
        val_validado_por = ?,
        val_fecha = ?,
        creado_por = COALESCE(?, creado_por),
        actualizado_en = datetime('now'),
        revision = revision + 1
      WHERE id = ?
    `).run(
      codigo,
      codigoCongelado ? 1 : 0,
      prefijo,
      consecutivo,
      estado,
      cleanDisplayName(ficha.nombre),
      ficha.entidad_id ?? null,
      ficha.area_id ?? null,
      ficha.tipo,
      cleanDisplayName(ficha.dueno_rol),
      cleanDisplayName(ficha.suplente_rol),
      cleanDisplayName(ficha.frecuencia),
      ficha.inicia_cuando.trim(),
      ficha.termina_cuando.trim(),
      ficha.objetivo.trim(),
      sipoc.proveedores.trim(),
      sipoc.entradas.trim(),
      sipoc.salidas.trim(),
      sipoc.clientes.trim(),
      cleanDisplayName(campos_gestion.financiador),
      campos_gestion.datos_personales ? 1 : 0,
      campos_gestion.datos_personales ? campos_gestion.datos_detalle.trim() : '',
      campos_gestion.indicador.trim(),
      validacion.check_diagrama ? 1 : 0,
      validacion.check_roles ? 1 : 0,
      validacion.check_evidencias ? 1 : 0,
      validacion.check_suplente ? 1 : 0,
      validacion.validado_por.trim(),
      validacion.fecha.trim(),
      typeof ficha.creado_por === 'string' ? limpiarNombrePersona(ficha.creado_por) : null,
      id
    );

    // Sync proceso_entidades_red
    prepared(db, 'DELETE FROM proceso_entidades_red WHERE proceso_id = ?').run(id);
    const insRed = prepared(db, 
      'INSERT OR IGNORE INTO proceso_entidades_red (proceso_id, entidad_id) VALUES (?, ?)'
    );
    for (const entId of campos_gestion.entidades_red ?? []) {
      insRed.run(id, entId);
    }

    // Steps exactly as they will be stored.
    const pasosNormalizados: Paso[] = pasos.map((p, idx) => ({
      id: p.id,
      orden: idx + 1,
      tipo: p.tipo,
      actividad: p.actividad,
      rol: cleanDisplayName(p.rol),
      herramienta: p.tipo === 'tarea' ? cleanDisplayName(p.herramienta) : '',
      evidencia: p.tipo === 'tarea' ? p.evidencia.trim() : '',
      automatizable: p.tipo === 'tarea' && p.automatizable,
      siguiente: p.tipo === 'tarea' ? p.siguiente || 'next' : 'next',
      si_paso_id: p.tipo === 'decision' ? p.si_paso_id || '' : '',
      no_paso_id: p.tipo === 'decision' ? p.no_paso_id || '' : '',
    }));

    // Step ids are global: never let a save take over another process's steps.
    const foreign = prepared(
      db,
      `SELECT id FROM pasos WHERE id ${IN_IDS} AND proceso_id <> ? LIMIT 1`
    ).get(idList(pasos.map((p) => p.id)), id);
    if (foreign) {
      throw new Error('Hay pasos con identificadores que pertenecen a otro proceso; vuelve a importarlos.');
    }

    // Keep the previous design in the history before overwriting it.
    snapshotAntesDeGuardar(db, id, pasosNormalizados);

    // Sync pasos without breaking foreign keys on enlaces_proceso for surviving steps
    const existingStepIds = new Set(
      (prepared(db, 'SELECT id FROM pasos WHERE proceso_id = ?').all(id) as Array<{ id: string }>).map(
        (r) => r.id
      )
    );
    const incomingStepIds = new Set(pasos.map((p) => p.id));

    for (const oldId of existingStepIds) {
      if (!incomingStepIds.has(oldId)) {
        prepared(db, 'DELETE FROM pasos WHERE id = ?').run(oldId);
      }
    }

    const upsertPaso = prepared(db, `
      INSERT INTO pasos (
        id, proceso_id, orden, tipo, actividad, rol, herramienta, evidencia,
        automatizable, siguiente, si_paso_id, no_paso_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        orden = excluded.orden,
        tipo = excluded.tipo,
        actividad = excluded.actividad,
        rol = excluded.rol,
        herramienta = excluded.herramienta,
        evidencia = excluded.evidencia,
        automatizable = excluded.automatizable,
        siguiente = excluded.siguiente,
        si_paso_id = excluded.si_paso_id,
        no_paso_id = excluded.no_paso_id
    `);

    pasosNormalizados.forEach((p) => {
      upsertPaso.run(
        p.id,
        id,
        p.orden,
        p.tipo,
        p.actividad,
        p.rol,
        p.herramienta,
        p.evidencia,
        p.automatizable ? 1 : 0,
        p.siguiente,
        p.si_paso_id,
        p.no_paso_id
      );
      if (p.rol) registerCatalogSilently(db, 'rol', p.rol);
      if (p.tipo === 'tarea' && p.herramienta) registerCatalogSilently(db, 'herramienta', p.herramienta);
    });

    // Sync excepciones
    prepared(db, 'DELETE FROM excepciones WHERE proceso_id = ?').run(id);
    const insExc = prepared(db, 
      'INSERT INTO excepciones (id, proceso_id, orden, situacion, accion, rol_decide) VALUES (?, ?, ?, ?, ?, ?)'
    );
    excepciones.forEach((ex: Excepcion, idx: number) => {
      insExc.run(
        ex.id || `exc-${crypto.randomUUID().slice(0, 8)}`,
        id,
        idx + 1,
        ex.situacion,
        ex.accion,
        cleanDisplayName(ex.rol_decide)
      );
      if (ex.rol_decide) registerCatalogSilently(db, 'rol', ex.rol_decide);
    });

    // Register roles & financiador silently into dynamic catalog
    if (ficha.dueno_rol) registerCatalogSilently(db, 'rol', ficha.dueno_rol);
    if (ficha.suplente_rol) registerCatalogSilently(db, 'rol', ficha.suplente_rol);
    if (campos_gestion.financiador) registerCatalogSilently(db, 'financiador', campos_gestion.financiador);
  }

  return getProcesoById(db, id)!;
}

function deleteProcesoImpl(db: DatabaseSync, id: string): { nextProcesoId: string } {
  prepared(db, 'DELETE FROM procesos WHERE id = ?').run(id);

  const remaining = prepared(db, 'SELECT id FROM procesos ORDER BY actualizado_en DESC LIMIT 1')
    .get() as { id: string } | undefined;

  if (remaining) {
    return { nextProcesoId: remaining.id };
  }

  // Rule 6.4: If last process is deleted, create a blank one
  const blank = createProceso(db, { nombre: '', withInitialStep: true });
  return { nextProcesoId: blank.ficha.id };
}

export function listAllEnlaces(db: DatabaseSync): EnlaceProceso[] {
  return hydrateEnlaces(db, '');
}

function createEnlaceImpl(
  db: DatabaseSync,
  input: {
    origen_proceso_id: string;
    origen_paso_id: string | null;
    rama?: RamaEnlace;
    destino_proceso_id: string;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }
): EnlaceProceso {
  if (input.origen_proceso_id === input.destino_proceso_id) {
    throw new Error('No puedes enlazar un proceso consigo mismo.');
  }

  const rama: RamaEnlace = input.rama ?? 'default';

  // If linking from a specific step + branch, replace any existing link on that exact step + branch
  if (input.origen_paso_id) {
    prepared(db, 
      'DELETE FROM enlaces_proceso WHERE origen_proceso_id = ? AND origen_paso_id = ? AND rama = ?'
    ).run(input.origen_proceso_id, input.origen_paso_id, rama);
  }

  const id = `link-${crypto.randomUUID().slice(0, 8)}`;
  prepared(db, `
    INSERT INTO enlaces_proceso (
      id, origen_proceso_id, origen_paso_id, rama, destino_proceso_id, tipo_enlace, nota
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.origen_proceso_id,
    input.origen_paso_id ?? null,
    rama,
    input.destino_proceso_id,
    input.tipo_enlace,
    (input.nota ?? '').trim()
  );

  // Also update the step's target to 'enlace' so the diagram routes to it immediately
  if (input.origen_paso_id) {
    if (rama === 'default') {
      prepared(db, "UPDATE pasos SET siguiente = 'enlace' WHERE id = ?").run(input.origen_paso_id);
    } else if (rama === 'si') {
      prepared(db, "UPDATE pasos SET si_paso_id = 'enlace' WHERE id = ?").run(input.origen_paso_id);
    } else if (rama === 'no') {
      prepared(db, "UPDATE pasos SET no_paso_id = 'enlace' WHERE id = ?").run(input.origen_paso_id);
    }
  }

  return hydrateEnlaces(db, 'WHERE l.id = ?', id)[0];
}

function deleteEnlaceImpl(db: DatabaseSync, id: string): void {
  const existing = prepared(db, 'SELECT origen_paso_id, rama FROM enlaces_proceso WHERE id = ?')
    .get(id) as { origen_paso_id: string | null; rama: RamaEnlace } | undefined;

  prepared(db, 'DELETE FROM enlaces_proceso WHERE id = ?').run(id);

  if (existing?.origen_paso_id) {
    if (existing.rama === 'default') {
      prepared(db, "UPDATE pasos SET siguiente = 'next' WHERE id = ? AND siguiente = 'enlace'").run(
        existing.origen_paso_id
      );
    } else if (existing.rama === 'si') {
      prepared(db, "UPDATE pasos SET si_paso_id = '' WHERE id = ? AND si_paso_id = 'enlace'").run(
        existing.origen_paso_id
      );
    } else if (existing.rama === 'no') {
      prepared(db, "UPDATE pasos SET no_paso_id = '' WHERE id = ? AND no_paso_id = 'enlace'").run(
        existing.origen_paso_id
      );
    }
  }
}

/**
 * Returns the connected component of processes around rootProcesoId in upstream -> root -> downstream order.
 */
export function getConnectedChain(
  db: DatabaseSync,
  rootProcesoId: string
): { processes: ProcesoCompleto[]; links: EnlaceProceso[] } {
  // Walk the graph on bare ids (cheap), then hydrate only what is in the chain.
  const edges = prepared(
    db,
    'SELECT origen_proceso_id AS o, destino_proceso_id AS d FROM enlaces_proceso ORDER BY creado_en ASC'
  ).all() as Array<{ o: string; d: string }>;
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const { o, d } of edges) {
    if (!incoming.has(d)) incoming.set(d, []);
    incoming.get(d)!.push(o);
    if (!outgoing.has(o)) outgoing.set(o, []);
    outgoing.get(o)!.push(d);
  }

  const visited = new Set<string>([rootProcesoId]);
  const walk = (neighbors: Map<string, string[]>, onVisit: (id: string) => void) => {
    const queue = [rootProcesoId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const next of neighbors.get(curr) ?? []) {
        if (visited.has(next)) continue;
        visited.add(next);
        onVisit(next);
        queue.push(next);
      }
    }
  };

  // Upstream (incoming) first, then downstream (outgoing).
  const upstreamOrder: string[] = [];
  walk(incoming, (id) => upstreamOrder.unshift(id));
  const downstreamOrder: string[] = [];
  walk(outgoing, (id) => downstreamOrder.push(id));

  const orderedIds = [...upstreamOrder, rootProcesoId, ...downstreamOrder];
  const processes = getProcesosByIds(db, orderedIds);

  const list = idList(orderedIds);
  const relevantLinks = hydrateEnlaces(
    db,
    `WHERE l.origen_proceso_id ${IN_IDS} AND l.destino_proceso_id ${IN_IDS}`,
    list,
    list
  );

  return { processes, links: relevantLinks };
}

/**
 * Restores the steps of a stored version. The current steps are saved as a version
 * first, so a restore can itself be undone. Links to other processes that no longer
 * exist are turned back into plain transitions.
 */
function restaurarVersionImpl(db: DatabaseSync, procesoId: string, versionId: string): ProcesoCompleto {
  const version = getVersion(db, procesoId, versionId);
  if (!version) throw new Error('Versión no encontrada');
  const current = getProcesoById(db, procesoId);
  if (!current) throw new Error('Proceso no encontrado');

  crearVersion(db, procesoId, 'restauracion', 'Antes de restaurar una versión anterior', current.pasos);

  const hasLink = (pasoId: string, rama: RamaEnlace) =>
    current.enlaces_salientes.some((l) => l.origen_paso_id === pasoId && l.rama === rama);
  const pasos = version.pasos.map((p) => ({
    ...p,
    siguiente: p.siguiente === 'enlace' && !hasLink(p.id, 'default') ? 'next' : p.siguiente,
    si_paso_id: p.si_paso_id === 'enlace' && !hasLink(p.id, 'si') ? '' : p.si_paso_id,
    no_paso_id: p.no_paso_id === 'enlace' && !hasLink(p.id, 'no') ? '' : p.no_paso_id,
  }));
  return saveProcesoImpl(db, procesoId, { ...current, pasos });
}

/** Saves the current steps as a named version (manual checkpoint or before a bulk change). */
function guardarVersionImpl(
  db: DatabaseSync,
  procesoId: string,
  origen: 'manual' | 'importacion' | 'ia',
  descripcion: string
) {
  if (!getProcesoById(db, procesoId)) throw new Error('Proceso no encontrado');
  return crearVersion(db, procesoId, origen, descripcion);
}

// --- Write operations: each one runs atomically (nested calls join the outer transaction).
function transactional<A extends [DatabaseSync, ...unknown[]], R>(fn: (...args: A) => R): (...args: A) => R {
  return (...args: A): R => withTransaction(args[0], () => fn(...args));
}

export const createProceso = transactional(createProcesoImpl);
export const saveProceso = transactional(saveProcesoImpl);
export const deleteProceso = transactional(deleteProcesoImpl);
export const createEnlace = transactional(createEnlaceImpl);
export const deleteEnlace = transactional(deleteEnlaceImpl);
export const restaurarVersion = transactional(restaurarVersionImpl);
export const guardarVersion = transactional(guardarVersionImpl);
