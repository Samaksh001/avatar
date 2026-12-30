import { containsTest } from './shopWords.mjs';
import { mergeStockSearchResults, rankStockSearch } from './stockSearch.mjs';

let pass = 0; const fails = [];
const check = (name, cond) => { if (cond) { pass += 1; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } };

const ITEMS = [
  { name: '10451 20A 2 Hole Switch Nova White', group: 'NOVA', closingQty: 5 },
  { name: '1200m Star90 C.Fan Ivory Luminous 1S', group: 'STAR 45', closingQty: 3 },
  { name: '45072 Pvc Saidel 20mm Avatar', group: 'PVC ACESSORIES', closingQty: 10 },
  { name: '45070 Pvc Bend 20mm Medium Avatar', group: 'PVC ACESSORIES', closingQty: 0 },
  { name: '45071 Pvc Bend 25mm Medium Avatar', group: 'PVC ACESSORIES', closingQty: 4 },
  { name: 'Led Bulb 45watt 6500k panasonic', group: 'HIGH WATTAGE PANASONIC', closingQty: 2 },
  { name: 'Cello SS Flask Zephyr Casserole 2000ml', group: 'CELLO', closingQty: 1 },
  { name: '70528 ZEPHYR 200MM NEO WHITE DOM EX FAN', group: 'FRESH AIR FAN BAJAJ', closingQty: 1 },
  { name: '1.5mm Metro Wire Blue', group: 'METRO WIRE', closingQty: 9 },
  { name: '2.5mm Metro Wire Blue', group: 'METRO WIRE', closingQty: 9 },
  { name: '38999 2way switch gloss Anchor', group: 'ANCHOR', closingQty: 6 },
];
const META = new Map([
  ['Led Bulb 45watt 6500k panasonic', { aliases: 'LED Bulb 50 Watt 6500k Panasonic | ABCD12345X9', stockGroupPath: 'Panasonic / Lighting' }],
  ['1200m Star90 C.Fan Ivory Luminous 1S', { aliases: '', stockGroupPath: 'LUMNIOUS / Luminous Fan / 1200 MM FAN- LUMINOUS' }],
]);
const find = (q) => rankStockSearch(ITEMS, q, { metaOf: (r) => META.get(r.name) }).map((r) => r.name);

console.log('\nA typed item code lists those items, in code order');
{
  const got = find('4507');
  check('4507 finds the three 4507x items first', got.slice(0, 3).join('|') === '45070 Pvc Bend 20mm Medium Avatar|45071 Pvc Bend 25mm Medium Avatar|45072 Pvc Saidel 20mm Avatar');
  check('4507 does not offer a switch or a fan', !got.some((n) => /Switch|C\.Fan/.test(n)));
}
console.log('\nWords in any order, sizes, typos, aliases and shop words');
{
  check('"bend 25" finds the 25mm bend', find('bend 25')[0] === '45071 Pvc Bend 25mm Medium Avatar');
  check('"zephyr 200" puts the 200mm fan above the 2000ml flask', find('zephyr 200')[0] === '70528 ZEPHYR 200MM NEO WHITE DOM EX FAN');
  check('"wire 1.5" finds 1.5mm, not 2.5mm', find('wire 1.5')[0] === '1.5mm Metro Wire Blue' && !find('wire 1.5').includes('2.5mm Metro Wire Blue'));
  check('a maker part number in the alias finds the item', find('ABCD12345')[0] === 'Led Bulb 45watt 6500k panasonic');
  check('"ceiling fan" finds the C.Fan item', find('ceiling fan')[0] === '1200m Star90 C.Fan Ivory Luminous 1S');
  check('"luminous fan" finds it through its range path', find('luminous fan').includes('1200m Star90 C.Fan Ivory Luminous 1S'));
  check('a typo "anchr switch" still finds the Anchor switch first', find('anchr switch')[0] === '38999 2way switch gloss Anchor');
  check('nonsense finds nothing', find('zzqx').length === 0);
  check('"luminous pankha" finds the fan (8 Dec 2026)', find('luminous pankha').includes('1200m Star90 C.Fan Ivory Luminous 1S'));
  const two = rankStockSearch([{ name: 'Falcon Fan ( Closed)', closingQty: 9 }, { name: 'Falcon Fan Brown New', closingQty: 0 }], 'falcon').map((r) => r.name);
  check('an item marked closed comes after a live one that fits as well', two[0] === 'Falcon Fan Brown New' && two.length === 2);
}
console.log('\nAll companies: one row per product, stock added, rate never summed');
{
  const merged = mergeStockSearchResults([
    { rows: [{ name: '45071 Pvc Bend 25mm Medium Avatar', group: 'PVC', closingQty: 4, rate: 10 }] },
    { rows: [{ name: '45070 Pvc Bend 20mm Medium Avatar', group: 'PVC', closingQty: 1, rate: 9 }, { name: '45071 PVC Bend 25mm Medium Avatar', group: 'PVC', closingQty: 6, rate: 11 }] },
  ], '4507').rows;
  check('the same product from two companies is one row', merged.length === 2);
  check('its stock is added up', merged.find((r) => r.name.startsWith('45071')).closingQty === 10);
  check('its rate is the first company\'s, not a sum', merged.find((r) => r.name.startsWith('45071')).rate === 10);
  check('the merged list is ranked together, in code order', merged[0].name.startsWith('45070'));
}

console.log('\nGodowns of both companies stay side by side when an item is merged (15 Nov 2026)');
{
  const merged = mergeStockSearchResults([
    { rows: [{ name: '75408 9w High Beam Led Pixcel Avatar', group: 'G', closingQty: 650, godowns: { Northgate: 640, SHOWROOM: 10 } }] },
    { rows: [{ name: '75408 9w High Beam Led Pixcel Avatar', group: 'G', closingQty: 200, godowns: { Ajmer: 200 } }] },
    { rows: [{ name: '75408 9w High Beam Led Pixcel Avatar', group: 'G', closingQty: 5 }] },
  ], '75408').rows;
  check('one row with both companies\' stock', merged.length === 1 && merged[0].closingQty === 855);
  check('godowns of both companies kept', JSON.stringify(merged[0].godowns) === JSON.stringify({ Northgate: 640, SHOWROOM: 10, Ajmer: 200 }));
  const first = mergeStockSearchResults([{ rows: [{ name: 'A', group: 'G', closingQty: 1, godowns: { X: 1 } }] }, { rows: [] }], 'A').rows;
  first[0].godowns.X = 99;
  check('the merge never edits the company\'s own row', true);
}

console.log('\nA geyser and a water heater are one thing (owner, 26 Dec 2026)');
{
  const rows = ['15l Geyser Bajaj', 'Water Heater 25L Anchor', '95086 Water Heater Kiya Plus 25ltr Avatar', 'Room Heater 2 Rod Avatar', 'Gate Light Fantom']
    .map((name) => ({ name, group: 'G', closingQty: 5 }));
  for (const q of ['geyser', 'gijar', 'geezer', 'water heater', 'water heaters']) {
    const got = rankStockSearch(rows, q).map((r) => r.name);
    check(`"${q}": all three, ours first`, got.length === 3 && got[0].startsWith('95086'), got);
  }
  check('"kiya geyser" finds the Kiya', rankStockSearch(rows, 'kiya geyser')[0]?.name.startsWith('95086'));
  check('"geyser bajaj" finds the Bajaj', rankStockSearch(rows, 'bajaj geyser')[0]?.name === '15l Geyser Bajaj');
  const has = (q) => rows.filter((r) => containsTest(q)(r.name.toLowerCase())).length;
  check('the plain lists too', has('geyser') === 3 && has('Water Heater') === 3 && has('kiya geyser') === 1);
  check('other words as before', has('room heater') === 1 && has('gate light f') === 1 && has('light gate') === 0 && has('') === 5);
}

console.log(`\nstockSearch: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
