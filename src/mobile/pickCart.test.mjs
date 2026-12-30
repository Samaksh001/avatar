import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const load = async (file) => {
  const out = path.join(os.tmpdir(), `${path.basename(file, '.ts')}-${process.pid}.mjs`);
  buildSync({ entryPoints: [path.join(here, file)], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
  return import(pathToFileURL(out).href);
};
const { buildIndex, search } = await load('productSearch.ts');
const Cart = await load('pickCart.ts');
const { repriceForRetailer, pickCatalogueRows } = await import(pathToFileURL(path.join(here, '../../server/lib/orderPickPricing.mjs')).href);

let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) pass++; else { fail++; console.log(`  FAILED: ${name}`, extra ?? ''); } };

const rows = [
  { name: 'RACOLD ETERNO PRO 15 LTR', group: 'RACOLD GEYSER', alias: 'ETERNO 15L|RCLD ETERNO 15', unit: 'pcs', qty: 4, rate: 9800 },
  { name: 'RACOLD ETERNO PRO 25 LTR', group: 'RACOLD GEYSER', alias: '', unit: 'pcs', qty: 0, rate: 11200 },
  { name: 'HAVELLS ADONIA I 15 L', group: 'HAVELLS GEYSER', alias: '', unit: 'pcs', qty: 2, rate: 10500 },
  { name: 'AVATAR 9W HAMMER TRI COLOUR', group: 'AVATAR LED', alias: 'HTC9', unit: 'pcs', qty: 120, rate: 145 },
  { name: 'AVATAR 12W HAMMER', group: 'AVATAR LED', alias: '', unit: 'pcs', qty: 50, rate: 160 },
  { name: 'POLYCAB HOUSE WIRE 1.5 SQMM 90 MTR', group: 'POLYCAB WIRE', alias: 'PCB 1.5', unit: 'coil', qty: 30, rate: 1450 },
];
const idx = buildIndex(rows.map((r, id) => ({ ...r, id, section: r.group })));
const top = (q) => search(idx, q, 40).hits.map((h) => h.item.name);

check('"15l" finds the 15 litre geysers, not the 25', top('15l geyser').every((n) => /15/.test(n)) && top('15l geyser').length === 2, top('15l geyser'));
check('"15 ltr" = "15l"', top('racold 15 ltr')[0] === 'RACOLD ETERNO PRO 15 LTR', top('racold 15 ltr'));
check('"15 litre" = "15 ltr"', top('eterno 15 litre')[0] === 'RACOLD ETERNO PRO 15 LTR', top('eterno 15 litre'));
check('brand + model in any order', top('eterno racold 25')[0] === 'RACOLD ETERNO PRO 25 LTR', top('eterno racold 25'));
check('typo in brand: "havels adonia"', top('havels adonia')[0] === 'HAVELLS ADONIA I 15 L', top('havels adonia'));
check('Tally alias: "htc9" finds the hammer tri colour', top('htc9')[0] === 'AVATAR 9W HAMMER TRI COLOUR', top('htc9'));
check('Tally alias: "rcld" finds Racold 15', top('rcld')[0] === 'RACOLD ETERNO PRO 15 LTR', top('rcld'));
check('"hamer 9 watt" finds the 9W, not the 12W', top('hamer 9 watt').join() === 'AVATAR 9W HAMMER TRI COLOUR', top('hamer 9 watt'));
check('wire by size: "polycab 1.5 mm"', top('polycab 1.5 mm')[0] === 'POLYCAB HOUSE WIRE 1.5 SQMM 90 MTR', top('polycab 1.5 mm'));

const item = (r) => ({ name: r.name, group: r.group, unit: r.unit, rate: r.rate, stock: r.qty });
let cart = [];
cart = Cart.setLineQty(cart, item(rows[3]), 1);
cart = Cart.setLineQty(cart, item(rows[0]), 2);
cart = Cart.setLineQty(cart, item(rows[3]), 10);
check('same product twice is one line with the new qty', cart.length === 2 && Cart.qtyOf(cart, rows[3].name) === 10, cart);
check('lines keep the order they were added (no jumping)', cart[0].name === rows[3].name);
check('typed qty is cleaned (decimals, negatives)', Cart.qtyOf(Cart.setLineQty(cart, item(rows[3]), 7.8), rows[3].name) === 7 && Cart.setLineQty(cart, item(rows[3]), -3).length === 1);
check('qty 0 removes the line', Cart.setLineQty(cart, item(rows[0]), 0).length === 1);
let t = Cart.cartTotals(cart);
check('total at list rates', t.amount === 10 * 145 + 2 * 9800 && t.qty === 12 && t.lines === 2, t);
const rates = { [rows[3].name]: { rate: 130, level: 'Metro 45%' } };
t = Cart.cartTotals(cart, rates);
check('the retailer\'s own rate wins over the list rate', t.amount === 10 * 130 + 2 * 9800, t);
check('an asked-but-unpriced item (rate 0) keeps the list rate', Cart.shownRate({ name: 'x', rate: 50 }, { x: { rate: 0, level: null } }) === 50);
const shortCart = Cart.setLineQty(cart, item(rows[0]), 5);
check('more than stock is counted as short', Cart.cartTotals(shortCart).short === 1);
const items = Cart.toOrderItems(cart, rates);
check('order lines carry the Tally name, qty, rate and amount = qty x rate', items[0].stockItemName === rows[3].name && items[0].quantity === 10 && items[0].rate === 130 && items[0].amount === 1300 && items.every((i) => i.amount === Math.round(i.quantity * i.rate * 100) / 100), items);
check('the client-only stock never goes on the wire', items.every((i) => !('stock' in i)));

const raw = Cart.serializeCart(cart, 7);
check('saved cart reads back for the same person', Cart.parseSavedCart(raw, 7).length === 2);
check('another person never sees it', Cart.parseSavedCart(raw, 8).length === 0);
check('a broken saved cart is ignored', Cart.parseSavedCart('{oops', 7).length === 0);
check('the key has person, company and retailer', Cart.pickCartKey(7, 'BETA', 'A K TRADERS') === 'avatar-mobile-pick-cart-v1:7:BETA:A K TRADERS');

const priced = repriceForRetailer([
  { stockItemName: 'A', quantity: 3, rate: 100, amount: 300 },
  { stockItemName: 'B', quantity: 2, rate: 100, amount: 200 },
  { stockItemName: 'C', quantity: 1, rate: 75, amount: 75 },
  { stockItemName: 'D', quantity: 4, rate: 0, amount: 0 },
], {
  retailerRate: (n) => (n === 'A' ? { ok: true, rate: 88.5, priceLevel: 'Metro 45%' } : n === 'B' ? { ok: false } : (() => { throw new Error('boom'); })()),
  listRate: (n) => (n === 'B' ? 95 : 0),
});
check('price level rate first', priced[0].rate === 88.5 && priced[0].amount === 265.5, priced[0]);
check('then the list rate', priced[1].rate === 95 && priced[1].amount === 190, priced[1]);
check('then what the phone showed (a lookup error never loses the line)', priced[2].rate === 75 && priced[2].amount === 75, priced[2]);
check('no rate anywhere stays 0 for the office to fill', priced[3].rate === 0 && priced[3].amount === 0, priced[3]);
const cat = pickCatalogueRows([
  { stockSummary: [{ name: 'X 9W', group: 'LED', closingQty: 5 }], itemMeta: new Map([['x 9w', { aliases: 'X9', unit: 'pcs' }]]) },
  { stockSummary: [{ name: 'X 9W', group: 'LED', closingQty: 3 }] },
], { listRate: () => 120 });
check('catalogue adds stock across companies, keeps alias and rate', cat.length === 1 && cat[0].qty === 8 && cat[0].alias === 'X9' && cat[0].rate === 120 && cat[0].unit === 'pcs', cat);

const idx2 = buildIndex([
  { name: '251964EE Turbo Swift 1200mmCoal Grey Bajaj BLDC', group: 'TURBO PRO FAN BLDC BAJAJ', alias: '251964EE' },
  { name: '251545 1200mm Falcon HS Coal Mine Grey C.Fan Bajaj', group: 'FALCON HS BAJAJ', alias: '' },
  { name: '2 MODULE BOX', group: 'BOX', alias: '' },
].map((r, id) => ({ ...r, id, section: r.group })));
const top2 = (q) => search(idx2, q, 40).hits.map((h) => h.item.name);
check('"pankha" finds fans', top2('pankha').length === 2, top2('pankha'));
check('"turbo swift 1200mm coal" finds 1200mmCoal', top2('turbo swift 1200mm coal')[0]?.startsWith('251964EE'), top2('turbo swift 1200mm coal'));
check('"turbo swift 1200 coal" finds 1200mmCoal', top2('turbo swift 1200 coal')[0]?.startsWith('251964EE'), top2('turbo swift 1200 coal'));
check('"2 module" is not split', top2('2 module')[0] === '2 MODULE BOX', top2('2 module'));
check('rate with paise', Cart.rateLabel(53.56) === '₹53.56' && Cart.rateLabel(54) === '₹54' && Cart.rateLabel(53.5) === '₹53.50', [Cart.rateLabel(53.56), Cart.rateLabel(54), Cart.rateLabel(53.5)]);
check('qty by unit: 30 pcs and 1 Bnd', Cart.qtyByUnit([{ qty: 30, unit: 'pcs' }, { qty: 1, unit: 'Bnd' }]) === '30 pcs · 1 Bnd', Cart.qtyByUnit([{ qty: 30, unit: 'pcs' }, { qty: 1, unit: 'Bnd' }]));
check('saved cart time', Cart.savedCartAt(Cart.serializeCart([{ name: 'A', group: '', unit: '', qty: 1, rate: 0, stock: null }], 5)) != null);

console.log(`pickCart: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
