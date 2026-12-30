import { topGroupOfLedger } from './accountsBooks.mjs';

export const PURCHASE_BASIS = 'Before GST, as in Profit & Loss, without bills between our own firms';

const EXPENSE_GROUPS = new Set(['Direct Expenses', 'Indirect Expenses']);
const expenses = new WeakMap();
/** One row for each time money was booked to an expense ledger, whatever the voucher. Payments to suppliers are not expenses. */
export function expenseFacts(wh) {
  const hit = expenses.get(wh);
  if (hit && hit.of === wh.ledgerEntries) return hit;
  const vouchers = [];
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !e.ledger || !EXPENSE_GROUPS.has(topGroupOfLedger(wh, e.ledger))) continue;
    const v = wh.voucherById?.get(e.voucherId);
    if (v) vouchers.push({ id: v.id, no: v.no, type: v.type, cls: 'PAYMENT', clsLabel: v.clsLabel, date: v.date, party: e.ledger, mag: -(Number(e.amount) || 0), narration: v.narration, firm: v.firm });
  }
  const out = { of: wh.ledgerEntries, vouchers, items: [] };
  expenses.set(wh, out);
  return out;
}
/** The rows a report reads: `purchase` before GST, `expense` from the expense ledgers, or the books as they are. */
export const factsOf = (wh, kind) => (kind === 'purchase' ? purchaseFacts(wh) : kind === 'expense' ? expenseFacts(wh) : wh);

const kept = new WeakMap();
/**
 * Purchase bills and their item lines valued before GST: what each bill put in the purchase ledgers.
 * The item lines of a bill always add up to the bill, so a report by supplier and one by item agree.
 */
export function purchaseFacts(wh) {
  const hit = kept.get(wh);
  if (hit && hit.of === wh.vouchers) return hit;
  const inLedgers = new Map();
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !e.ledger || wh.voucherById?.get(e.voucherId)?.cls !== 'PURCHASE') continue;
    if (topGroupOfLedger(wh, e.ledger) !== 'Purchase Accounts') continue;
    inLedgers.set(e.voucherId, (inLedgers.get(e.voucherId) || 0) - (Number(e.amount) || 0));
  }
  const lines = new Map();
  const mine = (wh.items || []).filter((i) => i.cls === 'PURCHASE');
  for (const i of mine) lines.set(i.voucherId, (lines.get(i.voucherId) || 0) + (Number(i.mag) || 0));
  // A bill booked straight to an expense or asset ledger has no purchase ledger: use its item lines, then its full value.
  const valueOf = (v) => inLedgers.get(v.id) || lines.get(v.id) || v.mag;
  const vouchers = (wh.vouchers || []).filter((v) => v.cls === 'PURCHASE').map((v) => ({ ...v, mag: valueOf(v) }));
  const byId = new Map(vouchers.map((v) => [v.id, v.mag]));
  const items = mine.map((i) => ({ ...i, mag: lines.get(i.voucherId) ? ((Number(i.mag) || 0) * (byId.get(i.voucherId) ?? lines.get(i.voucherId))) / lines.get(i.voucherId) : 0 }));
  const out = { of: wh.vouchers, vouchers, items, byId };
  kept.set(wh, out);
  return out;
}

/** The same books, with purchases valued before GST, for code that reads wh.items and wh.vouchers itself. */
export const booksBeforeGst = (whs) => whs.map((wh) => { const f = purchaseFacts(wh); return Object.create(wh, { items: { value: f.items }, vouchers: { value: f.vouchers } }); });
