import type { SalesTargetRow } from '../../types/salesTargets';

export const nameKey = (name: string | null | undefined) => String(name || '').trim().toLowerCase();
const ymd = (value: string | null | undefined) => String(value || '').slice(0, 10).replace(/\D/g, '').slice(0, 8);

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

const RANK: Record<string, number> = { total_sales: 0, avatar_sales: 1 };

export function currentSalesTargets(rows: SalesTargetRow[] | null | undefined): Map<string, SalesTargetRow> {
  const today = todayYmd();
  const out = new Map<string, SalesTargetRow>();
  for (const t of rows || []) {
    if (t.scopeType !== 'salesman' || t.metric === 'collection') continue;
    if (!(ymd(t.periodStart) <= today && today <= ymd(t.periodEnd))) continue;
    const key = nameKey(t.salesman || t.scopeValue);
    const had = out.get(key);
    if (!had || (RANK[t.metric] ?? 2) < (RANK[had.metric] ?? 2)) out.set(key, t);
  }
  return out;
}

export const targetPct = (t: SalesTargetRow) => Math.max(0, Math.round(t.pct || 0));
const TONE: Record<string, string> = {
  Achieved: 'text-[var(--ok)]', 'On Track': 'text-[var(--accent-text)]', Behind: 'text-[var(--warn)]',
  'At Risk': 'text-[var(--bad)]', Missed: 'text-[var(--bad)]', 'Not started': 'text-[var(--text-3)]',
};
export const targetTone = (t: SalesTargetRow) => TONE[t.status] || 'text-[var(--text-3)]';
