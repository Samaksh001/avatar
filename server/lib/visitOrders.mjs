import { normName } from './util.mjs';

/** A visit is productive when an order of that shop, made by the same man, is in the app: his "yes, order taken" alone is not enough. */
const EARLY_MS = 5 * 60_000;   // posted just before he pressed Start visit
const LATE_MS = 30 * 60_000;   // posted just after he left the shop
const TYPED_MS = 24 * 3600_000; // an order typed by its number: from the day before the visit at the earliest
const mayBeMissing = (run, none) => { try { return run(); } catch (e) { if (/no such (table|column)/i.test(String(e?.message))) return none; throw e; } };
const same = (a, b) => !!normName(a) && normName(a) === normName(b);
const within = (visit, at) => {
  const t = Date.parse(at), from = Date.parse(visit.time_in || ''), to = Date.parse(visit.time_out || '');
  return [t, from, to].every(Number.isFinite) && t >= from - EARLY_MS && t <= to + LATE_MS;
};

/** The order of one ended visit, or null. A typed order number counts when it is a fresh order of that shop. */
export function orderOfVisit(db, visit, typedRef) {
  const ref = String(typedRef || '').trim().toUpperCase();
  const from = Date.parse(visit.time_in || ''), to = Date.parse(visit.time_out || '');
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  const rows = mayBeMissing(() => db.prepare(`SELECT id, order_number, retailer_ledger_name, created_by, status, COALESCE(taken_at, created_at) AS at FROM orders
    WHERE (COALESCE(taken_at, created_at) >= ? AND COALESCE(taken_at, created_at) <= ?) OR order_number = ? ORDER BY id`)
    .all(new Date(from - EARLY_MS).toISOString(), new Date(to + LATE_MS).toISOString(), ref), [])
    .filter((o) => o.status !== 'Cancelled' && same(o.retailer_ledger_name, visit.retailer_ledger_name));
  const counted = new Set(mayBeMissing(() => db.prepare('SELECT order_ref FROM retailer_visits WHERE order_created = 1 AND order_ref IS NOT NULL AND time_out >= ? AND id <> ?')
    .all(new Date(from - 36 * 3600_000).toISOString(), Number(visit.id) || 0), []).map((v) => v.order_ref));
  // A number he types may be an order the office wrote for that shop, but of that day and not one that another visit already has.
  const typed = ref && rows.find((o) => o.order_number === ref && !counted.has(ref) && Date.parse(o.at) >= from - TYPED_MS && Date.parse(o.at) <= to + LATE_MS);
  if (typed) return typed;
  const his = rows.filter((o) => same(o.created_by, visit.user_name) && within(visit, o.at) && !counted.has(o.order_number)); // one order makes one visit productive
  return his.find((o) => Date.parse(o.at) >= from) || his[0] || null;
}

/** An order that came in after the visit was ended (late signal, or posted from the road) is put on that visit. */
export function putOrderOnVisit(db, { shop, by, at, orderNumber }) {
  if (!Number.isFinite(Date.parse(at || ''))) return null;
  const since = new Date(Date.parse(at) - 36 * 3600_000).toISOString();
  // He is in this shop now: the order belongs to the visit that is still running, and is counted when he ends it.
  const inside = mayBeMissing(() => db.prepare('SELECT * FROM retailer_visits WHERE time_out IS NULL AND time_in >= ? AND time_in <= ?').all(since, at), [])
    .some((v) => same(v.user_name, by) && same(v.retailer_ledger_name, shop));
  if (inside) return null;
  const visit = mayBeMissing(() => db.prepare('SELECT * FROM retailer_visits WHERE time_out IS NOT NULL AND time_out >= ? AND time_in <= ? AND IFNULL(order_created, 0) = 0 ORDER BY id DESC')
    .all(new Date(Date.parse(at) - LATE_MS).toISOString(), new Date(Date.parse(at) + EARLY_MS).toISOString()), [])
    .find((v) => v.time_in >= since && same(v.user_name, by) && same(v.retailer_ledger_name, shop) && within(v, at));
  if (!visit) return null;
  db.prepare('UPDATE retailer_visits SET order_created = 1, order_ref = ?, no_order_reason = NULL, updated_at = ? WHERE id = ?').run(orderNumber || null, new Date().toISOString(), visit.id);
  return visit.id;
}
