import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/store';
import { reportService } from '../../services';
import { brandLabel } from '../../data/repositories/reportRepo';
import { FILTER_SECTIONS, FIELD_LABELS } from './Filters';
import { GroupTreePicker } from './GroupTreePicker';
import { PRESET_LABELS } from '../../utils/dateRanges';
import { periodLabel } from '../../utils/downloadName';
import { IconClose, IconSearch, IconChevron, IconAlert } from '../ui/Icons';
import type { AdvFilter, FilterField, FilterOption } from '../../types';

export function useAdvancedFilters(initial: AdvFilter[] = []) {
  const [filters, setFilters] = useState<AdvFilter[]>(initial);
  const [open, setOpen] = useState(false);
  const setField = (field: FilterField, values: string[]) => {
    setFilters((prev) => {
      const rest = prev.filter((f) => f.field !== field);
      return values.length ? [...rest, { field, values }] : rest;
    });
  };
  const removeValue = (field: FilterField, value: string) =>
    setFilters((prev) => prev
      .map((f) => (f.field === field ? { ...f, values: f.values.filter((v) => v !== value) } : f))
      .filter((f) => f.values.length));
  const clear = () => setFilters([]);
  const valuesOf = (field: FilterField) => filters.find((f) => f.field === field)?.values || [];
  const activeCount = filters.reduce((a, f) => a + f.values.length, 0);
  return { filters, setFilters, open, setOpen, setField, removeValue, clear, valuesOf, activeCount };
}

export function FilterChips({ ctrl }: { ctrl: ReturnType<typeof useAdvancedFilters> }) {
  if (ctrl.filters.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="label">Active filters:</span>
      {ctrl.filters.flatMap((f) => f.values.map((v) => (
        <span key={f.field + v} className="chip border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <span className="font-semibold">{FIELD_LABELS[f.field] || f.field}:</span> {brandLabel(v)}
          <button className="ml-0.5 rounded-full hover:bg-[var(--accent-soft-2)]" onClick={() => ctrl.removeValue(f.field, v)}>
            <IconClose width={12} height={12} />
          </button>
        </span>
      )))}
      <button className="chip text-[var(--text-4)] hover:text-[var(--text-2)]" onClick={ctrl.clear}>Clear all</button>
    </div>
  );
}

function FieldPicker({ field, label, selected, onChange }: {
  field: FilterField; label: string; selected: string[]; onChange: (vals: string[]) => void;
}) {
  const { firm } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [options, setOptions] = useState<FilterOption[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const debounced = useRef<any>();

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    clearTimeout(debounced.current);
    debounced.current = setTimeout(() => {
      reportService.filterOptions(firm, field, q)
        .then((r) => { setOptions(r.rows || []); setTotal(r.total || 0); setLoading(false); })
        .catch(() => setLoading(false));
    }, 220);
    return () => clearTimeout(debounced.current);
  }, [open, q, field, firm]);

  const toggle = (val: string) => onChange(selected.includes(val) ? selected.filter((v) => v !== val) : [...selected, val]);

  return (
    <div className="rounded-lg border border-[var(--border)]">
      <button className="flex w-full items-center justify-between px-3 py-2 text-sm" onClick={() => setOpen((o) => !o)}>
        <span className="font-medium text-[var(--text-2)]">{label}</span>
        <span className="flex items-center gap-2">
          {selected.length > 0 && <span className="chip bg-[var(--accent-soft-2)] text-[var(--accent-text)]">{selected.length}</span>}
          <IconChevron className={open ? 'rotate-90' : ''} width={14} height={14} />
        </span>
      </button>
      {open && (
        <div className="border-t border-[var(--border)] p-2">
          <div className="relative mb-2">
            <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-4)]" width={15} height={15} />
            <input className="input w-full pl-8" placeholder={`Search ${label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          </div>
          {selected.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1">
              {selected.map((v) => (
                <span key={v} className="chip bg-[var(--accent-soft)] text-[var(--accent-text)]">
                  {v}<button onClick={() => toggle(v)}><IconClose width={11} height={11} /></button>
                </span>
              ))}
            </div>
          )}
          <div className="max-h-56 overflow-y-auto">
            {loading && <p className="px-1 py-3 text-xs text-[var(--text-4)]">Loading…</p>}
            {!loading && options.length === 0 && <p className="px-1 py-3 text-xs text-[var(--text-4)]">No matches.</p>}
            {!loading && options.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1.5 text-sm hover:bg-[var(--surface-2)]">
                <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} className="accent-[var(--accent)]" />
                <span className="flex-1 break-words">{o.value}</span>
                <span className="text-xs text-[var(--text-4)]">{o.count.toLocaleString('en-IN')}</span>
              </label>
            ))}
          </div>
          {total > options.length && <p className="px-1 pt-1 text-[11px] text-[var(--text-4)]">Showing {options.length} of {total.toLocaleString('en-IN')} — refine with search.</p>}
        </div>
      )}
    </div>
  );
}

export function AdvancedFilterBuilder({ ctrl }: { ctrl: ReturnType<typeof useAdvancedFilters> }) {
  const { preset, range } = useApp();
  if (!ctrl.open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={() => ctrl.setOpen(false)} />
      <div className="relative flex h-full w-full max-w-md flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div>
            <p className="label">Filter Builder</p>
            <h3 className="font-semibold text-[var(--text)]">All report filters</h3>
          </div>
          <button className="btn-ghost" onClick={() => ctrl.setOpen(false)}><IconClose /></button>
        </div>

        <div className="flex items-start gap-2 border-b border-[var(--border)] bg-[var(--surface-2)] px-5 py-2.5 text-xs text-[var(--text-3)]">
          <IconAlert width={14} height={14} className="mt-0.5 shrink-0" />
          <span><b>AND</b> between different filters, <b>OR</b> within a filter's values. Firm &amp; date come from the top bar ({PRESET_LABELS[preset]}, {periodLabel(range)}).</span>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {FILTER_SECTIONS.map((section) => (
            <div key={section.title}>
              <p className="label mb-1.5">{section.title}</p>
              <div className="space-y-1.5">
                {section.fields.map((f) => (
                  f.field === 'ledgerGroupAny' || f.field === 'stockGroupAny' ? (
                    <GroupTreePicker key={f.field} field={f.field} label={f.label}
                      selected={ctrl.valuesOf(f.field as FilterField)}
                      onChange={(vals) => ctrl.setField(f.field as FilterField, vals)} />
                  ) : (
                    <FieldPicker key={f.field} field={f.field as FilterField} label={f.label}
                      selected={ctrl.valuesOf(f.field as FilterField)}
                      onChange={(vals) => ctrl.setField(f.field as FilterField, vals)} />
                  )
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3">
          <button className="btn-ghost" onClick={ctrl.clear}>Clear all ({ctrl.activeCount})</button>
          <button className="btn-primary" onClick={() => ctrl.setOpen(false)}>Apply filters</button>
        </div>
      </div>
    </div>
  );
}

export function AdvancedFiltersButton({ ctrl }: { ctrl: ReturnType<typeof useAdvancedFilters> }) {
  return (
    <button className={`btn-outline max-md:min-h-[44px] ${ctrl.activeCount ? 'border-[var(--accent-border)] text-[var(--accent-text)]' : ''}`} onClick={() => ctrl.setOpen(true)}>
      <IconSearch width={15} height={15} /> All report filters{ctrl.activeCount ? ` (${ctrl.activeCount})` : ''}
    </button>
  );
}
