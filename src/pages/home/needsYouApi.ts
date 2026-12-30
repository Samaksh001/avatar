import { getToken } from '../../data/repositories/iamRepo';
import type { OutstandingRiskRow } from '../../types/creditControl';


export type NeedsShop = OutstandingRiskRow & { daysOld: number | null };
export type NeedsBucketShop = NeedsShop & { bucketAmount: number };
export interface NeedsPromise {
  id: number; firm: string; retailer: string; salesman: string;
  promiseAmount: number; promiseDate: string; liveStatus: string; daysLate: number;
  relatedOrder: string; receiptSince: number;
  mobile: string; group: string; outstanding: number; overdue: number;
}
export interface NeedsHold {
  id: number; firm: string; retailer: string; salesman: string;
  orderRef: string; reason: string; heldAt: string; daysHeld: number | null;
  mobile: string; group: string; outstanding: number; overdue: number;
}
export interface NeedsOrder {
  firm: string; orderNumber: string; orderVoucherNo: string; orderDate: string;
  retailer: string; salesman: string; status: string; issueReason: string; itemCount: number;
  daysWaiting: number | null; mobile: string; outstanding: number; overdue: number;
}
export interface NeedsYouData {
  asOf: string;
  overdue: { count: number; amount: number; rows: NeedsShop[] };
  latePromises: { count: number; amount: number; rows: NeedsPromise[] };
  promisesToday?: { count: number; amount: number; rows: NeedsPromise[] };
  holds: { count: number; rows: NeedsHold[] };
  deliveryIssues: { count: number; rows: NeedsOrder[] };
  packing: { count: number; rows: NeedsOrder[] };
  ageing: Record<string, { count: number; rows: NeedsBucketShop[] }>;
}

export async function loadNeedsYou(firm: string): Promise<NeedsYouData> {
  const token = getToken();
  const res = await fetch(`/api/home/needs-you?firm=${encodeURIComponent(firm)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export function asRiskRow(x: { firm: string; retailer: string; salesman?: string; mobile?: string; group?: string; outstanding?: number; overdue?: number }): OutstandingRiskRow {
  return {
    retailer: x.retailer, firm: x.firm, salesman: x.salesman || '', mobile: x.mobile || '', group: x.group || '',
    outstanding: Number(x.outstanding) || 0, overdue: Number(x.overdue) || 0,
    oldestBillDate: '', avgDelayDays: 0, buckets: null, openPromises: 0, brokenPromises: 0, activeHolds: 0, suggestedAction: '',
  };
}

export const daysText = (n: number | null | undefined) => (n == null ? '' : n <= 0 ? 'today' : n === 1 ? '1 day' : `${n} days`);
