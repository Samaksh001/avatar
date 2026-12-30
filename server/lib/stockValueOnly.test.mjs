import { stockReport } from './reports.mjs';
import { GroupHierarchy } from './hierarchy.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const line = (name, group, closingQty, closingVal) => ({ name, group, category: '', openingQty: closingQty, inwardQty: 1, outwardQty: 1, closingQty, closingVal, rate: closingQty ? closingVal / closingQty : 0, firm: 'Test Co' });
const wh = {
  key: 'test-co', name: 'Test Co', firm: 'Test Co', items: [], ledgers: new Map(), itemMeta: new Map(), godownStock: new Map(),
  stockHier: new GroupHierarchy([{ name: 'Unused Products', parent: '' }, { name: 'WIRE', parent: '' }, { name: 'LED', parent: '' }]),
  stockSummary: [
    line('18%ITEM', 'Unused Products', 0, 6204416.05),
    line('12% ITEM', 'Unused Products', 0, -2738207.87),
    line('WIRE 1.5MM', 'WIRE', 100, 152100),
    line('3W COB', 'LED', 500, 40870),
    line('OLD PANEL', 'LED', 0, 0),
  ],
};

const r = stockReport([wh], { groupBy: 'stockItem' });
const by = (n) => r.rows.find((x) => x.name === n);
check('the total stays the books\' total (value-only lines counted)', Math.abs(r.total.closingVal - (6204416.05 - 2738207.87 + 152100 + 40870)) < 0.01, r.total);
check('18%ITEM is marked value-only', by('18%ITEM')?.valueOnly === true && by('18%ITEM').valueOnlyVal === 6204416.05, by('18%ITEM'));
check('a product with stock is not', !by('WIRE 1.5MM').valueOnly && !('valueOnlyVal' in by('WIRE 1.5MM')));
check('a line with no value and no quantity is not', !by('OLD PANEL').valueOnly);
check('value-only lines sort after the products, so top lists skip them', r.rows[0].name === 'WIRE 1.5MM' && r.rows.slice(-2).every((x) => x.valueOnly), r.rows.map((x) => x.name));
check('the total says how much is value-only and names it', r.total.valueOnly?.items === 2 && Math.abs(r.total.valueOnly.value - 3466208.18) < 0.01 && r.total.valueOnly.names[0].name === '18%ITEM', r.total.valueOnly);
const g = stockReport([wh], { groupBy: 'directStockGroup' });
const unused = g.rows.find((x) => x.name === 'Unused Products');
check('by group: a group of only value lines is value-only too', unused?.valueOnly === true, unused);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
