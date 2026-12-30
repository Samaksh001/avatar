import type { ShortageRow } from '../types/dispatchShortage';
import { ymdToDisplay } from './format';

export type BilledFilter = 'all' | 'ready' | 'notbilled' | 'billed' | 'notneeded' | 'lost' | 'restocked';
type Line = Pick<ShortageRow, 'billedState' | 'leftQty' | 'stockNow' | 'recoveryStatus' | 'shortageQty'>;

export const isToBill = (r: Line) => (r.billedState ? r.billedState === 'Not billed' || r.billedState === 'Part billed' : !['Recovered', 'Lost Permanently', 'Cancelled By Retailer'].includes(r.recoveryStatus));
export const isReady = (r: Line) => isToBill(r) && (r.stockNow ?? 0) > 0;

export const BILLED_FILTERS: { key: BilledFilter; label: string; test: (r: Line) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'ready', label: 'In stock, to bill', test: isReady },
  { key: 'notbilled', label: 'Not billed', test: isToBill },
  { key: 'billed', label: 'Billed', test: (r) => r.billedState === 'Billed' },
  { key: 'notneeded', label: 'Not needed', test: (r) => r.billedState === 'Not needed' },
  { key: 'lost', label: 'Lost', test: (r) => r.billedState === 'Lost' },
];

export const billedWord = (r: ShortageRow) => (r.billedState === 'Part billed' ? `Part billed, ${r.leftQty} left` : r.billedState || r.recoveryStatus);
export const billedTone = (r: ShortageRow): 'green' | 'red' | 'amber' | 'ink' => (r.billedState === 'Billed' ? 'green' : r.billedState === 'Not billed' || r.billedState === 'Lost' ? 'red' : r.billedState === 'Part billed' ? 'amber' : 'ink');

export function billedFrom(r: ShortageRow): string {
  const bills = (r.laterBills || []).map((b) => (b.same ? `${b.qty} now on the same bill` : `${b.qty} on ${b.no}${b.date ? `, ${ymdToDisplay(b.date)}` : ''}`)).join('; ');
  if (r.billedBy === 'Tally') return `Tally: ${bills}`;
  if (r.billedBy) return `Marked by ${r.billedBy}${r.billedBillNo ? `, bill ${r.billedBillNo}` : ''}${bills && r.billedState === 'Not billed' ? ` (Tally shows ${bills})` : ''}`;
  return '';
}
export const stockWord = (r: ShortageRow) => (r.stockNow == null ? '' : r.stockNow > 0 ? `${r.stockNow} in stock now` : 'Not in stock');
