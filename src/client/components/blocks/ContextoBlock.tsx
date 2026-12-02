import React from 'react';
import { CircleHelp, Lock, Unlock } from 'lucide-react';
import {
  AYUDA_TIPO_PROCESO,
  BLOCK_DEFINITIONS,
  TIPOS_PROCESO,
  type Catalogos,
  type ProcesoCompleto,
  type TipoProceso,
} from '@shared/types';
import { computeAreaAbbr, computeEntityAbbr } from '@shared/coding';
import { InlineCreatableSelect, type SelectOption } from '../InlineCreatableSelect';
import { SuggestedQuestions } from '../SuggestedQuestions';

interface ContextoBlockProps {
  proceso: ProcesoCompleto;
  catalogos: Catalogos;
  roleOptions: SelectOption[];
  onChange: (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => void;
  onCreateEntidad: (nombre: string, abbr?: string) => Promise<SelectOption | null>;
  onCreateArea: (nombre: string, abbr?: string) => Promise<SelectOption | null>;
  onCreateRol: (nombre: string) => Promise<SelectOption | null>;
}

const ContextoBlockInner: React.FC<ContextoBlockProps> = ({
  proceso,
  catalogos,
  roleOptions,
  onChange,
  onCreateEntidad,
  onCreateArea,
  onCreateRol,
}) => {
  const def = BLOCK_DEFINITIONS[0];
  const { ficha } = proceso;
  const [ayudaTipoAbierta, setAyudaTipoAbierta] = React.useState(false);

  const entidadOptions: SelectOption[] = catalogos.entidades.map((e) => ({
    value: e.id,
    label: e.nombre,
    badge: e.abreviatura,
    sublabel: e.predefinida ? 'Entidad de la red' : 'Agregada',
  }));

  const areaOptions: SelectOption[] = catalogos.areas.map((a) => ({
    value: a.id,
    label: a.nombre,
    badge: a.abreviatura,
  }));

  const updateFicha = (patch: Partial<ProcesoCompleto['ficha']>) => {
    onChange((prev) => ({
      ...prev,
      ficha: { ...prev.ficha, ...patch },
    }));
  };

  return (
    <div className="space-y-4">
      <SuggestedQuestions questions={def.questions} minutes={def.minutes} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Nombre del proceso <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={ficha.nombre}
            onChange={(e) => updateFicha({ nombre: e.target.value })}
            placeholder="Ej. Comprobación de gastos de proyecto"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Creado por
          </label>
          <input
            type="text"
            value={ficha.creado_por ?? ''}
            maxLength={80}
            onChange={(e) => updateFicha({ creado_por: e.target.value })}
            placeholder="Nombre de quien creó este proceso"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Entidad dueña
          </label>
          <InlineCreatableSelect
            options={entidadOptions}
            value={ficha.entidad_id}
            onChange={(val) => {
              const found = catalogos.entidades.find((e) => e.id === val);
              updateFicha({
                entidad_id: val || null,
                entidad_nombre: found?.nombre ?? '',
                entidad_abreviatura: found?.abreviatura ?? '',
              });
            }}
            onCreate={onCreateEntidad}
            placeholder="Elegir o escribir nueva entidad..."
            createLabelPrefix="Crear entidad"
            withAbbreviation
            computeDefaultAbbr={computeEntityAbbr}
            existingAbbrs={catalogos.entidades.map((e) => ({ abbr: e.abreviatura, name: e.nombre }))}
            allowClear
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Área que lo opera
          </label>
          <InlineCreatableSelect
            options={areaOptions}
            value={ficha.area_id}
            onChange={(val) => {
              const found = catalogos.areas.find((a) => a.id === val);
              updateFicha({
                area_id: val || null,
                area_nombre: found?.nombre ?? '',
                area_abreviatura: found?.abreviatura ?? '',
              });
            }}
            onCreate={onCreateArea}
            placeholder="Elegir o escribir nueva área..."
            createLabelPrefix="Crear área"
            withAbbreviation
            computeDefaultAbbr={computeAreaAbbr}
            existingAbbrs={catalogos.areas.map((a) => ({ abbr: a.abreviatura, name: a.nombre }))}
            allowClear
          />
        </div>

        {/* Código automático + Tipo */}
        <div className="self-start rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Código automático
            </div>
            <div className="text-sm font-mono font-bold text-indigo-700 dark:text-indigo-400">
              {ficha.codigo || 'Selecciona entidad y área'}
            </div>
          </div>
          {ficha.codigo && (
            <button
              type="button"
              onClick={() => updateFicha({ codigo_congelado: !ficha.codigo_congelado })}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                ficha.codigo_congelado
                  ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
                  : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
              title={
                ficha.codigo_congelado
                  ? 'Código congelado (no cambia si editas entidad/área). Clic para desbloquear.'
                  : 'Código dinámico. Clic para congelarlo.'
              }
            >
              {ficha.codigo_congelado ? (
                <>
                  <Lock className="w-3 h-3" /> Congelado
                </>
              ) : (
                <>
                  <Unlock className="w-3 h-3" /> Automático
                </>
              )}
            </button>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Tipo de proceso <span className="text-red-500">*</span>
            </label>
            <button
              type="button"
              onClick={() => setAyudaTipoAbierta((v) => !v)}
              aria-expanded={ayudaTipoAbierta}
              aria-controls="ayuda-tipo-proceso"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
            >
              <CircleHelp className="w-3.5 h-3.5" />
              {ayudaTipoAbierta ? 'Ocultar ayuda' : '¿Cuál elijo?'}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Tipo de proceso">
            {TIPOS_PROCESO.map((t: TipoProceso) => (
              <button
                key={t}
                type="button"
                title={AYUDA_TIPO_PROCESO[t].resumen}
                onClick={() => updateFicha({ tipo: t })}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                  ficha.tipo === t
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          {AYUDA_TIPO_PROCESO[ficha.tipo] && (
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {AYUDA_TIPO_PROCESO[ficha.tipo].resumen}
            </p>
          )}
          {ayudaTipoAbierta && (
            <div
              id="ayuda-tipo-proceso"
              className="mt-2 space-y-2 rounded-lg border border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30 p-2.5"
            >
              {TIPOS_PROCESO.map((t: TipoProceso) => (
                <div key={t} className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">{t}</div>
                  <div>{AYUDA_TIPO_PROCESO[t].resumen}</div>
                  <div className="mt-0.5">
                    <span className="font-medium">Ejemplos:</span> {AYUDA_TIPO_PROCESO[t].ejemplos}
                  </div>
                  <div className="mt-0.5 italic">Pregúntate: {AYUDA_TIPO_PROCESO[t].pregunta}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Rol dueño (responsable) <span className="text-red-500">*</span>
          </label>
          <InlineCreatableSelect
            options={roleOptions}
            value={ficha.dueno_rol}
            onChange={(val) => updateFicha({ dueno_rol: val })}
            onCreate={onCreateRol}
            placeholder="Puesto o función (no persona)..."
            createLabelPrefix="Crear rol"
            allowClear
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Rol suplente <span className="text-[11px] font-normal text-slate-400">(recomendado)</span>
          </label>
          <InlineCreatableSelect
            options={roleOptions}
            value={ficha.suplente_rol}
            onChange={(val) => updateFicha({ suplente_rol: val })}
            onCreate={onCreateRol}
            placeholder="Quién cubre si falta el dueño..."
            createLabelPrefix="Crear rol"
            allowClear
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Frecuencia
          </label>
          <input
            type="text"
            value={ficha.frecuencia}
            onChange={(e) => updateFicha({ frecuencia: e.target.value })}
            placeholder="Ej. Mensual, por evento, semanal, anual..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Inicia cuando (disparador)
          </label>
          <input
            type="text"
            value={ficha.inicia_cuando}
            onChange={(e) => updateFicha({ inicia_cuando: e.target.value })}
            placeholder="Ej. Cierre de mes o solicitud aprobada"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Termina cuando (condición de término)
          </label>
          <input
            type="text"
            value={ficha.termina_cuando}
            onChange={(e) => updateFicha({ termina_cuando: e.target.value })}
            placeholder="Ej. Expediente autorizado y enviado"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Objetivo del proceso <span className="text-red-500">*</span>
          </label>
          <textarea
            rows={3}
            value={ficha.objetivo}
            onChange={(e) => updateFicha({ objetivo: e.target.value })}
            placeholder="¿Para qué existe este proceso y qué valor genera?"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
        </div>
      </div>
    </div>
  );
};

export const ContextoBlock = React.memo(ContextoBlockInner);
