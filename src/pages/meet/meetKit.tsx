import React from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

export type Row = Record<string, any>;
export type Me = {
  today: string; admin: boolean; staff: Row | null; caller: Row | null; settings: Row;
  groups: { key: string; label: string }[]; regions: string[]; regionNames?: Record<string, string>; stages: Record<string, string>;
  visitOutcomes: Record<string, string>; callOutcomes: Record<string, string>; earners: Record<string, string>;
  overdue?: number; myPlans?: Row[];
};

export async function call(path: string, init?: RequestInit) {
  const token = getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}
export const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) });

export const GROUP_TONE: Record<string, string> = { lighting: '#c98a12', switches: '#3d6fb6', wire_pipe: '#b5452f', appliances: '#2f8a63', signature: '#7a4788' };
export const groupName = (me: Me | null, k: string) => me?.groups.find((g) => g.key === k)?.label || k;
export const regionName = (me: Me | null, k: string) => me?.regionNames?.[k] || k;
export const inr = (n: any) => (n == null ? '-' : `₹${Math.round(Number(n)).toLocaleString('en-IN')}`);
export const dmy = (s?: string | null) => (s ? new Date(`${String(s).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '-');
export const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
export const addDays = (ymd: string, n: number) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function GroupTag({ me, k }: { me: Me | null; k: string }) {
  const c = GROUP_TONE[k] || 'var(--text-3)';
  return <span style={{ display: 'inline-block', padding: '1px 8px', borderRadius: 999, fontSize: 12, fontWeight: 600, color: 'var(--text)', border: `1px solid ${c}`, marginRight: 4, whiteSpace: 'nowrap' }}>{groupName(me, k)}</span>;
}

export function GroupPicker({ me, value, onChange, big }: { me: Me; value: string[]; onChange: (v: string[]) => void; big?: boolean }) {
  const toggle = (k: string) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {me.groups.map((g) => {
        const on = value.includes(g.key);
        const c = GROUP_TONE[g.key];
        return (
          <button key={g.key} type="button" aria-pressed={on} onClick={() => toggle(g.key)}
            style={{ minHeight: big ? 48 : 36, padding: big ? '0 18px' : '0 12px', borderRadius: 999, fontSize: big ? 16 : 14, fontWeight: 600, cursor: 'pointer', border: `2px solid ${c}`, background: on ? c : 'transparent', color: on ? '#fff' : c }}>
            {on ? '✓ ' : ''}{g.label}
          </button>
        );
      })}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 4 }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-2)' }}>{label}</span>
      {children}
      {hint && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{hint}</span>}
    </label>
  );
}

export function MonthPicker({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <button type="button" className="pb-btn pb-btn-quiet pb-btn-sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</button>
      <b style={{ minWidth: 130, textAlign: 'center' }}>{monthName(month)}</b>
      <button type="button" className="pb-btn pb-btn-quiet pb-btn-sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</button>
    </span>
  );
}

export const bigInput: React.CSSProperties = { minHeight: 46, fontSize: 17 };
