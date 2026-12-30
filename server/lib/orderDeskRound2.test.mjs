import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-order-desk-r2-'));
const { openMetaDb } = await import('./metaDb.mjs');
const { configureLocalWarehouse } = await import('./warehouseRuntime.mjs');
const { configureLocalFirmDbs } = await import('./sourceDbRuntime.mjs');
const { normName } = await import('./util.mjs');
const Iam = await import('./iamDirectory.mjs');
const IamStore = await import('./iamStore.mjs');
const Orders = await import('./orderManagement.mjs');
const OrderStore = await import('./orderManagementStore.mjs');
const FieldForce = await import('./fieldForce.mjs');
const Access = await import('./visitAccess.mjs');
const Credit = await import('./creditControl.mjs');
const CreditStore = await import('./creditControlStore.mjs');
const Q = await import('./syncQueue.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const A = 'Alpha Electricals', B = 'Beta Pipes';
const MINE = '10001 Own Shop', OTHER = '20002 Far Shop', NEXT = '20003 Next Shop';
const ledger = (name, group, owes) => ({ name, group, salesmen: group, isCustomer: true, isSupplier: false, closing: -owes });
const hier = { hasGroup: (g) => ['ROUTE ONE', 'ROUTE TWO'].includes(g), chain: (g) => [g, 'Sundry Debtors'] };
function books(name, ledgers) {
  const byName = new Map(ledgers.map((l) => [normName(l.name), l]));
  return {
    key: name, name, firm: name, ledgers: byName, ledgerByName: byName, ledgersArr: ledgers, ledgerHier: hier, isCashBank: () => false,
    stockSummary: [{ name: 'FAN 1200', group: 'FANS', closingQty: 500, rate: 900 }, { name: 'LED 9W', group: 'LIGHTS', closingQty: 500, rate: 60 }],
    items: new Map(), itemMeta: new Map(), vouchers: [], facts: [], salesFacts: [], purchaseFacts: [], godownStock: new Map(), stockByName: new Map(),
  };
}
const all = [books(A, [ledger(MINE, 'ROUTE ONE', 5000), ledger(OTHER, 'ROUTE TWO', 900), ledger(NEXT, 'ROUTE TWO', 0)]), books(B, [ledger('30001 Beta Shop', 'ROUTE ONE', 100)])];
const loading = new Set();
const open = (wh) => { if (loading.has(wh.name)) throw Object.assign(new Error(`${wh.name}: the books are loading after a restart. Try again in a minute.`), { code: 'BOOKS_LOADING', status: 503 }); return wh; };
const find = (key) => { const wh = all.find((w) => w.name === key); if (!wh) throw new Error(`Company not found: ${key}`); return open(wh); };
configureLocalWarehouse({
  listCompanies: () => ({ ok: true, companies: all.map((w) => ({ key: w.key, name: w.name })) }), getWarehouse: find,
  resolveWarehouses: (firm) => (!firm || firm === '__combined__' ? all.map(open) : [find(firm)]),
});
configureLocalFirmDbs(() => []);
Orders.setShopCreditLookup(() => ({ outstanding: 0, creditLimit: 100000, creditLimitManual: false }));

Iam.saveSecuritySettings({ salesmen_see_all_shops: 0 });
const mk = (o) => { const r = IamStore.createUser({ password: 'Test-pass-1234', ...o }); if (!r.ok) throw new Error(r.error); return r.id; };
const ravi = mk({ name: 'Rohit', username: 'queue-ravi', role: 'Salesman', firmAccess: [A, B] });
mk({ name: 'Owner', username: 'queue-owner', role: 'Admin' });
Iam.upsertSalesmanProfile({ userId: ravi, salesmanName: 'Rohit', linkedLedgerGroup: 'ROUTE ONE', active: true, author: 't' });

const db = openMetaDb();
const Rules = await import('./orderApprovalRules.mjs');
const other = mk({ name: 'Mohan', username: 'queue-mohan', role: 'Salesman', firmAccess: [A] });
Iam.upsertSalesmanProfile({ userId: other, salesmanName: 'Mohan', linkedLedgerGroup: 'ROUTE TWO', active: true, author: 't' });
const M = 60e3;
const iso = (ms) => new Date(Date.now() + ms).toISOString();
for (const name of ["V1 Shop", "V2 Shop", "V3 Shop", "V4 Shop", "V5 Shop", "V6 Shop", "V7 Shop", "M1 Shop", "शर्मा इलेक्ट्रिकल्स", "शर्मा इलेक्ट्रॉनिक्स"]) { const l = ledger(name, "ROUTE ONE", 0); all[0].ledgersArr.push(l); all[0].ledgers.set(normName(name), l); }
const boss = { author: 'Owner', role: 'Admin' };
const make = (shop, by = 'Rohit', more = {}, opt) => { const r = Orders.createOrder({ firm: A, retailerLedgerName: shop, createdBy: by, role: 'Salesman', orderDate: new Date().toISOString().slice(0, 10).replace(/-/g, ''), items: [{ stockItemName: 'FAN 1200', quantity: 2, rate: 900, amount: 1800 }], ...more }, opt); if (!r.ok) throw new Error(r.error); return r; };
const visit = (shop, from, to, body = {}, who = 'Rohit', id = ravi) => {
  const s = FieldForce.startVisit({ firm: A, retailerLedgerName: shop, userId: id, userName: who, clientStartedAt: iso(from) });
  if (!s.ok) throw new Error(s.error);
  db.prepare('UPDATE retailer_visits SET time_in = ? WHERE id = ?').run(iso(from), s.id);
  return FieldForce.endVisit(s.id, { author: who, clientEndedAt: iso(to), ...body }).visit;
};
const row = (id) => db.prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id);

console.log('\nA visit is productive only with a real order');
{
  const v = visit('V1 Shop', -40 * M, -20 * M, { orderCreated: true });
  check('"Yes, order taken" with no order: not an order, and it says so', v.order_created === 0 && v.order_said === 1 && !v.order_ref, v);
  const o = make('V2 Shop'), w = visit('V2 Shop', -10 * M, 0, { orderCreated: false, noOrderReason: 'Shop closed' });
  check('an order posted during the visit counts though he said no', w.order_created === 1 && w.order_ref === o.orderNumber && !w.no_order_reason, w);
  const twice = visit('V2 Shop', -3 * M, 0, { orderCreated: true });
  check('the same order does not make a second visit productive', twice.order_created === 0, twice);
  make('V3 Shop', 'Mohan'); const x = visit('V3 Shop', -10 * M, 0, { orderCreated: true });
  check('another man\'s order does not make his visit productive', x.order_created === 0, x);
  const c = make('V4 Shop'); db.prepare("UPDATE orders SET status = 'Cancelled' WHERE id = ?").run(c.id);
  check('a cancelled order does not count', visit('V4 Shop', -10 * M, 0, { orderCreated: true }).order_created === 0);
  const wrong = visit('V5 Shop', -10 * M, 0, { orderCreated: true, orderRef: o.orderNumber });
  check('an order number of another shop does not count', wrong.order_created === 0, wrong);
  const past = make('V5 Shop'); db.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(iso(-5 * 1440 * M), past.id);
  check('an old order typed by its number does not count', visit('V5 Shop', -10 * M, 0, { orderCreated: true, orderRef: past.orderNumber }).order_created === 0);
  const byOffice = make('V5 Shop', 'Owner'); db.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(iso(-120 * M), byOffice.id);
  check('an order the office wrote today counts by its number', visit('V5 Shop', -10 * M, 0, { orderCreated: true, orderRef: byOffice.orderNumber }).order_created === 1);
  check('but only for one visit', visit('V5 Shop', -5 * M, 0, { orderCreated: true, orderRef: byOffice.orderNumber }).order_created === 0);
  const hi = 'शर्मा इलेक्ट्रिकल्स', h2 = 'शर्मा इलेक्ट्रॉनिक्स'; make(hi);
  check('Hindi names: another shop\'s order is not taken for his', visit(h2, -10 * M, 0, { orderCreated: true }).order_created === 0);
  check('Hindi names: the shop\'s own order is found', visit(hi, -10 * M, 0, {}).order_created === 1);
  const y = visit('V6 Shop', -180 * M, -150 * M, { orderCreated: true });
  const lateO = make('V6 Shop', 'Rohit', {}, { takenAt: iso(-160 * M) });
  check('an order that waited for a signal is put on its visit when it comes', row(y.id).order_created === 1 && row(y.id).order_ref === lateO.orderNumber, row(y.id));
  const z = visit('V7 Shop', -180 * M, -150 * M, { orderCreated: true }); make('V7 Shop');
  check('an order made hours after the visit is not put on it', row(z.id).order_created === 0, row(z.id));
  const first = visit('M1 Shop', -25 * M, -20 * M, { orderCreated: false });
  const back = FieldForce.startVisit({ firm: A, retailerLedgerName: 'M1 Shop', userId: ravi, userName: 'Rohit', clientStartedAt: iso(-5 * M) });
  make('M1 Shop');
  check('back in the same shop: the order is of the visit that is running', row(first.id).order_created === 0 && FieldForce.endVisit(back.id, { orderCreated: true, author: 'Rohit' }).visit.order_created === 1, row(first.id));
}

console.log('\nAn offline order keeps the day it was taken');
{
  const ymd = (at) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(at)).replace(/-/g, '');
  const old = iso(-26 * 60 * M);
  const o = make(MINE, 'Rohit', { orderDate: ymd(old) }, { takenAt: old });
  const saved = OrderStore.getOrder(o.id);
  check('taken_at is kept', saved.taken_at === old && saved.order_date.replace(/-/g, '') === ymd(old), saved);
  check('its history says it was sent later', /sent later from the phone/.test(OrderStore.listStatusHistory(o.id)[0].note), OrderStore.listStatusHistory(o.id)[0]);
  const now1 = OrderStore.getOrder(make(MINE, 'Rohit', { takenAt: old, taken_at: old }).id);
  check('a request cannot set it itself', !now1.taken_at, now1.taken_at);
  const text = (key, at) => Q.syncBatch({ clientId: 'p', firm: A, userId: ravi, userName: 'Rohit', role: 'Salesman', items: [{ idempotencyKey: key, entityType: 'order_draft_text', clientCreatedAt: at, app: 2, payload: { firm: A, retailerLedgerName: MINE, text: 'FAN 1200 2 pc', submit: true, quick: true } }] }).results[0];
  const dated = (r) => { const x = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 1').get(); return { r, date: String(x.order_date).replace(/-/g, ''), taken: x.taken_at }; };
  const yesterday = dated(text('late-1', old));
  check('a typed order sent a day late has the day it was taken', yesterday.date === ymd(old) && yesterday.taken === old, yesterday);
  const far = dated(text('late-2', iso(-20 * 1440 * M)));
  check('older than a week: today\'s date', far.date === ymd(Date.now()) && !far.taken, far);
  const ahead = dated(text('late-3', iso(600 * M)));
  check('a phone clock ahead of time never dates it in the future', ahead.date === ymd(Date.now()), ahead);
}

console.log('\nThe approver approves what he saw');
{
  const o = make(MINE), items = OrderStore.getOrderItems(o.id);
  const seen = { lines: Orders.getOrderDetail(o.id).order.linesKey ?? Orders.getOrderDetail(o.id).linesKey, total: 1800 };
  check('the detail carries the key of its saved lines', seen.lines === Rules.linesKeyOf(items), seen);
  check('nothing changed: no question', Orders.changedAnswer(o.id, seen) === null);
  Orders.editOrderItem(o.id, items[0].id, { quantity: 40 }, { author: 'Rohit', role: 'Salesman' });
  const c = Orders.changedAnswer(o.id, seen);
  check('changed meanwhile: refused, says who and the new total', c?.changed && c.changedBy === 'Rohit' && c.totalAmount === 36000, c);
  check('a wrong product at the same total is seen too', Rules.changedSince(seen, { total_amount: 1800 }, [{ ...items[0], stock_item_name: 'LED 9W' }]));
}

console.log('\nChanges after approval ask about money');
{
  let limit = 5000; Orders.setShopCreditLookup(() => ({ outstanding: 0, creditLimit: limit, creditLimitManual: true }));
  const o = make('M1 Shop'); OrderStore.transitionStatus(o.id, 'Submitted', { author: 'Rohit', role: 'Salesman' });
  const line = OrderStore.getOrderItems(o.id)[0];
  check('before approval nothing is asked', Orders.editAsks(o.id, line.id, { rate: 0 }).length === 0);
  const ok = Orders.approveOrder(o.id, boss); check('approved', ok.ok, ok);
  const kinds = (patch, said) => Orders.editAsks(o.id, line.id, patch, { said }).map((a) => a.kind).join();
  check('rate 0: asks if the line is free', kinds({ rate: 0 }) === 'free', kinds({ rate: 0 }));
  check('answered: not asked again', kinds({ rate: 0 }, ['free']) === '');
  check('a rate that takes the shop over its limit asks', kinds({ rate: 9000 }) === 'credit', kinds({ rate: 9000 }));
  check('a small change inside the limit does not', kinds({ rate: 950 }) === '');
  check('a lower rate never asks about credit', (() => { limit = 100; return kinds({ rate: 800 }) === ''; })());
  const bad = [{ rate: -5 }, { rate: 1e12 }, { rate: 'abc' }, { rate: '' }, { rate: true }, { quantity: '' }].map((p) => Orders.editOrderItem(o.id, line.id, p, boss));
  check('impossible rates are refused', bad.every((r) => r.ok === false) && OrderStore.getOrderItems(o.id)[0].rate === 900, bad);
}

console.log('\nThe shop does not see what the office never sent');
{
  const Portal = await import('./retailerPortal.mjs');
  const acc = { firm: A, ledger: 'V7 Shop' }, never = make('V7 Shop', 'Owner'), later = make('V7 Shop', 'Owner');
  const seen = () => Portal.shopProgressRows(acc, [never.id, later.id]).map((r) => r.id).sort().join();
  if (OrderStore.getOrder(never.id).status === 'Draft') check('a saved draft is not shown', seen() === '');
  Orders.cancelOrder(never.id, { ...boss, reason: 'typed twice' }); Orders.submitOrder(later.id, boss); Orders.cancelOrder(later.id, { ...boss, reason: 'no stock' });
  check('nor when it is cancelled before it was sent; a sent order that is cancelled stays', seen() === String(later.id), seen());
}

console.log('\nOther shops stay closed when the office says so');
{
  const { visitRetailerSearch } = await import('./visitScope.mjs');
  const user = { id: ravi, name: 'Rohit', role: 'Salesman', firmAccess: [A] };
  const others = (search) => visitRetailerSearch({ user, firm: A, search }).rows.filter((r) => !r.mine).map((r) => r.ledgerName).join();
  check('part of a number lists nobody else', others('200') === '' && others('2000') === '', others('200'));
  check('the full number finds that one shop', others('20002') === OTHER, others('20002'));
}

console.log('\nA salesman sees the orders he made');
{
  const user = { id: ravi, name: 'Rohit', role: 'Salesman', firmAccess: [A, B] }, his = { id: other, name: 'Mohan', role: 'Salesman', firmAccess: [A] };
  const rows = [{ id: 1, firm: A, retailer_ledger_name: NEXT, salesman: 'ROUTE TWO', created_by: 'Rohit', outstanding_amount: 777, hold: { amount: 777 } }, { id: 2, firm: A, retailer_ledger_name: NEXT, salesman: 'ROUTE TWO', created_by: 'Mohan', outstanding_amount: 777 }, { id: 3, firm: A, retailer_ledger_name: MINE, salesman: 'ROUTE ONE', created_by: 'Owner', outstanding_amount: 5 }];
  const got = Access.ownOrderRows(user, rows);
  check('his own order for another man\'s shop, and the orders of his shops', got.map((r) => r.id).join() === '1,3', got);
  check('but not what that shop owes', got[0].outstanding_amount === null && got[0].hold.amount === 0 && got[1].outstanding_amount === 5, got);
  check('the shop\'s own salesman still sees both', Access.ownOrderRows(his, rows).map((r) => r.id).join() === '1,2');
  check('a closed company stays closed', Access.ownOrderRows({ ...his }, [{ id: 9, firm: B, retailer_ledger_name: 'X', created_by: 'Mohan' }]).length === 0);
  mk({ name: 'Rohit', username: 'queue-ravi-2', role: 'Dispatcher', firmAccess: [A] });
  check('a name two logins share proves nothing', Access.ownOrderRows(user, rows).map((r) => r.id).join() === '3');
}

console.log('\nThe demo reaches only itself');
{
  const lock = fs.readFileSync(new URL('../../demo/lock.mjs', import.meta.url), 'utf8');
  const isOwnServer = new Function('process', `${lock.match(/export (function isOwnServer[\s\S]*?\n\})/)[1]}; return isOwnServer;`)({ env: { PORT: '5322' } });
  check('its own port on this PC is open', isOwnServer([[{ host: '127.0.0.1', port: 5322 }, null]]) && isOwnServer([{ host: '127.0.0.1', port: '5322' }]) && isOwnServer([5322, '127.0.0.1']));
  check('Tally, Ollama, other hosts and pipes are not', ![[{ host: '127.0.0.1', port: 9000 }], [{ host: '127.0.0.1', port: 11434 }], [{ host: '10.0.0.5', port: 5322 }], [{ host: 'example.test', port: 5322 }], [{ path: '\\\\.\\pipe\\x', port: 5322, host: '127.0.0.1' }], ['/tmp/x'], [undefined]].some(isOwnServer));
}

console.log(fails.length ? `\n${fails.length} FAILED: ${fails.join(' | ')}` : `\nall ${pass} passed`);
process.exit(fails.length ? 1 : 0);
