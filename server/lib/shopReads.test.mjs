import fs from 'node:fs';
import * as Reads from './shopReads.mjs';
import * as Extras from './retailerShopExtras.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import * as CreditStore from './creditControlStore.mjs';
import * as Credit from './creditControl.mjs';
import * as Orders from './orderManagementStore.mjs';
import * as Ads from './advertisement.mjs';
import { openMetaDb } from './metaDb.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { withScopedWarehouse } from './warehouseRuntime.mjs';
import { normName } from './util.mjs';

let pass = 0; const fails = [];
const check = (name, ok, got) => { if (ok) { pass++; console.log(`  ok  ${name}`); } else { fails.push(name); console.log(`  FAIL ${name}${got === undefined ? '' : ` -> ${JSON.stringify(got)}`}`); } };
const FIRM = 'Alpha Electricals Testing', SHOP = '99999 Shop Reads Test';
const SECRET = 'Bad payer, owner said no more goods';
const stageOf = (s) => ({ New: 'Received', Assigned: 'Being worked on', Resolved: 'Resolved', Closed: 'Resolved', Rejected: 'Not accepted', Cancelled: 'Cancelled' }[s] || 'Being worked on');
const db = openMetaDb();
CustomerOps.listComplaintEvents(SERVICE_COMMON_FIRM, 0); 

const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const listIn = (src, re) => [...(src.match(re)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
for (const f of ['src/pages/orders/OrderManagementPage.tsx', 'src/mobile/screens/Orders.tsx']) {
  const src = read(f);
  const hold = listIn(src, /QUICK_HOLD = \[([^\]]*)\]/), reject = listIn(src, /QUICK_REJECT = \[([^\]]*)\]/), cancel = listIn(src, /Why is it cancelled\?', quick: \[([^\]]*)\]/);
  check(`${f}: every quick hold reason is ready-made`, hold.length > 2 && hold.every((r) => Reads.READY_HOLD.includes(r)), hold);
  check(`${f}: every quick reject and cancel reason is ready-made`, reject.length > 2 && cancel.length > 1 && [...reject, ...cancel].every((r) => Reads.READY_CANCEL.includes(r)), [reject, cancel]);
  check(`${f}: the hold form says the shop sees it`, /Why\? The salesman and the shop see this\.', quick: QUICK_HOLD/.test(src));
}
check('the Credit Control hold form says the shop sees it, and sends it as such', /Why\? The salesman and the shop see this\.<input/.test(read('src/components/creditControl/CreditActionModals.tsx')) && /holdReason: reason, shopReads: true/.test(read('src/components/creditControl/CreditActionModals.tsx')));
check('closing a complaint has a labelled box for the shop', /Message for the shop \(optional, the shop reads this in its app\)/.test(read('src/pages/customerOperations/ComplaintCasePanel.tsx')));

for (const f of ['retailerPortal.mjs', 'retailerShopExtras.mjs', 'retailerUpdates.mjs', 'shopAsk.mjs']) {
  const code = read(`server/lib/${f}`).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  check(`${f} sends no office note`, !/completion_note|admin_decision_note|rejection_reason|payment_hold_reason|[ce]\.note\b/.test(code), code.match(/.*(completion_note|admin_decision_note|rejection_reason|payment_hold_reason|[ce]\.note\b).*/)?.[0]);
}

try {
  const order = Orders.createOrder({ firm: FIRM, retailerLedgerName: SHOP, createdBy: 'Office', orderDate: '2026-12-09', items: [{ stockItemName: 'Fan', quantity: 1, rate: 100, amount: 100 }] });
  const id = order.id;
  Orders.updateOrderFields(id, { status: 'Rejected', rejection_reason: SECRET });
  check('a typed reject reason stays in the office', Extras.orderExtras(id).reason === '', Extras.orderExtras(id));
  Orders.updateOrderFields(id, { rejection_reason: 'Not in stock' });
  check('a ready-made reject reason is shown', Extras.orderExtras(id).reason === 'Not in stock', Extras.orderExtras(id));

  const old = Credit.createHold({ firm: FIRM, retailerLedgerName: SHOP, holdReason: SECRET, outstandingAmount: 100, author: 'Office' });
  check('an old typed hold reason is "Payment due" for the shop', Reads.shopHoldReason({ told: CreditStore.holdShopReason(old.id), reason: SECRET }) === 'Payment due');
  check('a ready-made hold reason is shown', Reads.shopHoldReason({ told: '', reason: 'Cheque bounced' }) === 'Cheque bounced');
  CreditStore.setHoldShopReason(old.id, 'Please clear bill 129 first');
  check('a reason typed in a form that said so is shown', Reads.shopHoldReason({ told: CreditStore.holdShopReason(old.id), reason: SECRET }) === 'Please clear bill 129 first');

  const make = (extra) => CustomerOps.createComplaint({ firm: SERVICE_COMMON_FIRM, company: FIRM, retailerLedgerName: SHOP, customerName: SHOP, productName: 'Fan', author: 'Office', ...extra });
  const typed = make({ issueText: SECRET });
  const own = make({ issueText: 'Fan makes noise', author: 'Retailer app: 99999', sourceChannel: 'retailer_app' });
  const told = make({ issueText: 'Regulator is loose', shopReadsProblem: true });
  const handed = make({ issueText: `${SECRET} (from chat)`, author: 'Riya', sourceChannel: 'whatsapp' });
  const row = (c) => Extras.shopComplaints({ firm: FIRM, ledger: SHOP }, stageOf).find((r) => r.reference === c.reference);
  check('all four cases are in the shop\'s list', [typed, own, told, handed].every((c) => row(c)));
  check('the problem the office typed before stays inside', row(typed).problem === '' && row(handed).problem === '', [row(typed).problem, row(handed).problem]);
  check('the shop reads its own words, and a problem typed in a form that said so', row(own).problem === 'Fan makes noise' && row(told).problem === 'Regulator is loose');
  db.prepare("UPDATE service_complaints SET status='Closed', completion_note=?, closed_at=? WHERE id=?").run(`Deleted: ${SECRET}`, new Date().toISOString(), typed.id);
  db.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'completed','Assigned','Closed',?,'Office','staff',?)").run(typed.id, `Deleted: ${SECRET}`, new Date().toISOString());
  db.prepare("INSERT INTO complaint_events (complaint_id,event_type,note,actor_name,source_channel,created_at) VALUES (?,'remark',?,'Centre','service_centre',?)").run(typed.id, SECRET, new Date().toISOString());
  check('a closed complaint shows the plain state and no note', row(typed).stage === 'Resolved' && row(typed).closingNote === '' && !JSON.stringify(row(typed)).includes('owner said'), row(typed));
  const moved = CustomerOps.transitionComplaint({ firm: SERVICE_COMMON_FIRM, complaintId: own.id, status: 'Rejected', note: SECRET, author: 'Office', shopMessage: 'Out of guarantee: bought in 2021.' });
  check('a message typed for the shop is shown, the office note is not', moved.ok && row(own).closingNote === 'Out of guarantee: bought in 2021.' && !JSON.stringify(row(own)).includes('owner said'), [moved, row(own)]);

  const books = { key: FIRM, name: FIRM, ledgerByName: new Map([[normName(SHOP), { name: SHOP, isCustomer: true }]]) };
  const ad = withScopedWarehouse(books, () => Ads.createRequest({ firm: FIRM, retailerLedgerName: SHOP, requestedByName: 'Karan', itemType: 'Board', reason: SECRET }));
  Ads.decide(ad.id, { status: 'Rejected', note: SECRET, author: 'Boss' });
  let a = Ads.getRequest(ad.id);
  check('a salesman\'s reason and the decision note stay inside', Reads.shopBoardNote(a) === '' && Reads.shopBoardAnswer(a) === '' && a.admin_decision_note === SECRET);
  Ads.decide(ad.id, { status: 'Approved', note: SECRET, author: 'Boss', shopMessage: 'Board comes on Friday.' });
  a = Ads.getRequest(ad.id);
  check('the message for the shop is shown', Reads.shopBoardAnswer(a) === 'Board comes on Friday.');
  check('the shop reads the note it wrote itself', Reads.shopBoardNote({ requested_by_name: `Shop app: ${SHOP}`, reason: 'Old board fell' }) === 'Old board fell');
} finally {
  const ids = db.prepare('SELECT id FROM service_complaints WHERE retailer_ledger_name = ?').all(SHOP).map((r) => r.id);
  for (const i of ids) db.prepare('DELETE FROM complaint_events WHERE complaint_id = ?').run(i);
  for (const t of ['service_complaints', 'payment_holds', 'ad_requests', 'orders']) { try { db.prepare(`DELETE FROM ${t} WHERE retailer_ledger_name = ?`).run(SHOP); } catch {  } }
}

console.log(`\nshopReads: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => ` - ${f}`).join('\n')); process.exit(1); }
process.exit(0);
