import * as AiQueryPlan from '../../../server/lib/aiQueryPlanCore.mjs';
import { buildWorkbookSyncFromPlan } from '../../../server/lib/aiQueryPlan.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';

const READ_PATHS = new Set(['/api/ai-command-centre/plan-registries', '/api/ai-command-centre/history']);
export const isAiQueryPlanReadPath = (pathname) => READ_PATHS.has(pathname);
const WRITE_PATHS = new Set(['/api/ai-command-centre/interpret', '/api/ai-command-centre/plan-preview']);
export const isAiQueryPlanWritePath = (pathname) => WRITE_PATHS.has(pathname) || /^\/api\/ai-command-centre\/history\/\d+\/rerun$/.test(pathname);

function requireFirm(value) {
  const firm = String(value || '').trim();
  if (!firm || firm === '__combined__') throw new Error('A single real firm is required (Combined is not yet supported for this route).');
  return firm;
}

export function queryAiQueryPlanRead({ database, url, actor }) {
  if (!isAiQueryPlanReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'useAiCommandCentre')) throw new Error('Not permitted');
    if (url.pathname === '/api/ai-command-centre/plan-registries') {
      return { measures: AiQueryPlan.MEASURES.map((m) => ({ id: m.id, label: m.label })), dimensions: AiQueryPlan.DIMENSIONS.map((d) => ({ id: d.id, label: d.label })) };
    }
    requireFirm(url.searchParams.get('firm'));
    const legacy = resolveLegacyActor(actor);
    return { rows: AiQueryPlan.listHistory({ userId: legacy?.id, isAdmin: legacy?.role === 'Admin', limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined }) };
  });
}

export function queryAiQueryPlanWrite({ database, warehouse, pathname, body, actor }) {
  if (!isAiQueryPlanWritePath(pathname)) return undefined;
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'useAiCommandCentre')) throw new Error('Not permitted');
    const legacy = resolveLegacyActor(actor);
    const user = legacy || { id: null, name: actor?.name || actor?.email || 'cloud-user', role: null };
    if (pathname === '/api/ai-command-centre/interpret') {
      const firm = requireFirm(body?.firm);
      const plan = AiQueryPlan.interpretQuery(body?.question, { firm, range: body?.range });
      AiQueryPlan.auditEvent({ user, action: 'interpreted', plan });
      return plan;
    }
    if (pathname === '/api/ai-command-centre/plan-preview') {
      const plan = body?.plan;
      if (!plan) return { ok: false, error: 'A structured plan is required.' };
      requireFirm(plan.firm);
      const r = AiQueryPlan.previewQuery(plan, { user });
      AiQueryPlan.auditEvent({ user, action: r.ok ? 'previewed' : (r.denied ? 'permission_denied' : 'preview_failed'), plan, rowCount: r.rowCount, error: r.ok ? undefined : r.error });
      return r;
    }
    const rerunMatch = pathname.match(/^\/api\/ai-command-centre\/history\/(\d+)\/rerun$/);
    const entry = AiQueryPlan.getHistoryEntry(Number(rerunMatch[1]));
    if (!entry) return { ok: false, error: 'History entry not found.' };
    if (legacy?.role !== 'Admin' && entry.user_id !== legacy?.id) return { ok: false, error: 'You can only rerun your own past queries.' };
    const r = AiQueryPlan.previewQuery(entry.final_plan, { user });
    AiQueryPlan.auditEvent({ user, action: r.ok ? 'rerun' : (r.denied ? 'permission_denied' : 'rerun_failed'), plan: entry.final_plan, rowCount: r.rowCount, error: r.ok ? undefined : r.error });
    return r;
  }));
}

export const isAiQueryPlanReportPath = (pathname) => pathname === '/api/ai-command-centre/plan-report';
export function queryAiQueryPlanReportSync({ database, warehouse, body, actor }) {
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'useAiCommandCentre')) throw new Error('Not permitted');
    const legacy = resolveLegacyActor(actor);
    const user = legacy || { id: null, name: actor?.name || actor?.email || 'cloud-user', role: null };
    const originalPlan = body?.originalPlan || body?.plan;
    const finalPlan = body?.plan;
    if (!finalPlan) return { ok: false, error: 'A structured plan is required.', status: 422 };
    requireFirm(finalPlan.firm);
    const startedAt = Date.now();
    const r = buildWorkbookSyncFromPlan(finalPlan, { user });
    const executionMs = Date.now() - startedAt;
    if (!r.ok) {
      AiQueryPlan.auditEvent({ user, action: r.denied ? 'permission_denied' : 'export_failed', plan: finalPlan, error: r.error });
      AiQueryPlan.recordHistory({ userId: user.id, userName: user.name, question: finalPlan.question, originalPlan, finalPlan, firm: finalPlan.firm, status: r.denied ? 'denied' : 'failed', error: r.error, executionMs });
      return { ok: false, error: r.error, status: r.denied ? 403 : 422 };
    }
    AiQueryPlan.auditEvent({ user, action: 'exported', plan: finalPlan, rowCount: r.rowCount });
    AiQueryPlan.recordHistory({ userId: user.id, userName: user.name, question: finalPlan.question, originalPlan, finalPlan, firm: finalPlan.firm, rowCount: r.rowCount, status: 'success', exportFilename: r.filename, executionMs });
    return r;
  }));
}
