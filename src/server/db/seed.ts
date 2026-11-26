import type { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { normalizeText } from '../../shared/coding.js';

export function seedDatabase(db: DatabaseSync): void {
  const existingEntities = db.prepare('SELECT COUNT(*) as c FROM entidades').get() as { c: number };
  if (existingEntities.c === 0) {
    const insertEntidad = db.prepare(
      'INSERT INTO entidades (id, nombre, nombre_norm, abreviatura, predefinida) VALUES (?, ?, ?, ?, ?)'
    );
    const iniciales: Array<[string, string, string]> = [
      ['ent-pej', 'PEJ', 'PEJ'],
      ['ent-fcfn', 'FCFN', 'FCFN'],
      ['ent-cehlider', 'CEHLÍDER', 'CEH'],
      ['ent-jl', 'Juárez Limpio', 'JL'],
      ['ent-aep', 'Arte en el Parque', 'AEP'],
    ];
    for (const [id, nombre, abreviatura] of iniciales) {
      insertEntidad.run(id, nombre, normalizeText(nombre), abreviatura, 1);
    }
  }

  const existingAreas = db.prepare('SELECT COUNT(*) as c FROM areas').get() as { c: number };
  if (existingAreas.c === 0) {
    const insertArea = db.prepare(
      'INSERT INTO areas (id, nombre, nombre_norm, abreviatura) VALUES (?, ?, ?, ?)'
    );
    const areasIniciales: Array<[string, string, string]> = [
      ['area-adm', 'Administración', 'ADM'],
      ['area-est', 'Estudios', 'EST'],
      ['area-di', 'Desarrollo institucional', 'DI'],
      ['area-cv', 'Comunicación y Vinculación', 'CV'],
      ['area-pro', 'Proyectos', 'PRO'],
    ];
    for (const [id, nombre, abreviatura] of areasIniciales) {
      insertArea.run(id, nombre, normalizeText(nombre), abreviatura);
    }
  }

  const existingCatalog = db.prepare('SELECT COUNT(*) as c FROM catalogo_items').get() as { c: number };
  if (existingCatalog.c === 0) {
    const insertCat = db.prepare(
      'INSERT OR IGNORE INTO catalogo_items (id, tipo, nombre, nombre_norm) VALUES (?, ?, ?, ?)'
    );
    const roles = [
      'Coordinación administrativa',
      'Coordinación de proyecto',
      'Administración',
      'Dirección',
      'Contabilidad',
    ];
    const herramientas = [
      'Google Drive',
      'n8n',
      'Correo',
      'Plantilla de expediente',
      'Firma digital',
      'Excel / Google Sheets',
    ];
    const financiadores = ['Convenio Desafío 2026'];

    for (const r of roles) insertCat.run(crypto.randomUUID(), 'rol', r, normalizeText(r));
    for (const h of herramientas) insertCat.run(crypto.randomUUID(), 'herramienta', h, normalizeText(h));
    for (const f of financiadores) insertCat.run(crypto.randomUUID(), 'financiador', f, normalizeText(f));
  }

  // Seed sample process (Section 11) if no processes exist at all
  const existingProcesos = db.prepare('SELECT COUNT(*) as c FROM procesos').get() as { c: number };
  if (existingProcesos.c === 0) {
    db.prepare(
      `INSERT INTO prefijo_contadores (prefijo, ultimo_consecutivo) VALUES ('FCFN-ADM', 1)
       ON CONFLICT(prefijo) DO UPDATE SET ultimo_consecutivo = MAX(ultimo_consecutivo, 1)`
    ).run();

    const procId = 'proc-ejemplo-fcfn-adm-01';
    db.prepare(`
      INSERT INTO procesos (
        id, codigo, codigo_congelado, prefijo, consecutivo, estado, es_ejemplo,
        nombre, entidad_id, area_id, tipo, dueno_rol, suplente_rol,
        frecuencia, inicia_cuando, termina_cuando, objetivo,
        sipoc_proveedores, sipoc_entradas, sipoc_salidas, sipoc_clientes,
        gestion_financiador, gestion_datos_personales, gestion_datos_detalle, gestion_indicador
      ) VALUES (
        ?, 'FCFN-ADM-01', 0, 'FCFN-ADM', 1, 'en_captura', 1,
        'Comprobación de gastos de proyecto', 'ent-fcfn', 'area-adm', 'De apoyo',
        'Coordinación administrativa', 'Coordinación de proyecto',
        'Mensual', 'Cierre de mes del proyecto', 'Expediente enviado al financiador',
        'Integrar la comprobación de cada gasto del proyecto con evidencia válida para el financiador.',
        'Coordinación de proyecto, proveedores', 'CFDI, recibos, listas de asistencia',
        'Expediente de comprobación autorizado', 'Financiador, contabilidad',
        'Convenio Desafío 2026', 1,
        'RFC y nombre de proveedores; nombres en listas de asistencia',
        'Días entre el gasto y su comprobación'
      )
    `).run(procId);

    const insertEntRed = db.prepare(
      'INSERT OR IGNORE INTO proceso_entidades_red (proceso_id, entidad_id) VALUES (?, ?)'
    );
    insertEntRed.run(procId, 'ent-fcfn');
    insertEntRed.run(procId, 'ent-pej');

    const insertPaso = db.prepare(`
      INSERT INTO pasos (
        id, proceso_id, orden, tipo, actividad, rol, herramienta, evidencia,
        automatizable, siguiente, si_paso_id, no_paso_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const pasosEjemplo: Array<[string, number, string, string, string, string, string, number, string, string, string]> = [
      ['p1', 1, 'tarea', 'Reúne comprobantes del mes', 'Coordinación de proyecto', 'Google Drive', 'Carpeta del proyecto', 0, 'next', '', ''],
      ['p2', 2, 'tarea', 'Valida CFDI ante el SAT', 'Administración', 'n8n', 'Reporte de validación', 1, 'next', '', ''],
      ['p3', 3, 'decision', '¿Comprobación completa?', 'Administración', '', '', 0, 'next', 'p5', 'p4'],
      ['p4', 4, 'tarea', 'Solicita faltantes a coordinación', 'Administración', 'Correo', 'Correo enviado', 1, 'p1', '', ''],
      ['p5', 5, 'tarea', 'Integra expediente', 'Administración', 'Plantilla de expediente', 'Expediente PDF', 0, 'next', '', ''],
      ['p6', 6, 'tarea', 'Autoriza y envía al financiador', 'Dirección', 'Firma digital', 'Oficio firmado', 0, 'fin', '', ''],
    ];
    for (const p of pasosEjemplo) {
      insertPaso.run(p[0], procId, p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10]);
    }

    const insertExc = db.prepare(
      'INSERT INTO excepciones (id, proceso_id, orden, situacion, accion, rol_decide) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertExc.run(
      'exc-1',
      procId,
      1,
      'El proveedor no emite CFDI',
      'Se usa recibo simple con autorización de dirección',
      'Dirección'
    );
    insertExc.run(
      'exc-2',
      procId,
      2,
      'El financiador cambia el formato a mitad del convenio',
      'Se actualiza la plantilla y se avisa a coordinación',
      'Administración'
    );
  }
}
