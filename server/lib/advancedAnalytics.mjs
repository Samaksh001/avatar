import { periodBooks } from './warehouseRuntime.mjs';
import { groupedReport } from './reports.mjs';
import { SALES_CLASSES, countsAsSale, saleQty, saleValue } from './salesValue.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { normName, round2, isAvatarItem } from './util.mjs';
import { resolveTimeMode, TIME_MODES, TIME_MODE_LABELS } from './dateRangePresets.mjs';
import { listRetailers } from './retailer360.mjs';
import { getRetailerDepthImpact } from './productStrategy.mjs';
import { getCityIntelligence, getDistrictIntelligence } from './geoMarket/engine.mjs';

export const DIMENSIONS = ['ledgerGroup', 'stockGroup', 'salesman', 'retailer', 'city', 'district', 'category', 'product'];
export const VIEW_MODES = ['salesValue', 'salesQty', 'growth', 'retailerDepth', 'collectionPerformance', 'avatarPenetration', 'wholesaleDependency', 'forecastOpportunity'];
export const RETAILER_ONLY_MODES = new Set(['retailerDepth', 'collectionPerformance', 'avatarPenetration', 'wholesaleDependency', 'forecastOpportunity']);
export { TIME_MODES, TIME_MODE_LABELS };

const DIM_TO_GROUPBY = { ledgerGroup: 'parentLedgerGroup', stockGroup: 'parentStockGroup', salesman: 'salesmen', retailer: 'ledger', category: 'stockCategory', product: 'stockItem' };

function resolveRange({ timeMode, customFrom, customTo }) {
  return resolveTimeMode(timeMode || 'thisMonth', { from: customFrom, to: customTo });
}

function tallyNativeView({ firm, dimension, mode, range }) {
  const whs = periodBooks(firm);
  const groupBy = DIM_TO_GROUPBY[dimension] || 'ledger';
  const valueMode = mode === 'salesQty' ? 'qty' : 'amount';
  const res = groupedReport(whs, { classes: SALES_CLASSES, skipParty: ownFirmTest(), groupBy, range, valueMode, compareWith: 'prev_period' });
  return {
    columns: ['name', 'amount', 'prev', 'growth', 'qty', 'voucherCount'],
    rows: res.rows.map((r) => ({ name: r.name, amount: r.amount, prev: r.prev, growth: r.growth, qty: r.qty, voucherCount: r.voucherCount, contribution: r.contribution })),
    compareLabel: res.compareLabel, total: res.total,
  };
}

function retailerDepthView({ firm }) {
  return { columns: ['retailer', 'currentCategories', 'possibleCategories', 'depthPct', 'missingCategories'], rows: getRetailerDepthImpact({ firm }) };
}
function collectionPerformanceView({ firm, range }) {
  const rows = (listRetailers({ firm, range, withOldBooks: true, sort: 'totalSales', limit: 500 }).rows || []).map((r) => {
    const collection = Math.max(0, r.totalSales - r.outstanding);
    const collectionPct = r.totalSales > 0 ? round2((collection / r.totalSales) * 100) : 0;
    const collectionDays = r.totalSales > 0 ? Math.round((r.outstanding / r.totalSales) * 365) : 0; 
    return { retailer: r.ledgerName, sales: r.totalSales, collection: round2(collection), outstanding: r.outstanding, collectionPct, collectionDays };
  });
  return { columns: ['retailer', 'sales', 'collection', 'outstanding', 'collectionPct', 'collectionDays'], rows };
}
function avatarPenetrationView({ firm, range }) {
  const rows = (listRetailers({ firm, range, withOldBooks: true, sort: 'totalSales', limit: 500 }).rows || []).map((r) => ({
    retailer: r.ledgerName, totalCategoryOpportunity: 12, avatarCategoriesSold: Math.round((r.avatarPenetration / 100) * 12), penetrationPct: r.avatarPenetration,
  }));
  return { columns: ['retailer', 'totalCategoryOpportunity', 'avatarCategoriesSold', 'penetrationPct'], rows };
}
function wholesaleDependencyView({ firm, range }) {
  const rows = (listRetailers({ firm, range, withOldBooks: true, sort: 'totalSales', limit: 500 }).rows || []).map((r) => ({
    retailer: r.ledgerName, wholesaleCategorySales: r.wholesaleSales, avatarCategorySales: r.avatarSales, dependencyScore: r.wholesaleDependency,
  }));
  return { columns: ['retailer', 'wholesaleCategorySales', 'avatarCategorySales', 'dependencyScore'], rows };
}
function forecastOpportunityView({ firm }) {
  const depth = getRetailerDepthImpact({ firm });
  const avgCategoryValue = depth.length ? round2(depth.reduce((a, r) => a + r.totalSales, 0) / depth.reduce((a, r) => a + Math.max(1, r.currentCategories), 0)) : 0;
  const rows = depth.map((r) => ({
    retailer: r.retailer, potentialRevenue: round2(r.missingCategories * avgCategoryValue), potentialCategories: r.missingCategories,
    potentialGrowthPct: r.currentCategories > 0 ? round2((r.missingCategories / r.currentCategories) * 100) : 0,
    forecastImpact: r.missingCategories >= 4 ? 'High' : r.missingCategories >= 2 ? 'Medium' : 'Low',
  })).sort((a, b) => b.potentialRevenue - a.potentialRevenue);
  return { columns: ['retailer', 'potentialRevenue', 'potentialCategories', 'potentialGrowthPct', 'forecastImpact'], rows };
}

export function getAnalyticsView({ firm, dimension, mode, timeMode, customFrom, customTo } = {}) {
  if (!DIMENSIONS.includes(dimension)) return { error: `unknown dimension "${dimension}"` };
  if (!VIEW_MODES.includes(mode)) return { error: `unknown mode "${mode}"` };
  if (RETAILER_ONLY_MODES.has(mode) && dimension !== 'retailer') {
    return { error: `"${mode}" is a retailer-level view — switch dimension to Retailer, or use Sales Value/Qty/Growth for ${dimension}.` };
  }
  const range = resolveRange({ timeMode, customFrom, customTo });

  if (dimension === 'city' || dimension === 'district') {
    if (mode !== 'salesValue' && mode !== 'salesQty' && mode !== 'growth') return { error: `"${mode}" is not yet available for ${dimension} — use Sales Value/Qty/Growth.` };
    const whs = periodBooks(firm);
    const geo = dimension === 'city' ? getCityIntelligence(whs, { range }) : getDistrictIntelligence(whs, { range });
    const rows = (geo.rows || []).map((r) => ({ name: r.market, amount: r.avatarSales, qty: r.avatarQty, growth: r.growthPercent, retailerCount: r.retailersBuyingAvatar }))
      .sort((a, b) => (mode === 'salesQty' ? b.qty - a.qty : b.amount - a.amount));
    return { dimension, mode, range, columns: ['name', 'amount', 'qty', 'growth', 'retailerCount'], rows };
  }

  switch (mode) {
    case 'salesValue': case 'salesQty': case 'growth': return { dimension, mode, range, ...tallyNativeView({ firm, dimension, mode, range }) };
    case 'retailerDepth': return { dimension, mode, range, ...retailerDepthView({ firm }) };
    case 'collectionPerformance': return { dimension, mode, range, ...collectionPerformanceView({ firm, range }) };
    case 'avatarPenetration': return { dimension, mode, range, ...avatarPenetrationView({ firm, range }) };
    case 'wholesaleDependency': return { dimension, mode, range, ...wholesaleDependencyView({ firm, range }) };
    case 'forecastOpportunity': return { dimension, mode, range, ...forecastOpportunityView({ firm }) };
    default: return { error: 'unhandled mode' };
  }
}

export function getMonthlyTrend({ firm, dimension, months = 3, valueMode = 'amount' } = {}) {
  const whs = periodBooks(firm);
  const groupBy = DIM_TO_GROUPBY[dimension] || 'ledger';
  const today = new Date();
  const monthRanges = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const end = new Date(today.getFullYear(), today.getMonth() - i + 1, 0);
    const pad = (n) => String(n).padStart(2, '0');
    monthRanges.push({ label: d.toLocaleString('en-IN', { month: 'short', year: '2-digit' }), from: `${d.getFullYear()}${pad(d.getMonth() + 1)}01`, to: `${end.getFullYear()}${pad(end.getMonth() + 1)}${pad(end.getDate())}` });
  }
  const byName = new Map();
  for (const mr of monthRanges) {
    const res = groupedReport(whs, { classes: SALES_CLASSES, skipParty: ownFirmTest(), groupBy, range: { from: mr.from, to: mr.to }, valueMode, compareWith: 'none' });
    for (const r of res.rows) {
      if (!byName.has(r.name)) byName.set(r.name, { name: r.name, values: {} });
      byName.get(r.name).values[mr.label] = valueMode === 'qty' ? r.qty : r.amount;
    }
  }
  return { months: monthRanges.map((m) => m.label), rows: [...byName.values()].map((r) => ({ name: r.name, ...r.values })) };
}

export function compareEntities({ firm, dimension, valueA, valueB, timeMode, customFrom, customTo } = {}) {
  const range = resolveRange({ timeMode, customFrom, customTo });
  const whs = periodBooks(firm);
  const groupBy = DIM_TO_GROUPBY[dimension] || 'ledger';
  const res = groupedReport(whs, { classes: SALES_CLASSES, skipParty: ownFirmTest(), groupBy, range, compareWith: 'none' });
  const find = (v) => res.rows.find((r) => normName(r.name) === normName(v)) || { name: v, amount: 0, qty: 0, voucherCount: 0 };
  return { dimension, range, a: find(valueA), b: find(valueB) };
}

export function compareAvatarVsWholesale({ firm, timeMode, customFrom, customTo } = {}) {
  const range = resolveRange({ timeMode, customFrom, customTo });
  const whs = periodBooks(firm);
  let avatar = { amount: 0, qty: 0 }, wholesale = { amount: 0, qty: 0 };
  const isOwnFirm = ownFirmTest();
  for (const wh of whs) {
    for (const it of wh.items) {
      if (!countsAsSale(it, isOwnFirm)) continue;
      if (range && (it.date < range.from || it.date > range.to)) continue;
      const bucket = isAvatarItem(it) ? avatar : wholesale;
      bucket.amount += saleValue(it); bucket.qty += saleQty(it);
    }
  }
  avatar.amount = round2(avatar.amount); wholesale.amount = round2(wholesale.amount);
  return { range, avatar, wholesale, avatarSharePct: avatar.amount + wholesale.amount > 0 ? round2((avatar.amount / (avatar.amount + wholesale.amount)) * 100) : 0 };
}
