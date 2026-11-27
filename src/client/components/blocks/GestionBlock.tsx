import React from 'react';
import { Cpu, FileCheck2 } from 'lucide-react';
import { BLOCK_DEFINITIONS, type Catalogos, type ProcesoCompleto } from '@shared/types';
import { computeEntityAbbr } from '@shared/coding';
import {
  InlineCreatableSelect,
  InlineMultiCreatable,
  type SelectOption,
} from '../InlineCreatableSelect';
import { SuggestedQuestions } from '../SuggestedQuestions';

interface GestionBlockProps {
  proceso: ProcesoCompleto;
  catalogos: Catalogos;
  onChange: (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => void;
  onCreateEntidad: (nombre: string, abbr?: string) => Promise<SelectOption | null>;
  onCreateFinanciador: (nombre: string) => Promise<SelectOption | null>;
}

const GestionBlockInner: React.FC<GestionBlockProps> = ({
  proceso,
  catalogos,
  onChange,
  onCreateEntidad,
  onCreateFinanciador,
}) => {
  const def = BLOCK_DEFINITIONS[4];
  const { campos_gestion, pasos } = proceso;

  const financiadorOptions: SelectOption[] = catalogos.financiadores.map((f) => ({
    value: f.nombre,
    label: f.nombre,
  }));

  const entidadOptions: SelectOption[] = catalogos.entidades.map((e) => ({
    value: e.id,
    label: e.nombre,
    badge: e.abreviatura,
  }));

  const evidencias = pasos.filter((p) => p.tipo === 'tarea' && p.evidencia.trim());
  const automatizables = pasos.filter((p) => p.tipo === 'tarea' && p.automatizable);

  const updateGestion = (patch: Partial<ProcesoCompleto['campos_gestion']>) => {
    onChange((prev) => ({
      ...prev,
      campos_gestion: { ...prev.campos_gestion, ...patch },
    }));
  };

  return (
    <div className="space-y-4">
      <SuggestedQuestions questions={def.questions} minutes={def.minutes} />

      {/* Auto-derived metrics from Pasos */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <FileCheck2 className="w-4 h-4 text-emerald-600" />
            <span>Evidencias derivadas de pasos ({evidencias.length})</span>
          </div>
          {evidencias.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {evidencias.map((p) => (
                <span
                  key={p.id}
                  className="rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] text-slate-600 dark:text-slate-300"
                >
                  {p.evidencia}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-slate-400">
              Se calculan automáticamente desde el bloque Pasos.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Cpu className="w-4 h-4 text-blue-600" />
            <span>Pasos candidatos a automatización ({automatizables.length})</span>
          </div>
          {automatizables.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {automatizables.map((p) => (
                <span
                  key={p.id}
                  className="rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[11px] text-blue-700 dark:text-blue-300"
                >
                  {p.actividad || 'Sin nombre'}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-slate-400">
              Marca la casilla "auto" en tareas repetitivas del bloque Pasos.
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Financiador, cliente, convenio o proyecto <span className="text-red-500">*</span>
          </label>
          <InlineCreatableSelect
            options={financiadorOptions}
            value={campos_gestion.financiador}
            onChange={(val) => updateGestion({ financiador: val })}
            onCreate={onCreateFinanciador}
            placeholder="Elegir o escribir nuevo convenio/proyecto..."
            createLabelPrefix="Crear financiador/proyecto"
            allowClear
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Indicador de desempeño
          </label>
          <input
            type="text"
            value={campos_gestion.indicador}
            onChange={(e) => updateGestion({ indicador: e.target.value })}
            placeholder="Ej. Días entre el gasto y su comprobación"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Entidades vinculadas (red o externas que participan)
          </label>
          <InlineMultiCreatable
            options={entidadOptions}
            values={campos_gestion.entidades_red}
            onChange={(vals) => updateGestion({ entidades_red: vals })}
            onCreate={onCreateEntidad}
            placeholder="Agregar entidad participante o crear nueva inline..."
            createLabelPrefix="Crear entidad"
            withAbbreviation
            computeDefaultAbbr={computeEntityAbbr}
          />
        </div>

        <div className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={campos_gestion.datos_personales}
              onChange={(e) => updateGestion({ datos_personales: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Este proceso maneja datos personales (beneficiarios, clientes, donantes o proveedores)
            </span>
          </label>

          {campos_gestion.datos_personales && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                ¿Qué datos personales se manejan? <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={campos_gestion.datos_detalle}
                onChange={(e) => updateGestion({ datos_detalle: e.target.value })}
                placeholder="Ej. RFC y nombre de proveedores; nombres en listas de asistencia"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const GestionBlock = React.memo(GestionBlockInner);
