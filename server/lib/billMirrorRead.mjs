import { classifyType, num, round2 } from './util.mjs';

function itemsIndex(db) {
  return groupItems(db.prepare('SELECT voucher_external_key, item_name, quantity, amount FROM voucher_items').iterate());
}
function itemsLookup(db) {
  let company = null;
  try { company = db.prepare('SELECT company_name FROM voucher_items WHERE company_name IS NOT NULL LIMIT 1').get()?.company_name ?? null; } catch { company = null; }
  if (company === null) { let all = null; return (key) => (all || (all = itemsIndex(db))).get(key) || []; }
  const stmt = db.prepare('SELECT voucher_external_key, item_name, quantity, amount FROM voucher_items WHERE company_name = ? AND voucher_external_key = ?');
  return (key) => groupItems(stmt.iterate(company, key)).get(key) || [];
}
function groupItems(rows) {
  const m = new Map();
  for (const r of rows) {
    let byName = m.get(r.voucher_external_key);
    if (!byName) { byName = new Map(); m.set(r.voucher_external_key, byName); }
    const entry = byName.get(r.item_name) || { name: r.item_name, qty: 0, amount: 0, lines: 0 };
    entry.qty += Math.abs(num(r.quantity));
    entry.amount += num(r.amount);
    entry.lines += 1;
    byName.set(r.item_name, entry);
  }
  const out = new Map();
  for (const [key, byName] of m) {
    out.set(key, [...byName.values()].map((it) => ({ ...it, qty: round2(it.qty), amount: round2(it.amount) })));
  }
  return out;
}

export function readBillsNow(db, pendingKeys) {
  const itemsOf = itemsLookup(db);
  const optional = db.prepare(`
    SELECT voucher_number, voucher_type, voucher_date, party_ledger_name, external_key, alter_id
    FROM vouchers WHERE is_optional = 'Yes' AND is_cancelled != 'Yes'
  `).all().filter((v) => classifyType(v.voucher_type) === 'SALES').map((v) => ({ ...v, items: itemsOf(v.external_key) }));
  const states = new Map();
  if (pendingKeys.length) {
    const wanted = new Set(pendingKeys);
    for (const v of db.prepare('SELECT voucher_number, voucher_date, party_ledger_name, external_key, is_optional, is_cancelled FROM vouchers').iterate()) {
      if (wanted.has(v.external_key)) states.set(v.external_key, v);
    }
    for (const v of states.values()) if (v.is_cancelled !== 'Yes' && v.is_optional !== 'Yes') v.items = itemsOf(v.external_key);
  }
  return { optional, states };
}
