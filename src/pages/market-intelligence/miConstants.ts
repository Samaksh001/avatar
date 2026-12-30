import type { PushAllowed, MarketSource, MarketConfidence } from '../../types/marketIntelligence';

export const PUSH_ALLOWED_COLORS: Record<PushAllowed, string> = {
  Yes: 'bg-[var(--ok-bg)] text-[var(--ok)]',
  Limited: 'bg-[var(--warn-bg)] text-[var(--warn)]',
  Careful: 'bg-[var(--warn-bg)] text-[var(--warn)]',
  No: 'bg-[var(--bad-bg)] text-[var(--bad)]',
  'Liquidation only': 'bg-[var(--surface-3)] text-[var(--text-2)]',
  Unknown: 'bg-[var(--surface-3)] text-[var(--text-3)]',
};

export const CONFIDENCE_COLORS: Record<MarketConfidence, string> = {
  High: 'bg-[var(--ok-bg)] text-[var(--ok)]',
  Medium: 'bg-[var(--warn-bg)] text-[var(--warn)]',
  Low: 'bg-[var(--surface-3)] text-[var(--text-3)]',
};

export const SOURCE_LABELS: Record<MarketSource, string> = {
  ledger_city: 'Ledger City',
  ledger_district: 'Ledger District',
  parsed_address: 'Parsed Address',
  ledger_group_route: 'Route Group',
  salesman_route: 'Salesman Route',
  manual_override: 'Manual Override',
  unknown: 'Unknown',
};

export const TREND_COLORS: Record<string, string> = {
  Rising: 'text-[var(--ok)]', Stable: 'text-[var(--text-3)]', Declining: 'text-[var(--bad)]', New: 'text-[var(--info)]',
};

export const MARKET_LEVEL_OPTIONS = [
  { value: 'marketLabel', label: 'Market (best available)' },
  { value: 'city', label: 'City' },
  { value: 'district', label: 'District' },
  { value: 'salesmenRoute', label: 'Salesperson Route' },
] as const;

export function scoreColor(score: number) {
  if (score >= 65) return 'text-[var(--ok)]';
  if (score >= 35) return 'text-[var(--warn)]';
  return 'text-[var(--bad)]';
}
