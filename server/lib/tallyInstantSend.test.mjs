import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import fs from 'node:fs';
import path from 'node:path';
import * as Store from './orderManagementStore.mjs';
import * as Orders from './orderManagement.mjs';
import * as Attempts from './tallyExportAttempts.mjs';
import * as Line from './tallySendLine.mjs';
import * as TallyExport from './tallyExport.mjs';
import { applyAnswer } from './orderAiReview.mjs';
import { buildSalesOrderPayload } from './tallyOrderPayload.mjs';
import { plainStatus } from './orderWorklist.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import { listCompanies } from './warehouse.mjs';
import { DATA_ROOT } from '../appPaths.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 500)); } };
const FIRM = listCompanies().companies[0].name;
let n = 0;
function draft({ rate = 100, qty = 2, shop, item = '__TEST_ITEM_A__' } = {}) {
  n++;
  const r = Store.createOrder({ firm: FIRM, retailerLedgerName: shop || `__TEST_INSTANT_${process.pid}_${n}__`, salesman: 'Test Salesman', orderDate: new Date().toISOString().slice(0, 10), createdBy: 'test',
    items: [{ stockItemName: item, quantity: qty, unit: 'Nos', rate, amount: rate * qty }] });
  Store.updateOrderFields(r.id, { tally_company_name: FIRM });
  return r.id;
}
const get = (id) => Store.getOrder(id);
const submit = (id, role) => Orders.submitOrder(id, { author: 'Test Salesman', role });
const approve = (id) => { const r = Orders.approveOrder(id, { author: 'Office', role: 'Admin' }); Line.enqueue(id, { author: 'Office' }); return r; }; 
const picked = (id, now = Date.now()) => Line.pickWork(now).find((w) => w.order.id === id);
const bells = (id) => openMetaDb().prepare('SELECT * FROM order_status_history WHERE order_id=?').all(id).map((x) => ({ message: JSON.stringify(x) })).filter((x) => /already in Tally as an optional/.test(x.message));

for (const role of ['Salesman', 'Senior Salesman', 'Retailer', 'Accountant', 'Admin', 'Company Salesman', undefined]) {
  const x = draft(); submit(x, role);
  check(`${role}: waits for approval`, get(x).status === 'Submitted' && get(x).tally_export_status !== 'Queued' && !picked(x), get(x));
}
const early = draft(); submit(early, 'Salesman'); Store.updateOrderFields(early, { tally_export_status: 'Queued' });
check('even one marked Queued by mistake', !picked(early));
const guard = await TallyExport.pushOrder(early, { author: 'x' });
check('and the push itself refuses it', guard.status >= 400, guard);

const a = draft(); submit(a, 'Salesman'); approve(a);
check('approved: queued and picked as a first send', get(a).tally_export_status === 'Queued' && picked(a)?.first === true, get(a));

const p = buildSalesOrderPayload(get(a), Store.getOrderItems(a));
const body = p.payload || p;
check('it is the optional voucher', body.optional === true, body);

const calls = [];
TallyExport._setBridgeForTests(async (method, url, b2) => {
  calls.push([method, url, b2]);
  if (method === 'GET') return { status: 200, body: { ok: true, logs: [] } };
  if (/dry-run/.test(url)) return { status: 200, body: { ok: true, canPush: true, errors: [], warnings: [], resolvedVoucherType: b2.voucherType } };
  return { status: 200, body: { ok: true, status: 'exported', tallyVoucherNumber: 'So/TEST1', tallyResponse: { created: 1, altered: 0, errors: 0 } } };
}, async () => ({ open: true }));
const r = await TallyExport.pushOrder(a, { author: 'Test Salesman' });
const pushes = () => calls.filter((c) => c[0] === 'POST' && /\/push$/.test(c[1])).length;
check('goes to Tally', get(a).tally_export_status === 'Exported' && get(a).status === 'Approved', [r, get(a).tally_export_status]);
check('one push only', pushes() === 1, calls.map((c) => c[1]));
Line.enqueue(a, { author: 'Office' });
check('asked again: not sent twice', get(a).tally_export_status === 'Exported' && !picked(a));

const pc = draft({ qty: 5 }); submit(pc, 'Salesman');
const pcItem = Store.getOrderItems(pc)[0];
Orders.partialApproveOrder(pc, { author: 'Office', role: 'Admin', items: [{ orderItemId: pcItem.id, approvedQty: Number(pcItem.ordered_qty) - 1 }] }); Line.enqueue(pc, { author: 'Office' });
check('approved with changes: goes at once', picked(pc)?.first === true, get(pc));
const cutBody = buildSalesOrderPayload(get(pc), Store.getOrderItems(pc), { author: 'x' });
check('with the approved quantity', cutBody.items?.[0]?.quantity === Number(pcItem.ordered_qty) - 1, cutBody);

const inTally = () => { const id = draft(); submit(id, 'Salesman'); Orders.recordTallyExport(id, { status: 'Exported', voucherNumber: 'So/9', author: 'x' }); return id; };
const rej = inTally(); Orders.rejectOrder(rej, { author: 'Office', role: 'Admin', reason: 'wrong shop' });
check('reject tells the office', get(rej).status === 'Rejected' && bells(rej).some((x) => /So\/9/.test(x.message)), bells(rej));
const cut = inTally(); Orders.partialApproveOrder(cut, { author: 'Office', role: 'Admin', items: [{ orderItemId: Store.getOrderItems(cut)[0].id, approvedQty: 1 }] });
check('cut tells the office', bells(cut).some((x) => /Quantities cut/.test(x.message)), [get(cut).status, bells(cut)]);
const plain = draft(); submit(plain, 'Admin'); Orders.rejectOrder(plain, { author: 'Office', role: 'Admin', reason: 'x' });
check('an order never in Tally raises no alarm', !bells(plain).length);

const ai = inTally(); const line = Store.getOrderItems(ai)[0];
const before = JSON.stringify(Store.getOrderItems(ai).map((i) => [i.stock_item_name, i.ordered_qty]));
let aiErr = null;
try { applyAnswer(get(ai), [{ n: 1, item: line, qty: 2, name: line.stock_item_name, said: 'five item a', current: line.stock_item_name, options: [] }], { lines: [{ n: 1, verdict: 'change', qty: 5, why: 'message says 5' }], missing: [{ text: 'bulb 9w', qty: 3 }] }, { message: 'five item a and bulb 9w 3' }); } catch (e) { aiErr = String(e.stack); }
check('AI checker leaves lines alone', !aiErr && JSON.stringify(Store.getOrderItems(ai).map((i) => [i.stock_item_name, i.ordered_qty])) === before, aiErr || Store.getOrderItems(ai));
check('and tells the office', bells(ai).some((x) => /AI checker/.test(x.message)), bells(ai));

const at = (id, ms, error) => { const x = Attempts.beginAttempt({ orderId: id, sourceOrderId: get(id).order_number, stage: 'push', author: 'x' }); Attempts.resolveAttempt(x.id, { status: 'failed', errorMessage: error }); openMetaDb().prepare('UPDATE tally_export_attempts SET created_at=? WHERE id=?').run(new Date(Date.now() - ms).toISOString(), x.id); };
const busy = draft(); submit(busy, 'Salesman'); approve(busy); openMetaDb().prepare('UPDATE orders SET approved_at=? WHERE id=?').run(new Date(Date.now() - 120_000).toISOString(), busy); at(busy, 100_000, 'Avatar Sync is not reachable on the office PC.');
check('busy office PC: tried again within two minutes', picked(busy)?.first === true, Attempts.listAttempts(busy));
const bad = draft(); submit(bad, 'Salesman'); approve(bad); at(bad, 100_000, 'Stock item does not exist'); Orders.recordTallyExport(bad, { status: 'Failed', author: 'x', reason: 'Stock item does not exist' });
check('refused by Tally: not hammered', !picked(bad));
let release; const gate = new Promise((res) => { release = res; }); const sent = [];
const slow = async (id) => { sent.push(id); if (sent.length === 1) await gate; Orders.recordTallyExport(id, { status: 'Exported', voucherNumber: `So/${id}`, author: 'x' }); return { status: 200, body: { ok: true, recorded: 'Exported' } }; };
const run1 = Line.runOnce(Date.now(), { push: slow, office: async () => true });
await new Promise((res) => setTimeout(res, 50));
const second = draft(); submit(second, 'Salesman'); approve(second);
await Line.runOnce(Date.now(), { push: slow, office: async () => true });
release(); await run1;
await Line.runOnce(Date.now(), { push: slow, office: async () => true });
check('nobody is sent twice', new Set(sent).size === sent.length, sent);
check('the one that came meanwhile went', sent.includes(second), sent);

console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
