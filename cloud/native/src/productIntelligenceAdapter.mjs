import { daysSinceYMD, normName, sameGroupName, subtractDaysYMD, todayYMD } from '../../../server/lib/util.mjs';

export function itemKey(firm, tallyName) {
  return `${firm.toLowerCase().trim()}::${(tallyName || '').toLowerCase().trim()}`;
}

function table(metadata, name) { return metadata[name] || []; }
function jsonArray(value) { try { return JSON.parse(value || '[]'); } catch { return []; } }

function metadataMaps(metadata) {
  const piRows = table(metadata, 'product_intelligence');
  const piByKey = new Map(piRows.map((row) => [row.item_key, row]));
  const piByKeyFirm = new Map(piRows.map((row) => [`${row.item_key}::${row.firm}`, row]));
  const statusesByKey = new Map();
  const statusesByKeyFirm = new Map();
  for (const row of table(metadata, 'product_statuses')) {
    if (!statusesByKey.has(row.item_key)) statusesByKey.set(row.item_key, []);
    statusesByKey.get(row.item_key).push(row.status);
    const key = `${row.item_key}::${row.firm}`;
    if (!statusesByKeyFirm.has(key)) statusesByKeyFirm.set(key, []);
    statusesByKeyFirm.get(key).push(row.status);
  }
  return { piRows, piByKey, piByKeyFirm, statusesByKey, statusesByKeyFirm };
}

export function piOverview(warehouse, metadata, from, to) {
  const { piByKeyFirm, statusesByKeyFirm } = metadataMaps(metadata);
  const classCounts = {}, statusCounts = {}, brandSales = {}, brandCounts = {}, avatarCats = {};
  let totalItems = 0, classified = 0, samakhSalesValue = 0, wholesaleSalesValue = 0, samakhStockValue = 0;
  for (const [norm, meta] of warehouse.itemMeta) {
    const key = itemKey(warehouse.firm, meta.name || norm);
    const dbKey = `${key}::${warehouse.firm}`;
    const cls = piByKeyFirm.get(dbKey)?.classification || 'Unknown';
    totalItems++;
    classCounts[cls] = (classCounts[cls] || 0) + 1;
    if (cls !== 'Unknown') classified++;
    for (const status of (statusesByKeyFirm.get(dbKey) || [])) statusCounts[status] = (statusCounts[status] || 0) + 1;
    const root = meta.rootStockGroup || '(Unknown)';
    if (cls === 'Wholesale') brandCounts[root] = (brandCounts[root] || 0) + 1;
    if (cls === 'Avatar') { const category = meta.salesmen || '(Other)'; avatarCats[category] = (avatarCats[category] || 0) + 1; }
  }
  for (const item of warehouse.items) {
    if (item.cls !== 'SALES' || (from && item.date < from) || (to && item.date > to)) continue;
    const norm = normName(item.name), meta = warehouse.itemMeta.get(norm);
    if (!meta) continue;
    const key = itemKey(warehouse.firm, meta.name || norm);
    const cls = piByKeyFirm.get(`${key}::${warehouse.firm}`)?.classification || 'Unknown';
    const root = meta.rootStockGroup || '(Unknown)';
    if (cls === 'Avatar') samakhSalesValue += item.mag || 0;
    else if (cls === 'Wholesale') { wholesaleSalesValue += item.mag || 0; brandSales[root] = (brandSales[root] || 0) + (item.mag || 0); }
  }
  for (const stock of warehouse.stockSummary || []) {
    const norm = normName(stock.name), meta = warehouse.itemMeta.get(norm);
    if (!meta) continue;
    const key = itemKey(warehouse.firm, meta.name || norm);
    if (piByKeyFirm.get(`${key}::${warehouse.firm}`)?.classification === 'Avatar') samakhStockValue += stock.closingVal || 0;
  }
  const topBrands = Object.entries(brandSales).map(([brand, sales]) => ({ brand, sales: Math.round(sales), count: brandCounts[brand] || 0 })).sort((a, b) => b.sales - a.sales).slice(0, 10);
  const avatarCategories = Object.entries(avatarCats).map(([cat, count]) => ({ cat, count })).sort((a, b) => b.count - a.count);
  return { totalItems, classified, unclassified: totalItems - classified, classCounts, statusCounts, samakhSalesValue: Math.round(samakhSalesValue), wholesaleSalesValue: Math.round(wholesaleSalesValue), samakhStockValue: Math.round(samakhStockValue), topBrands, avatarCategories };
}

export function piAvatarDashboard(warehouse, metadata, from, to) {
  const { piRows, statusesByKeyFirm } = metadataMaps(metadata);
  const avatarKeys = new Set(piRows.filter((row) => row.classification === 'Avatar').map((row) => `${row.item_key}::${row.firm}`));
  const categories = new Map(), subGroups = new Map(), monthlySales = new Map(), products = new Map(), statusCounts = {};
  for (const [norm, meta] of warehouse.itemMeta) {
    const key = itemKey(warehouse.firm, meta.name || norm), dbKey = `${key}::${warehouse.firm}`;
    if (!avatarKeys.has(dbKey)) continue;
    const category = meta.salesmen || '(Other)', sub = meta.parentStockGroup || '(Other)';
    if (!categories.has(category)) categories.set(category, { count: 0, salesValue: 0, stockValue: 0 });
    categories.get(category).count++;
    if (!subGroups.has(sub)) subGroups.set(sub, { cat: category, count: 0, salesValue: 0 });
    subGroups.get(sub).count++;
    for (const status of (statusesByKeyFirm.get(dbKey) || [])) statusCounts[status] = (statusCounts[status] || 0) + 1;
  }
  for (const item of warehouse.items) {
    if (item.cls !== 'SALES' || (from && item.date < from) || (to && item.date > to)) continue;
    const norm = normName(item.name), meta = warehouse.itemMeta.get(norm);
    if (!meta) continue;
    const key = itemKey(warehouse.firm, meta.name || norm);
    if (!avatarKeys.has(`${key}::${warehouse.firm}`)) continue;
    const value = item.mag || 0, category = meta.salesmen || '(Other)', sub = meta.parentStockGroup || '(Other)', rawDate = item.date || '';
    if (categories.has(category)) categories.get(category).salesValue += value;
    if (subGroups.has(sub)) subGroups.get(sub).salesValue += value;
    if (rawDate.length >= 6) { const month = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}`; monthlySales.set(month, (monthlySales.get(month) || 0) + value); }
    const name = meta.name || norm;
    if (!products.has(key)) products.set(key, { name, cat: category, sub, salesValue: 0, qty: 0 });
    products.get(key).salesValue += value; products.get(key).qty += Math.abs(item.qty || 0);
  }
  for (const stock of warehouse.stockSummary || []) {
    const norm = normName(stock.name), meta = warehouse.itemMeta.get(norm);
    if (!meta) continue;
    const key = itemKey(warehouse.firm, meta.name || norm);
    if (!avatarKeys.has(`${key}::${warehouse.firm}`)) continue;
    const category = meta.salesmen || '(Other)';
    if (categories.has(category)) categories.get(category).stockValue += stock.closingVal || 0;
  }
  return {
    categories: [...categories.entries()].map(([cat, value]) => ({ cat, count: value.count, salesValue: Math.round(value.salesValue), stockValue: Math.round(value.stockValue) })).sort((a, b) => b.salesValue - a.salesValue),
    subGroups: [...subGroups.entries()].map(([name, value]) => ({ name, cat: value.cat, count: value.count, salesValue: Math.round(value.salesValue) })).sort((a, b) => b.salesValue - a.salesValue).slice(0, 15),
    monthlySales: [...monthlySales.entries()].filter(([month]) => month.length === 7).map(([month, value]) => ({ month, value: Math.round(value) })).sort((a, b) => a.month.localeCompare(b.month)).slice(-14),
    topProducts: [...products.entries()].sort(([, left], [, right]) => right.salesValue - left.salesValue).slice(0, 12).map(([productKey, value]) => ({ ...value, itemKey: productKey, salesValue: Math.round(value.salesValue), qty: Math.round(value.qty) })),
    statusCounts,
  };
}

export function piProducts(warehouse, metadata, filters = {}) {
  const { classification, statuses, stockGroup, parentStockGroup, rootStockGroup, salesmen, search, page = 1, limit = 100, godown } = filters;
  const { piByKey, statusesByKey } = metadataMaps(metadata);
  const itemSales = new Map(), itemPurchases = new Map(), stockMap = new Map(), all = [];
  for (const item of warehouse.items) {
    const norm = normName(item.name);
    if (item.cls === 'SALES') {
      if (!itemSales.has(norm)) itemSales.set(norm, { salesQty: 0, salesValue: 0, voucherIds: new Set(), retailerSet: new Set(), lastSaleDate: '' });
      const sales = itemSales.get(norm); sales.salesQty += Math.abs(item.qty || 0); sales.salesValue += item.mag || 0; sales.voucherIds.add(item.voucherId); if (item.party) sales.retailerSet.add(item.party); if (item.date > sales.lastSaleDate) sales.lastSaleDate = item.date;
    } else if (item.cls === 'PURCHASE') {
      if (!itemPurchases.has(norm)) itemPurchases.set(norm, { purchaseQty: 0, purchaseValue: 0, lastPurchaseDate: '' });
      const purchase = itemPurchases.get(norm); purchase.purchaseQty += Math.abs(item.qty || 0); purchase.purchaseValue += item.mag || 0; if (item.date > purchase.lastPurchaseDate) purchase.lastPurchaseDate = item.date;
    }
  }
  for (const stock of warehouse.stockSummary || []) stockMap.set(normName(stock.name), { closingQty: stock.closingQty || 0, closingVal: stock.closingVal || 0, rate: stock.rate || 0 });
  const godownFilter = String(godown || '').trim();
  for (const [norm, meta] of warehouse.itemMeta) {
    const tallyName = meta.name || norm, key = itemKey(warehouse.firm, tallyName);
    if ((stockGroup && !sameGroupName(meta.directStockGroup, stockGroup)) || (parentStockGroup && !sameGroupName(meta.parentStockGroup, parentStockGroup)) || (rootStockGroup && !sameGroupName(meta.rootStockGroup, rootStockGroup)) || (salesmen && meta.salesmen !== salesmen) || (search && !tallyName.toLowerCase().includes(search.toLowerCase()))) continue;
    const pi = piByKey.get(key) || {}, productStatuses = statusesByKey.get(key) || [], productClassification = pi.classification || 'Unknown';
    if (classification && productClassification !== classification) continue;
    if (statuses?.length && !statuses.some((status) => productStatuses.includes(status))) continue;
    const sales = itemSales.get(norm) || {}, purchase = itemPurchases.get(norm) || {}, stockAll = stockMap.get(norm) || {};
    const quantity = godownFilter ? ((warehouse.godownStock.get(norm) && warehouse.godownStock.get(norm).get(godownFilter)) || 0) : (stockAll.closingQty || 0);
    const stock = godownFilter ? { closingQty: quantity, closingVal: quantity * (stockAll.rate || 0) } : stockAll;
    all.push({ itemKey: key, firm: warehouse.firm, tallyName, displayName: pi.display_name || tallyName, sku: pi.sku || '', directStockGroup: meta.directStockGroup || '', parentStockGroup: meta.parentStockGroup || '', rootStockGroup: meta.rootStockGroup || '', stockGroupPath: meta.stockGroupPath || '', category: meta.category || '', unit: meta.unit || '', classification: productClassification, statuses: productStatuses, pushPriority: pi.push_priority || 'Normal', complaintRisk: pi.complaint_risk === 1, costIssueReason: pi.cost_issue_reason || '', productIssueReason: pi.product_issue_reason || '', complaintReason: pi.complaint_reason || '', sellingMarkets: jsonArray(pi.selling_markets), weakMarkets: jsonArray(pi.weak_markets), avoidMarkets: jsonArray(pi.avoid_markets), adminNotes: pi.admin_notes || '', updatedAt: pi.updated_at || '', salesQty: Math.round(sales.salesQty || 0), salesValue: Math.round(sales.salesValue || 0), voucherCount: sales.voucherIds ? sales.voucherIds.size : 0, retailerCount: sales.retailerSet ? sales.retailerSet.size : 0, lastSaleDate: sales.lastSaleDate || '', purchaseQty: Math.round(purchase.purchaseQty || 0), purchaseValue: Math.round(purchase.purchaseValue || 0), lastPurchaseDate: purchase.lastPurchaseDate || '', currentStock: stock.closingQty || 0, stockValue: Math.round(stock.closingVal || 0) });
  }
  const safePage = Number(page) || 1, safeLimit = Number(limit) || 100, offset = (safePage - 1) * safeLimit;
  return { rows: all.slice(offset, offset + safeLimit), total: all.length, page: safePage, limit: safeLimit };
}

export function piStatusHistory(metadata, { productKey, firm, status, from, to, page = 1, limit = 100 } = {}) {
  let rows = table(metadata, 'product_status_history');
  if (productKey) rows = rows.filter((row) => row.item_key === productKey);
  if (firm) rows = rows.filter((row) => row.firm === firm);
  if (status) rows = rows.filter((row) => row.new_value === status);
  if (from) rows = rows.filter((row) => row.changed_at >= from);
  if (to) rows = rows.filter((row) => row.changed_at <= to);
  const safePage = Number(page) || 1, safeLimit = Number(limit) || 100;
  return { rows: [...rows].sort((left, right) => String(right.changed_at).localeCompare(String(left.changed_at))).slice((safePage - 1) * safeLimit, safePage * safeLimit) };
}

export function piBrandGroups(warehouse) {
  const brands = new Map();
  for (const [, meta] of warehouse.itemMeta) {
    const root = meta.rootStockGroup || '(Unknown)'; if (root.toLowerCase() === 'avatar') continue;
    if (!brands.has(root)) brands.set(root, { name: root, subGroups: new Map(), itemCount: 0, salesValue: 0 });
    const brand = brands.get(root), sub = meta.parentStockGroup || meta.directStockGroup || root, direct = meta.directStockGroup || sub;
    brand.itemCount++; if (!brand.subGroups.has(sub)) brand.subGroups.set(sub, { name: sub, itemCount: 0, directGroups: new Map() });
    const subgroup = brand.subGroups.get(sub); subgroup.itemCount++; if (!subgroup.directGroups.has(direct)) subgroup.directGroups.set(direct, { name: direct, itemCount: 0 }); subgroup.directGroups.get(direct).itemCount++;
  }
  for (const item of warehouse.items) {
    if (item.cls !== 'SALES') continue; const meta = warehouse.itemMeta.get(normName(item.name)); if (!meta) continue;
    const root = meta.rootStockGroup || '(Unknown)'; if (root.toLowerCase() !== 'avatar' && brands.has(root)) brands.get(root).salesValue += item.mag || 0;
  }
  return [...brands.values()].map((brand) => ({ brand: brand.name, itemCount: brand.itemCount, salesValue: Math.round(brand.salesValue), subGroups: [...brand.subGroups.values()].map((subgroup) => ({ name: subgroup.name, itemCount: subgroup.itemCount, directGroups: [...subgroup.directGroups.values()].sort((a, b) => b.itemCount - a.itemCount) })).sort((a, b) => b.itemCount - a.itemCount) })).sort((a, b) => b.salesValue - a.salesValue);
}

export function piAvatarGroups(warehouse) {
  const categories = new Map();
  for (const [, meta] of warehouse.itemMeta) {
    if ((meta.rootStockGroup || '').toLowerCase() !== 'avatar') continue;
    const cat = meta.salesmen || meta.parentStockGroup || '(Ungrouped)', sub = meta.parentStockGroup || '(Ungrouped)', direct = meta.directStockGroup || '(Ungrouped)';
    if (!categories.has(cat)) categories.set(cat, { name: cat, subGroups: new Map(), itemCount: 0 });
    const category = categories.get(cat); category.itemCount++; if (!category.subGroups.has(sub)) category.subGroups.set(sub, { name: sub, directGroups: new Map(), itemCount: 0 });
    const subgroup = category.subGroups.get(sub); subgroup.itemCount++; if (!subgroup.directGroups.has(direct)) subgroup.directGroups.set(direct, { name: direct, itemCount: 0 }); subgroup.directGroups.get(direct).itemCount++;
  }
  return [...categories.values()].map((category) => ({ name: category.name, itemCount: category.itemCount, subGroups: [...category.subGroups.values()].map((subgroup) => ({ name: subgroup.name, itemCount: subgroup.itemCount, directGroups: [...subgroup.directGroups.values()].sort((a, b) => b.itemCount - a.itemCount) })).sort((a, b) => b.itemCount - a.itemCount) })).sort((a, b) => b.itemCount - a.itemCount);
}

export function piOrphanCheck(warehouse, metadata) {
  const liveKeys = new Set();
  for (const [norm, meta] of warehouse.itemMeta) liveKeys.add(itemKey(warehouse.firm, meta.name || norm));
  const prefix = warehouse.firm.toLowerCase().trim();
  const scoped = table(metadata, 'product_intelligence').filter((row) => row.classification !== 'Unknown' && row.item_key.split('::')[0] === prefix);
  const orphaned = scoped.filter((row) => !liveKeys.has(row.item_key));
  return { totalClassified: scoped.length, survived: scoped.length - orphaned.length, orphaned: orphaned.map((row) => ({ itemKey: row.item_key, firm: row.firm, tallyName: row.tally_name, classification: row.classification })) };
}

export function piRules(metadata) { return [...table(metadata, 'classification_rules')].sort((left, right) => Number(left.id) - Number(right.id)); }
function statusConflict(statuses) {
  for (const [left, right] of [['Selling', 'Dead Stock'], ['Selling', 'Slow Moving'], ['Range Keeper', 'Slow Moving'], ['High Potential', 'Dead Stock']]) if (statuses.includes(left) && statuses.includes(right)) return `${left} + ${right}`;
  return null;
}
function stockPressure(currentStock, stockValue, salesValue) {
  if (currentStock <= 0) return 'None — out of stock';
  if (salesValue <= 0) return stockValue > 0 ? 'Stale — carrying stock but no sales this period to measure against' : 'None — no stock value';
  const weeks = stockValue / salesValue;
  if (weeks > 8) return `High — ${weeks.toFixed(1)} weeks of cover at this period's pace`;
  if (weeks > 4) return `Elevated — ${weeks.toFixed(1)} weeks of cover`;
  if (weeks < 1) return `Low — selling faster than current stock value (${weeks.toFixed(1)} weeks of cover)`;
  return `Healthy — ${weeks.toFixed(1)} weeks of cover`;
}

function weeklyScore(product) {
  const { statuses = [], classification, salesValue = 0, stockValue = 0, currentStock = 0, retailerCount = 0, lastSaleDate = '', pushPriority = 'Normal' } = product;
  const lastSaleAgeDays = daysSinceYMD(lastSaleDate), stockPressureLabel = stockPressure(currentStock, stockValue, salesValue);
  if (statuses.includes('Complaint Issue') || statuses.includes('Product Issue')) {
    const reason = statuses.includes('Complaint Issue') ? 'Active complaint issue — pushing this product is not safe.' : 'Product quality issue flagged — do not push.';
    return { weeklyAction: 'Do Not Push', weeklyScore: 5, riskLevel: 'High', confidence: 'High', weeklyReason: reason, reviewReasonTag: null, stockPressure: stockPressureLabel };
  }
  if (statuses.includes('Do Not Push')) return { weeklyAction: 'Do Not Push', weeklyScore: 5, riskLevel: 'High', confidence: 'High', weeklyReason: 'Explicitly marked as Do Not Push.', reviewReasonTag: null, stockPressure: stockPressureLabel };
  if (classification === 'Wholesale') return { weeklyAction: 'Manual Review Needed', weeklyScore: 40, riskLevel: 'Medium', confidence: 'Low', weeklyReason: 'Sits under the Avatar stock group but is classified Wholesale — classification looks inconsistent.', reviewReasonTag: 'classification_conflict', stockPressure: stockPressureLabel };
  if (classification === 'Unknown') return { weeklyAction: 'Manual Review Needed', weeklyScore: 40, riskLevel: 'Medium', confidence: 'Low', weeklyReason: 'Avatar product not yet classified — needs manual review before any push decision.', reviewReasonTag: 'unclassified', stockPressure: stockPressureLabel };
  const conflict = statusConflict(statuses);
  if (conflict) return { weeklyAction: 'Manual Review Needed', weeklyScore: 40, riskLevel: 'Medium', confidence: 'Low', stockPressure: stockPressureLabel, weeklyReason: `Conflicting statuses (${conflict}) — needs a human call on which one is current.`, reviewReasonTag: 'conflicting_statuses' };
  if (statuses.includes('Dead Stock') && currentStock > 0) return { weeklyAction: 'Clear Slowly', weeklyScore: 18, riskLevel: 'Medium', confidence: 'High', stockPressure: stockPressureLabel, weeklyReason: 'Dead stock with inventory remaining — clear gradually, no active push.', reviewReasonTag: null };
  if (statuses.includes('Cost Issue')) return { weeklyAction: 'Manual Review Needed', weeklyScore: 32, riskLevel: 'High', confidence: 'High', stockPressure: stockPressureLabel, weeklyReason: 'Cost issue flagged — margin is tight, needs a pricing decision before it can be pushed.', reviewReasonTag: 'cost_issue' };
  if (stockValue > 50000 && salesValue === 0 && lastSaleAgeDays > 120 && !statuses.includes('Slow Moving')) return { weeklyAction: 'Manual Review Needed', weeklyScore: 30, riskLevel: 'High', confidence: 'Medium', stockPressure: stockPressureLabel, weeklyReason: 'High stock value with no sales in 120+ days and no status assigned yet — needs tagging as Dead Stock or Clear Slowly.', reviewReasonTag: 'high_stock_no_tag' };
  let score = 50; const positives = [], negatives = [];
  if (statuses.includes('Priority Push') || pushPriority === 'Priority') { score += 25; positives.push('priority push flagged'); } else if (statuses.includes('High Potential')) { score += 15; positives.push('high potential product'); }
  if (statuses.includes('Selling')) { score += 12; positives.push('actively selling'); }
  if (statuses.includes('New Launch')) { score += 8; positives.push('new launch'); }
  if (retailerCount > 10) { score += 8; positives.push(`${retailerCount} retailers purchasing`); } else if (retailerCount > 4) score += 4; else if (retailerCount === 0) score -= 5;
  if (lastSaleAgeDays <= 7) { score += 15; positives.push('sold this week'); } else if (lastSaleAgeDays <= 30) { score += 8; positives.push('sold in last 30 days'); } else if (lastSaleAgeDays > 180) { score -= 25; negatives.push('no sale in 180+ days'); } else if (lastSaleAgeDays > 90) { score -= 15; negatives.push('no sale in 90+ days'); }
  const weeksCover = salesValue > 0 ? stockValue / salesValue : (currentStock > 0 ? 99 : 0);
  if (weeksCover > 8) { score -= 12; negatives.push('heavily overstocked — 8+ weeks of cover at this rate'); } else if (weeksCover > 4) score -= 5; else if (weeksCover < 1 && salesValue > 0) { score += 8; positives.push('stock moving fast'); }
  if (statuses.includes('Slow Moving')) { score -= 15; negatives.push('slow moving product'); }
  if (statuses.includes('Push Carefully')) score -= 5;
  score = Math.max(0, Math.min(100, Math.round(score)));
  const outOfStock = currentStock <= 0, lowStockVsDemand = !outOfStock && salesValue > 0 && stockValue > 0 && (stockValue / salesValue) < 0.3;
  let weeklyAction, riskLevel, confidence;
  if ((outOfStock || lowStockVsDemand) && salesValue > 0 && lastSaleAgeDays <= 90) { weeklyAction = 'Reorder Watch'; riskLevel = 'Low'; confidence = salesValue > 10000 ? 'High' : 'Medium'; positives.push(outOfStock ? 'out of stock — reorder needed' : 'stock running low against demand'); }
  else if (statuses.includes('Range Keeper') && score < 65) { weeklyAction = 'Keep Range Only'; riskLevel = score < 45 ? 'Medium' : 'Low'; confidence = 'Medium'; }
  else if (score >= 70) { weeklyAction = 'Push This Week'; riskLevel = 'Low'; confidence = score >= 82 ? 'High' : 'Medium'; }
  else if (score >= 55) { weeklyAction = 'Watch'; riskLevel = 'Low'; confidence = 'Medium'; }
  else if (score >= 40) { weeklyAction = 'Hold'; riskLevel = 'Medium'; confidence = 'Medium'; }
  else { weeklyAction = 'Do Not Push'; riskLevel = 'High'; confidence = score < 25 ? 'High' : 'Medium'; }
  const points = [...positives.slice(0, 2), ...negatives.slice(0, 2)];
  return { weeklyAction, weeklyScore: score, riskLevel, confidence, weeklyReason: points.length ? `${points.join('; ')}.` : 'No strong push or hold signals.', reviewReasonTag: null, stockPressure: stockPressureLabel };
}

export function piProductDetail(warehouse, metadata, encodedKey) {
  const key = decodeURIComponent(encodedKey), { piByKey, statusesByKey } = metadataMaps(metadata);
  const pi = piByKey.get(key), statuses = statusesByKey.get(key) || [];
  const aliases = table(metadata, 'product_aliases').filter((row) => row.item_key === key).map((row) => row.alias);
  const history = table(metadata, 'product_status_history').filter((row) => row.item_key === key).sort((left, right) => String(right.changed_at).localeCompare(String(left.changed_at))).slice(0, 50);
  const tallyName = pi ? pi.tally_name : key.split('::').slice(1).join('::'), norm = normName(tallyName);
  const monthlySales = new Map(), retailers = new Map(); let currentStock = 0, stockValue = 0, salesQty = 0, salesValue = 0, voucherCount = 0, purchaseQty = 0, purchaseValue = 0, lastSaleDate = '', last90SalesValue = 0, meta = warehouse.itemMeta.get(norm) || null;
  const ninetyDaysAgo = subtractDaysYMD(todayYMD(), 90);
  for (const item of warehouse.items) {
    if (normName(item.name) !== norm) continue;
    if (item.cls === 'SALES') {
      const month = (item.date || '').slice(0, 6); if (month.length === 6) { if (!monthlySales.has(month)) monthlySales.set(month, { month, qty: 0, value: 0, vouchers: new Set() }); const row = monthlySales.get(month); row.qty += Math.abs(item.qty || 0); row.value += item.mag || 0; row.vouchers.add(item.voucherId); }
      salesQty += Math.abs(item.qty || 0); salesValue += item.mag || 0; voucherCount++; if (item.date > lastSaleDate) lastSaleDate = item.date; if (item.date >= ninetyDaysAgo) last90SalesValue += item.mag || 0;
      if (item.party) { if (!retailers.has(item.party)) retailers.set(item.party, { name: item.party, qty: 0, value: 0, lastDate: '' }); const retailer = retailers.get(item.party); retailer.qty += Math.abs(item.qty || 0); retailer.value += item.mag || 0; if (item.date > retailer.lastDate) retailer.lastDate = item.date; }
    } else if (item.cls === 'PURCHASE') { purchaseQty += Math.abs(item.qty || 0); purchaseValue += item.mag || 0; }
  }
  for (const stock of warehouse.stockSummary || []) if (normName(stock.name) === norm) { currentStock += stock.closingQty || 0; stockValue += stock.closingVal || 0; }
  const isAvatarRoot = (meta?.rootStockGroup || '').toLowerCase() === 'avatar';
  const detailWeeklyScore = isAvatarRoot ? weeklyScore({ statuses, classification: pi?.classification || 'Unknown', tallyName, salesValue: Math.round(last90SalesValue), stockValue: Math.round(stockValue), currentStock, retailerCount: retailers.size, lastSaleDate, pushPriority: pi?.push_priority || 'Normal' }) : null;
  return { itemKey: key, tally_name: tallyName, display_name: pi?.display_name || tallyName, sku: pi?.sku || '', firm: warehouse.firm, weeklyScore: detailWeeklyScore, meta: meta ? { directStockGroup: meta.directStockGroup, parentStockGroup: meta.parentStockGroup, rootStockGroup: meta.rootStockGroup, stockGroupPath: meta.stockGroupPath, category: meta.category, unit: meta.unit } : {}, intelligence: { classification: pi?.classification || 'Unknown', statuses, aliases, pushPriority: pi?.push_priority || 'Normal', complaintRisk: pi?.complaint_risk === 1, complaintReason: pi?.complaint_reason || '', costIssueReason: pi?.cost_issue_reason || '', productIssueReason: pi?.product_issue_reason || '', sellingMarkets: jsonArray(pi?.selling_markets), weakMarkets: jsonArray(pi?.weak_markets), avoidMarkets: jsonArray(pi?.avoid_markets), adminNotes: pi?.admin_notes || '', updatedAt: pi?.updated_at || '' }, computed: { salesQty: Math.round(salesQty), salesValue: Math.round(salesValue), voucherCount, retailerCount: retailers.size, lastSaleDate, purchaseQty: Math.round(purchaseQty), purchaseValue: Math.round(purchaseValue), currentStock, stockValue: Math.round(stockValue) }, monthlySales: [...monthlySales.values()].sort((left, right) => left.month > right.month ? 1 : -1).map((row) => ({ ...row, vouchers: row.vouchers.size })), retailers: [...retailers.values()].sort((left, right) => right.value - left.value), history };
}