import { productRowsOf } from './productRows.mjs';
import { periodBooks, resolveWarehouses, listCompanies } from './warehouseRuntime.mjs';
import { todayYMD, subtractDaysYMD, daysSinceYMD, previousPeriod, normName, sameGroupName } from './util.mjs';
import { createTableUnlessSynced, openMetaDb } from './metaDbRuntime.mjs';
import { activeIamLookupScope } from './iamLookupScope.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { isSaleLine, countsAsSale, saleValue, saleQty } from './salesValue.mjs';
import { hasOwnBrand, isOwnBrandGroup, ownBrandName, profileVersion } from './companyProfileCore.mjs';
import { isAvatarBrand, daysBetween } from './purchasePlan/engine.mjs';
import { orderNeeds, mustOrder } from './purchasePlan/orderNow.mjs';
import { godownReader } from './godownStock.mjs';

const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
/** Our own goods, the same test as Buying & safety stock: our brand, a product marked as our brand by hand, or everything when no own brand is set. */
export const isOwnProduct = (meta, classification) => !hasOwnBrand() || classification === 'Avatar'
  || isAvatarBrand({ brand: meta?.rootStockGroup, group: meta?.directStockGroup, name: meta?.name });

let followedVersion = null;
/** When the own brand is changed in Settings, the rules the app made for each brand change with it, and so do the products those rules sorted. */
export function followBrand() {
  if (activeIamLookupScope() || followedVersion === profileVersion()) return;
  const db = getMetaDb();
  try {
    const wrong = db.prepare("SELECT id, value, result FROM classification_rules WHERE field = 'rootStockGroup' AND operator = 'equals' AND (rule_name = 'Avatar brand (own)' OR rule_name LIKE 'Brand: %')").all()
      .filter((r) => (r.result === 'Avatar') !== isOwnBrandGroup(r.value) && ['Avatar', 'Wholesale'].includes(r.result));
    if (wrong.length) {
      const was = new Map(wrong.map((r) => [r.value, r.result]));
      const whs = resolveWarehouses('__combined__');
      const now = new Date().toISOString();
      const other = (cls) => (cls === 'Avatar' ? 'Wholesale' : 'Avatar');
      const fix = db.prepare('UPDATE product_intelligence SET classification = ?, updated_at = ? WHERE item_key = ? AND firm = ? AND classification = ?');
      const log = db.prepare("INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at) VALUES (?, ?, 'classification', ?, ?, ?)");
      const rule = db.prepare('UPDATE classification_rules SET result = ?, rule_name = ? WHERE id = ?');
      db.transaction(() => {
        for (const wh of whs) for (const [, meta] of wh.itemMeta) {
          const old = was.get((meta.rootStockGroup || '').trim());
          if (!old) continue;
          const key = itemKey(wh.firm, meta.name || '');
          if (fix.run(other(old), now, key, wh.firm, old).changes) log.run(key, wh.firm, old, other(old), now);
        }
        for (const r of wrong) rule.run(other(r.result), r.result === 'Avatar' ? `Brand: ${r.value}` : 'Avatar brand (own)', r.id);
      })();
    }
    followedVersion = profileVersion();
  } finally { db.close(); }
}

function getMetaDb() {
  const db = openMetaDb();
  ensureSchema(db);
  return db;
}

function ensureSchema(db) {
  createTableUnlessSynced(db, 'product_intelligence', `
    CREATE TABLE product_intelligence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      tally_name TEXT NOT NULL,
      display_name TEXT,
      sku TEXT,
      classification TEXT NOT NULL DEFAULT 'Unknown',
      push_priority TEXT DEFAULT 'Normal',
      complaint_risk INTEGER DEFAULT 0,
      cost_issue_reason TEXT,
      product_issue_reason TEXT,
      complaint_reason TEXT,
      selling_markets TEXT DEFAULT '[]',
      weak_markets TEXT DEFAULT '[]',
      avoid_markets TEXT DEFAULT '[]',
      admin_notes TEXT,
      updated_by TEXT DEFAULT 'admin',
      updated_at TEXT,
      UNIQUE(item_key, firm)
    );
    CREATE INDEX idx_pi_firm ON product_intelligence(firm);
    CREATE INDEX idx_pi_class ON product_intelligence(classification);
  `);
  createTableUnlessSynced(db, 'product_statuses', `
    CREATE TABLE product_statuses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      status TEXT NOT NULL,
      UNIQUE(item_key, firm, status)
    );
    CREATE INDEX idx_ps_item ON product_statuses(item_key, firm);
  `);
  createTableUnlessSynced(db, 'product_aliases', `
    CREATE TABLE product_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      alias TEXT NOT NULL,
      UNIQUE(item_key, firm, alias)
    );
  `);
  createTableUnlessSynced(db, 'product_status_history', `
    CREATE TABLE product_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      change_type TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      changed_by TEXT DEFAULT 'admin',
      changed_at TEXT NOT NULL
    );
    CREATE INDEX idx_ph_item ON product_status_history(item_key, firm);
  `);
  createTableUnlessSynced(db, 'classification_rules', `
    CREATE TABLE classification_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_name TEXT NOT NULL,
      field TEXT NOT NULL,
      operator TEXT NOT NULL,
      value TEXT NOT NULL,
      result TEXT NOT NULL,
      active INTEGER DEFAULT 1,
      created_at TEXT
    );
  `);
  createTableUnlessSynced(db, 'manual_reviews', `
    CREATE TABLE manual_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL UNIQUE,
      firm TEXT NOT NULL,
      problem TEXT,
      suggested_action TEXT,
      manual_decision TEXT,
      decision_notes TEXT,
      reviewed_by TEXT DEFAULT 'admin',
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    );
  `);
}

export function itemKey(firm, tallyName) {
  return `${firm.toLowerCase().trim()}::${(tallyName || '').toLowerCase().trim()}`;
}

export function getProductStatusByName({ firm, itemName }) {
  if (!firm || !itemName) return null;
  const key = itemKey(firm, itemName);
  const db = getMetaDb();
  const pi = db.prepare('SELECT classification FROM product_intelligence WHERE item_key = ?').get(key);
  const statuses = db.prepare('SELECT status FROM product_statuses WHERE item_key = ?').all(key).map((r) => r.status);
  db.close();
  if (!pi && !statuses.length) return null;
  return { classification: pi ? pi.classification : null, statuses };
}

function resolveFirmCase(lowerPrefix) {
  const { companies } = listCompanies();
  const match = companies.find((c) => c.name.toLowerCase().trim() === lowerPrefix);
  return match ? match.name : lowerPrefix;
}

function gatherProducts(firms, metaDb, filters = {}) {
  const { classification, statuses, stockGroup, parentStockGroup, rootStockGroup, salesmen, search, page = 1, limit = 100, godown } = filters;
  const inGodown = godownReader(firms, godown);

  const piRows = productRowsOf(metaDb, firms.map((wh) => wh.firm));
  const piMap = new Map(piRows.map((r) => [`${r.item_key}`, r]));
  const statusRows = metaDb.prepare('SELECT item_key, firm, status FROM product_statuses').all();
  const statusMap = new Map();
  for (const r of statusRows) {
    const k = `${r.item_key}`;
    if (!statusMap.has(k)) statusMap.set(k, []);
    statusMap.get(k).push(r.status);
  }

  const all = [];
  for (const wh of firms) {
    const itemSales = new Map(); 
    const itemPurchases = new Map();
    let firstSaleDate = '';
    const isOwnFirm = ownFirmTest();
    for (const it of wh.items) {
      const nm = normName(it.name);
      if (isSaleLine(it) && isOwnFirm(it.party)) continue;
      if (it.cls === 'CREDIT_NOTE') {
        let s = itemSales.get(nm);
        if (!s) { s = { salesQty: 0, salesValue: 0, voucherIds: new Set(), retailerSet: new Set(), lastSaleDate: '' }; itemSales.set(nm, s); }
        s.salesValue += saleValue(it); s.salesQty += saleQty(it);
      } else if (it.cls === 'SALES') {
        if (it.date && (!firstSaleDate || it.date < firstSaleDate)) firstSaleDate = it.date;
        let s = itemSales.get(nm);
        if (!s) { s = { salesQty: 0, salesValue: 0, voucherIds: new Set(), retailerSet: new Set(), lastSaleDate: '' }; itemSales.set(nm, s); }
        s.salesQty += saleQty(it);
        s.salesValue += it.mag || 0;
        s.voucherIds.add(it.voucherId);
        if (it.party) s.retailerSet.add(it.party);
        if (it.date > s.lastSaleDate) s.lastSaleDate = it.date;
      } else if (it.cls === 'PURCHASE') {
        let p = itemPurchases.get(nm);
        if (!p) { p = { purchaseQty: 0, purchaseValue: 0, lastPurchaseDate: '' }; itemPurchases.set(nm, p); }
        p.purchaseQty += Math.abs(it.qty || 0);
        p.purchaseValue += it.mag || 0;
        if (it.date > p.lastPurchaseDate) p.lastPurchaseDate = it.date;
      }
    }

    const stockMap = new Map();
    for (const s of (wh.stockSummary || [])) {
      const nm = normName(s.name);
      stockMap.set(nm, { closingQty: s.closingQty || 0, closingVal: s.closingVal || 0, rate: s.rate || 0 });
    }

    for (const [norm, meta] of wh.itemMeta) {
      const tname = meta.name || norm;
      const key = itemKey(wh.firm, tname);

      if (stockGroup && !sameGroupName(meta.directStockGroup, stockGroup)) continue;
      if (parentStockGroup && !sameGroupName(meta.parentStockGroup, parentStockGroup)) continue;
      if (rootStockGroup && !sameGroupName(meta.rootStockGroup, rootStockGroup)) continue;
      if (salesmen && meta.salesmen !== salesmen) continue;
      if (search && !tname.toLowerCase().includes(search.toLowerCase())) continue;

      const pi = piMap.get(key) || {};
      const statuses_ = statusMap.get(key) || [];

      const cls = pi.classification || 'Unknown';
      if (classification && cls !== classification) continue;

      if (statuses && statuses.length) {
        const has = statuses.some((s) => statuses_.includes(s));
        if (!has) continue;
      }

      const sales = itemSales.get(norm) || {};
      const purch = itemPurchases.get(norm) || {};
      const stockAll = stockMap.get(norm) || {};
      const there = inGodown ? inGodown(wh, tname, stockAll.closingQty) || 0 : 0;
      const stock = inGodown ? { closingQty: there, closingVal: there * (stockAll.rate || 0) } : stockAll;

      all.push({
        itemKey: key,
        firm: wh.firm,
        tallyName: tname,
        displayName: pi.display_name || tname,
        sku: pi.sku || '',
        directStockGroup: meta.directStockGroup || '',
        parentStockGroup: meta.parentStockGroup || '',
        rootStockGroup: meta.rootStockGroup || '',
        stockGroupPath: meta.stockGroupPath || '',
        category: meta.category || '',
        unit: meta.unit || '',
        classification: cls,
        statuses: statuses_,
        pushPriority: pi.push_priority || 'Normal',
        complaintRisk: pi.complaint_risk === 1,
        costIssueReason: pi.cost_issue_reason || '',
        productIssueReason: pi.product_issue_reason || '',
        complaintReason: pi.complaint_reason || '',
        sellingMarkets: JSON.parse(pi.selling_markets || '[]'),
        weakMarkets: JSON.parse(pi.weak_markets || '[]'),
        avoidMarkets: JSON.parse(pi.avoid_markets || '[]'),
        adminNotes: pi.admin_notes || '',
        updatedAt: pi.updated_at || '',
        salesQty: Math.round(sales.salesQty || 0),
        salesValue: Math.round(sales.salesValue || 0),
        salesWindowDays: Math.max(30, daysSinceYMD(firstSaleDate) + 1),
        voucherCount: sales.voucherIds ? sales.voucherIds.size : 0,
        retailerCount: sales.retailerSet ? sales.retailerSet.size : 0,
        lastSaleDate: sales.lastSaleDate || '',
        purchaseQty: Math.round(purch.purchaseQty || 0),
        purchaseValue: Math.round(purch.purchaseValue || 0),
        lastPurchaseDate: purch.lastPurchaseDate || '',
        currentStock: stock.closingQty || 0,
        stockValue: Math.round(stock.closingVal || 0),
      });
    }
  }

  const total = all.length;
  const offset = (page - 1) * limit;
  const rows = all.slice(offset, offset + limit);
  return { rows, total, page, limit };
}

export function piOverview(firm, from, to) {
  followBrand();
  const whs = periodBooks(firm); 
  const db = getMetaDb();

  const piMap = new Map(
    db.prepare('SELECT item_key, firm, classification FROM product_intelligence').all()
      .map((r) => [`${r.item_key}::${r.firm}`, r.classification])
  );
  const statusDbRows = db.prepare('SELECT item_key, firm, status FROM product_statuses').all();
  const statusByKey = new Map();
  for (const r of statusDbRows) {
    const k = `${r.item_key}::${r.firm}`;
    if (!statusByKey.has(k)) statusByKey.set(k, []);
    statusByKey.get(k).push(r.status);
  }

  const clsCounts = {};
  const statusCounts = {};
  let totalItems = 0, classified = 0;
  let samakhSalesValue = 0, wholesaleSalesValue = 0;
  let samakhStockValue = 0;
  const brandSales = {};   
  const brandCounts = {};  
  const avatarCats = {};  

  for (const wh of whs) {
    for (const [norm, meta] of wh.itemMeta) {
      const key = itemKey(wh.firm, meta.name || norm);
      const dbKey = `${key}::${wh.firm}`;
      const cls = piMap.get(dbKey) || 'Unknown';
      totalItems++;
      clsCounts[cls] = (clsCounts[cls] || 0) + 1;
      if (cls !== 'Unknown') classified++;

      for (const s of (statusByKey.get(dbKey) || [])) {
        statusCounts[s] = (statusCounts[s] || 0) + 1;
      }

      const root = meta.rootStockGroup || '(Unknown)';
      if (cls === 'Wholesale') {
        brandCounts[root] = (brandCounts[root] || 0) + 1;
      }
      if (cls === 'Avatar') {
        const cat = meta.salesmen || '(Other)';
        avatarCats[cat] = (avatarCats[cat] || 0) + 1;
      }
    }

    const isOwnFirm = ownFirmTest();
    for (const it of wh.items) {
      if (!countsAsSale(it, isOwnFirm)) continue;
      if (from && it.date < from) continue;
      if (to && it.date > to) continue;
      const nm = normName(it.name);
      const meta = wh.itemMeta.get(nm);
      if (!meta) continue;
      const pf = wh.periodOf || wh.firm; 
      const key = itemKey(pf, meta.name || nm);
      const cls = piMap.get(`${key}::${pf}`) || 'Unknown';
      const root = it.rootStockGroup || meta.rootStockGroup || '(Unknown)'; 
      if (cls === 'Avatar') samakhSalesValue += saleValue(it);
      else if (cls === 'Wholesale') {
        wholesaleSalesValue += saleValue(it);
        brandSales[root] = (brandSales[root] || 0) + saleValue(it);
      }
    }

    for (const s of (wh.stockSummary || [])) {
      const nm = normName(s.name);
      const meta = wh.itemMeta.get(nm);
      if (!meta) continue;
      const pf = wh.periodOf || wh.firm; 
      const key = itemKey(pf, meta.name || nm);
      const cls = piMap.get(`${key}::${pf}`) || 'Unknown';
      if (cls === 'Avatar') samakhStockValue += s.closingVal || 0;
    }
  }

  db.close();

  const topBrands = Object.entries(brandSales)
    .map(([brand, sales]) => ({ brand, sales: Math.round(sales), count: brandCounts[brand] || 0 }))
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 10);

  const avatarCategories = Object.entries(avatarCats)
    .map(([cat, count]) => ({ cat, count }))
    .sort((a, b) => b.count - a.count);

  return {
    totalItems,
    classified,
    unclassified: totalItems - classified,
    classCounts: clsCounts,
    statusCounts,
    samakhSalesValue: Math.round(samakhSalesValue),
    wholesaleSalesValue: Math.round(wholesaleSalesValue),
    samakhStockValue: Math.round(samakhStockValue),
    topBrands,
    avatarCategories,
  };
}

export function piAvatarDashboard(firm, from, to) {
  followBrand();
  const whs = periodBooks(firm); 
  const db = getMetaDb();

  const avatarKeys = new Set(
    db.prepare("SELECT item_key, firm FROM product_intelligence WHERE classification = 'Avatar'")
      .all().map((r) => `${r.item_key}::${r.firm}`)
  );
  const statusByKey = new Map();
  for (const r of db.prepare("SELECT ps.item_key, ps.firm, ps.status FROM product_statuses ps JOIN product_intelligence pi ON ps.item_key = pi.item_key AND ps.firm = pi.firm WHERE pi.classification = 'Avatar'").all()) {
    const k = `${r.item_key}::${r.firm}`;
    if (!statusByKey.has(k)) statusByKey.set(k, []);
    statusByKey.get(k).push(r.status);
  }
  db.close();

  const catMap = new Map();    
  const subMap = new Map();    
  const monthMap = new Map();  
  const prodMap = new Map();   
  const statusCounts = {};

  for (const wh of whs) {
    for (const [norm, meta] of wh.itemMeta) {
      const key = itemKey(wh.firm, meta.name || norm);
      const dbKey = `${key}::${wh.firm}`;
      if (!avatarKeys.has(dbKey)) continue;

      const cat = meta.salesmen || '(Other)';
      const sub = meta.parentStockGroup || '(Other)';

      if (!catMap.has(cat)) catMap.set(cat, { count: 0, salesValue: 0, stockValue: 0 });
      catMap.get(cat).count++;
      if (!subMap.has(sub)) subMap.set(sub, { cat, count: 0, salesValue: 0 });
      subMap.get(sub).count++;

      for (const s of (statusByKey.get(dbKey) || [])) {
        statusCounts[s] = (statusCounts[s] || 0) + 1;
      }
    }

    const isOwnFirm = ownFirmTest();
    for (const it of wh.items) {
      if (!countsAsSale(it, isOwnFirm)) continue;
      if (from && it.date < from) continue;
      if (to && it.date > to) continue;
      const nm = normName(it.name);
      const meta = wh.itemMeta.get(nm);
      if (!meta) continue;
      const pf = wh.periodOf || wh.firm; 
      const key = itemKey(pf, meta.name || nm);
      if (!avatarKeys.has(`${key}::${pf}`)) continue;

      const mag = saleValue(it);
      const cat = it.stockSalesmen || meta.salesmen || '(Other)'; 
      const sub = it.parentStockGroup || meta.parentStockGroup || '(Other)';
      const rawDate = it.date || '';
      const month = rawDate.length >= 6 ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}` : null;

      if (catMap.has(cat)) catMap.get(cat).salesValue += mag;
      if (subMap.has(sub)) subMap.get(sub).salesValue += mag;
      if (month) monthMap.set(month, (monthMap.get(month) || 0) + mag);

      const tname = meta.name || nm;
      if (!prodMap.has(key)) prodMap.set(key, { name: tname, cat, sub, salesValue: 0, qty: 0 });
      const p = prodMap.get(key);
      p.salesValue += mag;
      p.qty += saleQty(it);
    }

    for (const s of (wh.stockSummary || [])) {
      const nm = normName(s.name);
      const meta = wh.itemMeta.get(nm);
      if (!meta) continue;
      const pf = wh.periodOf || wh.firm; 
      const key = itemKey(pf, meta.name || nm);
      if (!avatarKeys.has(`${key}::${pf}`)) continue;
      const cat = meta.salesmen || '(Other)';
      if (catMap.has(cat)) catMap.get(cat).stockValue += s.closingVal || 0;
    }
  }

  const categories = [...catMap.entries()]
    .map(([cat, d]) => ({ cat, count: d.count, salesValue: Math.round(d.salesValue), stockValue: Math.round(d.stockValue) }))
    .sort((a, b) => b.salesValue - a.salesValue);

  const subGroups = [...subMap.entries()]
    .map(([name, d]) => ({ name, cat: d.cat, count: d.count, salesValue: Math.round(d.salesValue) }))
    .sort((a, b) => b.salesValue - a.salesValue)
    .slice(0, 15);

  const monthlySales = [...monthMap.entries()]
    .filter(([m]) => m.length === 7)
    .map(([month, value]) => ({ month, value: Math.round(value) }))
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-14);

  const topProducts = [...prodMap.entries()]
    .sort(([, a], [, b]) => b.salesValue - a.salesValue)
    .slice(0, 12)
    .map(([itemKeyValue, p]) => ({ ...p, itemKey: itemKeyValue, salesValue: Math.round(p.salesValue), qty: Math.round(p.qty) }));

  return { categories, subGroups, monthlySales, topProducts, statusCounts };
}

export function piProducts(firm, filters) {
  followBrand();
  const whs = resolveWarehouses(firm);
  const metaDb = getMetaDb();
  const result = gatherProducts(whs, metaDb, filters);
  metaDb.close();
  return result;
}

export function piProductDetail(firm, encodedKey) {
  followBrand();
  const key = decodeURIComponent(encodedKey);
  const whs = resolveWarehouses(firm);
  const metaDb = getMetaDb();

  const pi = metaDb.prepare('SELECT * FROM product_intelligence WHERE item_key = ?').get(key);
  const statuses = metaDb.prepare('SELECT status FROM product_statuses WHERE item_key = ?').all(key).map((r) => r.status);
  const aliases = metaDb.prepare('SELECT alias FROM product_aliases WHERE item_key = ?').all(key).map((r) => r.alias);
  const history = metaDb.prepare('SELECT * FROM product_status_history WHERE item_key = ? ORDER BY changed_at DESC LIMIT 50').all(key);

  let tallyName = pi ? pi.tally_name : key.split('::').slice(1).join('::');
  const norm = normName(tallyName);

  const monthlySales = new Map();
  const retailers = new Map();
  let currentStock = 0, stockValue = 0;
  let salesQty = 0, salesValue = 0, voucherCount = 0;
  let purchaseQty = 0, purchaseValue = 0;
  let lastSaleDate = '';
  const ninetyDaysAgo = subtractDaysYMD(todayYMD(), 90);
  let last90SalesValue = 0, last90SalesQty = 0;
  let need = null;
  let meta = null;

  for (const wh of whs) {
    if (!meta) meta = wh.itemMeta.get(norm);

    const isOwnFirm = ownFirmTest();
    for (const it of wh.items) {
      if (normName(it.name) !== norm) continue;
      if (isSaleLine(it) && isOwnFirm(it.party)) continue;
      if (it.cls === 'CREDIT_NOTE') {
        const mk = (it.date || '').slice(0, 6);
        const ms = monthlySales.get(mk);
        if (ms) { ms.value += saleValue(it); ms.qty += saleQty(it); } else if (mk.length === 6) monthlySales.set(mk, { month: mk, qty: saleQty(it), value: saleValue(it), vouchers: new Set() });
        salesValue += saleValue(it); salesQty += saleQty(it);
        if (it.date >= ninetyDaysAgo) { last90SalesValue += saleValue(it); last90SalesQty += saleQty(it); }
        const r = it.party ? retailers.get(it.party) : null;
        if (r) { r.value += saleValue(it); r.qty += saleQty(it); }
      } else if (it.cls === 'SALES') {
        const mk = (it.date || '').slice(0, 6);
        if (mk.length === 6) {
          let ms = monthlySales.get(mk);
          if (!ms) { ms = { month: mk, qty: 0, value: 0, vouchers: new Set() }; monthlySales.set(mk, ms); }
          ms.qty += saleQty(it);
          ms.value += it.mag || 0;
          ms.vouchers.add(it.voucherId);
        }
        salesQty += saleQty(it);
        salesValue += it.mag || 0;
        voucherCount++;
        if (it.date > lastSaleDate) lastSaleDate = it.date;
        if (it.date >= ninetyDaysAgo) { last90SalesValue += it.mag || 0; last90SalesQty += saleQty(it); }
        if (it.party) {
          let r = retailers.get(it.party);
          if (!r) { r = { name: it.party, qty: 0, value: 0, lastDate: '' }; retailers.set(it.party, r); }
          r.qty += saleQty(it);
          r.value += it.mag || 0;
          if (it.date > r.lastDate) r.lastDate = it.date;
        }
      } else if (it.cls === 'PURCHASE') {
        purchaseQty += Math.abs(it.qty || 0);
        purchaseValue += it.mag || 0;
      }
    }
    for (const s of (wh.stockSummary || [])) {
      if (normName(s.name) === norm) {
        currentStock += s.closingQty || 0;
        stockValue += s.closingVal || 0;
      }
    }
  }

  const monthlySalesArr = [...monthlySales.values()]
    .sort((a, b) => a.month > b.month ? 1 : -1)
    .map((m) => ({ ...m, vouchers: m.vouchers.size }));

  const retailersArr = [...retailers.values()]
    .sort((a, b) => b.value - a.value);

  metaDb.close();

  const own = !!meta && isOwnProduct(meta, pi?.classification);
  if (own) {
    const needOf = orderNeeds();
    const needs = whs.filter((wh) => wh.itemMeta.has(norm)).map((wh) => needOf(wh.firm, { ...meta, name: tallyName }));
    need = needs.find(mustOrder) || needs.find(Boolean) || null;
  }
  const weeklyScore = own ? computeWeeklyScore({
    need, salesQty: last90SalesQty, days: 90,
    statuses,
    classification: pi?.classification || 'Unknown',
    tallyName,
    salesValue: Math.round(last90SalesValue),
    stockValue: Math.round(stockValue),
    currentStock,
    retailerCount: retailers.size,
    lastSaleDate,
    pushPriority: pi?.push_priority || 'Normal',
  }) : null;

  return {
    itemKey: key,
    tally_name: tallyName,
    display_name: pi?.display_name || tallyName,
    sku: pi?.sku || '',
    firm,
    weeklyScore,
    meta: meta ? {
      directStockGroup: meta.directStockGroup,
      parentStockGroup: meta.parentStockGroup,
      rootStockGroup: meta.rootStockGroup,
      stockGroupPath: meta.stockGroupPath,
      category: meta.category,
      unit: meta.unit,
    } : {},
    intelligence: {
      classification: pi?.classification || 'Unknown',
      statuses,
      aliases,
      pushPriority: pi?.push_priority || 'Normal',
      complaintRisk: pi?.complaint_risk === 1,
      complaintReason: pi?.complaint_reason || '',
      costIssueReason: pi?.cost_issue_reason || '',
      productIssueReason: pi?.product_issue_reason || '',
      sellingMarkets: JSON.parse(pi?.selling_markets || '[]'),
      weakMarkets: JSON.parse(pi?.weak_markets || '[]'),
      avoidMarkets: JSON.parse(pi?.avoid_markets || '[]'),
      adminNotes: pi?.admin_notes || '',
      updatedAt: pi?.updated_at || '',
    },
    computed: {
      salesQty: Math.round(salesQty),
      salesValue: Math.round(salesValue),
      voucherCount,
      retailerCount: retailers.size,
      lastSaleDate,
      purchaseQty: Math.round(purchaseQty),
      purchaseValue: Math.round(purchaseValue),
      currentStock,
      stockValue: Math.round(stockValue),
    },
    monthlySales: monthlySalesArr,
    retailers: retailersArr,
    history,
  };
}

export function piUpdateProduct(keyEncoded, payload) {
  const key = decodeURIComponent(keyEncoded);
  const db = getMetaDb();
  const now = new Date().toISOString();

  const old = db.prepare('SELECT * FROM product_intelligence WHERE item_key = ?').get(key);
  const oldStatuses = db.prepare('SELECT status FROM product_statuses WHERE item_key = ?').all(key).map((r) => r.status);

  db.prepare(`
    INSERT INTO product_intelligence (item_key, firm, tally_name, display_name, sku, classification, push_priority,
      complaint_risk, cost_issue_reason, product_issue_reason, complaint_reason,
      selling_markets, weak_markets, avoid_markets, admin_notes, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?)
    ON CONFLICT(item_key, firm) DO UPDATE SET
      display_name = excluded.display_name,
      sku = excluded.sku,
      classification = excluded.classification,
      push_priority = excluded.push_priority,
      complaint_risk = excluded.complaint_risk,
      cost_issue_reason = excluded.cost_issue_reason,
      product_issue_reason = excluded.product_issue_reason,
      complaint_reason = excluded.complaint_reason,
      selling_markets = excluded.selling_markets,
      weak_markets = excluded.weak_markets,
      avoid_markets = excluded.avoid_markets,
      admin_notes = excluded.admin_notes,
      updated_by = 'admin',
      updated_at = excluded.updated_at
  `).run(
    key,
    payload.firm || key.split('::')[0],
    payload.tallyName || key.split('::').slice(1).join('::'),
    payload.displayName || null,
    payload.sku || null,
    payload.classification || 'Unknown',
    payload.pushPriority || 'Normal',
    payload.complaintRisk ? 1 : 0,
    payload.costIssueReason || null,
    payload.productIssueReason || null,
    payload.complaintReason || null,
    JSON.stringify(payload.sellingMarkets || []),
    JSON.stringify(payload.weakMarkets || []),
    JSON.stringify(payload.avoidMarkets || []),
    payload.adminNotes || null,
    now,
  );

  if (Array.isArray(payload.statuses)) {
    db.prepare('DELETE FROM product_statuses WHERE item_key = ?').run(key);
    const ins = db.prepare('INSERT OR IGNORE INTO product_statuses (item_key, firm, status) VALUES (?, ?, ?)');
    for (const s of payload.statuses) ins.run(key, payload.firm || '', s);
  }

  if (Array.isArray(payload.aliases)) {
    db.prepare('DELETE FROM product_aliases WHERE item_key = ?').run(key);
    const ins = db.prepare('INSERT OR IGNORE INTO product_aliases (item_key, firm, alias) VALUES (?, ?, ?)');
    for (const a of payload.aliases) ins.run(key, payload.firm || '', a);
  }

  const newCls = payload.classification || 'Unknown';
  const oldCls = old?.classification || 'Unknown';
  if (newCls !== oldCls) {
    db.prepare(`INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at)
      VALUES (?, ?, 'classification', ?, ?, ?)`).run(key, payload.firm || '', oldCls, newCls, now);
  }

  const newStatuses = payload.statuses || [];
  const added = newStatuses.filter((s) => !oldStatuses.includes(s));
  const removed = oldStatuses.filter((s) => !newStatuses.includes(s));
  for (const s of added) {
    db.prepare(`INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at)
      VALUES (?, ?, 'status_added', null, ?, ?)`).run(key, payload.firm || '', s, now);
  }
  for (const s of removed) {
    db.prepare(`INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at)
      VALUES (?, ?, 'status_removed', ?, null, ?)`).run(key, payload.firm || '', s, now);
  }

  db.close();
  return { ok: true };
}

export function piBulkUpdate(payload) {
  const { productKeys, classification, statuses, pushPriority } = payload;
  if (!productKeys || !productKeys.length) return { ok: false, error: 'No products specified' };
  const db = getMetaDb();
  const now = new Date().toISOString();

  const upsert = db.prepare(`
    INSERT INTO product_intelligence (item_key, firm, tally_name, classification, push_priority, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(item_key, firm) DO UPDATE SET
      classification = COALESCE(excluded.classification, classification),
      push_priority = COALESCE(excluded.push_priority, push_priority),
      updated_at = excluded.updated_at
  `);

  const delStatus = db.prepare('DELETE FROM product_statuses WHERE item_key = ?');
  const insStatus = db.prepare('INSERT OR IGNORE INTO product_statuses (item_key, firm, status) VALUES (?, ?, ?)');
  const insHistory = db.prepare(`INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at)
    VALUES (?, ?, ?, null, ?, ?)`);

  db.transaction(() => {
    for (const key of productKeys) {
      const firmPart = resolveFirmCase(key.split('::')[0]);
      const tallyName = key.split('::').slice(1).join('::');
      if (classification) {
        const old = db.prepare('SELECT classification FROM product_intelligence WHERE item_key = ? AND firm = ?').get(key, firmPart);
        upsert.run(key, firmPart, tallyName, classification, pushPriority || null, now);
        if (!old || old.classification !== classification) {
          insHistory.run(key, firmPart, 'classification', classification, now);
        }
      }
      if (statuses && statuses.length) {
        delStatus.run(key);
        for (const s of statuses) insStatus.run(key, firmPart, s);
      }
    }
  })();

  db.close();
  return { ok: true, updated: productKeys.length };
}

export function piGetRules() {
  const active = activeIamLookupScope();
  if (active) return active.reads.classificationRules || [];
  const db = getMetaDb();
  const rules = db.prepare('SELECT * FROM classification_rules ORDER BY id').all();
  db.close();
  return rules;
}
function classificationRuleById(id) { return piGetRules().find((rule) => Number(rule.id) === Number(id)) || null; }

const RULE_FIELDS = ['name', 'stockGroup', 'category', 'rootStockGroup', 'parentStockGroup', 'salesmen'];
export function piCreateRule(given) {
  const text = (v) => String(v ?? '').trim();
  const payload = { ...given, ruleName: text(given?.ruleName), field: text(given?.field), operator: text(given?.operator), value: text(given?.value), result: text(given?.result) };
  if (!payload.ruleName) refuse('Give the rule a name.');
  if (!RULE_FIELDS.includes(payload.field)) refuse('Choose what the rule looks at.');
  if (!['contains', 'startsWith', 'equals', 'regex'].includes(payload.operator)) refuse('Choose how the rule compares.');
  if (!payload.value) refuse('Type the words the rule looks for.');
  if (!['Avatar', 'Wholesale', 'Unknown'].includes(payload.result)) refuse('Choose the result of the rule.');
  if (payload.operator === 'regex') { try { new RegExp(payload.value, 'i'); } catch { refuse('That pattern cannot be read.'); } }
  const db = getMetaDb();
  const now = new Date().toISOString();
  const { lastInsertRowid } = db.prepare(
    `INSERT INTO classification_rules (rule_name, field, operator, value, result, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(payload.ruleName, payload.field, payload.operator, payload.value, payload.result, payload.active ? 1 : 0, now);
  db.close();
  return { ok: true, id: lastInsertRowid };
}

function matchRule(rule, product) {
  const fieldMap = {
    name:             (p) => p.tally_name || '',
    stockGroup:       (p) => p.directStockGroup || '',
    category:         (p) => p.category || '',
    rootStockGroup:   (p) => p.rootStockGroup || '',
    parentStockGroup: (p) => p.parentStockGroup || '',
    salesmen:         (p) => p.salesmen || '',
  };
  const getter = fieldMap[rule.field] || fieldMap.name;
  const val = getter(product).toLowerCase();
  const rval = (rule.value || '').toLowerCase();
  switch (rule.operator) {
    case 'contains': return val.includes(rval);
    case 'startsWith': return val.startsWith(rval);
    case 'equals': return val === rval;
    case 'regex': try { return new RegExp(rval, 'i').test(val); } catch { return false; }
    default: return false;
  }
}

export function piPreviewRule(ruleId) {
  const rule = classificationRuleById(ruleId);
  if (!rule) return { ok: false, error: 'Rule not found' };

  const whs = resolveWarehouses('__combined__');
  let count = 0;
  const examples = [];
  for (const wh of whs) {
    for (const [, meta] of wh.itemMeta) {
      const p = { tally_name: meta.name || '', directStockGroup: meta.directStockGroup || '', category: meta.category || '', rootStockGroup: meta.rootStockGroup || '', parentStockGroup: meta.parentStockGroup || '', salesmen: meta.salesmen || '' };
      if (matchRule(rule, p)) {
        count++;
        if (examples.length < 5) examples.push(meta.name || '');
      }
    }
  }
  return { ok: true, count, examples, rule };
}

export function piApplyAllRules() {
  const rules = piGetRules().filter((rule) => rule.active).sort((a, b) => a.id - b.id);
  let totalApplied = 0;
  for (const rule of rules) {
    const res = piApplyRule(rule.id);
    totalApplied += res.applied || 0;
  }
  return { ok: true, rulesRun: rules.length, totalApplied };
}

export function piApplyRule(ruleId) {
  const rule = classificationRuleById(ruleId);
  if (!rule) return { ok: false, error: 'Rule not found' };

  const db = getMetaDb();
  const whs = resolveWarehouses('__combined__');
  const now = new Date().toISOString();
  let applied = 0;

  const upsert = db.prepare(`
    INSERT INTO product_intelligence (item_key, firm, tally_name, classification, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(item_key, firm) DO UPDATE SET classification = excluded.classification, updated_at = excluded.updated_at
  `);

  db.transaction(() => {
    for (const wh of whs) {
      for (const [, meta] of wh.itemMeta) {
        const p = { tally_name: meta.name || '', directStockGroup: meta.directStockGroup || '', category: meta.category || '', rootStockGroup: meta.rootStockGroup || '', parentStockGroup: meta.parentStockGroup || '', salesmen: meta.salesmen || '' };
        if (matchRule(rule, p)) {
          const key = itemKey(wh.firm, meta.name || '');
          upsert.run(key, wh.firm, meta.name || '', rule.result, now);
          applied++;
        }
      }
    }
  })();

  db.close();
  return { ok: true, applied };
}

export function piStatusHistory(filters) {
  const db = getMetaDb();
  const { productKey, firm, status, from, to, page = 1, limit = 100 } = filters;
  let sql = 'SELECT * FROM product_status_history WHERE 1=1';
  const params = [];
  if (productKey) { sql += ' AND item_key = ?'; params.push(productKey); }
  if (firm) { sql += ' AND firm = ?'; params.push(firm); }
  if (status) { sql += ' AND new_value = ?'; params.push(status); }
  if (from) { sql += ' AND changed_at >= ?'; params.push(from); }
  if (to) { sql += ' AND changed_at <= ?'; params.push(to); }
  sql += ' ORDER BY changed_at DESC LIMIT ? OFFSET ?';
  params.push(limit, (page - 1) * limit);
  const rows = db.prepare(sql).all(...params);
  db.close();
  return { rows };
}

export function extractProductCode(tallyName) {
  const n = (tallyName || '').trim();
  let m = n.match(/^(\d{4,6})\b/);
  if (m) return m[1];
  m = n.match(/^([A-Za-z]{2,6})[\s.-]*(\d{3,6})\b/);
  if (m) return `${m[1].toUpperCase()}-${m[2]}`;
  return '';
}

const STATUS_CONFLICT_PAIRS = [
  ['Selling', 'Dead Stock'],
  ['Selling', 'Slow Moving'],
  ['Range Keeper', 'Slow Moving'],
  ['High Potential', 'Dead Stock'],
];
function findStatusConflict(statuses) {
  for (const [a, b] of STATUS_CONFLICT_PAIRS) {
    if (statuses.includes(a) && statuses.includes(b)) return `${a} + ${b}`;
  }
  return null;
}

/** Weeks the pieces in stock last at the speed they sold in this period. */
export const weeksOfCover = (stock, soldQty, days) => (soldQty > 0 && days > 0 ? Math.max(0, stock) / (soldQty / days * 7) : stock > 0 ? 99 : 0);

function stockPressureLabel(currentStock, stockValue, salesQty, days) {
  if (currentStock <= 0) return 'None — out of stock';
  if (salesQty <= 0) return stockValue > 0 ? 'Stale — carrying stock but no sales this period to measure against' : 'None — no stock value';
  const weeks = weeksOfCover(currentStock, salesQty, days);
  if (weeks > 8) return `High — ${weeks.toFixed(1)} weeks of cover at this period's pace`;
  if (weeks > 4) return `Elevated — ${weeks.toFixed(1)} weeks of cover`;
  if (weeks < 1) return `Low — less than a week of stock left (${weeks.toFixed(1)} weeks of cover)`;
  return `Healthy — ${weeks.toFixed(1)} weeks of cover`;
}

function computeWeeklyScore(product) {
  const { statuses = [], classification, salesValue = 0, stockValue = 0, salesQty = 0, days = 0, need = null,
          currentStock = 0, retailerCount = 0, lastSaleDate = '', pushPriority = 'Normal' } = product;
  const lastSaleAgeDays = daysSinceYMD(lastSaleDate);
  const stockPressure = stockPressureLabel(currentStock, stockValue, salesQty, days);

  if (statuses.includes('Complaint Issue') || statuses.includes('Product Issue')) {
    const r = statuses.includes('Complaint Issue')
      ? 'Active complaint issue — pushing this product is not safe.'
      : 'Product quality issue flagged — do not push.';
    return { weeklyAction: 'Do Not Push', weeklyScore: 5, riskLevel: 'High', confidence: 'High', weeklyReason: r, reviewReasonTag: null, stockPressure };
  }
  if (statuses.includes('Do Not Push')) {
    return { weeklyAction: 'Do Not Push', weeklyScore: 5, riskLevel: 'High', confidence: 'High', weeklyReason: 'Explicitly marked as Do Not Push.', reviewReasonTag: null, stockPressure };
  }

  // With no own brand set there is nothing to sort: every product is judged on its sales and stock.
  const sorting = hasOwnBrand();
  if (classification === 'Wholesale' && sorting) {
    return { weeklyAction: 'Manual Review Needed', weeklyScore: 40, riskLevel: 'Medium', confidence: 'Low',
      weeklyReason: `Sits under the ${ownBrandName()} stock group but is classified Wholesale — classification looks inconsistent.`, reviewReasonTag: 'classification_conflict', stockPressure };
  }
  if (classification === 'Unknown' && sorting) {
    return { weeklyAction: 'Manual Review Needed', weeklyScore: 40, riskLevel: 'Medium', confidence: 'Low',
      weeklyReason: `${ownBrandName()} product not yet classified — needs manual review before any push decision.`, reviewReasonTag: 'unclassified', stockPressure };
  }
  const conflict = findStatusConflict(statuses);
  if (conflict) {
    return { weeklyAction: 'Manual Review Needed', weeklyScore: 40, riskLevel: 'Medium', confidence: 'Low', stockPressure,
      weeklyReason: `Conflicting statuses (${conflict}) — needs a human call on which one is current.`, reviewReasonTag: 'conflicting_statuses' };
  }
  if (statuses.includes('Dead Stock') && currentStock > 0) {
    return { weeklyAction: 'Clear Slowly', weeklyScore: 18, riskLevel: 'Medium', confidence: 'High', stockPressure,
      weeklyReason: 'Dead stock with inventory remaining — clear gradually, no active push.', reviewReasonTag: null };
  }
  if (statuses.includes('Cost Issue')) {
    return { weeklyAction: 'Manual Review Needed', weeklyScore: 32, riskLevel: 'High', confidence: 'High', stockPressure,
      weeklyReason: 'Cost issue flagged — margin is tight, needs a pricing decision before it can be pushed.', reviewReasonTag: 'cost_issue' };
  }
  if (stockValue > 50000 && salesValue === 0 && lastSaleAgeDays > 120 && !statuses.includes('Slow Moving')) {
    return { weeklyAction: 'Manual Review Needed', weeklyScore: 30, riskLevel: 'High', confidence: 'Medium', stockPressure,
      weeklyReason: 'High stock value with no sales in 120+ days and no status assigned yet — needs tagging as Dead Stock or Clear Slowly.', reviewReasonTag: 'high_stock_no_tag' };
  }

  let score = 50;
  const positives = [];
  const negatives = [];

  if (statuses.includes('Priority Push') || pushPriority === 'Priority') { score += 25; positives.push('priority push flagged'); }
  else if (statuses.includes('High Potential')) { score += 15; positives.push('high potential product'); }
  if (statuses.includes('Selling')) { score += 12; positives.push('actively selling'); }
  if (statuses.includes('New Launch')) { score += 8; positives.push('new launch'); }
  if (retailerCount > 10) { score += 8; positives.push(`${retailerCount} retailers purchasing`); }
  else if (retailerCount > 4) score += 4;
  else if (retailerCount === 0) score -= 5;

  if (lastSaleAgeDays <= 7)       { score += 15; positives.push('sold this week'); }
  else if (lastSaleAgeDays <= 30) { score +=  8; positives.push('sold in last 30 days'); }
  else if (lastSaleAgeDays <= 90) {  }
  else if (lastSaleAgeDays <= 180){ score -= 15; negatives.push('no sale in 90+ days'); }
  else                            { score -= 25; negatives.push('no sale in 180+ days'); }

  const weeksCover = weeksOfCover(currentStock, salesQty, days);
  if (weeksCover > 8)                          { score -= 12; negatives.push('heavily overstocked — 8+ weeks of cover at this rate'); }
  else if (weeksCover > 4)                      score -=  5;
  else if (weeksCover < 1 && salesQty > 0)   { score += 8; positives.push('stock moving fast'); }

  if (statuses.includes('Slow Moving'))    { score -= 15; negatives.push('slow moving product'); }
  if (statuses.includes('Push Carefully'))  score -=  5;

  score = Math.max(0, Math.min(100, Math.round(score)));
  const isOutOfStock = currentStock <= 0;
  // Buying & safety stock decides what to order. Only a product it does not cover is judged here.
  const orderIt = need ? mustOrder(need) : salesQty > 0 && lastSaleAgeDays <= 90 && weeksCover < 1;

  let weeklyAction, riskLevel, confidence;
  if (orderIt) {
    weeklyAction = 'Reorder Watch'; riskLevel = 'Low'; confidence = salesValue > 10000 ? 'High' : 'Medium';
    positives.push(isOutOfStock ? 'out of stock — reorder needed' : 'stock is below its safety minimum');
  } else if (need?.status === 'ordered') {
    // An order is on its way, but there is too little on the shelf to push yet.
    weeklyAction = 'On order'; riskLevel = 'Low'; confidence = 'High';
    positives.unshift(`${need.onOrder} on order, ${isOutOfStock ? 'none left' : `stock is below its minimum of ${need.min}`}`);
  } else if (statuses.includes('Range Keeper') && score < 65) {
    weeklyAction = 'Keep Range Only'; riskLevel = score < 45 ? 'Medium' : 'Low'; confidence = 'Medium';
  } else if (score >= 70) {
    weeklyAction = 'Push This Week'; riskLevel = 'Low'; confidence = score >= 82 ? 'High' : 'Medium';
  } else if (score >= 55) {
    weeklyAction = 'Watch'; riskLevel = 'Low'; confidence = 'Medium';
  } else if (score >= 40) {
    weeklyAction = 'Hold'; riskLevel = 'Medium'; confidence = 'Medium';
  } else {
    weeklyAction = 'Do Not Push'; riskLevel = 'High'; confidence = score < 25 ? 'High' : 'Medium';
  }

  const allPoints = [...positives.slice(0,2), ...negatives.slice(0,2)];
  const weeklyReason = allPoints.length > 0 ? allPoints.join('; ') + '.' : 'No strong push or hold signals.';
  return { weeklyAction, weeklyScore: score, riskLevel, confidence, weeklyReason, reviewReasonTag: null, stockPressure };
}

const DECISION_ACTION = { 'Approve Push': 'Push This Week', 'Hold': 'Hold', 'Do Not Push': 'Do Not Push', 'Keep Range': 'Keep Range Only', 'Clear Slowly': 'Clear Slowly', 'Ignore': 'Hold' };
export function applyManualDecision(scored, review, statuses = []) {
  const decision = review?.manual_decision;
  if (!decision) return scored;
  const base = { ...scored, autoAction: scored.weeklyAction, autoReason: scored.weeklyReason };
  const by = [review.reviewed_by, review.reviewed_at ? String(review.reviewed_at).slice(0, 10) : ''].filter(Boolean).join(', ');
  const who = by ? ` (${by})` : '';
  const note = review.decision_notes ? ` Note: ${review.decision_notes}` : '';
  const blocked = (statuses || []).some((s) => ['Complaint Issue', 'Product Issue', 'Do Not Push'].includes(s));
  if (blocked && decision !== 'Do Not Push') {
    return { ...base, weeklyReason: `${scored.weeklyReason} Your earlier "${decision}"${who} does not apply while this flag is on.` };
  }
  if (decision === 'Reclassify') {
    if (scored.weeklyAction !== 'Manual Review Needed') return base;
    return { ...base, reviewReasonTag: 'reclassify', weeklyReason: `Marked Reclassify${who}: change its classification in Products and it is scored again.${note}` };
  }
  const action = DECISION_ACTION[decision];
  if (!action) return scored;
  const extra = decision === 'Ignore' ? ' Kept on Hold, not pushed.' : '';
  return {
    ...base, weeklyAction: action, confidence: 'High', reviewReasonTag: null, decidedByOwner: true,
    weeklyScore: decision === 'Approve Push' ? Math.max(scored.weeklyScore, 70) : scored.weeklyScore,
    weeklyReason: `Your decision: ${decision}${who}.${extra}${note}`,
  };
}

export function piWeeklyActions(firm, from, to) {
  followBrand();
  const needOf = orderNeeds();
  const whs = periodBooks(firm || '__combined__');
  const db = getMetaDb();

  const piRows = db.prepare('SELECT * FROM product_intelligence').all();
  const piMap = new Map(piRows.map((r) => [r.item_key, r]));
  const statusRows = db.prepare('SELECT item_key, status FROM product_statuses').all();
  const statusMap = new Map();
  for (const r of statusRows) {
    if (!statusMap.has(r.item_key)) statusMap.set(r.item_key, []);
    statusMap.get(r.item_key).push(r.status);
  }
  const reviewRows = db.prepare('SELECT * FROM manual_reviews').all();
  const reviewMap = new Map(reviewRows.map((r) => [r.item_key, r]));
  db.close();

  const prevRange = (from && to) ? previousPeriod({ from, to }) : null;

  const products = [];
  for (const wh of whs.filter((w) => !w.isPeriodView)) {
    const periodSales = new Map();     
    const prevPeriodSales = new Map(); 
    const allTimeSales = new Map();    
    const isOwnFirm = ownFirmTest();
    let firstDate = '';
    for (const book of whs) if (book === wh || (book.isPeriodView && book.periodOf === wh.name)) for (const it of book.items) {
      if (!countsAsSale(it, isOwnFirm)) continue;
      if (it.date && (!firstDate || it.date < firstDate)) firstDate = it.date;
      const nm = normName(it.name);
      if (it.cls === 'CREDIT_NOTE') {
        const inPeriod = (!from || it.date >= from) && (!to || it.date <= to);
        const inPrev = !inPeriod && prevRange && it.date >= prevRange.from && it.date <= prevRange.to;
        const bucket = inPeriod ? periodSales : inPrev ? prevPeriodSales : null;
        if (bucket) { let b = bucket.get(nm); if (!b) { b = inPeriod ? { value: 0, qty: 0 } : { value: 0 }; bucket.set(nm, b); } b.value += saleValue(it); if (inPeriod) b.qty += saleQty(it); }
        continue;
      }
      let ats = allTimeSales.get(nm);
      if (!ats) { ats = { lastSaleDate: '', retailerSet: new Set() }; allTimeSales.set(nm, ats); }
      if (it.date > ats.lastSaleDate) ats.lastSaleDate = it.date;
      if (it.party) ats.retailerSet.add(it.party);
      if ((!from || it.date >= from) && (!to || it.date <= to)) {
        let ps = periodSales.get(nm);
        if (!ps) { ps = { value: 0, qty: 0 }; periodSales.set(nm, ps); }
        ps.value += it.mag || 0;
        ps.qty += saleQty(it);
      } else if (prevRange && it.date >= prevRange.from && it.date <= prevRange.to) {
        let pp = prevPeriodSales.get(nm);
        if (!pp) { pp = { value: 0 }; prevPeriodSales.set(nm, pp); }
        pp.value += it.mag || 0;
      }
    }
    const today = todayYMD();
    const start = from && from > firstDate ? from : firstDate; const end = to && to < today ? to : today;
    const days = start && start <= end ? daysBetween(start, end) + 1 : 0;
    const stockMap = new Map();
    for (const s of (wh.stockSummary || [])) {
      stockMap.set(normName(s.name), { qty: s.closingQty || 0, val: s.closingVal || 0 });
    }
    for (const [norm, meta] of wh.itemMeta) {
      const tname = meta.name || norm;
      const key = itemKey(wh.firm, tname);
      const pi = piMap.get(key); 
      if (!isOwnProduct({ ...meta, name: tname }, pi?.classification)) continue;
      const classification = pi?.classification || 'Unknown';
      const statuses = statusMap.get(key) || [];
      const ats = allTimeSales.get(norm) || {};
      const ps = periodSales.get(norm) || {};
      const pp = prevPeriodSales.get(norm) || {};
      const stock = stockMap.get(norm) || {};
      const scored = computeWeeklyScore({
        statuses, classification, tallyName: tname,
        salesValue: ps.value || 0, stockValue: stock.val || 0, currentStock: stock.qty || 0,
        salesQty: ps.qty || 0, days, need: needOf(wh.firm, { ...meta, name: tname }),
        retailerCount: ats.retailerSet ? ats.retailerSet.size : 0,
        lastSaleDate: ats.lastSaleDate || '', pushPriority: pi?.push_priority || 'Normal',
      });
      const review = reviewMap.get(key);
      const decided = applyManualDecision(scored, review, statuses);
      products.push({
        key, tallyName: tname, displayName: pi?.display_name || tname,
        productCode: extractProductCode(tname),
        classification,
        category: meta.category || '', salesmen: meta.salesmen || '', parentStockGroup: meta.parentStockGroup || '',
        directStockGroup: meta.directStockGroup || '',
        statuses, pushPriority: pi?.push_priority || 'Normal',
        salesValue: Math.round(ps.value || 0), salesQty: Math.round(ps.qty || 0),
        prevSalesValue: Math.round(pp.value || 0),
        retailerCount: ats.retailerSet ? ats.retailerSet.size : 0,
        lastSaleDate: ats.lastSaleDate || '',
        currentStock: stock.qty || 0, stockValue: Math.round(stock.val || 0),
        manualDecision: review?.manual_decision || null,
        manualNotes: review?.decision_notes || null,
        reviewedBy: review?.reviewed_by || null,
        reviewedAt: review?.reviewed_at || null,
        ...decided,
      });
    }
  }
  products.sort((a, b) => b.weeklyScore - a.weeklyScore || b.salesValue - a.salesValue);

  const summary = {
    total: products.length, byAction: {}, byRisk: {}, byConfidence: {},
    highStockValueRiskCount: 0, rangeKeeperLowStockCount: 0,
    slowMovingStockValue: 0, deadStockValue: 0, notSafeCount: 0,
  };
  for (const p of products) {
    summary.byAction[p.weeklyAction] = (summary.byAction[p.weeklyAction] || 0) + 1;
    summary.byRisk[p.riskLevel] = (summary.byRisk[p.riskLevel] || 0) + 1;
    summary.byConfidence[p.confidence] = (summary.byConfidence[p.confidence] || 0) + 1;
    if (p.stockValue > 50000 && p.salesValue < p.stockValue * 0.15) summary.highStockValueRiskCount++;
    if (p.statuses.includes('Range Keeper') && p.currentStock > 0 && p.currentStock < 20) summary.rangeKeeperLowStockCount++;
    if (p.statuses.includes('Slow Moving')) summary.slowMovingStockValue += p.stockValue;
    if (p.statuses.includes('Dead Stock')) summary.deadStockValue += p.stockValue;
    if (p.statuses.some(s => ['Complaint Issue', 'Product Issue', 'Do Not Push'].includes(s))) summary.notSafeCount++;
  }
  summary.slowMovingStockValue = Math.round(summary.slowMovingStockValue);
  summary.deadStockValue = Math.round(summary.deadStockValue);

  const riskValueByLevel = { High: 0, Medium: 0, Low: 0 };
  const pushByCategory = new Map();
  const reviewReasons = new Map();
  const stockValueByAction = new Map();
  for (const p of products) {
    riskValueByLevel[p.riskLevel] = (riskValueByLevel[p.riskLevel] || 0) + p.stockValue;
    stockValueByAction.set(p.weeklyAction, (stockValueByAction.get(p.weeklyAction) || 0) + p.stockValue);
    if (p.weeklyAction === 'Push This Week') {
      const cat = p.category || '(Other)';
      pushByCategory.set(cat, (pushByCategory.get(cat) || 0) + 1);
    }
    if (p.weeklyAction === 'Manual Review Needed' && p.reviewReasonTag) {
      reviewReasons.set(p.reviewReasonTag, (reviewReasons.get(p.reviewReasonTag) || 0) + 1);
    }
  }
  const REASON_LABELS = {
    classification_conflict: 'Classification Conflict', unclassified: 'Unclassified',
    conflicting_statuses: 'Conflicting Statuses',
    cost_issue: 'Cost Issue', high_stock_no_tag: 'High Stock, No Tag',
    reclassify: 'Waiting to be Reclassified',
  };
  const charts = {
    riskValueByLevel: Object.entries(riskValueByLevel).map(([level, stockValue]) => ({ level, stockValue: Math.round(stockValue) })),
    pushByCategory: [...pushByCategory.entries()].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
    manualReviewReasons: [...reviewReasons.entries()].map(([tag, count]) => ({ tag, label: REASON_LABELS[tag] || tag, count })).sort((a, b) => b.count - a.count),
    stockValueByAction: [...stockValueByAction.entries()].map(([action, stockValue]) => ({ action, stockValue: Math.round(stockValue) })).sort((a, b) => b.stockValue - a.stockValue),
  };

  const today = todayYMD();
  const d90 = subtractDaysYMD(today, 90);
  const watchlists = [
    { id: 'push_week',  label: 'Products to Push This Week',           desc: 'Ready for active push — strong score',
      products: products.filter(p => p.weeklyAction === 'Push This Week').slice(0, 20) },
    { id: 'hold',       label: 'Products to Hold',                     desc: 'Not ready to push, no action needed this week',
      products: products.filter(p => p.weeklyAction === 'Hold').slice(0, 15) },
    { id: 'clear',      label: 'Products to Clear Slowly',             desc: 'Blocked/dead stock — gradual liquidation only',
      products: products.filter(p => p.weeklyAction === 'Clear Slowly').slice(0, 15) },
    { id: 'not_safe',   label: 'Products Not Safe to Push',            desc: 'Complaint, product issue or Do Not Push flag',
      products: products.filter(p => p.statuses.some(s => ['Complaint Issue','Product Issue','Do Not Push'].includes(s))).slice(0, 15) },
    { id: 'review',     label: 'Products Needing Manual Review',       desc: 'Unclassified or ambiguous — needs a decision',
      products: products.filter(p => p.weeklyAction === 'Manual Review Needed').slice(0, 15) },
    { id: 'range_low',  label: 'Range Keeper Products Below Safe Stock', desc: 'Range products with fewer than 20 units remaining',
      products: products.filter(p => p.statuses.includes('Range Keeper') && p.currentStock > 0 && p.currentStock < 20).sort((a,b) => a.currentStock - b.currentStock).slice(0, 15) },
    { id: 'high_stock', label: 'High Stock Value Products',            desc: 'Large inventory value with weak sales movement',
      products: products.filter(p => p.stockValue > 50000 && p.salesValue < p.stockValue * 0.15).sort((a,b) => b.stockValue - a.stockValue).slice(0, 15) },
    { id: 'no_sale',    label: 'Products With No Recent Sale',         desc: 'Has inventory but no sales in 90+ days',
      products: products.filter(p => (p.lastSaleDate || '') < d90 && p.currentStock > 0).sort((a,b) => (a.lastSaleDate||'').localeCompare(b.lastSaleDate||'')).slice(0, 15) },
    { id: 'moving_well', label: 'Products Moving Better Than Before',  desc: 'Sales this period at least 20% higher than the previous period',
      products: products.filter(p => p.prevSalesValue > 0 && p.salesValue >= p.prevSalesValue * 1.2).sort((a,b) => (b.salesValue - b.prevSalesValue) - (a.salesValue - a.prevSalesValue)).slice(0, 15) },
    { id: 'declining',  label: 'Products Declining',                   desc: 'Sales this period at least 30% lower than the previous period',
      products: products.filter(p => p.prevSalesValue > 0 && p.salesValue < p.prevSalesValue * 0.7).sort((a,b) => (a.salesValue - a.prevSalesValue) - (b.salesValue - b.prevSalesValue)).slice(0, 15) },
  ];

  return { products, summary, watchlists, charts, comparedAgainst: prevRange };
}

export function piSetManualReview(encodedKey, payload) {
  const key = decodeURIComponent(encodedKey);
  const db = getMetaDb();
  const now = new Date().toISOString();
  const old = db.prepare('SELECT manual_decision FROM manual_reviews WHERE item_key = ?').get(key);
  db.prepare(`
    INSERT INTO manual_reviews (item_key, firm, problem, suggested_action, manual_decision, decision_notes, reviewed_by, reviewed_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'admin', ?, ?)
    ON CONFLICT(item_key) DO UPDATE SET
      manual_decision = excluded.manual_decision,
      decision_notes = excluded.decision_notes,
      reviewed_by = 'admin',
      reviewed_at = excluded.reviewed_at
  `).run(key, payload.firm || '', payload.problem || null, payload.suggestedAction || null,
         payload.decision, payload.notes || null, now, now);
  if (!old || old.manual_decision !== payload.decision) {
    db.prepare(`INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at)
      VALUES (?, ?, 'manual_review_decision', ?, ?, ?)`).run(key, payload.firm || '', old?.manual_decision || null, payload.decision, now);
  }
  db.close();
  return { ok: true };
}

export function piOrphanCheck(firm) {
  const whs = resolveWarehouses(firm || '__combined__');
  const liveKeys = new Set();
  const relevantFirmPrefixes = new Set();
  for (const wh of whs) {
    relevantFirmPrefixes.add(wh.firm.toLowerCase().trim());
    for (const [norm, meta] of wh.itemMeta) {
      liveKeys.add(itemKey(wh.firm, meta.name || norm));
    }
  }
  const db = getMetaDb();
  const piRows = db.prepare("SELECT item_key, firm, tally_name, classification FROM product_intelligence WHERE classification != 'Unknown'").all();
  db.close();

  const scoped = piRows.filter((r) => relevantFirmPrefixes.has(r.item_key.split('::')[0]));
  const orphaned = scoped.filter((r) => !liveKeys.has(r.item_key));
  return {
    totalClassified: scoped.length,
    survived: scoped.length - orphaned.length,
    orphaned: orphaned.map((r) => ({ itemKey: r.item_key, firm: r.firm, tallyName: r.tally_name, classification: r.classification })),
  };
}

export function piAutoClassify(force = false) {
  const whs = resolveWarehouses('__combined__');
  const db = getMetaDb();
  const now = new Date().toISOString();
  let avatarCount = 0, wholesaleCount = 0;

  const existingMap = new Map(
    db.prepare('SELECT item_key, firm, classification FROM product_intelligence').all()
      .map((r) => [`${r.item_key}::${r.firm}`, r.classification])
  );

  const upsert = db.prepare(`
    INSERT INTO product_intelligence (item_key, firm, tally_name, classification, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(item_key, firm) DO UPDATE SET
      classification = excluded.classification,
      updated_at = excluded.updated_at
  `);

  const insHistory = db.prepare(`
    INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at)
    VALUES (?, ?, ?, ?, ?, ?)`);

  db.transaction(() => {
    for (const wh of whs) {
      for (const [, meta] of wh.itemMeta) {
        const tname = meta.name || '';
        const key = itemKey(wh.firm, tname);
        const isAvatar = isOwnBrandGroup(meta.rootStockGroup);
        const cls = isAvatar ? 'Avatar' : 'Wholesale';
        const existingCls = existingMap.get(`${key}::${wh.firm}`);
        if (!force && existingCls && existingCls !== 'Unknown') continue;
        upsert.run(key, wh.firm, tname, cls, now);
        if (existingCls !== cls) insHistory.run(key, wh.firm, 'classification', existingCls || 'Unknown', cls, now);
        if (isAvatar) avatarCount++; else wholesaleCount++;
      }
    }
  })();

  db.close();
  return { ok: true, avatar: avatarCount, wholesale: wholesaleCount };
}

export function piBrandGroups(firm) {
  const whs = resolveWarehouses(firm);
  const brands = new Map();

  for (const wh of whs) {
    for (const [, meta] of wh.itemMeta) {
      const root = meta.rootStockGroup || '(Unknown)';
      if (isOwnBrandGroup(root)) continue;
      if (!brands.has(root)) brands.set(root, { name: root, subGroups: new Map(), itemCount: 0, salesValue: 0 });
      const brand = brands.get(root);
      brand.itemCount++;
      const sub = meta.parentStockGroup || meta.directStockGroup || root;
      const direct = meta.directStockGroup || sub;
      if (!brand.subGroups.has(sub)) brand.subGroups.set(sub, { name: sub, itemCount: 0, directGroups: new Map() });
      const sg = brand.subGroups.get(sub);
      sg.itemCount++;
      if (!sg.directGroups.has(direct)) sg.directGroups.set(direct, { name: direct, itemCount: 0 });
      sg.directGroups.get(direct).itemCount++;
    }
    const isOwnFirm = ownFirmTest();
    for (const it of wh.items) {
      if (!countsAsSale(it, isOwnFirm)) continue;
      const nm = normName(it.name);
      const meta = wh.itemMeta.get(nm);
      if (!meta) continue;
      const root = it.rootStockGroup || meta.rootStockGroup || '(Unknown)';
      if (isOwnBrandGroup(root)) continue;
      const brand = brands.get(root);
      if (brand) brand.salesValue += saleValue(it);
    }
  }

  return [...brands.values()].map((b) => ({
    brand: b.name,
    itemCount: b.itemCount,
    salesValue: Math.round(b.salesValue),
    subGroups: [...b.subGroups.values()].map((s) => ({
      name: s.name,
      itemCount: s.itemCount,
      directGroups: [...s.directGroups.values()].sort((a, c) => c.itemCount - a.itemCount),
    })).sort((a, c) => c.itemCount - a.itemCount),
  })).sort((a, b) => b.salesValue - a.salesValue);
}

export function piAvatarGroups(firm) {
  const whs = resolveWarehouses(firm);
  const categories = new Map(); 

  for (const wh of whs) {
    for (const [, meta] of wh.itemMeta) {
      if (!isOwnBrandGroup(meta.rootStockGroup)) continue;
      const cat = meta.salesmen || meta.parentStockGroup || '(Ungrouped)';
      const sub = meta.parentStockGroup || '(Ungrouped)';
      const direct = meta.directStockGroup || '(Ungrouped)';
      if (!categories.has(cat)) categories.set(cat, { name: cat, subGroups: new Map(), itemCount: 0 });
      const c = categories.get(cat);
      c.itemCount++;
      if (!c.subGroups.has(sub)) c.subGroups.set(sub, { name: sub, directGroups: new Map(), itemCount: 0 });
      const s = c.subGroups.get(sub);
      s.itemCount++;
      if (!s.directGroups.has(direct)) s.directGroups.set(direct, { name: direct, itemCount: 0 });
      s.directGroups.get(direct).itemCount++;
    }
  }

  return [...categories.values()].map((c) => ({
    name: c.name,
    itemCount: c.itemCount,
    subGroups: [...c.subGroups.values()].map((s) => ({
      name: s.name,
      itemCount: s.itemCount,
      directGroups: [...s.directGroups.values()].sort((a, b) => b.itemCount - a.itemCount),
    })).sort((a, b) => b.itemCount - a.itemCount),
  })).sort((a, b) => b.itemCount - a.itemCount);
}

export function createMissingBrandRules(whs) {
  const db = getMetaDb();
  const now = new Date().toISOString();

  const allRoots = new Set();
  for (const wh of whs) {
    for (const [, meta] of wh.itemMeta) {
      const root = (meta.rootStockGroup || '').trim();
      if (root) allRoots.add(root);
    }
  }

  const existingRuleValues = new Set(
    db.prepare(
      "SELECT value FROM classification_rules WHERE field = 'rootStockGroup' AND operator = 'equals'"
    ).all().map((r) => r.value)
  );

  const insertRule = db.prepare(
    `INSERT INTO classification_rules (rule_name, field, operator, value, result, active, created_at)
     VALUES (?, 'rootStockGroup', 'equals', ?, ?, 1, ?)`
  );

  let rulesCreated = 0;
  db.transaction(() => {
    for (const root of [...allRoots].sort()) {
      if (existingRuleValues.has(root)) continue;
      const isAvatar = isOwnBrandGroup(root);
      const result = isAvatar ? 'Avatar' : 'Wholesale';
      const name = isAvatar ? 'Avatar brand (own)' : `Brand: ${root}`;
      insertRule.run(name, root, result, now);
      rulesCreated++;
    }
  })();
  const brandRules = db.prepare(
    "SELECT value, result FROM classification_rules WHERE field = 'rootStockGroup' AND operator = 'equals' AND active = 1"
  ).all();
  db.close();
  return { brands: allRoots.size, rulesCreated, ruleEntries: brandRules.map((r) => [r.value, r.result]) };
}

export function applyBrandRulesToUnknownItems(whs, ruleMap) {
  const db = getMetaDb();
  const now = new Date().toISOString();

  if (!ruleMap) {
    const brandRules = db.prepare(
      "SELECT value, result FROM classification_rules WHERE field = 'rootStockGroup' AND operator = 'equals' AND active = 1"
    ).all();
    ruleMap = new Map(brandRules.map((r) => [r.value, r.result]));
  }

  const upsert = db.prepare(`
    INSERT INTO product_intelligence (item_key, firm, tally_name, classification, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(item_key, firm) DO UPDATE SET
      classification = excluded.classification,
      updated_at = excluded.updated_at
    WHERE classification = 'Unknown' OR classification IS NULL
  `);
  const insHistory = db.prepare(`
    INSERT INTO product_status_history (item_key, firm, change_type, old_value, new_value, changed_at)
    VALUES (?, ?, 'classification', 'Unknown', ?, ?)`);

  const existingCls = new Map(
    db.prepare('SELECT item_key, firm, classification FROM product_intelligence').all()
      .map((r) => [`${r.item_key}::${r.firm}`, r.classification])
  );

  let classified = 0;
  db.transaction(() => {
    for (const wh of whs) {
      for (const [, meta] of wh.itemMeta) {
        const root = (meta.rootStockGroup || '').trim();
        const cls = ruleMap.get(root);
        if (!cls) continue;
        const tname = meta.name || '';
        const key = itemKey(wh.firm, tname);
        const prev = existingCls.get(`${key}::${wh.firm}`);
        if (prev && prev !== 'Unknown') continue;
        upsert.run(key, wh.firm, tname, cls, now);
        if (prev !== cls) insHistory.run(key, wh.firm, cls, now);
        classified++;
      }
    }
  })();

  db.close();
  return { classified };
}

export function piSeedBrandRules() {
  const whs = resolveWarehouses('__combined__');
  const { brands, rulesCreated } = createMissingBrandRules(whs);
  const { classified } = applyBrandRulesToUnknownItems(whs);
  return { ok: true, brands, rulesCreated, classified };
}
