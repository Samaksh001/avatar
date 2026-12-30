import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';
import { addDays, itemKey } from './engine.mjs';
import { todayIndiaYmd } from '../util.mjs';

function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS pp_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag TEXT NOT NULL,
      supplier TEXT NOT NULL,
      order_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      note TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pp_order_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      item TEXT NOT NULL,
      item_key TEXT NOT NULL,
      qty REAL NOT NULL,
      rate REAL NOT NULL DEFAULT 0,
      unit TEXT);
    CREATE INDEX IF NOT EXISTS pp_order_lines_order ON pp_order_lines(order_id);
    CREATE TABLE IF NOT EXISTS pp_suppliers (
      tag TEXT NOT NULL,
      supplier TEXT NOT NULL,
      lead_days REAL,
      cycle_days REAL,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tag, supplier));
    CREATE TABLE IF NOT EXISTS pp_items (
      tag TEXT NOT NULL,
      item_key TEXT NOT NULL,
      item TEXT NOT NULL,
      min_qty REAL,
      skip INTEGER NOT NULL DEFAULT 0,
      supplier TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tag, item_key));
    CREATE TABLE IF NOT EXISTS pp_alerts (
      tag TEXT NOT NULL,
      item_key TEXT NOT NULL,
      since TEXT NOT NULL,
      PRIMARY KEY (tag, item_key));
    CREATE TABLE IF NOT EXISTS pp_alert_runs (
      day TEXT PRIMARY KEY,
      at TEXT NOT NULL);`);
}
function db() { const d = openMetaDb(); ensureSchemaOnce(d, ensureSchema); return d; }
const now = () => new Date().toISOString();
const err = (message, status = 400) => Object.assign(new Error(message), { status });
// The routes check that the login may use this company; here it only must not be empty.
const okTag = (t) => { if (typeof t !== 'string' || !t.trim()) throw err('Choose the company.'); return t; };
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const realYmd = (v) => { const s = String(v || ''); if (!/^\d{8}$/.test(s)) return false; const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))); return d.toISOString().slice(0, 10).replace(/-/g, '') === s; };
const MAX_QTY = 1e7, MAX_RATE = 1e7;
// Things sold by weight or length can be ordered in parts; pieces cannot.
const PARTS = /^(kgs?|kilo.*|g|gm|gms|gram.*|qtls?|quintals?|tonn?e?s?|mts?|mtrs?|m|met(er|re)s?|ft|feet|foot|inch(es)?|cm|mm|yds?|yards?|sq.*|cft|ltrs?|lit(er|re)s?|l|ml)\.?$/i;
export const partsAllowed = (unit) => PARTS.test(String(unit || '').trim());
const numOrNull = (v) => (v === '' || v == null ? null : Number.isFinite(+v) && +v >= 0 ? +v : NaN);

export function supplierSettings() {
  return new Map(db().prepare('SELECT * FROM pp_suppliers').all().map((r) => [`${r.tag}|${r.supplier}`, { leadDays: r.lead_days, cycleDays: r.cycle_days, by: r.updated_by, at: r.updated_at }]));
}
export function saveSupplier({ tag, supplier, leadDays, cycleDays }, { by } = {}) {
  okTag(tag);
  const s = clean(supplier); if (!s) throw err('Choose the supplier.');
  const lead = numOrNull(leadDays), cycle = numOrNull(cycleDays);
  if (Number.isNaN(lead) || (lead != null && lead > 120)) throw err('Delivery days must be 0 to 120.');
  if (Number.isNaN(cycle) || (cycle != null && (cycle < 1 || cycle > 120))) throw err('Days between orders must be 1 to 120.');
  if (lead == null && cycle == null) { db().prepare('DELETE FROM pp_suppliers WHERE tag=? AND supplier=?').run(tag, s); return { ok: true, cleared: true }; }
  db().prepare(`INSERT INTO pp_suppliers (tag, supplier, lead_days, cycle_days, updated_by, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(tag, supplier) DO UPDATE SET lead_days=excluded.lead_days, cycle_days=excluded.cycle_days, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(tag, s, lead, cycle, by || null, now());
  return { ok: true };
}
export function itemSettings() {
  return new Map(db().prepare('SELECT * FROM pp_items').all().map((r) => [`${r.tag}|${r.item_key}`, { item: r.item, minQty: r.min_qty, skip: !!r.skip, supplier: r.supplier || null, by: r.updated_by, at: r.updated_at }]));
}
export function saveItem({ tag, item, ...given }, { by } = {}) {
  okTag(tag);
  const name = clean(item, 300); if (!name) throw err('Choose the product.');
  // Only what was sent is changed; a field left out keeps its saved value.
  const old = itemSettings().get(`${tag}|${itemKey(name)}`) || {};
  const { minQty, skip, supplier } = { minQty: old.minQty ?? null, skip: !!old.skip, supplier: old.supplier ?? null, ...given };
  const min = numOrNull(minQty);
  if (Number.isNaN(min) || min > MAX_QTY) throw err('Minimum must be a number, 0 or more.');
  const sup = clean(supplier) || null;
  if (min == null && !skip && !sup) { db().prepare('DELETE FROM pp_items WHERE tag=? AND item_key=?').run(tag, itemKey(name)); return { ok: true, cleared: true }; }
  db().prepare(`INSERT INTO pp_items (tag, item_key, item, min_qty, skip, supplier, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(tag, item_key) DO UPDATE SET item=excluded.item, min_qty=excluded.min_qty, skip=excluded.skip, supplier=excluded.supplier, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(tag, itemKey(name), name, min, skip ? 1 : 0, sup, by || null, now());
  return { ok: true };
}

export function listOrders({ tags = null } = {}) {
  const orders = db().prepare('SELECT * FROM pp_orders ORDER BY order_date DESC, id DESC').all().filter((o) => !tags || tags.includes(o.tag));
  if (!orders.length) return [];
  const lines = db().prepare(`SELECT * FROM pp_order_lines WHERE order_id IN (${orders.map(() => '?').join(',')}) ORDER BY id`).all(...orders.map((o) => o.id));
  const by = new Map(); for (const l of lines) { const a = by.get(l.order_id) || []; a.push({ id: l.id, key: l.item_key, name: l.item, qty: l.qty, rate: l.rate, unit: l.unit || '' }); by.set(l.order_id, a); }
  return orders.map((o) => ({ id: o.id, tag: o.tag, supplier: o.supplier, orderDate: o.order_date, status: o.status, note: o.note || '', createdBy: o.created_by, createdAt: o.created_at, updatedBy: o.updated_by, updatedAt: o.updated_at, lines: by.get(o.id) || [] }));
}
export function createOrder({ tag, supplier, orderDate, note, lines }, { by } = {}) {
  okTag(tag);
  const s = clean(supplier); if (!s) throw err('Choose the supplier.');
  if (!realYmd(orderDate)) throw err('The order date is not a real date.');
  const today = todayIndiaYmd();
  if (orderDate > today) throw err('The order date is after today.');
  if (orderDate < addDays(today, -366)) throw err('The order date is more than a year old.');
  const good = (Array.isArray(lines) ? lines : []).map((l) => ({ item: clean(l?.item ?? l?.name, 300), qty: Number(l?.qty), rate: l?.rate == null || l.rate === '' ? 0 : Number(l.rate), unit: clean(l?.unit, 20) }))
    .filter((l) => l.item && l.qty !== 0);
  for (const l of good) {
    if (!Number.isFinite(l.qty) || l.qty < 0 || l.qty > MAX_QTY) throw err(`The quantity of "${l.item}" must be more than 0 and at most 1 crore.`);
    if (!Number.isInteger(l.qty) && !partsAllowed(l.unit)) throw err(`"${l.item}" is counted in whole pieces. Type a whole number.`);
    if (!Number.isFinite(l.rate) || l.rate < 0 || l.rate > MAX_RATE) throw err(`The rate of "${l.item}" must be 0 or more.`);
  }
  if (!good.length) throw err('Add at least one product with a quantity.');
  if (good.length > 300) throw err('At most 300 products on one order.');
  const d = db();
  const at = now();
  const id = d.transaction(() => {
    const r = d.prepare('INSERT INTO pp_orders (tag, supplier, order_date, status, note, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(tag, s, orderDate, 'open', clean(note, 500), by || null, at, by || null, at);
    const ins = d.prepare('INSERT INTO pp_order_lines (order_id, item, item_key, qty, rate, unit) VALUES (?,?,?,?,?,?)');
    for (const l of good) ins.run(r.lastInsertRowid, l.item, itemKey(l.item), l.qty, Math.max(0, l.rate), l.unit || null);
    return Number(r.lastInsertRowid);
  })();
  return { ok: true, id };
}
export function setOrderStatus(id, status, { by } = {}) {
  if (!['open', 'closed', 'cancelled'].includes(status)) throw err('Unknown status.');
  const r = db().prepare('UPDATE pp_orders SET status=?, updated_by=?, updated_at=? WHERE id=?').run(status, by || null, now(), Number(id));
  if (!r.changes) throw err('Order not found.', 404);
  return { ok: true };
}

export function rollAlerts(tag, belowKeys, day) {
  const d = db();
  const was = new Set(d.prepare('SELECT item_key FROM pp_alerts WHERE tag=?').all(tag).map((r) => r.item_key));
  const nowSet = new Set(belowKeys);
  const fresh = [...nowSet].filter((k) => !was.has(k));
  d.transaction(() => {
    const del = d.prepare('DELETE FROM pp_alerts WHERE tag=? AND item_key=?');
    for (const k of was) if (!nowSet.has(k)) del.run(tag, k);
    const ins = d.prepare('INSERT OR IGNORE INTO pp_alerts (tag, item_key, since) VALUES (?,?,?)');
    for (const k of fresh) ins.run(tag, k, day);
  })();
  return { fresh, first: was.size === 0 };
}
export function alertRunDone(day) { return !!db().prepare('SELECT 1 FROM pp_alert_runs WHERE day=?').get(day); }
export function markAlertRun(day) { db().prepare('INSERT OR REPLACE INTO pp_alert_runs (day, at) VALUES (?,?)').run(day, now()); }
export function alertSince() { return new Map(db().prepare('SELECT tag, item_key, since FROM pp_alerts').all().map((r) => [`${r.tag}|${r.item_key}`, r.since])); }
