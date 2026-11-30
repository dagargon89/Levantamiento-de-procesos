import type { ProcesoCompleto } from './types.js';

/** Nombres de las secciones del proceso, tal como las ve quien edita. */
export type SeccionProceso = 'Ficha' | 'SIPOC' | 'Pasos' | 'Excepciones' | 'Gestión' | 'Validación';

const CAMPOS_FICHA = [
  'nombre',
  'entidad_id',
  'area_id',
  'tipo',
  'dueno_rol',
  'suplente_rol',
  'frecuencia',
  'inicia_cuando',
  'termina_cuando',
  'objetivo',
] as const;

const texto = (v: unknown) => JSON.stringify(v ?? null);

/**
 * Secciones en las que la versión de quien edita (`local`) y la que quedó guardada (`guardada`) difieren.
 * Sirve para explicar un conflicto de guardado. Compara solo lo que la persona captura, no campos
 * que calcula el servidor (código, estado, revisión, fechas).
 */
export function seccionesDistintas(local: ProcesoCompleto, guardada: ProcesoCompleto): SeccionProceso[] {
  const out: SeccionProceso[] = [];
  const difiere = (a: unknown, b: unknown) => texto(a) !== texto(b);

  if (CAMPOS_FICHA.some((k) => difiere(local.ficha[k], guardada.ficha[k]))) out.push('Ficha');
  if (difiere(local.sipoc, guardada.sipoc)) out.push('SIPOC');

  const pasos = (p: ProcesoCompleto) => p.pasos.map((x, i) => ({ ...x, orden: i + 1 }));
  if (difiere(pasos(local), pasos(guardada))) out.push('Pasos');

  const excepciones = (p: ProcesoCompleto) => p.excepciones.map(({ id: _id, ...rest }) => rest);
  if (difiere(excepciones(local), excepciones(guardada))) out.push('Excepciones');

  const gestion = (p: ProcesoCompleto) => {
    const { entidades_red_nombres: _n, entidades_red, ...rest } = p.campos_gestion;
    return { ...rest, entidades_red: [...(entidades_red ?? [])].sort() };
  };
  if (difiere(gestion(local), gestion(guardada))) out.push('Gestión');
  if (difiere(local.validacion, guardada.validacion)) out.push('Validación');
  return out;
}

/** La fecha del servidor viene en UTC como `YYYY-MM-DD HH:MM:SS`. Devuelve la hora local `HH:MM`. */
export function horaLocalDeGuardado(actualizadoEn: string): string {
  const d = new Date(actualizadoEn.includes('T') ? actualizadoEn : `${actualizadoEn.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}
