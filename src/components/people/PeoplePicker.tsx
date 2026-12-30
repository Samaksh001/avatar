import React, { useMemo, useState } from 'react';

export interface PickPerson { id: number; name: string; role: string; hint?: string; firms?: string[]; lookAlike?: boolean }

export function personLine(p: PickPerson): string { return p.hint || p.role || ''; }

export function PeoplePicker({ people, value, onChange, values, multiple = false, placeholder = 'Search a name, role or route', emptyText = 'Nobody to pick yet.', allowNone, noneLabel = 'Nobody yet', className = '', listClassName = 'max-h-60' }: {
  people: PickPerson[];
  value?: number | null;
  onChange: (id: number | null) => void;
  values?: number[];
  multiple?: boolean;
  placeholder?: string;
  emptyText?: string;
  allowNone?: boolean;
  noneLabel?: string;
  className?: string;
  listClassName?: string;
}) {
  const [q, setQ] = useState('');
  const picked = useMemo(() => new Set(multiple ? (values || []) : (value ? [value] : [])), [multiple, values, value]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = words.length ? people.filter((p) => { const hay = `${p.name} ${personLine(p)}`.toLowerCase(); return words.every((w) => hay.includes(w)); }) : people;
    return [...list.filter((p) => picked.has(p.id)), ...list.filter((p) => !picked.has(p.id))];
  }, [people, q, picked]);
  const one = !multiple && value ? people.find((p) => p.id === value) : null;
  return (
    <div className={`space-y-1.5 ${className}`}>
      <input type="search" className="input w-full" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="Search people" />
      {one && <div className="text-xs text-[var(--text-3)]">Picked: <b className="text-[var(--text)]">{one.name}</b>{personLine(one) ? ` · ${personLine(one)}` : ''}</div>}
      <div className={`overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] ${listClassName}`} role="listbox" aria-multiselectable={multiple || undefined}>
        {allowNone && !multiple && !q && (
          <button type="button" role="option" aria-selected={!value} onClick={() => onChange(null)} className={`flex w-full items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2 text-left text-sm ${!value ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-2)]'}`}>
            <span className="text-[var(--text-3)]">{noneLabel}</span>{!value && <span aria-hidden>✓</span>}
          </button>
        )}
        {shown.map((p) => {
          const on = picked.has(p.id);
          return (
            <button key={p.id} type="button" role="option" aria-selected={on} onClick={() => onChange(multiple ? p.id : (on ? null : p.id))}
              className={`flex w-full items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2 text-left last:border-0 ${on ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-2)]'}`}>
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold text-[var(--text)]">{p.name}</span>
                {personLine(p) && <span className={`block break-words text-xs ${p.lookAlike ? 'text-[var(--warn)]' : 'text-[var(--text-4)]'}`}>{personLine(p)}</span>}
              </span>
              {on && <span aria-hidden className="shrink-0 font-bold text-[var(--accent-text)]">✓</span>}
            </button>
          );
        })}
        {!shown.length && <div className="p-3 text-sm text-[var(--text-4)]">{q ? `Nobody matches "${q}".` : emptyText}</div>}
      </div>
    </div>
  );
}
