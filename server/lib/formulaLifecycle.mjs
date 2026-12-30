import * as Retailer from './retailer360.mjs';
import * as Prestige from './retailer-prestige/prestigeEngine.mjs';
import * as Drafts from './formulaDrafts.mjs';

const CANONICAL = { risk: 'score_weights', opportunity: 'score_weights', credit: 'score_weights', prestige: 'prestige' };
export const SYSTEMS = Object.keys(CANONICAL);

function canon(system) {
  const engine = CANONICAL[system];
  if (!engine) return null;
  return engine;
}
function scopeKeyFor(engine, scope) {
  return engine === 'score_weights' ? '__global__' : (scope || '__combined__');
}
function badSystem(system) { return { ok: false, error: `Unknown formula system '${system}'. Valid: ${SYSTEMS.join(', ')}` }; }

function mergeTierDraft(firm, draftTier) {
  const live = Prestige.listTierDefinitions(firm).find((t) => t.tier_key === draftTier.tierKey);
  const base = live ? {
    tierKey: live.tier_key, tierOrder: live.tier_order, name: live.name, shortLabel: live.short_label,
    description: live.description, icon: live.icon, visualToken: live.visual_token, minScore: live.min_score,
    maxScore: live.max_score, minRelationshipMonths: live.min_relationship_months,
    gates: JSON.parse(live.gates_json || '{}'), benefitKeys: JSON.parse(live.benefit_keys_json || '[]'),
    reviewFrequencyDays: live.review_frequency_days, active: !!live.active,
  } : {};
  return { ...base, ...draftTier };
}
function mergeComponentDraft(firm, draftComponent) {
  const live = Prestige.listScoreComponents(firm).find((c) => c.component_key === draftComponent.componentKey);
  const base = live ? {
    componentKey: live.component_key, label: live.label, maxPoints: live.max_points, minPoints: live.min_points,
    period: live.period, config: JSON.parse(live.config_json || '{}'), active: !!live.active,
  } : {};
  return { ...base, ...draftComponent };
}

export function getActive({ system, scope }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  if (engine === 'score_weights') {
    const r = Retailer.getScoreWeights();
    return { ok: true, system, active: r.weights, defaults: r.defaults };
  }
  const firm = scope || '__combined__';
  return { ok: true, system, active: { tiers: Prestige.listTierDefinitions(firm), components: Prestige.listScoreComponents(firm) } };
}

export function saveDraft({ system, scope, payload, author, note }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  if (payload == null || typeof payload !== 'object') return { ok: false, error: 'payload is required' };
  return Drafts.saveDraft({ system: engine, scopeKey: scopeKeyFor(engine, scope), payload, author, note });
}
export function getDraft({ system, scope }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  return { ok: true, draft: Drafts.getOpenDraft(engine, scopeKeyFor(engine, scope)) };
}
export function discardDraft({ system, scope, author }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  return Drafts.discardDraft(engine, scopeKeyFor(engine, scope), author);
}

export function preview({ system, scope, payload }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  if (engine === 'score_weights') {
    return Retailer.previewScoreWeights({ firm: scope, weights: payload || {} });
  }
  const firm = scope || '__combined__';
  const out = { ok: true };
  if (payload?.components) out.components = Prestige.previewScoreComponents({ firm, draftComponents: payload.components });
  if (payload?.tiers) out.tiers = Prestige.previewTierDefinitions({ firm, draftTiers: payload.tiers });
  if (!payload?.components && !payload?.tiers) return { ok: false, error: 'payload must include tiers and/or components' };
  return out;
}

export function publish({ system, scope, payload, author, note }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  const scopeKey = scopeKeyFor(engine, scope);
  const draft = Drafts.getOpenDraft(engine, scopeKey);
  const effectivePayload = payload || draft?.payload;
  if (!effectivePayload) return { ok: false, error: 'nothing to publish -- provide a payload or save a draft first' };

  let result;
  if (engine === 'score_weights') {
    result = Retailer.setScoreWeights(effectivePayload, author, note);
  } else {
    const firm = scope || '__combined__';
    const errors = [];
    if (Array.isArray(effectivePayload.tiers)) {
      for (const t of effectivePayload.tiers) {
        const r = Prestige.upsertTierDefinition({ ...mergeTierDraft(firm, t), firm, author, note, createdBy: author });
        if (!r.ok) errors.push(`tier ${t.tierKey || '?'}: ${r.error}`);
      }
    }
    if (Array.isArray(effectivePayload.components)) {
      for (const c of effectivePayload.components) {
        const r = Prestige.upsertScoreComponent({ ...mergeComponentDraft(firm, c), firm, author, note });
        if (!r.ok) errors.push(`component ${c.componentKey || '?'}: ${r.error}`);
      }
    }
    if (!Array.isArray(effectivePayload.tiers) && !Array.isArray(effectivePayload.components)) errors.push('payload must include tiers and/or components arrays');
    result = errors.length ? { ok: false, error: errors.join('; ') } : { ok: true };
  }
  if (result.ok && draft) Drafts.markPublished(draft.id);
  return result;
}

export function rollback({ system, scope, versionId, author, part }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  if (!versionId) return { ok: false, error: 'versionId is required' };
  if (engine === 'score_weights') return Retailer.rollbackScoreWeights(versionId, author);
  const firm = scope || '__combined__';
  if (part === 'tiers') return Prestige.rollbackTierDefinitions(firm, versionId, author);
  if (part === 'components') return Prestige.rollbackScoreComponents(firm, versionId, author);
  return { ok: false, error: "part must be 'tiers' or 'components' for the prestige system" };
}

export function listHistory({ system, scope, limit, part }) {
  const engine = canon(system);
  if (!engine) return badSystem(system);
  if (engine === 'score_weights') return Retailer.listScoreWeightsHistory(limit);
  const firm = scope || '__combined__';
  if (part === 'tiers') return Prestige.listTierDefinitionsHistory(firm, limit);
  if (part === 'components') return Prestige.listScoreComponentsHistory(firm, limit);
  const tiers = Prestige.listTierDefinitionsHistory(firm, limit);
  const components = Prestige.listScoreComponentsHistory(firm, limit);
  return { ok: true, tiers: tiers.rows, components: components.rows };
}
