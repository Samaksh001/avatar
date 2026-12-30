import React from 'react';
import { ownBrand } from '../../app/company';
import type { PIStatus, PIClassification } from '../../types/productIntelligence';
import { STATUS_COLORS, CLASS_COLORS, STATUS_WARNINGS } from './piConstants';
import { IconAlert } from '../../components/ui/Icons';

export function StatusBadge({ status }: { status: PIStatus }) {
  return (
    <span className={`chip text-[11px] ${STATUS_COLORS[status] || 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>
      {status}
    </span>
  );
}

/** 'Avatar' is the stored code for our own brand. People read the brand's own name. */
export const classText = (cls: string) => (cls === 'Avatar' ? ownBrand() : cls);

export function ClassBadge({ cls }: { cls: PIClassification }) {
  return (
    <span className={`chip text-[11px] font-semibold ${CLASS_COLORS[cls] || ''}`}>
      {classText(cls)}
    </span>
  );
}

export function RiskBadge({ statuses }: { statuses: PIStatus[] }) {
  const complaint = statuses.includes('Complaint Issue');
  const productIssue = statuses.includes('Product Issue');
  const costIssue = statuses.includes('Cost Issue');
  if (complaint) return <span className="chip bg-[var(--bad-bg)] text-[var(--bad)] text-[10px] font-bold">RISK</span>;
  if (productIssue) return <span className="chip bg-[var(--warn-bg)] text-[var(--warn)] text-[10px]">ISSUE</span>;
  if (costIssue) return <span className="chip bg-[var(--warn-bg)] text-[var(--warn)] text-[10px]">COST</span>;
  return null;
}

export function WarningBanners({ statuses }: { statuses: PIStatus[] }) {
  const active = statuses.filter((s) => STATUS_WARNINGS[s]);
  if (!active.length) return null;
  return (
    <div className="space-y-2">
      {active.map((s) => {
        const w = STATUS_WARNINGS[s]!;
        return (
          <div key={s} className={`flex items-start gap-2 rounded-[var(--r-md)] px-3 py-2.5 text-sm border ${
            w.level === 'red'
              ? 'bg-[var(--bad-bg)] text-[var(--bad)] border-[var(--bad-line)]'
              : 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--warn-line)]'
          }`}>
            <IconAlert width={16} height={16} className="mt-0.5 shrink-0" />
            <span>{w.msg}</span>
          </div>
        );
      })}
    </div>
  );
}

export function StatusCheckboxes({
  selected, onChange,
}: {
  selected: PIStatus[];
  onChange: (s: PIStatus[]) => void;
}) {
  const ALL: PIStatus[] = [
    'Range Keeper', 'Selling', 'High Potential', 'New Launch', 'Seasonal',
    'Cost Issue', 'Product Issue', 'Complaint Issue',
    'Slow Moving', 'Dead Stock', 'Contractor Product', 'Retail Product',
    'Rural Product', 'Urban Product', 'Market Specific',
    'Do Not Push', 'Push Carefully', 'Priority Push',
  ];
  const toggle = (s: PIStatus) => {
    if (selected.includes(s)) onChange(selected.filter((x) => x !== s));
    else onChange([...selected, s]);
  };
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
      {ALL.map((s) => (
        <label key={s} className="flex cursor-pointer items-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] px-2.5 py-2 hover:bg-[var(--surface-3)]">
          <input
            type="checkbox"
            checked={selected.includes(s)}
            onChange={() => toggle(s)}
            className="h-3.5 w-3.5 accent-[var(--accent)]"
          />
          <StatusBadge status={s} />
        </label>
      ))}
    </div>
  );
}
