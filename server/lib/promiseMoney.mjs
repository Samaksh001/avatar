import { round2 } from './util.mjs';
import { todayIndiaYmd } from './promiseRules.mjs';

const amountOf = (r) => Number(String(r.amount ?? '').replace(/,/g, '')) || 0;
const isBounce = (r) => /cheque\s*boun/i.test(String(r.voucher_type || ''));
const isReceipt = (r) => /receipt/i.test(String(r.voucher_type || '')) && amountOf(r) > 0;

/** The Indian day a promise was made, as yyyymmdd. */
export function promiseDay(p) {
  const at = String(p?.created_at || '');
  const made = /T/.test(at) ? new Date(at) : null;
  return made && !Number.isNaN(+made) ? todayIndiaYmd(made) : String(at || p?.promise_date || '').slice(0, 10).replace(/-/g, '');
}

/** What the books already hold as received from this shop on one day. */
export function receivedOn(rows, day) {
  let total = 0;
  for (const r of rows) if (String(r.voucher_date || '') === day) { if (isBounce(r)) total -= Math.abs(amountOf(r)); else if (isReceipt(r)) total += amountOf(r); }
  return round2(Math.max(0, total));
}

/**
 * How much of a shop's receipts counts for each of its promises: Map(promise id -> amount).
 * Only money received after the promise counts, and each rupee counts for one promise only.
 */
export function shareReceipts(rows, promises) {
  const byDay = new Map();
  for (const r of rows) if (isReceipt(r)) byDay.set(String(r.voucher_date || ''), (byDay.get(String(r.voucher_date || '')) || 0) + amountOf(r));
  const days = [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, amount]) => ({ day, amount, left: amount }));
  for (const r of rows.filter(isBounce).sort((a, b) => (String(a.voucher_date) < String(b.voucher_date) ? -1 : 1))) {
    // A returned cheque takes back the money of the same day or before it, the latest first.
    let back = Math.abs(amountOf(r));
    for (const d of [...days].reverse()) { if (!back) break; if (d.day > String(r.voucher_date || '')) continue; const t = Math.min(back, d.left); d.left -= t; d.amount -= t; back -= t; }
  }
  const done = (p) => ['Fulfilled', 'Failed'].includes(p.promise_status);
  const order = [...promises].sort((a, b) => Number(done(b)) - Number(done(a))
    || (done(a) ? 0 : String(a.promise_date || '').localeCompare(String(b.promise_date || '')))
    || String(a.created_at || '').localeCompare(String(b.created_at || '')) || Number(a.id) - Number(b.id));
  const out = new Map();
  for (const p of order) {
    const day = promiseDay(p);
    const dropped = p.promise_status === 'Cancelled' || p.approval_status === 'Rejected';
    let need = dropped ? 0 : p.promise_status === 'Failed' ? Math.min(Number(p.fulfilled_amount) || 0, Number(p.promise_amount) || 0) : Number(p.promise_amount) || 0;
    let got = 0;
    for (const d of days) {
      if (need <= 0) break;
      if (d.day < day) continue;
      const free = d.day === day && p.received_before != null ? Math.min(d.left, Math.max(0, d.amount - Number(p.received_before))) : d.left;
      const t = Math.min(need, free);
      d.left -= t; need -= t; got += t;
    }
    out.set(p.id, round2(got));
  }
  return out;
}

