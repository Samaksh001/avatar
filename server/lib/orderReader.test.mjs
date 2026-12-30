import assert from 'node:assert/strict';
import { plainOrderText, hasHindi } from './orderWords.mjs';
import { inPieces } from './orderUnits.mjs';
import { parseOrderText, parseOrderTextWithPrefix, splitIntoOrderBlocks } from './aiOrderWriterCore.mjs';

const read = (text) => parseOrderTextWithPrefix(text).map((l) => `${l.itemText}|${l.qty}|${l.unit}`);

// Numbers, units and Hindi
assert.deepEqual(read('30101 2 darjan'), ['30101|2|darjan']);
assert.deepEqual(read('30101 ५ पीस').map((l) => l.split('|')[1]), ['5'], 'Hindi digits are numbers');
assert.equal(parseOrderText('led bulb 9 watt 100 pcs').length, 1, 'a size and a count are one product');
assert.equal(parseOrderText('led bulb 9 watt 100 pcs')[0].qty, 100);
assert.deepEqual(parseOrderText('31001 10 31003 5 pcs').map((l) => l.qty), [10, 5], 'two codes are still two products');
assert.equal(parseOrderText('30101 1,000 pcs')[0].qty, 1000);
assert.ok(hasHindi('फैन') && !/[\u0900-\u097f]/.test(plainOrderText('फैन दो दर्जन', { isUnit: (w) => w === 'dozen' })), 'known Hindi words become English');

// Dozen and gross are certain only for an item billed per piece
assert.deepEqual(inPieces(2, 'darjan', 'pcs'), { qty: 24, unit: 'pcs', note: '2 dozen = 24 pcs' });
assert.equal(inPieces(2, 'gross', 'Nos')?.qty, 288);
assert.equal(inPieces(2, 'dozen', 'box'), null);
assert.equal(inPieces(2, 'peti', 'pcs'), null, 'a carton is not a fixed count');

// Nothing typed may vanish
const typed = parseOrderTextWithPrefix('30101 10\nfan regulator\n30103 5\nled bulb 12w');
assert.equal(typed.typed, 4);
assert.equal(typed.length + (typed.headings || []).length + (typed.notes || []).length, 4, 'each typed line is a product, a heading or a note');

// A pasted chat with two shops
const chat = splitIntoOrderBlocks('Shree Lights Kota\n31001 10 pcs\n\nMohan Electric Bundi\n31003 2');
assert.deepEqual(chat.map((b) => [b.retailerNameGuess, b.items.length]), [['Shree Lights Kota', 1], ['Mohan Electric Bundi', 1]], 'a blank line lets a new shop start');
const known = splitIntoOrderBlocks('Shree Lights Kota\n31001 10 pcs\nMohan Electric Bundi\n31003 2', { shopOf: (l) => (/Mohan/.test(l) ? 'sure' : '') });
assert.equal(known.length, 2, 'a shop name in the books starts a new shop without a blank line');
const empty = splitIntoOrderBlocks('Shree Lights Kota\n\nMohan Electric Bundi\n31003 2', { shopOf: () => 'sure' });
assert.deepEqual([empty.length, empty.notRead], [1, ['Shree Lights Kota']], 'a shop with no items is reported');
console.log('orderReader: all ok');
