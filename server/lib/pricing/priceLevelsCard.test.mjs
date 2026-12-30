import assert from 'node:assert/strict';
import fs from 'node:fs';
import { orderPrices, shouldRebuild, REBUILD_EVERY_MS } from './priceLevels.mjs';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const stove = new Map([
  ['metro 30%', { level: 'METRO 30%', rate: 1770, asOfDate: '20260601' }],
  ['anchor metro rate', { level: 'Anchor Metro Rate', rate: 1760, asOfDate: '20260601' }],
]);
const betaOrder = ['anchor metro rate', 'metro 30%', 'special rate', 'retail price'];

check("the company's most used level comes first", () => {
  assert.deepEqual(orderPrices(stove, betaOrder).map((p) => p.level), ['Anchor Metro Rate', 'METRO 30%']);
});

check('selling rate and the date it was set; nothing else is sent', () => {
  for (const p of orderPrices(stove, betaOrder)) assert.deepEqual(Object.keys(p).sort(), ['asOfDate', 'level', 'rate']);
});

check('a level the order does not know goes last, by name', () => {
  const m = new Map([...stove, ['zed shop', { level: 'Zed Shop', rate: 1700, asOfDate: '20260101' }], ['bluebell bgr', { level: 'Bluebell Bgr', rate: 1690, asOfDate: '20260101' }]]);
  assert.deepEqual(orderPrices(m, betaOrder).map((p) => p.level), ['Anchor Metro Rate', 'METRO 30%', 'Bluebell Bgr', 'Zed Shop']);
});

check('an item without a price list has none', () => {
  assert.deepEqual(orderPrices(undefined, betaOrder), []);
});

check('a mirror written by every sync is read again at most every 10 minutes', () => {
  assert.equal(REBUILD_EVERY_MS, 10 * 60_000);
  assert.equal(shouldRebuild(undefined, 1, 0), true, 'first time');
  const hit = { mtime: 100, builtAt: 1_000_000 };
  assert.equal(shouldRebuild(hit, 100, 1_000_000 + 99 * 60_000), false, 'same file: never');
  assert.equal(shouldRebuild(hit, 200, 1_000_000 + 5 * 60_000), false, 'changed, but read 5 minutes ago');
  assert.equal(shouldRebuild(hit, 200, 1_000_000 + 10 * 60_000), true, 'changed, and 10 minutes on');
});

check('the routes send selling rates and godowns, never cost or value', () => {
  const src = fs.readFileSync(new URL('../../index.mjs', import.meta.url), 'utf8');
  const route = src.slice(src.indexOf("app.get('/api/stock/item-prices'"), src.indexOf("app.get('/api/stock/by-code'"));
  assert.ok(route.includes('PriceLevels.itemPrices({ firm: wh.key'));
  assert.doesNotMatch(route, /closingVal|\.rate\b(?!s)|costRate|value/i);
  const list = src.slice(src.indexOf("app.get('/api/stock', wrap"), src.indexOf("app.get('/api/stock/item-prices'"));
  assert.ok(list.includes('if (top) r.tallyRate = top;'));
});

check("a salesman's item line shows the Tally rate, not the cost rate", () => {
  const stock = fs.readFileSync(new URL('../../../src/mobile/screens/Stock.tsx', import.meta.url), 'utf8');
  assert.ok(stock.includes('const noValue = qtyOnly || '));
  assert.ok(stock.includes('subtitle={noValue ? (r.tallyRate && !noMoney ? <PriceTag p={r.tallyRate} /> : r.group)'));
  assert.ok(stock.includes("rightSub={noValue ? 'in stock'"), 'quantity, never value, on his line');
  assert.ok(stock.includes('<TallyPrices rows={card.data?.rows}'));
  for (const to of ['/m/prices', '/m/shortage', '/m/dispatch']) assert.ok(stock.includes(`to: '${to}'`), to);
  assert.ok(stock.includes(String.raw`.replace(/^[\d,]+ /, '')`));
  assert.ok(stock.includes(String.raw`/^(\d{4})(\d{2})(\d{2})$/`));
});

console.log(`\n${passed} passed`);
