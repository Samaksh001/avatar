import * as Store from './store.mjs';
import { makePricer, listIncludesGst } from './prices.mjs';
import { normName } from '../util.mjs';
import { effectivePack } from './packs.mjs';

const r2 = (n) => Math.round(n * 100) / 100;
let cache = null;

let chosen = null;
function ordersUseList() {
  const now = performance.now(); const version = Store.settingsVersion();
  if (!chosen || chosen.version !== version || now - chosen.at >= 1000) chosen = { version, at: now, id: Store.getSetting('ordersUseList', null) };
  return chosen.id;
}
function orderPrices() {
  let listId;
  try { listId = ordersUseList(); } catch { return null; }
  if (!listId) return null;
  if (!cache || cache.listId !== listId || Date.now() - cache.at > 60_000) {
    const lists = Store.listLists();
    const list = lists.find((l) => l.id === Number(listId));
    if (!list) return null;
    const pricer = makePricer(lists, Store.listPrices());
    const withGst = listIncludesGst(list, lists);
    const products = new Map(Store.listProducts().map((p) => [p.id, p]));
    const map = new Map();
    const byProduct = new Map();
    for (const p of products.values()) {
      const price = pricer(p, list.id).price;
      if (price > 0) byProduct.set(p.id, { price: r2(price), unit: p.unit || null, list: list.name, withGst });
    }
    for (const l of Store.listMainLinks()) {
      const p = products.get(l.product_id);
      if (!p) continue;
      const price = pricer(p, list.id).price;
      if (!(price > 0)) continue;
      const key = normName(l.tally_name);
      if (!map.has(key)) map.set(key, { sellingPrice: r2(price * effectivePack(l, { name: l.tally_name }, p)), productCode: p.code || null, matchedTallyName: l.tally_name, priceBookList: list.name, withGst, sheetGstPct: p.gst_pct ?? null });
    }
    cache = { at: Date.now(), listId, map, byProduct };
  }
  return cache;
}

export function orderPriceForItem(itemName) {
  if (!itemName) return null;
  return orderPrices()?.map.get(normName(itemName)) || null;
}

export function orderPriceForProduct(productId) {
  return orderPrices()?.byProduct.get(Number(productId)) || null;
}

export function clearOrderPriceCache() { cache = null; chosen = null; }

let siblings = null;
export function siblingItems(itemName) {
  if (!itemName) return [];
  if (!siblings || Date.now() - siblings.at > 60_000) {
    const byProduct = new Map(); const of = new Map();
    let links = [];
    try { links = Store.listMainLinks(); } catch { links = []; }
    for (const l of links) {
      const k = `${l.product_id}|${Number(l.pack) || 1}`;
      if (!byProduct.has(k)) byProduct.set(k, []);
      byProduct.get(k).push(l.tally_name);
      of.set(normName(l.tally_name), k);
    }
    siblings = { at: Date.now(), byProduct, of };
  }
  const k = siblings.of.get(normName(itemName));
  if (!k) return [];
  return [...new Set(siblings.byProduct.get(k))].filter((n) => normName(n) !== normName(itemName));
}
export function clearSiblingCache() { siblings = null; }
