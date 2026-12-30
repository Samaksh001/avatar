import * as Store from './pricingStore.mjs';
import { normName } from '../util.mjs';
import { orderPriceForItem, siblingItems } from '../priceBook/orderPrice.mjs';
import { itemGstRate } from '../itemGst.mjs';
import { withoutGst } from '../gstRate.mjs';
let cache = null;
const TTL_MS = 5 * 60 * 1000;
function combinedPriceMap() {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.map;
  const map = new Map();
  for (const version of Store.listActiveVersions('__combined__')) {
    for (const row of Store.listRows(version.id)) {
      if (!(row.selling_price > 0)) continue;
      const entry = { sellingPrice: Math.round(row.selling_price * 100) / 100, productCode: row.product_code ?? null, matchedTallyName: row.matched_tally_name ?? null };
      const tally = normName(row.matched_tally_name || ''); const imported = normName(row.imported_name || '');
      if (tally && !map.has(tally)) map.set(tally, entry);
      if (imported && !map.has(imported)) map.set(imported, entry);
    }
  }
  cache = { at: Date.now(), map }; return map;
}
export function getActivePriceForItem(itemName) {
  if (!itemName) return null;
  const own = (name) => orderPriceForItem(name) || combinedPriceMap().get(normName(name)) || null;
  let entry = own(itemName);
  if (!entry) for (const sib of siblingItems(itemName)) { const e = own(sib); if (e) { entry = { ...e, sharedFrom: sib }; break; } }
  if (!entry) return null;
  return orderRateFromList(entry, itemName);
}

export function orderRateFromList(entry, itemName) {
  const listPrice = Number(entry.sellingPrice) || 0;
  if (entry.withGst === false) return { ...entry, listPriceWithGst: null, gstRate: null, gstSource: null, gstAssumed: false, gstNote: null };
  const g = itemGstRate(itemName, { sheetPct: entry.sheetGstPct ?? null });
  return {
    ...entry,
    sellingPrice: Math.round(withoutGst(listPrice, g) * 100) / 100,
    listPriceWithGst: listPrice,
    gstRate: g.rate, gstSource: g.source, gstAssumed: g.assumed, gstNote: g.note,
  };
}
