export type PurchaseHints = { payerOf: Record<string, string>; nextPurNo: string; transporters: string[] };
export type PurchaseFill = { receivedDate: string; purNo: string; transporter: string; lr: string; vehicle: string; nag: string; payer: string; freight: string; note: string };

/** Letters and digits of every language, the same rule as the server. */
export const fillKey = (s: string) => String(s || '').normalize('NFC').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** "12,500" and "₹ 12500" are 12500. */
export const rupees = (s: string | number | null | undefined) => Number(String(s ?? '').replace(/[,\s₹]/g, '')) || 0;
export const usualPayer = (transporter: string, hints?: PurchaseHints | null) => {
  const k = fillKey(transporter);
  return k ? hints?.payerOf?.[k] || 'party' : '';
};
export const PURCHASE_STATUS: { key: string; label: string }[] = [{ key: 'party', label: 'Paid' }, { key: 'we', label: 'To pay (we pay)' }, { key: 'own', label: 'Own vehicle' }];

const isoOf = (ymd?: string | null) => (ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : '');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function startFill(row: Record<string, any>, hints?: PurchaseHints | null): PurchaseFill {
  const started = !!(row.transporter || row.payer || row.nag || row.lr || row.receivedDate);
  return {
    receivedDate: isoOf(row.receivedDate) || (started ? isoOf(row.date) : todayIso()), purNo: row.purNo || (started ? '' : hints?.nextPurNo || ''),
    transporter: row.transporter || '', lr: row.lr || '', vehicle: row.vehicle || '', nag: row.nag ? String(row.nag) : '',
    payer: row.payer || usualPayer(row.transporter || '', hints), freight: row.freight ? String(row.freight) : '', note: row.note || '',
  };
}
export function changeFill(f: PurchaseFill, p: Partial<PurchaseFill>, hints?: PurchaseHints | null): PurchaseFill {
  const next = { ...f, ...p };
  if (p.transporter !== undefined && p.payer === undefined && (!f.payer || f.payer === usualPayer(f.transporter, hints))) next.payer = usualPayer(p.transporter, hints);
  if (p.freight && rupees(p.freight) > 0 && next.payer !== 'own') next.payer = 'we';
  if (next.payer === 'party') next.freight = '';
  return next;
}
export const fillBody = (f: PurchaseFill, shared: string[]) => ({ ...f, receivedDate: f.receivedDate.replace(/-/g, ''), shared });
export const sameBiltyBills = <R extends Record<string, any>>(row: R, rows: R[]): R[] =>
  rows.filter((r) => r.key !== row.key && r.firm === row.firm && (r.sharedWith === row.key || (r.party === row.party && !r.sharedWith && !r.transporter && !r.nag && !r.lr && !r.payer)))
    .sort((a, b) => Number(b.sharedWith === row.key) - Number(a.sharedWith === row.key) || String(b.date).localeCompare(String(a.date)));
