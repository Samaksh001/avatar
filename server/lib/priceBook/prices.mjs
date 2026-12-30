import { rateOf } from '../gstRate.mjs';

const r2 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

export function totalCost(p) {
  if (p.landing == null && p.fixed == null) return null;
  return (Number(p.landing) || 0) + (Number(p.fixed) || 0);
}

export function costExGst(p, gst = null) {
  const tc = totalCost(p);
  if (!(tc > 0)) return null;
  const g = 1 + rateOf(gst ?? (Number(p.gst_pct) || 0)) / 100;
  const cost = Number(p.cost) || 0;
  const keep = 1 - Math.min(Math.max(Number(p.scheme_share) || 0, 0), 30) / 100;
  const landing = Number(p.landing) || 0;
  const fixed = Number(p.fixed) || 0;
  if (cost > 0 && landing > 0 && landing / g < cost * 0.98) return landing * keep + fixed;
  if (cost > 0 && landing / g > cost * 3) return cost + fixed;
  return (landing > 0 ? landing * keep + fixed : tc) / g;
}

function roundTo(v, step) {
  if (v == null) return null;
  if (!(step > 0)) return r2(v);
  return r2(Math.round(v / step) * step);
}

export function makePricer(lists, typed) {
  const byId = new Map(lists.map((l) => [l.id, l]));
  const typedMap = new Map(typed.map((t) => [`${t.product_id}:${t.list_id}`, t.price]));
  const memo = new Map();
  function price(p, listId, depth = 0) {
    const key = `${p.id}:${listId}`;
    if (memo.has(key)) return memo.get(key);
    const l = byId.get(listId);
    let out = { price: null, typed: false };
    if (typedMap.has(key)) out = { price: typedMap.get(key), typed: true };
    else if (l && depth < 8) {
      let base = null;
      if (l.base === 'rlp') base = p.rlp;
      else if (l.base === 'landing') base = totalCost(p);
      else if (l.base === 'cost') base = p.cost;
      else if (l.base === 'list' && l.base_list_id) base = price(p, Number(l.base_list_id), depth + 1).price;
      if (base != null && l.base !== 'none') {
        const pct = l.use_product_discount ? Number(p.discount_pct ?? 39) + (Number(l.pct) || 0) : Number(l.pct) || 0;
        const v = l.op === 'plus' ? base * (1 + pct / 100) : base * (1 - pct / 100);
        out = { price: roundTo(v, Number(l.round_to)), typed: false };
      }
    }
    memo.set(key, out);
    return out;
  }
  return price;
}

export function listIncludesGst(list, lists, depth = 0) {
  if (!list) return true;
  if (list.base === 'cost') return false;
  if (list.base === 'list' && list.base_list_id && depth < 8) return listIncludesGst(lists.find((l) => l.id === Number(list.base_list_id)), lists, depth + 1);
  return true;
}

export function ruleText(l, lists) {
  if (!l || l.base === 'none') return 'Typed prices only';
  const from = l.base === 'rlp' ? 'RLP' : l.base === 'landing' ? 'total cost' : l.base === 'cost' ? 'purchase cost' : (lists.find((x) => x.id === Number(l.base_list_id))?.name || 'another list');
  const pct = Number(l.pct) || 0;
  let what;
  if (l.use_product_discount) what = `less each product’s dealer discount${pct ? ` and ${pct}% more` : ''}`;
  else if (!pct) what = 'as it is';
  else what = l.op === 'plus' ? `plus ${pct}%` : `less ${pct}%`;
  const round = Number(l.round_to) > 0 ? `, rounded to ₹${l.round_to}` : '';
  return `${from} ${what}${round}`;
}
