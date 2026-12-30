import * as Credit from './creditControl.mjs';
import * as Dispatch from './dispatchEngine.mjs';
import { normName, todayIndiaYmd } from './util.mjs';

const todayYmd = () => todayIndiaYmd();
const indiaDay = (at = new Date()) => {
  const d = at instanceof Date ? at : new Date(at);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '');
};
const ymd = (s) => String(s || '').slice(0, 10).replace(/-/g, '');
function daysBetween(laterYmd, earlierYmd) {
  const a = ymd(laterYmd), b = ymd(earlierYmd);
  if (a.length < 8 || b.length < 8) return null;
  const t = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
  return Math.round((t(a) - t(b)) / 86400000);
}
const keyOf = (firm, name) => `${firm}::${normName(name)}`;

const LIMIT = { overdue: 20, promises: 10, holds: 10, issues: 10, packing: 5, bucket: 5 };

export function needsYouToday({ firm, scope = null } = {}) {
  const asOf = todayYmd();
  const keep = (rows) => (scope ? scope(rows) : rows);

  const risk = Credit.getOutstandingRisk({ firm });
  const shopByKey = new Map(risk.rows.map((r) => [keyOf(r.firm, r.retailer), r]));
  const shopFields = (firmOf, retailer) => {
    const s = shopByKey.get(keyOf(firmOf, retailer));
    return {
      mobile: s?.mobile || '', group: s?.group || '', outstanding: s?.outstanding || 0, overdue: s?.overdue || 0,
      salesmanFromBooks: s?.salesman || '',
    };
  };

  const owing = keep(risk.rows.filter((r) => r.outstanding > 0 && r.overdue > 0))
    .map((r) => ({ ...r, daysOld: daysBetween(asOf, r.oldestBillDate) }))
    .sort((a, b) => b.overdue - a.overdue);

  const promises = keep(Credit.getPromises({ firm }).rows
    .filter((p) => (p.liveStatus === 'Overdue' || p.liveStatus === 'Due Today') && !p.suggestedFulfilled)
    .map((p) => {
      const shop = shopFields(p.firm, p.retailer_ledger_name);
      return {
        id: p.id, firm: p.firm, retailer: p.retailer_ledger_name, salesman: p.salesman || shop.salesmanFromBooks,
        promiseAmount: Number(p.promise_amount) || 0, promiseDate: p.promise_date, liveStatus: p.liveStatus,
        daysLate: Math.max(0, daysBetween(asOf, p.promise_date) || 0), relatedOrder: p.related_order || '',
        receiptSince: Number(p.receiptSince) || 0,
        mobile: shop.mobile, group: shop.group, outstanding: shop.outstanding, overdue: shop.overdue,
      };
    }))
    .sort((a, b) => b.daysLate - a.daysLate || b.promiseAmount - a.promiseAmount);

  const holds = keep(Credit.getHolds({ firm, status: 'Active' }).rows.map((h) => {
    const shop = shopFields(h.firm, h.retailer_ledger_name);
    return {
      id: h.id, firm: h.firm, retailer: h.retailer_ledger_name, salesman: shop.salesmanFromBooks,
      orderRef: h.order_ref || '', reason: h.hold_reason || '', heldAt: h.created_at,
      daysHeld: daysBetween(asOf, indiaDay(h.created_at)),
      mobile: shop.mobile, group: shop.group, outstanding: shop.outstanding || Number(h.outstanding_amount) || 0, overdue: shop.overdue,
    };
  })).sort((a, b) => b.outstanding - a.outstanding);

  const orders = keep(Dispatch.listOrders({ firm }).rows);
  const orderRow = (o) => {
    const shop = shopFields(o.firm, o.retailer);
    return {
      firm: o.firm, orderNumber: o.orderNumber, orderVoucherNo: o.orderVoucherNo, orderDate: o.orderDate,
      retailer: o.retailer, salesman: o.salesman, status: o.status, issueReason: o.issueReason || '',
      itemCount: o.itemCount, daysWaiting: daysBetween(asOf, o.orderDate),
      mobile: shop.mobile, outstanding: shop.outstanding, overdue: shop.overdue,
    };
  };
  const issues = orders.filter((o) => o.status === 'Delivery Issue').map(orderRow);
  const packing = orders.filter((o) => o.status === 'Packing Pending').map(orderRow)
    .sort((a, b) => ymd(a.orderDate).localeCompare(ymd(b.orderDate)));

  const owes = keep(risk.rows.filter((r) => r.outstanding > 0 && r.buckets));
  const ageing = {};
  for (const b of ['0-30', '31-60', '61-90', '90+']) {
    const inBucket = owes.filter((r) => Number(r.buckets[b] || 0) > 0);
    ageing[b] = {
      count: inBucket.length,
      rows: inBucket.sort((x, y) => Number(y.buckets[b]) - Number(x.buckets[b])).slice(0, LIMIT.bucket)
        .map((r) => ({ ...r, bucketAmount: Number(r.buckets[b]) || 0, daysOld: daysBetween(asOf, r.oldestBillDate) })),
    };
  }

  const sum = (rows, f) => Math.round(rows.reduce((n, r) => n + (Number(r[f]) || 0), 0) * 100) / 100;
  const forToday = promises.filter((p) => p.liveStatus === 'Due Today');
  const late = promises.filter((p) => p.liveStatus !== 'Due Today');
  return {
    asOf,
    overdue: { count: owing.length, amount: sum(owing, 'overdue'), rows: owing.slice(0, LIMIT.overdue) },
    latePromises: { count: late.length, amount: sum(late, 'promiseAmount'), rows: late.slice(0, LIMIT.promises) },
    promisesToday: { count: forToday.length, amount: sum(forToday, 'promiseAmount'), rows: forToday.slice(0, LIMIT.promises) },
    holds: { count: holds.length, rows: holds.slice(0, LIMIT.holds) },
    deliveryIssues: { count: issues.length, rows: issues.slice(0, LIMIT.issues) },
    packing: { count: packing.length, rows: packing.slice(0, LIMIT.packing) },
    ageing,
  };
}
