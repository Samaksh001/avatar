import * as Dispatch from '../../../server/lib/dispatchEngine.mjs';
import * as Shortage from '../../../server/lib/shortageEngine.mjs';
import * as BillLifecycle from '../../../server/lib/billLifecycle.mjs';
import * as BillHolds from '../../../server/lib/billLifecycleStore.mjs';
import * as BillFlow from '../../../server/lib/billFlow.mjs';
import * as Board from '../../../server/lib/dispatchBoard.mjs';
import * as Plan from '../../../server/lib/dispatchPlanStore.mjs';
import * as Orders from '../../../server/lib/orderManagement.mjs';
import * as SalesTargetEvents from '../../../server/lib/salesTargetEvents.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { withScopedFirmDbs } from '../../../server/lib/sourceDbRuntime.mjs';
import { actorHasCapability } from './legacyPermissionBridge.mjs';

const PATHS = new Set([
  '/api/dispatch/overview',
  '/api/dispatch/orders',
  '/api/dispatch/transport-report',
  '/api/dispatch/dispatcher-performance',
  '/api/dispatch/retailer-wise',
  '/api/dispatch/firm-wise',
  '/api/dispatch/pending-bills',
  '/api/dispatch/bills',
  '/api/dispatch/bills/detail',
  '/api/dispatch/board',
  '/api/dispatch/bill-timeline',
  '/api/dispatch/delay-reasons',
  '/api/shortages/overview',
  '/api/shortages',
  '/api/shortages/lost-revenue',
  '/api/shortages/recovered',
  '/api/shortages/breakdown'
]);
const PLAN_WRITE_PATHS = new Set([
  '/api/dispatch/plan/hold',
  '/api/dispatch/plan/release',
  '/api/dispatch/plan/reschedule',
  '/api/dispatch/plan/explain',
]);
export const isDispatchShortageWritePath = (pathname) =>
  /^\/api\/dispatch\/[^/]+\/(status|transport|packing)$/.test(pathname) ||
  pathname === '/api/dispatch/pending-bills/hold' || pathname === '/api/dispatch/pending-bills/release' ||
  pathname === '/api/dispatch/bills/mark' ||
  PLAN_WRITE_PATHS.has(pathname) ||
  pathname === '/api/shortages/status';
function maybeRecordPackingLedgerEvents(firm, orderNumber, dispatch) {
  if (!dispatch) return;
  try {
    const order = Orders.listOrders({ firm }).rows.find((o) => o.order_number === orderNumber);
    if (!order) return;
    if (Number(dispatch.packed_qty || 0) > 0) SalesTargetEvents.recordPackingCompleted({ order, dispatch, packedQty: Number(dispatch.packed_qty || 0) });
    if (Number(dispatch.dispatched_qty || 0) > 0) SalesTargetEvents.recordDispatched({ order, dispatch, dispatchedQty: Number(dispatch.dispatched_qty || 0) });
  } catch (error) { console.error('[sales-target-ledger]', error); }
}

export function isDispatchShortageReadPath(pathname) {
  return PATHS.has(pathname) || /^\/api\/dispatch\/orders\/[^/]+$/.test(pathname);
}

const tallyFirm = (warehouse, requested) => warehouse?.name || requested;
const needBooks = (warehouse) => { if (!warehouse) throw new Error('This company has no Tally data on the cloud yet.'); return warehouse; };
const fullScope = (database, warehouse, run) => withScopedWarehouse(warehouse, () => withScopedFirmDbs([{ key: warehouse.key, firm: warehouse.name, db: database }], run));

export function queryDispatchShortageRead({ database, warehouse, url }) {
  if (!isDispatchShortageReadPath(url.pathname)) return undefined;
  const firm = String(url.searchParams.get('firm') || '').trim();
  if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  const books = tallyFirm(warehouse, firm);

  return withScopedMetaDb(database, () => {
    if (url.pathname === '/api/dispatch/bills') return BillFlow.listBills([needBooks(warehouse)], { search: url.searchParams.get('search') || '', status: url.searchParams.get('status') || '' });
    if (url.pathname === '/api/dispatch/bills/detail') return BillFlow.billDetail([needBooks(warehouse)], { key: url.searchParams.get('key') || '' });
    if (url.pathname === '/api/dispatch/overview') { const source = url.searchParams.get('source'); return source === 'app' ? Dispatch.getOverview({ firm, source }) : fullScope(database, warehouse, () => Dispatch.getOverview({ firm, source })); }
    if (url.pathname === '/api/dispatch/orders') { const source = url.searchParams.get('source'); const args = { firm, status: url.searchParams.get('status'), search: url.searchParams.get('search'), source }; return source === 'app' ? Dispatch.listOrders(args) : fullScope(database, warehouse, () => Dispatch.listOrders(args)); }
    const detail = url.pathname.match(/^\/api\/dispatch\/orders\/([^/]+)$/);
    if (detail) return fullScope(database, warehouse, () => Dispatch.getOrderDetail({ firm, orderNumber: decodeURIComponent(detail[1]), party: url.searchParams.get('party') || '' }));
    if (url.pathname === '/api/dispatch/transport-report') return fullScope(database, warehouse, () => Dispatch.getTransportReport({ firm }));
    if (url.pathname === '/api/dispatch/dispatcher-performance') return fullScope(database, warehouse, () => Dispatch.getDispatcherPerformance({ firm }));
    if (url.pathname === '/api/dispatch/retailer-wise') return fullScope(database, warehouse, () => Dispatch.getRetailerWiseDispatch({ firm }));
    if (url.pathname === '/api/dispatch/firm-wise') return fullScope(database, warehouse, () => Dispatch.getFirmWiseDispatch({ firm }));
    if (url.pathname === '/api/shortages/overview') return fullScope(database, warehouse, () => Shortage.getOverview({ firm: books }));
    if (url.pathname === '/api/shortages') return fullScope(database, warehouse, () => Shortage.listShortages({ firm: books, status: url.searchParams.get('status') }));
    if (url.pathname === '/api/shortages/lost-revenue') return fullScope(database, warehouse, () => Shortage.getLostRevenue({ firm: books }));
    if (url.pathname === '/api/shortages/recovered') return fullScope(database, warehouse, () => Shortage.getRecovered({ firm: books }));
    if (url.pathname === '/api/shortages/breakdown') return fullScope(database, warehouse, () => Shortage.getShortageBreakdown({ firm: books, dimension: url.searchParams.get('dimension'), status: url.searchParams.get('status') }));
    if (url.pathname === '/api/dispatch/pending-bills') return fullScope(database, warehouse, () => ({ rows: BillLifecycle.listPendingBills(books) }));
    if (url.pathname === '/api/dispatch/board') return fullScope(database, warehouse, () => Board.getBoard({ firm: books, asOf: url.searchParams.get('asOf') || undefined }));
    if (url.pathname === '/api/dispatch/bill-timeline') return fullScope(database, warehouse, () => Board.getBillTimeline({ firm: books, externalKey: url.searchParams.get('externalKey') }));
    if (url.pathname === '/api/dispatch/delay-reasons') return fullScope(database, warehouse, () => Board.getDelayReasons({ firm: books }));
    throw new Error('Unsupported dispatch compatibility path');
  });
}

export function queryDispatchShortageWrite({ database, warehouse, pathname, body, actor }) {
  if (!isDispatchShortageWritePath(pathname)) return undefined;
  const firm = String(body?.firm || '').trim(); if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  const author = String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
  const books = tallyFirm(warehouse, firm);
  return withScopedMetaDb(database, () => {
    if (pathname === '/api/dispatch/bills/mark') {
      if (!actorHasCapability(actor, 'manageDispatch')) throw new Error('Not permitted');
      return fullScope(database, needBooks(warehouse), () => BillFlow.markBill([warehouse], { key: String(body?.key || '').trim(), sent: body?.sent === true, reasonCode: body?.reasonCode, note: body?.note, vehicleNumber: body?.vehicleNumber, transporterName: body?.transporterName, lrNumber: body?.lrNumber, author }));
    }
    if (pathname === '/api/dispatch/pending-bills/hold') { if (!actorHasCapability(actor, 'manageCreditControl')) throw new Error('Not permitted'); return BillHolds.holdBill({ firm: books, externalKey: body?.externalKey, voucherNumber: body?.voucherNumber, party: body?.party, reason: body?.reason, author }); }
    if (pathname === '/api/dispatch/pending-bills/release') { if (!actorHasCapability(actor, 'manageCreditControl')) throw new Error('Not permitted'); return BillHolds.releaseBill({ firm: books, externalKey: body?.externalKey, author, note: body?.note }); }
    if (PLAN_WRITE_PATHS.has(pathname)) {
      if (!actorHasCapability(actor, 'manageDispatch')) throw new Error('Not permitted');
      const externalKey = String(body?.externalKey || '').trim();
      if (!externalKey) throw new Error('externalKey is required.');
      const args = { firm: books, externalKey, reasonCode: body?.reasonCode, note: body?.note, author };
      if (pathname === '/api/dispatch/plan/hold') return Plan.holdPlan(args);
      if (pathname === '/api/dispatch/plan/release') return Plan.releasePlan(args);
      if (pathname === '/api/dispatch/plan/explain') return Plan.explainRoll(args);
      return Plan.reschedulePlan({ ...args, toDate: body?.toDate });
    }
    if (!actorHasCapability(actor, 'manageDispatch') && !actorHasCapability(actor, 'manageCreditControl')) throw new Error('Not permitted');
    if (pathname === '/api/shortages/status') return fullScope(database, warehouse, () => Shortage.updateShortageStatus({ firm: books, orderNumber: body?.orderNumber, itemName: body?.itemName, patch: body?.patch || {} }));
    const m = pathname.match(/^\/api\/dispatch\/([^/]+)\/(status|transport|packing)$/);
    const orderNumber = decodeURIComponent(m[1]);
    return fullScope(database, warehouse, () => {
      if (m[2] === 'transport') return Dispatch.updateTransport({ firm, orderNumber, patch: body?.patch || {}, author });
      const result = m[2] === 'status'
        ? Dispatch.updateStatus({ firm, orderNumber, status: body?.status, author })
        : Dispatch.updatePacking({ firm, orderNumber, packedQty: body?.packedQty, dispatchedQty: body?.dispatchedQty, author });
      if (result.ok) maybeRecordPackingLedgerEvents(firm, orderNumber, result.dispatch);
      return result;
    });
  });
}