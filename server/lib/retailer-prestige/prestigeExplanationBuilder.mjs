function ordinal(n) { return `${n}`; }

export function buildExplanation({ retailerLedgerName, snapshot, tiers, assignment, effectiveScore }) {
  const components = snapshot.componentScores;
  const tierDef = tiers.find((t) => t.tier_key === snapshot.calculatedTierKey);
  const approvedDef = tiers.find((t) => t.tier_key === assignment?.approved_tier_key) || tierDef;
  const nextTier = [...tiers].filter((t) => t.tier_order > (approvedDef?.tier_order ?? -1)).sort((a, b) => a.tier_order - b.tier_order)[0];

  const positive = components.filter((c) => c.points > 0).sort((a, b) => (b.points / (b.maxPoints || 1)) - (a.points / (a.maxPoints || 1)));
  const weak = components.filter((c) => c.maxPoints > 0 && c.points < c.maxPoints).sort((a, b) => (a.points / (a.maxPoints || 1)) - (b.points / (b.maxPoints || 1)));
  const negative = components.filter((c) => c.points < 0);

  const strongest = positive.slice(0, 3).map((c) => c.label);
  const weakest = weak.slice(0, 3).map((c) => c.label);

  const gatesFailed = snapshot.gatesFailed || JSON.parse(snapshot.gates_failed_json || '[]');

  const scoreComputed = snapshot.total_score ?? snapshot.totalScore;
  const score = effectiveScore ?? scoreComputed;
  const scoreManual = effectiveScore != null && effectiveScore !== scoreComputed;

  let nextTierNote = null;
  if (nextTier) {
    const pointsNeeded = Math.max(0, Math.ceil(nextTier.min_score - score));
    const gateNotes = [];
    const gates = typeof nextTier.gates_json === 'string' ? JSON.parse(nextTier.gates_json || '{}') : (nextTier.gates_json || {});
    if (gates.minRelationshipMonths) gateNotes.push(`a relationship of at least ${gates.minRelationshipMonths} months`);
    if (gates.maxOverdueRatio != null) gateNotes.push(`an overdue ratio under ${Math.round(gates.maxOverdueRatio * 100)}%`);
    if (gates.minCategoryBreadth) gateNotes.push(`at least ${gates.minCategoryBreadth} active categories`);
    nextTierNote = { tierName: nextTier.name, pointsNeeded, gateNotes };
  }

  const tierName = approvedDef?.name || snapshot.calculatedTierKey;
  let summary = `${retailerLedgerName} is ${tierName} with a score of ${score}${scoreManual ? ` (manually set; the formula alone would say ${scoreComputed})` : ''}.`;
  if (strongest.length) summary += ` Its strongest factor${strongest.length > 1 ? 's are' : ' is'} ${strongest.join(', ')}.`;
  if (nextTierNote && (nextTierNote.pointsNeeded > 0 || nextTierNote.gateNotes.length)) {
    const bits = [];
    if (nextTierNote.pointsNeeded > 0) bits.push(`${nextTierNote.pointsNeeded} more point${nextTierNote.pointsNeeded === 1 ? '' : 's'}`);
    bits.push(...nextTierNote.gateNotes);
    summary += ` It needs ${bits.join(' and ')} to qualify for ${nextTierNote.tierName}.`;
  }
  if (gatesFailed.length) summary += ` Currently blocked from a higher tier by: ${gatesFailed.join('; ')}.`;

  const recommendedActions = [];
  for (const c of weak.slice(0, 2)) recommendedActions.push(`Improve ${c.label.toLowerCase()}: ${c.explanation}`);
  for (const g of gatesFailed) recommendedActions.push(`Resolve gate: ${g}`);

  return {
    summary,
    currentTier: tierName,
    calculatedTier: tierDef?.name || snapshot.calculatedTierKey,
    score, scoreComputed, scoreManual,
    strongestFactors: positive.map((c) => ({ label: c.label, points: c.points, maxPoints: c.maxPoints, explanation: c.explanation })),
    weakestFactors: weak.map((c) => ({ label: c.label, points: c.points, maxPoints: c.maxPoints, explanation: c.explanation })),
    negativeAdjustments: negative.map((c) => ({ label: c.label, points: c.points, explanation: c.explanation })),
    gatesFailed,
    nextTier: nextTierNote,
    recommendedActions,
  };
}
