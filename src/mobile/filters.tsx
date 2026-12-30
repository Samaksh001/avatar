import React, { useEffect, useState } from 'react';
import { useDebouncedValue } from '../app/useDebouncedValue';
import { useAsync } from '../app/useAsync';
import { reportRepo } from '../data/repositories/reportRepo';
import type { AdvFilter, FilterField } from '../types';
import { BigButton, BottomSheet, EmptyState, InlineError, ListRow, MCard, Pill, SearchBar, Skeleton } from './ui';

export const FILTER_FIELDS: { field: FilterField; label: string }[] = [
  { field: 'rootStockGroup', label: 'Brand (root group)' },
  { field: 'directStockGroup', label: 'Stock group' },
  { field: 'stockCategory', label: 'Stock category' },
  { field: 'parentLedgerGroup', label: 'Area / route' },
  { field: 'stockItem', label: 'Product' },
  { field: 'voucherType', label: 'Voucher type' },
];

export function countFilters(filters: AdvFilter[]): number {
  return filters.reduce((n, f) => n + (f.values?.length || 0), 0);
}

export { useDebouncedValue };

export function ActiveFilterChips({ filters, onChange }: { filters: AdvFilter[]; onChange: (f: AdvFilter[]) => void }) {
  if (countFilters(filters) === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {filters.flatMap((f) => (f.values || []).map((v) => (
        <button
          key={f.field + v}
          onClick={() => onChange(filters.map((x) => x.field === f.field ? { ...x, values: x.values.filter((y) => y !== v) } : x).filter((x) => x.values.length))}
          aria-label={`Remove ${v}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--accent-soft-2)] px-3 text-[13px] font-semibold text-[var(--accent-text)]"
        >
          {v}<span aria-hidden="true" className="opacity-60">✕</span>
        </button>
      )))}
      <button onClick={() => onChange([])} className="min-h-9 rounded-full px-2 text-[13px] font-semibold text-[var(--text-3)]">Clear all</button>
    </div>
  );
}

export function FilterButton({ filters, onOpen, label = 'Filters' }: { filters: AdvFilter[]; onOpen: () => void; label?: string }) {
  const n = countFilters(filters);
  return (
    <button onClick={onOpen} aria-label={n ? `${label}, ${n} on` : label}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-semibold transition-colors ${n ? 'border-[var(--accent-line)] bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] active:bg-[var(--surface-3)]'}`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M3 5h18l-7 8v6l-4-2v-4z" /></svg>
      {label}{n ? ` · ${n}` : ''}
    </button>
  );
}

export function AdvancedFilterSheet({ open, onClose, firm, filters, onChange, fields = FILTER_FIELDS }: {
  open: boolean; onClose: () => void; firm: string; filters: AdvFilter[]; onChange: (f: AdvFilter[]) => void;
  fields?: { field: FilterField; label: string }[];
}) {
  const [activeField, setActiveField] = useState<FilterField | null>(null);
  const field = fields.find((f) => f.field === activeField);
  const selectedFor = (fld: FilterField) => filters.find((f) => f.field === fld)?.values || [];

  function toggle(fld: FilterField, value: string) {
    const existing = filters.find((f) => f.field === fld);
    let next: AdvFilter[];
    if (!existing) next = [...filters, { field: fld, values: [value] }];
    else {
      const has = existing.values.includes(value);
      const values = has ? existing.values.filter((v) => v !== value) : [...existing.values, value];
      next = filters.map((f) => f.field === fld ? { ...f, values } : f).filter((f) => f.values.length);
    }
    onChange(next);
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={field ? field.label : 'Filters'}
      footer={<BigButton onClick={activeField ? () => setActiveField(null) : onClose}>{activeField ? 'Back to fields' : 'Done'}</BigButton>}>
      {!activeField ? (
        <MCard>
          {fields.map((f) => {
            const n = selectedFor(f.field).length;
            return <ListRow key={f.field} title={f.label} right={n > 0 ? <Pill tone="purple">{n} chosen</Pill> : undefined} onClick={() => setActiveField(f.field)} />;
          })}
        </MCard>
      ) : (
        <FilterValuePicker firm={firm} field={activeField} selected={selectedFor(activeField)} onToggle={(v) => toggle(activeField, v)} />
      )}
    </BottomSheet>
  );
}

export function FilterValuePicker({ firm, field, selected, onToggle }: { firm: string; field: FilterField; selected: string[]; onToggle: (v: string) => void }) {
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query);
  const { data, loading, error, reload } = useAsync(() => reportRepo.filterOptions(firm, field, q), [firm, field, q]);
  const rows = data?.rows || [];
  return (
    <div className="space-y-2">
      <SearchBar value={query} onChange={setQuery} placeholder="Search values…" />
      {loading ? <Skeleton rows={6} /> : error ? <InlineError error={error} onRetry={reload} /> : rows.length === 0 ? <EmptyState icon="search" title={query.trim() ? 'No matching values' : 'No values available for this field'} /> : (
        <MCard>
          {rows.slice(0, 60).map((opt) => {
            const on = selected.includes(opt.value);
            return (
              <button key={opt.value} onClick={() => onToggle(opt.value)} role="checkbox" aria-checked={on} className="flex min-h-12 w-full items-center gap-3 border-b border-[var(--border-soft)] px-4 py-2.5 text-left last:border-0 active:bg-[var(--surface-3)]">
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-[var(--border-strong)]'}`}>{on ? '✓' : ''}</span>
                <span className="min-w-0 flex-1 break-words text-[14.5px] font-medium text-[var(--text)]">{opt.value || '(blank)'}</span>
                <span className="shrink-0 text-[12px] text-[var(--text-4)]">{opt.count.toLocaleString('en-IN')}</span>
              </button>
            );
          })}
        </MCard>
      )}
    </div>
  );
}
