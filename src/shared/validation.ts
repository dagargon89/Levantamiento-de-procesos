import { normalizeText } from './coding.js';
import type {
  BlockCompletion,
  EnlaceProceso,
  Paso,
  ProcesoCompleto,
  ProcesoResumen,
  ValidationIssue,
} from './types.js';

export function isProcessValidated(proceso: ProcesoCompleto): boolean {
  const v = proceso.validacion;
  return Boolean(
    v.check_diagrama &&
      v.check_roles &&
      v.check_evidencias &&
      v.check_suplente &&
      v.validado_por.trim().length > 0
  );
}

/**
 * Resolves outgoing targets of a step, returning target step IDs and whether it terminates (fin / handoff).
 */
export function resolveStepTransitions(
  paso: Paso,
  index: number,
  pasos: Paso[],
  enlacesSalientes: EnlaceProceso[]
): { targetIds: string[]; reachesEnd: boolean; invalidTargets: string[] } {
  const validIds = new Set(pasos.map((p) => p.id));
  const targetIds: string[] = [];
  const invalidTargets: string[] = [];
  let reachesEnd = false;

  const stepLinks = enlacesSalientes.filter((e) => e.origen_paso_id === paso.id);
  const hasHandoffOnBranch = (rama: 'default' | 'si' | 'no') =>
    stepLinks.some((e) => e.rama === rama && e.tipo_enlace === 'continua');

  const handleTarget = (target: string, rama: 'default' | 'si' | 'no') => {
    if (!target) {
      if (hasHandoffOnBranch(rama)) {
        reachesEnd = true;
      }
      return;
    }
    if (target === 'fin') {
      reachesEnd = true;
      return;
    }
    if (target === 'enlace') {
      const link = stepLinks.find((e) => e.rama === rama);
      if (link?.tipo_enlace === 'continua') {
        reachesEnd = true;
      } else {
        // subproceso continues to next step or fin
        const nextStep = pasos[index + 1];
        if (nextStep) targetIds.push(nextStep.id);
        else reachesEnd = true;
      }
      return;
    }
    if (target === 'next') {
      const nextStep = pasos[index + 1];
      if (nextStep) targetIds.push(nextStep.id);
      else reachesEnd = true;
      return;
    }
    if (validIds.has(target)) {
      targetIds.push(target);
    } else {
      invalidTargets.push(target);
    }
  };

  if (paso.tipo === 'tarea') {
    handleTarget(paso.siguiente || 'next', 'default');
  } else {
    handleTarget(paso.si_paso_id, 'si');
    handleTarget(paso.no_paso_id, 'no');
  }

  return { targetIds, reachesEnd, invalidTargets };
}

export function validateProceso(
  proceso: ProcesoCompleto,
  allProcesos: ProcesoResumen[] = []
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { ficha, pasos, campos_gestion, enlaces_salientes } = proceso;
  const stepIndexById = new Map<string, number>();
  pasos.forEach((p, idx) => stepIndexById.set(p.id, idx));

  const adj = new Map<string, string[]>();
  const reverseAdj = new Map<string, string[]>();
  const terminalStepIds = new Set<string>();

  pasos.forEach((p) => {
    adj.set(p.id, []);
    reverseAdj.set(p.id, []);
  });

  pasos.forEach((paso, idx) => {
    const num = idx + 1;
    const stepLinks = enlaces_salientes.filter((e) => e.origen_paso_id === paso.id);

    // R01: Paso sin actividad
    if (!paso.actividad.trim()) {
      issues.push({
        code: 'R01',
        severity: 'error',
        message: `Paso ${num} no tiene descripción.`,
        block: 'pasos',
        stepIndex: idx,
        stepId: paso.id,
      });
    }

    // R02: Paso sin rol
    if (!paso.rol.trim()) {
      issues.push({
        code: 'R02',
        severity: 'error',
        message: `Paso ${num} no tiene rol asignado.`,
        block: 'pasos',
        stepIndex: idx,
        stepId: paso.id,
      });
    }

    // R03 & R04: Decisiones
    if (paso.tipo === 'decision') {
      const siHasLink = stepLinks.some((e) => e.rama === 'si');
      const noHasLink = stepLinks.some((e) => e.rama === 'no');
      const hasSi = Boolean(paso.si_paso_id) || siHasLink;
      const hasNo = Boolean(paso.no_paso_id) || noHasLink;

      if (!hasSi || !hasNo) {
        issues.push({
          code: 'R03',
          severity: 'error',
          message: `Paso ${num} es una decisión sin los dos caminos definidos.`,
          block: 'pasos',
          stepIndex: idx,
          stepId: paso.id,
        });
      } else if (
        paso.si_paso_id &&
        paso.no_paso_id &&
        paso.si_paso_id === paso.no_paso_id &&
        paso.si_paso_id !== 'enlace'
      ) {
        issues.push({
          code: 'R04',
          severity: 'error',
          message: `Paso ${num}: los caminos sí y no llevan al mismo lugar.`,
          block: 'pasos',
          stepIndex: idx,
          stepId: paso.id,
        });
      }
    }

    // Transitions + R05
    const { targetIds, reachesEnd, invalidTargets } = resolveStepTransitions(
      paso,
      idx,
      pasos,
      enlaces_salientes
    );

    if (invalidTargets.length > 0) {
      issues.push({
        code: 'R05',
        severity: 'error',
        message: `Paso ${num} apunta a un paso que ya no existe.`,
        block: 'pasos',
        stepIndex: idx,
        stepId: paso.id,
      });
    }

    adj.set(paso.id, targetIds);
    for (const targetId of targetIds) {
      reverseAdj.get(targetId)?.push(paso.id);
    }
    if (reachesEnd) {
      terminalStepIds.add(paso.id);
    }

    // R09: Tarea sin evidencia (aviso suave)
    if (paso.tipo === 'tarea' && paso.actividad.trim() && !paso.evidencia.trim()) {
      issues.push({
        code: 'R09',
        severity: 'info',
        message: `Paso ${num} es una tarea sin evidencia registrada.`,
        block: 'pasos',
        stepIndex: idx,
        stepId: paso.id,
      });
    }
  });

  // R06: Alcanzabilidad desde el primer paso (BFS)
  const reachable = new Set<string>();
  if (pasos.length > 0) {
    const queue = [pasos[0].id];
    reachable.add(pasos[0].id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const next of adj.get(curr) ?? []) {
        if (!reachable.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
    }

    pasos.forEach((paso, idx) => {
      if (!reachable.has(paso.id)) {
        issues.push({
          code: 'R06',
          severity: 'error',
          message: `Paso ${idx + 1} no se alcanza desde el inicio.`,
          block: 'pasos',
          stepIndex: idx,
          stepId: paso.id,
        });
      }
    });
  }

  // R07: Ningún paso llega al fin
  if (pasos.length > 0 && terminalStepIds.size === 0) {
    issues.push({
      code: 'R07',
      severity: 'error',
      message: 'Ningún paso llega al fin del proceso.',
      block: 'pasos',
    });
  }

  // R12: Ciclo sin salida posible hacia el fin (reverse BFS from terminal steps)
  if (pasos.length > 0 && terminalStepIds.size > 0) {
    const canReachEnd = new Set<string>(terminalStepIds);
    const revQueue = Array.from(terminalStepIds);
    while (revQueue.length > 0) {
      const curr = revQueue.shift()!;
      for (const prev of reverseAdj.get(curr) ?? []) {
        if (!canReachEnd.has(prev)) {
          canReachEnd.add(prev);
          revQueue.push(prev);
        }
      }
    }
    const trappedSteps = pasos
      .map((p, idx) => ({ p, num: idx + 1 }))
      .filter(({ p }) => reachable.has(p.id) && !canReachEnd.has(p.id));
    if (trappedSteps.length > 0) {
      const list = trappedSteps.map((s) => s.num).join(', ');
      issues.push({
        code: 'R12',
        severity: 'error',
        message: `Ciclo sin salida hacia el fin detectado en paso(s): ${list}.`,
        block: 'pasos',
      });
    }
  }

  // R08: Falta suplente en la ficha
  if (!ficha.suplente_rol.trim()) {
    issues.push({
      code: 'R08',
      severity: 'warning',
      message: 'Falta el suplente en la ficha.',
      block: 'contexto',
    });
  }

  // R10: Datos personales sin detalle
  if (campos_gestion.datos_personales && !campos_gestion.datos_detalle.trim()) {
    issues.push({
      code: 'R10',
      severity: 'warning',
      message: 'Se indicó manejo de datos personales, pero falta especificar qué datos son.',
      block: 'gestion',
    });
  }

  // R11: Dos procesos con el mismo nombre en la misma entidad y área
  if (ficha.nombre.trim() && ficha.entidad_id && ficha.area_id && allProcesos.length > 0) {
    const normName = normalizeText(ficha.nombre);
    const duplicate = allProcesos.find(
      (other) =>
        other.id !== ficha.id &&
        other.entidad_id === ficha.entidad_id &&
        other.area_id === ficha.area_id &&
        normalizeText(other.nombre) === normName
    );
    if (duplicate) {
      issues.push({
        code: 'R11',
        severity: 'warning',
        message: `Ya existe otro proceso llamado "${duplicate.nombre}" (${duplicate.codigo || 'sin código'}) en la misma entidad y área.`,
        block: 'contexto',
      });
    }
  }

  // R13: Enlaces hacia procesos borrador sin pasos aún
  for (const link of enlaces_salientes) {
    if (link.destino_estado === 'borrador' || (link.destino_num_pasos ?? 0) === 0) {
      issues.push({
        code: 'R13',
        severity: 'info',
        message: `Enlace hacia "${link.destino_nombre || link.destino_codigo}" está en borrador (pendiente de levantar pasos en ${link.destino_area_nombre || 'otra área'}).`,
        block: 'pasos',
        stepId: link.origen_paso_id ?? undefined,
      });
    }
  }

  return issues;
}

export function computeBlockCompletion(proceso: ProcesoCompleto): BlockCompletion {
  const { ficha, sipoc, pasos, excepciones, campos_gestion } = proceso;

  const contexto = Boolean(
    ficha.nombre.trim() && ficha.dueno_rol.trim() && ficha.objetivo.trim()
  );

  const sipocDone = Boolean(
    sipoc.proveedores.trim() &&
      sipoc.entradas.trim() &&
      sipoc.salidas.trim() &&
      sipoc.clientes.trim()
  );

  const pasosDone =
    pasos.length >= 2 && pasos.every((p) => p.actividad.trim() && p.rol.trim());

  const excepcionesDone =
    excepciones.length >= 1 &&
    excepciones.every((e) => e.situacion.trim() && e.accion.trim());

  const gestionDone = Boolean(
    campos_gestion.financiador.trim() &&
      (!campos_gestion.datos_personales || campos_gestion.datos_detalle.trim())
  );

  const validacionDone = isProcessValidated(proceso);

  return {
    contexto,
    sipoc: sipocDone,
    pasos: pasosDone,
    excepciones: excepcionesDone,
    gestion: gestionDone,
    validacion: validacionDone,
  };
}
