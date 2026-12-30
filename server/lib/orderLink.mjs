import { resolveWarehouses } from './warehouseRuntime.mjs';
import { profileVersion } from './companyProfileCore.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import { catalogRows } from './orderCatalog.mjs';
import * as Orders from './orderManagement.mjs';
import { getActivePriceForItem } from './pricing/activePriceLookup.mjs';
import { getRetailerItemPrice } from './pricing/retailerPricingCore.mjs';
import { normName, round2 } from './util.mjs';
import { unitFamily } from './orderUnits.mjs';

const BY_MEASURE = new Set(['metre', 'kg', 'dozen', 'gross']);
/** Goods counted in pieces, boxes or sets are ordered in whole numbers. Metres, kilos and units we do not know may be part. */
export const wholeOnly = (unit) => { const f = unitFamily(unit || 'pcs'); return !!f && !BY_MEASURE.has(f); };

export const MAX_LINES = 150;
export const MAX_QTY = 100000;
export const MAX_ORDERS_PER_DAY = 20;
const AUTHOR = 'Retailer (order page)';
const UNBRANDED = 'OTHER / UNBRANDED'; 

function istYmd(now = new Date()) {
  return new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10).replaceAll('-', '');
}
function addDaysYmd(ymd, days) {
  const d = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)) + days));
  return d.toISOString().slice(0, 10).replaceAll('-', '');
}

export const LINK_NOT_READY = 'The product list is not ready yet. Please try again in a minute.';
const LINK_NOT_VALID = 'This order link is not valid any more. Ask Avatar on WhatsApp for a new one.';
function warehouseOf(firm) {
  try { return { wh: resolveWarehouses(firm)[0] || null, loading: false }; } catch (e) { return { wh: null, loading: e?.code === 'BOOKS_LOADING' }; }
}
function retailerOf(wh, ledger) {
  return wh?.ledgerByName?.get(normName(ledger)) || null;
}

const CLOSED = /\(\s*closed\s*\)|\bclosed\b/i;

const saleLines = new WeakMap(); 
function saleLinesOf(wh, name) {
  const items = wh.items || [];
  let kept = saleLines.get(items);
  if (!kept || kept.size !== items.length) {
    const byShop = new Map();
    for (const it of items) {
      if (it.cls !== 'SALES') continue;
      const key = normName(it.party);
      const list = byShop.get(key);
      if (list) list.push(it); else byShop.set(key, [it]);
    }
    kept = { size: items.length, byShop };
    saleLines.set(items, kept);
  }
  return kept.byShop.get(normName(name)) || [];
}

const lists = new WeakMap(); 
export function catalogueFor({ firm, ledger, now = new Date() }) {
  const { wh, loading } = warehouseOf(firm);
  const shop = retailerOf(wh, ledger);
  if (loading) return { ok: false, loading: true, error: LINK_NOT_READY };
  if (!wh || !shop) return { ok: false, error: LINK_NOT_VALID };
  const since = addDaysYmd(istYmd(now), -548);
  const kept = lists.get(wh);
  const was = kept?.version === profileVersion() ? kept : null; // the own brand may have changed
  const items = was?.since === since ? was.items : catalogRows(firm)
    .filter((r) => !CLOSED.test(r.name) && ((r.lastSaleDate && r.lastSaleDate >= since) || Number(r.closingQty) > 0))
    .sort((a, b) => b.soldQty - a.soldQty)
    .map((r) => ({ n: r.name, b: r.brand, c: r.category, k: r.sub, u: r.unit || 'PCS', o: r.own ? 1 : 0 }));
  const listed = was?.since === since ? was.listed : new Set(items.map((i) => normName(i.n)));
  if (was?.since !== since) lists.set(wh, { since, version: profileVersion(), items, listed });

  const yearAgo = addDaysYmd(istYmd(now), -365);
  const mine = new Map();
  for (const it of saleLinesOf(wh, shop.name)) {
    if (it.date < yearAgo) continue;
    const key = normName(it.name);
    if (!listed.has(key)) continue;
    const seen = mine.get(key) || { n: it.name, bills: 0, last: '', q: 0 };
    seen.bills += 1;
    if (it.date >= seen.last) { seen.last = it.date; seen.q = Math.abs(Number(it.qty) || 0); }
    mine.set(key, seen);
  }
  const usual = [...mine.values()].sort((a, b) => b.bills - a.bills || b.last.localeCompare(a.last)).slice(0, 40)
    .map((u) => ({ n: u.n, q: round2(u.q) }));

  const brandCount = new Map();
  for (const i of items) brandCount.set(i.b, (brandCount.get(i.b) || 0) + 1);
  const brands = [...brandCount.entries()].sort((a, b) => (a[0] === UNBRANDED) - (b[0] === UNBRANDED) || b[1] - a[1]).map(([b]) => b);
  return { ok: true, shop: shop.name, company: wh.name, items, usual, brands };
}

function linkOrdersDb() {
  const db = openMetaDb();
  db.exec(`CREATE TABLE IF NOT EXISTS retailer_link_orders (
    request_id TEXT PRIMARY KEY,
    firm TEXT NOT NULL,
    ledger TEXT NOT NULL,
    order_id INTEGER,
    order_number TEXT,
    order_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  if (!db.prepare('PRAGMA table_info(retailer_link_orders)').all().some((c) => c.name === 'items_key')) db.exec('ALTER TABLE retailer_link_orders ADD COLUMN items_key TEXT');
  return db;
}

function rateFor(firm, retailerLedgerName, itemName) {
  let priced = null;
  try { priced = getRetailerItemPrice({ firm, retailerLedgerName, itemName }); } catch { priced = null; }
  if (priced?.ok && priced.rate > 0) return round2(Number(priced.rate));
  return round2(Number(getActivePriceForItem(itemName)?.sellingPrice) || 0);
}

export function retailerRate(firm, retailerLedgerName, itemName) { return rateFor(firm, retailerLedgerName, itemName); }

const itemsKey = (items) => {
  const m = new Map();
  for (const it of Array.isArray(items) ? items : []) m.set(normName(it?.name), round2((m.get(normName(it?.name)) || 0) + (Number(it?.qty) || 0)));
  return JSON.stringify([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
};

/** The order this request already made, if it was sent before. */
export const sentOrder = (requestId) => linkOrdersDb().prepare('SELECT order_number FROM retailer_link_orders WHERE request_id = ?').get(requestId)?.order_number || null;

export function placeOrder({ firm, ledger, requestId, items, note, matchedRate = null, now = new Date() }) {
  const { wh, loading } = warehouseOf(firm);
  const shop = retailerOf(wh, ledger);
  if (loading) return { ok: false, loading: true, error: 'The order could not be sent just now. Please send it again in a minute.' };
  if (!wh || !shop) return { ok: false, error: LINK_NOT_VALID };
  const id = String(requestId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return { ok: false, error: 'Please refresh the page and send the order again.' };
  const db = linkOrdersDb();
  const done = db.prepare('SELECT order_number, items_key FROM retailer_link_orders WHERE request_id = ?').get(id);
  if (done?.items_key && done.items_key !== itemsKey(items)) {
    return { ok: false, earlierOrder: done.order_number, error: `Order ${done.order_number} already reached Avatar with your list before this change. To change that order, tell Avatar. Press Send again only if you want this list as one more order.` };
  }
  if (done) return { ok: true, orderNumber: done.order_number, repeated: true };

  if (!Array.isArray(items) || !items.length) return { ok: false, error: 'Add at least one item.' };
  if (items.length > MAX_LINES) return { ok: false, error: `An order can have up to ${MAX_LINES} items.` };
  const byName = new Map();
  for (const row of catalogRows(firm)) byName.set(normName(row.name), row);
  const lines = new Map();
  for (const it of items) {
    const row = byName.get(normName(it?.name));
    const qty = Number(it?.qty);
    if (!row) return { ok: false, error: `"${String(it?.name || '').slice(0, 80)}" is not on the list any more. Remove it and send again.` };
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_QTY) return { ok: false, error: `Check the quantity for ${row.name}.` };
    if (!Number.isInteger(qty) && wholeOnly(row.unit)) return { ok: false, error: `Write a whole number for ${row.name} (${row.unit || 'PCS'}).` };
    const seen = lines.get(row.name);
    lines.set(row.name, { row, qty: round2((seen?.qty || 0) + qty) });
  }

  const today = istYmd(now);
  const todays = db.prepare('SELECT COUNT(*) n FROM retailer_link_orders WHERE firm = ? AND ledger = ? AND order_date = ?').get(firm, shop.name, today).n;
  if (todays >= MAX_ORDERS_PER_DAY) return { ok: false, error: 'Many orders were sent from this link today. Please message Avatar on WhatsApp.' };

  const raw = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const fromApp = /^Retailer app \([^)]*\):?\s*/i.exec(raw);
  const said = fromApp ? raw.slice(fromApp[0].length) : raw;
  const via = fromApp ? 'Sent by the shop from its app.' : 'Sent by the retailer from the order page.';
  const orderItems = [...lines.values()].map(({ row, qty }, index) => {
    const matched = matchedRate ? matchedRate(row.name) : null;
    const rate = round2(matched?.rate > 0 ? matched.rate : rateFor(firm, shop.name, row.name));
    const notes = [];
    if (index === 0) notes.push(said ? `${via} Their note: ${said}` : via);
    if (matched?.rate > 0) notes.push(matched.note);
    if (!(rate > 0)) notes.push('No price found for this shop; set the rate before approving.');
    return {
      stockItemName: row.name, displayProductName: row.name, quantity: qty, unit: row.unit || null,
      rate, amount: round2(qty * rate), note: notes.join(' ') || null,
    };
  });
  const created = Orders.createOrder({ firm, retailerLedgerName: shop.name, orderDate: today, items: orderItems, createdBy: AUTHOR, role: 'Retailer', salesman: shop.salesmen && shop.salesmen !== '(Ungrouped)' ? shop.salesmen : null });
  if (!created.ok) return { ok: false, error: created.error || 'The order could not be saved. Please try again.' };
  const submitted = Orders.submitOrder(created.id, { author: AUTHOR, role: 'Retailer' });
  db.prepare('INSERT INTO retailer_link_orders (request_id, firm, ledger, order_id, order_number, order_date, created_at, items_key) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, firm, shop.name, created.id, created.orderNumber, today, now.toISOString(), itemsKey(items));
  return { ok: true, orderNumber: created.orderNumber, lines: orderItems.length, submitted: submitted?.ok !== false };
}
