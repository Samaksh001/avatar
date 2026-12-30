
export interface PickLine { name: string; group: string; unit: string; qty: number; rate: number; stock: number | null; note?: string }
export interface PickRate { rate: number; level: string | null; src?: string | null }

const round2 = (n: number) => Math.round(n * 100) / 100;
const cleanQty = (q: number) => (Number.isFinite(q) && q > 0 ? Math.min(Math.floor(q), 99999) : 0);

export function setLineQty(cart: PickLine[], item: Omit<PickLine, 'qty'>, qty: number): PickLine[] {
  const q = cleanQty(qty);
  const at = cart.findIndex((l) => l.name === item.name);
  if (at < 0) return q ? [...cart, { ...item, qty: q }] : cart;
  if (!q) return cart.filter((_, i) => i !== at);
  return cart.map((l, i) => (i === at ? { ...l, qty: q } : l));
}

export function setLineNote(cart: PickLine[], name: string, note: string): PickLine[] {
  return cart.map((l) => (l.name === name ? { ...l, note: note.slice(0, 200) } : l));
}

export function qtyOf(cart: PickLine[], name: string): number {
  return cart.find((l) => l.name === name)?.qty || 0;
}

export function shownRate(line: { name: string; rate: number }, retailerRates: Record<string, PickRate> | null | undefined): number {
  const own = retailerRates?.[line.name];
  return own && own.rate > 0 ? own.rate : Number(line.rate) || 0;
}

export function rateLabel(rate: number | null | undefined): string {
  const r = Number(rate);
  if (!Number.isFinite(r)) return '—';
  const whole = Math.abs(r - Math.round(r)) < 0.005;
  return `₹${r.toLocaleString('en-IN', whole ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function qtyByUnit(cart: { qty: number; unit?: string | null }[]): string {
  const by = new Map<string, number>();
  for (const l of cart) {
    const u = String(l.unit || '').trim();
    const key = !u || /^(pc|pcs|nos?|piece|pieces)$/i.test(u) ? 'pcs' : u;
    by.set(key, (by.get(key) || 0) + (Number(l.qty) || 0));
  }
  return [...by.entries()].map(([u, q]) => `${q.toLocaleString('en-IN')} ${u}`).join(' · ') || '0 pcs';
}

export function savedCartAt(raw: string | null): string | null {
  if (!raw) return null;
  try { const d = JSON.parse(raw); return typeof d?.savedAt === 'string' ? d.savedAt : null; } catch { return null; }
}

export function cartTotals(cart: PickLine[], retailerRates?: Record<string, PickRate> | null) {
  let amount = 0, qty = 0, unpriced = 0, short = 0;
  for (const l of cart) {
    const r = shownRate(l, retailerRates);
    amount += l.qty * r; qty += l.qty;
    if (!(r > 0)) unpriced++;
    if (l.stock != null && l.qty > l.stock) short++;
  }
  return { amount: round2(amount), qty, lines: cart.length, unpriced, short };
}

export function toOrderItems(cart: PickLine[], retailerRates?: Record<string, PickRate> | null) {
  return cart.filter((l) => l.qty > 0).map((l) => {
    const rate = round2(shownRate(l, retailerRates));
    return { stockItemName: l.name, displayProductName: l.name, stockGroupPath: l.group || null, quantity: l.qty, unit: l.unit || 'pc', rate, amount: round2(l.qty * rate), note: l.note?.trim() ? `Salesman note: ${l.note.trim()}` : null };
  });
}

export const pickCartKey = (userId: number | undefined, firm: string, retailer: string) =>
  `avatar-mobile-pick-cart-v1:${userId ?? 'anonymous'}:${firm}:${retailer}`;

export function parseSavedCart(raw: string | null, userId: number | undefined): PickLine[] {
  if (!raw) return [];
  try {
    const d = JSON.parse(raw);
    if (d?.ownerUserId != null && d.ownerUserId !== userId) return [];
    if (!Array.isArray(d?.lines)) return [];
    return d.lines
      .filter((l: any) => l && typeof l.name === 'string' && cleanQty(Number(l.qty)) > 0)
      .map((l: any) => ({ name: l.name, group: String(l.group || ''), unit: String(l.unit || ''), qty: cleanQty(Number(l.qty)), rate: Number(l.rate) || 0, stock: l.stock == null ? null : Number(l.stock), ...(typeof l.note === 'string' && l.note ? { note: l.note.slice(0, 200) } : {}) }));
  } catch { return []; }
}

export function serializeCart(cart: PickLine[], userId: number | undefined): string {
  return JSON.stringify({ ownerUserId: userId ?? null, lines: cart, savedAt: new Date().toISOString() });
}
