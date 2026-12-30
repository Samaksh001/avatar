import * as Retailer from './retailer360.mjs';
import * as Orders from './orderManagement.mjs';
import * as SchemeStore from './schemeStore.mjs';
import * as DispatchEngine from './dispatchEngine.mjs';
import { shopStatusLine } from './dispatchProgress.mjs';

const DENIAL_TEXT = 'I can only help with the account linked to this WhatsApp number. For any account change, please contact the Avatar team.';

function guard(identity) {
  if (identity && identity.status === 'linked' && identity.authorizedRetailerLedgerId && identity.authorizedFirm) return null;
  return { ok: false, authorized: false, text: DENIAL_TEXT, data: null };
}

function view(identity) {
  try { return Retailer.getRetailer({ id: identity.authorizedRetailerLedgerId }); }
  catch { return { ok: false, error: 'authorized retailer data is unavailable' }; }
}
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

export function appOrdersForIdentity(identity) {
  try {
    const rows = Orders.listOrders({
      firm: identity.authorizedFirm,
      retailerLedgerName: identity.authorizedRetailerName,
    }).rows || [];
    return DispatchEngine.attachDispatch(rows.map((order) => ({ ...order })), identity.authorizedFirm).map((order) => ({
      ...order,
      source: 'app',
      no: order.order_number,
      orderNumber: order.order_number,
      date: order.order_date,
      dispatch: shopDispatch(order.dispatch),
    }));
  } catch { return []; }
}
function shopDispatch(d) {
  if (!d) return null;
  const how = [d.transporterName, d.lrNumber && `LR ${d.lrNumber}`].filter(Boolean).join(', ');
  return { status: d.status, line: shopStatusLine(d.status, d.statusLine) + (how && GOODS_LEFT.has(d.status) ? ` (${how})` : '') };
}
const GOODS_LEFT = new Set(['Partially Dispatched', 'Dispatched', 'In Transport', 'Delivery Issue']);
const DISPATCH_STAGE = new Set(['Approved', 'Partially Approved', 'Shortage Pending', 'Sent to Dispatch']);

export function orderNumberOf(order) { return String(order?.no || order?.orderNumber || order?.order_number || ''); }
export function appOrderStatusText(order) {
  if (DISPATCH_STAGE.has(order.status) && order.dispatch?.line) return order.dispatch.line;
  switch (order.status) {
    case 'Draft': return 'saved as a draft and waiting for staff submission';
    case 'Submitted': return 'submitted and waiting for accountant approval';
    case 'Approved': return 'approved and ready for dispatch scheduling';
    case 'Partially Approved': return 'partially approved; the Avatar team will confirm the approved quantities';
    case 'Payment Hold': return 'on payment hold; the Avatar team will contact you';
    case 'Shortage Pending': return 'under stock review; the Avatar team will confirm availability';
    case 'Sent to Dispatch': return 'sent to the dispatch team';
    case 'Cancelled': return 'cancelled';
    case 'Rejected': return 'not approved; the Avatar team will contact you';
    default: return order.status || 'on record';
  }
}

export function getOutstanding({ identity }) {
  const denied = guard(identity); if (denied) return denied;
  const v = view(identity); if (!v.ok) return { ok: false, authorized: true, text: 'No account data found right now. Please contact the Avatar team.', data: null };
  const out = v.retailer.outstanding ?? v.retailer.closing ?? 0;
  return { ok: true, authorized: true, text: `Your current outstanding balance is ${inr(out)}.`, data: { outstanding: out, retailer: identity.authorizedRetailerName } };
}

export function getPendingOrders({ identity }) {
  const denied = guard(identity); if (denied) return denied;
  const v = view(identity);
  const tallyOrders = v.ok ? (v.orders || []) : [];
  const appOrders = appOrdersForIdentity(identity).filter((order) => !['Rejected', 'Cancelled'].includes(order.status));
  const orders = [...appOrders, ...tallyOrders];
  if (!orders.length) return { ok: true, authorized: true, text: 'No pending orders on your account.', data: { orders: [], appOrders: [] } };

  const awaitingApproval = appOrders.filter((order) => order.status === 'Submitted' || order.status === 'Draft');
  const latest = orders[0];
  const parts = [];
  if (awaitingApproval.length) parts.push(`${awaitingApproval.length} Avatar order(s) awaiting accountant approval`);
  if (tallyOrders.length) parts.push(`${tallyOrders.length} Tally order(s) on record`);
  if (!parts.length) parts.push(`${appOrders.length} Avatar order(s) on record`);
  return {
    ok: true,
    authorized: true,
    text: `You have ${parts.join(' and ')}. Latest: ${orderNumberOf(latest)} (${latest.date || 'date not available'}).`,
    data: { orders, appOrders },
  };
}

export function getDispatchStatus({ identity, requestedOrderNumber }) {
  const denied = guard(identity); if (denied) return denied;
  const v = view(identity);
  const dispatch = v.ok ? ((v.pending && v.pending.dispatch) || []) : [];
  const appOrders = appOrdersForIdentity(identity).filter((order) => !['Rejected', 'Cancelled'].includes(order.status));
  if (requestedOrderNumber) {
    const q = String(requestedOrderNumber).trim().toLowerCase();
    const appHit = appOrders.find((order) => orderNumberOf(order).toLowerCase() === q);
    if (appHit) {
      return {
        ok: true,
        authorized: true,
        text: `Order ${orderNumberOf(appHit)}: ${appOrderStatusText(appHit)}. ${appHit.status === 'Submitted' ? 'Dispatch is not scheduled until accountant approval.' : ''}`.trim(),
        data: { dispatch: [], appOrder: appHit },
      };
    }
    const tallyHit = dispatch.filter((order) => orderNumberOf(order).toLowerCase() === q);
    if (!tallyHit.length) return { ok: true, authorized: true, text: `No dispatch for order ${requestedOrderNumber} was found on your account.`, data: { dispatch: [] } };
    return { ok: true, authorized: true, text: `Order ${orderNumberOf(tallyHit[0])}: ${shopStatusLine(tallyHit[0].status, tallyHit[0].statusLine) || 'on record'}.`, data: { dispatch: tallyHit } };
  }
  const pendingTally = dispatch.filter((order) => order.status !== 'Delivered' && order.status !== 'Cancelled');
  const awaitingApproval = appOrders.filter((order) => order.status === 'Submitted' || order.status === 'Draft');
  const approved = appOrders.filter((order) => ['Approved', 'Partially Approved', 'Sent to Dispatch'].includes(order.status));
  const onRoad = approved.filter((order) => GOODS_LEFT.has(order.dispatch?.status));
  const dispatchReady = approved.filter((order) => !onRoad.includes(order) && !['Delivered', 'Returned', 'Cancelled'].includes(order.dispatch?.status));
  const inProgress = pendingTally.filter((order) => order.source !== 'app').length + onRoad.length;
  const parts = [];
  if (inProgress) parts.push(`${inProgress} dispatch(es) in progress`);
  if (dispatchReady.length) parts.push(`${dispatchReady.length} app order(s) ready for dispatch scheduling`);
  if (awaitingApproval.length) parts.push(`${awaitingApproval.length} app order(s) awaiting accountant approval`);
  const text = parts.length ? `You have ${parts.join(' and ')}.` : 'No dispatches are currently pending for your account.';
  return { ok: true, authorized: true, text, data: { dispatch, appOrders } };
}

export function getShortageItems({ identity }) {
  const denied = guard(identity); if (denied) return denied;
  const v = view(identity); if (!v.ok) return { ok: false, authorized: true, text: 'No shortage data found.', data: null };
  const sh = (v.pending && v.pending.shortages) || [];
  const text = sh.length ? `Short-supplied items on your recent orders:\n${sh.slice(0, 10).map((s) => `• ${s.item} — ${s.shortageQty}`).join('\n')}` : 'No shortages on your recent orders.';
  return { ok: true, authorized: true, text, data: { shortages: sh } };
}

export function getActiveSchemes({ identity }) {
  const denied = guard(identity); if (denied) return denied;
  let schemes = [];
  try { schemes = SchemeStore.listSchemes({ firm: identity.authorizedFirm, status: 'Active' }) || []; } catch { schemes = []; }
  const text = schemes.length ? `Active schemes:\n${schemes.slice(0, 8).map((s) => `• ${s.name || s.scheme_name || s.title}`).join('\n')}` : 'No active schemes right now. Ask the Avatar team for the latest offers.';
  return { ok: true, authorized: true, text, data: { schemes } };
}
