// The voucher types found in Tally, the kind the app picked for each, and what a change does to total sales.
import { VOUCHER_CLASSES, profile } from './companyProfileCore.mjs';
import { CLASS_LABELS, guessType, round2 } from './util.mjs';
import { tallyParentOf } from './warehouseCore.mjs';
import { salesTotals } from './reports.mjs';

const keyOf = (name) => String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
const bad = (message) => Object.assign(new Error(message), { status: 400 });

function checkDraft(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw bad('Voucher types must be a list of names with a kind.');
  return Object.fromEntries(Object.entries(draft).map(([name, cls]) => {
    if (!VOUCHER_CLASSES.includes(cls)) throw bad(`"${String(cls).slice(0, 40)}" is not a kind of voucher (${String(name).slice(0, 60)}).`);
    return [keyOf(name), cls];
  }));
}

/** One row per voucher type: { key, name, parent, count, amount, guess, chosen, cls }. Types the app does not know come first. */
export function voucherTypeRows(whs, chosen = profile().voucherClasses) {
  const rows = new Map();
  const rowOf = (wh, name) => {
    const key = keyOf(name);
    if (!key) return null;
    if (!rows.has(key)) {
      const guess = guessType(name, tallyParentOf(wh.typeParent, name));
      rows.set(key, { key, name: String(name).trim(), parent: wh.typeParent.get(String(name).trim()) || '', count: 0, amount: 0, guess, chosen: chosen[key] || '', cls: chosen[key] || guess });
    }
    return rows.get(key);
  };
  for (const wh of whs) {
    for (const name of wh.typeParent.keys()) rowOf(wh, name);
    for (const v of wh.vouchers) { const r = rowOf(wh, v.type); if (r) { r.count += 1; r.amount += v.mag; } }
  }
  return [...rows.values()].map((r) => ({ ...r, amount: round2(r.amount), label: CLASS_LABELS[r.cls] || r.cls }))
    .sort((a, b) => Number(b.cls === 'OTHER' && b.count > 0) - Number(a.cls === 'OTHER' && a.count > 0) || b.count - a.count || a.name.localeCompare(b.name));
}

/** Total sales now, and with the draft choices, before anything is saved. */
export function voucherPreview(whs, draft) {
  const want = checkDraft(draft);
  const asDraft = whs.map((wh) => {
    const seen = new Map();
    const clsOf = (name) => {
      if (!seen.has(name)) seen.set(name, want[keyOf(name)] || guessType(name, tallyParentOf(wh.typeParent, name)));
      return seen.get(name);
    };
    return { ...wh, items: wh.items.map((it) => { const cls = clsOf(it.voucherType); return cls === it.cls ? it : { ...it, cls, mag: cls === 'SALES' && it.signed < 0 && it.qty < 0 ? it.signed : Math.abs(it.signed) }; }) };
  });
  const small = ({ amount, count, sales, returns }) => ({ amount, count, sales, returns });
  const now = small(salesTotals(whs, null)), next = small(salesTotals(asDraft, null));
  return { ok: true, now, next, change: round2(next.amount - now.amount) };
}
