const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function checkGates(gates, { score, facts, creditRow, activeFlagKeys }) {
  const passed = [], failed = [];
  const g = gates || {};
  if (g.minScore != null) {
    if (score >= g.minScore) passed.push(`Score >= ${g.minScore}`);
    else failed.push(`Score ${score} is below the required ${g.minScore}`);
  }
  if (g.minRelationshipMonths != null) {
    const m = facts.monthsSinceFirstSale;
    if (m != null && m >= g.minRelationshipMonths) passed.push(`Relationship age ${m}mo >= ${g.minRelationshipMonths}mo`);
    else failed.push(`Relationship age ${m ?? 'unknown'}mo is below the required ${g.minRelationshipMonths}mo`);
  }
  if (g.maxOverdueRatio != null) {
    const ratio = creditRow && creditRow.outstanding > 0 ? creditRow.overdue / creditRow.outstanding : 0;
    if (ratio <= g.maxOverdueRatio) passed.push(`Overdue ratio ${Math.round(ratio * 100)}% within limit`);
    else failed.push(`Overdue ratio ${Math.round(ratio * 100)}% exceeds the ${Math.round(g.maxOverdueRatio * 100)}% limit`);
  }
  if (g.maxActiveHolds != null) {
    const holds = creditRow?.activeHolds || 0;
    if (holds <= g.maxActiveHolds) passed.push('No blocking payment hold');
    else failed.push(`${holds} active payment hold(s) exceed the allowed ${g.maxActiveHolds}`);
  }
  if (g.minCategoryBreadth != null) {
    const n = facts.period.categoryCount;
    if (n >= g.minCategoryBreadth) passed.push(`${n} categories meets the required ${g.minCategoryBreadth}`);
    else failed.push(`${n} active categories is below the required ${g.minCategoryBreadth}`);
  }
  if (g.minActiveMonths != null) {
    const m = facts.period.activeMonthCount;
    if (m >= g.minActiveMonths) passed.push(`Active ${m}/12 months meets the required ${g.minActiveMonths}`);
    else failed.push(`Active only ${m}/12 months, below the required ${g.minActiveMonths}`);
  }
  if (Array.isArray(g.blockOnFlags) && g.blockOnFlags.length) {
    const hit = g.blockOnFlags.filter((k) => activeFlagKeys.has(k));
    if (!hit.length) passed.push('No blocking internal flags');
    else failed.push(`Blocking flag(s) active: ${hit.join(', ')}`);
  }
  return { passed, failed };
}

export function resolveTier(score, tiersHighestFirst, ctx) {
  const attempts = [];
  for (const tier of tiersHighestFirst) {
    if (score < tier.min_score || score > tier.max_score) continue;
    const gates = typeof tier.gates_json === 'string' ? JSON.parse(tier.gates_json || '{}') : (tier.gates_json || {});
    const { passed, failed } = checkGates(gates, ctx);
    attempts.push({ tierKey: tier.tier_key, passed, failed });
    if (!failed.length) return { tierKey: tier.tier_key, passed, failed: [], attempts };
  }
  const lowest = [...tiersHighestFirst].sort((a, b) => a.tier_order - b.tier_order)[0];
  return { tierKey: lowest ? lowest.tier_key : null, passed: [], failed: attempts.flatMap((a) => a.failed), attempts };
}

export function tierByKey(tiers, key) { return tiers.find((t) => t.tier_key === key) || null; }
