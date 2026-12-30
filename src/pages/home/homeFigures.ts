import { useEffect, useState } from 'react';
import type { DateRange, GroupedReport } from '../../types';
import { indiaYmd } from '../../utils/indiaDate';
import { isOwnBrandGroup } from '../../../server/lib/companyProfileCore.mjs';


export function periodFigure(report: GroupedReport | null | undefined): { amount: number; delta: number | null; against?: string } | null {
  if (!report || report.unavailable) return null;
  const prev = (report.rows || []).reduce((a, r) => a + (Number(r.prev) || 0), 0);
  const amount = Number(report.total?.amount) || 0;
  return { amount, delta: prev > 0 ? ((amount - prev) / prev) * 100 : null, against: report.compareLabel || undefined };
}

const inr = (n: number) => '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');

export function ownFirmsNote(sales: GroupedReport | null | undefined, receipts: GroupedReport | null | undefined): string | null {
  const s = Number(sales?.ownFirms?.amount) || 0;
  const r = Number(receipts?.ownFirms?.amount) || 0;
  if (!s && !r) return null;
  const parts = [s ? `${inr(s)} of bills` : '', r ? `${inr(r)} of payments` : ''].filter(Boolean);
  return `Sales and Collections leave out ${parts.join(' and ')} between your own firms. They still show in the reports.`;
}

export function avatarShare(brands: GroupedReport | null | undefined): { pct: number; amount: number } | null {
  if (!brands || brands.unavailable) return null;
  const total = Number(brands.total?.amount) || 0;
  if (total <= 0) return null;
  const amount = (brands.rows || []).filter((r) => isOwnBrandGroup(r.name)).reduce((a, r) => a + (Number(r.amount) || 0), 0);
  return { pct: Math.round((amount / total) * 100), amount };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthIndex = (label: string): number | null => {
  const [m, y] = String(label).split(' ');
  const i = MONTHS.indexOf(m);
  return i < 0 || !/^\d{4}$/.test(y || '') ? null : +y * 12 + i;
};
const ymdIndex = (ymd: string) => +ymd.slice(0, 4) * 12 + (+ymd.slice(4, 6) - 1);
const labelOf = (i: number) => `${MONTHS[i % 12]} ${Math.floor(i / 12)}`;

export function monthTrend(billed: GroupedReport | null | undefined, collected: GroupedReport | null | undefined, range: DateRange | null | undefined): { name: string; billed: number; collected: number }[] {
  const b = new Map<number, number>(); const c = new Map<number, number>();
  for (const r of billed?.rows || []) { const i = monthIndex(r.name); if (i != null) b.set(i, (b.get(i) || 0) + r.amount); }
  for (const r of collected?.rows || []) { const i = monthIndex(r.name); if (i != null) c.set(i, (c.get(i) || 0) + r.amount); }
  const seen = [...b.keys(), ...c.keys()];
  if (!seen.length) return [];
  const thisMonth = ymdIndex(indiaYmd());
  let from = range?.from ? ymdIndex(range.from) : Math.min(...seen);
  let to = Math.min(range?.to ? ymdIndex(range.to) : Math.max(...seen), thisMonth);
  if (to < from) { from = Math.min(...seen); to = Math.max(...seen); }
  if (to - from > 240) from = to - 240; 
  const out: { name: string; billed: number; collected: number }[] = [];
  for (let i = from; i <= to; i++) out.push({ name: labelOf(i), billed: b.get(i) || 0, collected: c.get(i) || 0 });
  return out;
}

export function useAfterFirst(key: string, firstDone: boolean, ms = 2500): boolean {
  const [openFor, setOpenFor] = useState<string | null>(null);
  useEffect(() => {
    if (openFor === key) return undefined;
    if (firstDone) { setOpenFor(key); return undefined; }
    const t = setTimeout(() => setOpenFor(key), ms);
    return () => clearTimeout(t);
  }, [key, firstDone, openFor, ms]);
  return openFor === key;
}
