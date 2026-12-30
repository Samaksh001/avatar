import { ymd } from './util.mjs';
import { brandText, DEFAULT_PROFILE, profile } from './companyProfileCore.mjs';

/** The voucher type an order is made as: the one in Company settings. */
export const orderVoucherType = () => profile().tallyOrder.voucherType;
/** A name the company chose is used as it is. The standard one lets Sync find the company's own, such as "Sales Order 2026-27". */
export const orderTypeIsChosen = () => orderVoucherType() !== DEFAULT_PROFILE.tallyOrder.voucherType;

export const sourceIdOf = (order) => order.source_order_id || order.order_number || `BI-${order.id}`;

export function voucherDateOf(order) {
  const at = Date.parse(order?.approved_at || '');
  if (Number.isFinite(at)) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date(at)).replace(/-/g, '');
  }
  return ymd(order?.order_date);
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const CUT_TO_NOTHING = new Set(['Cancelled', 'Shortage Pending', 'Rejected']);

export function tallyQtyOf(it, anyApproved) {
  const approved = num(it?.approved_qty);
  if (approved != null && Number.isFinite(approved) && approved > 0) return approved;
  if (CUT_TO_NOTHING.has(String(it?.item_status || ''))) return 0;
  if (anyApproved) return 0;
  const ordered = num(it?.ordered_qty);
  return ordered != null && Number.isFinite(ordered) ? ordered : 0;
}

export function tallyOrderLines(items, { godown } = {}) {
  const list = Array.isArray(items) ? items : [];
  const anyApproved = list.some((it) => (num(it?.approved_qty) || 0) > 0);
  return list
    .map((it) => {
      const quantity = tallyQtyOf(it, anyApproved);
      const ordered = num(it.ordered_qty);
      const stored = num(it.amount);
      const full = ordered != null && Math.abs(quantity - ordered) < 0.0005;
      return {
        stockItemName: it.stock_item_name,
        description: it.display_product_name || undefined,
        quantity,
        unit: it.unit || undefined,
        rate: it.rate,
        amount: full && stored != null && Number.isFinite(stored) ? stored : round2(quantity * (Number(it.rate) || 0)),
        godown: godown || undefined,
        orderLineId: String(it.id),
      };
    })
    .filter((l) => l.quantity > 0);
}

export function buildSalesOrderPayload(order, items, { author, forceReExport, forceReason, salesLedgerName, godown, buyerName, effectiveDate } = {}) {
  const own = profile().tallyOrder;
  const lines = tallyOrderLines(items, { godown: godown || own.godown });
  return {
    sourceOrderId: sourceIdOf(order),
    firm: order.firm,
    tallyCompanyName: order.tally_company_name || order.firm,
    optional: true, 
    orderDate: voucherDateOf(order),
    effectiveDate: effectiveDate ? effectiveDate.replace(/-/g, '') : voucherDateOf(order),
    partyLedgerName: order.retailer_ledger_name,
    buyerName: buyerName || undefined,
    salesLedgerName: salesLedgerName || own.salesLedger || undefined,
    voucherType: orderVoucherType(),
    voucherTypeExact: orderTypeIsChosen(),
    reference: order.order_number || undefined,
    narration: `${own.narration || brandText('Avatar BI order')} ${order.order_number || order.id}${order.salesman ? ` (salesman: ${order.salesman})` : ''}`,
    items: lines,
    createdBy: order.created_by || undefined,
    approvedBy: order.approved_by || undefined,
    approved: true,
    forceReExport: !!forceReExport,
    forceReason: forceReason || undefined,
    metadata: { biOrderId: order.id, orderNumber: order.order_number, salesman: order.salesman, pushedBy: author || null },
  };
}
