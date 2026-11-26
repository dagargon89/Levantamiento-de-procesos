import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, X, AlertTriangle } from 'lucide-react';
import { normalizeText } from '@shared/coding';

export interface SelectOption {
  value: string;
  label: string;
  badge?: string;
  sublabel?: string;
  group?: string;
}

interface InlineCreatableSelectProps {
  options: SelectOption[];
  value: string | null;
  onChange: (value: string) => void;
  onCreate?: (label: string, abbr?: string) => Promise<SelectOption | null>;
  placeholder?: string;
  createLabelPrefix?: string;
  withAbbreviation?: boolean;
  computeDefaultAbbr?: (name: string) => string;
  existingAbbrs?: Array<{ abbr: string; name: string }>;
  allowClear?: boolean;
  disabled?: boolean;
  compact?: boolean;
  inputId?: string;
}

export const InlineCreatableSelect: React.FC<InlineCreatableSelectProps> = ({
  options,
  value,
  onChange,
  onCreate,
  placeholder = 'Seleccionar o escribir...',
  createLabelPrefix = 'Crear',
  withAbbreviation = false,
  computeDefaultAbbr,
  existingAbbrs = [],
  allowClear = false,
  disabled = false,
  compact = false,
  inputId,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [abbrInput, setAbbrInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return options;
    return options.filter(
      (o) =>
        normalizeText(o.label).includes(q) ||
        (o.badge && normalizeText(o.badge).includes(q)) ||
        (o.sublabel && normalizeText(o.sublabel).includes(q))
    );
  }, [options, query]);

  const exactMatch = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return true;
    return options.some((o) => normalizeText(o.label) === q);
  }, [options, query]);

  const canCreate = Boolean(onCreate && query.trim().length > 0 && !exactMatch);

  useEffect(() => {
    if (withAbbreviation && computeDefaultAbbr && query.trim()) {
      setAbbrInput(computeDefaultAbbr(query));
    } else if (!query.trim()) {
      setAbbrInput('');
    }
    setHighlightIdx(0);
  }, [query, withAbbreviation, computeDefaultAbbr]);

  const abbrCollision = useMemo(() => {
    if (!withAbbreviation || !abbrInput.trim()) return null;
    const up = abbrInput.trim().toUpperCase();
    return existingAbbrs.find((item) => item.abbr.toUpperCase() === up) ?? null;
  }, [withAbbreviation, abbrInput, existingAbbrs]);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery('');
  };

  const handleCreate = async () => {
    if (!onCreate || !query.trim() || creating) return;
    setCreating(true);
    try {
      const created = await onCreate(query.trim(), withAbbreviation ? abbrInput.trim() : undefined);
      if (created) {
        onChange(created.value);
        setOpen(false);
        setQuery('');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setOpen(true);
      return;
    }
    const totalItems = filtered.length + (canCreate ? 1 : 0);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (totalItems > 0 ? (i + 1) % totalItems : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => (totalItems > 0 ? (i - 1 + totalItems) % totalItems : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIdx < filtered.length && filtered[highlightIdx]) {
        handleSelect(filtered[highlightIdx].value);
      } else if (canCreate) {
        void handleCreate();
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  const displayValue = open ? query : selectedOption?.label ?? (value && !selectedOption ? value : '');

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        className={`flex items-center gap-1 rounded-lg border bg-white dark:bg-slate-900 transition-colors ${
          open
            ? 'border-indigo-500 ring-2 ring-indigo-500/20'
            : 'border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600'
        } ${disabled ? 'opacity-60 pointer-events-none' : ''} ${
          compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-sm'
        }`}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          value={displayValue}
          placeholder={selectedOption ? selectedOption.label : placeholder}
          disabled={disabled}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full bg-transparent outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
        />
        {selectedOption?.badge && !open && (
          <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
            {selectedOption.badge}
          </span>
        )}
        {allowClear && value && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setQuery('');
            }}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
            title="Limpiar"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            if (!open) {
              setOpen(true);
              inputRef.current?.focus();
            } else {
              setOpen(false);
              setQuery('');
            }
          }}
          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div className="absolute z-50 mt-1 w-full min-w-[220px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
          <div className="max-h-56 overflow-y-auto py-1">
            {filtered.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightIdx;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(opt.value);
                  }}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-sm transition-colors ${
                    isHighlighted
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{opt.label}</div>
                    {opt.sublabel && (
                      <div className="truncate text-[11px] text-slate-400">{opt.sublabel}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {opt.badge && (
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                        {opt.badge}
                      </span>
                    )}
                    {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                  </div>
                </button>
              );
            })}

            {filtered.length === 0 && !canCreate && (
              <div className="px-3 py-2 text-xs text-slate-400">Sin coincidencias</div>
            )}
          </div>

          {canCreate && (
            <div className="border-t border-slate-200 dark:border-slate-700 bg-indigo-50/60 dark:bg-indigo-950/40 p-2">
              {withAbbreviation && (
                <div className="mb-1.5 flex items-center gap-2">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                    Sigla:
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={abbrInput}
                    onMouseDown={(e) => e.stopPropagation()}
                    onChange={(e) => setAbbrInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreate();
                      }
                    }}
                    className="w-16 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-xs font-mono font-bold uppercase text-indigo-700 dark:text-indigo-300 outline-none"
                  />
                  {abbrCollision && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      Usada por {abbrCollision.name}
                    </span>
                  )}
                </div>
              )}
              <button
                type="button"
                disabled={creating}
                onMouseDown={(e) => {
                  e.preventDefault();
                  void handleCreate();
                }}
                className="w-full flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {creating ? 'Creando...' : `${createLabelPrefix} "${query.trim()}"`}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface InlineMultiCreatableProps {
  options: SelectOption[];
  values: string[];
  onChange: (values: string[]) => void;
  onCreate?: (label: string, abbr?: string) => Promise<SelectOption | null>;
  placeholder?: string;
  createLabelPrefix?: string;
  withAbbreviation?: boolean;
  computeDefaultAbbr?: (name: string) => string;
}

export const InlineMultiCreatable: React.FC<InlineMultiCreatableProps> = ({
  options,
  values,
  onChange,
  onCreate,
  placeholder = 'Agregar entidad...',
  createLabelPrefix = 'Crear entidad',
  withAbbreviation = false,
  computeDefaultAbbr,
}) => {
  const selectedSet = new Set(values);
  const availableOptions = options.filter((o) => !selectedSet.has(o.value));

  return (
    <div className="space-y-2">
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((val) => {
            const opt = options.find((o) => o.value === val);
            return (
              <span
                key={val}
                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2.5 py-0.5 text-xs font-medium text-indigo-800 dark:text-indigo-200"
              >
                <span>{opt?.label ?? val}</span>
                {opt?.badge && (
                  <span className="text-[10px] font-mono text-indigo-500 dark:text-indigo-400">
                    ({opt.badge})
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onChange(values.filter((v) => v !== val))}
                  className="ml-0.5 text-indigo-500 hover:text-indigo-800 dark:hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}
      <InlineCreatableSelect
        options={availableOptions}
        value={null}
        onChange={(newVal) => {
          if (newVal && !selectedSet.has(newVal)) {
            onChange([...values, newVal]);
          }
        }}
        onCreate={async (label, abbr) => {
          if (!onCreate) return null;
          const created = await onCreate(label, abbr);
          return created;
        }}
        placeholder={placeholder}
        createLabelPrefix={createLabelPrefix}
        withAbbreviation={withAbbreviation}
        computeDefaultAbbr={computeDefaultAbbr}
      />
    </div>
  );
};
