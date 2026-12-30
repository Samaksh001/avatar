import { getPendingOrders, getOrderStatus, getDispatchStatus } from './whatsappTools.mjs';
import { filterRowsBySalesmanScope } from './retailerAssignment.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import { openMetaDb } from './metaDb.mjs';

const TAG = 'WA-ORDER-HANDOFF-TEST';
const firm = `${TAG} Firm`;
const retailer = `${TAG} Retailer`;
const orderNumber = 'SO-WA-HANDOFF-TEST';
const directOwner = 987654321;
let pass = 0;
const failures = [];
function check(name, condition, detail) {
  if (condition) { pass += 1; console.log('  PASS', name); }
  else { failures.push(name); console.log('  FAIL', name, detail === undefined ? '' : `-> ${JSON.stringify(detail)}`); }
}

OrderStore.listOrders({ firm });
const db = openMetaDb();
let orderId = null;
const ownIdentity = {
  status: 'linked',
  authorizedFirm: firm,
  authorizedRetailerLedgerId: Buffer.from(`${firm}::${retailer}`).toString('base64url'),
  authorizedRetailerName: retailer,
};
const otherIdentity = { ...ownIdentity, authorizedRetailerLedgerId: Buffer.from(`${firm}::${TAG} Other Retailer`).toString('base64url'), authorizedRetailerName: `${TAG} Other Retailer` };

console.log('\nWhatsApp -> app order -> retailer/status/dispatch hand-off');
try {
  const now = new Date().toISOString();
  const result = db.prepare(`INSERT INTO orders
    (order_number, firm, tally_company_name, retailer_ledger_name, salesman, salesman_user_id,
     order_date, status, subtotal, total_qty, total_amount, outstanding_amount, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      orderNumber, firm, firm, retailer, 'Unmapped legacy group', directOwner,
      '20260802', 'Submitted', 1234, 7, 1234, 0, TAG, now, now,
    );
  orderId = Number(result.lastInsertRowid);

  const ownPending = getPendingOrders({ identity: ownIdentity });
  check('own retailer sees the submitted app order in pending orders', ownPending.ok && ownPending.data.appOrders.some((order) => order.order_number === orderNumber), ownPending);
  check('own retailer sees accountant-review wording', ownPending.text.includes('awaiting accountant approval'), ownPending.text);

  const ownStatus = getOrderStatus({ identity: ownIdentity, requestedOrderNumber: orderNumber });
  check('own retailer can query its exact SO number', ownStatus.ok && ownStatus.data?.order?.order_number === orderNumber, ownStatus);
  check('own order status states it is awaiting accountant approval', ownStatus.text.includes('waiting for accountant approval'), ownStatus.text);

  const ownDispatch = getDispatchStatus({ identity: ownIdentity, requestedOrderNumber: orderNumber });
  check('dispatch status does not invent a shipment before approval', ownDispatch.ok && ownDispatch.data?.appOrder?.order_number === orderNumber && ownDispatch.text.includes('Dispatch is not scheduled until accountant approval'), ownDispatch);

  const otherStatus = getOrderStatus({ identity: otherIdentity, requestedOrderNumber: orderNumber });
  check('another retailer cannot discover this app order', otherStatus.ok && otherStatus.data === null && otherStatus.text.includes('No order'), otherStatus);

  const scoped = filterRowsBySalesmanScope([{ salesman_user_id: directOwner, salesman: 'Unmapped legacy group' }], [directOwner]);
  const blocked = filterRowsBySalesmanScope([{ salesman_user_id: directOwner, salesman: 'Unmapped legacy group' }], [directOwner + 1]);
  check('assigned salesperson sees direct app-native ownership', scoped.length === 1, scoped);
  check('other salesperson cannot see direct app-native ownership', blocked.length === 0, blocked);
} finally {
  if (orderId !== null) db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
}

console.log(`\norderHandoff: ${pass} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);