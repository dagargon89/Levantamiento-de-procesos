import type { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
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
    db.prepare('SELECT id, nombre, abreviatura, predefinida FROM entidades ORDER BY predefinida DESC, nombre ASC').all() as Array<{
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

  const areas = db
    .prepare('SELECT id, nombre, abreviatura FROM areas ORDER BY nombre ASC')
    .all() as unknown as Area[];

  const items = db
    .prepare('SELECT id, tipo, nombre FROM catalogo_items ORDER BY nombre ASC')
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

  const existing = db
    .prepare('SELECT id, nombre, abreviatura, predefinida FROM entidades WHERE nombre_norm = ?')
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
  db.prepare(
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

  const existing = db
    .prepare('SELECT id, nombre, abreviatura FROM areas WHERE nombre_norm = ?')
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

  const collision = db
    .prepare('SELECT nombre FROM areas WHERE abreviatura = ?')
    .get(abbr) as { nombre: string } | undefined;

  const id = `area-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare('INSERT INTO areas (id, nombre, nombre_norm, abreviatura) VALUES (?, ?, ?, ?)').run(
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

  const existing = db
    .prepare('SELECT id, tipo, nombre FROM catalogo_items WHERE tipo = ? AND nombre_norm = ?')
    .get(tipo, norm) as CatalogoItem | undefined;

  if (existing) return existing;

  const id = crypto.randomUUID();
  db.prepare('INSERT INTO catalogo_items (id, tipo, nombre, nombre_norm) VALUES (?, ?, ?, ?)').run(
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
  db.prepare(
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
  const ent = db.prepare('SELECT abreviatura FROM entidades WHERE id = ?').get(entidadId) as
    | { abreviatura: string }
    | undefined;
  const area = db.prepare('SELECT abreviatura FROM areas WHERE id = ?').get(areaId) as
    | { abreviatura: string }
    | undefined;

  if (!ent || !area) {
    return { prefijo: '', consecutivo: null, codigo: '' };
  }

  const prefijo = buildPrefix(ent.abreviatura, area.abreviatura);
  if (!prefijo) return { prefijo: '', consecutivo: null, codigo: '' };

  const row = db
    .prepare('SELECT ultimo_consecutivo FROM prefijo_contadores WHERE prefijo = ?')
    .get(prefijo) as { ultimo_consecutivo: number } | undefined;

  const nextNum = (row?.ultimo_consecutivo ?? 0) + 1;
  db.prepare(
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
  const rows = db
    .prepare(`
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
    num_pasos: Number(r.num_pasos ?? 0),
    num_excepciones: Number(r.num_excepciones ?? 0),
    num_enlaces_salientes: Number(r.num_enlaces_salientes ?? 0),
    num_enlaces_entrantes: Number(r.num_enlaces_entrantes ?? 0),
    validado_por: String(r.validado_por ?? ''),
    actualizado_en: String(r.actualizado_en ?? ''),
  }));
}

function hydrateEnlaces(db: DatabaseSync, whereSql: string, param?: string): EnlaceProceso[] {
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
  const stmt = db.prepare(sql);
  const rows = (param !== undefined ? stmt.all(param) : stmt.all()) as Array<Record<string, unknown>>;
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

export function getProcesoById(db: DatabaseSync, id: string): ProcesoCompleto | null {
  const row = db
    .prepare(`
      SELECT
        p.*,
        COALESCE(e.nombre, '') AS entidad_nombre,
        COALESCE(e.abreviatura, '') AS entidad_abreviatura,
        COALESCE(a.nombre, '') AS area_nombre,
        COALESCE(a.abreviatura, '') AS area_abreviatura
      FROM procesos p
      LEFT JOIN entidades e ON e.id = p.entidad_id
      LEFT JOIN areas a ON a.id = p.area_id
      WHERE p.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;

  if (!row) return null;

  const pasos = (
    db
      .prepare('SELECT * FROM pasos WHERE proceso_id = ? ORDER BY orden ASC')
      .all(id) as Array<Record<string, unknown>>
  ).map((s) => ({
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
  }));

  const excepciones = (
    db
      .prepare('SELECT * FROM excepciones WHERE proceso_id = ? ORDER BY orden ASC')
      .all(id) as Array<Record<string, unknown>>
  ).map((ex) => ({
    id: String(ex.id),
    orden: Number(ex.orden),
    situacion: String(ex.situacion ?? ''),
    accion: String(ex.accion ?? ''),
    rol_decide: String(ex.rol_decide ?? ''),
  }));

  const entRedRows = db
    .prepare(`
      SELECT pe.entidad_id, e.nombre
      FROM proceso_entidades_red pe
      JOIN entidades e ON e.id = pe.entidad_id
      WHERE pe.proceso_id = ?
      ORDER BY e.nombre ASC
    `)
    .all(id) as Array<{ entidad_id: string; nombre: string }>;

  const enlaces_salientes = hydrateEnlaces(db, 'WHERE l.origen_proceso_id = ?', id);
  const enlaces_entrantes = hydrateEnlaces(db, 'WHERE l.destino_proceso_id = ?', id);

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

export function createProceso(
  db: DatabaseSync,
  opts?: {
    nombre?: string;
    entidad_id?: string | null;
    area_id?: string | null;
    tipo?: TipoProceso;
    estado?: EstadoProceso;
    withInitialStep?: boolean;
  }
): ProcesoCompleto {
  const id = `proc-${crypto.randomUUID().slice(0, 8)}`;
  const entidadId = opts?.entidad_id ?? null;
  const areaId = opts?.area_id ?? null;
  const codeInfo = allocateCode(db, entidadId, areaId);
  const estado: EstadoProceso = opts?.estado ?? 'en_captura';
  const tipo: TipoProceso = opts?.tipo ?? 'Sustantivo';
  const nombre = cleanDisplayName(opts?.nombre ?? '');

  db.prepare(`
    INSERT INTO procesos (
      id, codigo, codigo_congelado, prefijo, consecutivo, estado, es_ejemplo,
      nombre, entidad_id, area_id, tipo
    ) VALUES (?, ?, 0, ?, ?, ?, 0, ?, ?, ?, ?)
  `).run(
    id,
    codeInfo.codigo,
    codeInfo.prefijo,
    codeInfo.consecutivo,
    estado,
    nombre,
    entidadId,
    areaId,
    tipo
  );

  if (opts?.withInitialStep !== false && estado !== 'borrador') {
    db.prepare(
      `INSERT INTO pasos (id, proceso_id, orden, tipo, actividad, rol, siguiente)
       VALUES (?, ?, 1, 'tarea', '', '', 'next')`
    ).run(`paso-${crypto.randomUUID().slice(0, 8)}`, id);
  }

  return getProcesoById(db, id)!;
}

export function saveProceso(
  db: DatabaseSync,
  id: string,
  payload: ProcesoCompleto
): ProcesoCompleto {
  const existing = db
    .prepare('SELECT id, codigo, codigo_congelado, prefijo, consecutivo, entidad_id, area_id FROM procesos WHERE id = ?')
    .get(id) as
    | {
        id: string;
        codigo: string;
        codigo_congelado: number;
        prefijo: string;
        consecutivo: number | null;
        entidad_id: string | null;
        area_id: string | null;
      }
    | undefined;

  if (!existing) {
    throw new Error('Proceso no encontrado');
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
      const ent = db.prepare('SELECT abreviatura FROM entidades WHERE id = ?').get(ficha.entidad_id) as
        | { abreviatura: string }
        | undefined;
      const area = db.prepare('SELECT abreviatura FROM areas WHERE id = ?').get(ficha.area_id) as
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

  db.exec('BEGIN');
  try {
    db.prepare(`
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
        actualizado_en = datetime('now')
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
      id
    );

    // Sync proceso_entidades_red
    db.prepare('DELETE FROM proceso_entidades_red WHERE proceso_id = ?').run(id);
    const insRed = db.prepare(
      'INSERT OR IGNORE INTO proceso_entidades_red (proceso_id, entidad_id) VALUES (?, ?)'
    );
    for (const entId of campos_gestion.entidades_red ?? []) {
      insRed.run(id, entId);
    }

    // Sync pasos without breaking foreign keys on enlaces_proceso for surviving steps
    const existingStepIds = new Set(
      (db.prepare('SELECT id FROM pasos WHERE proceso_id = ?').all(id) as Array<{ id: string }>).map(
        (r) => r.id
      )
    );
    const incomingStepIds = new Set(pasos.map((p) => p.id));

    for (const oldId of existingStepIds) {
      if (!incomingStepIds.has(oldId)) {
        db.prepare('DELETE FROM pasos WHERE id = ?').run(oldId);
      }
    }

    const upsertPaso = db.prepare(`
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

    pasos.forEach((p: Paso, idx: number) => {
      upsertPaso.run(
        p.id,
        id,
        idx + 1,
        p.tipo,
        p.actividad,
        cleanDisplayName(p.rol),
        p.tipo === 'tarea' ? cleanDisplayName(p.herramienta) : '',
        p.tipo === 'tarea' ? p.evidencia.trim() : '',
        p.tipo === 'tarea' && p.automatizable ? 1 : 0,
        p.tipo === 'tarea' ? p.siguiente || 'next' : 'next',
        p.tipo === 'decision' ? p.si_paso_id || '' : '',
        p.tipo === 'decision' ? p.no_paso_id || '' : ''
      );
      if (p.rol) registerCatalogSilently(db, 'rol', p.rol);
      if (p.tipo === 'tarea' && p.herramienta) registerCatalogSilently(db, 'herramienta', p.herramienta);
    });

    // Sync excepciones
    db.prepare('DELETE FROM excepciones WHERE proceso_id = ?').run(id);
    const insExc = db.prepare(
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

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getProcesoById(db, id)!;
}

export function deleteProceso(db: DatabaseSync, id: string): { nextProcesoId: string } {
  db.prepare('DELETE FROM procesos WHERE id = ?').run(id);

  const remaining = db
    .prepare('SELECT id FROM procesos ORDER BY actualizado_en DESC LIMIT 1')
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

export function createEnlace(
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
    db.prepare(
      'DELETE FROM enlaces_proceso WHERE origen_proceso_id = ? AND origen_paso_id = ? AND rama = ?'
    ).run(input.origen_proceso_id, input.origen_paso_id, rama);
  }

  const id = `link-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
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
      db.prepare("UPDATE pasos SET siguiente = 'enlace' WHERE id = ?").run(input.origen_paso_id);
    } else if (rama === 'si') {
      db.prepare("UPDATE pasos SET si_paso_id = 'enlace' WHERE id = ?").run(input.origen_paso_id);
    } else if (rama === 'no') {
      db.prepare("UPDATE pasos SET no_paso_id = 'enlace' WHERE id = ?").run(input.origen_paso_id);
    }
  }

  return hydrateEnlaces(db, 'WHERE l.id = ?', id)[0];
}

export function deleteEnlace(db: DatabaseSync, id: string): void {
  const existing = db
    .prepare('SELECT origen_paso_id, rama FROM enlaces_proceso WHERE id = ?')
    .get(id) as { origen_paso_id: string | null; rama: RamaEnlace } | undefined;

  db.prepare('DELETE FROM enlaces_proceso WHERE id = ?').run(id);

  if (existing?.origen_paso_id) {
    if (existing.rama === 'default') {
      db.prepare("UPDATE pasos SET siguiente = 'next' WHERE id = ? AND siguiente = 'enlace'").run(
        existing.origen_paso_id
      );
    } else if (existing.rama === 'si') {
      db.prepare("UPDATE pasos SET si_paso_id = '' WHERE id = ? AND si_paso_id = 'enlace'").run(
        existing.origen_paso_id
      );
    } else if (existing.rama === 'no') {
      db.prepare("UPDATE pasos SET no_paso_id = '' WHERE id = ? AND no_paso_id = 'enlace'").run(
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
  const allLinks = listAllEnlaces(db);
  const visited = new Set<string>([rootProcesoId]);

  // Walk upstream (incoming) first
  const upstreamOrder: string[] = [];
  const upQueue = [rootProcesoId];
  while (upQueue.length > 0) {
    const curr = upQueue.shift()!;
    for (const l of allLinks) {
      if (l.destino_proceso_id === curr && !visited.has(l.origen_proceso_id)) {
        visited.add(l.origen_proceso_id);
        upstreamOrder.unshift(l.origen_proceso_id);
        upQueue.push(l.origen_proceso_id);
      }
    }
  }

  // Walk downstream (outgoing)
  const downstreamOrder: string[] = [];
  const downQueue = [rootProcesoId];
  while (downQueue.length > 0) {
    const curr = downQueue.shift()!;
    for (const l of allLinks) {
      if (l.origen_proceso_id === curr && !visited.has(l.destino_proceso_id)) {
        visited.add(l.destino_proceso_id);
        downstreamOrder.push(l.destino_proceso_id);
        downQueue.push(l.destino_proceso_id);
      }
    }
  }

  const orderedIds = [...upstreamOrder, rootProcesoId, ...downstreamOrder];
  const processes = orderedIds
    .map((pid) => getProcesoById(db, pid))
    .filter((p): p is ProcesoCompleto => p !== null);

  const relevantLinks = allLinks.filter(
    (l) => visited.has(l.origen_proceso_id) && visited.has(l.destino_proceso_id)
  );

  return { processes, links: relevantLinks };
}
