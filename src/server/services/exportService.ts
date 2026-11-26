import type { DatabaseSync } from 'node:sqlite';
import type { EnlaceProceso, Paso, ProcesoCompleto } from '../../shared/types.js';
import { getProcesoById } from './procesosService.js';

function csvEscape(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  // UTF-8 BOM so Excel opens Spanish accents cleanly
  return '\uFEFF' + lines.join('\r\n');
}

function resolveTargetLabel(
  target: string,
  stepIdx: number,
  pasos: Paso[],
  stepLinks: EnlaceProceso[],
  rama: 'default' | 'si' | 'no'
): string {
  if (!target) return '';
  if (target === 'fin') return 'Fin';
  if (target === 'enlace') {
    const link = stepLinks.find((l) => l.rama === rama);
    if (!link) return 'Enlace';
    const dest = link.destino_codigo || link.destino_nombre || 'Proceso';
    return `→ ${dest} (${link.destino_area_nombre || 'Otra área'})`;
  }
  if (target === 'next') {
    const next = pasos[stepIdx + 1];
    return next ? String(stepIdx + 2) : 'Fin';
  }
  const idx = pasos.findIndex((p) => p.id === target);
  return idx >= 0 ? String(idx + 1) : '';
}

export function buildPasosCsv(procesos: ProcesoCompleto[]): string {
  const headers = [
    'codigo',
    'proceso',
    'area',
    'entidad',
    'orden',
    'tipo',
    'actividad',
    'rol',
    'herramienta',
    'evidencia',
    'automatizable',
    'continua_en',
    'si',
    'no',
  ];

  const rows: unknown[][] = [];
  for (const proc of procesos) {
    proc.pasos.forEach((paso, idx) => {
      const stepLinks = proc.enlaces_salientes.filter((l) => l.origen_paso_id === paso.id);
      const continuaEn =
        paso.tipo === 'tarea'
          ? resolveTargetLabel(paso.siguiente || 'next', idx, proc.pasos, stepLinks, 'default')
          : '';
      const si =
        paso.tipo === 'decision'
          ? resolveTargetLabel(paso.si_paso_id, idx, proc.pasos, stepLinks, 'si')
          : '';
      const no =
        paso.tipo === 'decision'
          ? resolveTargetLabel(paso.no_paso_id, idx, proc.pasos, stepLinks, 'no')
          : '';

      rows.push([
        proc.ficha.codigo,
        proc.ficha.nombre,
        proc.ficha.area_nombre || '',
        proc.ficha.entidad_nombre || '',
        idx + 1,
        paso.tipo,
        paso.actividad,
        paso.rol,
        paso.herramienta,
        paso.evidencia,
        paso.automatizable ? 'Sí' : 'No',
        continuaEn,
        si,
        no,
      ]);
    });
  }

  return toCsv(headers, rows);
}

export function buildFichasCsv(procesos: ProcesoCompleto[]): string {
  const headers = [
    'codigo',
    'proceso',
    'entidad',
    'area',
    'tipo',
    'dueno',
    'suplente',
    'frecuencia',
    'inicia',
    'termina',
    'objetivo',
    'proveedores',
    'entradas',
    'salidas',
    'clientes',
    'financiador',
    'entidades_vinculadas',
    'datos_personales',
    'indicador',
    'num_pasos',
    'num_excepciones',
    'enlaces_salientes',
    'validado_por',
    'fecha_validacion',
  ];

  const rows = procesos.map((p) => [
    p.ficha.codigo,
    p.ficha.nombre,
    p.ficha.entidad_nombre || '',
    p.ficha.area_nombre || '',
    p.ficha.tipo,
    p.ficha.dueno_rol,
    p.ficha.suplente_rol,
    p.ficha.frecuencia,
    p.ficha.inicia_cuando,
    p.ficha.termina_cuando,
    p.ficha.objetivo,
    p.sipoc.proveedores,
    p.sipoc.entradas,
    p.sipoc.salidas,
    p.sipoc.clientes,
    p.campos_gestion.financiador,
    (p.campos_gestion.entidades_red_nombres ?? []).join('; '),
    p.campos_gestion.datos_personales
      ? `Sí${p.campos_gestion.datos_detalle ? `: ${p.campos_gestion.datos_detalle}` : ''}`
      : 'No',
    p.campos_gestion.indicador,
    p.pasos.length,
    p.excepciones.length,
    p.enlaces_salientes
      .map((l) => `${l.tipo_enlace}: ${l.destino_codigo || l.destino_nombre}`)
      .join('; '),
    p.validacion.validado_por,
    p.validacion.fecha,
  ]);

  return toCsv(headers, rows);
}

export function getProcesosByAreaFilter(
  db: DatabaseSync,
  areaFilter: string
): ProcesoCompleto[] {
  let ids: Array<{ id: string }>;
  if (areaFilter === 'all' || !areaFilter) {
    ids = db.prepare('SELECT id FROM procesos ORDER BY codigo ASC, nombre ASC').all() as Array<{
      id: string;
    }>;
  } else if (areaFilter === 'none') {
    ids = db
      .prepare('SELECT id FROM procesos WHERE area_id IS NULL ORDER BY nombre ASC')
      .all() as Array<{ id: string }>;
  } else {
    ids = db
      .prepare('SELECT id FROM procesos WHERE area_id = ? ORDER BY codigo ASC, nombre ASC')
      .all(areaFilter) as Array<{ id: string }>;
  }

  return ids
    .map((r) => getProcesoById(db, r.id))
    .filter((p): p is ProcesoCompleto => p !== null);
}
