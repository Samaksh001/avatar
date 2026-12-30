import * as Iam from './iamDirectory.mjs';
import { getOrderItems } from './orderManagementStore.mjs';
import { qtyText } from './dispatchProgress.mjs';

export function notifyNewToPack(order, status) {
  try {
    if (!order || !['Approved', 'Partially Approved', 'Sent to Dispatch'].includes(status)) return;
    const lines = getOrderItems(order.id).map((it) => ({ unit: it.unit, q: Number(it.approved_qty != null ? it.approved_qty : it.ordered_qty) || 0 })).filter((l) => l.q > 0);
    if (!lines.length) return;
    Iam.notify({
      roleTarget: 'Dispatcher', firm: order.firm,
      title: `New order to pack: ${order.order_number}`,
      message: `${order.retailer_ledger_name} · ${lines.length} item${lines.length === 1 ? '' : 's'} · ${qtyText(lines, 'q')}`,
      module: 'Dispatch', entityType: 'dispatch', entityId: order.order_number, priority: 'Normal', party: order.retailer_ledger_name,
    });
  } catch {  }
}
