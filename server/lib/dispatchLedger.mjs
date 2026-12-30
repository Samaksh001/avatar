import * as Orders from './orderManagementStore.mjs';
import * as Events from './salesTargetEvents.mjs';
import { appOrderNumber, packedQtyOf } from './dispatchProgress.mjs';

export function recordDispatchPoints(dispatch) {
  const number = appOrderNumber(dispatch?.order_number);
  if (!number || !dispatch.firm) return; 
  try {
    const order = Orders.listOrders({ firm: dispatch.firm }).find((o) => o.order_number === number);
    if (!order || ['Cancelled', 'Rejected'].includes(order.status)) return;
    Events.recordPackingCompleted({ order, dispatch, packedQty: packedQtyOf(dispatch) });
    Events.recordDispatched({ order, dispatch, dispatchedQty: Number(dispatch.dispatched_qty) || 0 });
  } catch (e) { console.error('[sales-target-ledger]', e); }
}

export function withDispatchPoints(result) {
  if (result?.ok) recordDispatchPoints(result.dispatch);
  return result;
}
