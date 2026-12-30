import React from 'react';
import { noOwnBrandCard } from '../../app/company';
import type { GeoConfidence, GeoSource } from '../../types/geoMarket';
import { CONFIDENCE_COLORS, SOURCE_LABELS, CLASS_COLORS, scoreColor } from './geoConstants';

export { StatusBadge } from '../product-intelligence/PIComponents';
export { FormulaPanel, NotConfiguredWarning } from '../market-intelligence/MIComponents';

export function ConfidenceBadge({ value }: { value: GeoConfidence }) {
  return <span className={`chip text-[10px] ${CONFIDENCE_COLORS[value] || ''}`}>{value}</span>;
}

export function SourceBadge({ value }: { value: GeoSource }) {
  return <span className="chip text-[10px]" style={{ background: 'var(--surface-3)', color: 'var(--text-3)' }}>{SOURCE_LABELS[value] || value}</span>;
}

export function ClassBadge({ value }: { value: string }) {
  return <span className={`chip text-[10px] ${CLASS_COLORS[value] || CLASS_COLORS.Average}`}>{value}</span>;
}

export function ScoreCell({ score, factors }: { score: number; factors?: Record<string, any> }) {
  const text = factors ? Object.entries(factors).map(([k, v]) => `${k}: ${Array.isArray(v) ? (v.join(', ') || 'none') : v}`).join('\n') : undefined;
  return <span className={`font-semibold ${scoreColor(score)}`} title={text}>{score}</span>;
}

type GeoTone = 'blue' | 'green' | 'violet' | 'amber' | 'red' | 'ink';
const TONE_TEXT: Record<GeoTone, string> = {
  blue: 'var(--info)', green: 'var(--ok)', violet: 'var(--accent-text)',
  amber: 'var(--warn)', red: 'var(--bad)', ink: 'var(--text)',
};
const TONE_BORDER: Record<GeoTone, string> = {
  blue: 'var(--info-line)', green: 'var(--ok-line)', violet: 'var(--accent-line)',
  amber: 'var(--warn-line)', red: 'var(--bad-line)', ink: 'var(--border)',
};
const TONE_BG: Record<GeoTone, string> = {
  blue: 'var(--info-bg)', green: 'var(--ok-bg)', violet: 'var(--accent-soft)',
  amber: 'var(--warn-bg)', red: 'var(--bad-bg)', ink: 'var(--surface)',
};

export function GeoKpi({ label, value, sub, tone = 'blue' }: { label: string; value: string; sub?: string; tone?: string }) {
  const t = (TONE_TEXT[tone as GeoTone] ? tone : 'blue') as GeoTone;
  if (noOwnBrandCard(label)) return null;
  return (
    <div className="rounded-[var(--r-md)] border p-3" style={{ borderColor: TONE_BORDER[t], background: TONE_BG[t] }}>
      <p className="mb-1 text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.08em] leading-tight" style={{ color: 'var(--text-4)' }}>{label}</p>
      <p className="text-[length:var(--t-xl)] font-bold tabular-nums" style={{ color: TONE_TEXT[t], fontFamily: 'var(--f-display)' }}>{value}</p>
      {sub && <p className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{sub}</p>}
    </div>
  );
}

export function GeoStatBand({ cells }: { cells: { label: string; value: string; sub?: string; tone?: string }[] }) {
  return (
    <div
      className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border sm:grid-cols-4 sm:divide-y-0"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}
    >
      {cells.map((c, i) => {
        const t = (TONE_TEXT[c.tone as GeoTone] ? c.tone : 'ink') as GeoTone;
        return (
          <div key={i} className="flex flex-col p-3.5">
            <span className="text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-4)' }}>{c.label}</span>
            <span className="mt-1 text-[length:var(--t-2xl)] font-bold tabular-nums" style={{ color: TONE_TEXT[t], fontFamily: 'var(--f-display)' }}>{c.value}</span>
            {c.sub && <span className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{c.sub}</span>}
          </div>
        );
      })}
    </div>
  );
}
