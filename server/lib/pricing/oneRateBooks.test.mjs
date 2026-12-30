await import('../metaDb.mjs'); await import('../warehouse.mjs');
const { listCompanies, resolveWarehouses, withScopedWarehouse } = await import('../warehouseRuntime.mjs');
const { normName } = await import('../util.mjs');
const Orders = await import('../orderManagement.mjs');
const Store = await import('../orderManagementStore.mjs');
await import('../shopCreditCheck.mjs');
const OrderLink = await import('../orderLink.mjs');
const Drafts = await import('../orderDraftEngine.mjs');
const PriceLevels = await import('./priceLevels.mjs');
const { getRetailerItemPrice } = await import('./retailerPricing.mjs');
const { orderLinesFor } = await import('./priceLevelAccess.mjs');
const { tallyOrderLines } = await import('../tallyOrderPayload.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail).slice(0, 900)); } }
const salesman = { id: 5, role: 'Salesman', name: 'Test Salesman' };
const every = (list, want) => { const step = Math.max(1, list.length / want); const out = []; for (let i = 0; out.length < want && Math.floor(i) < list.length; i += step) out.push(list[Math.floor(i)]); return out; };

const firms = (listCompanies().companies || []).map((c) => c.name).filter((n) => /testing/i.test(n));
if (firms.length < 2) { console.log('SKIP: needs the two Testing companies (TEST_BOOKS=testing).'); process.exit(0); }

for (const firm of firms) {
  console.log(`\n${firm}`);
  const wh = resolveWarehouses(firm)[0];
  check('the synced price level table has no rows (as on the server)', !(wh.itemPriceLevelRate?.size > 0), wh.itemPriceLevelRate?.size);
  const bought = new Map();
  for (const it of wh.items) if (it.cls === 'SALES' && it.party && it.name && wh.ledgers.has(normName(it.party)) && wh.itemMeta.has(normName(it.name))) bought.set(`${normName(it.party)}|${normName(it.name)}`, [wh.ledgers.get(normName(it.party)), wh.itemMeta.get(normName(it.name)).name]);
  const keys = [...bought.keys()].sort();
  const withLevel = keys.filter((k) => bought.get(k)[0].priceLevel), without = keys.filter((k) => !bought.get(k)[0].priceLevel);
  const pairs = [...every(withLevel, 2400), ...every(without, 300)].map((k) => bought.get(k));
  const shops = every([...wh.ledgers.values()].filter((l) => l.priceLevel).sort((a, b) => a.name.localeCompare(b.name)), 30);
  const names = every([...wh.itemMeta.values()].map((m) => m.name).sort(), 400);
  let n = 0; for (const s of shops) for (let i = 0; i < 10; i++) { const name = names[(n++ * 37) % names.length]; if (!bought.has(`${normName(s.name)}|${normName(name)}`)) pairs.push([s, name]); }

  const differ = []; let before = 0, beforeSaved = 0, atLevel = 0, none = 0;
  for (const [shop, name] of pairs) {
    const shown = Orders.priceLookupBatch({ firm, itemNames: [name], retailerLedgerName: shop.name }).rows[0].retailerPrice?.rate || 0;
    const line = { stockItemName: name, quantity: 3, rate: 0, amount: 0 };
    const level = shop.priceLevel ? PriceLevels.getItemPriceAtLevel({ firm, itemName: name, priceLevel: shop.priceLevel })?.rate || 0 : 0;
    const got = {
      picked: Orders.priceItemsForRetailer({ firm, retailerLedgerName: shop.name, items: [line] })[0].rate,
      salesman: orderLinesFor(salesman, { firm, retailerLedgerName: shop.name, items: [line] }, Orders.priceItemsForRetailer)[0].rate,
      shopApp: OrderLink.retailerRate(firm, shop.name, name),
      typed: getRetailerItemPrice({ firm, retailerLedgerName: shop.name, itemName: name }).rate || 0,
      ...(level > 0 ? { pcLevel: Math.round(level * 100) / 100 } : {}),
    };
    if (level > 0) atLevel++;
    if (!shown) none++;
    if (Object.values(got).some((r) => r !== shown)) differ.push([shop.name, name, shown, got]);
    const old = withScopedWarehouse(wh, () => getRetailerItemPrice({ firm, retailerLedgerName: shop.name, itemName: name }).rate || 0);
    if (Math.abs(old - shown) > 0.01 * Math.max(shown, 0.01)) { before++; if (level > 0) beforeSaved++; }
  }
  console.log(`  ${pairs.length} pairs of shop and item: ${atLevel} priced at the shop's own level, ${none} with no rate anywhere.`);
  console.log(`  Until 9 Dec ${before} of them (${beforeSaved} with a level rate) were more than 1% apart between the channels.`);
  check(`${pairs.length} pairs, 6 ways to ask: 0 differences`, differ.length === 0 && pairs.length > 2500, { differ: differ.length, first: differ.slice(0, 5) });

  const ordersOf = new Map();
  for (const [shop, name] of every(pairs.filter(([s]) => s.priceLevel), 200)) { if (!ordersOf.has(shop.name)) ordersOf.set(shop.name, []); ordersOf.get(shop.name).push(name); }
  let sent = 0; const off = [];
  for (const [shop, list] of ordersOf) {
    const asked = [...new Set(list)].map((stockItemName) => ({ stockItemName, quantity: 2, unit: wh.itemMeta.get(normName(stockItemName)).unit, rate: 1, amount: 2 }));
    const shown = new Map(Orders.priceLookupBatch({ firm, itemNames: asked.map((l) => l.stockItemName), retailerLedgerName: shop }).rows.map((r) => [r.itemName, r.retailerPrice?.rate || null]));
    const r = Orders.createOrder({ firm, retailerLedgerName: shop, orderDate: '20261209', items: orderLinesFor(salesman, { firm, retailerLedgerName: shop, items: asked }, Orders.priceItemsForRetailer), createdBy: salesman.name, role: 'Salesman' });
    if (!r.ok) { off.push([shop, r.error]); continue; }
    for (const l of tallyOrderLines(Store.getOrderItems(r.id))) { sent++; const want = shown.get(l.stockItemName); if (want != null && (l.rate !== want || Math.abs(l.amount - 2 * want) > 0.011)) off.push([shop, l.stockItemName, want, l.rate, l.amount]); }
  }
  check(`${ordersOf.size} orders, ${sent} lines: the rate shown is the rate saved and sent to Tally`, sent > 100 && off.length === 0, off.slice(0, 5));

  const typed = []; let read = 0;
  for (const [shop, name] of every(pairs.filter(([s]) => s.priceLevel), 12)) {
    const unit = wh.itemMeta.get(normName(name)).unit || 'pcs';
    const l = Drafts.previewText({ firm, retailerLedgerName: shop.name, text: `${name} 1 ${unit}` }).lines?.[0];
    if (!l || normName(l.product) !== normName(name) || !(l.rate > 0)) continue;
    read++;
    const shown = Orders.priceLookupBatch({ firm, itemNames: [name], retailerLedgerName: shop.name }).rows[0].retailerPrice?.rate;
    if (l.rate !== shown) typed.push([shop.name, name, shown, l.rate]);
  }
  check(`Type it: ${read} products read by name, the same rate`, read >= 4 && typed.length === 0, { read, typed });
}

console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
