import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configureLocalMetaDb } from '../metaDbRuntime.mjs';
import { configureLocalWarehouse, withScopedWarehouse } from '../warehouseRuntime.mjs';
import { normName } from '../util.mjs';

const FILE = join(mkdtempSync(join(tmpdir(), 'one-rate-')), 'meta.db');
configureLocalMetaDb(() => new Database(FILE));
const Orders = await import('../orderManagement.mjs');
const OrderLink = await import('../orderLink.mjs');
const Core = await import('./retailerPricingCore.mjs');
const Pricing = await import('./retailerPricing.mjs');
const { orderLinesFor } = await import('./priceLevelAccess.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'One Rate Co', SHOP = '101 LEVEL SHOP', GEYSER = '1501 GEYSER 15L', CABLE = '4501 CABLE 6MM';
const item = (name) => ({ name, group: 'Goods', closingQty: 9, rate: 50, firm: FIRM });
const books = (over = {}) => ({
  key: 'one-rate-key', name: FIRM, firm: FIRM, lastSyncedAt: '2026-12-09T00:00:00Z',
  ledgers: new Map([[normName(SHOP), { name: SHOP, priceLevel: 'Anchor Metro Rate' }]]),
  itemPriceLevelRate: new Map(), 
  items: [
    { cls: 'SALES', party: SHOP, name: GEYSER, qty: 1, rate: 9999, mag: 5600.5, date: '20261101', voucherNo: 'S-1' },
    { cls: 'SALES', party: SHOP, name: CABLE, qty: 1, rate: 2000, mag: 720.5, date: '20261101', voucherNo: 'S-2' },
  ],
  stockSummary: [item(GEYSER), item(CABLE)], itemMeta: new Map([GEYSER, CABLE].map((n) => [normName(n), { name: n, unit: 'PCS' }])),
  vouchers: [], godowns: [], godownStock: new Map(), ...over,
});
let asked = [];
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
const lists = (rates, asOfDate = '20261110') => (a) => { asked.push(a); const r = rates[a.itemName]; return r ? { rate: r, asOfDate, level: a.priceLevel } : null; };
const serve = (wh, levelRate) => configureLocalWarehouse({ listCompanies: () => ({ ok: true, companies: [{ key: wh.key, name: wh.name }] }), getWarehouse: () => wh, resolveWarehouses: () => [wh], ...(levelRate ? { levelRate } : {}) });
const salesman = { id: 5, role: 'Salesman', name: 'Test Salesman' };
const channels = (name) => ({
  'PC form, Pick products (shown)': Orders.priceLookupBatch({ firm: FIRM, itemNames: [name], retailerLedgerName: SHOP }).rows[0].retailerPrice?.rate,
  'Pick products (saved)': Orders.priceItemsForRetailer({ firm: FIRM, retailerLedgerName: SHOP, items: [{ stockItemName: name, quantity: 2, rate: 1 }] })[0].rate,
  'salesman\'s order (saved)': orderLinesFor(salesman, { firm: FIRM, retailerLedgerName: SHOP, items: [{ stockItemName: name, quantity: 2, rate: 1 }] }, Orders.priceItemsForRetailer)[0].rate,
  'shop app, order link': OrderLink.retailerRate(FIRM, SHOP, name),
  'Type it, WhatsApp': Pricing.getRetailerItemPrice({ firm: FIRM, retailerLedgerName: SHOP, itemName: name }).rate,
});
const allAre = (name, rate) => { const got = channels(name); check(`${name}: every channel gives ${rate}`, Object.values(got).every((r) => r === rate), got); };

console.log('The synced table empty, as it really is: the level comes from Tally\'s price lists');
const wh = books();
serve(wh, lists({ [GEYSER]: 7100.5, [CABLE]: 1440.25 }));
allAre(GEYSER, 7100.5);
allAre(CABLE, 1440.25);
check('the lists are asked by the company\'s key and the shop\'s own level', asked.every((a) => a.firm === 'one-rate-key' && a.priceLevel === 'Anchor Metro Rate'), asked[0]);

console.log('A table with rows: it has no discount column, so Tally\'s lists still win');
serve(books({ itemPriceLevelRate: new Map([[`${normName(GEYSER)}::anchor metro rate`, { rate: 13500 }]]) }), lists({ [GEYSER]: 7100.5 }));
allAre(GEYSER, 7100.5);

console.log('An item Tally\'s lists do not price at this level: the shop\'s last bill, not the table');
serve(books({ itemPriceLevelRate: new Map([[`${normName(CABLE)}::anchor metro rate`, { rate: 2800 }]]) }), lists({ [GEYSER]: 7100.5 }));
allAre(CABLE, 720.5);

console.log('No price lists here (the cloud, or books without them): the table');
const table = new Map([[`${normName(GEYSER)}::anchor metro rate`, { rate: 7000 }]]);
serve(books({ itemPriceLevelRate: table }), () => undefined);
allAre(GEYSER, 7000);
serve(books({ itemPriceLevelRate: table }));
allAre(GEYSER, 7000);
asked = [];
serve(books(), lists({ [GEYSER]: 7100.5 }));
const cloud = withScopedWarehouse(books({ itemPriceLevelRate: table }), () => Core.getRetailerItemPrice({ firm: FIRM, retailerLedgerName: SHOP, itemName: GEYSER }));
check('a cloud company never asks this PC\'s files', cloud.rate === 7000 && asked.length === 0, { rate: cloud.rate, asked });

console.log('The price level always wins over the shop\'s own bill, newer or not (17 Dec 2026)');
const billed = (d) => { const b = books(); b.items.forEach((i) => { i.date = d; }); return b; };
serve(billed(ago(50)), lists({ [GEYSER]: 7100.5 }, ago(130))); allAre(GEYSER, 7100.5);
serve(billed(ago(50)), lists({ [GEYSER]: 7100.5 }, ago(20))); allAre(GEYSER, 7100.5);
serve(billed(ago(50)), lists({ [GEYSER]: 7100.5 }, ago(50))); allAre(GEYSER, 7100.5);
serve(billed(ago(200)), lists({ [GEYSER]: 7100.5 }, ago(300))); allAre(GEYSER, 7100.5);
serve(books(), lists({ [GEYSER]: 7100.5 }));

console.log('One function');
check('the old name is the same function', Pricing.getRetailerItemPrice === Core.getRetailerItemPrice && Pricing.resolveRetailerPriceLevel === Core.resolveRetailerPriceLevel);
check('no caller can hand in another way to find a level\'s rate', Core.getRetailerItemPrice({ firm: FIRM, retailerLedgerName: SHOP, itemName: GEYSER, getRateAtLevel: () => ({ rate: 1 }) }).rate === 7100.5);

console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
