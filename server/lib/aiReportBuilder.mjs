import ExcelJS from 'exceljs';
import { brandText } from './companyProfileCore.mjs';
import { periodBooks } from './warehouseRuntime.mjs';
import * as Geo from './geoMarket/engine.mjs';
import { groupedReport } from './reports.mjs';
import { SALES_CLASSES } from './salesValue.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { extractMarket, extractPeriod } from './aiCommandCentre.mjs';
import { withoutOwnCompanyName } from './aiCommandCentreCore.mjs';
import * as Analyst from './aiAnalyst.mjs';
import { chooseCompanyForQuestion } from './aiCompanyMention.mjs';
import { normName } from './util.mjs';
import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_report_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      question TEXT NOT NULL,
      title TEXT,
      author TEXT,
      created_at TEXT NOT NULL
    );
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
function logReport(firm, question, title, author) {
  try { db().prepare('INSERT INTO ai_report_log (firm, question, title, author, created_at) VALUES (?,?,?,?,?)').run(firm || '', question || '', title || '', author || '', new Date().toISOString()); }
  catch {  }
}
export function listReportLog(limit = 200) { return db().prepare('SELECT * FROM ai_report_log ORDER BY created_at DESC LIMIT ?').all(limit); }

const METRIC_WORDS = [
  { re: /\b(purchases?|bought|buying)\b/i, classes: ['PURCHASE'], label: 'Purchase' },
  { re: /\b(collections?|receipts?|received)\b/i, classes: ['RECEIPT'], label: 'Collection' },
  { re: /\b(payments?|paid)\b/i, classes: ['PAYMENT'], label: 'Payment' },
  { re: /\b(returns?|credit\s*notes?)\b/i, classes: ['CREDIT_NOTE'], label: 'Credit Notes' },
  { re: /\bnet\s+sales\b/i, classes: ['SALES', 'CREDIT_NOTE'], label: 'Net Sales' },
];
function detectMetric(q) {
  for (const m of METRIC_WORDS) if (m.re.test(q)) return { classes: m.classes, label: m.label };
  return { classes: SALES_CLASSES, label: 'Sales' }; 
}

const DIM_WORDS = [
  { re: /\bretailer[-\s]?wise|party[-\s]?wise|customer[-\s]?wise|ledger[-\s]?wise\b/i, dim: 'ledger', label: 'Retailer' },
  { re: /\bsales\s*person[-\s]?wise|salesman[-\s]?wise|salespeople[-\s]?wise\b/i, dim: 'salesmen', label: 'Salesman' },
  { re: /\bbrand[-\s]?wise\b/i, dim: 'directStockGroup', label: 'Brand' },
  { re: /\bproduct[-\s]?wise|item[-\s]?wise\b/i, dim: 'stockItem', label: 'Product' },
  { re: /\bstock\s*group[-\s]?wise|category[-\s]?wise\b/i, dim: 'stockGroup', label: 'Stock Group' },
  { re: /\bmonth[-\s]?wise|monthly\b/i, dim: 'month', label: 'Month' },
  { re: /\bfirm[-\s]?wise|company[-\s]?wise\b/i, dim: 'firm', label: 'Firm' },
  { re: /\bvoucher\s*type[-\s]?wise\b/i, dim: 'voucherType', label: 'Voucher Type' },
];
function detectDim(q) {
  for (const d of DIM_WORDS) if (d.re.test(q)) return { dim: d.dim, label: d.label };
  return { dim: 'ledger', label: 'Retailer' };
}
function detectLimit(q) {
  const m = String(q).match(/\btop\s+(\d{1,3})\b/i);
  return m ? Math.min(500, Math.max(1, +m[1])) : null;
}
function detectLevel(q) { return /\bdistrict\b/i.test(q) ? 'district' : 'city'; }

function resolveCanonicalMarket(whs, rawMarket, range, level) {
  const n = normName(rawMarket);
  const rows = (level === 'district' ? Geo.getDistrictIntelligence(whs, { range: range || undefined }) : Geo.getCityIntelligence(whs, { range: range || undefined })).rows;
  const exact = rows.find((r) => normName(r.market) === n);
  if (exact) return exact.market;
  const partial = rows.find((r) => normName(r.market).includes(n) || n.includes(normName(r.market)));
  return partial ? partial.market : null;
}

function fmtYmd(d) {
  if (!d || d.length < 8) return '';
  return `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}`;
}
const firmLabel = (firm) => (!firm || firm === '__combined__' ? 'All Firms' : firm);

export function planReport(question, { range } = {}) {
  const q = String(question || '');
  return {
    rawMarket: extractMarket(q),
    metric: detectMetric(q),
    dim: detectDim(q),
    limit: detectLimit(q),
    level: detectLevel(q),
    range: range || extractPeriod(q) || null,
  };
}

export function buildReportData({ firm: selectedFirm, question, range, companies }) {
  const asked = String(question || '');
  const pick = Array.isArray(companies) && companies.length
    ? chooseCompanyForQuestion(asked, { current: selectedFirm || '__combined__', companies })
    : { companyId: selectedFirm, named: null };
  if (pick.needsChoice) return { ok: false, error: `"${pick.named.phrase}" could be ${pick.named.ambiguous.map((c) => c.name).join(' or ')}. Pick the company at the top, or name it in full.` };
  const firm = pick.companyId || selectedFirm;
  const q = withoutOwnCompanyName(pick.named?.company ? pick.named.stripped : asked, firm);
  const whs = periodBooks(firm || '__combined__');
  const plan = planReport(q, { range });
  let named = { brand: null, market: null };
  try { named = Analyst.namedBrandAndMarket(q, { firm: firm || '__combined__' }); } catch {  }
  if (named.market) { plan.rawMarket = named.market.name; if (!/\b(?:district|city)\b/i.test(q)) plan.level = named.market.level || plan.level; }
  const brandFilter = named.brand ? { field: 'stockGroupAny', values: named.brand.names } : null;
  const brandLabel = named.brand ? named.brand.names.join(' / ') : '';
  const periodLabel = plan.range ? `${fmtYmd(plan.range.from)} to ${fmtYmd(plan.range.to)}` : 'All available data';

  if (plan.rawMarket) {
    let level = plan.level;
    let market = resolveCanonicalMarket(whs, plan.rawMarket, plan.range, level);
    if (!market) {
      const altLevel = level === 'district' ? 'city' : 'district';
      const altMarket = resolveCanonicalMarket(whs, plan.rawMarket, plan.range, altLevel);
      if (altMarket) { market = altMarket; level = altLevel; }
    }
    if (!market) {
      return { ok: false, error: `Could not find a resolved market matching "${plan.rawMarket}" in ${firmLabel(firm)} data. It may be spelled differently in ledger addresses, or not yet address-resolved — check Geo Distribution Intelligence.` };
    }
    const ledgers = Geo.getMarketLedgers(whs, { market, level, range: plan.range || undefined });
    if (brandFilter) {
      const inMarket = { field: 'ledger', values: ledgers.rows.map((r) => r.retailer) };
      const opts = { classes: plan.metric.classes, skipParty: ownFirmTest(), range: plan.range || undefined, filters: [inMarket, brandFilter] };
      const bills = (r) => (r.vset ? r.vset.size : (r.voucherCount || 0));
      const geoRow = new Map(ledgers.rows.map((r) => [r.retailer, r]));
      const byRetailer = groupedReport(whs, { ...opts, groupBy: 'ledger' }).rows.filter((r) => r.amount);
      const byProduct = groupedReport(whs, { ...opts, groupBy: 'stockItem' }).rows.filter((r) => r.amount);
      const retailerRows = (plan.limit ? byRetailer.slice(0, plan.limit) : byRetailer).map((r) => {
        const g = geoRow.get(r.name) || {};
        return { retailer: r.name, city: g.city || '', district: g.district || '', salesman: g.salesman || '', brandSales: r.amount, bills: bills(r), totalSales: g.totalSales ?? null };
      });
      const productRows = (plan.limit ? byProduct.slice(0, plan.limit) : byProduct).map((r) => ({ product: r.name, sales: r.amount, quantity: r.qty, bills: bills(r) }));
      if (!retailerRows.length) return { ok: false, error: `No ${plan.metric.label.toLowerCase()} of ${brandLabel} found in ${market} in ${firmLabel(firm)}${plan.range ? ` for ${periodLabel}` : ''}.` };
      return {
        ok: true, title: `${brandLabel} in ${market} — Retailer & Product Report`, subtitle: `${periodLabel} · ${firmLabel(firm)}`,
        sheets: [
          { name: 'Retailers', columns: [
            { key: 'retailer', header: 'Retailer', width: 34 }, { key: 'city', header: 'City', width: 16 }, { key: 'district', header: 'District', width: 16 },
            { key: 'salesman', header: 'Salesman', width: 18 }, { key: 'brandSales', header: `${brandLabel} ${plan.metric.label}`, money: true },
            { key: 'bills', header: 'Bills' }, { key: 'totalSales', header: 'All-brand Sales', money: true },
          ], rows: retailerRows },
          { name: 'Products Sold', columns: [
            { key: 'product', header: 'Product', width: 34 }, { key: 'sales', header: plan.metric.label, money: true }, { key: 'quantity', header: 'Quantity' }, { key: 'bills', header: 'Bills' },
          ], rows: productRows },
        ],
      };
    }
    const products = Geo.getMarketProducts(whs, { market, level, range: plan.range || undefined });
    const retailerRows = (plan.limit ? ledgers.rows.slice(0, plan.limit) : ledgers.rows).map((r) => ({
      retailer: r.retailer, city: r.city, district: r.district, salesman: r.salesman,
      totalSales: r.totalSales, avatarSales: r.avatarSales, wholesaleSales: r.wholesaleSales,
      avatarProductCount: r.avatarProducts, wholesaleProductCount: r.wholesaleProducts, lastSaleDate: fmtYmd(r.lastSaleDate),
    }));
    const productRows = (plan.limit ? products.rows.slice(0, plan.limit) : products.rows).map((r) => ({
      product: r.product, stockGroupPath: r.stockGroupPath, avatar: r.isAvatar ? 'Yes' : 'No',
      sales: r.sales, quantity: r.quantity, retailerCount: r.retailerCount, lastSaleDate: fmtYmd(r.lastSaleDate),
    }));
    if (retailerRows.length === 0 && productRows.length === 0) {
      return { ok: false, error: `No real sales found for "${market}" in ${firmLabel(firm)}${plan.range ? ` for ${periodLabel}` : ''}.` };
    }
    return {
      ok: true, title: `${market} — Retailer & Product Report`, subtitle: `${periodLabel} · ${firmLabel(firm)}`,
      sheets: [
        { name: 'Retailers', columns: [
          { key: 'retailer', header: 'Retailer', width: 34 }, { key: 'city', header: 'City', width: 16 }, { key: 'district', header: 'District', width: 16 },
          { key: 'salesman', header: 'Salesman', width: 18 }, { key: 'totalSales', header: 'Total Sales', money: true },
          { key: 'avatarSales', header: 'Avatar Sales', money: true }, { key: 'wholesaleSales', header: 'Wholesale Sales', money: true },
          { key: 'avatarProductCount', header: 'Avatar Products' }, { key: 'wholesaleProductCount', header: 'Wholesale Products' },
          { key: 'lastSaleDate', header: 'Last Sale' },
        ], rows: retailerRows },
        { name: 'Products Sold', columns: [
          { key: 'product', header: 'Product', width: 34 }, { key: 'stockGroupPath', header: 'Stock Group', width: 24 }, { key: 'avatar', header: 'Avatar?', width: 10 },
          { key: 'sales', header: 'Sales', money: true }, { key: 'quantity', header: 'Quantity' }, { key: 'retailerCount', header: 'Retailers Buying' }, { key: 'lastSaleDate', header: 'Last Sale' },
        ], rows: productRows },
      ],
    };
  }

  const gr = groupedReport(whs, { classes: plan.metric.classes, skipParty: ownFirmTest(), groupBy: plan.dim.dim, range: plan.range || undefined, filters: brandFilter ? [brandFilter] : [] });
  const rows = (plan.limit ? gr.rows.slice(0, plan.limit) : gr.rows).map((r) => ({
    name: r.name, amount: r.amount, qty: r.qty, voucherCount: r.voucherCount, contribution: r.contribution,
  }));
  if (rows.length === 0) {
    return { ok: false, error: `No ${plan.metric.label.toLowerCase()} data found for ${firmLabel(firm)}${plan.range ? ` for ${periodLabel}` : ''}.` };
  }
  return {
    ok: true, title: `${brandLabel ? `${brandLabel} — ` : ''}${plan.dim.label}-wise ${plan.metric.label} Report`, subtitle: `${periodLabel} · ${firmLabel(firm)}`,
    sheets: [{ name: plan.dim.label.slice(0, 31), columns: [
      { key: 'name', header: plan.dim.label, width: 32 }, { key: 'amount', header: `${plan.metric.label} (₹)`, money: true },
      { key: 'qty', header: 'Quantity' }, { key: 'voucherCount', header: 'Vouchers' }, { key: 'contribution', header: '% of Total' },
    ], rows }],
  };
}

export function buildReportWorkbookSync({ firm, question, range, author, companies }) {
  const data = buildReportData({ firm, question, range, companies });
  if (!data.ok) return data;
  const wb = new ExcelJS.Workbook();
  wb.creator = brandText('Avatar Sales OS — AI Command Centre');
  wb.created = new Date();
  for (const sheet of data.sheets) {
    const ws = wb.addWorksheet(sheet.name);
    ws.columns = sheet.columns.map((c) => ({ header: c.header, key: c.key, width: c.width || Math.max(14, c.header.length + 2) }));
    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, name: 'Arial' };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8ECFB' } };
    for (const r of sheet.rows) ws.addRow(r);
    for (const c of sheet.columns) {
      const col = ws.getColumn(c.key);
      col.font = { name: 'Arial' };
      if (c.money) col.numFmt = '₹#,##0.00;(₹#,##0.00);"—"';
      else if (c.key === 'contribution') col.numFmt = '0.0"%"';
    }
  }
  const filename = `${data.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80)}.xlsx`;
  logReport(firm, question, data.title, author);
  return { ok: true, wb, filename, title: data.title, subtitle: data.subtitle };
}

export async function buildReportWorkbook({ firm, question, range, author, companies }) {
  const result = buildReportWorkbookSync({ firm, question, range, author, companies });
  if (!result.ok) return result;
  const { wb, ...rest } = result;
  const buffer = await wb.xlsx.writeBuffer();
  return { ...rest, buffer };
}
