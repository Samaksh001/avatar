import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { companyTag } from '../../../server/lib/companyFamily.mjs';

export const todayIso = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const clock = (at: string | null | undefined) => (at ? new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '');
export const hm = (min: number | null | undefined) => (min && min > 0 ? (min < 60 ? `${Math.round(min)}m` : `${Math.floor(min / 60)}h ${Math.round(min % 60)}m`) : '');
export const rs = (n?: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
export const title = (t: string) => t.toLowerCase().replace(/(^|[\s/])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const mapLink = (lat: number | null | undefined, lng: number | null | undefined) => (lat != null && lng != null ? `https://www.google.com/maps?q=${lat},${lng}` : '');
export const isoDay = (d: string) => { const s = String(d || '').replace(/\D/g, ''); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; };
export const shortDate = (d: string) => new Date(`${isoDay(d)}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function useCompanyTag(): string {
  const { firm, companies } = useApp();
  if (!firm || firm === '__combined__') return '';
  return companyTag(companies.find((c) => c.key === firm)?.name || firm);
}

export const Toggle = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={`min-h-9 cursor-pointer rounded-lg border px-3 text-sm ${on ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface-2)]'}`}>{children}</button>
);

export function Segments<T extends string>({ options, value, onChange }: { options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
      {options.map(([k, label]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`min-h-8 cursor-pointer rounded-md px-3 text-sm ${value === k ? 'bg-[var(--surface)] font-semibold text-[var(--text)] shadow-sm' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>{label}</button>)}
    </div>
  );
}

export function RangePicker({ from, to, onChange, allFrom }: { from: string; to: string; onChange: (from: string, to: string) => void; allFrom?: string }) {
  const today = todayIso();
  const [period, setPeriod] = useState(from !== to);
  const arrow = 'min-h-9 w-9 cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--surface)] text-base text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:cursor-default disabled:opacity-40';
  const link = 'min-h-9 cursor-pointer px-1 text-sm text-[var(--accent-text)] hover:underline';
  if (!period) return (
    <>
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Day before" className={arrow} onClick={() => onChange(addDays(from, -1), addDays(from, -1))}>‹</button>
        <input type="date" aria-label="Date" className="input w-36" value={from} max={today} onChange={(e) => { const v = e.target.value; if (v) onChange(v, v); }} />
        <button type="button" aria-label="Next day" className={arrow} disabled={from >= today} onClick={() => onChange(addDays(from, 1), addDays(from, 1))}>›</button>
      </div>
      {from !== today && <button type="button" className={link} onClick={() => onChange(today, today)}>Today</button>}
      <button type="button" className={link} onClick={() => setPeriod(true)}>Period</button>
    </>
  );
  const ranges: [string, string, string][] = [['Last 7 days', addDays(today, -6), today], ['This month', `${today.slice(0, 8)}01`, today], ...(allFrom ? [['All dates', allFrom, today] as [string, string, string]] : [])];
  return (
    <>
      <input type="date" aria-label="From date" className="input w-36" value={from} max={today} onChange={(e) => { const v = e.target.value; if (v) onChange(v, v > to ? v : to); }} />
      <span className="text-sm text-[var(--text-3)]">to</span>
      <input type="date" aria-label="To date" className="input w-36" value={to} max={today} onChange={(e) => { const v = e.target.value; if (v) onChange(v < from ? v : from, v); }} />
      {ranges.map(([l, a, b]) => <button key={l} type="button" className={link} onClick={() => onChange(a, b)}>{l}</button>)}
      <button type="button" className={link} onClick={() => { setPeriod(false); onChange(to, to); }}>One date</button>
    </>
  );
}
