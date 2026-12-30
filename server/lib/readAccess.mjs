import { seesNoMoney } from './dispatcherMoney.mjs';

export const FIELD_ROLES = new Set(['Salesman', 'Senior Salesman']);

export const NOT_OPEN = { status: 403, error: 'This report is not open to your login.' };
export const PICK_COMPANY = { status: 403, error: 'Pick a company first.' };

export function seesBooks(user, can) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  return !!(can && can('viewAllSalesmen'));
}

const REPORT_PAGES = ['/sales', '/receipt', '/purchase', '/payment', '/expenses', '/ledger-group', '/stock-group', '/stock-category', '/month-wise', '/firm-wise', '/voucher-register', '/compare', '/advanced-analytics'];

export const BOOKS_ROUTES = {
  '/dashboard': [],
  '/cashbank': ['/cash-bank'],
  '/daybook': ['/daybook'],
  '/voucher-types': ['/daybook', '/voucher-register'],
  '/pnl': [],
  '/balance-sheet': [],
  '/trial-balance': [],
  '/salesman-distribution/overview': ['/salesman-distribution'],
  '/salesman-distribution/node': ['/salesman-distribution'],
  '/item-movement': ['/item-movement'],
  '/inactive-items': ['/inactive-items'],
  '/purchase-orders': ['/purchase-orders'],
  '/hierarchy-diagnostics': ['/data-quality'],
};

export const SALES_ROUTES = {
  '/report': REPORT_PAGES,
  '/vouchers': REPORT_PAGES,
  '/comparative': ['/compare'],
  '/product-sales': [...REPORT_PAGES, '/product-intelligence'],
  '/outstanding': ['/outstanding/receivable'],
  '/outstanding/ageing': ['/outstanding/receivable'],
  '/top': ['/top'],
  '/inactive-customers': ['/inactive-customers'],
  '/inactive-customers/lost': ['/inactive-customers'],
  '/reconciliation': ['/reconciliation', '/account-confirmation'],
  '/ledger-statement': ['/ledger', '/retailer-360', '/account-confirmation'],
  '/ledgers': ['/ledger'],
};

const SUPPLIER_FACTS = { purchase: ['/purchase'], payment: ['/payment', '/expenses'], debitNote: ['/purchase'] };

const MODULES = [
  { prefix: '/product-intelligence/', cap: 'manageProductIntelligence', pages: ['/product-intelligence', '/product-strategy'] },
  { prefix: '/market-intelligence/', cap: 'manageProductIntelligence', pages: ['/market-intelligence'] },
  { prefix: '/geo-market/', cap: 'manageProductIntelligence', pages: ['/geo-market', '/geo-distribution'] },
  { prefix: '/geo-distribution/', cap: 'manageProductIntelligence', pages: ['/geo-distribution', '/geo-market'] },
  { prefix: '/pricing/', cap: 'managePricing', pages: ['/pricing'] },
  { prefix: '/advanced-analytics/', cap: null, pages: ['/advanced-analytics'] },
];

const NO_MONEY_READS = [
  { base: '/retailers', pages: ['/retailer-360'] }, 
  { base: '/home/needs-you', pages: ['/priority-queue'] },
  { base: '/sales-order-lines', pages: [] },
  { base: '/voucher', pages: ['/sales-orders', '/order-management', '/retailer-360'] }, 
];
const isUnder = (p, base) => p === base || p.startsWith(`${base}/`);
const MONEY_ONLY = /^\/retailers\/[^/]+\/(unpaid-bills|sell-these)$/;
export const FIELD_MODULE_READS = new Set([
  '/geo-market/overview', '/geo-market/map-data', '/geo-distribution/map-data',
  '/geo-distribution/my-area', '/geo-distribution/shops-to-visit', '/market-intelligence/gone-quiet',
]);

const FIRM_READ_EXACT = new Set([
  ...Object.keys(BOOKS_ROUTES), ...Object.keys(SALES_ROUTES),
  '/hierarchy/roots', '/hierarchy/children', '/stock', '/stock/item-prices', '/stock/by-code',
  '/filter-options', '/warehouse/godowns', '/data-quality', '/search/global',
  '/retailers', '/retailers/overview', '/credit-control/overview', '/credit-control/outstanding-risk', '/credit-control/reliability',
  '/home/needs-you', '/sales-order-lines',
]);

export function normalPath(path) {
  const parts = String(path || '/').split('?')[0].split('/').map((raw) => {
    let part = raw;
    try { part = decodeURIComponent(raw); } catch {  }
    return part.trim().toLowerCase().replace(/\//g, '%2f'); 
  });
  return `/${parts.filter(Boolean).join('/')}`;
}

function isRead(method, path) {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD') return true;
  return m === 'POST' && path === '/comparative';
}

const FIRM_READ_UNDER = ['/accounts/'];

export function isFirmRead(method, path) {
  const p = normalPath(path);
  if (!isRead(method, p)) return false;
  if (FIRM_READ_EXACT.has(p) || FIRM_READ_UNDER.some((b) => p.startsWith(b))) return true;
  return MODULES.some((m) => p.startsWith(m.prefix) && m.prefix !== '/pricing/');
}

export function readRefusal({ user, method, path, query = {}, body = {}, can, pageOpen }) {
  if (!user || user.role === 'Admin') return null;
  const p = normalPath(path);
  if (!isRead(method, p)) return null;
  const books = seesBooks(user, can);
  if (books) return null;
  const granted = (pages) => Array.isArray(pages) && pages.length > 0 && !!pageOpen && !!pageOpen(pages);
  const field = FIELD_ROLES.has(user.role);

  if (seesNoMoney(user)) {
    if (MONEY_ONLY.test(p)) return NOT_OPEN;
    const shut = NO_MONEY_READS.find((r) => isUnder(p, r.base));
    if (shut) return granted(shut.pages) ? null : NOT_OPEN;
  }
  if (p === '/outstanding' && String(query.type || '') === 'payable') return granted(['/outstanding/payable']) ? null : NOT_OPEN;
  if (Object.prototype.hasOwnProperty.call(BOOKS_ROUTES, p)) return granted(BOOKS_ROUTES[p]) ? null : NOT_OPEN;
  if (Object.prototype.hasOwnProperty.call(SALES_ROUTES, p)) {
    if (p === '/report' || p === '/vouchers' || p === '/comparative') {
      const fact = String((p === '/comparative' ? body?.fact : query.fact) || '');
      if (SUPPLIER_FACTS[fact]) return granted(SUPPLIER_FACTS[fact]) ? null : NOT_OPEN;
    }
    return field || granted(SALES_ROUTES[p]) ? null : NOT_OPEN;
  }
  const mod = MODULES.find((m) => p.startsWith(m.prefix));
  if (mod) {
    if (can && mod.cap && can(mod.cap)) return null;
    if (granted(mod.pages)) return null;
    if (field && FIELD_MODULE_READS.has(p)) return null;
    return NOT_OPEN;
  }
  return null;
}

/** Under /credit-control: every read, and every promise saved or changed, because the answer names what the shop owes. */
export function asksCreditRight(method, path) {
  const m = String(method || 'GET').toUpperCase();
  return m === 'GET' || m === 'HEAD' || isUnder(normalPath(path), '/promises');
}

export const OWN_SHOP_READS = new Set(['/retailers', '/search/global', '/outstanding', '/outstanding/ageing', '/credit-control/outstanding-risk']);

export function missingFirm({ user, method, path, query = {}, body = {}, viewsAllFirms, namedFirms = [] }) {
  if (!user || viewsAllFirms) return null;
  if (!isFirmRead(method, path)) return null;
  const p = normalPath(path);
  const asked = p === '/comparative' ? body?.firm : query?.firm;
  if (asked) return null;
  if (namedFirms.length === 1) return { fill: namedFirms[0] };
  const payables = p === '/outstanding' && String(query?.type || '') === 'payable';
  if (FIELD_ROLES.has(user.role) && OWN_SHOP_READS.has(p) && !payables) return { fill: '__combined__' };
  return PICK_COMPANY;
}


export function namesOnlyHierarchy(level) {
  if (!level || typeof level !== 'object') return level;
  const blank = (n) => ({ ...n, amount: 0, qty: 0, voucherCount: 0 });
  return {
    ...level,
    groups: Array.isArray(level.groups) ? level.groups.map(blank) : level.groups,
    leaves: Array.isArray(level.leaves) ? level.leaves.map(blank) : level.leaves,
  };
}

export function stockWithoutValue(out) {
  const { closingVal: _v, valueOnly: _o, ...total } = out?.total || {};
  return {
    ...out, valuesHidden: true,
    rows: (out?.rows || []).map(({ rate: _rate, closingVal: _val, valueOnly: _only, valueOnlyVal: _onlyVal, ...keep }) => keep),
    ...(out?.total ? { total } : {}),
  };
}

export function scopedMoneyRows(result, keepRows) {
  if (!keepRows || !result || !Array.isArray(result.rows)) return result;
  const rows = keepRows(result.rows);
  const amount = Math.round(rows.reduce((a, r) => a + (Number(r.amount) || 0), 0) * 100) / 100;
  return { ...result, rows, total: { ...(result.total || {}), amount, count: rows.length } };
}

export function syncTimesOnly(report) {
  const companies = (report?.companies || []).map((c) => ({
    company: c.company, lastSyncedAt: c.lastSyncedAt || null, lastCheckedAt: c.lastCheckedAt || null,
    coverageFailed: Array.isArray(c.coverageFailed) ? c.coverageFailed : [],
    freshness: { latestVoucherDate: c.freshness?.latestVoucherDate ?? null, balancesCoverTo: c.freshness?.balancesCoverTo ?? null },
    syncRun: { status: c.syncRun?.status ?? null },
    ...(c.retired ? { retired: true } : {}),
  }));
  return { companies, limited: true };
}
