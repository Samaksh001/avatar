import * as Assignment from '../../../server/lib/retailerAssignment.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability } from './legacyPermissionBridge.mjs';

const READ_PATHS = new Set(['/api/iam/retailer-assignments', '/api/iam/retailer-assignments/diagnostics']);
export function isRetailerAssignmentReadPath(pathname) { return READ_PATHS.has(pathname); }
const WRITE_PATHS = new Set(['/api/iam/retailer-assignments/assign', '/api/iam/retailer-assignments/bulk-assign', '/api/iam/retailer-assignments/refresh']);
export function isRetailerAssignmentWritePath(pathname) { return WRITE_PATHS.has(pathname); }

export function queryRetailerAssignmentRead({ database, warehouse, url, actor }) {
  const pathname = url.pathname;
  if (!isRetailerAssignmentReadPath(pathname)) return undefined;
  const firm = String(url.searchParams.get('firm') || '').trim();
  if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageUsers')) throw new Error('Not permitted');
    if (pathname === '/api/iam/retailer-assignments') {
      return Assignment.listAssignments({ firm, source: url.searchParams.get('source') || undefined, search: url.searchParams.get('search') || undefined });
    }
    return Assignment.getDiagnostics({ firm });
  }));
}

export function queryRetailerAssignmentWrite({ database, warehouse, pathname, body, actor }) {
  if (!isRetailerAssignmentWritePath(pathname)) return undefined;
  const author = String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
  return withScopedMetaDb(database, () => {
    if (pathname === '/api/iam/retailer-assignments/assign') {
      if (!actorHasCapability(actor, 'assignRetailers')) throw new Error('Not permitted');
      return Assignment.setManualAssignment({ ...body, author });
    }
    if (pathname === '/api/iam/retailer-assignments/bulk-assign') {
      if (!actorHasCapability(actor, 'assignRetailers')) throw new Error('Not permitted');
      return Assignment.bulkSetManualAssignment({ ...body, author });
    }
    if (!actorHasCapability(actor, 'manageUsers')) throw new Error('Not permitted');
    return withScopedWarehouse(warehouse, () => Assignment.refreshFromTally({ firm: body?.firm, author }));
  });
}
