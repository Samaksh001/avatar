import * as Iam from './iamDirectory.mjs';
import { salesmanUserIdsFor } from './partyNotify.mjs';
import { normName } from './util.mjs';
import { sameBusiness } from './companyFamily.mjs';

import { SHOP_ORDER_AUTHOR } from './orderQueues.mjs';
export { SHOP_ORDER_AUTHOR };

export function inr(n) {
  const v = Math.round(Number(n) || 0);
  return `₹${v.toLocaleString('en-IN')}`;
}

export function rolesWith(capability) {
  try { return Iam.ROLES.filter((r) => !!Iam.getPermissionsForRole(r)?.[capability]); } catch { return []; }
}

function usersById() {
  try { return new Map(Iam.listUsers().filter((u) => u.active).map((u) => [Number(u.id), u])); } catch { return new Map(); }
}

export function seniorsOf(userIds, users = usersById()) {
  const out = new Set();
  for (const id of userIds || []) {
    const s = users.get(Number(id))?.seniorSalesmanId;
    if (s && users.has(Number(s))) out.add(Number(s));
  }
  return [...out];
}

export function orderSalesmen(order) {
  if (!order) return [];
  if (order.salesman_user_id) return [Number(order.salesman_user_id)];
  try { return salesmanUserIdsFor(order.firm, order.retailer_ledger_name, order.salesman).map(Number); } catch { return []; }
}

export function ringBell({ roles = [], userIds = [], note }) {
  const told = { roles: [], users: [] };
  if (!note || !note.title) return told;
  const roleSet = new Set((roles || []).filter(Boolean));
  for (const role of roleSet) {
    try { Iam.notify({ ...note, userId: null, roleTarget: role }); told.roles.push(role); } catch {  }
  }
  const users = usersById();
  const seen = new Set();
  for (const raw of userIds || []) {
    const id = Number(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const u = users.get(id);
    if (!u || roleSet.has(u.role)) continue;
    try { Iam.notify({ ...note, roleTarget: null, userId: id }); told.users.push(id); } catch {  }
  }
  return told;
}

let shopNotifier = null;
export function setShopNotifier({ listAccounts, notifyShop } = {}) {
  shopNotifier = typeof listAccounts === 'function' && typeof notifyShop === 'function' ? { listAccounts, notifyShop } : null;
}
export function ringShop({ firm, party, title, body, link = '/r/orders' }) {
  if (!shopNotifier || !party) return 0;
  let n = 0;
  try {
    const want = normName(party);
    for (const a of shopNotifier.listAccounts() || []) {
      if (!a.active || normName(a.ledger_name) !== want) continue;
      if (firm && a.firm !== firm && !sameBusiness(a.firm, firm)) continue;
      shopNotifier.notifyShop(a.id, title, body, link); n++;
    }
  } catch {  }
  return n;
}

function orderNote(order, title, message, priority = 'Normal', module = 'Orders') {
  return { firm: order.firm, title, message, module, entityType: 'order', entityId: order.id, priority, party: order.retailer_ledger_name };
}

export function byShop(order) {
  return SHOP_ORDER_AUTHOR.test(String(order?.created_by || ''));
}

export function bellNewOrder(order) {
  if (!order) return null;
  const salesmen = orderSalesmen(order);
  const shopOwn = byShop(order);
  const risky = ['Hold Suggested', 'Not Ready'].includes(order.payment_status) ||order.stock_check_status === 'Shortage Risk';
  const what = `${order.order_number} · ${order.retailer_ledger_name} · ${inr(order.total_amount)}`;
  const toApprove = ringBell({
    roles: rolesWith('approveOrders'),
    userIds: seniorsOf(salesmen),
    note: orderNote(order, shopOwn ? 'New order from the shop app, to approve' : 'New order to approve', `${what}${risky ? ' · check payment / stock' : ''}`, risky ? 'High' : 'Normal'),
  });
  let salesman = { roles: [], users: [] };
  if (shopOwn) {
    salesman = ringBell({ userIds: salesmen, note: orderNote(order, `${order.retailer_ledger_name} ordered ${inr(order.total_amount)} from the app`, `${order.order_number} · sent by the shop itself. It waits for approval.`) });
  }
  return { toApprove, salesman };
}

export function bellDispatched({ order, firm, orderNumber, party, salesman, status, dispatchedQty, totalQty, lr, onTheRoad = false }) {
  const f = order?.firm || firm;
  const shop = order?.retailer_ledger_name || party;
  const num = order?.order_number || orderNumber;
  const part = status === 'Partially Dispatched';
  const qty = part && totalQty ? ` (${dispatchedQty} of ${totalQty})` : '';
  const title = part ? `Order partly dispatched${qty}` : onTheRoad ? 'Order on the road' : 'Order dispatched';
  const message = `${num} · ${shop || ''}${lr ? ` · LR ${lr}` : ''}${part ? ' · the rest is still to go' : ''}`;
  const salesmen = order ? orderSalesmen(order) : (() => { try { return salesmanUserIdsFor(f, shop, salesman).map(Number); } catch { return []; } })();
  const note = { firm: f, title, message, module: 'Dispatch', entityType: 'dispatch', entityId: num, priority: 'Normal', party: shop };
  const told = ringBell({ roles: ['Accountant'], userIds: salesmen, note });
  const shopTold = ringShop({ firm: f, party: shop, title: part ? 'Part of your order is on the way' : 'Your order is on the way', body: `${num}${qty}${lr ? ` · LR ${lr}` : ''}` });
  return { ...told, shop: shopTold };
}
