import { round2 } from './util.mjs';

export const SHORTAGE_REASONS = Object.freeze([
  { code: 'stock_short', label: 'Not enough stock' },
  { code: 'damaged', label: 'Stock damaged' },
  { code: 'not_received', label: 'Item not received from company' },
  { code: 'discontinued', label: 'Item discontinued' },
  { code: 'party_reduced', label: 'Party reduced the order' },
  { code: 'entry_correction', label: 'Entry correction, not a real shortage' },
  { code: 'duplicate_line', label: 'Duplicate line removed' },
  { code: 'cancelled_item', label: 'Item cancelled' },
  { code: 'other', label: 'Other' },
]);
const REASON_CODES = new Set(SHORTAGE_REASONS.map((r) => r.code));
export const isShortageReason = (code) => REASON_CODES.has(String(code || ''));

export const NOT_A_SHORTAGE = new Set(['entry_correction', 'duplicate_line']);

function byItem(items) {
  const m = new Map();
  for (const it of items || []) {
    const name = String(it?.name ?? '').trim();
    if (!name) continue;
    const cur = m.get(name) || { name, qty: 0, amount: 0, lines: 0 };
    cur.qty += Math.abs(Number(it.qty) || 0);
    cur.amount += Number(it.amount) || 0;
    cur.lines += Number(it.lines) || 1;
    m.set(name, cur);
  }
  return m;
}

const key = (name) => String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();

export function diffBill({ originalItems, finalItems }) {
  const orig = byItem(originalItems);
  const fin = byItem(finalItems);
  const origByKey = new Map([...orig.values()].map((it) => [key(it.name), it]));
  const finByKey = new Map([...fin.values()].map((it) => [key(it.name), it]));

  const lines = [];
  for (const k of new Set([...origByKey.keys(), ...finByKey.keys()])) {
    const o = origByKey.get(k);
    const f = finByKey.get(k);
    const orderedQty = round2(o?.qty || 0);
    const dispatchedQty = round2(f?.qty || 0);
    const delta = round2(dispatchedQty - orderedQty);
    if (Math.abs(delta) < 0.001) continue; 

    const unit = orderedQty > 0 && o?.amount ? Math.abs(o.amount / orderedQty)
      : dispatchedQty > 0 && f?.amount ? Math.abs(f.amount / dispatchedQty) : 0;

    lines.push({
      itemName: (o || f).name,
      change: delta < 0 ? (dispatchedQty === 0 ? 'removed' : 'reduced') : (orderedQty === 0 ? 'added' : 'increased'),
      orderedQty,
      dispatchedQty,
      shortageQty: delta < 0 ? round2(-delta) : 0,
      extraQty: delta > 0 ? delta : 0,
      shortageValue: delta < 0 ? round2(-delta * unit) : 0,
      unitValue: round2(unit),
      orderedLines: o?.lines || 0,
      dispatchedLines: f?.lines || 0,
    });
  }
  lines.sort((a, b) => b.shortageValue - a.shortageValue || b.shortageQty - a.shortageQty);

  const short = lines.filter((l) => l.shortageQty > 0);
  return {
    lines,
    shortageLines: short,
    shortageQty: round2(short.reduce((a, l) => a + l.shortageQty, 0)),
    shortageValue: round2(short.reduce((a, l) => a + l.shortageValue, 0)),
    removedCount: lines.filter((l) => l.change === 'removed').length,
    addedCount: lines.filter((l) => l.change === 'added' || l.change === 'increased').length,
    unchanged: lines.length === 0,
  };
}

export function suggestReason(line, { holdReasonCode, creditHoldReason } = {}) {
  if (line.change === 'removed' && line.orderedLines > 1) {
    return { code: 'stock_short', confidence: 'low', why: 'Every line of this item came off the bill. Confirm whether it was out of stock or a duplicate entry.' };
  }
  if (holdReasonCode === 'stock_pending') return { code: 'stock_short', confidence: 'high', why: 'This bill was held for stock, and then went out short.' };
  if (holdReasonCode === 'party_requested') return { code: 'party_reduced', confidence: 'high', why: 'The party asked for this bill to be held, and the quantity then came down.' };
  if (holdReasonCode === 'order_incomplete') return { code: 'party_reduced', confidence: 'medium', why: 'The bill was held as an incomplete order.' };
  if (creditHoldReason) return { code: 'other', confidence: 'low', why: `The accountant held this bill: ${String(creditHoldReason).slice(0, 160)}` };
  return { code: 'stock_short', confidence: 'medium', why: 'Quantity was reduced on the way out, which is normally a stock shortage.' };
}
