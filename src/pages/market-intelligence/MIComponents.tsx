import React from 'react';
import type { PushAllowed, MarketSource, MarketConfidence } from '../../types/marketIntelligence';
import { PUSH_ALLOWED_COLORS, CONFIDENCE_COLORS, SOURCE_LABELS, scoreColor } from './miConstants';

export { StatusBadge } from '../product-intelligence/PIComponents';

export function PushAllowedBadge({ value }: { value: PushAllowed }) {
  return <span className={`chip text-[11px] font-semibold ${PUSH_ALLOWED_COLORS[value] || ''}`}>{value === 'Yes' ? 'Push OK' : value}</span>;
}

export function ConfidenceBadge({ value }: { value: MarketConfidence }) {
  return <span className={`chip text-[10px] ${CONFIDENCE_COLORS[value] || ''}`}>{value} confidence</span>;
}

export function SourceBadge({ value }: { value: MarketSource }) {
  return <span className="chip text-[10px] bg-[var(--surface-3)] text-[var(--text-3)]">{SOURCE_LABELS[value] || value}</span>;
}

export function ScoreCell({ score, factors }: { score: number; factors?: Record<string, any> }) {
  const factorText = factors
    ? Object.entries(factors).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') || 'none' : v}`).join('\n')
    : undefined;
  return (
    <span className={`font-semibold ${scoreColor(score)}`} title={factorText}>
      {score}
    </span>
  );
}

export function FormulaPanel({ formula }: { formula: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-3)] px-3 py-2.5 text-xs text-[var(--text-2)]">
      <span className="font-semibold text-[var(--text)]">Formula: </span>{formula}
    </div>
  );
}

export function NotConfiguredWarning() {
  return <span className="chip text-[10px] bg-[var(--warn-bg)] text-[var(--warn)]">PI status not configured</span>;
}
