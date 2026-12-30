import { periodBooks, resolveWarehouses } from './warehouseRuntime.mjs';
import { groupedReport } from './reports.mjs';
import { SALES_CLASSES } from './salesValue.mjs';
import { ownFirmTest } from './ownParties.mjs';
import * as Geo from './geoMarket/engine.mjs';
import { extractMarket, extractPeriod, pickRetailerFromQuestion, pickNameLoose, withoutOwnCompanyName } from './aiCommandCentreCore.mjs';
import * as Analyst from './aiAnalyst.mjs';
import { chooseCompanyForQuestion, companyNote } from './aiCompanyMention.mjs';
import { listRetailers } from './retailer360.mjs';
import { normName, round2 } from './util.mjs';
import { visibleSalesmanUserIds, canViewFirm } from './permissions.mjs';
import { filterRowsBySalesmanScope, salesmanProfileIndex } from './retailerAssignment.mjs';
import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import * as Iam from './iamDirectory.mjs';

export const MEASURES = [
  { id: 'net_sales', label: 'Net Sales (after returns)', classes: ['SALES', 'CREDIT_NOTE'], re: /\bnet\s+sales\b/i },
  { id: 'purchase', label: 'Purchases', classes: ['PURCHASE'], re: /\b(purchases?|bought|buying)\b/i },
  { id: 'collection', label: 'Collection', classes: ['RECEIPT'], re: /\b(collections?|receipts?|received)\b/i },
  { id: 'payment', label: 'Payments', classes: ['PAYMENT'], re: /\b(payments?|paid)\b/i },
  { id: 'returns', label: 'Returns / Credit Notes', classes: ['CREDIT_NOTE'], re: /\b(returns?|credit\s*notes?)\b/i },
  { id: 'sales', label: 'Sales', classes: SALES_CLASSES, re: /\b(sales?|sold|selling)\b/i },
];
export const DIMENSIONS = [
  { id: 'retailer', label: 'Retailer', field: 'ledger', re: /\bretailer[-\s]?wise|party[-\s]?wise|customer[-\s]?wise|ledger[-\s]?wise\b/i },
  { id: 'salesman', label: 'Salesman', field: 'salesmen', re: /\bsales\s*person[-\s]?wise|salesman[-\s]?wise|salespeople[-\s]?wise\b/i },
  { id: 'brand', label: 'Brand', field: 'directStockGroup', re: /\bbrand[-\s]?wise\b/i },
  { id: 'product', label: 'Product', field: 'stockItem', re: /\bproduct[-\s]?wise|item[-\s]?wise|products?\s+sold\b/i },
  { id: 'stock_group', label: 'Stock Group', field: 'stockGroup', re: /\bstock\s*group[-\s]?wise|category[-\s]?wise\b/i },
  { id: 'month', label: 'Month', field: 'month', re: /\bmonth[-\s]?wise|monthly\b/i },
  { id: 'firm', label: 'Firm', field: 'firm', re: /\bfirm[-\s]?wise|company[-\s]?wise\b/i },
  { id: 'voucher_type', label: 'Voucher Type', field: 'voucherType', re: /\bvoucher\s*type[-\s]?wise\b/i },
];
const DIM_BY_ID = new Map(DIMENSIONS.map((d) => [d.id, d]));
const MEASURE_BY_ID = new Map(MEASURES.map((m) => [m.id, m]));
export const SORT_OPTIONS = ['amount_desc', 'amount_asc', 'name_asc'];
export const PREVIEW_ROW_LIMIT = 25;
export const MAX_EXPORT_ROWS = Number.MAX_SAFE_INTEGER;
export const EXECUTION_TIMEOUT_MS = 15000;

const SUPERLATIVE_RE = /\b(best|worst|top|highest|lowest|most|least)\b/i;
const EXPLICIT_MEASURE_HINT_RE = /\b(sales?|sold|selling|purchases?|bought|buying|collections?|receipts?|received|payments?|paid|returns?|credit\s*notes?|revenue|outstanding|stock|quantity|qty)\b/i;
const VAGUE_PERFORMANCE_RE = /\bperformance\b/i;
const VAGUE_PERIOD_RE = /\blast\s+period\b/i;
export function findAmbiguities(question) {
  const q = String(question || '');
  const issues = [];
  if (SUPERLATIVE_RE.test(q) && !EXPLICIT_MEASURE_HINT_RE.test(q)) {
    issues.push({
      term: (q.match(SUPERLATIVE_RE) || [])[0],
      reason: `"${(q.match(SUPERLATIVE_RE) || [])[0]}" needs an explicit measure to mean something specific (sales, collection, outstanding, quantity, etc.) — please say what it should be measured by.`,
    });
  }
  if (VAGUE_PERFORMANCE_RE.test(q) && !EXPLICIT_MEASURE_HINT_RE.test(q)) {
    issues.push({ term: 'performance', reason: '"Performance" could mean sales, collection, growth, or something else — please specify the measure.' });
  }
  if (VAGUE_PERIOD_RE.test(q)) {
    issues.push({ term: 'last period', reason: 'Please specify an exact period (e.g. "last month", "this quarter", explicit dates) — "last period" alone does not say what period type you mean.' });
  }
  return issues;
}

function detectMeasure(q) {
  for (const m of MEASURES) if (m.re.test(q)) return m;
  return MEASURE_BY_ID.get('sales');
}
function detectDimensions(q) {
  const hits = DIMENSIONS.filter((d) => d.re.test(q));
  return hits.length ? hits.map((d) => d.id) : ['retailer'];
}
function detectLimit(q) {
  const m = String(q).match(/\btop\s+(\d{1,4})\b/i);
  return m ? Math.max(1, +m[1]) : null;
}
function detectSort(q) {
  if (/\b(lowest|least|worst|ascending)\b/i.test(q)) return 'amount_asc';
  return 'amount_desc';
}

export function interpretQuery(question, { firm: selectedFirm, range: uiRange, companies } = {}) {
  const asked = String(question || '').trim();
  const pick = Array.isArray(companies) && companies.length
    ? chooseCompanyForQuestion(asked, { current: selectedFirm || '__combined__', companies })
    : { companyId: selectedFirm, named: null };
  const firm = pick.companyId || selectedFirm || '__combined__';
  const q = withoutOwnCompanyName(pick.named?.company ? pick.named.stripped : asked, firm);
  const ambiguousTerms = findAmbiguities(q);
  if (pick.needsChoice) ambiguousTerms.push({ term: pick.named.phrase, reason: `"${pick.named.phrase}" could be ${pick.named.ambiguous.map((c) => c.name).join(' or ')} -- pick the company at the top, or name it in full.` });
  const measure = detectMeasure(q);
  const dimensionIds = detectDimensions(q);
  const dateRange = uiRange || extractPeriod(q) || null;
  const limit = detectLimit(q);
  const sort = detectSort(q);

  let named = { brand: null, market: null, words: [] };
  try { named = Analyst.namedBrandAndMarket(q, { firm }); } catch {  }
  const rawMarket = named.market?.name || extractMarket(q);

  const whs = resolveWarehouses(firm);
  const salesmanNames = [...new Set(whs.flatMap((wh) => (wh.ledgersArr || []).filter((l) => l.isCustomer).map((l) => l.salesmen).filter(Boolean)))];
  const STRUCTURAL_WORD_RE = /\b(sales?|sold|selling|purchases?|bought|buying|collections?|receipts?|received|payments?|paid|returns?|credit\s*notes?|show|wise|top|highest|lowest|salesman|salesmen|salespeople|retailer|retailers|party|customer|ledger|product|products|item|items|brand|brands|stock|group|month|monthly|firm|company|voucher|type|city|district|excel|sheet|form|format|report|date|range)\b/gi;
  const takenRe = named.words.length ? new RegExp(`\\b(?:${named.words.map((w) => w.replace(/[^a-z0-9]/gi, '')).filter(Boolean).join('|')})\\b`, 'gi') : null;
  const qForEntityMatch = (takenRe ? q.replace(takenRe, ' ') : q).replace(STRUCTURAL_WORD_RE, ' ').replace(/\b\d[\d/.-]*\b/g, ' ');
  const namedSalesman = salesmanNames.length ? pickNameLoose(qForEntityMatch, salesmanNames) : null;
  const namedRetailer = pickRetailerFromQuestion(qForEntityMatch, listRetailers({ firm, limit: 5000 }).rows.map((r) => r.ledgerName));

  const filters = [];
  if (namedSalesman) filters.push({ field: 'salesmen', label: 'Salesman', values: [namedSalesman] });
  if (namedRetailer) filters.push({ field: 'ledger', label: 'Retailer', values: [namedRetailer] });
  if (named.brand) filters.push({ field: 'stockGroupAny', label: 'Brand', values: named.brand.names });

  return {
    ok: true,
    question: asked,
    measure: { id: measure.id, label: measure.label },
    dimensions: dimensionIds.map((id) => ({ id, label: DIM_BY_ID.get(id).label })),
    filters,
    firm,
    ...(pick.named?.company ? { companyNote: companyNote(pick.named, { switched: pick.switched }) } : {}),
    dateRange,
    geography: rawMarket ? { raw: rawMarket, level: /\bdistrict\b/i.test(q) ? 'district' : /\bcity\b/i.test(q) ? 'city' : (named.market?.level || 'city') } : null,
    sort,
    limit,
    outputFormat: 'table',
    ambiguousTerms,
    needsClarification: ambiguousTerms.length > 0,
  };
}

function visibleSalesmanGroupNames(user, whs) {
  const visibleIds = visibleSalesmanUserIds(user);
  if (visibleIds === null) return null;
  const idSet = new Set(visibleIds.map(Number));
  const byGroup = salesmanProfileIndex();
  const names = new Set();
  for (const wh of whs) {
    for (const l of (wh.ledgersArr || [])) {
      if (!l.isCustomer || !l.salesmen) continue;
      const uid = byGroup.get(normName(l.salesmen));
      if (uid != null && idSet.has(Number(uid))) names.add(l.salesmen);
    }
  }
  return [...names];
}

export function enforceScopePermissions(plan, user) {
  if (!canViewFirm(user, plan.firm)) {
    return { ok: false, denied: true, error: `You do not have access to firm "${plan.firm}".` };
  }
  const visibleIds = visibleSalesmanUserIds(user);
  if (visibleIds === null) return { ok: true, plan, scopeFilter: null };

  const named = plan.filters.find((f) => f.field === 'salesmen');
  if (named) {
    const byGroup = salesmanProfileIndex();
    const uid = byGroup.get(normName(named.values[0]));
    if (uid == null || !visibleIds.includes(Number(uid))) {
      return { ok: false, denied: true, error: `You do not have permission to view "${named.values[0]}"'s data.` };
    }
  }
  const namedRetailer = plan.filters.find((f) => f.field === 'ledger');
  if (namedRetailer) {
    const rows = listRetailers({ firm: plan.firm, search: namedRetailer.values[0], limit: 5 }).rows;
    const match = rows.find((r) => normName(r.ledgerName) === normName(namedRetailer.values[0]));
    if (match) {
      const byGroup = salesmanProfileIndex();
      const uid = match.salesman ? byGroup.get(normName(match.salesman)) : null;
      if (uid == null || !visibleIds.includes(Number(uid))) {
        return { ok: false, denied: true, error: `You do not have permission to view "${namedRetailer.values[0]}"'s data.` };
      }
    }
  }
  const whs = resolveWarehouses(plan.firm);
  const scopeFilter = (named || namedRetailer) ? null : { field: 'salesmen', values: visibleSalesmanGroupNames(user, whs) };
  return { ok: true, plan, scopeFilter, scopeNarrowed: !named && !namedRetailer };
}

function classesForMeasure(id) { return (MEASURE_BY_ID.get(id) || MEASURE_BY_ID.get('sales')).classes; }
function primaryDimField(plan) { return (DIM_BY_ID.get(plan.dimensions[0]?.id) || DIM_BY_ID.get('retailer')).field; }

function runGroupedPlan(plan, { rowLimit, scopeFilter }) {
  if (scopeFilter && scopeFilter.values.length === 0) {
    return { ok: true, dimensionLabel: DIM_BY_ID.get(plan.dimensions[0]?.id || 'retailer').label, rows: [], totalRows: 0, truncated: false, total: 0, warnings: [] };
  }
  const whs = periodBooks(plan.firm);
  const groupBy = primaryDimField(plan);
  const filters = (plan.filters || []).map((f) => ({ field: f.field, values: f.values }));
  if (scopeFilter) filters.push(scopeFilter);
  const classes = classesForMeasure(plan.measure.id);
  const gr = groupedReport(whs, { classes, skipParty: ownFirmTest(), groupBy, range: plan.dateRange || undefined, filters });
  let rows = gr.rows.map((r) => ({ name: r.name, amount: round2(r.amount), qty: round2(r.qty), voucherCount: r.vset ? r.vset.size : (r.voucherCount || 0) }));
  rows.sort((a, b) => (plan.sort === 'amount_asc' ? a.amount - b.amount : plan.sort === 'name_asc' ? String(a.name).localeCompare(String(b.name)) : b.amount - a.amount));
  const totalBeforeLimit = round2(rows.reduce((a, r) => a + r.amount, 0));
  const totalRows = rows.length;
  const cap = Math.min(rowLimit, plan.limit || rowLimit);
  const truncated = rows.length > cap;
  rows = rows.slice(0, cap);
  return { ok: true, dimensionLabel: DIM_BY_ID.get(plan.dimensions[0]?.id || 'retailer').label, rows, totalRows, truncated, total: totalBeforeLimit, warnings: gr.warnings || [] };
}

function resolveCanonicalMarket(whs, rawMarket, range, level) {
  const n = normName(rawMarket);
  const rows = (level === 'district' ? Geo.getDistrictIntelligence(whs, { range: range || undefined }) : Geo.getCityIntelligence(whs, { range: range || undefined })).rows;
  const exact = rows.find((r) => normName(r.market) === n);
  if (exact) return exact.market;
  const partial = rows.find((r) => normName(r.market).includes(n) || n.includes(normName(r.market)));
  return partial ? partial.market : null;
}
function runMarketPlan(plan, { rowLimit, scopeFilter }) {
  const whs = periodBooks(plan.firm);
  let level = plan.geography.level;
  let market = resolveCanonicalMarket(whs, plan.geography.raw, plan.dateRange, level);
  if (!market) {
    const altLevel = level === 'district' ? 'city' : 'district';
    const altMarket = resolveCanonicalMarket(whs, plan.geography.raw, plan.dateRange, altLevel);
    if (altMarket) { market = altMarket; level = altLevel; }
  }
  if (!market) return { ok: false, error: `Could not find a resolved market matching "${plan.geography.raw}" in this firm's data.` };
  const ledgers = Geo.getMarketLedgers(whs, { market, level, range: plan.dateRange || undefined });
  if ((plan.filters || []).length) {
    const inMarket = { field: 'ledger', label: 'Market', values: ledgers.rows.map((r) => r.retailer) };
    const grouped = runGroupedPlan({ ...plan, filters: [...plan.filters, inMarket] }, { rowLimit, scopeFilter });
    return grouped.ok ? { ...grouped, market, level, filtered: true } : grouped;
  }
  const products = Geo.getMarketProducts(whs, { market, level, range: plan.dateRange || undefined });
  const cap = Math.min(rowLimit, plan.limit || rowLimit);
  const retailerRows = ledgers.rows.map((r) => ({ name: r.retailer, amount: round2(r.totalSales), qty: null, city: r.city, salesman: r.salesman }));
  retailerRows.sort((a, b) => b.amount - a.amount);
  const productRows = products.rows.map((r) => ({ name: r.product, amount: round2(r.sales), qty: round2(r.quantity) }));
  productRows.sort((a, b) => b.amount - a.amount);
  return {
    ok: true, market, level, dimensionLabel: 'Retailer', secondaryLabel: 'Product',
    rows: retailerRows.slice(0, cap), totalRows: retailerRows.length, truncated: retailerRows.length > cap,
    secondaryRows: productRows.slice(0, cap), secondaryTotalRows: productRows.length,
    total: round2(retailerRows.reduce((a, r) => a + r.amount, 0)), warnings: [],
  };
}

function applyMarketSalesmanScope(result, user) {
  const visibleIds = visibleSalesmanUserIds(user);
  if (visibleIds === null) return result;
  result.rows = filterRowsBySalesmanScope(result.rows, visibleIds, (r) => r.salesman);
  return result;
}

function withTimeout(fn, ms) {
  const start = Date.now();
  const result = fn();
  if (Date.now() - start > ms) throw new Error('Query execution exceeded the safety time limit.');
  return result;
}

export function runPlan(plan, { user, rowLimit } = {}) {
  const scoped = enforceScopePermissions(plan, user);
  if (!scoped.ok) return scoped;
  let result;
  try {
    result = withTimeout(() => (plan.geography
      ? runMarketPlan(plan, { rowLimit, scopeFilter: scoped.scopeFilter })
      : runGroupedPlan(plan, { rowLimit, scopeFilter: scoped.scopeFilter })), EXECUTION_TIMEOUT_MS);
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
  if (!result.ok) return result;
  if (plan.geography && !result.filtered) result = applyMarketSalesmanScope(result, user);
  result.scopeNarrowed = !!scoped.scopeNarrowed;
  return result;
}

export function previewQuery(plan, { user } = {}) {
  const r = runPlan(plan, { user, rowLimit: PREVIEW_ROW_LIMIT });
  if (!r.ok) return r;
  return {
    ok: true, interpretation: plan, dataSource: plan.geography ? 'Geo Distribution Intelligence' : 'Grouped Report engine (reports.mjs)',
    freshness: 'Live — computed from the currently synced Tally data at request time.',
    rowCount: r.totalRows, previewRows: r.rows, secondaryPreviewRows: r.secondaryRows, total: r.total,
    truncated: r.truncated, scopeNarrowed: r.scopeNarrowed, warnings: r.warnings,
  };
}
export function executeQueryRows(plan, { user } = {}) {
  return runPlan(plan, { user, rowLimit: MAX_EXPORT_ROWS });
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_query_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT,
      question TEXT NOT NULL,
      original_plan_json TEXT NOT NULL,
      final_plan_json TEXT NOT NULL,
      firm TEXT,
      row_count INTEGER,
      status TEXT NOT NULL,
      error TEXT,
      export_filename TEXT,
      execution_ms INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_aiqh_user ON ai_query_history(user_id, created_at);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

export function recordHistory({ userId, userName, question, originalPlan, finalPlan, firm, rowCount, status, error, exportFilename, executionMs }) {
  db().prepare(`INSERT INTO ai_query_history (user_id, user_name, question, original_plan_json, final_plan_json, firm, row_count, status, error, export_filename, execution_ms, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    userId || null, userName || null, question || '', JSON.stringify(originalPlan || {}), JSON.stringify(finalPlan || {}),
    firm || null, rowCount != null ? rowCount : null, status, error || null, exportFilename || null, executionMs != null ? executionMs : null, new Date().toISOString());
  return db().prepare('SELECT last_insert_rowid() AS id').get().id;
}
export function listHistory({ userId, isAdmin, limit = 100 }) {
  const rows = isAdmin
    ? db().prepare('SELECT * FROM ai_query_history ORDER BY created_at DESC LIMIT ?').all(limit)
    : db().prepare('SELECT * FROM ai_query_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(userId, limit);
  return rows.map((r) => ({ ...r, original_plan: JSON.parse(r.original_plan_json || '{}'), final_plan: JSON.parse(r.final_plan_json || '{}') }));
}
export function getHistoryEntry(id) {
  const r = db().prepare('SELECT * FROM ai_query_history WHERE id = ?').get(id);
  if (!r) return null;
  return { ...r, original_plan: JSON.parse(r.original_plan_json || '{}'), final_plan: JSON.parse(r.final_plan_json || '{}') };
}

export function auditEvent({ user, action, plan, rowCount, error }) {
  try {
    Iam.audit({
      userId: user?.id, userName: user?.name, role: user?.role, firm: plan?.firm || null,
      module: 'AI Command Centre', action, entityType: 'ai_query',
      after: { question: plan?.question, measure: plan?.measure, dimensions: plan?.dimensions, filters: plan?.filters, firm: plan?.firm, dateRange: plan?.dateRange, geography: plan?.geography, rowCount },
      note: error || undefined,
    });
  } catch {  }
}
