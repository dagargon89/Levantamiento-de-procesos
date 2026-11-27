import React from 'react';
import { CheckCircle2, Columns2, FileEdit, Presentation } from 'lucide-react';
import { BLOCK_DEFINITIONS, type BlockCompletion, type BlockKey } from '@shared/types';

export type WorkspaceLayoutMode = 'split' | 'capture' | 'diagram';

interface BlockNavProps {
  activeBlock: BlockKey;
  onSelect: (block: BlockKey) => void;
  completion: BlockCompletion;
  issueCountByBlock: Partial<Record<BlockKey, number>>;
  layoutMode: WorkspaceLayoutMode;
  onChangeLayoutMode: (mode: WorkspaceLayoutMode) => void;
}

const BlockNavInner: React.FC<BlockNavProps> = ({
  activeBlock,
  onSelect,
  completion,
  issueCountByBlock,
  layoutMode,
  onChangeLayoutMode,
}) => {
  const completedCount = BLOCK_DEFINITIONS.filter((b) => completion[b.key]).length;
  const pct = Math.round((completedCount / BLOCK_DEFINITIONS.length) * 100);

  return (
    <div className="space-y-2">
      {/* Compact Progress + View Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 flex-1 min-w-[200px]">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
            Avance del levantamiento: <strong className="text-indigo-600 dark:text-indigo-400">{completedCount}/6</strong>
          </span>
          <div className="flex-1 max-w-[240px] h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shadow-inner">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                pct === 100
                  ? 'bg-emerald-500'
                  : 'bg-gradient-to-r from-indigo-600 via-violet-600 to-emerald-500'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-xs font-mono font-bold text-indigo-700 dark:text-indigo-400">{pct}%</span>
        </div>

        {/* 3-way Workspace Layout Mode */}
        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 text-xs shadow-2xs">
          <button
            type="button"
            onClick={() => onChangeLayoutMode('split')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
              layoutMode === 'split'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Vista dividida: captura + diagrama en vivo"
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Dividida</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeLayoutMode('capture')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
              layoutMode === 'capture'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Solo formulario de captura a pantalla completa"
          >
            <FileEdit className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Solo captura</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeLayoutMode('diagram')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition-colors ${
              layoutMode === 'diagram'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Modo presentación: diagrama a pantalla completa para validar con el equipo"
          >
            <Presentation className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Presentar diagrama</span>
          </button>
        </div>
      </div>

      {/* 6-Block Stepper */}
      <nav className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
        {BLOCK_DEFINITIONS.map((b) => {
          const isActive = activeBlock === b.key;
          const isDone = completion[b.key];
          const issues = issueCountByBlock[b.key] ?? 0;

          return (
            <button
              key={b.key}
              type="button"
              onClick={() => {
                onSelect(b.key);
                if (layoutMode === 'diagram') onChangeLayoutMode('split');
              }}
              className={`group relative flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-left transition-all ${
                isActive
                  ? 'border-indigo-700 bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md'
                  : isDone
                    ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-indigo-400 dark:hover:border-indigo-600'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold ${
                    isActive
                      ? 'bg-white/25 text-white'
                      : isDone
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {isDone && !isActive ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                  ) : (
                    b.index
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{b.shortTitle}</div>
                  <div
                    className={`text-[10px] ${
                      isActive ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {b.minutes} min
                  </div>
                </div>
              </div>
              {issues > 0 && (
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-amber-100 dark:bg-amber-900/70 text-amber-800 dark:text-amber-300'
                  }`}
                  title={`${issues} punto(s) por revisar`}
                >
                  {issues}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export const BlockNav = React.memo(BlockNavInner);
