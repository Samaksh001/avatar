export const OVERRIDE_FIELD_MAP = {
  risk: { overrideField: 'risk_score_override', label: 'Risk score', min: 0, max: 100 },
  opportunity: { overrideField: 'opportunity_score_override', label: 'Opportunity score', min: 0, max: 100 },
  credit: { overrideField: 'credit_limit', label: 'Credit limit', min: 0, max: null },
  prestige: { overrideField: 'prestige_score_override', label: 'Prestige score', min: 0, max: 100 },
};

const WEIGHT_FIELD_BOUNDS = {
  riskOutstandingMaxPts: { min: 0, max: 100 },
  riskInactiveMaxPts: { min: 0, max: 100 },
  riskLowRepeatPts: { min: 0, max: 100 },
  riskOutstandingOverHalfSalesPts: { min: 0, max: 100 },
  oppWholesaleGapMaxPts: { min: 0, max: 100 },
  oppLowPenetrationPts: { min: 0, max: 100 },
  oppActiveBuyerPts: { min: 0, max: 100 },
  oppBroadBasketPts: { min: 0, max: 100 },
  oppFrequentBuyerPts: { min: 0, max: 100 },
  creditLimitSalesPct: { min: 0, max: 100 },
  creditLimitDays: { min: 1, max: 365 },
  creditLimitTopDays: { min: 1, max: 365 },
  creditLimitTopPayPct: { min: 0, max: 100 },
  creditLimitMonths: { min: 0.5, max: 24 },
  creditLimitCollectionFloorPct: { min: 0, max: 100 },
};

export const RETIRED_WEIGHT_FIELDS = new Set(['creditLimitRiskDiscountPerPt']);
export const REQUIRED_WEIGHT_FIELDS = Object.keys(WEIGHT_FIELD_BOUNDS);

export function validateScoreWeights(patch) {
  const errors = [];
  if (!patch || typeof patch !== 'object') return { ok: false, errors: [{ field: null, message: 'No weights provided.' }] };
  for (const key of Object.keys(patch)) {
    if (key in WEIGHT_FIELD_BOUNDS || RETIRED_WEIGHT_FIELDS.has(key)) continue;
    errors.push({ field: key, message: `Unknown weight field "${key}" -- not part of the Risk/Opportunity/Credit formula.` });
  }
  for (const [key, bounds] of Object.entries(WEIGHT_FIELD_BOUNDS)) {
    if (!(key in patch)) continue; 
    const raw = patch[key];
    const n = Number(raw);
    if (raw === null || raw === undefined || raw === '' || !Number.isFinite(n)) {
      errors.push({ field: key, message: `${key} must be a real number (got ${JSON.stringify(raw)}).` });
      continue;
    }
    if (Number.isNaN(n)) { errors.push({ field: key, message: `${key} is not a number.` }); continue; }
    if (n < bounds.min) errors.push({ field: key, message: `${key} cannot be negative (minimum ${bounds.min}).` });
    if (n > bounds.max) errors.push({ field: key, message: `${key} is above the maximum allowed (${bounds.max}).` });
  }
  return { ok: errors.length === 0, errors };
}

export function validateTierDefinitions(tiers) {
  const errors = [];
  const warnings = [];
  if (!Array.isArray(tiers) || tiers.length === 0) return { ok: false, errors: [{ field: null, message: 'At least one tier is required.' }], warnings: [] };

  const seenKeys = new Set();
  const seenOrders = new Set();
  const bands = [];
  for (const t of tiers) {
    const key = t.tier_key ?? t.tierKey;
    const order = t.tier_order ?? t.tierOrder;
    const min = Number(t.min_score ?? t.minScore);
    const max = Number(t.max_score ?? t.maxScore);
    const rawGates = t.gates ?? (typeof t.gates_json === 'string' ? JSON.parse(t.gates_json || '{}') : t.gates_json) ?? {};
    if (!key) { errors.push({ field: 'tier_key', message: 'A tier is missing tier_key.' }); continue; }
    if (seenKeys.has(key)) errors.push({ field: key, message: `Duplicate tier_key "${key}".` });
    seenKeys.add(key);
    if (order === undefined || order === null || !Number.isFinite(Number(order))) {
      errors.push({ field: key, message: `Tier "${key}" is missing a valid tier_order.` });
    } else {
      if (seenOrders.has(order)) errors.push({ field: key, message: `Duplicate tier_order ${order} (shared with another tier).` });
      seenOrders.add(order);
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) { errors.push({ field: key, message: `Tier "${key}" has a non-numeric score range.` }); continue; }
    if (min < 0 || max > 100) errors.push({ field: key, message: `Tier "${key}" range (${min}-${max}) must sit within 0-100.` });
    if (min > max) errors.push({ field: key, message: `Tier "${key}" has min_score (${min}) greater than max_score (${max}) -- unreachable.` });
    bands.push({ key, min, max, order, gates: rawGates });
  }

  for (const t of bands) {
    const blocker = bands.find((h) => h.order > t.order && h.min <= t.min && h.max >= t.max && Object.keys(h.gates || {}).length === 0);
    if (blocker) errors.push({ field: t.key, message: `Tier "${t.key}" (${t.min}-${t.max}) can never be reached -- tier "${blocker.key}" (${blocker.min}-${blocker.max}) has no gates and fully covers this range at a higher priority.` });
  }

  const sorted = [...bands].sort((a, b) => a.min - b.min);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (a.max < b.min && b.min - a.max > 1) warnings.push({ field: a.key, message: `Gap between tier "${a.key}" (ends ${a.max}) and tier "${b.key}" (starts ${b.min}) -- scores ${a.max + 1}-${b.min - 1} fall in no tier (they'll resolve to the lowest-order tier by fallback).` });
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function validateOverrideValue(field, rawValue) {
  const cfg = OVERRIDE_FIELD_MAP[field];
  if (!cfg) return { ok: false, errors: [{ field: 'field', message: `Unknown formula field: ${field}` }] };
  if (rawValue === null || rawValue === undefined || rawValue === '') return { ok: true, errors: [], value: null }; 
  const n = Number(rawValue);
  const errors = [];
  if (!Number.isFinite(n)) errors.push({ field, message: `"${rawValue}" is not a valid number.` });
  else {
    if (cfg.min != null && n < cfg.min) errors.push({ field, message: `${cfg.label} cannot be below ${cfg.min} (got ${n}).` });
    if (cfg.max != null && n > cfg.max) errors.push({ field, message: `${cfg.label} cannot be above ${cfg.max} (got ${n}).` });
  }
  return { ok: errors.length === 0, errors, value: errors.length === 0 ? n : null };
}

export function safeDivide(numerator, denominator, fallback = 0) {
  const n = Number(numerator), d = Number(denominator);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return fallback;
  const result = n / d;
  return Number.isFinite(result) ? result : fallback;
}
export function isSafeNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) && !Number.isNaN(n);
}
