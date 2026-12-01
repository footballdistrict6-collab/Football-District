'use client';

/** Small form primitives in the admin's dark style, shared by the promotion builder. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export const inputCls =
  'w-full bg-[#1a1a1a] border border-[#333] rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-[#00AEEF] placeholder:text-gray-600';
export const cardCls = 'bg-[#121212] border border-[#1f1f1f] rounded-2xl';
export const subCardCls = 'bg-[#161616] border border-[#2b2b2b] rounded-xl';
export const btnPrimary =
  'bg-[#00AEEF] hover:bg-blue-500 text-white font-bold rounded-xl px-4 py-2.5 text-sm transition disabled:opacity-40 disabled:cursor-not-allowed';
export const btnGhost =
  'bg-[#1a1a1a] border border-[#333] hover:border-gray-500 text-gray-300 hover:text-white font-bold rounded-xl px-3 py-2 text-xs transition';
export const btnDanger =
  'bg-[#1a1a1a] border border-[#333] hover:bg-red-600 hover:border-red-600 hover:text-white text-gray-400 rounded-lg p-1.5 transition';

export function Field({
  label,
  hint,
  error,
  children,
  className = '',
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="block text-xs font-bold text-gray-300 mb-1.5">{label}</label>
      {children}
      {error ? <p className="text-[11px] text-red-400 mt-1">{error}</p> : hint ? <p className="text-[11px] text-gray-500 mt-1">{hint}</p> : null}
    </div>
  );
}

/** Number input that holds `undefined` while empty (so Zod reports "required"). */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 'any',
  placeholder,
  prefix,
  suffix,
  integer,
}: {
  value: number | null | undefined;
  onChange: (v: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number | 'any';
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  integer?: boolean;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  // Follow outside changes (template picked, tier added) without clobbering "1." while typing.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    const current = text.trim() === '' ? undefined : Number(text);
    if (current !== (value ?? undefined)) setText(value == null ? '' : String(value));
  }
  return (
    <div className="relative">
      {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">{prefix}</span>}
      <input
        type="number"
        inputMode={integer ? 'numeric' : 'decimal'}
        min={min}
        max={max}
        step={integer ? 1 : step}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const raw = e.target.value.trim();
          onChange(raw === '' || !Number.isFinite(Number(raw)) ? undefined : Number(raw));
        }}
        className={`${inputCls} ${prefix ? 'pl-7' : ''} ${suffix ? 'pr-10' : ''}`}
      />
      {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">{suffix}</span>}
    </div>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input type="text" {...props} className={`${inputCls} ${props.className ?? ''}`} />;
}

export function Select<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} className={inputCls}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Pill-style single choice. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; hint?: string }[];
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.hint}
          onClick={() => onChange(o.value)}
          className={`px-3 py-2 rounded-lg text-xs font-bold border transition ${
            value === o.value
              ? 'bg-[#00AEEF]/20 border-[#00AEEF] text-[#00AEEF]'
              : 'bg-[#1a1a1a] border-[#333] text-gray-400 hover:border-gray-500'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 shrink-0 w-9 h-5 rounded-full transition relative ${checked ? 'bg-[#00AEEF]' : 'bg-[#333]'}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
      <span>
        <span className="block text-sm text-gray-200 font-semibold">{label}</span>
        {hint && <span className="block text-[11px] text-gray-500">{hint}</span>}
      </span>
    </label>
  );
}

export interface PickerOption {
  value: string;
  label: string;
  hint?: string;
}

/**
 * Searchable multi-select with chips. `allowCustom` lets the admin type values that
 * are not in the list yet (tags, sizes, emails).
 */
export function MultiPicker({
  value,
  onChange,
  options,
  placeholder = 'Search…',
  allowCustom = false,
  maxResults = 60,
}: {
  value: string[] | undefined;
  onChange: (v: string[] | undefined) => void;
  options: PickerOption[];
  placeholder?: string;
  allowCustom?: boolean;
  maxResults?: number;
}) {
  const selected = useMemo(() => value ?? [], [value]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const q = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      options
        .filter((o) => !q || o.label.toLowerCase().includes(q) || o.hint?.toLowerCase().includes(q))
        .slice(0, maxResults),
    [options, q, maxResults],
  );
  const exact = options.some((o) => o.label.toLowerCase() === q || o.value.toLowerCase() === q) || selected.some((s) => s.toLowerCase() === q);

  const set = (next: string[]) => onChange(next.length ? next : undefined);
  const toggle = (v: string) => set(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  const addCustom = () => {
    const v = query.trim();
    if (!v || exact) return;
    set([...selected, v]);
    setQuery('');
  };

  return (
    <div ref={boxRef} className="relative">
      <div
        className={`${inputCls} flex flex-wrap items-center gap-1.5 min-h-[42px] py-1.5 cursor-text`}
        onClick={() => setOpen(true)}
      >
        {selected.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 bg-[#00AEEF]/15 border border-[#00AEEF]/40 text-[#7fd8f7] text-xs font-semibold rounded-md pl-2 pr-1 py-0.5">
            {byValue.get(v)?.label ?? v}
            <button type="button" onClick={(e) => { e.stopPropagation(); toggle(v); }} className="hover:text-white" aria-label="Remove">
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <div className="flex items-center gap-1 flex-1 min-w-[120px]">
          <Search className="w-3.5 h-3.5 text-gray-600 shrink-0" />
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (allowCustom && q && !exact) addCustom();
                else if (results[0]) toggle(results[0].value);
                setQuery('');
              } else if (e.key === 'Backspace' && !query && selected.length) {
                set(selected.slice(0, -1));
              } else if (e.key === 'Escape') setOpen(false);
            }}
            placeholder={selected.length ? '' : placeholder}
            className="bg-transparent outline-none text-sm text-white flex-1 placeholder:text-gray-600"
          />
          <ChevronDown className="w-4 h-4 text-gray-600 shrink-0" />
        </div>
      </div>
      {open && (
        <div className="absolute z-30 mt-1 w-full max-h-64 overflow-auto bg-[#141414] border border-[#333] rounded-xl shadow-2xl py-1">
          {allowCustom && q && !exact && (
            <button type="button" onClick={addCustom} className="w-full text-left px-3 py-2 text-sm text-[#00AEEF] hover:bg-[#1f1f1f] flex items-center gap-2">
              <Plus className="w-3.5 h-3.5" /> Add “{query.trim()}”
            </button>
          )}
          {results.length === 0 && !(allowCustom && q) && <div className="px-3 py-2 text-xs text-gray-500">No matches</div>}
          {results.map((o) => {
            const on = selected.includes(o.value);
            return (
              <button
                type="button"
                key={o.value}
                onClick={() => toggle(o.value)}
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 hover:bg-[#1f1f1f] ${on ? 'text-[#00AEEF]' : 'text-gray-200'}`}
              >
                <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? 'bg-[#00AEEF] border-[#00AEEF]' : 'border-[#444]'}`}>
                  {on && <Check className="w-3 h-3 text-white" />}
                </span>
                <span className="truncate">{o.label}</span>
                {o.hint && <span className="ml-auto text-[11px] text-gray-500 shrink-0">{o.hint}</span>}
              </button>
            );
          })}
          {options.length > results.length && !q && (
            <div className="px-3 py-1.5 text-[11px] text-gray-600">Type to search {options.length} options…</div>
          )}
        </div>
      )}
    </div>
  );
}

/** Single-value searchable picker (gift product, test cart). */
export function SinglePicker({
  value,
  onChange,
  options,
  placeholder = 'Search…',
}: {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  options: PickerOption[];
  placeholder?: string;
}) {
  return (
    <MultiPicker
      value={value ? [value] : undefined}
      onChange={(v) => onChange(v?.[v.length - 1])}
      options={options}
      placeholder={placeholder}
    />
  );
}

/** "Add …" dropdown menu. */
export function AddMenu<T extends string>({
  label,
  items,
  onPick,
}: {
  label: string;
  items: { value: T; label: string; hint?: string; disabled?: boolean }[];
  onPick: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  return (
    <div ref={ref} className="relative inline-block">
      <button type="button" onClick={() => setOpen((o) => !o)} className={`${btnGhost} flex items-center gap-1.5`}>
        <Plus className="w-3.5 h-3.5" /> {label}
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-72 max-h-80 overflow-auto bg-[#141414] border border-[#333] rounded-xl shadow-2xl py-1">
          {items.map((it) => (
            <button
              type="button"
              key={it.value}
              disabled={it.disabled}
              onClick={() => { onPick(it.value); setOpen(false); }}
              className="w-full text-left px-3 py-2 hover:bg-[#1f1f1f] disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <span className="block text-sm text-gray-200 font-semibold">{it.label}</span>
              {it.hint && <span className="block text-[11px] text-gray-500">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
