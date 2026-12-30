export type OrderDatePreset = 'today' | 'yesterday' | 'week' | 'last7' | 'month' | 'lastMonth' | 'last30' | 'all' | 'custom';
export const ORDER_DATE_PRESETS: { key: OrderDatePreset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'This week' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: 'last30', label: 'Last 30 days' },
  { key: 'all', label: 'All dates' },
];
const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const orderYmd = (v: unknown) => String(v || '').replace(/\D/g, '').slice(0, 8);
export function orderDateBounds(preset: OrderDatePreset, custom?: { from?: string; to?: string }, now = new Date()): { from: string; to: string } | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (preset) {
    case 'today': return { from: ymd(today), to: ymd(today) };
    case 'yesterday': { const y = addDays(today, -1); return { from: ymd(y), to: ymd(y) }; }
    case 'week': { const back = (today.getDay() + 6) % 7; return { from: ymd(addDays(today, -back)), to: ymd(today) }; } 
    case 'last7': return { from: ymd(addDays(today, -6)), to: ymd(today) };
    case 'month': return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
    case 'lastMonth': return { from: ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: ymd(new Date(today.getFullYear(), today.getMonth(), 0)) };
    case 'last30': return { from: ymd(addDays(today, -29)), to: ymd(today) };
    case 'custom': { const f = orderYmd(custom?.from), t = orderYmd(custom?.to); return f || t ? { from: f || '00000000', to: t || '99999999' } : null; }
    default: return null;
  }
}
export function inOrderDates(value: unknown, bounds: { from: string; to: string } | null) {
  if (!bounds) return true;
  const d = orderYmd(value);
  return !!d && d >= bounds.from && d <= bounds.to;
}
