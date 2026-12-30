import * as ProductStrategy from '../../../server/lib/productStrategy.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';

const READ = new Set(['/api/product-strategy/report', '/api/product-strategy/retailer-depth', '/api/product-strategy/salesman-execution', '/api/product-strategy/settings', '/api/product-strategy/audit-log']);
export const isProductStrategyReadPath = (pathname) => READ.has(pathname);
export const isProductStrategyWritePath = (pathname) => pathname === '/api/product-strategy/settings' || /^\/api\/product-strategy\/override\/[^/]+$/.test(pathname);

export function queryProductStrategyRead({ database, warehouse, url, actor }) {
  if (!isProductStrategyReadPath(url.pathname)) return undefined;
  const firm = String(url.searchParams.get('firm') || '').trim();
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageProductIntelligence')) throw new Error('Not permitted');
    if (url.pathname === '/api/product-strategy/report') return withScopedWarehouse(warehouse, () => ProductStrategy.getProductStrategyReport({ firm }));
    if (url.pathname === '/api/product-strategy/retailer-depth') return withScopedWarehouse(warehouse, () => ({ rows: ProductStrategy.getRetailerDepthImpact({ firm }) }));
    if (url.pathname === '/api/product-strategy/salesman-execution') return { rows: ProductStrategy.getSalesmanExecution({ firm, from: url.searchParams.get('from') || undefined, to: url.searchParams.get('to') || undefined }) };
    if (url.pathname === '/api/product-strategy/settings') return ProductStrategy.getSettings();
    return { rows: ProductStrategy.listAudit(url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined) };
  });
}

export function queryProductStrategyWrite({ database, pathname, body, actor }) {
  if (!isProductStrategyWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageProductIntelligence')) throw new Error('Not permitted');
    const legacy = resolveLegacyActor(actor);
    if (pathname === '/api/product-strategy/settings') return ProductStrategy.saveSettings(body, legacy?.name);
    const itemKey = decodeURIComponent(pathname.split('/').at(-1));
    return ProductStrategy.setOverride(itemKey, { ...body, author: legacy?.name });
  });
}
