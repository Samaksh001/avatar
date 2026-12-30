import React, { useCallback, useEffect, useState } from 'react';
import type { RiskFlags, ReviewDecision, MatchConfidence, MatchMethod, CostMethod, VersionStatus, PricingVersion, RowEdit } from '../../types/pricing';
import { inr, numFmt, pct } from '../../utils/format';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { useAsync } from '../../app/useAsync';

export { FormulaPanel, NotConfiguredWarning } from '../market-intelligence/MIComponents';

export type RiskTone = 'red' | 'orange' | 'amber' | 'blue' | 'green' | 'purple' | 'yellow' | 'gray';

export const TONE_CHIP: Record<RiskTone, string> = {
  red: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-400',
  orange: 'bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-400',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400',
  green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400',
  purple: 'bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-400',
  yellow: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/50 dark:text-yellow-400',
  gray: 'bg-gray-100 text-gray-600 dark:bg-gray-800/50 dark:text-gray-400',
};

export const TONE_ROW: Record<RiskTone, string> = {
  red: 'bg-red-50/60 dark:bg-red-950/10',
  orange: 'bg-orange-50/60 dark:bg-orange-950/10',
  amber: 'bg-amber-50/60 dark:bg-amber-950/10',
  blue: 'bg-blue-50/60 dark:bg-blue-950/10',
  green: 'bg-emerald-50/60 dark:bg-emerald-950/10',
  purple: 'bg-purple-50/60 dark:bg-purple-950/10',
  yellow: 'bg-yellow-50/60 dark:bg-yellow-950/10',
  gray: '',
};

interface FlagMeta { label: string; tone: RiskTone }
export const RISK_FLAG_META: Record<keyof RiskFlags, FlagMeta> = {
  lossMaking: { label: 'Loss Making', tone: 'red' },
  marginRisk: { label: 'Margin Risk', tone: 'orange' },
  costIncreased: { label: 'Cost Increased', tone: 'amber' },
  costDecreased: { label: 'Cost Decreased', tone: 'blue' },
  locked: { label: 'Locked', tone: 'purple' },
  manualReviewRequired: { label: 'Needs Review', tone: 'yellow' },
  unmatched: { label: 'Unmatched', tone: 'gray' },
  underpriced: { label: 'Underpriced', tone: 'orange' },
  overpricingRisk: { label: 'Overpriced', tone: 'amber' },
  costUnknown: { label: 'Cost Unknown', tone: 'gray' },
  priceUpdateRequired: { label: 'Price Update Needed', tone: 'yellow' },
  multipleMatches: { label: 'Multiple Matches', tone: 'orange' },
  duplicateCode: { label: 'Duplicate Code', tone: 'red' },
  invalidPrice: { label: 'Invalid Price', tone: 'red' },
  bigPriceChange: { label: 'Big Price Change', tone: 'amber' },
  importedCostMismatch: { label: 'Excel vs Tally Cost', tone: 'amber' },
};

export function isHighProfit(marginPct: number | null | undefined, targetMarginPct: number | null | undefined): boolean {
  return marginPct != null && targetMarginPct != null && marginPct >= targetMarginPct + 15;
}

export function RiskBadge({ tone, label, title }: { tone: RiskTone; label: string; title?: string }) {
  return <span className={`chip text-[10px] font-semibold ${TONE_CHIP[tone]}`} title={title}>{label}</span>;
}

export function RiskBadgeGroup({ riskFlags, marginPct, targetMarginPct }: { riskFlags: RiskFlags; marginPct?: number | null; targetMarginPct?: number | null }) {
  const active = (Object.keys(RISK_FLAG_META) as (keyof RiskFlags)[]).filter((k) => riskFlags[k]);
  const highProfit = isHighProfit(marginPct, targetMarginPct);
  if (active.length === 0 && !highProfit) return <span className="text-[var(--text-4)] text-xs">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {highProfit && <RiskBadge tone="green" label="High Profit" title={`Margin ${numFmt(marginPct ?? 0, 1)}% is 15+ pts above the ${numFmt(targetMarginPct ?? 0, 1)}% target`} />}
      {active.map((k) => <RiskBadge key={k} tone={RISK_FLAG_META[k].tone} label={RISK_FLAG_META[k].label} />)}
    </div>
  );
}

const DOMINANT_ORDER: (keyof RiskFlags)[] = ['lossMaking', 'marginRisk', 'unmatched', 'manualReviewRequired', 'costIncreased', 'costDecreased'];
export function dominantRiskTone(riskFlags: RiskFlags, marginPct?: number | null, targetMarginPct?: number | null): { tone: RiskTone; label: string } | null {
  for (const k of DOMINANT_ORDER) if (riskFlags[k]) return { tone: RISK_FLAG_META[k].tone, label: RISK_FLAG_META[k].label };
  if (riskFlags.locked) return { tone: 'purple', label: 'Locked' };
  if (isHighProfit(marginPct, targetMarginPct)) return { tone: 'green', label: 'High Profit' };
  return null;
}
export function dominantRowClass(riskFlags: RiskFlags, marginPct?: number | null, targetMarginPct?: number | null): string {
  const d = dominantRiskTone(riskFlags, marginPct, targetMarginPct);
  return d ? TONE_ROW[d.tone] : '';
}

const REVIEW_TONE: Record<ReviewDecision, RiskTone> = {
  Draft: 'gray', 'Needs Review': 'yellow', Suggested: 'blue', Approved: 'green', Rejected: 'red', Ignored: 'gray', Locked: 'purple',
};
export function ReviewStatusBadge({ status }: { status: ReviewDecision }) {
  return <RiskBadge tone={REVIEW_TONE[status] || 'gray'} label={status} />;
}

const VERSION_TONE: Record<VersionStatus, RiskTone> = { Draft: 'gray', Active: 'green', Archived: 'gray' };
export function VersionStatusBadge({ status }: { status: VersionStatus }) {
  return <RiskBadge tone={VERSION_TONE[status] || 'gray'} label={status} />;
}

const CONFIDENCE_TONE: Record<MatchConfidence, RiskTone> = { High: 'green', Medium: 'amber', Low: 'orange', None: 'gray' };
export function MatchConfidenceBadge({ value }: { value: MatchConfidence }) {
  return <RiskBadge tone={CONFIDENCE_TONE[value] || 'gray'} label={value === 'None' ? 'Unmatched' : `${value} confidence`} />;
}

export const MATCH_METHOD_LABELS: Record<MatchMethod, string> = {
  remembered: 'Remembered from a previous import', code_exact: 'Exact code match', code_in_name: 'Code found in Tally name', name_exact: 'Exact name match',
  alias: 'Matched via alias', fuzzy_high: 'Fuzzy match (high similarity)', fuzzy_low: 'Fuzzy match (low similarity — verify)',
  category_match: 'Matched by stock group/category (single candidate)', multiple_matches: 'Multiple possible matches — needs a manual choice',
  manual: 'Manually matched', unmatched: 'No match found',
};
export function MatchMethodLabel({ value }: { value: MatchMethod }) {
  return <span className="text-xs text-[var(--text-3)]" title={MATCH_METHOD_LABELS[value]}>{MATCH_METHOD_LABELS[value] || value}</span>;
}

export const COST_METHOD_LABELS: Record<CostMethod, string> = {
  latest: 'Latest Purchase Cost', wavg3: 'Weighted Avg — last 3', wavg5: 'Weighted Avg — last 5', highest: 'Highest Recent Cost', manual: 'Manual Locked Cost',
};

export const EXPENSE_MODE_LABELS: Record<string, string> = {
  percentage: '% of cost (compounding buffer)', fixedPerUnit: 'Fixed ₹ per unit', fixedTotalByQty: 'Fixed lot total ÷ qty', fixedTotalByValue: 'Fixed lot total ÷ value',
};

export const ROUNDING_RULE_LABELS: Record<string, string> = {
  none: 'No rounding', nearest1: 'Nearest ₹1', nearest5: 'Nearest ₹5', nearest10: 'Nearest ₹10', nearest50: 'Nearest ₹50',
};

export function FormulaTag({ hint }: { hint: string }) {
  return <span className="ml-1 cursor-help text-violet-500 text-[11px] align-super" title={hint}>ƒ</span>;
}

export function MoneyCell({ value, className = '', compact = false }: { value: number | null | undefined; className?: string; compact?: boolean }) {
  return <span className={className}>{inr(value, { compact })}</span>;
}

export function PctCell({ value, goodAbove, warnAbove, className = '' }: { value: number | null | undefined; goodAbove?: number; warnAbove?: number; className?: string }) {
  let tone = '';
  if (value != null) {
    if (value < 0) tone = 'text-red-600 dark:text-red-400 font-semibold';
    else if (goodAbove != null && value >= goodAbove) tone = 'text-emerald-600 dark:text-emerald-400 font-semibold';
    else if (warnAbove != null && value < warnAbove) tone = 'text-amber-600 dark:text-amber-400 font-semibold';
  }
  return <span className={`${tone} ${className}`}>{pct(value)}</span>;
}

export function PricingKpi({ label, value, sub, tone = 'blue', formula }: { label: string; value: string; sub?: string; tone?: RiskTone | 'ink'; formula?: string }) {
  const card: Record<string, string> = {
    blue: 'border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20',
    green: 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20',
    purple: 'border-purple-200 dark:border-purple-900 bg-purple-50/50 dark:bg-purple-950/20',
    amber: 'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20',
    orange: 'border-orange-200 dark:border-orange-900 bg-orange-50/50 dark:bg-orange-950/20',
    red: 'border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20',
    yellow: 'border-yellow-200 dark:border-yellow-900 bg-yellow-50/50 dark:bg-yellow-950/20',
    gray: 'border-[var(--border)]', ink: 'border-[var(--border)]',
  };
  const text: Record<string, string> = {
    blue: 'text-blue-700 dark:text-blue-300', green: 'text-emerald-700 dark:text-emerald-300',
    purple: 'text-purple-700 dark:text-purple-300', amber: 'text-amber-700 dark:text-amber-300',
    orange: 'text-orange-700 dark:text-orange-300', red: 'text-red-700 dark:text-red-300',
    yellow: 'text-yellow-700 dark:text-yellow-300', gray: 'text-[var(--text-2)]', ink: 'text-[var(--text)]',
  };
  return (
    <div className={`rounded-xl border p-3.5 ${card[tone] || card.blue}`}>
      <p className="text-[11px] font-semibold text-[var(--text-3)] mb-1 leading-tight">{label}{formula && <FormulaTag hint={formula} />}</p>
      <p className={`text-xl font-bold ${text[tone] || text.blue}`}>{value}</p>
      {sub && <p className="text-[10px] text-[var(--text-4)] mt-0.5">{sub}</p>}
    </div>
  );
}

export function useVersionSelector(firm: string) {
  const { data: versions, loading, error, reload } = useAsync(() => pricingRepo.versions(firm), [firm]);
  const [versionId, setVersionId] = useState<number | null>(null);

  useEffect(() => { setVersionId(null); }, [firm]);
  useEffect(() => {
    if (versions && versionId == null && versions.length > 0) {
      const active = versions.find((v) => v.status === 'Active') || versions[0];
      setVersionId(active.id);
    }
  }, [versions, versionId]);

  return { versions: versions || [], versionId, setVersionId, loading, error, reload };
}

export function VersionPicker({ versions, value, onChange }: { versions: PricingVersion[]; value: number | null; onChange: (id: number) => void }) {
  if (versions.length === 0) return <span className="text-xs text-[var(--text-4)]">No price lists yet</span>;
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
      {versions.map((v) => (
        <option key={v.id} value={v.id}>
          {v.category || `v${v.version_number}`} ({v.row_count} rows, updated {new Date(v.import_date).toLocaleDateString('en-IN')})
        </option>
      ))}
    </select>
  );
}

export function usePendingEdits(fieldMap: Record<string, string>) {
  const [pending, setPending] = useState<Map<number, Record<string, any>>>(new Map());
  const [dirty, setDirty] = useState<Set<string>>(new Set());

  const stage = useCallback((rowId: number, field: string, value: any) => {
    setPending((m) => { const n = new Map(m); n.set(rowId, { ...(n.get(rowId) || {}), [field]: value }); return n; });
    setDirty((s) => { const n = new Set(s); n.add(`${rowId}::${field}`); return n; });
  }, []);
  const clear = useCallback(() => { setPending(new Map()); setDirty(new Set()); }, []);
  const asEdits = useCallback((): RowEdit[] => [...pending.entries()].map(([rowId, patch]) => ({
    rowId, patch: Object.fromEntries(Object.entries(patch).map(([k, v]) => [fieldMap[k] || k, v])),
  })), [pending, fieldMap]);

  return { dirty, stage, clear, asEdits, count: pending.size };
}

export function SectionCard({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[var(--text-2)]">{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}
