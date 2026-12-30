import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as Dispatch from './dispatchEngine.mjs';
import * as DispatchStore from './dispatchShortageStore.mjs';
import * as Shortage from './shortageEngine.mjs';
import * as Retailers from './retailerStore.mjs';
import { buildFeed } from './retailerUpdates.mjs';
import { shopHeldFor } from './billFlow.mjs';
import { appOrdersForIdentity, appOrderStatusText } from './whatsappToolsCore.mjs';
import * as SyncQueue from './syncQueue.mjs';
import { recordDispatchPoints } from './dispatchLedger.mjs';
import * as TargetEvents from './salesTargetEvents.mjs';
import * as Lifecycle from './billLifecycleStore.mjs';
import { _setFirmDbsForTest } from './billLifecycle.mjs';
import { configureLocalWarehouse } from './warehouseRuntime.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const FIRM = 'Unit Testing Co';
const db = new Database(':memory:');

withScopedMetaDb(db, () => {
  const made = OrderStore.createOrder({ firm: FIRM, retailerLedgerName: 'Dayal Kitchenmart', orderDate: '20261203', createdBy: 'tester', items: [
    { stockItemName: '20MM PVC Pipe Heavy', quantity: 30, unit: 'pcs', rate: 50, amount: 1500 },
    { stockItemName: '25MM Anchor', quantity: 1, unit: 'Bnd', rate: 200, amount: 200 },
  ] });
  db.prepare('UPDATE order_items SET approved_qty = ordered_qty').run();
  OrderStore.transitionStatus(made.id, 'Approved', { author: 'owner' });
  const no = made.orderNumber;

  let row = Dispatch.listOrders({ firm: FIRM, source: 'app' }).rows.find((r) => r.orderNumber === no);
  check('the approved order is in the packing list', row && row.status === 'Packing Pending', row);
  check('ordered shown per unit, not "31" (T43)', row.orderedText === '30 pc + 1 Bnd', row.orderedText);

  const detail = Dispatch.getOrderDetail({ firm: FIRM, orderNumber: no });
  check('the order sheet has its items (T113)', detail.items.length === 2 && detail.items[0].name === '20MM PVC Pipe Heavy', detail.items);
  const pipe = detail.items.find((i) => i.name.startsWith('20MM'));

  const short = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Godown Phone', baseUpdatedAt: row.updatedAt, items: [{ key: pipe.key, shortQty: 10, shortNote: 'sirf 20 hai' }] });
  check('short saved and stays in packing (T74)', short.ok && short.row.status === 'Packing Pending' && short.row.shortQty === 10, short);
  const shortages = Dispatch.appShortageLines(FIRM);
  check('the short line reaches Shortages (T138)', shortages.length === 1 && shortages[0].shortageQty === 10 && shortages[0].orderVoucherNo === no, shortages);

  const stale = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Office PC', baseUpdatedAt: row.updatedAt, status: 'Packed' });
  check('a save on an old copy is refused', stale.ok === false && stale.conflict === true && /changed this order/.test(stale.error), stale);

  row = short.row;
  const packed = Dispatch.updateStatus({ firm: FIRM, orderNumber: no, status: 'Packed', author: 'Godown Phone', baseUpdatedAt: row.updatedAt });
  check('mark packed saves the packer (T34)', packed.ok && packed.row.dispatcher === 'Godown Phone' && !!packed.row.packedAt, packed);
  check('undo is offered (T132)', packed.row.canUndo === true);
  const undone = Dispatch.undoLast({ firm: FIRM, orderNumber: no, author: 'Godown Phone', baseUpdatedAt: packed.row.updatedAt });
  check('undo puts it back to packing', undone.ok && undone.row.status === 'Packing Pending' && undone.row.shortQty === 10, undone);
  const again = Dispatch.updateStatus({ firm: FIRM, orderNumber: no, status: 'Packed', author: 'Godown Phone', baseUpdatedAt: undone.row.updatedAt });

  const road = Dispatch.updateTransport({ firm: FIRM, orderNumber: no, author: 'Godown Phone', baseUpdatedAt: again.row.updatedAt, patch: { lr_number: 'B-4471', status: 'In Transport' } });
  check('on the road with only an LR (T133)', road.ok && road.row.status === 'In Transport', road);
  check('sent 20 pc + 1 Bnd, 10 short (T9)', road.row.sentText === '20 pc + 1 Bnd' && road.row.pendingQty === 10, road.row);
  check('one status line (T17)', /^Part sent: .*10 pc short/.test(road.row.statusLine), road.row.statusLine);
  check('send time saved (T33)', !!road.row.lastSentAt && !!road.row.dispatchedAt, road.row);

  const marked = Shortage.updateShortageStatus({ firm: FIRM, orderNumber: shortages[0].orderNumber, itemName: shortages[0].itemName, patch: { recovery_status: 'Restocked', author: 'Office PC' } });
  DispatchStore.updateDispatch(FIRM, 'SO-OLD-1', { status: 'Packed', author: 'Godown Phone' }, { retailer: 'Dayal Kitchenmart' });
  const lines = Retailers.listActivity(FIRM, 'Dayal Kitchenmart').filter((a) => a.module === 'Dispatch' || a.module === 'Shortage');
  check('dispatch lines on the shop carry the dispatcher', lines.filter((a) => a.module === 'Dispatch').length >= 4 && lines.filter((a) => a.module === 'Dispatch').every((a) => a.author === 'Godown Phone'), lines.map((a) => `${a.action}: ${a.author}`));
  check('the shortage line carries who marked it', marked.ok && lines.filter((a) => a.module === 'Shortage').map((a) => a.author).join() === 'Office PC', { marked, lines: lines.map((a) => `${a.action}: ${a.author}`) });

  const idx = Dispatch.appDispatchIndex(FIRM).get(`${FIRM}::${no}`);
  check('the order screens read the same line', idx && idx.statusLine === road.row.statusLine && idx.stage === 'Dispatched', idx);

  const feedRows = Dispatch.listOrders({ firm: FIRM, withItems: true, source: 'app' }).rows;
  const feed = buildFeed({ dispatch: feedRows }, {});
  check('shop Updates says part sent and what is still to come (T10)', feed[0] && /^Part sent: /.test(feed[0].title) && /Still to come: 10 pc 20MM PVC Pipe Heavy/.test(feed[0].body || ''), feed[0]);
  const withOrder = [{ ...OrderStore.getOrder(made.id) }];
  Dispatch.attachDispatch(withOrder, FIRM);
  check('salesman / accountant order rows carry the same line (T17, T175)', withOrder[0].dispatch?.statusLine === road.row.statusLine, withOrder[0].dispatch);
  check('order detail carries it too', Dispatch.dispatchForOrder(OrderStore.getOrder(made.id))?.sentQty === 21);

  check('a bill not sent: the shop reads the picked reason, never the typed words',
    shopHeldFor({ status: 'Not Sent', issue_reason: 'Stock not ready: chhotu ne galat maal rakha' }) === 'Stock not ready'
    && shopHeldFor({ status: 'Not Sent', issue_reason: 'Other: party se jhagda' }) === ''
    && shopHeldFor({ status: 'Delivery Issue', issue_reason: 'party se jhagda' }) === 'Delivery problem, the office is sorting it out');

  const late = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'x', transport: { transport_date: '2026-12-03', expected_delivery_date: '2026-12-01' } });
  check('expected before transport date refused (T103)', late.ok === false && /before the transport date/.test(late.error), late);
  const over = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'x', items: [{ key: pipe.key, sentQty: 40 }] });
  check('more than ordered refused (T67)', over.ok === false && /Only 30 pc/.test(over.error), over);

  const NOTE = 'dukandar jhagda kar raha hai';
  const problem = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Godown Phone', baseUpdatedAt: road.row.updatedAt, status: 'Delivery Issue', issueReason: NOTE });
  check('staff still read the note', problem.ok && problem.row.statusLine.includes(NOTE), problem);
  const problemFeed = buildFeed({ dispatch: Dispatch.listOrders({ firm: FIRM, withItems: true, source: 'app' }).rows }, {});
  check('shop Updates says delivery problem, not delivered, without the note', /^Delivery problem: /.test(problemFeed[0]?.title) && /office is sorting it out/.test(problemFeed[0].body) && !JSON.stringify(problemFeed).includes(NOTE), problemFeed[0]);
  const who = { status: 'linked', authorizedRetailerLedgerId: 'x', authorizedFirm: FIRM, authorizedRetailerName: 'Dayal Kitchenmart' };
  const waOrder = appOrdersForIdentity(who).find((o) => o.order_number === no);
  check('WhatsApp status text says the same, without the note', appOrderStatusText(waOrder) === 'Delivery problem, the office is sorting it out (LR B-4471)' && !JSON.stringify(waOrder).includes(NOTE), waOrder?.dispatch);
  check('WhatsApp text of an order not in dispatch yet is unchanged', appOrderStatusText({ status: 'Submitted', dispatch: null }) === 'submitted and waiting for accountant approval');
  const fixed = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Godown Phone', baseUpdatedAt: problem.row.updatedAt, status: 'In Transport' });
  check('back on the road: WhatsApp says part sent', /^Part sent: .*\(LR B-4471\)$/.test(appOrderStatusText(appOrdersForIdentity(who).find((o) => o.order_number === no))), fixed);

  const delivered = Dispatch.updateStatus({ firm: FIRM, orderNumber: no, status: 'Delivered', author: 'Godown Phone', baseUpdatedAt: fixed.row.updatedAt });
  check('delivered keeps the part numbers', delivered.ok && delivered.row.status === 'Delivered' && delivered.row.pendingQty === 10, delivered);

  configureLocalWarehouse({ listCompanies: () => ({ companies: [{ key: FIRM, name: FIRM }] }), getWarehouse: () => null, resolveWarehouses: () => [] }); // the queue takes work only for a company it knows
  const queued = SyncQueue.enqueueOne({ clientId: 'phone', idempotencyKey: 'disp-1', entityType: 'dispatch_save', firm: FIRM, userId: 1, userName: 'Godown Phone', role: 'Admin',
    payload: { firm: FIRM, orderNumber: no, transport: { vehicle_number: 'UK06AB1234' } } });
  check('offline dispatch save replays', queued.status === 'Synced' && queued.result?.ok === true, queued);
  const points = (stage) => TargetEvents.sumGroupImpact(`dispatch:${made.id}:${stage}`).amount;
  check('and earns the same packing and dispatch points as a live save', points('packing') === 1151.61 && points('dispatch') === 1151.61, [points('packing'), points('dispatch')]);
  const saved = db.prepare('SELECT * FROM dispatches WHERE order_number = ?').get(`APP-${no}`);
  check('mark packed saved how many were packed', saved.packed_qty === 21, saved.packed_qty);
  recordDispatchPoints(saved);
  check('the same state twice adds nothing', points('packing') === 1151.61);
  recordDispatchPoints({ ...saved, packed_at: null, packed_qty: 0, dispatched_at: null, dispatched_qty: 0 });
  check('a step back takes the points back', points('packing') === 0 && points('dispatch') === 0, [points('packing'), points('dispatch')]);
  const truck = Dispatch.listOrders({ firm: FIRM, source: 'app', search: 'UK06 AB 1234' }).rows.length;
  check('search finds the truck number (T188)', truck === 1, truck);

  const search = Dispatch.listOrders({ firm: FIRM, source: 'app', search: 'b 4471' }).rows.length;
  check('search finds the LR with or without spaces (T188)', search === 1, search);
  const ov = Dispatch.getOverview({ firm: FIRM, source: 'app' }).cards;
  check('dispatched today counts the send (T33)', ov.dispatchedToday === 1, ov);

  const books = { key: 'unit', name: FIRM, ledgersArr: [], stockSummary: [], salesOrders: [], itemMeta: new Map([['switch', { unit: 'Pcs' }]]) };
  configureLocalWarehouse({ listCompanies: () => ({ companies: [books] }), getWarehouse: () => books, resolveWarehouses: () => [books] });
  _setFirmDbsForTest(() => []);
  Lifecycle.insertConfirmation({ firm: FIRM, externalKey: 'guid-635', voucherNumber: 'OCT/635', voucherDate: '20261020', party: 'Kumar Store',
    originalItems: [{ name: 'Switch', qty: 1258, amount: 12580 }], finalItems: [{ name: 'Switch', qty: 245, amount: 2450 }] });
  const tally = () => Dispatch.listOrders({ firm: FIRM, source: 'tally' }).rows.find((r) => r.orderNumber === 'guid-635');
  check('part-billed Tally order reads part sent with the billed pieces', tally().status === 'Partially Dispatched' && tally().dispatchedQty === 245 && tally().pendingQty === 1013, tally());
  check('home counts it', Dispatch.getOverview({ firm: FIRM, source: 'tally' }).cards.partialDispatches === 1);
  const lr = Dispatch.saveOrder({ firm: FIRM, orderNumber: 'guid-635', author: 'Office PC', transport: { lr_number: 'LR-9' } });
  check('adding only an LR keeps its status', lr.ok && lr.row.status === 'Partially Dispatched' && lr.row.dispatchedQty === 245, lr);
  const done = Dispatch.saveOrder({ firm: FIRM, orderNumber: 'guid-635', author: 'Office PC', status: 'Delivered' });
  check('delivered never counts more than the bill', done.ok && done.row.status === 'Delivered' && done.row.dispatchedQty === 245 && done.row.pendingQty === 1013, done);
  const back = Dispatch.undoLast({ firm: FIRM, orderNumber: 'guid-635', author: 'Office PC' });
  check('undo puts part sent back', back.ok && back.row.status === 'Partially Dispatched', back);
});

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
