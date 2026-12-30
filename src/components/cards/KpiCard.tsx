import React from 'react';
import { inr } from '../../utils/format';
import { IconArrow } from '../ui/Icons';

interface Props {
  label: string;
  value: number;
  count?: number;
  icon?: React.ReactNode;
  tone?: 'brand' | 'green' | 'amber' | 'red' | 'violet' | 'slate' | 'teal';
  onClick?: () => void;
  subtitle?: string;
  asCount?: boolean;
}

const TONES: Record<string, string> = {
  brand: 'text-[var(--accent-text)] bg-[var(--accent-soft)]',
  green: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40',
  amber: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40',
  red: 'text-red-600 bg-red-50 dark:bg-red-950/40',
  violet: 'text-violet-600 bg-violet-50 dark:bg-violet-950/40',
  slate: 'text-slate-600 bg-slate-100 dark:bg-slate-800/40',
  teal: 'text-teal-600 bg-teal-50 dark:bg-teal-950/40',
};

export function KpiCard({ label, value, count, icon, tone = 'brand', onClick, subtitle, asCount }: Props) {
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={`card group relative flex flex-col gap-2 p-4 text-left transition-all ${onClick ? 'hover:-translate-y-0.5 hover:shadow-pop' : ''}`}
    >
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        {icon && <span className={`grid h-8 w-8 place-items-center rounded-lg ${TONES[tone]}`}>{icon}</span>}
      </div>
      <div className="text-xl font-bold tracking-tight text-[var(--text)]">
        {asCount ? (count ?? 0).toLocaleString('en-IN') : inr(value)}
      </div>
      <div className="flex items-center justify-between text-xs text-[var(--text-4)]">
        <span>{subtitle ?? (count !== undefined && !asCount ? `${count.toLocaleString('en-IN')} vouchers` : ' ')}</span>
        {onClick && <span className="text-[var(--accent)] opacity-0 transition-opacity group-hover:opacity-100"><IconArrow width={14} height={14} /></span>}
      </div>
    </button>
  );
}
