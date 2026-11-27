import type { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { prepared } from '../db/stmt.js';
import type { OrigenVersion, Paso, VersionPasos, VersionPasosDetalle } from '../../shared/types.js';

/** Maximum versions kept per process (the oldest automatic ones are pruned first). */
export const MAX_VERSIONES = 60;
/** Automatic snapshots during normal editing are taken at most once per this window. */
export const AUTO_SNAPSHOT_MINUTES = 10;

export function readPasos(db: DatabaseSync, procesoId: string): Paso[] {
  return (
    prepared(db, 'SELECT * FROM pasos WHERE proceso_id = ? ORDER BY orden ASC').all(procesoId) as Array<
      Record<string, unknown>
    >
  ).map((s) => ({
    id: String(s.id),
    orden: Number(s.orden),
    tipo: s.tipo as Paso['tipo'],
    actividad: String(s.actividad ?? ''),
    rol: String(s.rol ?? ''),
    herramienta: String(s.herramienta ?? ''),
    evidencia: String(s.evidencia ?? ''),
    automatizable: Boolean(s.automatizable),
    siguiente: String(s.siguiente ?? 'next'),
    si_paso_id: String(s.si_paso_id ?? ''),
    no_paso_id: String(s.no_paso_id ?? ''),
  }));
}

/** Content fingerprint of a list of steps (ignores `orden`, which is the array position). */
export function pasosFingerprint(pasos: Paso[]): string {
  return JSON.stringify(
    pasos.map((p) => [
      p.id,
      p.tipo,
      p.actividad,
      p.rol,
      p.herramienta,
      p.evidencia,
      p.automatizable,
      p.siguiente,
      p.si_paso_id,
      p.no_paso_id,
    ])
  );
}

const hasContent = (pasos: Paso[]) => pasos.some((p) => p.actividad.trim() || p.rol.trim());

function mapVersion(r: Record<string, unknown>): VersionPasos {
  return {
    id: String(r.id),
    proceso_id: String(r.proceso_id),
    origen: r.origen as OrigenVersion,
    descripcion: String(r.descripcion ?? ''),
    num_pasos: Number(r.num_pasos ?? 0),
    creado_en: String(r.creado_en),
  };
}

export function listVersiones(db: DatabaseSync, procesoId: string): VersionPasos[] {
  return (
    prepared(
      db,
      `SELECT id, proceso_id, origen, descripcion, num_pasos, creado_en
       FROM pasos_versiones WHERE proceso_id = ? ORDER BY creado_en DESC, rowid DESC`
    ).all(procesoId) as Array<Record<string, unknown>>
  ).map(mapVersion);
}

export function getVersion(db: DatabaseSync, procesoId: string, versionId: string): VersionPasosDetalle | null {
  const row = prepared(db, 'SELECT * FROM pasos_versiones WHERE id = ? AND proceso_id = ?').get(versionId, procesoId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return { ...mapVersion(row), pasos: JSON.parse(String(row.pasos_json)) as Paso[] };
}

function latestVersionRow(db: DatabaseSync, procesoId: string) {
  return prepared(
    db,
    'SELECT * FROM pasos_versiones WHERE proceso_id = ? ORDER BY creado_en DESC, rowid DESC LIMIT 1'
  ).get(procesoId) as Record<string, unknown> | undefined;
}

/**
 * Stores a snapshot of `pasos` (by default, the steps currently saved for the process).
 * Returns null when there is nothing worth keeping: no content, or identical to the latest version.
 */
export function crearVersion(
  db: DatabaseSync,
  procesoId: string,
  origen: OrigenVersion,
  descripcion = '',
  pasos: Paso[] = readPasos(db, procesoId)
): VersionPasos | null {
  if (!hasContent(pasos)) return null;
  const latest = latestVersionRow(db, procesoId);
  const fingerprint = pasosFingerprint(pasos);
  if (latest && pasosFingerprint(JSON.parse(String(latest.pasos_json)) as Paso[]) === fingerprint) {
    // Same content already stored: a manual save still gets its own name.
    if (origen !== 'manual') return null;
  }

  const id = `ver-${crypto.randomUUID().slice(0, 12)}`;
  prepared(
    db,
    'INSERT INTO pasos_versiones (id, proceso_id, origen, descripcion, num_pasos, pasos_json) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, procesoId, origen, descripcion.trim().slice(0, 200), pasos.length, JSON.stringify(pasos));
  prunarVersiones(db, procesoId);
  return mapVersion(
    prepared(db, 'SELECT id, proceso_id, origen, descripcion, num_pasos, creado_en FROM pasos_versiones WHERE id = ?').get(
      id
    ) as Record<string, unknown>
  );
}

/**
 * Called on every save, before the steps are overwritten: keeps the previous design
 * when the steps change, at most once every AUTO_SNAPSHOT_MINUTES.
 */
export function snapshotAntesDeGuardar(db: DatabaseSync, procesoId: string, nuevosPasos: Paso[]): void {
  const actuales = readPasos(db, procesoId);
  if (!hasContent(actuales) || pasosFingerprint(actuales) === pasosFingerprint(nuevosPasos)) return;
  const reciente = prepared(
    db,
    `SELECT 1 FROM pasos_versiones
     WHERE proceso_id = ? AND creado_en > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
     LIMIT 1`
  ).get(procesoId, `-${AUTO_SNAPSHOT_MINUTES} minutes`);
  if (reciente) return;
  crearVersion(db, procesoId, 'auto', 'Autoguardado mientras se editaba', actuales);
}

function prunarVersiones(db: DatabaseSync, procesoId: string): void {
  const total = Number(
    (prepared(db, 'SELECT COUNT(*) AS n FROM pasos_versiones WHERE proceso_id = ?').get(procesoId) as { n: number }).n
  );
  let excess = total - MAX_VERSIONES;
  if (excess <= 0) return;
  // Oldest automatic snapshots go first, then the oldest of any kind.
  for (const filtro of ["AND origen = 'auto'", '']) {
    if (excess <= 0) break;
    const ids = prepared(
      db,
      `SELECT id FROM pasos_versiones WHERE proceso_id = ? ${filtro} ORDER BY creado_en ASC, rowid ASC LIMIT ?`
    ).all(procesoId, excess) as Array<{ id: string }>;
    for (const { id } of ids) prepared(db, 'DELETE FROM pasos_versiones WHERE id = ?').run(id);
    excess -= ids.length;
  }
}

export function eliminarVersion(db: DatabaseSync, procesoId: string, versionId: string): boolean {
  return prepared(db, 'DELETE FROM pasos_versiones WHERE id = ? AND proceso_id = ?').run(versionId, procesoId).changes > 0;
}
