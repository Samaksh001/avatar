import { round2 } from '../util.mjs';

export const PRICE_ROWS_SQL = "SELECT item_name, raw_json FROM stock_items WHERE raw_json LIKE '%FULLPRICELIST%' AND is_deleted != 1";

export function parseDiscountPct(text) {
  const n = Number(String(text ?? '').replace(/[,%\s]/g, ''));
  return Number.isFinite(n) && n > 0 && n < 100 ? n : 0;
}

export function levelNetRate(listRate, discountPct) {
  const r = Number(listRate);
  if (!Number.isFinite(r) || !(r > 0)) return null;
  const d = Number(discountPct) || 0;
  return round2(d > 0 && d < 100 ? r * (1 - d / 100) : r);
}

export function rateOn(entries, day) {
  let best = null;
  for (const e of entries || []) {
    if (!e || !e.asOfDate || String(e.asOfDate) > String(day)) continue;
    if (!best || String(e.asOfDate) > String(best.asOfDate)) best = e;
  }
  return best;
}

export function keepFrom(entries, day) {
  const now = rateOn(entries, day);
  const later = (entries || []).filter((e) => e && e.asOfDate && String(e.asOfDate) > String(day));
  return now ? [now, ...later] : later;
}

export function levelsOn(byLevel, day) {
  if (!byLevel) return byLevel;
  const out = new Map();
  for (const [key, entries] of byLevel) {
    const e = rateOn(entries, day);
    if (e) out.set(key, e);
  }
  return out;
}

export function parseQty(text) {
  const n = Number(String(text ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/)?.[0]);
  return Number.isFinite(n) ? n : null;
}
export function slabsOf(list, read, parseRate) {
  const out = [];
  for (const x of (Array.isArray(list) ? list : list ? [list] : [])) {
    const listRate = parseRate(read(x?.RATE));
    if (listRate == null) continue;
    const discountPct = parseDiscountPct(read(x?.DISCOUNT));
    out.push({ from: parseQty(read(x?.STARTINGFROM)) || 0, upTo: parseQty(read(x?.ENDINGAT)), listRate, discountPct, rate: levelNetRate(listRate, discountPct) });
  }
  return out.sort((a, b) => a.from - b.from);
}
export function slabFor(entry, qty) {
  if (!entry || !Array.isArray(entry.slabs) || entry.slabs.length < 2) return entry;
  const q = Number(qty);
  if (!(q > 0)) return entry;
  const hit = entry.slabs.find((s) => q >= s.from && (s.upTo == null || q < s.upTo)) || entry.slabs[entry.slabs.length - 1];
  return { ...entry, rate: hit.rate, listRate: hit.listRate, discountPct: hit.discountPct, slab: hit };
}
