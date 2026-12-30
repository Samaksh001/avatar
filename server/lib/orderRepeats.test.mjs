import './warehouse.mjs';
import { openMetaDb } from './metaDb.mjs';

if (!process.env.AVATAR_UNDER_TEST || !process.env.AVATAR_DATA_ROOT) { console.error('Run through scripts/run-write-tests.mjs.'); process.exit(1); }
const mem = openMetaDb();
const Store = await import('./orderManagementStore.mjs');
const Orders = await import('./orderManagement.mjs');
const { resolveWarehouses } = await import('./warehouseRuntime.mjs');
const { twinGap } = await import('./orderWorklist.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }
mem.prepare('SELECT 1').get();
const count = () => mem.prepare('SELECT COUNT(*) n FROM orders').get().n;

const FIRM = resolveWarehouses('__combined__')[0]?.name;
check('a Testing book is there to write against', !!FIRM);
const line = (n, q, rate = 10) => ({ stockItemName: n, quantity: q, rate, amount: q * rate, unit: 'PCS' });
const book = resolveWarehouses(FIRM)[0];
const SHOP = book.ledgersArr.find((l) => l.isCustomer).name;
const [Fan, Wire, BREAK] = book.stockSummary.slice(0, 3).map((s) => s.name); // the order API refuses names that are not in the books
const send = (over = {}) => Orders.createOrder({ firm: FIRM, retailerLedgerName: SHOP, orderDate: '20261226', createdBy: 'Office', role: 'Accountant', requestId: 'req-00000001', items: [line(Fan, 2), line(Wire, 1)], ...over });
const a = send();
check('first send makes an order', a.ok && !a.repeated && count() === 1, a);
const b = send();
check('the same send again gives the same order', b.ok && b.repeated && b.id === a.id && b.orderNumber === a.orderNumber && b.status === 'Draft' && count() === 1, b);
check('lines in another order of rows are still the same send', send({ items: [line(Wire, 1), line(Fan, 2)] }).id === a.id && count() === 1);
const c = send({ items: [line(Fan, 3), line(Wire, 1)] });
check('changed after it was saved: told which order, nothing made', c.ok === false && c.alreadySaved && c.orderNumber === a.orderNumber && count() === 1, c);
check('a changed rate counts as changed', send({ items: [line(Fan, 2, 11), line(Wire, 1)] }).alreadySaved === true);
check('another person with the same id gets their own order', send({ createdBy: 'Other' }).id !== a.id && count() === 2);
check('a new id is a new order, even with the same lines', send({ requestId: 'req-00000002' }).ok && count() === 3);
const old1 = send({ requestId: undefined }), old2 = send({ requestId: undefined });
check('an older screen with no id works as before', old1.ok && old2.ok && old1.id !== old2.id && count() === 5);
check('a bad id is ignored, not refused', send({ requestId: "x'; DROP" }).ok && count() === 6);

mem.exec(`CREATE TRIGGER stop_it BEFORE INSERT ON order_items WHEN NEW.stock_item_name = '${BREAK.replace(/'/g, "''")}' BEGIN SELECT RAISE(ABORT, 'stopped'); END`);
let threw = false;
try { send({ requestId: 'req-00000003', items: [line(Fan, 1), line(BREAK, 1)] }); } catch (e) { threw = String(e.message); }
check('an order that stops half way is not saved at all', threw && count() === 6 && mem.prepare("SELECT COUNT(*) n FROM order_requests WHERE request_key LIKE '%00000003'").get().n === 0, { threw, n: count() });
check('and can be sent again', send({ requestId: 'req-00000003', items: [line(Fan, 1)] }).ok && count() === 7);

const T = 'Twin Testing Co';
const at = (id, iso) => mem.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(iso, id);
const make = (shop, items, iso) => { const id = Store.createOrder({ firm: T, retailerLedgerName: shop, orderDate: '20261116', createdBy: 'S', items }).id; at(id, iso); Store.transitionStatus(id, 'Submitted', { author: 'S' }); return id; };
const one = make('SHOP A', [line(Fan, 2), line(Wire, 1)], '2026-11-16T09:45:22.000Z');
const two = make('SHOP A', [line(Wire, 1), line(Fan, 2, 12)], '2026-11-16T09:46:32.000Z');
const qty = make('SHOP A', [line(Fan, 3), line(Wire, 1)], '2026-11-16T09:47:00.000Z');
const other = make('SHOP B', [line(Fan, 2), line(Wire, 1)], '2026-11-16T09:46:00.000Z');
const later = make('SHOP A', [line(Fan, 2), line(Wire, 1)], '2026-11-18T09:46:00.000Z');
const list = () => { const rows = Orders.withLineChecks(Orders.listOrders({ firm: T }).rows); return (id) => rows.find((r) => r.id === id).twin; };
let tw = list();
check('both of a pair point at each other, 1 minute apart', tw(one)?.id === two && tw(two)?.id === one && tw(one).minutesApart === 1, [tw(one), tw(two)]);
check('another quantity, another shop, two days later: no notice', !tw(qty) && !tw(other) && !tw(later), [tw(qty), tw(other), tw(later)]);
check('the open order shows it too', Orders.getOrderDetail(two).twin?.orderNumber === mem.prepare('SELECT order_number n FROM orders WHERE id=?').get(one).n);
Store.transitionStatus(one, 'Approved', { author: 'Acc' });
tw = list();
check('one approved: the waiting one still says so, the approved one does not', tw(two)?.status === 'Approved' && !tw(one), [tw(one), tw(two)]);
Store.transitionStatus(one, 'Cancelled', { author: 'Acc' });
check('one cancelled: no notice left', !list()(two));
check('nothing was refused or removed', mem.prepare('SELECT COUNT(*) n FROM orders WHERE firm = ?').get(T).n === 5);
check('gap words', twinGap(0) === 'under a minute' && twinGap(1) === '1 minute' && twinGap(40) === '40 minutes' && twinGap(180) === '3 hours');

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
