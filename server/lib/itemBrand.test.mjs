import test from 'node:test';
import assert from 'node:assert/strict';
import { itemCodeOf, brandByItemCode, unplacedLine } from './itemBrand.mjs';

const meta = (name, root) => [name.toLowerCase(), { name, rootStockGroup: root, directStockGroup: root }];
const itemMeta = new Map([
  meta('95031 Dry Iron - Plancha Sumo Ivory Avatar', 'AVATAR'),
  meta('SIG-35999 2 Pin Male/Female', 'AVATAR'),
  meta('75632 5w 4way Pro RGB Auto Changing Avatar', 'AVATAR'),
  meta('450999 2BRXX9 2 Burner Neo Glass Gas Stove Bajaj', 'BAJAJ'),
  meta('450999 Gas Stove Spare', 'CROCKERY'),
  meta('10W Bulb Pro', 'RR Lighting'),
]);

test('item code: the first word when it is a code', () => {
  assert.equal(itemCodeOf('95031 Dry Iron - Plancha Sumo Blk Avatar'), '95031');
  assert.equal(itemCodeOf('SIG-35999 2 Pin Male-Famale Signature'), 'SIG-35999');
  assert.equal(itemCodeOf('sig-35999 x'), 'SIG-35999');
  assert.equal(itemCodeOf('10W Bulb Pro Lumninous'), null);
  assert.equal(itemCodeOf('2.5mm Industrial Wire'), null);
  assert.equal(itemCodeOf('RR LED BULB'), null);
  assert.equal(itemCodeOf(''), null);
});

test('the 4 renamed Avatar items are filed under Avatar by code', () => {
  assert.equal(brandByItemCode(itemMeta, '95031 Dry Iron - Plancha Sumo Blk Avatar'), 'AVATAR');
  assert.equal(brandByItemCode(itemMeta, 'SIG-35999 2 Pin Male-Famale Signature'), 'AVATAR');
  assert.equal(brandByItemCode(itemMeta, '75632 5w 4way Pro RGB Color Changing Avatar'), 'AVATAR');
});

test('a code shared by two brands, an unknown code or no code: no brand', () => {
  assert.equal(brandByItemCode(itemMeta, '450999 2 Burner Old Name'), null);
  assert.equal(brandByItemCode(itemMeta, '99999 Something'), null);
  assert.equal(brandByItemCode(itemMeta, '10W Bulb Pro Lumninous'), null);
  assert.equal(brandByItemCode(new Map(), '95031 Dry Iron'), null);
  assert.equal(brandByItemCode(null, '95031 Dry Iron'), null);
});

test('a line filed by code alone still counts as not placed (a better rule may place it)', () => {
  assert.equal(unplacedLine({ directStockGroup: '(Ungrouped)', rootStockGroup: 'AVATAR' }), true);
  assert.equal(unplacedLine({ directStockGroup: '(Ungrouped)', rootStockGroup: '(Ungrouped)' }), true);
  assert.equal(unplacedLine({ directStockGroup: 'PANEL', rootStockGroup: 'AVATAR' }), false);
});
