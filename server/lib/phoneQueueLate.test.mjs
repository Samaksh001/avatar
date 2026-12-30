import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-phone-queue-test-'));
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
const ravi = mk({ name: 'Ravi', username: 'queue-ravi', role: 'Salesman', firmAccess: [A, B] });
mk({ name: 'Owner', username: 'queue-owner', role: 'Admin' });
Iam.upsertSalesmanProfile({ userId: ravi, salesmanName: 'Ravi', linkedLedgerGroup: 'ROUTE ONE', active: true, author: 't' });

const db = openMetaDb();
const H = 3600e3, DAY = 24 * H;
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const ymd = (at) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(at));
const day = (n) => ymd(Date.now() + n * DAY);
// In the last hour before midnight a visit and its order would fall on two days, so past ones start an hour earlier.
const EARLIER = ymd(Date.now() + H) === day(0) ? 0 : -H;
let n = 0;
const item = (entityType, payload, { key = `k${++n}`, at = iso(0), app = 2 } = {}) => ({ idempotencyKey: key, entityType, payload: { firm: A, ...payload }, clientCreatedAt: at, ...(app ? { app } : {}) });
const batch = (items, who = {}) => Q.syncBatch({ clientId: 'phone-1', firm: A, items, userId: ravi, userName: 'Ravi', role: 'Salesman', ...who });
const send = (...a) => batch([item(...a)]).results[0];
const orderOf = (shop, more = {}) => ({ retailerLedgerName: shop, orderDate: day(0).replace(/-/g, ''), items: [{ stockItemName: 'FAN 1200', quantity: 2, rate: 900, amount: 1800 }, { stockItemName: 'LED 9W', quantity: 10, rate: 60, amount: 600 }], submit: true, ...more });
const ordersFor = (shop) => db.prepare('SELECT id, status, order_number FROM orders WHERE retailer_ledger_name = ? ORDER BY id').all(shop);
const rowOf = (key) => Q.listQueue({}).find((r) => r.idempotency_key === key);
const promisesFor = (shop) => db.prepare('SELECT * FROM collection_promises WHERE retailer_ledger_name = ? ORDER BY id').all(shop);

console.log('\n--- his own shop, sent at once (nothing changed) ---');
{
  const r = send('order', orderOf(MINE));
  check('the order goes in, submitted', r.status === 'Synced' && ordersFor(MINE).length === 1 && ordersFor(MINE)[0].status === 'Submitted', r);
  const stranger = send('order', orderOf(OTHER), { at: iso(0) });
  check('a shop he has not searched for or visited is still refused', stranger.status === 'Failed' && /not one of your parties/.test(stranger.error || ''), stranger);
  check('and no order is made for it', ordersFor(OTHER).length === 0, ordersFor(OTHER));
}

console.log('\n--- 1. an order for a shop outside his list, sent on a later day ---');
{
  const at = -2 * DAY + EARLIER, d = day(-2).replace(/-/g, '');
  const start = item('visit_start', { retailerLedgerName: OTHER, clientStartedAt: iso(at), clientVisitDate: d }, { at: iso(at) });
  const order = item('order', orderOf(OTHER), { at: iso(at + 600e3) });
  const end = item('visit_end', { visitStartKey: start.idempotencyKey, orderCreated: true, clientEndedAt: iso(at + 1200e3) }, { at: iso(at + 1200e3) });
  const r = batch([start, order, end]).results;
  check('visit, order and end all go in', r.every((x) => x.status === 'Synced'), r);
  check('one order', ordersFor(OTHER).length === 1, ordersFor(OTHER));
  db.prepare('UPDATE retailer_visits SET created_at = ? WHERE retailer_ledger_name = ?').run(iso(at), OTHER); db.prepare('UPDATE visit_party_access SET day = ?, created_at = ? WHERE retailer_ledger_name = ?').run(d, iso(at), OTHER);
  const late = send('order', orderOf(OTHER), { at: iso(at + 900e3) });
  check('an order left on the phone is judged by the day it was made', late.status === 'Synced', late);
  const never = send('order', orderOf(OTHER), { at: iso(-5 * DAY) });
  check('made on a day he was not there: refused', never.status === 'Failed', never);
  const again = Q.retryItem(rowOf(`k${n}`).id, { by: 'Owner', role: 'Salesman' });
  check('the office presses Retry: it goes in', again.status === 'Synced', again);

  db.prepare("INSERT INTO visit_party_access (user_id, firm, retailer_ledger_name, day, source, created_at) VALUES (?,?,?,?,'search',?)").run(ravi, A, NEXT, d, iso(at));
  const picked = send('order', orderOf(NEXT), { at: iso(at + 300e3) });
  check('a shop he picked from a search that day: goes in', picked.status === 'Synced', picked);

  const LEFT = '20006 Left Open Shop'; all[0].ledgersArr.push(ledger(LEFT, 'ROUTE TWO', 0)); all[0].ledgers.set(normName(LEFT), all[0].ledgersArr.at(-1));
  const d3 = day(-3).replace(/-/g, ''), at3 = -3 * DAY + EARLIER;
  const open3 = batch([item('visit_start', { retailerLedgerName: LEFT, clientStartedAt: iso(at3), clientVisitDate: d3 }, { at: iso(at3) })]).results[0];
  db.prepare('UPDATE retailer_visits SET created_at = ? WHERE retailer_ledger_name = ?').run(iso(at3), LEFT); db.prepare('UPDATE visit_party_access SET day = ?, created_at = ? WHERE retailer_ledger_name = ?').run(d3, iso(at3), LEFT);
  const leftOpen = send('order', orderOf(LEFT), { at: iso(0) });
  check('a visit left open three days ago does not open the shop today', open3.status === 'Synced' && leftOpen.status === 'Failed', { open3, leftOpen });
  check('an order made that day still goes in', send('order', orderOf(LEFT), { at: iso(at3 + 600e3) }).status === 'Synced');
}

console.log('\n--- 1. a phone whose clock is wrong ---');
{
  const SHOP = '20004 Clock Shop'; all[0].ledgersArr.push(ledger(SHOP, 'ROUTE TWO', 0)); all[0].ledgers.set(normName(SHOP), all[0].ledgersArr.at(-1));
  for (const [what, off] of [['a year slow', -365 * DAY], ['three months fast', 90 * DAY], ['a day slow', -DAY]]) {
    const start = item('visit_start', { retailerLedgerName: SHOP, clientStartedAt: iso(off), clientVisitDate: ymd(Date.now() + off).replace(/-/g, '') }, { at: iso(off) });
    const before = ordersFor(SHOP).length;
    const r = batch([start, item('order', orderOf(SHOP), { at: iso(off + 300e3) })]).results;
    check(`${what}: the visit and its order go in together`, r.every((x) => x.status === 'Synced') && ordersFor(SHOP).length === before + 1, r);
    db.prepare('DELETE FROM retailer_visits WHERE retailer_ledger_name = ?').run(SHOP); db.prepare('DELETE FROM visit_party_access WHERE retailer_ledger_name = ?').run(SHOP);
  }
  const bad = send('order', orderOf(SHOP), { at: 'not a date' });
  check('a date that cannot be read opens nothing', bad.status === 'Failed', bad);
}

console.log('\n--- 1. waiting from the old app, which had no such check ---');
{
  const SHOP = '20005 Old App Shop'; all[0].ledgersArr.push(ledger(SHOP, 'ROUTE TWO', 0)); all[0].ledgers.set(normName(SHOP), all[0].ledgersArr.at(-1));
  const r = send('order', orderOf(SHOP), { at: iso(-3 * DAY), app: null });
  check('its order goes in without a visit or a search', r.status === 'Synced' && ordersFor(SHOP).length === 1, r);
  const p = send('collection_promise', { retailerLedgerName: SHOP, promiseAmount: 100, promiseDate: day(2) }, { at: iso(-3 * DAY), app: null });
  check('its promise too', p.status === 'Synced', p);
  check('the same from the new app is refused', send('order', orderOf(SHOP), { at: iso(-3 * DAY) }).status === 'Failed');
}

console.log('\n--- 4. the books are still loading ---');
{
  loading.add(A);
  const before = ordersFor(MINE).length;
  const order = item('order', orderOf(MINE)), start = item('visit_start', { retailerLedgerName: MINE, clientStartedAt: iso(0) }), promise = item('collection_promise', { retailerLedgerName: MINE, promiseAmount: 100, promiseDate: day(3) });
  const tries = [1, 2, 3, 4, 5].map(() => batch([start, order, promise]).results);
  check('the whole batch is told to wait, every time', tries.flat().every((x) => x.status === 'Pending'), tries[0]);
  check('in plain words', /books are still loading/i.test(tries[0][1].error || ''), tries[0][1]);
  check('nothing was entered meanwhile', ordersFor(MINE).length === before);
  const out = batch([item('attendance_check_in', {})]).results[0];
  check('a check-in does not wait for the books', out.status === 'Synced', out);
  loading.clear(); loading.add(B);
  const r = batch([start, order, promise]).results;
  check('his company is loaded, another one is not: all go in', r.every((x) => x.status === 'Synced') && ordersFor(MINE).length === before + 1, r);
  loading.clear();
  check('sent once more: the first answer, no second order', batch([order]).results[0].status === 'Conflict' && ordersFor(MINE).length === before + 1);
}

console.log('\n--- 5. the server stopped in the middle ---');
const cutOff = (it, sinceMs = -60e3) => {
  db.prepare("INSERT INTO offline_sync_queue (idempotency_key, entity_type, payload_json, client_created_at, user_id, user_name, firm, status, created_at, updated_at) VALUES (?,?,?,?,?,'Ravi',?,'Pending',?,?)")
    .run(it.idempotencyKey, it.entityType, JSON.stringify(it.payload), it.clientCreatedAt, ravi, A, iso(sinceMs), iso(sinceMs));
};
const reopen = (key) => {
  db.prepare("UPDATE offline_sync_queue SET status = 'Pending', result_json = NULL, synced_at = NULL WHERE idempotency_key = ?").run(key);
  try { db.prepare('UPDATE offline_sync_queue SET try_at = created_at, made_json = NULL WHERE idempotency_key = ?').run(key); } catch {  }
};
{
  const before = ordersFor(MINE).length;
  const it = item('order', orderOf(MINE)); cutOff(it);
  const r = [1, 2, 3].map(() => batch([it]).results[0]);
  check('stopped before the order was made: the phone sends it and it goes in', r[0].status === 'Synced', r[0]);
  check('once', ordersFor(MINE).length === before + 1 && r[1].status === 'Conflict' && r[2].status === 'Conflict', { n: ordersFor(MINE).length - before, r });

  reopen(it.idempotencyKey);
  const second = batch([it]).results[0];
  check('stopped after the order was made: the same order, not another', second.status === 'Synced' && ordersFor(MINE).length === before + 1 && second.result?.id === ordersFor(MINE).at(-1).id, { second, n: ordersFor(MINE).length - before });
  check('it is still the submitted order', ordersFor(MINE).at(-1).status === 'Submitted');

  reopen(it.idempotencyKey); db.prepare("UPDATE orders SET status = 'Draft' WHERE id = ?").run(ordersFor(MINE).at(-1).id);
  const third = batch([it]).results[0];
  check('stopped before it was submitted: submitted now', third.status === 'Synced' && ordersFor(MINE).length === before + 1 && ordersFor(MINE).at(-1).status === 'Submitted', third);

  reopen(it.idempotencyKey);
  const half = ordersFor(MINE).at(-1).id;
  db.prepare("UPDATE orders SET status = 'Draft' WHERE id = ?").run(half); db.prepare("DELETE FROM order_items WHERE order_id = ? AND stock_item_name = 'LED 9W'").run(half);
  const fourth = batch([it]).results[0];
  const list = ordersFor(MINE);
  check('stopped half-way through the lines: entered again in full, the half one is cancelled, none is deleted', fourth.status === 'Synced' && list.find((o) => o.id === half)?.status === 'Cancelled' && list.at(-1).id !== half && list.at(-1).status === 'Submitted' && db.prepare('SELECT COUNT(*) c FROM order_items WHERE order_id = ?').get(list.at(-1).id).c === 2, { fourth, list });

  const was = ordersFor(MINE).length;
  const one = item('order', orderOf(MINE)), two = item('order', orderOf(MINE));
  batch([one]); cutOff(two, -1000);
  const r2 = batch([one, two]).results;
  check('the same goods ordered twice on purpose are still two orders', r2[1].status === 'Synced' && ordersFor(MINE).length === was + 2, { r2, n: ordersFor(MINE).length - was });

  const p = item('collection_promise', { retailerLedgerName: MINE, promiseAmount: 321, promiseDate: day(4) });
  batch([p]); reopen(p.idempotencyKey);
  const pr = batch([p]).results[0];
  check('a promise: one', pr.status === 'Synced' && promisesFor(MINE).filter((x) => x.promise_amount === 321).length === 1, pr);

  const v = item('visit_start', { retailerLedgerName: '10001 Own Shop', clientStartedAt: iso(0), clientVisitDate: day(0).replace(/-/g, '') });
  const e = item('visit_end', { visitStartKey: v.idempotencyKey, orderCreated: false, clientEndedAt: iso(0) });
  const visits = () => db.prepare('SELECT COUNT(*) c FROM retailer_visits WHERE retailer_ledger_name = ?').get(MINE).c;
  batch([v]); const nv = visits(); reopen(v.idempotencyKey);
  check('a visit: one', batch([v]).results[0].status === 'Synced' && visits() === nv);
  batch([e]); reopen(e.idempotencyKey);
  check('its end, already written, counts as done', batch([e]).results[0].status === 'Synced', rowOf(e.idempotencyKey));
  const c = item('attendance_check_out', {}); batch([c]); reopen(c.idempotencyKey);
  check('a check-out, already written, counts as done', batch([c]).results[0].status === 'Synced', rowOf(c.idempotencyKey));
  const note = item('note', { retailerLedgerName: MINE, note: 'Owner is away till Friday' }); batch([note]); reopen(note.idempotencyKey); batch([note]);
  check('a note: one', db.prepare("SELECT COUNT(*) c FROM retailer_notes WHERE note = 'Owner is away till Friday'").get().c === 1);
}

console.log('\n--- M6. the order was made but not submitted ---');
{
  const was = ordersFor(MINE).length;
  const it = item('order', orderOf(MINE));
  db.exec("CREATE TRIGGER no_submit BEFORE UPDATE OF status ON orders WHEN NEW.status = 'Submitted' BEGIN SELECT RAISE(ABORT, 'database is busy'); END");
  const first = batch([it]).results[0];
  check('the first try says it failed', first.status === 'Failed' && ordersFor(MINE).length === was + 1 && ordersFor(MINE).at(-1).status === 'Draft', first);
  const again = batch([it]).results[0];
  check('a second try that fails makes no second order', again.status === 'Failed' && ordersFor(MINE).length === was + 1, ordersFor(MINE).slice(was));
  db.exec('DROP TRIGGER no_submit');
  const ok = batch([it]).results[0];
  check('the next one submits the same order', ok.status === 'Synced' && ordersFor(MINE).length === was + 1 && ordersFor(MINE).at(-1).status === 'Submitted', { ok, list: ordersFor(MINE).slice(was) });

  const old = item('order', orderOf(MINE));
  const made = Orders.createOrder({ firm: A, ...orderOf(MINE), createdBy: 'Ravi', role: 'Salesman' });
  cutOff(old, -DAY);
  db.prepare("UPDATE offline_sync_queue SET status = 'Failed', error = 'x', result_json = ? WHERE idempotency_key = ?").run(JSON.stringify({ ok: false, error: 'x', createdOrder: made }), old.idempotencyKey);
  const n0 = ordersFor(MINE).length;
  const ro = batch([old]).results[0];
  check('a row that failed this way before the update: the same order is submitted', ro.status === 'Synced' && ordersFor(MINE).length === n0 && OrderStore.getOrder(made.id).status === 'Submitted', ro);
}

console.log('\n--- 6. promises waiting from the old app ---');
{
  const r = send('collection_promise', { retailerLedgerName: MINE, promiseAmount: 111, promiseDate: day(-1) }, { at: iso(-DAY), app: null });
  check('"he pays today", sent the next day: goes in', r.status === 'Synced', r);
  const week = send('collection_promise', { retailerLedgerName: MINE, promiseAmount: 112, promiseDate: day(-9) }, { at: iso(-10 * DAY), app: null });
  check('ten days on the phone: goes in', week.status === 'Synced', week);
  const saved = promisesFor(MINE).find((p) => p.promise_amount === 112);
  check('it counts from the day it was taken, so a payment since then counts', saved && ymd(saved.created_at) === day(-10), saved?.created_at);
  const over = send('collection_promise', { retailerLedgerName: MINE, promiseAmount: 700000, promiseDate: day(3) }, { app: null });
  const big = promisesFor(MINE).find((p) => p.promise_amount === 700000);
  check('more than the shop owes: goes in with a reason, for the accountant to approve', over.status === 'Synced' && !!big?.over_balance_reason && big.approval_status === 'Pending', { over, big });
  const own = send('collection_promise', { retailerLedgerName: MINE, promiseAmount: 700001, promiseDate: day(3), confirmOver: true, overReason: 'Pays the new bill too' });
  check('a reason he wrote himself is kept', own.status === 'Synced' && promisesFor(MINE).find((p) => p.promise_amount === 700001)?.over_balance_reason === 'Pays the new bill too');
  const gone = send('collection_promise', { retailerLedgerName: MINE, promiseAmount: 113, promiseDate: day(-12) }, { at: iso(-10 * DAY), app: null });
  check('a day that had already gone when he took it is still refused (T75)', gone.status === 'Failed' && /already gone/.test(gone.error || ''), gone);
  const pc = Credit.createPromise({ firm: A, retailerLedgerName: MINE, promiseAmount: 114, promiseDate: day(-1), requestedBy: 'Owner', takenAt: iso(-2 * DAY) });
  check('the office screen cannot put a past date in', pc.ok === false && pc.code === 'past_date', pc);
}

console.log('\n--- 5b. a dispatch save whose try landed before the server stopped ---');
{
  const QC = await import('./syncQueueCore.mjs');
  const disp = { updatedAt: '', lastBy: '', saves: 0, at: 0 };
  const stamp = () => { disp.at = Math.max(Date.now(), disp.at + 1); return new Date(disp.at).toISOString(); }; 
  const saver = (p) => {
    const row = () => ({ orderNumber: p.orderNumber, status: disp.status, updatedAt: disp.updatedAt, lastBy: disp.lastBy });
    if (p.baseUpdatedAt != null && String(p.baseUpdatedAt) !== disp.updatedAt) return { ok: false, conflict: true, error: `${disp.lastBy || 'Someone'} changed this order after you opened it. Reload to see the change, then save again.`, row: row() };
    disp.saves++; disp.updatedAt = stamp(); disp.lastBy = p.author; disp.status = p.status;
    return { ok: true, dispatch: { status: p.status }, row: row() };
  };
  QC.setDispatchSaver(saver);
  const asDispatcher = { role: 'Dispatcher' };
  const save = (status, base) => item('dispatch_save', { orderNumber: 'SO-77', status, baseUpdatedAt: base });
  const first = save('Packed', disp.updatedAt); cutOff(first);
  saver({ ...first.payload, author: 'Ravi' });
  const again = batch([first], asDispatcher).results[0];
  check('sent again: done, with the order as it is now, not "Ravi changed this order"', again.status === 'Synced' && again.result?.ok === true && again.result?.row?.status === 'Packed' && disp.saves === 1, { again, saves: disp.saves });
  check('sent once more: the same answer', (() => { const r = batch([first], asDispatcher).results[0]; return r.status === 'Conflict' && r.result?.row?.status === 'Packed' && disp.saves === 1; })());
  const second = save('Ready', disp.updatedAt); cutOff(second);
  saver({ ...second.payload, author: 'Ravi' }); disp.lastBy = 'Mohan';
  const clash = batch([second], asDispatcher).results[0];
  check('someone else changed it since: still a clash', clash.status === 'Failed' && /Mohan changed this order/.test(clash.error || ''), clash);
  const third = save('Dispatched', disp.updatedAt); cutOff(third, -30 * 60e3);
  saver({ ...third.payload, author: 'Ravi' });
  { const r = batch([third], asDispatcher).results[0]; check('his own change long after the try: still a clash', r.status === 'Failed', r); }
  check('a send that was never cut off and clashes: as before', batch([save('Packed', 'old')], asDispatcher).results[0].status === 'Failed');
  const fourth = save('Packed', disp.updatedAt); cutOff(fourth);
  const n = disp.saves;
  check('a cut-off try that never saved: saved now, once', batch([fourth], asDispatcher).results[0].status === 'Synced' && disp.saves === n + 1);
}

console.log('\n--- a role that may order again ---');
{
  const it = item('order', orderOf(MINE));
  const no = batch([it], { role: 'Dispatcher' }).results[0];
  const yes = batch([it]).results[0];
  check('refused for his role, then allowed: the same row goes in', no.status === 'Unauthorized' && yes.status === 'Synced' && yes.id === no.id, { no, yes });
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
process.exit(0);
