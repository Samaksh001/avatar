
export type PrestigeVisualToken = 'neutral' | 'silver' | 'gold' | 'blue' | 'purple' | 'graphite-gold';
export type PrestigeMovement = 'Promoted' | 'Maintained' | 'At Risk' | 'Demoted' | 'New' | 'Under Review' | 'Manually Overridden';

export interface TierDefinition {
  id: number;
  firm: string; 
  tier_key: string;
  tier_order: number;
  name: string;
  short_label: string | null;
  description: string | null;
  icon: string | null;
  visual_token: PrestigeVisualToken | null;
  min_score: number;
  max_score: number;
  min_relationship_months: number;
  gates_json: string;
  benefit_keys_json: string;
  review_frequency_days: number;
  active: number;
  retailerCount?: number;
}

export interface TierAssignment {
  id: number;
  firm: string;
  rule_scope: string;
  retailer_ledger_name: string;
  retailer_id: string;
  calculated_tier_key: string | null;
  approved_tier_key: string | null;
  score: number | null;
  previous_tier_key: string | null;
  movement: PrestigeMovement | null;
  tier_effective_date: string | null;
  next_review_date: string | null;
  override_id: number | null;
  last_calculated_at: string | null;
}

export interface ComponentScore {
  key: string;
  label: string;
  points: number;
  maxPoints: number;
  minPoints: number;
  explanation: string;
}

export interface PrestigeExplanation {
  summary: string;
  currentTier: string;
  calculatedTier: string;
  score: number;
  strongestFactors: { label: string; points: number; maxPoints: number; explanation: string }[];
  weakestFactors: { label: string; points: number; maxPoints: number; explanation: string }[];
  negativeAdjustments: { label: string; points: number; explanation: string }[];
  gatesFailed: string[];
  nextTier: { tierName: string; pointsNeeded: number; gateNotes: string[] } | null;
  recommendedActions: string[];
}

export interface TierOverride {
  id: number;
  firm: string;
  rule_scope: string;
  retailer_ledger_name: string;
  retailer_id: string;
  override_tier_key: string;
  reason: string;
  note: string | null;
  start_date: string;
  expiry_date: string;
  approved_by: string;
  status: 'active' | 'expired' | 'revoked';
  created_at: string;
}

export interface PrestigeDashboard {
  scope: string;
  totalRetailers: number;
  tierCounts: { tierKey: string; name: string; visualToken: PrestigeVisualToken; count: number }[];
  movementCounts: Record<string, number>;
  uncalculatedCount: number;
  recentlyPromoted: CompactAssignment[];
  recentlyDemoted: CompactAssignment[];
  atRiskList: CompactAssignment[];
  promotionCandidates: CompactAssignment[];
}
export interface CompactAssignment {
  firm: string; retailerLedgerName: string; retailerId: string;
  calculatedTier: string | null; approvedTier: string | null; score: number | null; movement: PrestigeMovement | null; updatedAt: string | null;
}

export interface ScoreComponent {
  id: number; firm: string; component_key: string; label: string;
  max_points: number; min_points: number; period: string; config_json: string; active: number;
}

export interface Benefit {
  id: number; benefit_key: string; name: string; description: string | null; category: string | null;
  requires_approval: number; firm_applicability: string; active: number;
}

export interface RetailerPrestigeDetail {
  ok: boolean;
  error?: string;
  ruleScope: string;
  assignment: TierAssignment | null;
  snapshot: any;
  explanation: PrestigeExplanation | null;
  history: any[];
  activeOverride: TierOverride | null;
  scoreOverride: { prestige_score_override: number | null; note: string | null; author: string; updated_at: string } | null;
  tiers: TierDefinition[];
  otherScopes: TierAssignment[];
}
