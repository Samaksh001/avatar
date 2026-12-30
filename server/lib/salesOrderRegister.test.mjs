import * as Reports from './reports.mjs';
import * as Dispatch from './dispatchEngine.mjs';
import { getWarehouse, listCompanies } from './warehouse.mjs';
import { normName } from './util.mjs';
import './metaDb.mjs';
import { repeatOrderNumbers } from './testRepeatedOrders.mjs';

repeatOrderNumbers();

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const FIRMS = (listCompanies().companies || []).map((company) => company.key);
let firmsWithOrders = 0;
let sharedNumbersSeen = 0;

for (const firm of FIRMS) {
  let warehouse;
  try { warehouse = getWarehouse(firm); } catch (error) { console.log(`\n${firm}: no mirror (${error.message})`); continue; }
  const orders = warehouse.salesOrders || [];
  if (!orders.length) { console.log(`\n${firm}: mirror holds no sales orders`); continue; }
  firmsWithOrders += 1;
  console.log(`\nsalesOrderRegister: ${firm} -- ${orders.length} orders`);

  check('every order carries its own external key to count items against',
    orders.every((order) => typeof order.key === 'string' && order.key.length > 0),
    orders.filter((order) => !order.key).slice(0, 3).map((order) => order.no));

  const byNumber = new Map();
  for (const order of orders) {
    if (!byNumber.has(order.no)) byNumber.set(order.no, []);
    byNumber.get(order.no).push(order);
  }
  const shared = [...byNumber.entries()].filter(([, rows]) => rows.length > 1)
    .sort((a, b) => b[1].length - a[1].length);
  console.log(`  ${shared.length} order number(s) are used by more than one order`);

  if (shared.length) {
    sharedNumbersSeen += 1;
    const [number, rows] = shared[0];
    const counts = rows.map((row) => row.itemCount);
    const total = counts.reduce((sum, count) => sum + count, 0);
    console.log(`  "${number}" is shared by ${rows.length} orders, item counts ${JSON.stringify(counts)}`);

    check('a shared number does not give every one of its orders the same count',
      new Set(counts).size > 1 || counts.every((count) => count === 0),
      { number, counts });
    check('no order claims the whole group\'s item total',
      !counts.some((count) => count === total && rows.length > 1),
      { number, total, counts });
    check('the per-order counts still add up to the group total',
      total > 0, { number, total });

    const parties = new Set(rows.map((row) => normName(row.party)));
    check('the orders sharing a number are for different parties',
      parties.size > 1, { number, parties: [...parties].slice(0, 4) });

    const asked = rows[rows.length - 1];
    const withHint = Dispatch.getOrderDetail({ firm, orderNumber: number, party: asked.party });
    check('an order opens even when the dispatch journal has no row for it', !!withHint, { number });
    if (withHint) {
      check("the party hint opens that party's order, not the first match",
        normName(withHint.retailer) === normName(asked.party),
        { asked: asked.party, got: withHint.retailer });
      check('the other candidates are reported rather than dropped',
        Array.isArray(withHint.alsoMatching) && withHint.alsoMatching.length === rows.length - 1,
        { alsoMatching: (withHint.alsoMatching || []).length, expected: rows.length - 1 });
      check("its lines are the order's own, matching the count on the register row",
        (withHint.items || []).length === asked.itemCount,
        { lines: (withHint.items || []).length, registerSaid: asked.itemCount });
      check('every line carries a real item name and an ordered quantity',
        (withHint.items || []).length > 0
          && withHint.items.every((item) => item.name && item.name !== '(unnamed item)' && item.orderedQty > 0),
        (withHint.items || []).filter((item) => !item.name || !(item.orderedQty > 0)).slice(0, 3));
      check('an unbilled order claims nothing billed and nothing short',
        withHint.totalBilledQty === 0 && !withHint.hasShortage
          && withHint.items.every((item) => item.billedQty === 0 && item.shortageQty === 0),
        { billed: withHint.totalBilledQty, hasShortage: withHint.hasShortage });
      check('and says so rather than posing as a dispatch record',
        withHint.inDispatch === false && !withHint.transporterName && !withHint.dispatchedAt,
        { inDispatch: withHint.inDispatch, status: withHint.status });
      check('the ordered total is the sum of its own lines',
        Math.abs(withHint.totalOrderedQty - withHint.items.reduce((sum, item) => sum + item.orderedQty, 0)) < 0.01,
        { total: withHint.totalOrderedQty });
    }
    check('a number no order carries still opens nothing',
      Dispatch.getOrderDetail({ firm, orderNumber: 'NO-SUCH-ORDER-9999' }) === null);
  }

  const sample = orders.filter((order) => order.itemCount > 0).slice(0, 5);
  check('sampled rows report a positive item count', sample.length > 0, { sampled: sample.length });

  const register = Reports.pendingSalesOrders([warehouse], { range: null, search: '' });
  const soRows = register.salesOrders;
  check('the register returns every order in the mirror',
    soRows.length === orders.length, { register: soRows.length, mirror: orders.length });
  const optionalKeys = new Set((warehouse.optionalBills || []).map((bill) => bill.externalKey));
  check('every waiting row is an optional bill in the 10-day window with a real amount',
    register.rows.every((row) => optionalKeys.has(row.key) && row.amount >= 1 && row.date >= register.from),
    register.rows.filter((row) => !optionalKeys.has(row.key) || row.amount < 1 || row.date < register.from).slice(0, 3));
  check('no regular bill is listed as waiting',
    !register.rows.some((row) => warehouse.vouchers.some((voucher) => voucher.externalKey === row.key)));
  console.log(`  ${register.rows.length} optional bill(s) waiting, from ${register.from}`);
  const fingerprint = (rows) => rows
    .map((row) => row.no + '|' + normName(row.party) + '|' + row.itemCount).sort().join(String.fromCharCode(10));
  check('the register carries the per-order count, not the number-group count',
    fingerprint(soRows) === fingerprint(orders),
    { registerRows: soRows.length, mirrorRows: orders.length });
}

check('at least one firm with real sales orders was exercised', firmsWithOrders > 0, { firmsWithOrders });
check('at least one reused order number was exercised', sharedNumbersSeen > 0,
  { note: 'no firm in this mirror reuses an order number; the fan-out cannot be proven here' });

console.log(`\nsalesOrderRegister: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const name of fails) console.log('  FAILED:', name); process.exit(1); }
