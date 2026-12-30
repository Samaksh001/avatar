import * as UnifiedAudit from '../../../server/lib/unifiedAuditLog.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { actorHasCapability } from './legacyPermissionBridge.mjs';

const READ = new Set(['/api/audit/unified', '/api/audit/unified/sources']);
export const isAuditReadPath = (pathname) => READ.has(pathname);

export function queryAuditRead({ database, url, actor }) {
  if (!isAuditReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'viewAuditLogs')) throw new Error('Not permitted');
    if (url.pathname === '/api/audit/unified/sources') return { sources: UnifiedAudit.listSources() };
    return { rows: UnifiedAudit.listUnifiedAudit({ source: url.searchParams.get('source') || undefined, module: url.searchParams.get('module') || undefined, search: url.searchParams.get('search') || undefined, from: url.searchParams.get('from') || undefined, to: url.searchParams.get('to') || undefined, limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined }) };
  });
}
