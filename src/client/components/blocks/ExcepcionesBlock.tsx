import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { BLOCK_DEFINITIONS, type Excepcion, type ProcesoCompleto } from '@shared/types';
import { InlineCreatableSelect, type SelectOption } from '../InlineCreatableSelect';
import { SuggestedQuestions } from '../SuggestedQuestions';

interface ExcepcionesBlockProps {
  proceso: ProcesoCompleto;
  roleOptions: SelectOption[];
  onChange: (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => void;
  onCreateRol: (nombre: string) => Promise<SelectOption | null>;
}

const ExcepcionesBlockInner: React.FC<ExcepcionesBlockProps> = ({
  proceso,
  roleOptions,
  onChange,
  onCreateRol,
}) => {
  const def = BLOCK_DEFINITIONS[3];
  const { excepciones } = proceso;

  const addExcepcion = () => {
    const newExc: Excepcion = {
      id: `exc-${Math.random().toString(36).slice(2, 9)}`,
      orden: excepciones.length + 1,
      situacion: '',
      accion: '',
      rol_decide: '',
    };
    onChange((prev) => ({ ...prev, excepciones: [...prev.excepciones, newExc] }));
  };

  const updateExc = (id: string, patch: Partial<Excepcion>) => {
    onChange((prev) => ({
      ...prev,
      excepciones: prev.excepciones.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  };

  const deleteExc = (id: string) => {
    onChange((prev) => ({
      ...prev,
      excepciones: prev.excepciones
        .filter((e) => e.id !== id)
        .map((e, idx) => ({ ...e, orden: idx + 1 })),
    }));
  };

  return (
    <div className="space-y-4">
      <SuggestedQuestions questions={def.questions} minutes={def.minutes} />

      {excepciones.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-sm text-slate-500">
          Aún no hay excepciones registradas. Agrega las situaciones que más seguido salen mal.
        </div>
      ) : (
        <div className="space-y-3">
          {excepciones.map((exc, idx) => (
            <div
              key={exc.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">Excepción #{idx + 1}</span>
                <button
                  type="button"
                  onClick={() => deleteExc(exc.id)}
                  className="text-slate-400 hover:text-red-500 p-1"
                  title="Eliminar excepción"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Situación <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={exc.situacion}
                    onChange={(e) => updateExc(exc.id, { situacion: e.target.value })}
                    placeholder="Ej. El proveedor no emite CFDI"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Qué se hace (acción) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={exc.accion}
                    onChange={(e) => updateExc(exc.id, { accion: e.target.value })}
                    placeholder="Ej. Se usa recibo simple con autorización"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Rol que decide
                  </label>
                  <InlineCreatableSelect
                    options={roleOptions}
                    value={exc.rol_decide}
                    onChange={(val) => updateExc(exc.id, { rol_decide: val })}
                    onCreate={onCreateRol}
                    placeholder="Rol que autoriza..."
                    createLabelPrefix="Crear rol"
                    allowClear
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={addExcepcion}
        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 text-xs font-semibold"
      >
        <Plus className="w-4 h-4" />
        Agregar excepción
      </button>
    </div>
  );
};

export const ExcepcionesBlock = React.memo(ExcepcionesBlockInner);
