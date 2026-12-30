import React from 'react';
import { useLocation } from 'react-router-dom';
import { IconSearch } from '../ui/Icons';
import { findNavCrumb } from '../../app/nav';
import { useWord } from '../../app/company';
import type { GroupByDim, ValueMode } from '../../types';

export const GROUP_BY_OPTIONS: { value: GroupByDim; label: string; group?: string }[] = [
  { value: 'ledger', label: 'Ledger', group: 'Ledger' },
  { value: 'bills', label: 'Bills / Voucher Number', group: 'Ledger' },
  { value: 'directLedgerGroup', label: 'Direct Ledger Group', group: 'Ledger' },
  { value: 'parentLedgerGroup', label: 'Parent Ledger Group', group: 'Ledger' },
  { value: 'salesmen', label: 'Salesmen', group: 'Ledger' },
  { value: 'rootLedgerGroup', label: 'Root Ledger Group', group: 'Ledger' },
  { value: 'ledgerGroupPath', label: 'Ledger Group Path', group: 'Ledger' },
  { value: 'stockItem', label: 'Stock Item', group: 'Stock' },
  { value: 'directStockGroup', label: 'Direct Stock Group', group: 'Stock' },
  { value: 'parentStockGroup', label: 'Parent Stock Group', group: 'Stock' },
  { value: 'rootStockGroup', label: 'Brand', group: 'Stock' },
  { value: 'stockGroupPath', label: 'Stock Group Path', group: 'Stock' },
  { value: 'stockCategory', label: 'Stock Category', group: 'Stock' },
  { value: 'voucherType', label: 'Voucher Type', group: 'Voucher' },
  { value: 'costCenter', label: 'Cost Center', group: 'Voucher' },
  { value: 'costCategory', label: 'Cost Category', group: 'Voucher' },
  { value: 'month', label: 'Month', group: 'Time' },
  { value: 'date', label: 'Date', group: 'Time' },
  { value: 'quarter', label: 'Quarter', group: 'Time' },
  { value: 'fy', label: 'Financial Year', group: 'Time' },
  { value: 'firm', label: 'Company / Firm', group: 'Firm' },
];

export const PRIMARY_GROUP_BY: GroupByDim[] = [
  'ledger', 'voucherType', 'salesmen', 'rootStockGroup', 'stockItem', 'parentStockGroup', 'stockCategory',
];

export const FILTER_SECTIONS: { title: string; fields: { field: string; label: string }[] }[] = [
  { title: 'Ledger Filters', fields: [
    { field: 'ledgerGroupAny', label: 'Ledger Group (+ sub-groups)' },
    { field: 'ledger', label: 'Ledger' },
    { field: 'directLedgerGroup', label: 'Direct Ledger Group' },
    { field: 'parentLedgerGroup', label: 'Parent Ledger Group' },
    { field: 'salesmen', label: 'Salesmen' },
    { field: 'rootLedgerGroup', label: 'Root Ledger Group' },
    { field: 'ledgerGroupPath', label: 'Ledger Group Path' },
    { field: 'ledgerAddress', label: 'Area / Address' },
    { field: 'ledgerState', label: 'State' },
    { field: 'priceLevel', label: 'Tally Price Level' },
  ] },
  { title: 'Stock Filters', fields: [
    { field: 'stockGroupAny', label: 'Stock Group (+ sub-groups)' },
    { field: 'stockItem', label: 'Stock Item' },
    { field: 'directStockGroup', label: 'Direct Stock Group' },
    { field: 'parentStockGroup', label: 'Parent Stock Group' },
    { field: 'rootStockGroup', label: 'Brand' },
    { field: 'stockGroupPath', label: 'Stock Group Path' },
    { field: 'stockCategory', label: 'Stock Category' },
  ] },
  { title: 'Voucher Filters', fields: [
    { field: 'voucherType', label: 'Voucher Type' },
    { field: 'voucherNumber', label: 'Voucher Number' },
  ] },
  { title: 'Firm', fields: [
    { field: 'firm', label: 'Company / Firm' },
  ] },
];

export const FIELD_LABELS: Record<string, string> = Object.fromEntries(
  FILTER_SECTIONS.flatMap((s) => s.fields.map((f) => [f.field, f.label])),
);

export const VALUE_MODES: { value: ValueMode; label: string }[] = [
  { value: 'amount', label: 'Amount' },
  { value: 'quantity', label: 'Quantity' },
];

export function GroupBySelect({ value, onChange, options = GROUP_BY_OPTIONS }: { value: GroupByDim; onChange: (v: GroupByDim) => void; options?: { value: GroupByDim; label: string; group?: string }[] }) {
  const [expanded, setExpanded] = React.useState(() => {
    try { return sessionStorage.getItem(GROUPBY_EXPANDED_KEY) === '1'; } catch { return false; }
  });
  const primary = options.filter((o) => PRIMARY_GROUP_BY.includes(o.value) || o.value === value);
  const shown = expanded ? options : primary;
  const hiddenCount = options.length - primary.length;
  const hasGroups = shown.some((o) => o.group);
  const sections = hasGroups ? [...new Set(shown.map((o) => o.group || 'Other'))] : [];
  const toggle = () => setExpanded((current) => {
    try { sessionStorage.setItem(GROUPBY_EXPANDED_KEY, current ? '0' : '1'); } catch {  }
    return !current;
  });
  return (
    <span className="inline-flex items-center gap-1">
      <label className="inline-flex items-center gap-1.5 rounded-[var(--r-md)] border px-2.5 py-1.5 text-[length:var(--t-sm)]"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
        <span style={{ color: 'var(--text-4)' }}>Group</span>
        <select className="max-w-[150px] cursor-pointer border-0 bg-transparent p-0 text-[length:var(--t-sm)] font-semibold outline-none"
          style={{ color: 'var(--text)' }}
          value={value} onChange={(e) => onChange(e.target.value as GroupByDim)}>
          {hasGroups
            ? sections.map((sec) => (
              <optgroup key={sec} label={sec}>
                {shown.filter((o) => (o.group || 'Other') === sec).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </optgroup>
            ))
            : shown.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {hiddenCount > 0 && (
        <button type="button" onClick={toggle}
          title={expanded ? 'Show only the common groupings' : `Show ${hiddenCount} more groupings`}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--r-md)] border px-2.5 py-1.5 text-[length:var(--t-sm)] font-semibold transition-colors"
          style={expanded
            ? { borderColor: 'var(--accent-line)', background: 'var(--accent-soft)', color: 'var(--accent-text)' }
            : { borderColor: 'var(--border)', background: 'var(--surface-2)', color: 'var(--text-3)' }}>
          <span className="text-[length:var(--t-md)] leading-none">{expanded ? '−' : '+'}</span>
          {expanded ? 'Fewer' : `${hiddenCount} more`}
        </button>
      )}
    </span>
  );
}
const GROUPBY_EXPANDED_KEY = 'avatar.report.groupby.expanded';

export function ValueModeSelect({ value, onChange }: { value: ValueMode; onChange: (v: ValueMode) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 rounded-[var(--r-md)] border px-2.5 py-1.5 text-[length:var(--t-sm)]"
      style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
      <span style={{ color: 'var(--text-4)' }}>Value</span>
      <select className="cursor-pointer border-0 bg-transparent p-0 text-[length:var(--t-sm)] font-semibold outline-none"
        style={{ color: 'var(--text)' }}
        value={value} onChange={(e) => onChange(e.target.value as ValueMode)}>
        {VALUE_MODES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative">
      <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" width={14} height={14} style={{ color: 'var(--text-4)' }} />
      <input
        className="w-56 rounded-[var(--r-md)] border py-1.5 pl-8 pr-2.5 text-[length:var(--t-sm)] outline-none"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-2)', color: 'var(--text)' }}
        value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  const { pathname } = useLocation();
  const { workspace } = findNavCrumb(pathname);
  const word = useWord();
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {workspace && (
          <div className="text-[length:var(--t-micro)] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--accent)' }}>{workspace}</div>
        )}
        <h1 className="mt-1 text-[length:var(--t-2xl)] font-bold tracking-[-0.02em]" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{word(title)}</h1>
        {subtitle && <p className="mt-1 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>{word(subtitle)}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}
