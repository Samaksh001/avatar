import { normName, indiaYmdOf } from '../util.mjs';
import { encodeRetailerId } from '../retailer360.mjs';
import { openMetaDb } from '../metaDbRuntime.mjs';
import { listCompanies, shopKey, todayShop } from '../warehouseRuntime.mjs';
import * as Credit from '../creditControl.mjs';
import * as FieldForce from '../fieldForce.mjs';
import * as Store from './prestigeStore.mjs';
import * as Overrides from './prestigeOverrideService.mjs';
import { getScoreOverride } from '../retailerStore.mjs';
import { validateTierDefinitions } from '../formulaValidation.mjs';
import { buildPrestigeFacts, factKey } from './prestigeFacts.mjs';
import { calculateScore, ENGINE_VERSION, DEFAULT_COMPONENTS } from './prestigeScoreCalculator.mjs';
import { resolveTier, tierByKey } from './prestigeTierResolver.mjs';
import { resolveMovement, DEFAULT_PROMOTION_CONFIRM_PERIODS, DEFAULT_DEMOTION_GRACE_PERIODS } from './prestigeMovementEngine.mjs';
import { buildExplanation } from './prestigeExplanationBuilder.mjs';

const RISK_ADJUSTMENT_FLOOR_TRIGGERS_IMMEDIATE_DEMOTION = true;

const DEFAULT_TIERS = [
  { tierKey: 'registered', tierOrder: 0, name: 'Registered', shortLabel: 'Reg', description: 'Entry relationship — insufficient history or score below Silver.', visualToken: 'neutral', minScore: 0, maxScore: 100, minRelationshipMonths: 0, gates: {} },
  { tierKey: 'silver', tierOrder: 1, name: 'Silver', shortLabel: 'Silver', description: 'Developing relationship — basic activity and acceptable account conduct.', visualToken: 'silver', minScore: 30, maxScore: 100, minRelationshipMonths: 0, gates: { minScore: 30 } },
  { tierKey: 'gold', tierOrder: 2, name: 'Gold', shortLabel: 'Gold', description: 'Strong, regular retailer — meaningful sales and reasonable payment discipline.', visualToken: 'gold', minScore: 50, maxScore: 100, minRelationshipMonths: 3, gates: { minScore: 50, minRelationshipMonths: 3, maxOverdueRatio: 0.3 } },
  { tierKey: 'premium', tierOrder: 3, name: 'Premium', shortLabel: 'Premium', description: 'High-value relationship — strong contribution, category breadth and consistency.', visualToken: 'blue', minScore: 65, maxScore: 100, minRelationshipMonths: 6, gates: { minScore: 65, minRelationshipMonths: 6, maxOverdueRatio: 0.2, minCategoryBreadth: 2 } },
  { tierKey: 'elite', tierOrder: 4, name: 'Elite', shortLabel: 'Elite', description: 'Strategically important retailer — strong contribution, payment quality and engagement.', visualToken: 'purple', minScore: 80, maxScore: 100, minRelationshipMonths: 9, gates: { minScore: 80, minRelationshipMonths: 9, maxOverdueRatio: 0.1, maxActiveHolds: 0, minActiveMonths: 6 } },
  { tierKey: 'legendary', tierOrder: 5, name: 'Legendary', shortLabel: 'Legendary', description: 'Highest relationship tier — exceptional sustained relationship across contribution, payment, range and engagement.', visualToken: 'graphite-gold', minScore: 90, maxScore: 100, minRelationshipMonths: 12, gates: { minScore: 90, minRelationshipMonths: 12, maxOverdueRatio: 0.05, maxActiveHolds: 0, minCategoryBreadth: 4, minActiveMonths: 8 } },
];

export function ensureDefaults(firm) {
  const existing = Store.listTierDefinitions(firm);
  if (!existing.length) for (const t of DEFAULT_TIERS) Store.upsertTierDefinition({ ...t, firm, createdBy: 'system-default' });
  const existingComponents = Store.listScoreComponents(firm);
  if (!existingComponents.length) for (const c of DEFAULT_COMPONENTS) Store.upsertScoreComponent({ ...c, firm });
}

export function ensureDefaultsForAllFirms() {
  const { companies } = listCompanies();
  const firms = [...(companies || []).map((c) => c.name), '__combined__'];
  for (const f of firms) ensureDefaults(f);
  return firms;
}

function creditRiskByKey(firm) {
  const { rows } = Credit.getOutstandingRisk({ firm });
  const m = new Map();
  for (const r of rows) m.set(r.firm + '::' + normName(r.retailer), r);
  return m;
}
function visitsByKey(firm, periodStart, periodEnd) {
  const rows = FieldForce.listVisits({ firm });
  const m = new Map();
  for (const r of rows) {
    if (!r.retailer_ledger_name) continue;
    if (r.visit_date < periodStart || r.visit_date > periodEnd) continue;
    const key = r.firm + '::' + shopKey(r.firm)(r.retailer_ledger_name);
    let a = m.get(key);
    if (!a) { a = { meaningfulCount: 0, orderConverted: false }; m.set(key, a); }
    if (!r.review_flag) { a.meaningfulCount++; if (r.order_created) a.orderConverted = true; }
  }
  return m;
}
function schemeCountByKey(firm, periodStart, periodEnd) {
  const db = openMetaDb();
  let rows = [];
  try {
    rows = firm && firm !== '__combined__'
      ? db.prepare('SELECT firm, retailer_ledger_name, voucher_date FROM scheme_items WHERE salesman_accepted = 1 AND firm = ?').all(firm)
      : db.prepare('SELECT firm, retailer_ledger_name, voucher_date FROM scheme_items WHERE salesman_accepted = 1').all();
  } catch { rows = []; } 
  const m = new Map();
  for (const r of rows) {
    if (!r.retailer_ledger_name || (r.voucher_date && (r.voucher_date < periodStart || r.voucher_date > periodEnd))) continue;
    const key = r.firm + '::' + shopKey(r.firm)(r.retailer_ledger_name);
    m.set(key, (m.get(key) || 0) + 1);
  }
  return m;
}
function confirmationsByKey(firm, periodStart, periodEnd) {
  const db = openMetaDb();
  let rows = [];
  try {
    rows = db.prepare("SELECT firm, retailer_ledger_name, status, resolved_at FROM account_confirmation_requests WHERE status IN ('Confirmed', 'Disputed') AND firm = ?").all(firm);
  } catch { rows = []; } 
  const m = new Map();
  for (const r of rows) {
    const day = indiaYmdOf(r.resolved_at);
    if (!r.retailer_ledger_name || !day || day < periodStart || day > periodEnd) continue;
    const key = r.firm + '::' + normName(r.retailer_ledger_name);
    const a = m.get(key) || { confirmed: 0, disputed: 0 };
    if (r.status === 'Confirmed') a.confirmed++; else a.disputed++;
    m.set(key, a);
  }
  return m;
}
function activeFlagsByKey(firm) {
  const rows = Store.listAllActiveFlags(firm) || [];
  const m = new Map();
  for (const r of rows) {
    const key = r.firm + '::' + shopKey(r.firm)(r.retailer_ledger_name);
    if (!m.has(key)) m.set(key, new Set());
    m.get(key).add(r.flag_key);
  }
  return m;
}

export function recalculateAll({ firm, author } = {}) {
  const scope = firm || '__combined__';
  ensureDefaults(scope);
  const today = new Date().toISOString().slice(0, 10);
  Overrides.expireDueOverrides(today);

  const { periodStart, periodEnd, facts } = buildPrestigeFacts(scope);
  const components = Store.listScoreComponents(scope);
  const tiers = Store.listTierDefinitions(scope).sort((a, b) => b.tier_order - a.tier_order); 
  const tierOrderOf = new Map(tiers.map((t) => [t.tier_key, t.tier_order]));

  const realFirms = [...new Set([...facts.values()].map((f) => f.firm))];
  const creditByFirm = new Map(realFirms.map((f) => [f, creditRiskByKey(f)]));
  const visitsByFirm = new Map(realFirms.map((f) => [f, visitsByKey(f, periodStart, periodEnd)]));
  const schemeByFirm = new Map(realFirms.map((f) => [f, schemeCountByKey(f, periodStart, periodEnd)]));
  const flagsByFirm = new Map(realFirms.map((f) => [f, activeFlagsByKey(f)]));
  const confirmByFirm = new Map(realFirms.map((f) => [f, confirmationsByKey(f, periodStart, periodEnd)]));

  const allNetSales = [...facts.values()].map((f) => f.period.netSales).filter((n) => n > 0);

  const results = [];
  for (const [key, f] of facts) {
    const creditMap = creditByFirm.get(f.firm);
    const creditRow = creditMap?.get(key) || null;
    const visits = visitsByFirm.get(f.firm)?.get(key) || null;
    const schemeCount = schemeByFirm.get(f.firm)?.get(key) || 0;
    const activeFlagKeys = flagsByFirm.get(f.firm)?.get(key) || new Set();
    const confirmation = confirmByFirm.get(f.firm)?.get(key) || null;

    const { totalScore, componentScores } = calculateScore({ facts: f, allNetSales, creditRow, visits, schemeCount, components, confirmation });
    const scoreOverrideRow = getScoreOverride(f.firm, f.ledgerName);
    const scoreOverridden = scoreOverrideRow?.prestige_score_override != null;
    const effectiveScore = scoreOverridden ? Number(scoreOverrideRow.prestige_score_override) : totalScore;
    const gateCtx = { score: effectiveScore, facts: f, creditRow, activeFlagKeys };
    const resolved = resolveTier(effectiveScore, tiers, gateCtx);

    const retailerId = encodeRetailerId(f.firm, f.ledgerName);
    const snapshotId = Store.insertSnapshot({
      firm: f.firm, ruleScope: scope, retailerLedgerName: f.ledgerName, retailerId, calculatedAt: new Date().toISOString(),
      periodStart, periodEnd, periodLabel: 'Trailing 12 months', totalScore, componentScores,
      calculatedTierKey: resolved.tierKey, gatesPassed: resolved.passed, gatesFailed: resolved.failed,
      dataCoverage: { hasCreditData: !!creditRow, hasVisitData: !!visits, hasSchemeData: schemeCount > 0, monthsSinceFirstSale: f.monthsSinceFirstSale },
      syncFreshness: {}, engineVersion: ENGINE_VERSION,
    });

    const prevAssignment = Store.getAssignment(f.firm, scope, f.ledgerName);
    const activeOverride = Overrides.activeOverrideFor(f.firm, scope, f.ledgerName);
    const riskComp = componentScores.find((c) => c.key === 'risk_adjustment');
    const forceImmediate = RISK_ADJUSTMENT_FLOOR_TRIGGERS_IMMEDIATE_DEMOTION && riskComp && riskComp.points <= riskComp.minPoints;

    const wasOverridden = prevAssignment?.movement === 'Manually Overridden';
    const comparisonBase = (wasOverridden && !activeOverride) ? (prevAssignment?.calculated_tier_key || null) : (prevAssignment?.approved_tier_key || null);
    const carryConsecutive = !(wasOverridden && !activeOverride);

    const movement = resolveMovement({
      calculatedTierKey: resolved.tierKey,
      previousApprovedTierKey: comparisonBase,
      tierOrderOf,
      prevConsecutiveNext: carryConsecutive ? (prevAssignment?.consecutive_periods_next_tier || 0) : 0,
      prevConsecutiveBelow: carryConsecutive ? (prevAssignment?.consecutive_periods_below_tier || 0) : 0,
      forceImmediateDemotion: forceImmediate,
      activeOverrideTierKey: activeOverride?.override_tier_key || null,
    });

    Store.upsertAssignment({
      firm: f.firm, ruleScope: scope, retailerLedgerName: f.ledgerName, retailerId,
      calculatedTierKey: resolved.tierKey, approvedTierKey: movement.approvedTierKey, score: effectiveScore,
      previousTierKey: prevAssignment?.approved_tier_key || null, movement: movement.movement,
      tierEffectiveDate: movement.effective && movement.approvedTierKey !== prevAssignment?.approved_tier_key ? today : (prevAssignment?.tier_effective_date || today),
      nextReviewDate: null, overrideId: activeOverride?.id || null, lastSnapshotId: snapshotId, lastCalculatedAt: new Date().toISOString(),
      consecutivePeriodsNextTier: movement.consecutivePeriodsNextTier, consecutivePeriodsBelowTier: movement.consecutivePeriodsBelowTier,
    });

    if (movement.effective && movement.approvedTierKey !== (prevAssignment?.approved_tier_key || null)) {
      Store.insertHistory({
        firm: f.firm, ruleScope: scope, retailerLedgerName: f.ledgerName, retailerId,
        fromTierKey: prevAssignment?.approved_tier_key || null, toTierKey: movement.approvedTierKey, movementType: movement.movement,
        scoreAtChange: effectiveScore, reason: activeOverride ? 'tier_override_applied' : (scoreOverridden ? 'score_override_applied' : 'automatic_calculation'), changedBy: author || 'system', snapshotId,
      });
    }

    results.push({ firm: f.firm, retailerLedgerName: f.ledgerName, score: effectiveScore, scoreComputed: totalScore, scoreManual: scoreOverridden, calculatedTier: resolved.tierKey, approvedTier: movement.approvedTierKey, movement: movement.movement });
  }
  return { ok: true, scope, periodStart, periodEnd, retailerCount: results.length, results };
}

export function recalculateOne({ firm, retailerLedgerName, author }) {
  const all = recalculateAll({ firm, author });
  const target = normName(todayShop(firm, retailerLedgerName));
  const row = all.results.find((r) => normName(r.retailerLedgerName) === target);
  return row ? { ok: true, ...row } : { ok: false, error: 'retailer not found in this firm scope' };
}

function currentWording(c) {
  const before = String(c?.explanation || '');
  let text = before;
  if (c?.key === 'confirmation_compliance' && /not yet built/i.test(text)) text = 'Not counted in this score yet; the next run counts confirmed account statements.';
  text = text.replace(/%%/g, '%').replace(/\b(\d+)% of outstanding is overdue/, (m, n) => (Number(n) > 100 ? '100% of outstanding is overdue' : m));
  return text === before ? c : { ...c, explanation: text };
}
export function getTierDirectory(ruleScope) {
  const scope = ruleScope || '__combined__';
  ensureDefaults(scope);
  const tiers = Store.listTierDefinitions(scope);
  const assignments = Store.listAssignmentsByScope(scope);
  return tiers.map((t) => ({ ...t, retailerCount: assignments.filter((a) => a.approved_tier_key === t.tier_key).length }));
}

export function listAssignments(ruleScope) {
  return Store.listAssignmentsByScope(ruleScope || '__combined__');
}

export function getRetailerPrestige({ firm, retailerLedgerName, ruleScope }) {
  const scope = ruleScope || firm;
  const assignment = Store.getAssignment(firm, scope, retailerLedgerName);
  if (!assignment) return { ok: false, error: 'No prestige calculation on record for this retailer yet — run recalculate first.', ruleScope: scope };
  const snapshot = Store.getLatestSnapshot(firm, scope, retailerLedgerName);
  const tiers = Store.listTierDefinitions(scope);
  const olderRules = !!snapshot && snapshot.engine_version !== ENGINE_VERSION;
  const parts = snapshot ? JSON.parse(snapshot.component_scores_json) : [];
  const explanation = snapshot ? buildExplanation({
    retailerLedgerName,
    snapshot: { ...snapshot, componentScores: olderRules ? parts.map(currentWording) : parts, gatesFailed: JSON.parse(snapshot.gates_failed_json || '[]') },
    tiers, assignment, effectiveScore: assignment.score,
  }) : null;
  if (explanation && olderRules) {
    explanation.summary = `${explanation.summary || ''} Worked out on ${new Date(snapshot.calculated_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })} with the earlier rules; the next run (every night, or Recalculate) brings the new ones.`.trim();
  }
  const history = Store.listHistory(firm, scope, retailerLedgerName);
  const activeOverride = Overrides.activeOverrideFor(firm, scope, retailerLedgerName);
  const scoreOverride = getScoreOverride(firm, retailerLedgerName);
  const otherScopes = Store.listAssignmentsForRetailer(firm, retailerLedgerName).filter((a) => a.rule_scope !== scope);
  return { ok: true, ruleScope: scope, assignment, snapshot, explanation, history, activeOverride, scoreOverride, tiers, otherScopes };
}

export function getDashboard(ruleScope) {
  const scope = ruleScope || '__combined__';
  ensureDefaults(scope);
  const tiers = Store.listTierDefinitions(scope).sort((a, b) => a.tier_order - b.tier_order);
  const assignments = Store.listAssignmentsByScope(scope);
  const byTier = new Map(tiers.map((t) => [t.tier_key, []]));
  for (const a of assignments) { if (byTier.has(a.approved_tier_key)) byTier.get(a.approved_tier_key).push(a); }

  const promoted = assignments.filter((a) => a.movement === 'Promoted');
  const demoted = assignments.filter((a) => a.movement === 'Demoted');
  const atRisk = assignments.filter((a) => a.movement === 'At Risk');
  const underReview = assignments.filter((a) => a.movement === 'Under Review');
  const overridden = assignments.filter((a) => a.movement === 'Manually Overridden');
  const uncalculated = assignments.filter((a) => a.score == null);

  return {
    scope,
    totalRetailers: assignments.length,
    tierCounts: tiers.map((t) => ({ tierKey: t.tier_key, name: t.name, visualToken: t.visual_token, count: (byTier.get(t.tier_key) || []).length })),
    movementCounts: { Promoted: promoted.length, Demoted: demoted.length, 'At Risk': atRisk.length, 'Under Review': underReview.length, 'Manually Overridden': overridden.length },
    uncalculatedCount: uncalculated.length,
    recentlyPromoted: promoted.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 20).map(compactAssignment),
    recentlyDemoted: demoted.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 20).map(compactAssignment),
    atRiskList: atRisk.sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 20).map(compactAssignment),
    promotionCandidates: underReview.sort((a, b) => (b.consecutive_periods_next_tier || 0) - (a.consecutive_periods_next_tier || 0)).slice(0, 20).map(compactAssignment),
  };
}
function compactAssignment(a) {
  return { firm: a.firm, retailerLedgerName: a.retailer_ledger_name, retailerId: a.retailer_id, calculatedTier: a.calculated_tier_key, approvedTier: a.approved_tier_key, score: a.score, movement: a.movement, updatedAt: a.updated_at };
}

export function upsertTierDefinition(row) {
  if (!row.firm || !row.tierKey || !row.name) return { ok: false, error: 'firm, tierKey and name are required' };
  if (row.minScore == null || row.maxScore == null || row.minScore > row.maxScore) return { ok: false, error: 'minScore/maxScore invalid' };
  const others = Store.listTierDefinitions(row.firm).filter((t) => t.tier_key !== row.tierKey);
  const resultingLadder = [...others, { tier_key: row.tierKey, tier_order: row.tierOrder, min_score: row.minScore, max_score: row.maxScore, gates_json: JSON.stringify(row.gates || {}) }];
  const validation = validateTierDefinitions(resultingLadder);
  if (!validation.ok) return { ok: false, error: validation.errors.map((e) => e.message).join(' '), errors: validation.errors, warnings: validation.warnings };
  const result = Store.upsertTierDefinition(row);
  return { ...result, warnings: validation.warnings };
}
export function listScoreComponents(firm) { return Store.listScoreComponents(firm); }
export function upsertScoreComponent(row) {
  if (!row.firm || !row.componentKey || !row.label) return { ok: false, error: 'firm, componentKey and label are required' };
  if (!(Number(row.maxPoints) >= 0)) return { ok: false, error: 'maxPoints must be zero or a positive number' };
  if (!(Number(row.minPoints ?? 0) <= 0)) return { ok: false, error: 'minPoints must be zero or negative (it is a penalty floor)' };
  return Store.upsertScoreComponent(row);
}
export function listScoreComponentsHistory(firm, limit) { return { ok: true, rows: Store.listScoreComponentsHistory(firm, limit) }; }
export function rollbackScoreComponents(firm, versionId, author) { return Store.rollbackScoreComponents(firm, versionId, author); }
export function listTierDefinitions(firm) { return Store.listTierDefinitions(firm); }
export function listTierDefinitionsHistory(firm, limit) { return { ok: true, rows: Store.listTierDefinitionsHistory(firm, limit) }; }
export function rollbackTierDefinitions(firm, versionId, author) { return Store.rollbackTierDefinitions(firm, versionId, author); }

export function previewScoreComponents({ firm, draftComponents, limit = 20 }) {
  const scope = firm || '__combined__';
  ensureDefaults(scope);
  const { periodStart, periodEnd, facts } = buildPrestigeFacts(scope);
  const liveComponents = Store.listScoreComponents(scope);
  const draftByKey = new Map((draftComponents || []).map((c) => [c.componentKey, c]));
  const merged = liveComponents.map((c) => ({ ...c, ...(draftByKey.get(c.component_key) ? {
    max_points: draftByKey.get(c.component_key).maxPoints, min_points: draftByKey.get(c.component_key).minPoints ?? 0,
  } : {}) }));

  const realFirms = [...new Set([...facts.values()].map((f) => f.firm))];
  const creditByFirm = new Map(realFirms.map((f) => [f, creditRiskByKey(f)]));
  const visitsByFirm = new Map(realFirms.map((f) => [f, visitsByKey(f, periodStart, periodEnd)]));
  const schemeByFirm = new Map(realFirms.map((f) => [f, schemeCountByKey(f, periodStart, periodEnd)]));
  const confirmByFirm = new Map(realFirms.map((f) => [f, confirmationsByKey(f, periodStart, periodEnd)]));
  const allNetSales = [...facts.values()].map((f) => f.period.netSales).filter((n) => n > 0);

  const rows = [];
  for (const [key, f] of facts) {
    const creditRow = creditByFirm.get(f.firm)?.get(key) || null;
    const visits = visitsByFirm.get(f.firm)?.get(key) || null;
    const schemeCount = schemeByFirm.get(f.firm)?.get(key) || 0;
    const confirmation = confirmByFirm.get(f.firm)?.get(key) || null;
    const before = calculateScore({ facts: f, allNetSales, creditRow, visits, schemeCount, components: liveComponents, confirmation });
    const after = calculateScore({ facts: f, allNetSales, creditRow, visits, schemeCount, components: merged, confirmation });
    if (before.totalScore === after.totalScore) continue;
    rows.push({ firm: f.firm, retailerLedgerName: f.ledgerName, scoreBefore: before.totalScore, scoreAfter: after.totalScore });
  }
  rows.sort((a, b) => Math.abs(b.scoreAfter - b.scoreBefore) - Math.abs(a.scoreAfter - a.scoreBefore));
  return { ok: true, changedCount: rows.length, totalRetailers: facts.size, rows: rows.slice(0, limit) };
}

export function previewTierDefinitions({ firm, draftTiers, limit = 20 }) {
  const scope = firm || '__combined__';
  ensureDefaults(scope);
  const { periodStart, periodEnd, facts } = buildPrestigeFacts(scope);
  const components = Store.listScoreComponents(scope);
  const liveTiers = Store.listTierDefinitions(scope).sort((a, b) => b.tier_order - a.tier_order);
  const draftByKey = new Map((draftTiers || []).map((t) => [t.tierKey, t]));
  const draftLadder = liveTiers.map((t) => {
    const d = draftByKey.get(t.tier_key);
    if (!d) return t;
    return { ...t, tier_order: d.tierOrder ?? t.tier_order, min_score: d.minScore ?? t.min_score, max_score: d.maxScore ?? t.max_score, gates_json: JSON.stringify(d.gates ?? JSON.parse(t.gates_json || '{}')) };
  }).sort((a, b) => b.tier_order - a.tier_order);

  const realFirms = [...new Set([...facts.values()].map((f) => f.firm))];
  const creditByFirm = new Map(realFirms.map((f) => [f, creditRiskByKey(f)]));
  const flagsByFirm = new Map(realFirms.map((f) => [f, activeFlagsByKey(f)]));
  const allNetSales = [...facts.values()].map((f) => f.period.netSales).filter((n) => n > 0);

  const rows = [];
  for (const [key, f] of facts) {
    const creditRow = creditByFirm.get(f.firm)?.get(key) || null;
    const activeFlagKeys = flagsByFirm.get(f.firm)?.get(key) || new Set();
    const scoreOverrideRow = getScoreOverride(f.firm, f.ledgerName);
    const { totalScore } = calculateScore({ facts: f, allNetSales, creditRow, visits: null, schemeCount: 0, components });
    const effectiveScore = scoreOverrideRow?.prestige_score_override != null ? Number(scoreOverrideRow.prestige_score_override) : totalScore;
    const gateCtx = { score: effectiveScore, facts: f, creditRow, activeFlagKeys };
    const before = resolveTier(effectiveScore, liveTiers, gateCtx);
    const after = resolveTier(effectiveScore, draftLadder, gateCtx);
    if (before.tierKey === after.tierKey) continue;
    rows.push({ firm: f.firm, retailerLedgerName: f.ledgerName, score: effectiveScore, tierBefore: before.tierKey, tierAfter: after.tierKey });
  }
  return { ok: true, changedCount: rows.length, totalRetailers: facts.size, rows: rows.slice(0, limit) };
}

export function listBenefits() { return Store.listBenefits(); }
export function upsertBenefit(b) {
  if (!b.benefitKey || !b.name) return { ok: false, error: 'benefitKey and name are required' };
  const id = Store.upsertBenefit(b);
  return { ok: true, id };
}

export function listMovementHistory(firm, ruleScope, retailerLedgerName, limit) {
  return Store.listHistory(firm, ruleScope || firm, retailerLedgerName, limit);
}

export { DEFAULT_PROMOTION_CONFIRM_PERIODS, DEFAULT_DEMOTION_GRACE_PERIODS, ENGINE_VERSION };
