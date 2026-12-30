import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import * as Store from './orderManagementStore.mjs';
import * as Attempts from './tallyExportAttempts.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import * as Line from './tallySendLine.mjs';
import { listCompanies } from './warehouse.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail).slice(0, 600)); }
}

const { companies } = listCompanies();
const FIRM = companies?.[0]?.name;
check('found a firm for synthetic orders', !!FIRM, companies);

const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const ymd = (ms) => iso(ms).slice(0, 10).replace(/-/g, '');
let n = 0;
function order({ shop, approvedAgoMs = 60_000, exportStatus = null, orderDaysAgo = 0 } = {}) {
  n++;
  const res = Store.createOrder({
    firm: FIRM, retailerLedgerName: shop || `__TEST_SENDLINE_SHOP_${n}__`, salesman: 'Test Salesman',
    orderDate: iso(NOW - orderDaysAgo * 86_400_000).slice(0, 10), createdBy: 'test',
    items: [{ stockItemName: '__TEST_SYNTHETIC_ITEM__', quantity: 1, unit: 'Nos', rate: 100, amount: 100 }],
  });
  if (!res.ok) throw new Error(JSON.stringify(res));
  Store.updateOrderFields(res.id, { status: 'Approved', approved_at: iso(NOW - approvedAgoMs), tally_export_status: exportStatus, tally_company_name: FIRM });
  return Store.getOrder(res.id);
}
function attempt(o, { status, error = null, agoMs = 10 * 60_000, author = 'someone' }) {
  const a = Attempts.beginAttempt({ orderId: o.id, sourceOrderId: o.order_number, stage: 'push', author });
  Attempts.resolveAttempt(a.id, { status, errorMessage: error });
  openMetaDb().prepare('UPDATE tally_export_attempts SET created_at = ? WHERE id = ?').run(iso(NOW - agoMs), a.id);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sendline-'));
const mirror = path.join(dir, 'avatar-sync.db');
const mdb = new Database(mirror);
mdb.exec(`CREATE TABLE sync_state (entity_type TEXT, last_successful_sync_at TEXT);
  CREATE TABLE vouchers (voucher_type TEXT, voucher_number TEXT, voucher_date TEXT, party_ledger_name TEXT, amount REAL, narration TEXT, is_deleted INTEGER DEFAULT 0, is_cancelled TEXT DEFAULT 'No');`);
const setSynced = (ms) => { mdb.exec('DELETE FROM sync_state'); mdb.prepare("INSERT INTO sync_state VALUES ('vouchers:20261201-20261231', ?)").run(iso(ms)); };
const addVoucher = (v) => mdb.prepare('INSERT INTO vouchers (voucher_type, voucher_number, voucher_date, party_ledger_name, amount, narration, is_cancelled) VALUES (?,?,?,?,?,?,?)')
  .run(v.type, v.no, v.date, v.party, v.amount || 1000, v.narration || '', v.cancelled || 'No');
Line._setMirrorForTests((company) => (company === FIRM ? mirror : null));

const pushed = [];
const fakePush = async (id) => { pushed.push(id); return { status: 200, body: { ok: true, recorded: 'Exported' } }; };
const officeUp = async () => true;
const run = (opts = {}) => Line.runOnce(NOW, { push: fakePush, office: officeUp, ...opts });

setSynced(NOW - 3 * 3600_000); 
const fresh = order({ exportStatus: 'Queued' });
const untouched = order({ exportStatus: 'Not Exported' });
const resendStale = order({ exportStatus: 'Queued', approvedAgoMs: 2 * 3600_000 });
await run();
check('fresh approval in the line is sent', pushed.includes(fresh.id), pushed);
check('approval without a send is not touched', !pushed.includes(untouched.id), pushed);
check('resend waits while the Tally copy predates the approval', !pushed.includes(resendStale.id), pushed);

setSynced(NOW);
const handShop = '__TEST_SENDLINE_HAND_TYPED__';
const handTyped = order({ shop: handShop, exportStatus: 'Failed', approvedAgoMs: 2 * 3600_000, orderDaysAgo: 1 });
attempt(handTyped, { status: 'failed', error: 'Avatar Sync is not reachable on the office PC, so nothing was sent.' });
addVoucher({ type: 'SALES 2026-27 {NEW}', no: 'S/991', date: ymd(NOW), party: handShop });
const oldBillShop = '__TEST_SENDLINE_OLD_BILL__';
const oldBill = order({ shop: oldBillShop, exportStatus: 'Failed', approvedAgoMs: 2 * 3600_000 });
attempt(oldBill, { status: 'failed', error: 'Avatar Sync was busy with another Tally job the whole time, so nothing was sent.' });
addVoucher({ type: 'SALES 2026-27', no: 'S/100', date: ymd(NOW - 5 * 86_400_000), party: oldBillShop });
const oursShop = '__TEST_SENDLINE_OURS__';
const ours = order({ shop: oursShop, exportStatus: 'Failed', approvedAgoMs: 2 * 3600_000 });
attempt(ours, { status: 'failed', error: 'Bridge call failed: This operation was aborted' });
addVoucher({ type: 'Sales Order', no: 'So/77', date: ymd(NOW), party: oursShop, narration: `Avatar BI order | Avatar source order: ${ours.order_number}` });
const refused = order({ exportStatus: 'Failed', approvedAgoMs: 2 * 3600_000 });
attempt(refused, { status: 'failed', error: 'Stock item "X" is not in Tally.' });
const cancelledShop = '__TEST_SENDLINE_CANCELLED__';
const cancelled = order({ shop: cancelledShop, exportStatus: 'Failed', approvedAgoMs: 2 * 3600_000 });
attempt(cancelled, { status: 'failed', error: 'Avatar Sync is not reachable on the office PC.' });
addVoucher({ type: 'SALES 2026-27', no: 'S/5', date: ymd(NOW), party: cancelledShop, cancelled: 'Yes' });
const tooSoon = order({ exportStatus: 'Failed', approvedAgoMs: 2 * 3600_000 });
attempt(tooSoon, { status: 'failed', error: 'Avatar Sync is not reachable on the office PC.', agoMs: 60_000 });

pushed.length = 0;
const r2 = await run();
check('hand-typed bill: NOT sent', !pushed.includes(handTyped.id), pushed);
const ht = Store.getOrder(handTyped.id);
check('hand-typed bill: order moved to Tally failed', ht.tally_export_status === 'Failed', ht.tally_export_status);
const htReason = openMetaDb().prepare("SELECT error_message FROM tally_export_attempts WHERE order_id = ? AND stage = 'auto-check'").get(handTyped.id)?.error_message || '';
check('hand-typed bill: the bill is named for the office', /S\/991/.test(htReason) && /Not sent automatically/.test(htReason), htReason);
check('bill dated before the order does not hold it', pushed.includes(oldBill.id), pushed);
check('already in Tally: not sent again', !pushed.includes(ours.id), pushed);
const ou = Store.getOrder(ours.id);
check('already in Tally: recorded In Tally with its number', ou.tally_export_status === 'Exported' && ou.tally_voucher_number === 'So/77', ou);
check('refused order is left for a person', !pushed.includes(refused.id), pushed);
check('cancelled bill does not hold the order', pushed.includes(cancelled.id), pushed);
check('failed a minute ago: not retried yet', !pushed.includes(tooSoon.id), pushed);
check('resend now goes once the copy is fresh and clear', pushed.includes(resendStale.id), pushed);
check('report counts the hold', r2.held >= 1, r2);

pushed.length = 0;
await run();
check('held order is not tried again', !pushed.includes(handTyped.id), pushed);

const later = order({ exportStatus: 'Queued' });
pushed.length = 0;
const r3 = await Line.runOnce(NOW, { push: fakePush, office: async () => false });
check('office down: nothing sent', pushed.length === 0, pushed);
check('office down: reported as waiting', r3.officeDown === true, r3);
void later;

const stubborn = order({ exportStatus: 'Failed', approvedAgoMs: 2 * 3600_000 });
for (let i = 0; i < 12; i++) attempt(stubborn, { status: 'failed', error: 'Avatar Sync is not reachable on the office PC.', author: Line.AUTO_AUTHOR, agoMs: (20 + i) * 60_000 });
check('12 automatic tries in a day: no more', !Line.pickWork(NOW + 5 * 60_000).some((w) => w.order.id === stubborn.id));
check('next day: tried again', Line.pickWork(NOW + 26 * 3600_000).some((w) => w.order.id === stubborn.id));

mdb.close();
try { fs.rmSync(dir, { recursive: true, force: true }); } catch {  }
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
process.exit(0);
