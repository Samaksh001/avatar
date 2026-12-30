import * as Scheme from '../../../server/lib/scheme.mjs';
import * as SchemeStore from '../../../server/lib/schemeStore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability, actorHasRole, resolveLegacyActor } from './legacyPermissionBridge.mjs';
import { encodeShardId, decodeShardId } from './shardIdCodec.mjs';
const PATHS = new Set(['/api/schemes/overview','/api/schemes','/api/schemes/retailer-items','/api/schemes/notices']);
export function isSchemeReadPath(pathname) { return PATHS.has(pathname) || pathname === '/api/schemes/audit-log' || /^\/api\/schemes\/\d+\/(progress|reports|items)$/.test(pathname) || /^\/api\/schemes\/\d+$/.test(pathname) || /^\/api\/schemes\/notices\/\d+\/acks$/.test(pathname); }
export const isSchemeWritePath = (pathname) => pathname === '/api/schemes' || /^\/api\/schemes\/\d+(?:\/sync)?$/.test(pathname) || /^\/api\/schemes\/items\/\d+\/(accountant-verify|salesman-verify|return|reject)$/.test(pathname) || /^\/api\/schemes\/notices\/\d+\/(ack|delete)$/.test(pathname);
export function querySchemeRead({ database, warehouse, url, actor, shardId }) {
  if (!isSchemeReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (url.pathname === '/api/schemes/audit-log') { if (!actorHasCapability(actor, 'viewAuditLogs')) throw new Error('Not permitted'); return { rows: SchemeStore.listAudit(url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined) }; }
    if (url.pathname === '/api/schemes/notices') {
      const rows = SchemeStore.listNotices({ firm: url.searchParams.get('firm') || undefined, userName: resolveLegacyActor(actor)?.name });
      if (shardId) for (const row of rows) if (row?.id != null) row.id = encodeShardId(shardId, row.id);
      return { rows };
    }
    const acksMatch = url.pathname.match(/^\/api\/schemes\/notices\/(\d+)\/acks$/);
    if (acksMatch) { if (!actorHasCapability(actor, 'createSchemes')) throw new Error('Not permitted'); const decoded = decodeShardId(acksMatch[1]); return { rows: decoded ? SchemeStore.listAcks(decoded.localId) : [] }; }
    const firm = String(url.searchParams.get('firm') || '').trim(); if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
    if (url.pathname === '/api/schemes/overview') return withScopedWarehouse(warehouse, () => Scheme.getSchemeOverview({ firm }));
    if (url.pathname === '/api/schemes') return { rows: SchemeStore.listSchemes({ firm, status: url.searchParams.get('status') }) };
    if (url.pathname === '/api/schemes/retailer-items') return Scheme.getRetailerSchemeHistory({ firm, retailer: url.searchParams.get('retailer') });
    const match = url.pathname.match(/^\/api\/schemes\/(\d+)(?:\/(progress|reports|items))?$/); const id = Number(match[1]);
    if (!match[2]) return { ok: true, scheme: SchemeStore.getScheme(id) };
    if (match[2] === 'progress') return withScopedWarehouse(warehouse, () => Scheme.getSchemeProgress(id));
    if (match[2] === 'reports') return withScopedWarehouse(warehouse, () => Scheme.getSchemeReports(id));
    return { items: SchemeStore.listSchemeItems({ schemeId: id, salesman: url.searchParams.get('salesman'), status: url.searchParams.get('status') }) };
  });
}
export function querySchemeWrite({ database, warehouse, pathname, body, actor }) {
  if (!isSchemeWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const legacy = resolveLegacyActor(actor);
    const author = legacy?.name || String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
    const itemMatch = pathname.match(/^\/api\/schemes\/items\/(\d+)\/(accountant-verify|salesman-verify|return|reject)$/);
    if (itemMatch) {
      const id = Number(itemMatch[1]); const action = itemMatch[2];
      if (action === 'accountant-verify') { if (!actorHasRole(actor, ['Accountant'])) throw new Error('Not permitted'); return Scheme.accountantVerify(id, { ...body, author }); }
      if (action === 'salesman-verify') { if (!actorHasRole(actor, ['Salesman', 'Senior Salesman'])) throw new Error('Not permitted'); return Scheme.salesmanVerify(id, { ...body, author }); }
      if (action === 'return') { if (!actorHasCapability(actor, 'manageDispatch')) throw new Error('Not permitted'); return Scheme.markReturned(id, { reason: body?.reason, author }); }
      if (!actorHasCapability(actor, 'approveOrders')) throw new Error('Not permitted'); return Scheme.markRejected(id, { reason: body?.reason, author });
    }
    const ackMatch = pathname.match(/^\/api\/schemes\/notices\/(\d+)\/ack$/);
    if (ackMatch) { const decoded = decodeShardId(ackMatch[1]); if (!decoded) return { ok: false, error: 'Notice not found' }; return SchemeStore.acknowledgeNotice(decoded.localId, author, legacy?.role); }
    const deleteMatch = pathname.match(/^\/api\/schemes\/notices\/(\d+)\/delete$/);
    if (deleteMatch) { if (!actorHasCapability(actor, 'createSchemes')) throw new Error('Not permitted'); const decoded = decodeShardId(deleteMatch[1]); if (!decoded) return { ok: false, error: 'Notice not found' }; const r = SchemeStore.deleteNotice(decoded.localId, author); return { ok: r.ok, filePath: r.filePath || null }; }
    if (!actorHasCapability(actor, 'createSchemes')) throw new Error('Not permitted');
    if (pathname === '/api/schemes') return SchemeStore.createScheme({ ...body, createdBy: author });
    const syncMatch = pathname.match(/^\/api\/schemes\/(\d+)\/sync$/);
    if (syncMatch) return withScopedWarehouse(warehouse, () => Scheme.syncSchemeItems(Number(syncMatch[1])));
    const idMatch = pathname.match(/^\/api\/schemes\/(\d+)$/);
    return SchemeStore.updateScheme(Number(idMatch[1]), body, author);
  });
}

export function createNoticeWithFile({ database, body, actor, file }) {
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'createSchemes')) throw new Error('Not permitted');
    const legacy = resolveLegacyActor(actor);
    const author = legacy?.name || String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
    return SchemeStore.createNotice({
      schemeId: body.schemeId ? Number(body.schemeId) : null,
      firm: body.firm || null,
      title: body.title,
      description: body.description || null,
      fileName: file?.filename || null,
      filePath: file?.key || null,
      fileMime: file?.mimeType || null,
      fileSize: file?.size || null,
      postedBy: author,
    });
  });
}

export function getNoticeForFileDownload({ database, id }) {
  return withScopedMetaDb(database, () => SchemeStore.getNotice(id));
}