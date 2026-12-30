export * from './aiCommandCentreCore.mjs';
import {
  PATTERNS, routeDeterministic, isFollowUp, mergeCandidates, reportFailure, logAsk, notSure, shouldNarrate,
  getIntentHandlers, periodLabel, extractPeriod,
  firmPerformance, topRetailersFirm, topProductsFirm, topOutstanding, targetProgress, collectionSummary,
} from './aiCommandCentreCore.mjs';
import * as Ollama from './ollamaAdapter.mjs';
import { chooseCompanyForQuestion, whichCompanyAnswer, withCompanyNote } from './aiCompanyMention.mjs';
import * as Synth from './aiAnswerSynthesizer.mjs';

async function narrate(result, { question, history, range }) {
  if (!shouldNarrate(result)) return result;
  try {
    const prose = await Synth.synthesizeAnswer({ question, result, history, range, periodLabel: periodLabel(range) });
    if (prose) return { ...result, insight: prose, factLine: result.insight, llmAssisted: true, synthesized: true };
  } catch (e) {
    console.warn(`[ai-command-centre] answer synthesis failed (keeping exact line): ${(e && e.message) || e}`);
  }
  return result;
}

function businessSnapshot(firm, range) {
  const ctx = { firm, range };
  const want = [
    ['Overall sales', firmPerformance], ['Top retailers', topRetailersFirm],
    ['Top products', topProductsFirm], ['Outstanding dues', topOutstanding],
    ['Targets', targetProgress], ['Collections', collectionSummary],
  ];
  const out = [];
  for (const [label, fn] of want) {
    try { const r = fn('', ctx); if (r && r.insight) out.push({ label, result: r }); } catch {  }
  }
  return out;
}

export async function askAsync({ firm, question, author, prev, history, companies } = {}) {
  const pick = Array.isArray(companies) && companies.length
    ? chooseCompanyForQuestion(String(question || ''), { current: firm, companies })
    : { companyId: firm, named: null };
  if (pick.needsChoice) return whichCompanyAnswer(pick.named);
  return withCompanyNote(await askInFirm({ firm: pick.companyId, question, author, prev, history }), pick);
}

async function askInFirm({ firm, question, author, prev, history } = {}) {
  const q = (question || '').trim();
  if (!q) return { ok: false, error: 'question required' };
  const blank = q.match(/<\s*([a-z ]{2,20})\s*>/i);
  if (blank) return { ok: true, matchedIntent: null, confidence: 'None', insight: `Type the ${blank[1].trim().toLowerCase()} name in place of ${blank[0]}, then ask again.`, supportingData: [], suggestedAction: null, dataSource: null };
  let det = routeDeterministic(q, firm);
  const prevQ = (prev || '').trim();
  const histArr = Array.isArray(history) ? history : [];
  let contextUsed = false;
  let mergedWith = ''; 
  const priorFromHistory = [...histArr].reverse().map((h) => h && h.q).filter(Boolean);
  const priors = priorFromHistory.includes(prevQ) || !prevQ ? priorFromHistory : [...priorFromHistory, prevQ];
  const startingId = det.matched;
  const startedResolved = !!det.result;
  for (const cand of mergeCandidates({ q, priorQuestions: priors, bareMatchedId: det.matched })) {
    if (det.unknown || !isFollowUp(q, cand, { firm })) continue;
    const retry = routeDeterministic(`${q} — ${cand}`, firm);
    const acceptable = startedResolved ? (!!retry.result && retry.matched !== startingId) : (retry.result || retry.failure);
    if (acceptable) { det = retry; contextUsed = true; mergedWith = cand; break; }
  }
  if (det.failure) {
    console.error(`[ai-command-centre] intent "${det.failure.intent}" failed for question ${JSON.stringify(q)}: ${det.failure.error}`);
    logAsk(firm, q, det.matched, 'Error', author);
    return reportFailure(det.failure);
  }
  const hist = Array.isArray(history) ? history : [];
  if (det.result) {
    logAsk(firm, q, det.matched, det.result.confidence, author);
    const narrated = await narrate(det.result, { question: q, history: hist, range: extractPeriod(contextUsed ? `${q} — ${mergedWith}` : q) });
    return { ok: true, matchedIntent: det.matched, contextUsed, ...narrated };
  }
  if (det.unknown) { logAsk(firm, q, null, 'None', author); return notSure(); }
  try {
    const llmId = await Ollama.classifyIntent(q, PATTERNS.map((p) => ({ id: p.id, label: p.label })));
    const p = llmId && PATTERNS.find((x) => x.id === llmId);
    if (p) {
      let result = null;
      try {
        result = p.handler(q, { firm, range: extractPeriod(q) });
      } catch (e) {
        console.error(`[ai-command-centre] llm-routed intent "${p.id}" failed for question ${JSON.stringify(q)}: ${(e && e.message) || e}`);
        logAsk(firm, q, p.id, 'Error', author);
        return reportFailure({ intent: p.id, label: p.label, error: String((e && e.message) || e) });
      }
      if (result) {
        logAsk(firm, q, p.id, result.confidence, author);
        const narrated = await narrate(result, { question: q, history: hist, range: extractPeriod(q) });
        return { ok: true, matchedIntent: p.id, llmAssisted: true, ...narrated };
      }
    }
    const snapshot = businessSnapshot(firm, extractPeriod(q));
    const freeform = await Synth.synthesizeFromSnapshot({ question: q, snapshot, history: hist });
    if (freeform && freeform.insight) {
      logAsk(firm, q, 'freeform_snapshot', 'Medium', author);
      return { ok: true, matchedIntent: 'freeform_snapshot', llmAssisted: true, synthesized: true, confidence: 'Medium', dataSource: 'Live business snapshot (real Tally figures)', suggestedAction: null, supportingData: [], ...freeform };
    }
  } catch (e) {
    console.warn(`[ai-command-centre] local model unavailable or failed to classify: ${(e && e.message) || e}`);
  }
  logAsk(firm, q, null, 'None', author);
  return notSure();
}

export async function explainInsight({ id, firm, range = null, author } = {}) {
  const h = getIntentHandlers().find((x) => x.id === id);
  if (!h) return { ok: false, error: `Unknown insight: ${id}` };
  let result = null;
  try { result = h.handler('', { firm, range: range || undefined }); }
  catch (e) { return { ok: false, error: `Could not re-run this insight: ${(e && e.message) || e}` }; }
  if (!result || !result.insight) return { ok: false, error: 'No current data for this insight.' };
  const q = `Explain in more depth what is driving this and what I should do about it: ${result.insight}`;
  const narrated = await narrate(result, { question: q, history: [] });
  logAsk(firm, `[explain] ${h.label}`, id, result.confidence, author);
  return {
    ok: true, id, category: h.category, label: h.label,
    insight: narrated.insight, factLine: narrated.factLine || result.insight,
    suggestedAction: result.suggestedAction, dataSource: result.dataSource,
    supportingData: result.supportingData || [], synthesized: !!narrated.synthesized,
  };
}

export async function aiStatus() {
  const available = await Ollama.isAvailable();
  return { localModel: available ? Ollama.config() : null, available };
}
