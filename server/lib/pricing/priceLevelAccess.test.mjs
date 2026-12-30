import Database from 'better-sqlite3';
import { configureLocalMetaDb } from '../metaDbRuntime.mjs';
import { withScopedWarehouse } from '../warehouseRuntime.mjs';
import { normName } from '../util.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const { allowedLevels, levelsFor, levelRefusal } = await import('./priceLevelAccess.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const wh = {
  key: 'Test Co', name: 'Test Co', firm: 'Test Co', items: [],
  ledgers: new Map([[normName('LEVEL SHOP'), { name: 'LEVEL SHOP', priceLevel: 'Dealer' }], [normName('PLAIN SHOP'), { name: 'PLAIN SHOP', priceLevel: '' }]]),
};
const levels = [{ name: 'Dealer', firm: 'Test Co' }, { name: 'Metro 45%', firm: 'Test Co' }, { name: 'Retail', firm: 'Test Co' }];
const salesman = { id: 7, role: 'Salesman' };
const admin = { id: 1, role: 'Admin' };

withScopedWarehouse(wh, () => {
  check('Admin may use any level', allowedLevels(admin, { firm: 'Test Co', retailer: 'PLAIN SHOP' }) === null && levelsFor(admin, levels, { firm: 'Test Co' }).rows.length === 3);
  const s = levelsFor(salesman, levels, { firm: 'Test Co', retailer: 'LEVEL SHOP' });
  check('a salesman is offered only the shop\'s own level', s.limited === true && s.rows.map((r) => r.name).join() === 'Dealer', s);
  check('...none for a shop with no level, or before the shop is picked', levelsFor(salesman, levels, { firm: 'Test Co', retailer: 'PLAIN SHOP' }).rows.length === 0 && levelsFor(salesman, levels, { firm: 'Test Co' }).rows.length === 0);
  check('the server refuses a salesman another level', /only at its own price level \(Dealer\)/.test(levelRefusal(salesman, { firm: 'Test Co', retailer: 'LEVEL SHOP', level: 'Metro 45%' }) || ''));
  check('...and lets him use the shop\'s own', levelRefusal(salesman, { firm: 'Test Co', retailer: 'LEVEL SHOP', level: 'dealer' }) === null);
  check('Admin is never refused', levelRefusal(admin, { firm: 'Test Co', retailer: 'PLAIN SHOP', level: 'Metro 45%' }) === null);
});

const { orderLinesFor, lineRateRefusal } = await import('./priceLevelAccess.mjs');
const sent = [{ stockItemName: 'A', quantity: 2, rate: 50, amount: 100 }];
const shopRate = ({ items }) => items.map((it) => ({ ...it, rate: 80, amount: it.quantity * 80 }));
const accountant = { id: 3, role: 'Accountant' };
const senior = { id: 8, role: 'Senior Salesman' };
check('a salesman\'s order is saved at the shop\'s own rate, not the one he sent', orderLinesFor(salesman, { firm: 'Test Co', retailerLedgerName: 'LEVEL SHOP', items: sent }, shopRate)[0].rate === 80);
check('...a senior salesman\'s too', orderLinesFor(senior, { firm: 'Test Co', retailerLedgerName: 'LEVEL SHOP', items: sent }, shopRate)[0].amount === 160);
check('Admin and the accountant keep the rate they chose', orderLinesFor(admin, { items: sent }, shopRate) === sent && orderLinesFor(accountant, { items: sent }, shopRate) === sent);
check('a salesman may not change a saved line\'s rate', /can't change it/.test(lineRateRefusal(salesman, { rate: 50, currentRate: 80 }) || ''));
check('...but may save a line with its rate as it is, or no rate', lineRateRefusal(salesman, { rate: 80, currentRate: 80 }) === null && lineRateRefusal(salesman, { rate: undefined, currentRate: 80 }) === null);
check('the accountant may change it', lineRateRefusal(accountant, { rate: 50, currentRate: 80 }) === null);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
