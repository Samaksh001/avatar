import React from 'react';
import type { PrestigeVisualToken, PrestigeMovement } from '../../types/retailerPrestige';

const TIER_STYLES: Record<PrestigeVisualToken, string> = {
  neutral: 'bg-[var(--surface-3)] text-[var(--text-2)] border-[var(--border)]',
  silver: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800/60 dark:text-slate-200 dark:border-slate-600',
  gold: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-700/50',
  blue: 'bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/30 dark:text-blue-300 dark:border-blue-700/50',
  purple: 'bg-purple-50 text-purple-800 border-purple-300 dark:bg-purple-950/30 dark:text-purple-300 dark:border-purple-700/50',
  'graphite-gold': 'bg-[var(--surface-invert)] text-amber-300 border-amber-700/60',
};

const MOVEMENT_ICON: Partial<Record<PrestigeMovement, string>> = {
  Promoted: '▲', Demoted: '▼', 'At Risk': '!', 'Under Review': '…',
};

export interface RetailerTierIdentityProps {
  tierName?: string | null;
  visualToken?: PrestigeVisualToken | null;
  score?: number | null;
  movement?: PrestigeMovement | null;
  firm?: string | null;
  showScore?: boolean;
  showFirm?: boolean;
  compact?: boolean;
  className?: string;
  title?: string; 
}

export function RetailerTierIdentity({ tierName, visualToken, score, movement, firm, showScore = true, showFirm = false, compact = false, className = '', title }: RetailerTierIdentityProps) {
  if (!tierName) {
    return <span className={`chip text-[11px] text-[var(--text-4)] ${className}`} title="No prestige calculation on record yet">Not scored</span>;
  }
  const style = TIER_STYLES[visualToken || 'neutral'] || TIER_STYLES.neutral;
  const icon = movement ? MOVEMENT_ICON[movement] : null;
  const tooltip = title || `${tierName}${score != null ? ` — score ${score}` : ''}${movement ? ` — ${movement}` : ''}${firm ? ` — ${firm}` : ''}`;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${style} ${className}`}
        title={tooltip}
      >
        {tierName}
        {showScore && score != null && <span className="opacity-70 tabular-nums">{score}</span>}
        {icon && <span aria-hidden="true">{icon}</span>}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${style} ${className}`}
      title={tooltip}
    >
      <span>{tierName}</span>
      {showScore && score != null && <span className="font-normal opacity-75 tabular-nums">· {score}</span>}
      {showFirm && firm && <span className="font-normal opacity-60">· {firm}</span>}
      {icon && <span aria-hidden="true" className="font-normal opacity-80">{icon} {movement}</span>}
    </span>
  );
}
