import { buildSalesOrderPayload, tallyOrderLines, tallyQtyOf, voucherDateOf } from './tallyOrderPayload.mjs';
import { resetProfile, useProfile } from './companyProfileCore.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : `-> ${JSON.stringify(detail)}`); }
};
const round2 = (n) => Math.round(n * 100) / 100;
const sum = (lines) => round2(lines.reduce((a, l) => a + l.amount, 0));
const approvedValue = (items) => round2(items.reduce((a, it) => a + (Number(it.approved_qty) || 0) * (Number(it.rate) || 0), 0));

const order = {
  id: 2002, firm: 'Test Firm', order_number: 'SO-TEST-1', retailer_ledger_name: '__TEST_SHOP__', salesman: 'Test Salesman',
  order_date: '20261202', approved_at: '2026-12-03T20:15:00.000Z', status: 'Partially Approved', created_by: 'test', approved_by: 'owner',
};
const line = (id, name, ordered, approved, rate, status, extra = {}) => ({
  id, stock_item_name: name, display_product_name: name, ordered_qty: ordered, approved_qty: approved,
  unit: 'PCS', rate, amount: round2(ordered * rate), item_status: status, ...extra,
});

console.log('\nfull approval: nothing changes');
{
  const items = [line(1, 'Fan A', 6, 6, 77, 'Approved'), line(2, 'Pipe B', 30, 30, 53.56, 'Approved')];
  const lines = tallyOrderLines(items);
  check('both lines sent with the ordered qty', lines.length === 2 && lines[0].quantity === 6 && lines[1].quantity === 30, lines);
  check('amounts are the saved amounts (462, 1606.8)', lines[0].amount === 462 && lines[1].amount === 1606.8, lines.map((l) => l.amount));
  check('lines add up to the approved value', sum(lines) === approvedValue(items), [sum(lines), approvedValue(items)]);
}

console.log('\npartial approval (the T250 bug)');
{
  const items = [
    line(1, 'Fan A', 6, 3, 77, 'Partially Approved'),       
    line(2, 'Pipe B', 30, 7, 53.56, 'Partially Approved'),  
    line(3, 'Bulb C', 10, 0, 45, 'Cancelled'),              
    line(4, 'Wire D', 2, 0, 1200, 'Shortage Pending'),      
    line(5, 'Switch E', 12, 12, 18.5, 'Approved'),          
  ];
  const lines = tallyOrderLines(items);
  const byId = Object.fromEntries(lines.map((l) => [l.orderLineId, l]));
  check('3 of 6 sends 3, not 6', byId['1']?.quantity === 3, byId['1']);
  check('3 of 6 at 77 sends 231, not the ordered 462', byId['1']?.amount === 231, byId['1']);
  check('7 of 30 at 53.56 sends 374.92', byId['2']?.quantity === 7 && byId['2']?.amount === 374.92, byId['2']);
  check('a line cut to 0 is left out', !byId['3'], byId['3']);
  check('a line short to 0 is left out', !byId['4'], byId['4']);
  check('the full line keeps its qty and amount', byId['5']?.quantity === 12 && byId['5']?.amount === 222, byId['5']);
  check('no line goes with quantity 0', lines.every((l) => l.quantity > 0));
  check('every line amount = qty x rate', lines.every((l) => l.amount === round2(l.quantity * l.rate)), lines);
  check('lines add up to the approved value (827.92)', sum(lines) === approvedValue(items) && sum(lines) === 827.92, [sum(lines), approvedValue(items)]);
}

console.log('\ncloud job snapshot (no line state): same rule');
{
  const items = [
    { id: 11, stock_item_name: 'Fan A', display_product_name: 'Fan A', ordered_qty: 6, approved_qty: 4, unit: 'PCS', rate: 100, amount: 600 },
    { id: 12, stock_item_name: 'Bulb C', display_product_name: 'Bulb C', ordered_qty: 5, approved_qty: 0, unit: 'PCS', rate: 40, amount: 200 },
    { id: 13, stock_item_name: 'Tape F', display_product_name: 'Tape F', ordered_qty: 3, approved_qty: null, unit: 'PCS', rate: 10, amount: 30 },
  ];
  const lines = tallyOrderLines(items);
  check('4 of 6 sends 4 at 400', lines.length === 1 && lines[0].quantity === 4 && lines[0].amount === 400, lines);
  check('lines approved at 0 or blank are left out when others were approved', !lines.some((l) => l.orderLineId === '12' || l.orderLineId === '13'), lines);
  check('approved qty as text still counts', tallyQtyOf({ approved_qty: '3', ordered_qty: 6 }, true) === 3);
}

console.log('\nan order approved before quantities were kept per line');
{
  const items = [line(21, 'Fan A', 6, 0, 77, 'Ordered'), line(22, 'Pipe B', 2, null, 50, 'Ordered')];
  const lines = tallyOrderLines(items);
  check('sends what was ordered, as before', lines.length === 2 && lines[0].quantity === 6 && lines[1].quantity === 2, lines);
  check('with the saved amounts', lines[0].amount === 462 && lines[1].amount === 100, lines);
  check('a cancelled line is still left out', tallyOrderLines([line(23, 'X', 4, 0, 10, 'Cancelled')]).length === 0);
}

console.log('\neverything cut: nothing to send');
check('no lines', tallyOrderLines([line(31, 'Fan A', 6, 0, 77, 'Cancelled'), line(32, 'Bulb', 2, 0, 9, 'Shortage Pending')]).length === 0);
check('no items, no lines', tallyOrderLines([]).length === 0 && tallyOrderLines(undefined).length === 0);

console.log('\nthe whole payload, as Sync gets it');
{
  const items = [line(1, 'Fan A', 6, 3, 77, 'Partially Approved'), line(3, 'Bulb C', 10, 0, 45, 'Cancelled')];
  const p = JSON.parse(JSON.stringify(buildSalesOrderPayload(order, items, { author: 'owner', godown: 'Main Location' })));
  check('one item line, 3 PCS at 77 = 231', p.items.length === 1 && p.items[0].quantity === 3 && p.items[0].rate === 77 && p.items[0].amount === 231, p.items);
  check('the line carries its id, unit and godown', p.items[0].orderLineId === '1' && p.items[0].unit === 'PCS' && p.items[0].godown === 'Main Location', p.items[0]);
  check('voucher type is Sales Order, or the company\'s own name for it', p.voucherType === 'Sales Order' && p.voucherTypeExact === false);
  check('dated the India day of the approval', p.orderDate === '20261204' && p.effectiveDate === '20261204', [p.orderDate, p.effectiveDate]);
  check('source id is the order number', p.sourceOrderId === 'SO-TEST-1');
  check('party, optional order, approved flag', p.partyLedgerName === '__TEST_SHOP__' && p.optional === true && p.approved === true);
  check('no total field that could disagree with the lines', !('total' in p) && !('amount' in p) && !('totalAmount' in p), Object.keys(p));
  check('metadata names the order', p.metadata.biOrderId === 2002 && p.metadata.orderNumber === 'SO-TEST-1' && p.metadata.pushedBy === 'owner', p.metadata);
  const cloud = buildSalesOrderPayload({ ...order, source_order_id: 'alpha-SO-TEST-1', approved_at: undefined }, items);
  check('a cloud job keeps its company-scoped id and the order date', cloud.sourceOrderId === 'alpha-SO-TEST-1' && cloud.orderDate === '20261202', [cloud.sourceOrderId, cloud.orderDate]);
}

console.log('\nvoucher date');
check('approval time read in India time', voucherDateOf({ approved_at: '2026-11-22T19:00:00.000Z', order_date: '20261116' }) === '20261123');
check('no approval time: the order date', voucherDateOf({ order_date: '20261116' }) === '20261116');

console.log('\nCompany settings: Tally names');
{
  const items = [line(1, 'Fan A', 2, 2, 100, 'Approved')];
  resetProfile();
  useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'] } });
  const std = buildSalesOrderPayload(order, items);
  check('standard voucher type and narration', std.voucherType === 'Sales Order' && std.narration.startsWith('Avatar BI order SO-TEST-1'), std);
  useProfile({ tallyOrder: { voucherType: 'Web Order', salesLedger: 'Sales GST', godown: 'Shop', narration: 'Gupta order' } });
  const own = buildSalesOrderPayload(order, items);
  check('own voucher type only', own.voucherType === 'Web Order' && own.voucherTypeExact === true, own);
  check('own sales ledger, godown and narration', own.salesLedgerName === 'Sales GST' && own.items[0].godown === 'Shop' && own.narration === 'Gupta order SO-TEST-1 (salesman: Test Salesman)', own);
  const asked = buildSalesOrderPayload(order, items, { salesLedgerName: 'Sales Local', godown: 'Main' });
  check('a ledger or godown chosen for the order comes first', asked.salesLedgerName === 'Sales Local' && asked.items[0].godown === 'Main', asked);
  check('money is the same with any names', own.items[0].amount === std.items[0].amount && own.optional === true, [own.items, std.items]);
  resetProfile();
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join('; ')); process.exit(1); }
