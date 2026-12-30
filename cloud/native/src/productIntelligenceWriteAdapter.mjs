export const isProductIntelligenceCombinedPath = (pathname) =>
  pathname === '/api/product-intelligence/apply-all-rules'
  || pathname === '/api/product-intelligence/auto-classify'
  || /^\/api\/product-intelligence\/rules\/\d+\/(preview|apply)$/.test(pathname);
export function queryProductIntelligenceCombined({ database, warehouse, pathname, body }) {
  if (!isProductIntelligenceCombinedPath(pathname)) return undefined;
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (pathname === '/api/product-intelligence/apply-all-rules') return PI.piApplyAllRules();
    if (pathname === '/api/product-intelligence/auto-classify') return PI.piAutoClassify(body?.force === true);
    const match = pathname.match(/^\/api\/product-intelligence\/rules\/(\d+)\/(preview|apply)$/);
    return match[2] === 'preview' ? PI.piPreviewRule(Number(match[1])) : PI.piApplyRule(Number(match[1]));
  }));
}
export function applyBrandRulesToUnknown({ database, warehouse, ruleEntries }) {
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => PI.applyBrandRulesToUnknownItems(resolveWarehouses('__combined__'), new Map(ruleEntries))));
}
import * as PI from '../../../server/lib/productIntelligence.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { resolveWarehouses, withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';

const READ_PATHS = new Set(['/api/product-intelligence/rules', '/api/product-intelligence/status-history', '/api/product-intelligence/weekly-actions']);
export function isProductIntelligenceWriteReadPath(pathname) { return READ_PATHS.has(pathname); }

export function queryProductIntelligenceWriteRead({ database, warehouse, url }) {
  const pathname = url.pathname;
  if (!isProductIntelligenceWriteReadPath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (pathname === '/api/product-intelligence/rules') return PI.piGetRules();
    const firm = String(url.searchParams.get('firm') || '').trim();
    if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
    if (pathname === '/api/product-intelligence/weekly-actions') {
      return withScopedWarehouse(warehouse, () => PI.piWeeklyActions(firm, url.searchParams.get('from') || undefined, url.searchParams.get('to') || undefined));
    }
    return PI.piStatusHistory({
      productKey: url.searchParams.get('productKey') || undefined, firm: warehouse.firm,
      status: url.searchParams.get('status') || undefined,
      from: url.searchParams.get('from') || undefined, to: url.searchParams.get('to') || undefined,
      page: Number(url.searchParams.get('page')) || 1, limit: Number(url.searchParams.get('limit')) || 100,
    });
  });
}

export const isProductIntelligenceIdentityWritePath = (pathname) => pathname === '/api/product-intelligence/rules';
export const isProductIntelligenceWritePath = (pathname) =>
  isProductIntelligenceIdentityWritePath(pathname)
  || /^\/api\/product-intelligence\/products\/[^/]+\/update$/.test(pathname)
  || pathname === '/api/product-intelligence/bulk-update'
  || /^\/api\/product-intelligence\/manual-reviews\/[^/]+$/.test(pathname);

export function queryProductIntelligenceWrite({ database, warehouse, pathname, body }) {
  if (!isProductIntelligenceWritePath(pathname) || isProductIntelligenceIdentityWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const updateMatch = pathname.match(/^\/api\/product-intelligence\/products\/([^/]+)\/update$/);
    if (updateMatch) return PI.piUpdateProduct(updateMatch[1], body || {});
    if (pathname === '/api/product-intelligence/bulk-update') return withScopedWarehouse(warehouse, () => PI.piBulkUpdate(body || {}));
    const reviewMatch = pathname.match(/^\/api\/product-intelligence\/manual-reviews\/([^/]+)$/);
    if (reviewMatch) return PI.piSetManualReview(reviewMatch[1], body || {});
    return undefined;
  });
}
