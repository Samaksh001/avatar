import type { GeoConfidence, GeoSource, GeoMetric, GeoLevel } from '../../types/geoMarket';

export const CONFIDENCE_COLORS: Record<GeoConfidence, string> = {
  High: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  Medium: 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  Low: 'bg-slate-100 text-slate-600 dark:bg-slate-800/50 dark:text-slate-400',
  Unknown: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
};

export const SOURCE_LABELS: Record<GeoSource, string> = {
  address_city_match: 'Address → City',
  name_city_match: 'Name → City',
  address_district_match: 'Address → District',
  name_district_match: 'Name → District',
  state_only: 'State only',
  route_fallback: 'Route clue',
  manual_override: 'Manual override',
  unknown: 'Unresolved',
};

export const CLASS_COLORS: Record<string, string> = {
  Strong: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  Average: 'bg-[var(--surface-3)] text-[var(--text-3)]',
  Weak: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
};

export const SUGGESTION_COLORS: Record<string, string> = {
  Push: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  Avoid: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  Caution: 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  Liquidate: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  Configure: 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
};

export const TREND_COLORS: Record<string, string> = {
  Rising: 'text-emerald-600', Stable: 'text-[var(--text-3)]', Declining: 'text-red-600', New: 'text-blue-600',
};

export const METRIC_OPTIONS: { value: GeoMetric; label: string }[] = [
  { value: 'sales', label: 'Avatar Sales' },
  { value: 'quantity', label: 'Avatar Quantity' },
  { value: 'retailers', label: 'Retailers Buying Avatar' },
  { value: 'products', label: 'Avatar Product Count' },
  { value: 'penetration', label: 'Penetration %' },
  { value: 'width', label: 'Width %' },
  { value: 'depth', label: 'Avg Depth' },
  { value: 'rangeKeeper', label: 'Range Keeper Presence %' },
  { value: 'opportunity', label: 'Opportunity Score' },
  { value: 'risk', label: 'Risk Score' },
];

export const LEVEL_OPTIONS: { value: GeoLevel; label: string }[] = [
  { value: 'city', label: 'City' },
  { value: 'district', label: 'District' },
];

export function scoreColor(score: number) {
  if (score >= 65) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 35) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

export function classFill(cls: string) {
  return cls === 'Strong' ? '#10b981' : cls === 'Weak' ? '#dc2626' : '#6366f1';
}
