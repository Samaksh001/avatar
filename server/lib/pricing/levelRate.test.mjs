import assert from 'node:assert/strict';
import { keepFrom, levelNetRate, levelsOn, parseDiscountPct, parseQty, rateOn, slabFor, slabsOf } from './levelRate.mjs';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('the level discount comes off the rate ', () => {
  assert.equal(levelNetRate(4000, parseDiscountPct('45.00')), 2200);
  assert.equal(levelNetRate(120, 45), 66);
});

check('no discount, or a nonsense one, leaves the rate as it is', () => {
  assert.equal(levelNetRate(1011.86, 0), 1011.86);
  assert.equal(levelNetRate(500, parseDiscountPct('')), 500);
  assert.equal(levelNetRate(500, parseDiscountPct('100')), 500);
  assert.equal(levelNetRate(500, parseDiscountPct('-5')), 500);
  assert.equal(levelNetRate(0, 10), null);
  assert.equal(levelNetRate('x', 10), null);
});

check('rounded to paise', () => {
  assert.equal(levelNetRate(148.76, 45), 81.82);
  assert.equal(parseDiscountPct('12.5%'), 12.5);
});

const history = [
  { asOfDate: '20260420', rate: 71, level: 'Metro 45%' },
  { asOfDate: '20260720', rate: 66, level: 'Metro 45%' },
  { asOfDate: '20261205', rate: 80, level: 'Metro 45%' },
];

check('a rate dated ahead waits for its day', () => {
  assert.equal(rateOn(history, '20261204').rate, 66);
  assert.equal(rateOn(history, '20261205').rate, 80);
  assert.equal(rateOn(history, '20260101'), null, 'nothing in force yet');
  assert.equal(rateOn([], '20261204'), null);
});

check('kept: the rate in force and the ones dated later, nothing older', () => {
  assert.deepEqual(keepFrom(history, '20261204').map((e) => e.asOfDate), ['20260720', '20261205']);
  assert.deepEqual(keepFrom(history, '20261231').map((e) => e.asOfDate), ['20261205']);
  assert.deepEqual(keepFrom(history, '20260101').map((e) => e.asOfDate), ['20260420', '20260720', '20261205'], 'none in force yet: all are later');
});

check('levels in force on a day; a level with only a later rate is left out', () => {
  const byLevel = new Map([['metro 45%', history], ['rural', [{ asOfDate: '20261210', rate: 70, level: 'Rural' }]]]);
  const on = levelsOn(byLevel, '20261204');
  assert.deepEqual([...on.keys()], ['metro 45%']);
  assert.equal(on.get('metro 45%').rate, 66);
  assert.equal(levelsOn(undefined, '20261204'), undefined);
});


const read = (f) => (f && typeof f === 'object' ? f['#text'] : f);
const rateNum = (t) => { const n = Number(String(t ?? '').split('/')[0].replace(/,/g, '')); return n > 0 ? n : null; };
check('slabs are read, lowest first, each less its own discount (BETA 100001 Switch 6A Crisp)', () => {
  const list = [
    { ENDINGAT: { '#text': '400.0000 pc.' }, RATE: { '#text': '50.00/pc.' }, DISCOUNT: { '#text': '50' } },
    { ENDINGAT: { '#text': '2000.0000 pc.' }, STARTINGFROM: { '#text': '400.0000 pc.' }, RATE: { '#text': '40.00/pc.' }, DISCOUNT: { '#text': '50' } },
    { STARTINGFROM: { '#text': '2000.0000 pc.' }, RATE: { '#text': '40.00/pc.' }, DISCOUNT: { '#text': '50' } },
  ];
  const slabs = slabsOf(list, read, rateNum);
  assert.deepEqual(slabs.map((x) => [x.from, x.upTo, x.rate]), [[0, 400, 25], [400, 2000, 20], [2000, null, 20]]);
  const entry = { rate: slabs[0].rate, asOfDate: '20260520', slabs };
  assert.equal(slabFor(entry, 10).rate, 25);
  assert.equal(slabFor(entry, 399).rate, 25);
  assert.equal(slabFor(entry, 400).rate, 20, 'from 400 (inclusive) the second slab');
  assert.equal(slabFor(entry, 5000).rate, 20);
  assert.equal(slabFor(entry, undefined).rate, 25, 'no quantity: the first slab');
});
check('Alpha slab with no discount (10A Switch Lyra: below 199 pcs 30, from 199 pcs 28)', () => {
  const slabs = slabsOf([{ ENDINGAT: { '#text': '199.00 pcs' }, RATE: { '#text': '30/pcs' } }, { STARTINGFROM: { '#text': '199.00 pcs' }, RATE: { '#text': '28/pcs' } }], read, rateNum);
  const e = { rate: slabs[0].rate, slabs };
  assert.equal(slabFor(e, 198).rate, 30); assert.equal(slabFor(e, 199).rate, 28);
});
check('a single rate (not a list) is one slab, and slabFor leaves it as it is', () => {
  const slabs = slabsOf({ RATE: { '#text': '4000.00/coil' }, DISCOUNT: { '#text': '45.00' } }, read, rateNum);
  assert.equal(slabs.length, 1); assert.equal(slabs[0].rate, 2200);
  const e = { rate: 2200 }; assert.equal(slabFor(e, 50), e);
  assert.equal(parseQty('1,200.50 pcs'), 1200.5); assert.equal(parseQty(''), null);
});
console.log(`\n${passed} passed`);
