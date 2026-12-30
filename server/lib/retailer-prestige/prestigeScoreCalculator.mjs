export const ENGINE_VERSION = '1.1.0';

export const DEFAULT_COMPONENTS = [
  { componentKey: 'net_sales_contribution', label: 'Net Sales Contribution', maxPoints: 25, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'payment_discipline', label: 'Payment Discipline', maxPoints: 20, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'growth', label: 'Growth', maxPoints: 12, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'purchase_consistency', label: 'Purchase Consistency', maxPoints: 10, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'category_breadth', label: 'Product/Category Breadth', maxPoints: 8, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'avatar_adoption', label: 'Avatar Brand Adoption', maxPoints: 8, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'relationship_longevity', label: 'Relationship Longevity', maxPoints: 5, minPoints: 0, period: 'lifetime' },
  { componentKey: 'engagement', label: 'Salesman Engagement & Visit Conversion', maxPoints: 4, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'scheme_participation', label: 'Scheme Participation', maxPoints: 3, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'confirmation_compliance', label: 'Digital/Account Confirmation Compliance', maxPoints: 2, minPoints: 0, period: 'trailing_12m' },
  { componentKey: 'returns_adjustment', label: 'Returns, Credit Notes & Complaint Adjustment', maxPoints: 0, minPoints: -7, period: 'trailing_12m' },
  { componentKey: 'risk_adjustment', label: 'Serious Overdue / Risk Adjustment', maxPoints: 0, minPoints: -15, period: 'trailing_12m' },
];

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function percentileRank(value, pool) {
  if (!pool.length) return 0;
  const below = pool.filter((v) => v < value).length;
  return below / pool.length;
}

function scoreNetSales(f, allNetSales, cfg) {
  const max = cfg.maxPoints;
  if (f.period.netSales <= 0) return { points: 0, explanation: 'No net sales in the scoring period.' };
  const pct = percentileRank(f.period.netSales, allNetSales);
  const points = Math.round(pct * max);
  return { points, explanation: `${inr(f.period.netSales)} net sales ranks in the top ${Math.round((1 - pct) * 100)}% of active retailers (percentile-based).` };
}

function scorePaymentDiscipline(creditRow, cfg) {
  const max = cfg.maxPoints;
  if (!creditRow || (!creditRow.outstanding && !creditRow.overdue)) return { points: max, explanation: 'No outstanding balance on record — nothing to penalize.' };
  let pts = max;
  const parts = [];
  const overdueRatio = creditRow.outstanding > 0 ? Math.min(creditRow.overdue || 0, creditRow.outstanding) / creditRow.outstanding : 0;
  if (overdueRatio > 0) { const d = Math.round(Math.min(10, overdueRatio * 10)); pts -= d; parts.push(`${Math.round(overdueRatio * 100)}% of outstanding is overdue (-${d})`); }
  if (creditRow.avgDelayDays > 0) { const d = Math.round(Math.min(6, creditRow.avgDelayDays / 10)); pts -= d; parts.push(`avg ${creditRow.avgDelayDays}d overdue on late bills (-${d})`); }
  if (creditRow.brokenPromises > 0) { const d = Math.min(8, creditRow.brokenPromises * 2); pts -= d; parts.push(`${creditRow.brokenPromises} broken collection promise(s) (-${d})`); }
  pts = clamp(pts, 0, max);
  return { points: pts, explanation: parts.length ? parts.join('; ') : 'Outstanding on record but no overdue/broken-promise signal.' };
}

function scoreGrowth(f, cfg) {
  const max = cfg.maxPoints;
  const prev = f.previous.netSales, cur = f.period.netSales;
  const FLOOR = 5000; 
  if (prev < FLOOR) {
    if (cur <= 0) return { points: 0, explanation: 'No prior-period base and no current sales.' };
    return { points: Math.round(max * 0.4), explanation: `Prior period base too small (${inr(prev)}) for a reliable growth % — partial credit only.` };
  }
  const growthPct = ((cur - prev) / prev) * 100;
  let points;
  if (growthPct >= 50) points = max;
  else if (growthPct >= 25) points = Math.round(max * 0.75);
  else if (growthPct >= 10) points = Math.round(max * 0.5);
  else if (growthPct > 0) points = Math.round(max * 0.25);
  else points = 0;
  return { points, explanation: `${growthPct >= 0 ? '+' : ''}${Math.round(growthPct)}% vs prior ${f.previous ? '12 months' : 'period'} (${inr(prev)} -> ${inr(cur)}).` };
}

function scoreConsistency(f, cfg) {
  const max = cfg.maxPoints;
  const months = f.period.activeMonthCount;
  const points = Math.round(clamp(months / 12, 0, 1) * max);
  return { points, explanation: `Bought in ${months} of the last 12 months.` };
}

function scoreCategoryBreadth(f, cfg) {
  const max = cfg.maxPoints;
  const n = f.period.categoryCount;
  const points = Math.min(max, n); 
  return { points, explanation: `${n} active product categor${n === 1 ? 'y' : 'ies'} in the period.` };
}

function scoreAvatarAdoption(f, cfg) {
  const max = cfg.maxPoints;
  if (f.period.salesValue <= 0) return { points: 0, explanation: 'No sales in the period.' };
  const points = Math.round((f.period.avatarShare / 100) * max);
  return { points, explanation: `${f.period.avatarShare}% of this period's purchases were Avatar products.` };
}

function scoreLongevity(f, cfg) {
  const max = cfg.maxPoints;
  const m = f.monthsSinceFirstSale;
  if (m == null) return { points: 0, explanation: 'No verified first-sale date on record.' };
  let points;
  if (m >= 36) points = max;
  else if (m >= 24) points = Math.round(max * 0.8);
  else if (m >= 12) points = Math.round(max * 0.6);
  else if (m >= 6) points = Math.round(max * 0.35);
  else points = Math.round(max * 0.15);
  return { points, explanation: `First verified sale ${m} months ago.` };
}

function scoreEngagement(visits, cfg) {
  const max = cfg.maxPoints;
  if (!visits || visits.meaningfulCount === 0) return { points: 0, explanation: 'No recorded visits in the period (or all flagged as suspicious/instant).' };
  let pts = Math.min(2, visits.meaningfulCount);
  const parts = [`${visits.meaningfulCount} genuine visit(s)`];
  if (visits.orderConverted) { pts += 2; parts.push('at least one led to an order'); }
  pts = clamp(pts, 0, max);
  return { points: pts, explanation: parts.join(', ') + '.' };
}

function scoreSchemeParticipation(count, cfg) {
  const max = cfg.maxPoints;
  const points = Math.min(max, count);
  return { points, explanation: count > 0 ? `Accepted ${count} scheme item(s) in the period.` : 'No scheme participation in the period.' };
}

function scoreConfirmationCompliance(confirmation, cfg) {
  const max = cfg.maxPoints;
  const confirmed = confirmation?.confirmed || 0, disputed = confirmation?.disputed || 0;
  if (confirmed > 0) return { points: max, explanation: `Confirmed ${confirmed === 1 ? 'its account statement' : `${confirmed} account statements`} in the period.` };
  if (disputed > 0) return { points: Math.min(max, 1), explanation: `Answered the account statement in the period but raised a difference (${disputed}).` };
  return { points: 0, explanation: 'No account statement confirmed in the period (no points taken off).' };
}

function scoreReturnsAdjustment(f, cfg) {
  const min = cfg.minPoints; 
  if (f.period.salesValue <= 0 || f.period.creditNoteValue <= 0) return { points: 0, explanation: 'No credit notes/returns in the period.' };
  const ratio = f.period.creditNoteValue / f.period.salesValue;
  const points = Math.round(clamp(-ratio * 20, min, 0)); 
  return { points, explanation: `${inr(f.period.creditNoteValue)} in credit notes/returns (${Math.round(ratio * 100)}% of gross sales).` };
}

function scoreRiskAdjustment(creditRow, cfg) {
  const min = cfg.minPoints;
  if (!creditRow) return { points: 0, explanation: 'No outstanding/risk data on record.' };
  const parts = [];
  let points = 0;
  const bucket90 = Math.min(creditRow.buckets?.['90+'] || 0, Math.max(creditRow.outstanding || 0, 0));
  if (bucket90 > 0) { const d = Math.round(clamp(-(bucket90 / Math.max(creditRow.outstanding, 1)) * 12, -12, 0)); points += d; parts.push(`${inr(bucket90)} overdue 90+ days (${d})`); }
  if (creditRow.activeHolds > 0) { points -= 3; parts.push(`${creditRow.activeHolds} active payment hold(s) (-3)`); }
  points = clamp(points, min, 0);
  return { points, explanation: parts.length ? parts.join('; ') : 'No severe overdue/hold signal.' };
}

function normalizeComponentCfg(c) {
  return {
    componentKey: c.componentKey || c.component_key,
    label: c.label,
    maxPoints: c.maxPoints ?? c.max_points,
    minPoints: c.minPoints ?? c.min_points ?? 0,
    active: c.active === 0 ? false : c.active,
  };
}

export function calculateScore({ facts, allNetSales, creditRow, visits, schemeCount, components, confirmation = null }) {
  const cfgByKey = new Map(components.map((c) => { const n = normalizeComponentCfg(c); return [n.componentKey, n]; }));
  const get = (key) => cfgByKey.get(key) || DEFAULT_COMPONENTS.find((d) => d.componentKey === key);

  const scorers = {
    net_sales_contribution: () => scoreNetSales(facts, allNetSales, get('net_sales_contribution')),
    payment_discipline: () => scorePaymentDiscipline(creditRow, get('payment_discipline')),
    growth: () => scoreGrowth(facts, get('growth')),
    purchase_consistency: () => scoreConsistency(facts, get('purchase_consistency')),
    category_breadth: () => scoreCategoryBreadth(facts, get('category_breadth')),
    avatar_adoption: () => scoreAvatarAdoption(facts, get('avatar_adoption')),
    relationship_longevity: () => scoreLongevity(facts, get('relationship_longevity')),
    engagement: () => scoreEngagement(visits, get('engagement')),
    scheme_participation: () => scoreSchemeParticipation(schemeCount || 0, get('scheme_participation')),
    confirmation_compliance: () => scoreConfirmationCompliance(confirmation, get('confirmation_compliance')),
    returns_adjustment: () => scoreReturnsAdjustment(facts, get('returns_adjustment')),
    risk_adjustment: () => scoreRiskAdjustment(creditRow, get('risk_adjustment')),
  };

  const componentScores = [];
  let total = 0;
  for (const def of DEFAULT_COMPONENTS) {
    const cfg = get(def.componentKey);
    if (cfg && cfg.active === false) continue;
    const result = scorers[def.componentKey]();
    total += result.points;
    componentScores.push({ key: def.componentKey, label: def.label, points: result.points, maxPoints: cfg?.maxPoints ?? def.maxPoints, minPoints: cfg?.minPoints ?? def.minPoints, explanation: result.explanation });
  }
  total = clamp(total, 0, 100);
  return { totalScore: Math.round(total * 10) / 10, componentScores };
}
