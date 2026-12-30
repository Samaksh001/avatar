import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

export type Row = Record<string, any>;

export async function call(path: string, init?: RequestInit) {
  const token = getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Error('Only the owner (Admin) can see expenses and salaries.');
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
export const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) });

export const rupees = (n: any) => {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Number(n); const a = Math.abs(v); const s = v < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} lakh`;
  return `${s}₹${Math.round(a).toLocaleString('en-IN')}`;
};
export const inr = (n: any) => (n == null ? '—' : `₹${Math.round(Number(n)).toLocaleString('en-IN')}`);
export const pc = (n: any, d = 2) => (n == null ? '—' : `${Number(n).toFixed(d)}%`);
export const num = (n: any) => (n == null ? '—' : Math.round(Number(n)).toLocaleString('en-IN'));
export const dmy = (y?: string | null) => (y && y.length === 8 ? `${y.slice(6, 8)}-${y.slice(4, 6)}-${y.slice(0, 4)}` : '—');
export const toYmd = (iso: string) => iso.replace(/-/g, '');
export const toIso = (y?: string | null) => (y && y.length === 8 ? `${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6, 8)}` : '');
export const TONE: Record<string, string> = { good: 'var(--ok)', great: 'var(--ok)', warn: 'var(--warn)', watch: 'var(--warn)', bad: 'var(--bad)', over: 'var(--bad)', info: 'var(--accent-text)', unknown: 'var(--text-3)' };
export const BAND_LABEL: Record<string, string> = { great: 'Under 3%', good: 'In the band', watch: 'Above target', over: 'Over the limit', unknown: '—', 'no-cost': 'No cost entered' };

export async function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(file); });
}
