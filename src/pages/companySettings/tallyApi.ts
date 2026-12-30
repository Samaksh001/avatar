import { getToken } from '../../data/repositories/iamRepo';

export interface VoucherRow { key: string; name: string; parent: string; count: number; amount: number; guess: string; chosen: string; cls: string; label: string }
export interface TallyNames { reloading: boolean; brandItems?: { items: number; own: number }; voucherTypes: VoucherRow[]; godowns: string[]; salesLedgers: string[]; stockGroups: string[] }
interface Total { amount: number; count: number; sales: number; returns: number }
export interface Preview { now: Total; next: Total; change: number }

async function ask<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/company-profile/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken() || ''}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.ok === false) throw new Error(out.error || 'Could not reach the server. Try again.');
  return out as T;
}
export const loadTallyNames = () => ask<TallyNames>('tally-names');
export const previewVouchers = (voucherClasses: Record<string, string>) => ask<Preview>('voucher-preview', { voucherClasses });

export const CLASS_NAMES: Record<string, string> = {
  SALES: 'Sale', PURCHASE: 'Purchase', RECEIPT: 'Money received', PAYMENT: 'Money paid', CONTRA: 'Cash to bank or bank to cash', JOURNAL: 'Journal',
  CREDIT_NOTE: 'Sales return (credit note)', DEBIT_NOTE: 'Purchase return (debit note)', DELIVERY_NOTE: 'Delivery note', RECEIPT_NOTE: 'Goods received note',
  SALES_ORDER: 'Sales order', PURCHASE_ORDER: 'Purchase order', OTHER: 'Do not count it',
};
