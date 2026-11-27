import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  ShieldCheck,
} from 'lucide-react';
import {
  BLOCK_DEFINITIONS,
  type BlockKey,
  type ProcesoCompleto,
  type ValidationIssue,
} from '@shared/types';
import { isProcessValidated } from '@shared/validation';
import { SuggestedQuestions } from '../SuggestedQuestions';

interface ValidacionBlockProps {
  proceso: ProcesoCompleto;
  issues: ValidationIssue[];
  onChange: (updater: (prev: ProcesoCompleto) => ProcesoCompleto) => void;
  onJumpToIssue: (block: BlockKey, stepId?: string) => void;
}

const ValidacionBlockInner: React.FC<ValidacionBlockProps> = ({
  proceso,
  issues,
  onChange,
  onJumpToIssue,
}) => {
  const def = BLOCK_DEFINITIONS[5];
  const { validacion, ficha } = proceso;
  const validated = isProcessValidated(proceso);

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const infos = issues.filter((i) => i.severity === 'info');

  const updateVal = (patch: Partial<ProcesoCompleto['validacion']>) => {
    onChange((prev) => ({
      ...prev,
      validacion: { ...prev.validacion, ...patch },
    }));
  };

  const setToday = () => {
    const today = new Date().toISOString().slice(0, 10);
    updateVal({ fecha: today });
  };

  return (
    <div className="space-y-4">
      <SuggestedQuestions questions={def.questions} minutes={def.minutes} />

      {/* Live automatic validation rules */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Revisión automática en vivo ({issues.length})
          </h3>
          {errors.length === 0 && warnings.length === 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" /> Sin errores ni alertas
            </span>
          )}
        </div>

        {issues.length > 0 && (
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {[...errors, ...warnings, ...infos].map((issue, i) => (
              <button
                key={`${issue.code}-${i}`}
                type="button"
                onClick={() => onJumpToIssue(issue.block, issue.stepId)}
                className={`w-full flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  issue.severity === 'error'
                    ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60'
                    : issue.severity === 'warning'
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                      : 'bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 hover:bg-blue-100'
                }`}
              >
                {issue.severity === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : issue.severity === 'warning' ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span className="font-mono font-bold shrink-0">{issue.code}</span>
                <span>{issue.message}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Validation checklist */}
      <div
        className={`rounded-xl border p-4 space-y-3 ${
          validated
            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
            <ShieldCheck
              className={`w-5 h-5 ${validated ? 'text-emerald-600' : 'text-slate-400'}`}
            />
            <span>Confirmación del área</span>
          </div>
          {validated && (
            <span className="rounded-full bg-emerald-600 text-white px-2.5 py-0.5 text-xs font-semibold">
              Proceso validado
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            { key: 'check_diagrama' as const, label: 'El diagrama refleja el proceso real' },
            { key: 'check_roles' as const, label: 'Los roles y carriles son correctos' },
            { key: 'check_evidencias' as const, label: 'Las evidencias están completas' },
            { key: 'check_suplente' as const, label: 'Hay un suplente identificado' },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/50 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={validacion[item.key]}
                onChange={(e) => updateVal({ [item.key]: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Validado por (nombre y puesto)
            </label>
            <input
              type="text"
              value={validacion.validado_por}
              onChange={(e) => updateVal({ validado_por: e.target.value })}
              placeholder="Ej. María López · Coordinación Administrativa"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Fecha de validación
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={validacion.fecha}
                onChange={(e) => updateVal({ fecha: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={setToday}
                className="shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Hoy
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Single-process exports */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <a
          href={`/api/export/proceso/${ficha.id}?format=pasos-csv`}
          download
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <Download className="w-3.5 h-3.5" />
          Exportar pasos (CSV)
        </a>
        <a
          href={`/api/export/proceso/${ficha.id}?format=json`}
          download={`${ficha.codigo || 'proceso'}.json`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <Download className="w-3.5 h-3.5" />
          Exportar respaldo (JSON)
        </a>
      </div>
    </div>
  );
};

export const ValidacionBlock = React.memo(ValidacionBlockInner);
