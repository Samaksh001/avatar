import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
const { assertTestEnvironment } = await import('../testEnvironmentGuard.mjs');
assertTestEnvironment();
// The made-up books sell everything at 18%. In this test's own copy one bulb is a 5% item, in every firm that has it.
const books = path.join(process.env.AVATAR_DATA_ROOT, 'companies');
for (const firm of fs.readdirSync(books)) {
  const db = new Database(path.join(books, firm, 'avatar-sync.db'));
  db.prepare("UPDATE stock_items SET gst_rate = 5 WHERE item_name LIKE '31001 %'").run();
  db.close();
}
// The demo has a filled price list. This test sets its own prices, so its own copy starts without them.
const meta = new Database(path.join(process.env.AVATAR_DATA_ROOT, 'avatar_meta.db'));
if (meta.prepare("SELECT 1 FROM sqlite_master WHERE name = 'pb_links'").get()) meta.exec('DELETE FROM pb_links; DELETE FROM pb_products;');
meta.close();
await import('../metaDb.mjs'); await import('../warehouse.mjs');
const { listCompanies, resolveWarehouses } = await import('../warehouseRuntime.mjs');
const { normName } = await import('../util.mjs');
const { gstRateOf } = await import('../gstRate.mjs');
const { itemGstRate } = await import('../itemGst.mjs');
const { getRetailerItemPrice } = await import('./retailerPricing.mjs');
const { getActivePriceForItem } = await import('./activePriceLookup.mjs');
const { lastBilledRate } = await import('../lastBilledRate.mjs');
const Store = await import('../priceBook/store.mjs');
const { clearOrderPriceCache } = await import('../priceBook/orderPrice.mjs');
const Engine = await import('../priceBook/engine.mjs');
const Catalogue = await import('../priceBook/catalogue.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail).slice(0, 700)); } }
const r2 = (n) => Math.round(n * 100) / 100;

const firm = (listCompanies().companies || []).map((c) => c.name).find((n) => /alpha.*testing/i.test(n));
if (!firm) { console.log('SKIP: needs the Alpha Testing books (TEST_BOOKS=testing).'); process.exit(0); }
const wh = resolveWarehouses(firm)[0];

const sold = new Map(); const each = new Map();
for (const it of wh.items) if (it.cls === 'SALES' && it.mag > 0 && it.qty) { const k = normName(it.name); sold.set(k, (sold.get(k) || 0) + 1); if (!each.has(k)) each.set(k, []); each.get(k).push(it.mag / Math.abs(it.qty)); }
const usual = (k) => { const s = (each.get(k) || []).slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; };
const pick = (rate) => [...wh.itemMeta.values()].filter((m) => (sold.get(normName(m.name)) || 0) >= 3 && usual(normName(m.name)) > 20 && gstRateOf(m).rate === rate && !gstRateOf(m).assumed)
  .sort((a, b) => (sold.get(normName(b.name)) - sold.get(normName(a.name))) || a.name.localeCompare(b.name))[0];
const at18 = pick(18); const at5 = pick(5);
check('the books give an 18% item and a 5% item', at18 && at5, { at18: at18?.name, at5: at5?.name });
console.log(`  18%: ${at18.name} (${gstRateOf(at18).source}); 5%: ${at5.name} (${gstRateOf(at5).source})`);

const rlpOf = (m) => r2((usual(normName(m.name)) * 1.18) / 0.61); const landOf = (m) => r2(usual(normName(m.name)) * 0.9 * 1.18);
Store.addProducts([
  { sheet: 'GST TEST', section: 'T', code: 'G18', name: 'GST test eighteen', rlp: rlpOf(at18), discount_pct: 39, landing: landOf(at18), gst_pct: 18 },
  { sheet: 'GST TEST', section: 'T', code: 'G05', name: 'GST test five', rlp: rlpOf(at5), discount_pct: 39, landing: landOf(at5), gst_pct: 18 },
], { by: 'test' });
const prod = (code) => Store.listProducts().find((p) => p.code === code);
Store.setLink({ firm, tallyName: at18.name, productId: prod('G18').id, pack: 1 }, { by: 'test' });
Store.setLink({ firm, tallyName: at5.name, productId: prod('G05').id, pack: 1 }, { by: 'test' });
const saved = Store.saveList({ name: 'GST test dealer', base: 'rlp', op: 'less', pct: 0, use_product_discount: 1, round_to: 0 }, { by: 'test' });
const listId = saved?.id ?? Store.listLists().find((l) => l.name === 'GST test dealer')?.id;
Store.setSetting('ordersUseList', listId); clearOrderPriceCache();
const dealer18 = r2(rlpOf(at18) * 0.61); const dealer5 = r2(rlpOf(at5) * 0.61); 

const shop = [...wh.ledgers.values()].filter((l) => !l.priceLevel).map((l) => l.name).sort()
  .find((s) => !lastBilledRate(wh, s, at18.name) && !lastBilledRate(wh, s, at5.name));

for (const [item, dealer, rate] of [[at18, dealer18, 18], [at5, dealer5, 5]]) {
  const list = getActivePriceForItem(item.name);
  check(`${rate}%: the list keeps its price with GST (${dealer})`, list?.listPriceWithGst === dealer, list);
  check(`${rate}%: the order rate is the list less ${rate}% (${r2(dealer / (1 + rate / 100))})`, list?.sellingPrice === r2(dealer / (1 + rate / 100)) && list.gstRate === rate, list);
  const ord = getRetailerItemPrice({ firm, retailerLedgerName: shop, itemName: item.name });
  check(`${rate}%: a shop with no level and no bill of its own is billed that, from the price list`, ord.rate === r2(dealer / (1 + rate / 100)) && ord.source === 'default_price_list', ord);
  check(`${rate}%: the rate says where the GST went`, /with GST, less \d+% GST/.test(ord.reason || ''), ord.reason);
}
{
  const other = [...wh.itemMeta.values()].find((m) => m.name !== at18.name && m.name !== at5.name && !getActivePriceForItem(m.name) && gstRateOf(m).rate === 18);
  Store.setLink({ firm, tallyName: other.name, productId: prod('G18').id, pack: 1 }, { by: 'test' });
  const { clearSiblingCache } = await import('../priceBook/orderPrice.mjs');
  clearOrderPriceCache(); clearSiblingCache();
  const sib = getActivePriceForItem(other.name);
  check('a colour with no list rate takes its sibling\'s, less GST', sib?.sellingPrice === r2(dealer18 / 1.18) && sib?.listPriceWithGst === dealer18, sib);
  const ord = getRetailerItemPrice({ firm, retailerLedgerName: shop, itemName: other.name });
  check('and an order for it is billed the same as its sibling', lastBilledRate(wh, shop, other.name) != null || ord.rate === getRetailerItemPrice({ firm, retailerLedgerName: shop, itemName: at18.name }).rate, ord);
  const { orderRateFromList } = await import('./activePriceLookup.mjs');
  check('a rate shared from a colour keeps its name', orderRateFromList({ sellingPrice: 118, sharedFrom: 'X Red' }, other.name).sharedFrom === 'X Red');
}
check('the 5% item is not cut by 18% (the old way)', getActivePriceForItem(at5.name).sellingPrice !== r2(dealer5 / 1.18));

const cat = Catalogue.catalogue({ orderRates: true });
const row5 = cat.rows.find((r) => r.code === 'G05');
check('phone: shop rate = the order rate, without GST', row5.orderRate === r2(dealer5 / 1.05), row5);
check('phone: the RLP carries the item\'s own GST rate (5%, from Tally)', row5.gst === 5 && row5.gstAssumed === false, row5);

const costList = Store.saveList({ name: 'At cost', base: 'cost', op: 'plus', pct: 10, round_to: 0 }, { by: 'test' });
Store.setSetting('ordersUseList', costList?.id ?? Store.listLists().find((l) => l.name === 'At cost')?.id); clearOrderPriceCache();
Store.updateProduct?.(prod('G18').id, { cost: 100 }, { by: 'test' });
const atCost = getActivePriceForItem(at18.name);
check('a list on the purchase cost is used as it is', !atCost || atCost.listPriceWithGst === null, atCost);
Store.setSetting('ordersUseList', listId); clearOrderPriceCache();

const unknown = itemGstRate('No such item anywhere 123');
check('an unknown item: 18%, GST rate assumed', unknown.rate === 18 && unknown.assumed && /assumed/i.test(unknown.note), unknown);

Store.setSetting('companies', [firm]);
const m = Engine.margins({ from: '2024-04-01', to: '2026-12-31', traded: true });
check('margins read the Testing book named in the setting', m.books.includes(firm), m.books);
const rowOf = (code) => m.byProduct.find((r) => String(r.label || '').includes(code === 'G18' ? 'GST test eighteen' : 'GST test five'));
for (const [code, dealer, rate] of [['G18', dealer18, 18], ['G05', dealer5, 5]]) {
  const r = rowOf(code);
  check(`margins ${rate}%: the list is set against bills less ${rate}% GST (${r2(dealer / (1 + rate / 100))})`, r && Math.abs(r.listRate - dealer / (1 + rate / 100)) < 0.02, r && { listRate: r.listRate, saleRate: r.saleRate });
  check(`margins ${rate}%: margin = (sales - cost) / sales, both without GST`, r && r.coveredSales > 0 && Math.abs(r.marginPct - r2(((r.coveredSales - r.cost) / r.coveredSales) * 100)) < 0.02, r && { marginPct: r.marginPct, coveredSales: r.coveredSales, cost: r.cost });
}
const lv = Engine.marginLevers({ from: '2024-04-01', to: '2026-12-31' });
check('the margin levers run on the same books', Array.isArray(lv?.levers), Object.keys(lv || {}));

console.log(`\ngstOrderMargin: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
