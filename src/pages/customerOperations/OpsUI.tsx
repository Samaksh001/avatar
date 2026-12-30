import React from 'react';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';


export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'accent' | 'neutral';

const TONE_TEXT: Record<Tone, string> = {
  ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', info: 'var(--info)',
  accent: 'var(--accent-text)', neutral: 'var(--text-3)',
};
const TONE_BG: Record<Tone, string> = {
  ok: 'var(--ok-bg)', warn: 'var(--warn-bg)', bad: 'var(--bad-bg)', info: 'var(--info-bg)',
  accent: 'var(--accent-soft-2)', neutral: 'var(--surface-3)',
};
const TONE_LINE: Record<Tone, string> = {
  ok: 'var(--ok-line)', warn: 'var(--warn-line)', bad: 'var(--bad-line)', info: 'var(--info-line)',
  accent: 'var(--accent-line)', neutral: 'var(--border)',
};

export function toneStyle(tone: Tone = 'neutral'): React.CSSProperties {
  return { background: TONE_BG[tone], color: TONE_TEXT[tone] };
}
export function toneLineStyle(tone: Tone = 'neutral'): React.CSSProperties {
  return { borderColor: TONE_LINE[tone], background: TONE_BG[tone], color: TONE_TEXT[tone] };
}
export function toneTextStyle(tone: Tone = 'neutral'): React.CSSProperties {
  return { color: TONE_TEXT[tone] };
}

export function Chip({ tone = 'neutral', children, className = '' }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={`chip ${className}`} style={toneStyle(tone)}>{children}</span>;
}

export function Banner({ error, notice }: { error?: string; notice?: string }) {
  if (!error && !notice) return null;
  const tone: Tone = error ? 'bad' : 'ok';
  return (
    <div className="charged rounded-lg border px-3 py-2 text-sm" style={toneLineStyle(tone)} role={error ? 'alert' : 'status'} aria-live="polite">
      {error || notice}
    </div>
  );
}

export function StatBand({ cells, loading }: {
  cells: { key: string; label: string; value: number | null; format?: (n: number) => string; sub?: string; tone?: Tone; onClick?: () => void }[];
  loading?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border sm:grid-cols-4 sm:divide-y-0"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      {cells.map((c, i) => {
        const t = c.tone || 'neutral';
        const body = (
          <>
            <span className="text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-4)' }}>{c.label}</span>
            <span className="mt-1 text-[length:var(--t-2xl)] font-bold tabular-nums" style={{ color: TONE_TEXT[t], fontFamily: 'var(--f-display)' }}>
              {loading ? '—' : (c.value == null ? '—' : (c.format ? <AnimatedNumber value={c.value} format={c.format} /> : <AnimatedNumber value={c.value} />))}
            </span>
            {c.sub && <span className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{c.sub}</span>}
          </>
        );
        return c.onClick ? (
          <button key={c.key} onClick={c.onClick} className="flex flex-col p-3.5 text-left transition-colors hover:bg-[var(--surface-2)]">{body}</button>
        ) : (
          <div key={c.key} className="flex flex-col p-3.5 text-left">{body}</div>
        );
      })}
    </div>
  );
}

export function ModuleViewSwitcher<G extends string>({ groups, active, onSelect }: {
  groups: { id: G; label: string }[]; active: G; onSelect: (id: G) => void;
}) {
  return (
    <nav className="module-view-switcher" aria-label="Service & replacements view groups">
      <span className="module-view-set">
        {groups.map((g) => (
          <button key={g.id} onClick={() => onSelect(g.id)} className={`module-view-link ${active === g.id ? 'is-active' : ''}`}>
            {g.label}
          </button>
        ))}
      </span>
    </nav>
  );
}

export function UnderlineTabs<T extends string>({ tabs, active, onSelect }: {
  tabs: { id: T; label: string }[]; active: T; onSelect: (id: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-0.5 border-b border-[var(--border)]">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onSelect(t.id)}
          className={`shrink-0 px-3.5 py-2.5 text-sm font-medium transition-colors ${active === t.id ? 'border-b-2 border-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function enterStyle(i: number): React.CSSProperties {
  return { ['--enter-i' as any]: Math.min(i, 12) };
}
