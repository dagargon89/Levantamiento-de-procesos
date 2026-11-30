import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_JSON_TEMPLATE,
  DIAGRAM_MERMAID_EXAMPLE,
  DiagramImportError,
  detectDiagramFormat,
  exportDiagramJson,
  exportDiagramMermaid,
  importDiagram,
} from '../src/shared/diagramImport.js';
import { computeSingleDiagramLayout } from '../src/shared/diagram.js';
import type { Paso, ProcesoCompleto } from '../src/shared/types.js';

function idGen(prefix = 'n') {
  let i = 0;
  return () => `${prefix}${++i}`;
}

function makeProceso(pasos: Paso[]): ProcesoCompleto {
  return {
    ficha: {
      id: 'proc-1',
      codigo: 'FCFN-ADM-01',
      codigo_congelado: false,
      revision: 1,
      creado_por: '',
      prefijo: 'FCFN-ADM',
      consecutivo: 1,
      estado: 'en_captura',
      es_ejemplo: false,
      nombre: 'Comprobación de gastos',
      entidad_id: null,
      area_id: null,
      tipo: 'De apoyo',
      dueno_rol: '',
      suplente_rol: '',
      frecuencia: '',
      inicia_cuando: '',
      termina_cuando: '',
      objetivo: '',
      creado_en: '',
      actualizado_en: '',
    },
    sipoc: { proveedores: '', entradas: '', salidas: '', clientes: '' },
    pasos,
    excepciones: [],
    campos_gestion: {
      financiador: '',
      entidades_red: [],
      datos_personales: false,
      datos_detalle: '',
      indicador: '',
    },
    validacion: {
      check_diagrama: false,
      check_roles: false,
      check_evidencias: false,
      check_suplente: false,
      validado_por: '',
      fecha: '',
    },
    enlaces_salientes: [],
    enlaces_entrantes: [],
  };
}

const paso = (p: Partial<Paso> & Pick<Paso, 'id' | 'tipo' | 'actividad'>): Paso => ({
  orden: 0,
  rol: 'Rol A',
  herramienta: '',
  evidencia: '',
  automatizable: false,
  siguiente: 'next',
  si_paso_id: '',
  no_paso_id: '',
  ...p,
});

/** A process with a decision, a loop back and a forward jump. */
const SAMPLE = makeProceso([
  paso({ id: 's1', tipo: 'tarea', actividad: 'Recibir solicitud', rol: 'Recepción' }),
  paso({ id: 's2', tipo: 'decision', actividad: '¿Está completa?', rol: 'Revisión', si_paso_id: 's4', no_paso_id: 's3' }),
  paso({ id: 's3', tipo: 'tarea', actividad: 'Pedir faltantes', rol: 'Revisión', siguiente: 's1', automatizable: true }),
  paso({ id: 's4', tipo: 'tarea', actividad: 'Registrar', rol: 'Recepción', herramienta: 'ERP', siguiente: 'fin' }),
]);

function shapeOf(pasos: Paso[]) {
  // Reference-independent description of the flow.
  const idx = (id: string) => {
    const i = pasos.findIndex((p) => p.id === id);
    return i >= 0 ? i + 1 : id;
  };
  return pasos.map((p) => ({
    tipo: p.tipo,
    actividad: p.actividad,
    rol: p.rol,
    siguiente: p.tipo === 'tarea' ? idx(p.siguiente) : undefined,
    si: p.tipo === 'decision' ? idx(p.si_paso_id) : undefined,
    no: p.tipo === 'decision' ? idx(p.no_paso_id) : undefined,
  }));
}

describe('Importar diagrama: detección', () => {
  it('detecta JSON, Mermaid y bloques ```mermaid', () => {
    expect(detectDiagramFormat('  {"pasos": []}')).toBe('json');
    expect(detectDiagramFormat('[]')).toBe('json');
    expect(detectDiagramFormat('flowchart LR\n A-->B')).toBe('mermaid');
    expect(detectDiagramFormat('# Doc\n```mermaid\ngraph TD\nA-->B\n```')).toBe('mermaid');
    expect(detectDiagramFormat('hola')).toBeNull();
    expect(() => importDiagram('hola')).toThrow(DiagramImportError);
  });
});

describe('Importar diagrama: JSON', () => {
  it('importa la plantilla con referencias por número y genera ids nuevos', () => {
    const res = importDiagram(JSON.stringify(DIAGRAM_JSON_TEMPLATE), { newId: idGen() });
    expect(res.formato).toBe('json');
    expect(res.nombre).toBe('Comprobación de gastos');
    expect(res.warnings).toEqual([]);
    expect(res.pasos.map((p) => p.id)).toEqual(['n1', 'n2', 'n3', 'n4']);
    const [p1, p2, p3, p4] = res.pasos;
    expect(p1.siguiente).toBe('next');
    expect(p2).toMatchObject({ tipo: 'decision', si_paso_id: 'n4', no_paso_id: 'n3' });
    expect(p3).toMatchObject({ siguiente: 'n1', automatizable: true });
    expect(p4.siguiente).toBe('fin');
  });

  it('resuelve referencias por id de texto y convierte "siguiente" al paso inmediato en next', () => {
    const json = {
      pasos: [
        { id: 'a', actividad: 'Uno', rol: 'R', siguiente: 'b' },
        { id: 'b', tipo: 'decisión', actividad: '¿Dos?', rol: 'R', si: 'c', no: 'fin' },
        { id: 'c', tipo: 'task', actividad: 'Tres', rol: 'R', siguiente: 'a' },
      ],
    };
    const res = importDiagram(JSON.stringify(json), { newId: idGen() });
    expect(res.pasos[0].siguiente).toBe('next');
    expect(res.pasos[1]).toMatchObject({ tipo: 'decision', si_paso_id: 'n3', no_paso_id: 'fin' });
    expect(res.pasos[2]).toMatchObject({ tipo: 'tarea', siguiente: 'n1' });
  });

  it('reimporta el JSON completo exportado por la app con ids nuevos y referencias reasignadas', () => {
    const res = importDiagram(JSON.stringify(SAMPLE), { newId: idGen('x') });
    expect(res.nombre).toBe('Comprobación de gastos');
    const oldIds = new Set(SAMPLE.pasos.map((p) => p.id));
    for (const p of res.pasos) {
      expect(oldIds.has(p.id)).toBe(false);
      for (const ref of [p.siguiente, p.si_paso_id, p.no_paso_id]) expect(oldIds.has(ref)).toBe(false);
    }
    expect(shapeOf(res.pasos)).toEqual(shapeOf(SAMPLE.pasos));
  });

  it('toma un proceso de la exportación por área y lista los disponibles', () => {
    const other = makeProceso([paso({ id: 'o1', tipo: 'tarea', actividad: 'Otro' })]);
    other.ficha.nombre = 'Otro proceso';
    other.ficha.codigo = 'X-01';
    const area = { exportado_en: '', procesos: [SAMPLE, other] };
    const res = importDiagram(JSON.stringify(area), { procesoIndex: 1, newId: idGen() });
    expect(res.procesosDisponibles).toEqual(['FCFN-ADM-01 · Comprobación de gastos', 'X-01 · Otro proceso']);
    expect(res.procesoIndex).toBe(1);
    expect(res.nombre).toBe('Otro proceso');
    expect(res.pasos).toHaveLength(1);
  });

  it('convierte enlaces y destinos desconocidos con advertencia', () => {
    const json = [
      { actividad: 'Uno', siguiente: 'enlace' },
      { tipo: 'decision', actividad: '¿Dos?', si: 99, no: 'enlace' },
    ];
    const res = importDiagram(JSON.stringify(json), { newId: idGen() });
    expect(res.pasos[0].siguiente).toBe('next');
    expect(res.pasos[1]).toMatchObject({ si_paso_id: '', no_paso_id: '' });
    expect(res.warnings).toHaveLength(3);
  });

  it('rechaza JSON inválido o sin pasos', () => {
    expect(() => importDiagram('{ pasos: ')).toThrow(/JSON no es válido/);
    expect(() => importDiagram('{"foo": 1}')).toThrow(/lista de pasos/);
    expect(() => importDiagram('{"pasos": []}')).toThrow(/no contiene pasos/);
  });
});

describe('Importar diagrama: Mermaid', () => {
  it('importa el ejemplo con roles por subgraph, ramas Sí/No y terminales', () => {
    const res = importDiagram(DIAGRAM_MERMAID_EXAMPLE, { newId: idGen() });
    expect(res.formato).toBe('mermaid');
    expect(res.warnings).toEqual([]);
    expect(res.pasos.map((p) => p.actividad)).toEqual([
      'Recibir comprobantes del proyecto',
      '¿Los comprobantes están completos?',
      'Registrar gasto en contabilidad',
      'Solicitar comprobantes faltantes',
    ]);
    const [a, b, d, c] = res.pasos;
    expect(a.rol).toBe('Coordinación de proyecto');
    expect(b).toMatchObject({ tipo: 'decision', rol: 'Coordinación administrativa', si_paso_id: d.id, no_paso_id: c.id });
    expect(d.siguiente).toBe('fin');
    expect(c.siguiente).toBe(a.id);
  });

  it('acepta cadenas, etiquetas "-- texto -->", & y graph en una línea', () => {
    const src = 'graph TD; A[Uno] --> B{¿Dos?} -- no --> C(Tres) & D[Cuatro]\nB -- sí --> E[Cinco]';
    const res = importDiagram(src, { newId: idGen() });
    const byText = (t: string) => res.pasos.find((p) => p.actividad === t)!;
    expect(byText('¿Dos?')).toMatchObject({ si_paso_id: byText('Cinco').id, no_paso_id: byText('Tres').id });
    // Tres and Cuatro both come from B "no": the extra exit is reported.
    expect(res.warnings.some((w) => w.includes('más de una salida "No"'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('subgraph'))).toBe(true);
  });

  it('rechaza Mermaid sin encabezado o sin pasos', () => {
    expect(() => importDiagram('flowchart LR\n  a((Inicio)) --> b((Fin))')).toThrow(/no contiene tareas/);
    expect(() => importDiagram('```mermaid\nA --> B\nflowchart LR\n```')).toThrow(DiagramImportError);
  });
});

describe('Exportar e importar: ida y vuelta', () => {
  it('JSON propio conserva el flujo', () => {
    const exported = exportDiagramJson(SAMPLE);
    const res = importDiagram(JSON.stringify(exported), { newId: idGen() });
    expect(res.warnings).toEqual([]);
    expect(shapeOf(res.pasos)).toEqual(shapeOf(SAMPLE.pasos));
  });

  it('Mermaid conserva orden, roles y ramas', () => {
    const mermaid = exportDiagramMermaid(SAMPLE);
    const res = importDiagram(mermaid, { newId: idGen() });
    expect(res.nombre).toBe('Comprobación de gastos');
    expect(res.warnings).toEqual([]);
    expect(shapeOf(res.pasos)).toEqual(shapeOf(SAMPLE.pasos));
    const original = computeSingleDiagramLayout(SAMPLE);
    const reimported = computeSingleDiagramLayout(makeProceso(res.pasos));
    expect(reimported.nodes).toHaveLength(original.nodes.length);
    expect(reimported.arrows).toHaveLength(original.arrows.length);
    expect(reimported.lanes.map((l) => l.label)).toEqual(original.lanes.map((l) => l.label));
  });
});
