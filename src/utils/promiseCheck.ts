import { indiaIsoDate } from './indiaDate';


export function promiseMinDate(): string { return indiaIsoDate(); }

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (iso: string) => { const [y, m, d] = iso.split('-'); return y && m && d ? `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}` : iso; };

export interface PromiseCheck { error?: string; over?: boolean }

export function checkPromise({ date, amount, balance, overReason = '' }: { date: string; amount: number | string; balance?: number | null; overReason?: string }): PromiseCheck {
  const iso = String(date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { error: 'Pick the day the shop will pay.' };
  if (iso < promiseMinDate()) return { error: `${label(iso)} has already gone. Pick today or a later day.` };
  const amt = Number(amount);
  if (!(amt > 0)) return { error: 'Type the amount the shop promised to pay.' };
  if (balance != null && Number.isFinite(Number(balance)) && Number(balance) > 0 && amt > Number(balance) + 0.5) {
    if (!overReason.trim()) return { over: true, error: `${rupees(amt)} is more than the shop owes (${rupees(Number(balance))}). Check the amount, or write why and save again.` };
    return { over: true };
  }
  return {};
}
