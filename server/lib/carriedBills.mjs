import { normName, round2 } from './util.mjs';
import { sameLedgers } from './ledgerIdentity.mjs';

const closingCache = new WeakMap(); 
export function copyClosing(view, newest) {
  const own = view?.ownBook;
  if (!own || !newest || own.historicalFacts || own.coldRecencyBefore || !own.ledgersArr || !view.ledgerEntries) return null;
  let kept = closingCache.get(view);
  if (kept) return kept;
  kept = new Map();
  const moved = sameLedgers(own, newest);
  const add = (k, amount) => kept.set(k, (kept.get(k) || 0) - amount);
  for (const l of own.ledgersArr) add(moved.get(l.norm)?.norm || l.norm, Number(l.opening) || 0);
  for (const e of view.ledgerEntries) if (e.postsToLedger) add(normName(e.ledger), Number(e.amount) || 0);
  closingCache.set(view, kept);
  return kept;
}

function onlySet(bills, target) {
  if (bills.length > 12) return null;
  let found = null;
  for (let m = 1; m < 1 << bills.length; m++) {
    let sum = 0;
    for (let i = 0; i < bills.length; i++) if (m & (1 << i)) sum += bills[i].pending;
    if (Math.abs(sum - target) > 1) continue;
    if (found) return null;
    found = bills.filter((_, i) => m & (1 << i));
  }
  return found;
}

export function notCarried({ bills, closing, opening, settledUnknown = 0 }) {
  if (closing == null || opening == null || !Number.isFinite(closing) || !Number.isFinite(opening)) return [];
  if (Math.abs(closing - opening) <= 1) return []; 
  const missing = round2(closing - opening + settledUnknown);
  if (missing <= 1) return [];
  const list = bills.filter((b) => !b.touched && b.pending > 0.005).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (list.reduce((a, b) => a + b.pending, 0) <= missing + 1) return list;
  const exact = onlySet(list, missing);
  if (exact) return exact;
  const out = []; let left = missing;
  for (const b of list) { if (left <= 1) break; out.push(b); left -= b.pending; }
  return out;
}
