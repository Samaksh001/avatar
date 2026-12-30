import { normalPath } from './readAccess.mjs';

export function seesNoMoney(user) {
  return user?.role === 'Dispatcher';
}

const PATHS = ['/dispatch', '/shortages', '/sales-orders', '/orders', '/order-drafts', '/advertisement'];
const NOT_HERE = ['/dispatch/purchase-bills'];
const under = (path, base) => path === base || path.startsWith(`${base}/`);

export function hidesMoneyOn(user, path) {
  if (!seesNoMoney(user)) return false;
  const p = normalPath(path);
  return PATHS.some((b) => under(p, b)) && !NOT_HERE.some((b) => under(p, b));
}

const MONEY = /^(amount|value|total|rate|price|mrp|cost|outstanding|subtotal|gst|tax|discount)$|(Value|Amount|Rate|Price|Revenue|Outstanding|Cost|Overdue|Limit)$|_(value|amount|rate|price|revenue|outstanding|cost|overdue|limit)$/;
const KEEP = /^freight|^statusSplit$/i;

export function transportForDispatcher(user, out) {
  if (!seesNoMoney(user) || !out || typeof out !== 'object') return out;
  const row = (r) => (r ? { ...r, value: null, pct: null, pendingValue: null, doneValue: null } : r);
  if (out.row !== undefined) return { ...out, row: row(out.row) };
  if (!out.rows) return out;
  return { ...out, totals: { bills: out.totals?.bills, pending: out.totals?.pending, done: out.totals?.done, nag: out.totals?.nag, freight: out.totals?.freight }, rows: out.rows.map(row) };
}

export function withoutFigures(text) {
  return String(text ?? '').replace(/(?:₹|\brs\.?)\s*[\d,.]*\d(?:\s*(?:lakhs?|lacs?|crores?|cr|l|k)\b)?/gi, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

const TALLY_NOTE = /narration$/i;

export function withoutMoney(body) {
  if (Array.isArray(body)) return body.map(withoutMoney);
  if (!body || typeof body !== 'object' || (Object.getPrototypeOf(body) !== Object.prototype && Object.getPrototypeOf(body) !== null)) return body;
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    if (KEEP.test(k)) out[k] = v;
    else if (TALLY_NOTE.test(k)) out[k] = '';
    else if (typeof v === 'number' && MONEY.test(k)) out[k] = null;
    else if ((k === 'paymentHold' || k === 'onHold') && v?.reason) out[k] = { ...withoutMoney(v), reason: withoutFigures(v.reason) || 'Payment due' };
    else out[k] = withoutMoney(v);
  }
  return out;
}
