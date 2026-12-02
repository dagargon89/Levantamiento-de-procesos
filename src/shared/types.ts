export type TipoProceso = 'Estratégico' | 'Operativo' | 'De apoyo';
export type TipoPaso = 'tarea' | 'decision';
export type EstadoProceso = 'borrador' | 'en_captura' | 'validado';
export type TipoEnlace = 'continua' | 'subproceso' | 'alimenta';
export type RamaEnlace = 'default' | 'si' | 'no';
export type BlockKey = 'contexto' | 'sipoc' | 'pasos' | 'excepciones' | 'gestion' | 'validacion';

export interface Entidad {
  id: string;
  nombre: string;
  abreviatura: string;
  predefinida: boolean;
}

export interface Area {
  id: string;
  nombre: string;
  abreviatura: string;
}

export interface CatalogoItem {
  id: string;
  tipo: 'rol' | 'herramienta' | 'financiador';
  nombre: string;
}

export interface Catalogos {
  entidades: Entidad[];
  areas: Area[];
  roles: CatalogoItem[];
  herramientas: CatalogoItem[];
  financiadores: CatalogoItem[];
}

export interface Paso {
  id: string;
  orden: number;
  tipo: TipoPaso;
  actividad: string;
  rol: string;
  herramienta: string;
  evidencia: string;
  automatizable: boolean;
  /** 'next' | 'fin' | 'enlace' | stepId */
  siguiente: string;
  /** '' | 'fin' | 'enlace' | stepId */
  si_paso_id: string;
  /** '' | 'fin' | 'enlace' | stepId */
  no_paso_id: string;
}

export interface Excepcion {
  id: string;
  orden: number;
  situacion: string;
  accion: string;
  rol_decide: string;
}

export interface EnlaceProceso {
  id: string;
  origen_proceso_id: string;
  origen_paso_id: string | null;
  rama: RamaEnlace;
  destino_proceso_id: string;
  tipo_enlace: TipoEnlace;
  nota: string;
  // Hydrated metadata
  origen_codigo?: string;
  origen_nombre?: string;
  origen_area_nombre?: string;
  origen_entidad_nombre?: string;
  destino_codigo?: string;
  destino_nombre?: string;
  destino_area_nombre?: string;
  destino_entidad_nombre?: string;
  destino_estado?: EstadoProceso;
  destino_num_pasos?: number;
}

export interface FichaProceso {
  id: string;
  codigo: string;
  codigo_congelado: boolean;
  prefijo: string;
  consecutivo: number | null;
  estado: EstadoProceso;
  es_ejemplo: boolean;
  nombre: string;
  entidad_id: string | null;
  entidad_nombre?: string;
  entidad_abreviatura?: string;
  area_id: string | null;
  area_nombre?: string;
  area_abreviatura?: string;
  tipo: TipoProceso;
  dueno_rol: string;
  suplente_rol: string;
  frecuencia: string;
  inicia_cuando: string;
  termina_cuando: string;
  objetivo: string;
  creado_en: string;
  actualizado_en: string;
  /** Número de guardado del proceso. El cliente lo devuelve al guardar para detectar conflictos. */
  revision: number;
  /** Nombre de quien creó el proceso (texto libre; no hay cuentas de usuario). */
  creado_por: string;
}

export interface SipocData {
  proveedores: string;
  entradas: string;
  salidas: string;
  clientes: string;
}

export interface CamposGestion {
  financiador: string;
  entidades_red: string[]; // entidad ids
  entidades_red_nombres?: string[];
  datos_personales: boolean;
  datos_detalle: string;
  indicador: string;
}

export interface ValidacionData {
  check_diagrama: boolean;
  check_roles: boolean;
  check_evidencias: boolean;
  check_suplente: boolean;
  validado_por: string;
  fecha: string;
}

export interface ProcesoCompleto {
  ficha: FichaProceso;
  sipoc: SipocData;
  pasos: Paso[];
  excepciones: Excepcion[];
  campos_gestion: CamposGestion;
  validacion: ValidacionData;
  enlaces_salientes: EnlaceProceso[];
  enlaces_entrantes: EnlaceProceso[];
}

export interface ProcesoResumen {
  id: string;
  codigo: string;
  nombre: string;
  estado: EstadoProceso;
  es_ejemplo: boolean;
  entidad_id: string | null;
  entidad_nombre: string;
  area_id: string | null;
  area_nombre: string;
  tipo: TipoProceso;
  dueno_rol: string;
  /** Nombre de quien creó el proceso (vacío en los anteriores a que se registrara). */
  creado_por: string;
  num_pasos: number;
  num_excepciones: number;
  num_enlaces_salientes: number;
  num_enlaces_entrantes: number;
  validado_por: string;
  actualizado_en: string;
}

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  block: BlockKey;
  stepIndex?: number;
  stepId?: string;
}

export interface BlockCompletion {
  contexto: boolean;
  sipoc: boolean;
  pasos: boolean;
  excepciones: boolean;
  gestion: boolean;
  validacion: boolean;
}

export interface BlockDefinition {
  key: BlockKey;
  index: number;
  title: string;
  shortTitle: string;
  minutes: number;
  description: string;
  questions: string[];
}

export const BLOCK_DEFINITIONS: BlockDefinition[] = [
  {
    key: 'contexto',
    index: 1,
    title: 'Contexto',
    shortTitle: 'Contexto',
    minutes: 5,
    description: 'Nombre, entidad, área, tipo, dueño, suplente y objetivo del proceso.',
    questions: [
      '¿Cómo le llaman ustedes a este proceso?',
      '¿Qué lo dispara y cuándo se considera terminado?',
      '¿Quién responde si sale mal? ¿Quién lo cubre si falta?',
    ],
  },
  {
    key: 'sipoc',
    index: 2,
    title: 'SIPOC',
    shortTitle: 'SIPOC',
    minutes: 10,
    description: 'Proveedores, entradas, salidas y clientes internos o externos.',
    questions: [
      '¿Qué necesitan recibir para empezar y de quién?',
      '¿Qué entregan al final?',
      '¿Quién usa ese resultado? ¿Alimenta otro proceso de otra área?',
    ],
  },
  {
    key: 'pasos',
    index: 3,
    title: 'Pasos',
    shortTitle: 'Pasos',
    minutes: 20,
    description: 'Secuencia normal de inicio a fin, roles, herramientas, evidencias y enlaces.',
    questions: [
      'Cuéntenme la última vez que lo hicieron, paso por paso.',
      '¿Quién hace esto exactamente? (el puesto/rol, no la persona)',
      '¿En qué punto se decide algo? ¿Qué pasa en cada caso?',
      '¿Algún paso continúa o dispara un proceso de otra área?',
    ],
  },
  {
    key: 'excepciones',
    index: 4,
    title: 'Excepciones',
    shortTitle: 'Excepciones',
    minutes: 10,
    description: 'Qué pasa cuando algo falla, falta un documento o cambia la temporada.',
    questions: [
      '¿Qué es lo que más seguido sale mal?',
      '¿Qué hacen cuando falta un documento o una firma?',
      '¿Hay temporadas donde cambia el proceso?',
    ],
  },
  {
    key: 'gestion',
    index: 5,
    title: 'Gestión y red',
    shortTitle: 'Gestión',
    minutes: 5,
    description: 'Financiador/proyecto, entidades involucradas, datos personales e indicador.',
    questions: [
      '¿Para qué financiador, cliente, convenio o proyecto existe este proceso?',
      '¿Qué entidades de la red o externas participan?',
      '¿Se manejan datos personales de beneficiarios, clientes, donantes o proveedores?',
    ],
  },
  {
    key: 'validacion',
    index: 6,
    title: 'Validación',
    shortTitle: 'Validación',
    minutes: 5,
    description: 'Revisión de reglas automáticas, diagrama y confirmación del área.',
    questions: [
      'Revisemos juntos el diagrama: ¿falta o sobra algo?',
      '¿Los enlaces con otras áreas reflejan la realidad?',
      '¿Quién da por validado este levantamiento?',
    ],
  },
];

export const TIPOS_PROCESO: TipoProceso[] = ['Estratégico', 'Operativo', 'De apoyo'];

/** Texto de ayuda del formulario: qué significa cada tipo de proceso y cómo reconocerlo. */
export const AYUDA_TIPO_PROCESO: Record<TipoProceso, { resumen: string; ejemplos: string; pregunta: string }> = {
  Estratégico: {
    resumen: 'Define el rumbo de la organización: planea, fija políticas, mide resultados y supervisa. Lo lleva la dirección.',
    ejemplos: 'Planeación anual, definición de objetivos, evaluación de resultados, gestión del consejo.',
    pregunta: '¿Define hacia dónde va la organización y cómo se mide?',
  },
  Operativo: {
    resumen: 'Es lo que hace la organización para cumplir su misión: produce directamente lo que reciben las personas beneficiarias.',
    ejemplos: 'Ejecución de proyectos, atención a beneficiarios, talleres o capacitaciones, entrega de apoyos.',
    pregunta: 'Si deja de hacerse, ¿la organización deja de cumplir su misión o de servir a la gente?',
  },
  'De apoyo': {
    resumen: 'Da los recursos y las condiciones para que los demás procesos funcionen. No entrega valor directo a quien se atiende.',
    ejemplos: 'Compras, administración y finanzas, contabilidad, recursos humanos, sistemas, mantenimiento.',
    pregunta: '¿Lo necesitan los demás procesos para poder operar?',
  },
};

export const TOTAL_MEETING_MINUTES = 55;

// --- Historial de pasos (versiones del diagrama) ---

/** Qué provocó la instantánea: se guarda el estado ANTERIOR a ese cambio (salvo 'manual'). */
export type OrigenVersion = 'manual' | 'auto' | 'importacion' | 'ia' | 'restauracion';

export interface VersionPasos {
  id: string;
  proceso_id: string;
  origen: OrigenVersion;
  descripcion: string;
  num_pasos: number;
  /** ISO 8601 (UTC). */
  creado_en: string;
}

export interface VersionPasosDetalle extends VersionPasos {
  pasos: Paso[];
}

// --- Generación de pasos con IA ---

export interface GenerarPasosRequest {
  /** Lo que el área cuenta del proceso: notas, transcripción, viñetas… */
  descripcion: string;
  /** Usar los pasos ya capturados como base para corregirlos o completarlos. */
  usarPasosActuales?: boolean;
}

export interface GenerarPasosResponse {
  /** Diagrama en el formato JSON importable (`levantamiento-procesos/diagrama`). */
  diagrama: {
    formato: string;
    version: number;
    nombre: string;
    pasos: Array<Record<string, unknown>>;
  };
  /** Supuestos que hizo la IA y preguntas para confirmar con el área. */
  supuestos: string[];
  modelo: string;
}

export interface EstadoIA {
  disponible: boolean;
  modelo: string;
  motivo?: string;
}

/** Respuesta 409 de `PUT /api/procesos/:id`: otra persona guardó este proceso después de que se abrió. */
export interface ConflictoGuardado {
  error: string;
  codigo: 'conflicto';
  /** Estado actual guardado en el servidor. */
  actual: ProcesoCompleto;
}

// --- Acceso por invitación con aprobación ---

export type RolSesion = 'admin' | 'usuario' | 'pendiente' | 'rechazado' | 'sin_acceso';

/** Quién es esta persona para el servidor. `configurada` es false si el servidor no tiene contraseña de administrador. */
export interface SesionInfo {
  rol: RolSesion;
  nombre?: string;
  configurada: boolean;
}

export type EstadoAcceso = 'pendiente' | 'aprobado' | 'rechazado' | 'revocado';

export interface AccesoResumen {
  id: string;
  nombre: string;
  estado: EstadoAcceso;
  /** Por ejemplo "Chrome en Android": ayuda a distinguir dispositivos. */
  dispositivo: string;
  creado_en: string;
  resuelto_en: string | null;
  expira_en: string | null;
}

/** Código del QR vigente. Se comparte como `/?acceso=<token>`. */
export interface InvitacionActiva {
  token: string;
  creado_en: string;
  expira_en: string;
}

export interface PanelAccesos {
  invitacion: InvitacionActiva | null;
  pendientes: AccesoResumen[];
  activos: AccesoResumen[];
}
