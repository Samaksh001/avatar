import { format as fmtDate, parse } from 'date-fns';

export function inr(n: number | null | undefined, opts: { compact?: boolean; sign?: boolean } = {}): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const neg = n < 0;
  const abs = Math.abs(n);
  let body: string;
  if (opts.compact !== false && abs >= 1e7) body = `₹${(abs / 1e7).toFixed(2)} Cr`;
  else if (opts.compact !== false && abs >= 1e5) body = `₹${(abs / 1e5).toFixed(2)} L`;
  else body = `₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  return (neg ? '-' : opts.sign ? '+' : '') + body;
}

export function sumMoney(list: (number | null | undefined)[]): number | null {
  if (list.length && list.every((n) => n === null)) return null;
  return list.reduce<number>((a, n) => a + (Number(n) || 0), 0);
}

export function owedNote(cards?: Record<string, number | null> | null): string | undefined {
  return cards?.advances ? `Shops owe ${inrFull(cards.grossOutstanding)}, paid ahead ${inrFull(cards.advances)}` : undefined;
}
export function inrFull(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function inrExact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const body = `₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return n < -0.004 ? `-${body}` : body;
}

export const isRegister = (fact: string | null | undefined): boolean => fact === 'receipt' || fact === 'payment';

export function inrDrCr(n: number | null | undefined, opts: { money?: (n: number) => string; zero?: string; nil?: number } = {}): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const money = opts.money || inrExact;
  if (Math.abs(n) < (opts.nil ?? 0.005)) return opts.zero ?? money(0);
  return `${money(Math.abs(n))} ${n < 0 ? 'Dr' : 'Cr'}`;
}

export function numFmt(n: number | null | undefined, dp = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return n.toLocaleString('en-IN', { maximumFractionDigits: dp });
}

export function pct(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${n.toFixed(1)}%`;
}

export function ymdToDisplay(ymd: string | null | undefined): string {
  if (!ymd || ymd.length < 8) return '—';
  try {
    return fmtDate(parse(ymd, 'yyyyMMdd', new Date()), 'dd MMM yyyy');
  } catch { return ymd; }
}

export function displayDate(value: string | null | undefined): string {
  if (!value) return '—';
  if (/^\d{8}$/.test(value)) return ymdToDisplay(value);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function ymdToShort(ymd: string | null | undefined): string {
  if (!ymd || ymd.length < 8) return '—';
  return `${ymd.slice(6, 8)}-${ymd.slice(4, 6)}-${ymd.slice(0, 4)}`;
}

export function dateToYmd(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

export function todayIndiaYmd(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date()).replace(/-/g, '');
}

export function messageTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  const day = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const today = new Date();
  if (day(d) === day(today)) return time;
  if (day(d) === day(new Date(today.getTime() - 86_400_000))) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, ${time}`;
}

export function isoToTimeAgo(iso: string | null | undefined): string {
  if (!iso) return 'unknown';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'unknown';
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function noteText(note: string | null | undefined): string {
  return String(note || '').replace(/&#1[03];/g, ' ').replace(/\s+/g, ' ').trim();
}
