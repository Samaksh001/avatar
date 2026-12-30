import * as Store from './store.mjs';
import { readBook, planRows, receiveOrders, measuredLeads, onOrderMap, firmTag, itemKey, supplierFamily as supplierFamilyOf } from './engine.mjs';
import { ownMarks, isPlanned } from './planned.mjs';
import { firmChoice, firmShort, profileVersion } from '../companyProfileCore.mjs';
import { resolveWarehouses } from '../warehouseRuntime.mjs';
import { booksFor } from '../transportExpenses.mjs';
import { ownFirmTest } from '../ownParties.mjs';
import * as Perm from '../permissions.mjs';
import * as Iam from '../iamDirectory.mjs';
import { todayIndiaYmd, normName } from '../util.mjs';
import { isCustomerParty } from '../priceBook/engine.mjs';

const by = (req) => req.user?.name || 'admin';
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const send = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) { if (!e?.status || e.status >= 500) console.error(e); res.status(e?.status && e.status < 600 ? e.status : 500).json({ ok: false, error: String(e?.message || e) }); }
};
const gate = (req, res, next) => {
  if (!req.user) return res.status(401).json({ ok: false, error: 'Please sign in again.' });
  if (req.user.role !== 'Admin' && !Perm.can(req.user, 'managePricing')) return res.status(403).json({ ok: false, error: 'Only the owner, or a login that manages pricing, can open Buying & safety stock.' });
  next();
};

export function currentBooks(user, firm = '') {
  const only = firmChoice(firm);
  let whs = resolveWarehouses('__combined__').filter((wh) => !/testing/i.test(wh.name || '') && !wh.isPeriodView);
  whs = booksFor(user, whs) || [];
  const best = new Map();
  for (const wh of whs) { const t = firmTag(wh.name); const b = best.get(t); if (!b || String(wh.voucherMaxDate || '') > String(b.voucherMaxDate || '')) best.set(t, wh); }
  return [...best.values()].filter((wh) => !only || firmTag(wh.name) === only);
}
const allowedTag = (req, tag, message) => {
  const t = firmTag(tag);
  if (!t || !currentBooks(req.user).some((wh) => firmTag(wh.name) === t)) throw err(message, 403);
  return t;
};

const bookCache = new WeakMap();
function bookOf(wh, marks = ownMarks()) {
  const stamp = `${profileVersion()}|${marks.stamp}|${todayIndiaYmd()}|${wh.lastSyncedAt || ''}|${wh.voucherMaxDate || ''}|${(wh.items || []).length}`;
  const c = bookCache.get(wh);
  if (c && c.stamp === stamp) return c.book;
  const today = todayIndiaYmd();
  const last = String(wh.voucherMaxDate || '');
  const book = readBook(wh, { asOf: last && last < today ? last : today, buyParty: supplierTest(wh), only: (r) => isPlanned(wh.firm || wh.name, r, marks) });
  bookCache.set(wh, { stamp, book });
  return book;
}

export function supplierTest(wh) {
  const isOwn = ownFirmTest();
  const sold = new Map(), bought = new Map();
  for (const it of wh.items || []) { const m = it.cls === 'SALES' ? sold : it.cls === 'PURCHASE' ? bought : null; if (m) m.set(it.party, (m.get(it.party) || 0) + Math.abs(it.mag || 0)); }
  const led = new Map(); for (const l of wh.ledgersArr || []) led.set(normName(l.name), l);
  const seen = new Map();
  return (party) => {
    if (seen.has(party)) return seen.get(party);
    const v = isOwn(party) || !isCustomerParty(party, sold.get(party) || 0, bought.get(party) || 0, led.get(normName(party)) || null);
    seen.set(party, v); return v;
  };
}

export function buildPlan(whs) {
  const marks = ownMarks();
  const books = whs.map((wh) => bookOf(wh, marks));
  const tags = books.map((b) => b.tag);
  const orders = receiveOrders(Store.listOrders({ tags }), books);
  const measured = measuredLeads(orders);
  const onOrder = onOrderMap(orders);
  const otherStock = new Map();
  for (const b of books) for (const [k, q] of b.stock) { const a = otherStock.get(k) || []; a.push({ firm: b.firm, tag: b.tag, qty: q }); otherStock.set(k, a); }
  const isOwn = ownFirmTest();
  const suppliers = Store.supplierSettings();
  const items = Store.itemSettings();
  const since = Store.alertSince();
  const rows = books.flatMap((b) => planRows(b, { suppliers, items, measuredLead: measured, onOrder, otherStock, isOwn }))
    .map((r) => ({ ...r, belowSince: since.get(`${r.tag}|${r.key}`) || null }));
  const sup = new Map();
  for (const b of books) for (const [party, g] of b.supplierGap) {
    if (!party) continue;
    const k = `${b.tag}|${party}`;
    const saved = suppliers.get(k) || {};
    sup.set(k, { tag: b.tag, firm: b.firm, supplier: party, own: isOwn(party), bills180: g.bills, lastBill: g.lastBill, usualGap: g.gap, leadDays: saved.leadDays ?? null, cycleDays: saved.cycleDays ?? null, measuredLead: measured.get(`${b.tag}|${supplierFamilyOf(party)}`) || null, items: 0, toBuy: 0, toBuyValue: 0, below: 0 });
  }
  for (const r of rows) {
    const s = sup.get(`${r.tag}|${r.supplier}`); if (!s) continue;
    s.items++; if (r.buy > 0) { s.toBuy++; s.toBuyValue += r.buyValue; } if (r.status === 'out' || r.status === 'below') s.below++;
  }
  const count = (st) => rows.filter((r) => r.status === st).length;
  return {
    ok: true,
    books: books.map((b) => ({ firm: b.firm, tag: b.tag, short: firmShort(b.tag), asOf: b.asOf, from: b.start })),
    counts: { out: count('out'), below: count('below'), ordered: count('ordered'), excess: count('excess'), ok: count('ok'), occasional: count('occasional') + count('occasional-out'), skip: count('skip'), toBuyValue: rows.reduce((a, r) => a + r.buyOutside, 0), fromOtherFirmValue: rows.reduce((a, r) => a + (r.buyValue - r.buyOutside), 0), stockDoubt: rows.filter((r) => r.stockDoubt === 'big').length },
    rows,
    orders,
    suppliers: [...sup.values()].sort((a, b) => b.toBuyValue - a.toBuyValue || b.bills180 - a.bills180),
  };
}

export function runAlerts({ day = todayIndiaYmd(), force = false } = {}) {
  if (!force && Store.alertRunDone(day)) return { ok: true, skipped: true };
  const whs = currentBooks({ role: 'Admin' });
  if (!whs.length) return { ok: true, skipped: true };
  const plan = buildPlan(whs);
  const told = [];
  for (const b of plan.books) {
    const below = plan.rows.filter((r) => r.tag === b.tag && (r.status === 'out' || r.status === 'below'));
    const { fresh, first } = Store.rollAlerts(b.tag, below.map((r) => r.key), day);
    if (!fresh.length) continue;
    const freshRows = below.filter((r) => fresh.includes(r.key)).sort((x, y) => y.perDay * (y.rate || 1) - x.perDay * (x.rate || 1));
    const names = freshRows.slice(0, 5).map((r) => `${r.name} (${r.stock <= 0 ? 'none left' : `${r.stock} left, min ${r.min}`})`).join('; ');
    Iam.notify({
      roleTarget: 'Admin', firm: b.firm,
      title: first ? `${b.short}: ${below.length} products are below minimum stock` : `${b.short}: ${fresh.length} more product${fresh.length === 1 ? '' : 's'} went below minimum stock`,
      message: `${names}${freshRows.length > 5 ? ` and ${freshRows.length - 5} more` : ''}. Open Buying & safety stock for the reorder list.`,
      module: 'Purchase', entityType: 'stock_min', entityId: `${b.tag}-${day}`, priority: 'Normal',
    });
    told.push({ tag: b.tag, fresh: fresh.length, below: below.length });
  }
  Store.markAlertRun(day);
  return { ok: true, told };
}

export function registerPurchasePlanRoutes(app) {
  app.get('/api/purchase-plan', gate, send((req) => buildPlan(currentBooks(req.user, String(req.query.firm || '')))));
  app.post('/api/purchase-plan/orders', gate, send((req) => {
    const b = req.body || {};
    const tag = allowedTag(req, b.tag, 'You cannot order for this company.');
    return Store.createOrder({ ...b, tag, orderDate: b.orderDate || todayIndiaYmd() }, { by: by(req) });
  }));
  app.post('/api/purchase-plan/orders/:id/status', gate, send((req) => {
    const allowed = currentBooks(req.user).map((wh) => firmTag(wh.name));
    const o = Store.listOrders({ tags: allowed }).find((x) => x.id === Number(req.params.id));
    if (!o) throw err('Order not found.', 404);
    return Store.setOrderStatus(o.id, String(req.body?.status || ''), { by: by(req) });
  }));
  app.post('/api/purchase-plan/supplier', gate, send((req) => {
    const tag = allowedTag(req, req.body?.tag, 'You cannot change this company.');
    return Store.saveSupplier({ ...req.body, tag }, { by: by(req) });
  }));
  app.post('/api/purchase-plan/item', gate, send((req) => {
    const tag = allowedTag(req, req.body?.tag, 'You cannot change this company.');
    return Store.saveItem({ ...req.body, tag }, { by: by(req) });
  }));
  app.get('/api/purchase-plan/item-history', gate, send((req) => {
    const k = itemKey(req.query.item);
    const out = [];
    for (const wh of currentBooks(req.user)) { const b = bookOf(wh); for (const x of b.items.get(k)?.buys || []) out.push({ firm: b.tag, ...x, ref: undefined }); }
    return { ok: true, rows: out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200) };
  }));
}

export function startPurchasePlanAlerts() {
  const tick = () => {
    try {
      const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date()));
      if (h >= 10) runAlerts();
    } catch (e) { console.error('purchase plan alerts', e?.message || e); }
  };
  setTimeout(tick, 5 * 60_000).unref?.();
  setInterval(tick, 30 * 60_000).unref?.();
}
