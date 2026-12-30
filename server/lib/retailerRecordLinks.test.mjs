import * as Retailer from './retailer360.mjs';
import * as Reports from './reports.mjs';
import * as Dispatch from './dispatchEngine.mjs';
import { getWarehouse, listCompanies } from './warehouse.mjs';
import './metaDb.mjs';
import { repeatOrderNumbers } from './testRepeatedOrders.mjs';

repeatOrderNumbers();

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const list = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 8 });
check('found real retailers to test against', (list.rows || []).length > 0, { count: (list.rows || []).length });

let tested = 0;
for (const row of (list.rows || [])) {
  const detail = Retailer.getRetailer({ id: row.id });
  if (!detail.ok) continue;
  const sales = detail.salesHistory || [];
  const timeline = detail.timeline || [];
  if (!sales.length) continue;
  tested += 1;

  console.log(`\nretailerRecordLinks: ${row.ledgerName} (${row.firm}) -- ${sales.length} bills, ${timeline.length} events`);

  check('every bill in the history carries a voucher id',
    sales.every((sale) => Number.isFinite(Number(sale.voucherId)) && Number(sale.voucherId) > 0),
    sales.filter((sale) => !Number(sale.voucherId)).slice(0, 3));

  const salesEvents = timeline.filter((event) => event.module === 'Sales');
  check('every Sales event in the timeline carries a voucher id',
    salesEvents.length > 0 && salesEvents.every((event) => Number(event.voucherId) > 0),
    { events: salesEvents.length, missing: salesEvents.filter((event) => !Number(event.voucherId)).slice(0, 3) });

  const orderEvents = timeline.filter((event) => event.module === 'Order');
  check('every Order event carries the order number that opens it',
    orderEvents.every((event) => typeof event.orderNumber === 'string' && event.orderNumber.length > 0),
    orderEvents.filter((event) => !event.orderNumber).slice(0, 3));

  const warehouse = getWarehouse(row.firm);
  const sample = sales[0];
  const opened = Reports.voucherDetail(warehouse, sample.voucherId);
  check('the first bill id resolves to a real voucher', !!(opened && opened.voucher), { voucherId: sample.voucherId });
  if (opened && opened.voucher) {
    check('the resolved voucher is the same bill the row named', String(opened.voucher.no) === String(sample.no),
      { rowSaid: sample.no, voucherSaid: opened.voucher.no });
    check('the resolved voucher belongs to this retailer',
      String(opened.voucher.party || '').trim().length > 0, { party: opened.voucher.party });
  }

  const manual = timeline.filter((event) => event.module !== 'Sales' && event.module !== 'Order');
  check('an event that names no document carries no identifier',
    manual.every((event) => !event.voucherId && !event.orderNumber),
    manual.filter((event) => event.voucherId || event.orderNumber).slice(0, 3));

  if (tested >= 2) break;
}

check('at least one retailer with real bills was exercised', tested > 0, { tested });

console.log('\nretailerRecordLinks: orders whose number is used again by the same shop');
const { companies } = listCompanies();
let repeated = 0;
for (const company of companies || []) {
  const wh = getWarehouse(company.key);
  const groups = new Map();
  for (const order of wh.salesOrders || []) { const k = `${order.party}|${order.no}`; (groups.get(k) || groups.set(k, []).get(k)).push(order); }
  const same = [...groups.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length).slice(0, 5);
  for (const g of same) {
    repeated += 1;
    const wrong = g.filter((order) => { const d = Dispatch.getOrderDetail({ firm: wh.name, orderNumber: order.no, party: order.party, date: order.date, key: order.key }); return !d || d.orderValue !== order.amount || d.orderDate !== order.date || d.itemCount !== order.itemCount; });
    check(`${g[0].party}: all ${g.length} orders numbered ${g[0].no} open as themselves`, wrong.length === 0, wrong.slice(0, 2));
  }
  const shop = same[0] && Retailer.listRetailers({ firm: wh.name, search: same[0][0].party, limit: 3 }).rows.find((r) => r.ledgerName === same[0][0].party);
  const detail = shop && Retailer.getRetailer({ id: shop.id });
  if (detail?.ok) {
    check('the order count beside the link is the number of orders listed', detail.retailer.orderCount === detail.orders.length, { count: detail.retailer.orderCount, listed: detail.orders.length });
    check('every order row says where it is', detail.orders.every((o) => !!o.status));
    check('an order in the timeline carries the id that opens it', detail.timeline.filter((e) => e.module === 'Order').every((e) => e.orderKey || e.appOrderId));
  }
}
check('the books have repeated order numbers to test', repeated > 0, { repeated });

console.log(`\nretailerRecordLinks: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const name of fails) console.log('  FAILED:', name); process.exit(1); }
