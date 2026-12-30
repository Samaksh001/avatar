import assert from 'node:assert/strict';
import { parseOrderLine, parseOrderTextWithPrefix, salesmanSpelling, reviewOrderLine } from './aiOrderWriterCore.mjs';

let n = 0;
const check = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };
const one = (t) => parseOrderLine(t).map((x) => [x.itemText, x.qty]);

check('a line opening "8 PC" keeps the 2 in "JWALA MAX 2" as the product', () => {
  assert.deepEqual(one('8 PC JWALA MAX 2'), [['JWALA MAX 2', 8]]);
  assert.deepEqual(one('4 PC JWALA MAX 3'), [['JWALA MAX 3', 4]]);
  assert.deepEqual(one('1 PC ORBIS 15 LTR'), [['ORBIS 15 LTR', 1]]);
  assert.deepEqual(one('10 PC 150832'), [['150832', 10]]);
});

check('a heading of several words still names the brand for every line under it', () => {
  const L = parseOrderTextWithPrefix('Anchor Luma\n1- box regulator\n8- box switch 6amp');
  assert.deepEqual(L.map((x) => [x.brandContext, x.rangeHeading]), [['anchor', 'Anchor Luma'], ['anchor', 'Anchor Luma']]);
  const B = parseOrderTextWithPrefix('Bajaj mg\nNinja noch 2pc\nWaterproof immersion\n1500w 4pc');
  assert.ok(B.every((x) => x.brandContext === 'bajaj'), 'a product heading under it keeps the brand');
  const Z = parseOrderTextWithPrefix('Luma sheet crome\n12 modular sheet 5box');
  assert.equal(Z[0].rangeHeading, 'Luma sheet crome');
});

check('the salesman\'s note is kept, not dropped', () => {
  const L = parseOrderTextWithPrefix('Anchor Luma\n1- box regulator\nNote_Discunt jo pahele gaya ho bahi lagana hai');
  assert.equal(L.length, 1);
  assert.deepEqual(L.notes, ['Discunt jo pahele gaya ho bahi lagana hai']);
});

check('salesman spellings read as Tally writes them', () => {
  assert.equal(salesmanSpelling('switch 6amp'), 'switch 6a');
  assert.equal(salesmanSpelling('6a sokit'), '6a socket');
  assert.equal(salesmanSpelling('12 modular sheet'), '12m plate');
  assert.equal(salesmanSpelling('Luma sheet crome'), 'Luma plate chrome');
  assert.equal(salesmanSpelling('16a mcb'), '16a mcb');
});

check('the second look flags a brand or size the product does not carry', () => {
  assert.deepEqual(reviewOrderLine('Waterproof immersion 1500w', '95010 Imm Rod 1000Watt Waterproof Avatar'), ['he wrote 1500w; the product says 1000w']);
  assert.deepEqual(reviewOrderLine('bajaj immersion', '95011 Imm Rod 1500Watt Waterproof Avatar'), ['he wrote bajaj, the product is Avatar']);
  assert.deepEqual(reviewOrderLine('bajaj orbis 15 ltr', '151071 BAJAJ GEYSER ORBIS 15L'), []);
  assert.deepEqual(reviewOrderLine('luma switch', '68001 Switch 6a Luma'), []);
});

console.log(`\n${n} passed`);
