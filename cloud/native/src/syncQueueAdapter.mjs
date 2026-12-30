import * as SyncQueue from '../../../server/lib/syncQueueCore.mjs';
import { cloudEngine as orderDraftEngine } from './orderDraftsAdapter.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';

const READ_PATHS = new Set(['/api/sync/queue', '/api/sync/reports']);
export const isSyncQueueReadPath = (pathname) => READ_PATHS.has(pathname);
export const isSyncQueueWritePath = (pathname) => pathname === '/api/sync/batch';

export function querySyncQueueRead({ database, url, actor }) {
  if (!isSyncQueueReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'viewAuditLogs')) throw new Error('Not permitted');
    const search = url.searchParams;
    if (url.pathname === '/api/sync/queue') return { rows: SyncQueue.listQueue({ firm: search.get('firm'), status: search.get('status'), entityType: search.get('entityType') }) };
    return SyncQueue.getReports({ firm: search.get('firm') });
  });
}

export function querySyncQueueWrite({ database, warehouse, body, actor }) {
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    const legacy = resolveLegacyActor(actor);
    const userName = legacy?.name || String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
    const role = legacy?.role;
    const userId = legacy?.id ?? null;
    return SyncQueue.syncBatch({ clientId: body?.clientId, items: body?.items, userId, userName, role, firm: body?.firm }, orderDraftEngine);
  }));
}
