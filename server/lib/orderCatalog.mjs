import { resolveWarehouses } from './warehouseRuntime.mjs';
import { stockReport } from './reports.mjs';
import { detectBrand } from './aiOrderWriterCore.mjs';
import { normName, isAvatarItem } from './util.mjs';
import { profile, profileVersion } from './companyProfileCore.mjs';
import * as Pricing from './pricing/engine.mjs';
import { rankStockSearch } from './stockSearch.mjs';

const UNBRANDED = 'OTHER / UNBRANDED';

function brandOf(meta) {
  if (isAvatarItem(meta)) return (profile().brand.name || 'Own brand').toUpperCase();
  const b = detectBrand(meta.name);
  return b && b !== 'avatar' ? b.toUpperCase() : UNBRANDED;
}

const _cache = new Map();
export function catalogRows(firm) {
  const whs = resolveWarehouses(firm || '__combined__');
  const count = whs.reduce((a, wh) => a + wh.itemMeta.size, 0);
  const key = `${(firm || '__combined__')}::${count}::${profileVersion()}`;
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.at < 300000) return hit.rows;

  const stockByName = new Map();
  for (const r of stockReport(whs, {}).rows || []) stockByName.set(normName(r.name), { closingQty: r.closingQty });

  const rows = [];
  for (const wh of whs) {
    for (const meta of wh.itemMeta.values()) {
      const st = stockByName.get(normName(meta.name));
      const priced = Pricing.getPriceForItem({ itemName: meta.name });
      rows.push({
        name: meta.name, firm: wh.firm,
        brand: brandOf(meta), own: isAvatarItem(meta),
        category: meta.parentStockGroup || '(Uncategorized)',
        sub: meta.directStockGroup || '(Ungrouped)',
        unit: meta.unit || 'PCS',
        rate: priced?.sellingPrice > 0 ? priced.sellingPrice : null,
        closingQty: st ? st.closingQty : null,
        soldQty: meta.soldQty || 0,
        lastSaleDate: meta.lastSaleDate || '',
      });
    }
  }
  for (const [k, v] of _cache) if (Date.now() - v.at > 300000) _cache.delete(k);
  _cache.set(key, { at: Date.now(), rows });
  return rows;
}

export function getCatalogTree(firm) {
  const rows = catalogRows(firm);
  const brands = new Map();
  for (const r of rows) {
    if (!brands.has(r.brand)) brands.set(r.brand, { brand: r.brand, itemCount: 0, soldQty: 0, categories: new Map() });
    const b = brands.get(r.brand);
    b.itemCount++; b.soldQty += r.soldQty;
    if (!b.categories.has(r.category)) b.categories.set(r.category, { category: r.category, itemCount: 0, soldQty: 0, subs: new Map() });
    const c = b.categories.get(r.category);
    c.itemCount++; c.soldQty += r.soldQty;
    if (!c.subs.has(r.sub)) c.subs.set(r.sub, { sub: r.sub, itemCount: 0, soldQty: 0 });
    const s = c.subs.get(r.sub);
    s.itemCount++; s.soldQty += r.soldQty;
  }
  const bySold = (a, b) => b.soldQty - a.soldQty;
  return {
    brands: [...brands.values()].sort(bySold).map((b) => ({
      brand: b.brand, itemCount: b.itemCount,
      categories: [...b.categories.values()].sort(bySold).map((c) => ({
        category: c.category, itemCount: c.itemCount,
        subs: [...c.subs.values()].sort(bySold).map((s) => ({ sub: s.sub, itemCount: s.itemCount })),
      })),
    })),
  };
}

export function getCatalogItems(firm, { brand, category, sub, search, limit = 200 } = {}) {
  let rows = catalogRows(firm);
  if (brand) rows = rows.filter((r) => r.brand === brand);
  if (category) rows = rows.filter((r) => r.category === category);
  if (sub) rows = rows.filter((r) => r.sub === sub);
  if (search && search.trim()) {
    rows = rankStockSearch(rows.map((r) => ({ ...r, group: `${r.brand} ${r.category} ${r.sub}` })), search, { limit: rows.length });
    return { total: rows.length, rows: rows.slice(0, limit) };
  }
  rows = [...rows].sort((a, b) => b.soldQty - a.soldQty);
  return { total: rows.length, rows: rows.slice(0, limit) };
}
