import { geoFactsFor, catKeyword } from './geoMarket/engine.mjs';
import { loadWholesaleCategoryMap } from './geoMarket/geoStore.mjs';
import { getProductStatusMarketRestrictions } from './marketIntelligence.mjs';
import { normName, round2 } from './util.mjs';

const MIN_WHOLESALE = 1000;       
const MIN_CO_BUYERS = 5;          
const MIN_SHARE = 0.35;           
const MIN_TOWN_BUYERS = 2;        
const QUIET_DAYS = 180;           

const pushable = (statuses) => {
  const p = getProductStatusMarketRestrictions(statuses || []).pushAllowed;
  return p !== 'No' && p !== 'Liquidation only';
};
const ymdToDate = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
const dayStr = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const inrShort = (n) => {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) >= 100000) return `₹${(v / 100000).toFixed(1).replace(/\.0$/, '')} lakh`;
  if (Math.abs(v) >= 1000) return `₹${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${v}`;
};
const JUNK_GROUP = /ungrouped|uncategori[sz]ed|^\(|^not applicable$/i;
const cleanPhone = (v) => { const s = String(v || '').trim(); return s.replace(/\D/g, '').length >= 10 ? s : ''; };
const cleanSalesman = (v) => { const s = String(v || '').trim(); return /^\(?\s*(no salesman|none|not set|unassigned|-+)\s*\)?$/i.test(s) ? '' : s; };
const topKey = (m) => { let best = '', bv = -Infinity; for (const [k, v] of m) if (v > bv) { best = k; bv = v; } return best; };

export function getShopsToVisit(whs, { range, scopeRows = null, limit = 1500 } = {}) {
  const facts = geoFactsFor(whs, range);
  const whByFirm = new Map(whs.map((w) => [w.firm, w]));

  const shops = new Map();         
  const productMeta = new Map();   
  const catMeta = new Map();       
  const townShops = new Map();     
  const townRk = new Map();        
  const brandCount = new Map();    
  let maxDate = '';
  for (const f of facts) {
    if (/^cash\b/i.test(f.party || '')) continue;
    const key = `${f.firm}::${f.party}`;
    const town = f.city || '';
    let s = shops.get(key);
    if (!s) {
      s = { key, firm: f.firm, party: f.party, town, district: f.district || '', salesman: f.salesmen || '', total: 0, avatar: 0, wholesale: 0, cats: new Map(), products: new Set(), wholesaleCats: new Map(), lastDate: '' };
      shops.set(key, s);
    }
    if (f.date > s.lastDate) s.lastDate = f.date;
    if (f.date > maxDate) maxDate = f.date;
    s.total += f.amount;
    if (town) { if (!townShops.has(town)) townShops.set(town, new Set()); townShops.get(town).add(key); }
    if (f.isAvatar) {
      s.avatar += f.amount;
      s.cats.set(f.catKey, (s.cats.get(f.catKey) || 0) + f.amount);
      s.products.add(f.rollupName);
      brandCount.set(f.rootStockGroup || 'Avatar', (brandCount.get(f.rootStockGroup || 'Avatar') || 0) + 1);
      let pm = productMeta.get(f.rollupName);
      if (!pm) { pm = { statuses: f.statuses || [], sku: new Map() }; productMeta.set(f.rollupName, pm); }
      pm.sku.set(f.product, (pm.sku.get(f.product) || 0) + f.amount);
      let cm = catMeta.get(f.catKey);
      if (!cm) { cm = { buyers: new Set(), sales: 0, sku: new Map() }; catMeta.set(f.catKey, cm); }
      cm.buyers.add(key); cm.sales += f.amount;
      if (pushable(f.statuses)) cm.sku.set(f.product, (cm.sku.get(f.product) || 0) + f.amount);
      if (town && (f.statuses || []).includes('Range Keeper')) {
        if (!townRk.has(town)) townRk.set(town, new Map());
        const tm = townRk.get(town);
        if (!tm.has(f.rollupName)) tm.set(f.rollupName, { buyers: new Set(), sales: 0 });
        const r = tm.get(f.rollupName); r.buyers.add(key); r.sales += f.amount;
      }
    } else {
      const c = f.parentStockGroup || f.category || '(Uncategorized)';
      s.wholesale += f.amount;
      s.wholesaleCats.set(c, (s.wholesaleCats.get(c) || 0) + f.amount);
    }
  }
  const brand = topKey(brandCount) || 'Avatar';

  const refStr = range && range.to && range.to !== '99999999' ? range.to : dayStr(new Date());
  const ref = refStr < maxDate || !maxDate ? ymdToDate(refStr) : ymdToDate(maxDate);
  const cutoff = dayStr(new Date(ref.getTime() - QUIET_DAYS * 86_400_000));

  const topSkuOfProduct = (name) => topKey(productMeta.get(name)?.sku || new Map()) || name;
  const topSkuOfCat = (cat) => topKey(catMeta.get(cat)?.sku || new Map());
  const catAvg = new Map([...catMeta].map(([c, m]) => [c, m.sales / Math.max(1, m.buyers.size)]));
  const townAvatar = new Map(); 
  let allBuyers = 0, allSales = 0;
  for (const s of shops.values()) {
    if (s.avatar <= 0) continue;
    allBuyers += 1; allSales += s.avatar;
    if (!s.town) continue;
    const t = townAvatar.get(s.town) || { buyers: 0, sales: 0 };
    t.buyers += 1; t.sales += s.avatar; townAvatar.set(s.town, t);
  }
  const overallAvatarAvg = allSales / Math.max(1, allBuyers);

  const pair = new Map(); 
  for (const s of shops.values()) {
    const cats = [...s.cats.entries()].filter(([, v]) => v > 0).map(([c]) => c);
    for (const a of cats) {
      if (!pair.has(a)) pair.set(a, new Map());
      const pm = pair.get(a);
      for (const b of cats) if (a !== b) pm.set(b, (pm.get(b) || 0) + 1);
    }
  }
  const catNames = [...catMeta.keys()].filter((c) => !JUNK_GROUP.test(c) && topSkuOfCat(c)); 

  const avatarCatByKeyword = new Map();
  for (const c of catMeta.keys()) {
    const kw = catKeyword(c);
    if (!avatarCatByKeyword.has(kw)) avatarCatByKeyword.set(kw, []);
    avatarCatByKeyword.get(kw).push(c);
  }
  const manualMap = loadWholesaleCategoryMap();
  const equivalentOf = (wcat) => manualMap.get(normName(wcat)) || (avatarCatByKeyword.get(catKeyword(wcat)) || [])[0] || '';

  const rows = [];
  for (const s of shops.values()) {
    if (s.lastDate < cutoff) continue;
    const offers = [];

    const tm = s.town ? townRk.get(s.town) : null;
    if (tm) {
      for (const [name, r] of tm) {
        if (s.products.has(name) || r.buyers.size < MIN_TOWN_BUYERS) continue;
        if (!pushable(productMeta.get(name)?.statuses)) continue;
        const avg = r.sales / r.buyers.size;
        if (avg <= 0) continue;
        offers.push({
          kind: 'rangeKeeper', offer: name, taskType: 'Push specific Avatar product', taskProduct: topSkuOfProduct(name),
          atStake: avg, why: `Range Keeper item: ${r.buyers.size} shops in ${s.town} buy it, about ${inrShort(avg)} each`,
        });
      }
    }

    if (s.cats.size) {
      for (const b of catNames) {
        if (s.cats.has(b)) continue;
        let bestShare = 0, bestFrom = '', bestCo = 0;
        for (const [a, spent] of s.cats) {
          if (spent <= 0) continue;
          const co = pair.get(a)?.get(b) || 0;
          const base = catMeta.get(a)?.buyers.size || 0;
          if (co < MIN_CO_BUYERS || !base) continue;
          const share = co / base;
          if (share > bestShare) { bestShare = share; bestFrom = a; bestCo = co; }
        }
        if (bestShare < MIN_SHARE) continue;
        const avg = catAvg.get(b) || 0;
        if (avg <= 0) continue;
        offers.push({
          kind: 'crossSell', offer: b, taskType: 'Push specific Avatar product', taskProduct: topSkuOfCat(b),
          atStake: avg, why: `Buys ${bestFrom}; ${Math.round(bestShare * 100)}% of such shops (${bestCo}) also buy ${b}`,
        });
      }
    }

    for (const [wcat, amt] of s.wholesaleCats) {
      if (amt < MIN_WHOLESALE) continue;
      const eq = equivalentOf(wcat);
      if (!eq || JUNK_GROUP.test(eq) || s.cats.has(eq)) continue;
      const sku = topSkuOfCat(eq);
      offers.push({
        kind: 'wholesale', offer: `Avatar ${eq}`, taskType: sku ? 'Push specific Avatar product' : 'Push a brand', taskProduct: sku || brand,
        atStake: amt, why: `Buys ${inrShort(amt)} of ${wcat} from other brands`,
      });
    }

    if (s.avatar <= 0 && s.wholesale >= MIN_WHOLESALE) {
      const t = s.town ? townAvatar.get(s.town) : null;
      const local = t && t.buyers >= MIN_TOWN_BUYERS;
      const avg = local ? t.sales / t.buyers : overallAvatarAvg;
      if (avg > 0) {
        offers.push({
          kind: 'noAvatar', offer: `${/^avatar$/i.test(brand) ? 'Avatar' : brand} range`, taskType: 'Push a brand', taskProduct: brand,
          atStake: avg,
          why: local
            ? `Buys ${inrShort(s.wholesale)} from us, no Avatar. Avatar shops in ${s.town} buy about ${inrShort(avg)}`
            : `Buys ${inrShort(s.wholesale)} from us, no Avatar yet`,
        });
      }
    }

    if (!offers.length) continue;
    offers.sort((a, b) => b.atStake - a.atStake);
    const best = offers[0];
    const wh = whByFirm.get(s.firm);
    const led = wh?.ledgerByName?.get(normName(s.party));
    const also = [];
    for (const o of offers.slice(1)) {
      const k = o.offer.trim().toLowerCase();
      if (k === best.offer.trim().toLowerCase() || also.some((a) => a.toLowerCase() === k)) continue;
      also.push(o.offer);
      if (also.length === 2) break;
    }
    rows.push({
      firm: s.firm, shop: s.party, town: s.town, district: s.district, salesman: cleanSalesman(s.salesman),
      phone: cleanPhone(led?.mobile) || cleanPhone(led?.phone),
      offer: best.offer, offerKind: best.kind, taskType: best.taskType, taskProduct: best.taskProduct,
      atStake: round2(best.atStake), why: best.why,
      also,
      avatarSales: round2(s.avatar), totalSales: round2(s.total), lastBill: s.lastDate,
    });
  }
  const list = typeof scopeRows === 'function' ? scopeRows(rows) : rows;
  list.sort((a, b) => b.atStake - a.atStake || String(a.shop).localeCompare(String(b.shop)));
  // When nothing comes, say the real reason, so the page can point at what to fix.
  const recent = [...shops.values()].filter((s) => s.lastDate >= cutoff);
  const whyEmpty = list.length ? null : !shops.size ? 'noBills'
    : ![...shops.values()].some((s) => s.avatar > 0) ? 'noOwnBrand'
      : !recent.some((s) => s.town) ? 'noTowns' : 'nothingToOffer';
  const counts = { rangeKeeper: 0, crossSell: 0, wholesale: 0, noAvatar: 0 };
  for (const r of list) counts[r.offerKind] += 1;
  return {
    rows: list.slice(0, limit), total: list.length, counts, brand, whyEmpty,
    note: `Money at stake is what one shop like this buys of it: the town average for a Range Keeper item, the average per buying shop for a product group, the shop's own wholesale spend for a Avatar equivalent, and the town's Avatar average for a shop with no Avatar yet. Shops with no bill in the last ${QUIET_DAYS} days are left out. Do Not Push, Complaint Issue and Dead Stock items are never offered.`,
  };
}
