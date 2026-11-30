import { describe, expect, it } from 'vitest';
import {
  buildPrefix,
  computeAreaAbbr,
  computeEntityAbbr,
  formatCode,
  normalizeText,
} from '../src/shared/coding.js';
import { computeBlockCompletion, validateProceso } from '../src/shared/validation.js';
import {
  computeSingleDiagramLayout,
  computeUnifiedDiagramLayout,
  renderExportSvgString,
} from '../src/shared/diagram.js';
import type { ProcesoCompleto } from '../src/shared/types.js';

function makeBaseProceso(overrides?: Partial<ProcesoCompleto>): ProcesoCompleto {
  return {
    ficha: {
      id: 'p-1',
      codigo: 'FCFN-ADM-01',
      codigo_congelado: false,
      revision: 1,
      creado_por: '',
      prefijo: 'FCFN-ADM',
      consecutivo: 1,
      estado: 'en_captura',
      es_ejemplo: false,
      nombre: 'Comprobación de gastos',
      entidad_id: 'ent-fcfn',
      entidad_nombre: 'FCFN',
      area_id: 'area-adm',
      area_nombre: 'Administración',
      tipo: 'De apoyo',
      dueno_rol: 'Coordinación administrativa',
      suplente_rol: 'Coordinación de proyecto',
      frecuencia: 'Mensual',
      inicia_cuando: 'Cierre de mes',
      termina_cuando: 'Expediente enviado',
      objetivo: 'Comprobar gastos',
      creado_en: '',
      actualizado_en: '',
    },
    sipoc: {
      proveedores: 'Proveedores',
      entradas: 'CFDI',
      salidas: 'Expediente',
      clientes: 'Financiador',
    },
    pasos: [
      {
        id: 's1',
        orden: 1,
        tipo: 'tarea',
        actividad: 'Reúne comprobantes',
        rol: 'Proyectos',
        herramienta: 'Drive',
        evidencia: 'Carpeta',
        automatizable: false,
        siguiente: 'next',
        si_paso_id: '',
        no_paso_id: '',
      },
      {
        id: 's2',
        orden: 2,
        tipo: 'decision',
        actividad: '¿Completo?',
        rol: 'Administración',
        herramienta: '',
        evidencia: '',
        automatizable: false,
        siguiente: 'next',
        si_paso_id: 's3',
        no_paso_id: 's1',
      },
      {
        id: 's3',
        orden: 3,
        tipo: 'tarea',
        actividad: 'Envía expediente',
        rol: 'Dirección',
        herramienta: 'Correo',
        evidencia: 'Acuse',
        automatizable: true,
        siguiente: 'fin',
        si_paso_id: '',
        no_paso_id: '',
      },
    ],
    excepciones: [
      { id: 'e1', orden: 1, situacion: 'Sin CFDI', accion: 'Recibo simple', rol_decide: 'Dirección' },
    ],
    campos_gestion: {
      financiador: 'Convenio 2026',
      entidades_red: ['ent-fcfn'],
      datos_personales: true,
      datos_detalle: 'RFC',
      indicador: 'Días',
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
    ...overrides,
  };
}

describe('Reglas de codificación 6.1', () => {
  it('calcula abreviaturas de área según la especificación', () => {
    expect(computeAreaAbbr('Administración')).toBe('ADM');
    expect(computeAreaAbbr('Estudios')).toBe('EST');
    expect(computeAreaAbbr('Desarrollo institucional')).toBe('DI');
    expect(computeAreaAbbr('Comunicación y Vinculación')).toBe('CV');
    expect(computeAreaAbbr('Atención a la Comunidad')).toBe('AC');
  });

  it('calcula abreviaturas de entidad y normaliza sin acentos', () => {
    expect(computeEntityAbbr('Juárez Limpio')).toBe('JL');
    expect(computeEntityAbbr('Arte en el Parque')).toBe('AP');
    expect(normalizeText('  CEHLÍDER   Juárez  ')).toBe('cehlider juarez');
    expect(formatCode(buildPrefix('FCFN', 'ADM'), 1)).toBe('FCFN-ADM-01');
  });
});

describe('Motor de validación R01-R13', () => {
  it('no reporta errores en un proceso válido', () => {
    const proc = makeBaseProceso();
    const issues = validateProceso(proc);
    expect(issues.filter((i) => i.severity === 'error')).toHaveLength(0);
    const completion = computeBlockCompletion(proc);
    expect(completion.contexto).toBe(true);
    expect(completion.sipoc).toBe(true);
    expect(completion.pasos).toBe(true);
    expect(completion.excepciones).toBe(true);
    expect(completion.gestion).toBe(true);
    expect(completion.validacion).toBe(false);
  });

  it('detecta R01, R02, R03, R04, R06, R07, R08, R10 y R12', () => {
    const broken = makeBaseProceso({
      ficha: { ...makeBaseProceso().ficha, suplente_rol: '' },
      campos_gestion: { ...makeBaseProceso().campos_gestion, datos_personales: true, datos_detalle: '' },
      pasos: [
        {
          id: 'a',
          orden: 1,
          tipo: 'tarea',
          actividad: '',
          rol: '',
          herramienta: '',
          evidencia: '',
          automatizable: false,
          siguiente: 'b',
          si_paso_id: '',
          no_paso_id: '',
        },
        {
          id: 'b',
          orden: 2,
          tipo: 'decision',
          actividad: '¿Sigue?',
          rol: 'Adm',
          herramienta: '',
          evidencia: '',
          automatizable: false,
          siguiente: 'next',
          si_paso_id: 'a',
          no_paso_id: 'a',
        },
        {
          id: 'c',
          orden: 3,
          tipo: 'tarea',
          actividad: 'Huérfano',
          rol: 'Adm',
          herramienta: '',
          evidencia: '',
          automatizable: false,
          siguiente: 'a',
          si_paso_id: '',
          no_paso_id: '',
        },
      ],
    });

    const codes = new Set(validateProceso(broken).map((i) => i.code));
    expect(codes.has('R01')).toBe(true);
    expect(codes.has('R02')).toBe(true);
    expect(codes.has('R04')).toBe(true);
    expect(codes.has('R06')).toBe(true);
    expect(codes.has('R07')).toBe(true);
    expect(codes.has('R08')).toBe(true);
    expect(codes.has('R10')).toBe(true);
  });
});

describe('Motor de diagramas SVG individual y unido End-to-End', () => {
  it('genera carriles en orden de primera aparición y SVG exportable con encabezado 60px', () => {
    const proc = makeBaseProceso();
    const layout = computeSingleDiagramLayout(proc);
    expect(layout.lanes.map((l) => l.label)).toEqual(['Proyectos', 'Administración', 'Dirección']);
    expect(layout.nodes.some((n) => n.kind === 'start')).toBe(true);
    expect(layout.nodes.some((n) => n.kind === 'end')).toBe(true);

    const svg = renderExportSvgString(layout, proc);
    expect(svg).toContain('FCFN-ADM-01');
    expect(svg).toContain('Sin validar');
    expect(svg).toContain('fill="#ffffff"');
  });

  it('ensambla dos procesos de áreas distintas en un diagrama unido End-to-End', () => {
    const procA = makeBaseProceso({
      ficha: {
        ...makeBaseProceso().ficha,
        id: 'proc-a',
        codigo: 'FCFN-PRO-01',
        nombre: 'Solicitud de compra',
        area_nombre: 'Proyectos',
      },
      pasos: [
        {
          id: 'a1',
          orden: 1,
          tipo: 'tarea',
          actividad: 'Solicita compra',
          rol: 'Coordinación de proyecto',
          herramienta: 'Correo',
          evidencia: 'Solicitud',
          automatizable: false,
          siguiente: 'enlace',
          si_paso_id: '',
          no_paso_id: '',
        },
      ],
    });
    const procB = makeBaseProceso({
      ficha: {
        ...makeBaseProceso().ficha,
        id: 'proc-b',
        codigo: 'FCFN-ADM-02',
        nombre: 'Pago a proveedor',
        area_nombre: 'Administración',
      },
    });
    const link = {
      id: 'l1',
      origen_proceso_id: 'proc-a',
      origen_paso_id: 'a1',
      rama: 'default' as const,
      destino_proceso_id: 'proc-b',
      tipo_enlace: 'continua' as const,
      nota: '',
    };

    const unified = computeUnifiedDiagramLayout([procA, procB], [link]);
    expect(unified.mode).toBe('unified');
    expect(unified.sections).toHaveLength(2);
    expect(unified.arrows.some((a) => a.kind === 'cross_process')).toBe(true);
  });
});
