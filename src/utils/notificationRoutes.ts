import type { NotificationRow } from '../types/iam';
import { retailerIdFor } from '../mobile/retailerId';

export const NOTIFICATION_MODULE_ROUTES: Record<string, string> = {
  Orders: '/order-management',
  Task: '/tasks',
  Scheme: '/schemes',
  Advertisement: '/advertisement',
  'Credit Control': '/credit-control',
  'Field Force': '/field-force',
  Dispatch: '/dispatch-shortage',
  Shortage: '/dispatch-shortage',
  'AI Command Centre': '/ai-command-centre',
  'WhatsApp Connect': '/whatsapp-connect',
  'Sales Targets': '/sales-targets',
};

export function notificationRoute(module: string | null): string | null {
  return module ? NOTIFICATION_MODULE_ROUTES[module] || null : null;
}


export type NotificationTarget =
  | { type: 'order'; label: string; orderId: number; firm: string }
  | { type: 'link'; label: string; to: string };

function shopHref(firm: string, party: string, tab?: string): string {
  return `/retailer-360/${encodeURIComponent(retailerIdFor(firm, party))}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
}

const SHOP_TAB: Record<string, string> = {
  order_new: 'Orders & Dispatch', order_update: 'Orders & Dispatch', order_tally: 'Orders & Dispatch',
  bill_dispatched: 'Orders & Dispatch', bill_held: 'Orders & Dispatch', bill_released: 'Orders & Dispatch',
  dispatch: 'Orders & Dispatch', shortage: 'Orders & Dispatch',
  promise: 'Outstanding & Promises', hold: 'Outstanding & Promises',
  statement: 'Account Statement', visit_flagged: 'Timeline', complaint: 'Complaints',
};

function shopAppTargets(n: NotificationRow, admin: boolean): NotificationTarget[] {
  const kind = n.kind || '';
  const title = n.title || '';
  const shop = n.party || '';
  if (kind === 'shop_better' && admin) {
    const id = title.match(/\(BE-(\d+)\)|for BE-(\d+)/);
    const reportId = id ? id[1] || id[2] : '';
    return [{ type: 'link', label: 'Open the report', to: `/retailer-app?tab=better${reportId ? `&report=${reportId}` : ''}` }];
  }
  if (kind === 'shop_request') {
    const item = (title.match(/ asked for an? (.+)$/) || [])[1] || '';
    const p = new URLSearchParams({ tab: 'Requests' });
    if (shop) p.set('shop', shop);
    if (item) p.set('item', item);
    if (n.firm) p.set('firm', n.firm);
    return [{ type: 'link', label: 'Open the request', to: `/advertisement?${p.toString()}` }];
  }
  if (kind === 'shop_message' && admin) {
    return [{ type: 'link', label: 'Open the chat', to: `/retailer-app?tab=chats${shop ? `&shop=${encodeURIComponent(shop)}` : ''}` }];
  }
  return [];
}

const isArrived = (n: NotificationRow) => /^back in stock/i.test(n.title || '');

export function notificationTargets(n: NotificationRow, opts: { admin?: boolean } = {}): NotificationTarget[] {
  const out: NotificationTarget[] = shopAppTargets(n, !!opts.admin);
  const kind = n.kind || '';
  const firm = n.firm || '';
  const orderId = Number(n.entityId);
  if ((n.entityType === 'order' || n.entityType === 'order_tally_export') && Number.isInteger(orderId) && orderId > 0 && firm) {
    out.push({ type: 'order', label: 'Open order', orderId, firm });
  }
  if (kind === 'visit_flagged' && n.entityId) out.push({ type: 'link', label: n.done ? 'See the review' : 'Review visit', to: `/field-force?tab=review&visit=${encodeURIComponent(n.entityId)}` });
  if (kind === 'wa_reply') out.push({ type: 'link', label: 'Open WhatsApp inbox', to: '/whatsapp-connect' });
  if (kind === 'ai_digest') out.push({ type: 'link', label: 'Open AI findings', to: '/ai-command-centre' });
  if (kind === 'ad_request') out.push({ type: 'link', label: 'Open advertisement', to: '/advertisement' });
  if (kind === 'task') out.push({ type: 'link', label: 'Open tasks', to: '/tasks' });
  if (n.entityType === 'retailer_account') out.push({ type: 'link', label: 'Answer the shop', to: `/chat?tab=shops${n.party ? `&shop=${encodeURIComponent(n.party)}` : ''}` });
  if (kind === 'shortage' && isArrived(n)) out.push({ type: 'link', label: 'Open the items to bill', to: `/dispatch-shortage?tab=shortage&show=ready${firm ? `&firm=${encodeURIComponent(firm)}` : ''}` });
  if (n.party && firm) out.push({ type: 'link', label: 'Open shop', to: shopHref(firm, n.party, SHOP_TAB[kind]) });
  if (!out.length) {
    const route = notificationRoute(n.module);
    if (route) out.push({ type: 'link', label: 'Open', to: route });
  }
  return out;
}

export function phoneNotificationTargets(n: NotificationRow, opts: { canApprove?: boolean } = {}): { label: string; to: string }[] {
  const out: { label: string; to: string }[] = [];
  const kind = n.kind || '';
  const firm = n.firm || '';
  const shop = n.party && firm ? `/m/retailer/${encodeURIComponent(retailerIdFor(firm, n.party))}` : '';
  if (kind === 'order_new' && opts.canApprove) out.push({ label: 'Open orders to approve', to: '/m/approvals' });
  if (kind === 'shop_request') out.push({ label: 'Open advertisement requests', to: '/m/advertisement' });
  if (n.entityType === 'retailer_account') out.push({ label: 'Answer the shop', to: `/m/chat?tab=shops${n.party ? `&shop=${encodeURIComponent(n.party)}` : ''}` });
  if (n.entityType === 'shortage' && isArrived(n)) out.push({ label: 'Open the items to bill', to: `/m/shortage?show=ready${firm ? `&firm=${encodeURIComponent(firm)}` : ''}` });
  if (shop) out.push({ label: 'Open shop', to: shop });
  switch (n.entityType) {
    case 'order': case 'order_tally_export': out.push({ label: 'Open orders', to: '/m/orders' }); break;
    case 'ad_request': out.push({ label: 'Open advertisement requests', to: '/m/advertisement' }); break;
    case 'promise': case 'hold': out.push({ label: 'Open collection promises', to: '/m/credit?tab=promise' }); break;
    case 'visit': out.push({ label: 'Open visits', to: '/m/visits' }); break;
    case 'dispatch': case 'bill_confirmation': case 'bill_hold': if (!shop) out.push({ label: 'Open dispatch', to: '/m/dispatch' }); break;
    case 'shortage': if (!isArrived(n)) out.push({ label: 'Open shortage alerts', to: '/m/shortage' }); break;
    case 'scheme_item': out.push({ label: 'Open schemes', to: '/m/schemes' }); break;
    case 'task': out.push({ label: 'Open tasks', to: '/m/tasks' }); break;
    default: break;
  }
  return out;
}
