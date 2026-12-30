
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function stockShortOf(orderedQty, approvedQty, availableStock) {
  const cut = Math.max(0, Number(orderedQty) - Number(approvedQty));
  if (availableStock == null || availableStock === '' || !Number.isFinite(Number(availableStock))) return r2(cut);
  return r2(Math.min(cut, Math.max(0, Number(orderedQty) - Math.max(0, Number(availableStock)))));
}

/** The lines of an order as one short word: it changes when a product, quantity, unit or rate changes, and only then. */
export function linesKeyOf(items) {
  const text = [...(items || [])].sort((a, b) => a.id - b.id).map((it) => [it.id, it.stock_item_name, r2(it.ordered_qty), it.unit || '', r2(it.rate)].join('|')).join('\n');
  let h = 5381n;
  for (const ch of text) h = (h * 33n + BigInt(ch.codePointAt(0))) & 0xffffffffffffn;
  return h.toString(36);
}

/** True when what the approver had on his screen is not the order any more. seen = { lines, total, qty }; what is left out is not compared. */
export function changedSince(seen, order, items) {
  if (!seen || typeof seen !== 'object') return false;
  if (typeof seen.lines === 'string' && seen.lines) return seen.lines !== linesKeyOf(items);
  const off = (was, now) => was != null && was !== '' && Number.isFinite(Number(was)) && Math.abs(Number(was) - (Number(now) || 0)) > 0.005;
  return off(seen.total, order?.total_amount) || off(seen.qty, order?.total_qty);
}

const inrText = (n) => `₹${r2(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function lineChangeText(item, { name, qty, rate, newUnit }, totalBefore, totalAfter) {
  const was = item.display_product_name || item.stock_item_name;
  const unit = item.unit ? ` ${item.unit}` : '';
  const parts = [];
  const newProduct = name && name !== item.stock_item_name;
  if (newProduct) parts.push(`product ${was} → ${name}`);
  if (newUnit) parts.push(`qty ${item.ordered_qty}${unit} → ${qty} ${newUnit}`);
  else if (Number(item.ordered_qty) !== Number(qty)) parts.push(`qty ${item.ordered_qty} → ${qty}${unit}`);
  if (Number(item.rate) !== Number(rate)) parts.push(`rate ${inrText(item.rate)} → ${inrText(rate)}`);
  const total = r2(totalBefore) !== r2(totalAfter) ? `. Order ${inrText(totalBefore)} → ${inrText(totalAfter)}` : '';
  return `Line changed: ${newProduct ? '' : `${was} — `}${parts.join(', ') || 'saved again'}${total}`;
}
