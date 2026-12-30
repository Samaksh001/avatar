import { brandItems, brandKeysOf, brandLines, isCompanySalesman, isOwnLine } from './brandAccess.mjs';
import { normName, round2 } from './util.mjs';

const fail = (status, message) => Object.assign(new Error(message), { status });
const sign = (it) => (it.cls === 'CREDIT_NOTE' ? -1 : 1);
const worth = (it) => Number(it.amountGross ?? it.mag) || 0;
const pieces = (it) => { const q = Number(it.qty) || 0; return it.cls === 'CREDIT_NOTE' ? Math.abs(q) : q; };
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
const ymd = (v, or) => (v === undefined || v === '' ? or : /^\d{8}$/.test(String(v)) ? String(v) : (() => { throw fail(400, 'Wrong date'); })());
const companyOf = (wh) => wh.periodOf || wh.name;

export function brandApi(deps) {
  const scope = (req) => {
    if (!isCompanySalesman(req.user)) throw fail(403, 'Only a company salesman login uses this page.');
    const keys = brandKeysOf(req.user);
    return { user: req.user, keys, books: keys.size ? deps.books(req.user) : [] };
  };
  const companyBook = (s, name) => {
    const wh = s.books.find((b) => b.name === name);
    if (!wh) throw fail(404, 'Not found');
    return wh;
  };
  const linesOf = (s, wh) => deps.withOlder(wh).flatMap((w) => brandLines(w, s.keys).map((it) => ({ it, w })));
  const billKey = (w, it) => `${w.key}|${it.voucherId}`;
  const add = (map, key, make, it) => {
    const row = map.get(key) || make();
    row.amount += sign(it) * worth(it); row.qty += sign(it) * pieces(it);
    if (it.date > (row.last || '')) row.last = it.date;
    map.set(key, row);
    return row;
  };
  const tidy = (rows) => rows.map((r) => ({ ...r, amount: round2(r.amount), qty: round2(r.qty) }));

  function shopLines(s, wh, shop) {
    const want = normName(shop);
    const own = linesOf(s, wh).filter(({ it }) => normName(it.party) === want);
    if (!want || !own.length) throw fail(404, 'Not found');
    return own;
  }
  function billRows(own) {
    const bills = new Map();
    for (const { it, w } of own) {
      const v = w.voucherById.get(it.voucherId);
      if (!v) continue;
      const b = bills.get(billKey(w, it)) || { book: w.key, id: v.id, no: v.no, date: v.date, kind: it.cls === 'CREDIT_NOTE' ? 'Return' : 'Bill', total: round2(sign(it) * Math.abs(Number(v.mag) || 0)), own: 0, items: [] };
      b.own += sign(it) * worth(it);
      b.items.push(line(it));
      bills.set(billKey(w, it), b);
    }
    return [...bills.values()].map((b) => ({ ...b, own: round2(b.own) })).sort((a, b) => b.date.localeCompare(a.date) || String(b.no).localeCompare(String(a.no)));
  }
  const line = (it) => ({ name: it.name, qty: round2(pieces(it)), unit: it.lineUnit || it.unit || '', rate: round2(Math.abs(Number(it.rate) || 0)), amount: round2(sign(it) * worth(it)) });
  const lockedIn = (s, whs, test) => {
    const names = new Set();
    for (const w of whs) for (const it of w.items) if ((it.cls === 'SALES' || it.cls === 'CREDIT_NOTE') && test(it, w) && !isOwnLine(it, s.keys)) names.add(normName(it.name));
    return names.size;
  };

  return {
    home(req) {
      const s = scope(req);
      const now = today(); const month = now.slice(0, 6);
      const before = new Date(Date.UTC(+now.slice(0, 4), +now.slice(4, 6) - 2, 1)).toISOString().slice(0, 7).replace('-', '');
      const sums = { today: 0, month: 0, lastMonth: 0 }; const items = new Map(); const shops = new Map();
      for (const wh of s.books) for (const { it } of linesOf(s, wh)) {
        const amt = sign(it) * worth(it);
        if (it.date === now) sums.today += amt;
        if (it.date.startsWith(before)) sums.lastMonth += amt;
        if (!it.date.startsWith(month) || it.date > now) continue;
        sums.month += amt;
        add(items, normName(it.name), () => ({ name: it.name, unit: it.unit || '', amount: 0, qty: 0 }), it);
        add(shops, `${companyOf(wh)}|${normName(it.party)}`, () => ({ firm: companyOf(wh), name: it.party, amount: 0, qty: 0 }), it);
      }
      const top = (m) => tidy([...m.values()]).sort((a, b) => b.amount - a.amount).slice(0, 10);
      return { ok: true, name: s.user.name, brands: s.user.brandAccess || [], companies: s.books.map((b) => b.name), today: round2(sums.today), month: round2(sums.month), lastMonth: round2(sums.lastMonth), topItems: top(items), topShops: top(shops) };
    },
    shops(req) {
      const s = scope(req); const month = today().slice(0, 6); const rows = [];
      for (const wh of s.books) {
        const found = new Map();
        for (const { it } of linesOf(s, wh)) {
          const row = add(found, normName(it.party), () => ({ firm: wh.name, name: it.party, amount: 0, qty: 0, month: 0, last: '' }), it);
          if (it.date.startsWith(month)) row.month += sign(it) * worth(it);
        }
        rows.push(...tidy([...found.values()]).map((r) => ({ ...r, month: round2(r.month) })));
      }
      return { ok: true, rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
    },
    shop(req) {
      const s = scope(req); const wh = companyBook(s, req.query.company); const own = shopLines(s, wh, req.query.shop);
      const items = new Map();
      for (const { it } of own) add(items, normName(it.name), () => ({ name: it.name, unit: it.unit || '', amount: 0, qty: 0 }), it);
      const want = normName(req.query.shop);
      return {
        ok: true, firm: wh.name, name: own[0].it.party, items: tidy([...items.values()]).sort((a, b) => b.amount - a.amount),
        bills: billRows(own).slice(0, 200).map(({ items: _items, ...b }) => b),
        locked: lockedIn(s, deps.withOlder(wh), (it) => normName(it.party) === want),
      };
    },
    bill(req) {
      const s = scope(req);
      const id = String(req.query.id || '');
      const w = s.books.flatMap((b) => deps.withOlder(b)).find((x) => x.key === req.query.book);
      const own = w ? brandLines(w, s.keys).filter((it) => String(it.voucherId) === id) : [];
      const [b] = billRows(own.map((it) => ({ it, w })));
      if (!b) throw fail(404, 'Not found');
      return { ok: true, firm: companyOf(w), shop: own[0].party, ...b, locked: lockedIn(s, [w], (it) => String(it.voucherId) === id) };
    },
    statement(req) {
      const s = scope(req); const wh = companyBook(s, req.query.company);
      const from = ymd(req.query.from, `${today().slice(0, 6)}01`); const to = ymd(req.query.to, today());
      const all = shopLines(s, wh, req.query.shop);
      const rows = billRows(all.filter(({ it }) => it.date >= from && it.date <= to)).reverse();
      return { ok: true, firm: wh.name, name: all[0].it.party, brands: s.user.brandAccess, from, to, rows, own: round2(rows.reduce((n, r) => n + r.own, 0)), total: round2(rows.reduce((n, r) => n + r.total, 0)) };
    },
    stock(req) {
      const s = scope(req); const rows = [];
      for (const wh of s.books) {
        const have = new Map((wh.stockSummary || []).map((r) => [normName(r.name), r]));
        for (const [k, m] of brandItems(wh, s.keys)) {
          const r = have.get(k);
          rows.push({ firm: wh.name, name: m.name, group: m.directStockGroup || '', unit: m.unit || '', qty: round2(r ? deps.sellable(wh, r.name, r.closingQty) : 0) });
        }
      }
      return { ok: true, rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
    },
    orders(req) {
      const s = scope(req); const rows = [];
      for (const { order_id } of table().prepare('SELECT order_id FROM brand_orders WHERE user_id = ? ORDER BY order_id DESC LIMIT 100').all(s.user.id)) {
        const o = deps.getOrder(order_id); if (!o) continue;
        const wh = s.books.find((b) => b.name === o.firm || b.key === o.firm);
        const mine = wh ? brandItems(wh, s.keys) : new Map();
        const lines = deps.orderItems(order_id); const own = lines.filter((l) => mine.has(normName(l.stock_item_name)));
        rows.push({ id: o.id, no: o.order_number, firm: o.firm, shop: o.retailer_ledger_name, date: o.order_date, status: o.status, items: own.map((l) => ({ name: l.stock_item_name, qty: l.ordered_qty, unit: l.unit || '', rate: l.rate, amount: l.amount })), locked: lines.length - own.length });
      }
      return { ok: true, rows };
    },
    quote(req) { const { items } = priced(scope(req), req.body || {}); return { ok: true, items: items.map((x) => ({ name: x.stockItemName, qty: x.quantity, unit: x.unit || '', rate: x.rate, amount: x.amount })) }; },
    placeOrder(req) {
      const s = scope(req); const body = req.body || {};
      const { wh, shop, items } = priced(s, body);
      const brands = (s.user.brandAccess || []).join(', ');
      const made = deps.createOrder({
        firm: wh.key, retailerLedgerName: shop, items, orderDate: today(), salesman: wh.ledgers.get(normName(shop))?.salesmen || null,
        createdBy: `${s.user.name} (${brands})`, role: s.user.role, sourceChannel: 'company', requestId: body.requestId,
      });
      if (!made.ok) return { ok: false, error: made.error };
      table().prepare('INSERT OR IGNORE INTO brand_orders (order_id, user_id, created_at) VALUES (?,?,?)').run(made.id, s.user.id, new Date().toISOString());
      const order = deps.getOrder(made.id);
      if (order?.status === 'Draft') {
        const note = String(body.note || '').trim().slice(0, 300);
        const sent = deps.submitOrder(made.id, { author: `${s.user.name} (${brands})`, role: s.user.role, salesmanNote: `Placed by ${s.user.name} of ${brands}.${note ? ` ${note}` : ''}` });
        if (sent?.ok === false) return { ok: false, error: sent.error };
        deps.afterOrder?.(made.id);
      }
      return { ok: true, id: made.id, orderNumber: made.orderNumber };
    },
  };

  function priced(s, body) {
    const wh = companyBook(s, body.company);
    const shop = shopLines(s, wh, body.shop)[0].it.party;
    const mine = brandItems(wh, s.keys);
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) throw fail(400, 'Choose at least one item.');
    const asked = body.items.map((x) => {
      const m = mine.get(normName(x?.name)); const qty = Number(x?.qty);
      if (!m) throw fail(403, 'One of these items is not your company\'s, so the order was not sent.');
      if (!(qty > 0) || qty > 1e6) throw fail(400, `Write how many of ${m.name}.`);
      return { stockItemName: m.name, quantity: qty, unit: m.unit || null };
    });
    const items = deps.priceItems({ firm: wh.key, retailerLedgerName: shop, items: asked })
      .map((x, i) => { const rate = round2(Number(x.rate) || 0); return { ...asked[i], rate, amount: round2(rate * asked[i].quantity) }; });
    return { wh, shop, items };
  }
  function table() {
    const db = deps.db();
    db.prepare('CREATE TABLE IF NOT EXISTS brand_orders (order_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL)').run();
    return db;
  }
}

export function mountBrandRoutes(app, wrap, deps) {
  const api = brandApi(deps);
  for (const name of ['home', 'shops', 'shop', 'bill', 'statement', 'stock', 'orders']) app.get(`/api/brand/${name}`, wrap(api[name]));
  app.post('/api/brand/quote', wrap(api.quote));
  app.post('/api/brand/orders', wrap(api.placeOrder));
}
