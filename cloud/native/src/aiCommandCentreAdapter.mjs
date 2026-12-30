import * as AiCommand from '../../../server/lib/aiCommandCentreCore.mjs';
import * as AiInsights from '../../../server/lib/aiStrategyInsights.mjs';
import { buildReportWorkbookSync } from '../../../server/lib/aiReportBuilder.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability } from './legacyPermissionBridge.mjs';

const READ_PATHS = new Set(['/api/ai-command-centre/questions', '/api/ai-command-centre/guided-queries', '/api/ai-command-centre/log', '/api/ai-command-centre/insights']);
export const isAiCommandCentreReadPath = (pathname) => READ_PATHS.has(pathname);

export function queryAiCommandCentreRead({ database, warehouse, url, actor }) {
  if (!isAiCommandCentreReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'useAiCommandCentre')) throw new Error('Not permitted');
    if (url.pathname === '/api/ai-command-centre/questions') return { questions: AiCommand.SUPPORTED_QUESTIONS };
    if (url.pathname === '/api/ai-command-centre/guided-queries') return { queries: AiCommand.GUIDED_QUERIES };
    if (url.pathname === '/api/ai-command-centre/log') {
      const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined;
      return { rows: AiCommand.listLog(limit) };
    }
    const firm = String(url.searchParams.get('firm') || '').trim();
    if (firm === '__combined__') throw new Error('A single real firm is required (Combined is not yet supported for this route).');
    const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined;
    return withScopedWarehouse(warehouse, () => AiInsights.getTopInsights({ firm: firm || undefined, limit }));
  });
}

export const isAiCommandCentreReportPath = (pathname) => pathname === '/api/ai-command-centre/report';
export function queryAiCommandCentreReportSync({ database, warehouse, body, actor }) {
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'useAiCommandCentre')) throw new Error('Not permitted');
    return buildReportWorkbookSync({ firm: body?.firm, question: body?.question, author: actor?.name || actor?.email });
  }));
}

function businessSnapshot(firm, range) {
  const ctx = { firm, range };
  const want = [
    ['Overall sales', AiCommand.firmPerformance], ['Top retailers', AiCommand.topRetailersFirm],
    ['Top products', AiCommand.topProductsFirm], ['Outstanding dues', AiCommand.topOutstanding],
    ['Targets', AiCommand.targetProgress], ['Collections', AiCommand.collectionSummary],
  ];
  const out = [];
  for (const [label, fn] of want) {
    try { const r = fn('', ctx); if (r && r.insight) out.push({ label, result: { insight: r.insight, supportingData: (r.supportingData || []).slice(0, 10), suggestedAction: r.suggestedAction || null } }); } catch {  }
  }
  return out;
}

export function queryAiCommandCentreAskDeterministicSync({ database, warehouse, body, actor }) {
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'useAiCommandCentre')) throw new Error('Not permitted');
    const firm = String(body?.firm || '');
    const q = String(body?.question || '').trim();
    const author = body?.author;
    if (!q) return { ok: false, error: 'question required' };
    let det = AiCommand.routeDeterministic(q, firm);
    const prevQ = String(body?.prev || '').trim();
    const histArr = Array.isArray(body?.history) ? body.history : [];
    let contextUsed = false;
    let mergedWith = '';
    const priorFromHistory = [...histArr].reverse().map((h) => h && h.q).filter(Boolean);
    const priors = priorFromHistory.includes(prevQ) || !prevQ ? priorFromHistory : [...priorFromHistory, prevQ];
    const startingId = det.matched;
    const startedResolved = !!det.result;
    for (const cand of AiCommand.mergeCandidates({ q, priorQuestions: priors, bareMatchedId: det.matched })) {
      const retry = AiCommand.routeDeterministic(`${q} — ${cand}`, firm);
      const acceptable = startedResolved ? (!!retry.result && retry.matched !== startingId) : (retry.result || retry.failure);
      if (acceptable) { det = retry; contextUsed = true; mergedWith = cand; break; }
    }
    if (det.failure) {
      console.error(`[ai-command-centre] intent "${det.failure.intent}" failed for question ${JSON.stringify(q)}: ${det.failure.error}`);
      AiCommand.logAsk(firm, q, det.matched, 'Error', author);
      return { ok: true, final: true, response: AiCommand.reportFailure(det.failure) };
    }
    if (det.result) {
      AiCommand.logAsk(firm, q, det.matched, det.result.confidence, author);
      const range = AiCommand.extractPeriod(contextUsed ? `${q} — ${mergedWith}` : q);
      if (!AiCommand.shouldNarrate(det.result)) return { ok: true, final: true, response: { ok: true, matchedIntent: det.matched, contextUsed, ...det.result } };
      return { ok: true, final: false, matchedIntent: det.matched, contextUsed, result: det.result, question: q, range, periodLabel: AiCommand.periodLabel(range) };
    }
    AiCommand.logAsk(firm, q, null, 'None', author);
    return { ok: true, final: false, mode: 'snapshot', question: q, snapshot: businessSnapshot(firm, AiCommand.extractPeriod(q)), fallback: AiCommand.notSure() };
  }));
}

export function queryAiCommandCentreExplainDeterministicSync({ database, warehouse, body, actor }) {
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'useAiCommandCentre')) throw new Error('Not permitted');
    const firm = String(body?.firm || '');
    const id = String(body?.id || '');
    const author = body?.author;
    const h = AiCommand.getIntentHandlers().find((x) => x.id === id);
    if (!h) return { ok: false, error: `Unknown insight: ${id}` };
    let result = null;
    try { result = h.handler('', { firm }); } catch (e) { return { ok: false, error: `Could not re-run this insight: ${(e && e.message) || e}` }; }
    if (!result || !result.insight) return { ok: false, error: 'No current data for this insight.' };
    const question = `Explain in more depth what is driving this and what I should do about it: ${result.insight}`;
    AiCommand.logAsk(firm, `[explain] ${h.label}`, id, result.confidence, author);
    return { ok: true, id, category: h.category, label: h.label, result, question };
  }));
}
