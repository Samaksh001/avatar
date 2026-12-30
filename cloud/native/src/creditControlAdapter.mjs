import * as Credit from '../../../server/lib/creditControl.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { withScopedFirmDbs } from '../../../server/lib/sourceDbRuntime.mjs';
import { actorHasCapability, actorHasRole } from './legacyPermissionBridge.mjs';

const SALESMAN_OWN_ROWS = new Set(['/api/credit-control/outstanding-risk', '/api/credit-control/payment-holds', '/api/credit-control/promises']);
const PATHS = new Set(['/api/credit-control/overview','/api/credit-control/outstanding-risk','/api/credit-control/payment-holds','/api/credit-control/promises','/api/credit-control/reliability','/api/credit-control/settings','/api/credit-control/audit-log','/api/credit-control/collection-target']);
export function isCreditControlReadPath(pathname) { return PATHS.has(pathname); }
export function isCreditControlWritePath(pathname) { return pathname === '/api/credit-control/payment-holds' || pathname === '/api/credit-control/promises' || pathname === '/api/credit-control/settings' || pathname === '/api/credit-control/collection-target' || /^\/api\/credit-control\/(?:payment-holds|promises)\/\d+\/(?:release|status)$/.test(pathname); }
export function isCreditControlProcessingPath(pathname) { return pathname === '/api/credit-control/promises'; }
export function queryCreditControlRead({ database, warehouse, url, actor }) {
  if (!isCreditControlReadPath(url.pathname)) return undefined;
  const requested = String(url.searchParams.get('firm') || '').trim();
  if (!requested || requested === '__combined__') throw new Error('A single firm is required.');
  const firm = warehouse?.name || requested;
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageCreditControl') && !(SALESMAN_OWN_ROWS.has(url.pathname) && actorHasRole(actor, ['Salesman', 'Senior Salesman']))) throw new Error('Not permitted');
    if (url.pathname === '/api/credit-control/overview') return withScopedWarehouse(warehouse, () => withScopedFirmDbs([{ key: warehouse.key, firm: warehouse.name, db: database }], () => Credit.getOverview({ firm })));
    if (url.pathname === '/api/credit-control/outstanding-risk') return withScopedWarehouse(warehouse, () => withScopedFirmDbs([{ key: warehouse.key, firm: warehouse.name, db: database }], () => Credit.getOutstandingRisk({ firm })));
    if (url.pathname === '/api/credit-control/payment-holds') return Credit.getHolds({ firm, status: url.searchParams.get('status') });
    if (url.pathname === '/api/credit-control/promises') return withScopedWarehouse(warehouse, () => withScopedFirmDbs([{ key: warehouse.key, firm: warehouse.name, db: database }], () => { Credit.checkAndProcessPromises({ firm }); return Credit.getPromises({ firm, status: url.searchParams.get('status') }); }));
    if (url.pathname === '/api/credit-control/reliability') return Credit.getReliability({ firm });
    if (url.pathname === '/api/credit-control/settings') return Credit.getSettings();
    if (url.pathname === '/api/credit-control/collection-target') return { target: Credit.getCollectionTarget({ firm, yearMonth: url.searchParams.get('month') }) };
    return Credit.getAudit();
  });
}
export function queryCreditControlWrite({ database, warehouse, pathname, body, actor }) {
  if (!isCreditControlWritePath(pathname)) return undefined;
  const requested = String(body?.firm || '').trim(); if (!requested || requested === '__combined__') throw new Error('A single firm is required.');
  const firm = warehouse?.name || requested;
  const author = String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageCreditControl')) throw new Error('Not permitted');
    if (pathname === '/api/credit-control/payment-holds') return Credit.createHold({ ...body, firm, author });
    if (pathname === '/api/credit-control/promises') return Credit.createPromise({ ...body, firm, author });
    if (pathname === '/api/credit-control/settings') return Credit.saveSettings({ ...body, author });
    if (pathname === '/api/credit-control/collection-target') return Credit.setCollectionTarget({ firm, yearMonth: body?.month, targetAmount: body?.targetAmount, author });
    const match = pathname.match(/^\/api\/credit-control\/(payment-holds|promises)\/(\d+)\/(release|status)$/); const id = Number(match[2]); if (!Number.isInteger(id) || id < 1) throw new Error('Invalid credit-control identifier');
    if (match[1] === 'payment-holds') return match[3] === 'release' ? Credit.releaseHold(id, { ...body, firm, author }) : Credit.updateHold(id, { ...body, firm, author });
    return Credit.updatePromiseStatus(id, { ...body, firm, author });
  });
}
