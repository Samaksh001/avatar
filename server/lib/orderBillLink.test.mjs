import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import * as Store from './orderManagementStore.mjs';
import * as L from './orderBillLink.mjs';
import { listCompanies } from './warehouse.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail).slice(0, 500)); }
}
const bill = (key, date, items, extra = {}) => ({ key, no: key.toUpperCase(), date, amount: 1000, items: new Set(items.map((i) => i.toLowerCase())), ...extra });

{
  const order = ['Bulb 9W', 'Tube 20W', 'Fan 1200', 'Switch 6A'];
  let m = L.matchBills(order, [bill('a', '20261204', ['bulb 9w', 'tube 20w', 'fan 1200'])]);
  check('3 of 4 items: linked, "likely"', m && m.main.key === 'a' && m.sure === 'likely', m);
  m = L.matchBills(order, [bill('a', '20261204', ['bulb 9w', 'tube 20w', 'fan 1200', 'switch 6a', 'wire'])]);
  check('all items: linked, "sure"', m && m.sure === 'sure', m);
  m = L.matchBills(order, [bill('a', '20261204', ['bulb 9w'])]);
  check('1 of 4 items: not linked', m === null, m);
  m = L.matchBills(order, [bill('late', '20261206', ['bulb 9w', 'tube 20w']), bill('early', '20261205', ['bulb 9w', 'tube 20w'])]);
  check('two equal bills: the earlier wins', m && m.main.key === 'early', m);
  m = L.matchBills(order, [bill('a', '20261204', ['bulb 9w', 'tube 20w']), bill('b', '20261205', ['fan 1200', 'switch 6a'])]);
  check('billed in two goes: both bills, "sure"', m && m.extra.length === 1 && m.sure === 'sure', m);
  m = L.matchBills(order, [bill('a', '20261204', ['bulb 9w', 'tube 20w']), bill('b', '20261205', ['fan 1200', 'pipe'])]);
  check('a bill with other goods is not added', m && m.extra.length === 0 && m.sure === 'likely', m);
  check('no bills: not linked', L.matchBills(order, []) === null);
}

const { companies } = listCompanies();
const FIRM = companies?.[0]?.name;
check('found a firm for synthetic orders', !!FIRM, companies);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'billlink-'));
const copy = path.join(dir, 'avatar-sync.db');
const cdb = new Database(copy);
cdb.exec(`CREATE TABLE vouchers (id INTEGER PRIMARY KEY, external_key TEXT, voucher_type TEXT, voucher_number TEXT, voucher_date TEXT, party_ledger_name TEXT, amount REAL, is_deleted INTEGER DEFAULT 0, is_cancelled TEXT DEFAULT 'No', is_optional TEXT DEFAULT 'No');
  CREATE TABLE voucher_items (voucher_id INTEGER, item_name TEXT);`);
let vid = 0;
function tallyBill({ party, date, items, type = 'SALES 2026-27', key, cancelled = 'No', optional = 'No' }) {
  vid++;
  cdb.prepare('INSERT INTO vouchers VALUES (?,?,?,?,?,?,?,0,?,?)').run(vid, key || `K${vid}`, type, `B/${vid}`, date, party, -5000, cancelled, optional);
  for (const i of items) cdb.prepare('INSERT INTO voucher_items VALUES (?,?)').run(vid, i);
  return `B/${vid}`;
}
L._setMirrorForTests((c) => (c === FIRM ? copy : null));
const today = new Date();
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const dayPlus = (n) => ymd(new Date(today.getTime() + n * 86_400_000));
let k = 0;
function order(items, status = 'Approved') {
  k++;
  const res = Store.createOrder({
    firm: FIRM, retailerLedgerName: `__TEST_BILLLINK_SHOP_${k}__`, salesman: 'Test Salesman', orderDate: today.toISOString().slice(0, 10), createdBy: 'test',
    items: items.map((n) => ({ stockItemName: n, quantity: 2, unit: 'Nos', rate: 100, amount: 200 })),
  });
  if (!res.ok) throw new Error(JSON.stringify(res));
  Store.updateOrderFields(res.id, { status, tally_company_name: FIRM });
  return Store.getOrder(res.id);
}
const o1 = order(['Bulb 9W', 'Tube 20W']);
const b1 = tallyBill({ party: o1.retailer_ledger_name, date: dayPlus(1), items: ['Bulb 9W', 'Tube 20W'] });
const o2 = order(['Fan 1200', 'Switch 6A']);
tallyBill({ party: o2.retailer_ledger_name, date: dayPlus(0), items: ['Fan 1200', 'Switch 6A'], type: 'Sales Order' });
tallyBill({ party: o2.retailer_ledger_name, date: dayPlus(0), items: ['Fan 1200', 'Switch 6A'], cancelled: 'Yes' });
tallyBill({ party: o2.retailer_ledger_name, date: dayPlus(0), items: ['Fan 1200', 'Switch 6A'], optional: 'Yes' });
tallyBill({ party: o2.retailer_ledger_name, date: dayPlus(25), items: ['Fan 1200', 'Switch 6A'] });
const o3 = order(['Wire 1mm', 'Wire 2mm']);
tallyBill({ party: o3.retailer_ledger_name, date: dayPlus(-3), items: ['Wire 1mm', 'Wire 2mm'] });
const o4 = order(['Pipe 1in'], 'Submitted');
tallyBill({ party: o4.retailer_ledger_name, date: dayPlus(0), items: ['Pipe 1in'] });

const rep = L.refreshLinks();
const links = L.linksFor([o1.id, o2.id, o3.id, o4.id]);
check('order with its bill: linked to it', links.get(o1.id)?.[0]?.bill_no === b1 && links.get(o1.id)[0].sure === 'sure', links.get(o1.id));
check('sales orders, cancelled, optional and too-late bills: not linked', !links.get(o2.id), links.get(o2.id));
check('a bill dated before the order: not linked', !links.get(o3.id), links.get(o3.id));
check('an order not yet approved: not linked', !links.get(o4.id), links.get(o4.id));
check('report counts', rep.linked >= 1, rep);
const again = L.refreshLinks();
check('running again keeps one link, no copies', L.linksFor([o1.id]).get(o1.id).length === 1, again);

{
  const row = () => L.linksFor([o1.id]).get(o1.id)?.[0];
  const t1 = Date.now() + 60_000; const t2 = t1 + 120_000; const t3 = t2 + 120_000;
  L.refreshLinks(t1);
  const firstAt = row()?.first_linked_at;
  check('first_linked_at is filled', !!firstAt, row());
  L.refreshLinks(t2);
  check('a later run moves linked_at, not first_linked_at', row()?.linked_at === new Date(t2).toISOString() && row()?.first_linked_at === firstAt, row());
  const other = L.refreshLinks(t3, { companies: ['__NO_SUCH_COMPANY__'] });
  check('another company only: none of this firm\'s orders read', other.orders === 0, other);
  check('another company only: this firm\'s links untouched', row()?.linked_at === new Date(t2).toISOString(), row());
  const mine = L.refreshLinks(t3, { companies: [FIRM] });
  check('this company only: its orders relinked', mine.orders >= 3 && mine.linked >= 1 && row()?.linked_at === new Date(t3).toISOString() && row()?.first_linked_at === firstAt, { mine, row: row() });
  const all = L.computeLinks({ now: t3 });
  check('all companies and this one agree on the count', all.report.orders === mine.orders, { all: all.report, mine });
  check('progressRows: just id, status, progress', (() => { const r = L.progressRows([Store.getOrder(o1.id)])[0]; return r.id === o1.id && r.status === 'Approved' && r.progress?.key && Object.keys(r).length === 3; })());
  check('idsFrom: numbers only, at most 50', JSON.stringify(L.idsFrom('3,x,3,-1,4')) === '[3,4]' && L.idsFrom(Array.from({ length: 80 }, (_, i) => i + 1).join(',')).length === 50);
}

{
  let clock = 1_000_000; const timers = [];
  const flush = () => new Promise((res) => setImmediate(res));
  const setTimer = (f, ms) => { const t = { f, at: clock + ms }; timers.push(t); return t; };
  const clearTimer = (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  const advance = async (ms) => {
    const end = clock + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift(); clock = t.at; t.f(); await flush();
    }
    clock = end;
  };
  const runs = []; let inRun = 0; let overlap = false; let release = null;
  const R = L.createRelinker({
    now: () => clock, setTimer, clearTimer, minGapMs: 30_000, settleMs: 3_000,
    run: async (companies) => {
      inRun++; if (inRun > 1) overlap = true;
      runs.push({ at: clock, companies });
      if (release === 'hold') await new Promise((res) => { release = res; });
      inRun--;
    },
  });
  R.touch('Alpha'); R.touch('Beta'); R.touch('Alpha');
  await advance(2_999);
  check('nothing runs before the settle time', runs.length === 0, runs);
  await advance(1);
  check('one run for the burst, both companies, once each', runs.length === 1 && JSON.stringify(runs[0].companies.sort()) === '["Alpha","Beta"]', runs);
  R.touch('Alpha');
  await advance(29_000);
  check('a new change waits for 30 s after the last run', runs.length === 1, runs);
  await advance(1_000);
  check('then runs that company only', runs.length === 2 && runs[1].at - runs[0].at === 30_000 && JSON.stringify(runs[1].companies) === '["Alpha"]', runs);
  release = 'hold'; R.touch('Beta');
  await advance(30_000);
  check('slow run started', runs.length === 3 && R.state.running, R.state);
  R.touch('Gamma'); R.touchAll();
  await advance(60_000);
  check('nothing starts while a run is going', runs.length === 3 && !overlap, runs);
  const done = release; release = null; done(); await flush();
  await advance(3_000);
  check('after it, the asks made meanwhile run together (all companies)', runs.length === 4 && runs[3].companies === null && !overlap, runs);
  await advance(10 * 60_000);
  check('no asks, no runs', runs.length === 4, runs);
  R.touch('Alpha'); R.stop(); await advance(60_000);
  check('stop drops a waiting run', runs.length === 4, runs);
}

{
  const files = new Map([['/m/a.db', { mtimeMs: 1, size: 10 }], ['/m/b.db', { mtimeMs: 1, size: 10 }]]);
  const statFn = (p) => { const s = files.get(p); if (!s) throw new Error('ENOENT'); return s; };
  const changed = [];
  const W = L.createCopyWatcher({ list: () => new Map([['A Co', '/m/a.db'], ['B Co', '/m/b.db']]), statFn, onChange: (c) => changed.push(c) });
  W.check(0);
  check('first look only notes the times', changed.length === 0, changed);
  files.set('/m/a.db', { mtimeMs: 2, size: 10 }); W.check(5_000);
  check('a copy whose file time moved: that company', JSON.stringify(changed) === '["A Co"]', changed);
  files.set('/m/b.db-wal', { mtimeMs: 3, size: 0 }); W.check(10_000);
  check('an empty -wal (a reader opened it) is not a change', changed.length === 1, changed);
  files.set('/m/b.db-wal', { mtimeMs: 4, size: 4096 }); W.check(15_000);
  check('a -wal with data (checkpoint held off) is a change', JSON.stringify(changed) === '["A Co","B Co"]', changed);
  W.check(20_000);
  check('no change, no call', changed.length === 2, changed);
}

const link = [{ main: 1, company: FIRM, bill_key: 'K1', bill_no: 'B/1', bill_date: dayPlus(1), bill_amount: 400, sure: 'sure' }];
const st = (s) => () => () => s;
const p = (o, l, s) => L.progressOf(o, l, st(s));
const A = { status: 'Approved' };
check('submitted: no progress line', p({ status: 'Submitted' }, null, {}) === null);
check('approved, nothing else', p(A, null, {})?.key === 'approved');
check('in the send line', p({ ...A, tally_export_status: 'Queued' }, null, {})?.key === 'sending');
check('in Tally', p({ ...A, tally_export_status: 'Exported', tally_voucher_number: 'So/7' }, null, {})?.label === 'In Tally');
check('bill made', p(A, link, { status: 'to_send' })?.key === 'billed');
check('packed', p(A, link, { status: 'to_send', packed: true })?.key === 'packed');
check('not sent, with reason', /Payment pending/.test(p(A, link, { status: 'not_sent', reason: 'Payment pending' })?.label || ''));
check('sent with LR', (() => { const r = p(A, link, { status: 'sent', transporterName: 'VRL', lrNumber: '77' }); return r?.key === 'sent' && r.lr === '77'; })());
check('sent without a mark says so', /not marked/.test(p(A, link, { status: 'sent', assumed: true })?.label || ''));
check('delivered', p(A, link, { status: 'sent', delivered: true })?.key === 'delivered');
check('likely link is flagged', p(A, [{ ...link[0], sure: 'likely' }], { status: 'to_send' })?.sure === 'likely');

cdb.close();
try { fs.rmSync(dir, { recursive: true, force: true }); } catch {  }
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
process.exit(0);
