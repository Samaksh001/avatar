import * as Store from './dispatchShortageStore.mjs';
import * as BillFlow from './billFlow.mjs';
import { dispatchHoldStop } from './orderHolds.mjs';

const clean = (value, max) => String(value || '').trim().slice(0, max);

export function deliveredKeys(whs) {
  const keys = [];
  for (const wh of whs || []) {
    if (!wh?.name) continue;
    for (const d of Store.listDispatches(wh.name)) if (d.status === 'Delivered') keys.push(d.order_number);
  }
  return { ok: true, keys };
}

export function markBillDelivered(whs, { key, author, role, overrideReason } = {}) {
  const k = clean(key, 200);
  if (!k) return { ok: false, error: 'Which bill? A bill key is required.' };
  const detail = BillFlow.billDetail(whs, { key: k });
  if (!detail?.ok) return detail || { ok: false, error: 'This bill is no longer in Tally.' };
  if (detail.kind !== 'bill') return { ok: false, error: 'Only a regular bill in Tally can be marked delivered.' };
  const cur = Store.getDispatch(detail.firm, k);
  if (cur?.status === 'Delivered') return { ok: true, key: k, delivered: true };
  const waiting = detail.status !== 'sent';
  const stop = waiting && dispatchHoldStop({ firm: detail.firm, orderNumber: detail.no, party: detail.party, role, author, overrideReason, action: 'send it' });
  if (stop) return stop;
  const seed = { orderVoucherNo: detail.no, retailer: detail.party, salesman: detail.salesman, totalQty: detail.qty, source: 'tally' };
  const patch = { status: 'Delivered', issue_reason: '', author };
  // It went today only if it was still waiting to go. A bill already counted as sent keeps no sent day.
  if (waiting) patch.dispatched_at = new Date().toISOString();
  if (!cur?.dispatcher) patch.dispatcher = clean(author, 160);
  const result = Store.updateDispatch(detail.firm, k, patch, seed);
  if (!result?.ok) return result || { ok: false, error: 'That did not save. Try again.' };
  Store.rememberBillMark(detail.firm, k, cur, clean(author, 160));
  return { ok: true, key: k, delivered: true };
}
