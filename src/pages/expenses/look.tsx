import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../priceBook/priceBook.css';
import './look.css';
import { Btn, Seg, Empty, Spinner, Pill } from '../priceBook/ui';
import { firmShort, firmTag, useCompany, useFirmButtons } from '../../app/company';

export { Btn, Seg, Empty, Spinner, Pill };


export type Period = 'month' | 'last' | 'q' | 'fy' | 'lastfy' | 'custom';
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fyStartIso = (now = new Date()) => `${now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1}-04-01`;
export function rangeOf(p: Period, custom: { from: string; to: string }, now = new Date()) {
  if (p === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
  if (p === 'last') return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
  if (p === 'q') return { from: iso(new Date(now.getTime() - 90 * 864e5)), to: iso(now) };
  if (p === 'fy') return { from: fyStartIso(now), to: iso(now) };
  if (p === 'lastfy') { const y = Number(fyStartIso(now).slice(0, 4)) - 1; return { from: `${y}-04-01`, to: `${y + 1}-03-31` }; }
  return custom;
}
export const PERIODS: { key: Period; label: string }[] = [
  { key: 'month', label: 'This month' }, { key: 'last', label: 'Last month' }, { key: 'q', label: 'Last 90 days' },
  { key: 'fy', label: 'This year (from April)' }, { key: 'lastfy', label: 'Last year' }, { key: 'custom', label: 'Dates' },
];

export function usePeriod(start: Period = 'fy') {
  const [period, setPeriod] = useState<Period>(start);
  const [custom, setCustom] = useState(() => rangeOf('fy', { from: '', to: '' }));
  const { from, to } = useMemo(() => rangeOf(period, custom), [period, custom]);
  return { period, setPeriod, custom, setCustom, from, to };
}


export const lakh = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const v = Number(n); const a = Math.abs(v); const s = v < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  return `${s}₹${Math.round(a).toLocaleString('en-IN')}`;
};
export const n0 = (n: any) => (n == null || !Number.isFinite(Number(n)) ? '—' : Math.round(Number(n)).toLocaleString('en-IN'));
export const day = (s?: string | null) => {
  if (!s) return '—';
  const c = s.replace(/-/g, '');
  return new Date(`${c.slice(0, 4)}-${c.slice(4, 6)}-${c.slice(6, 8)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
const monthOnly = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(4, 6)) - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
export const monthShort = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(4, 6)) - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });


export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'mute';
export const toneColor = (t?: Tone | null) => (t === 'ok' ? 'var(--ok)' : t === 'warn' ? 'var(--warn)' : t === 'bad' ? 'var(--bad)' : t === 'info' ? 'var(--accent-text)' : t === 'mute' ? 'var(--text-3)' : undefined);

export const bandTone = (b?: string | null): Tone => (b === 'good' || b === 'great' ? 'ok' : b === 'watch' || b === 'warn' ? 'warn' : b === 'over' || b === 'bad' ? 'bad' : 'mute');

export function Fact({ value, label, tone, title }: { value: React.ReactNode; label: React.ReactNode; tone?: Tone | null; title?: string }) {
  return <div className="pb-fact" title={title}><b style={{ color: toneColor(tone) }}>{value}</b><span>{label}</span></div>;
}

export function Hero<T extends string>({ eyebrow = 'Expenses & Service Cost', title, sub, facts, tabs, tab, onTab }: {
  eyebrow?: string; title: string; sub: React.ReactNode; facts?: React.ReactNode;
  tabs?: { key: T; label: React.ReactNode; count?: number }[]; tab?: T; onTab?: (t: T) => void;
}) {
  return (
    <header className="pb-hero" style={tabs ? undefined : { paddingBottom: 18 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div className="pb-eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
          <p className="pb-hero-sub">{sub}</p>
        </div>
        {facts && <div className="pb-facts" style={{ marginTop: 4 }}>{facts}</div>}
      </div>
      {tabs && (
        <nav className="pb-tabs">
          {tabs.map((t) => <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => onTab?.(t.key)}>{t.label}{t.count ? <span className="pb-count">{t.count}</span> : null}</button>)}
        </nav>
      )}
    </header>
  );
}

/** 'all', or one firm's key. */
export type Firm3 = string;
export const firm3Of = (f: string | null | undefined): Firm3 => firmTag(f || '') || 'all';
export const firmName = (f: Firm3 | null | undefined) => (!f || f === 'all' || f === 'both' || f === 'combined' ? 'All firms' : firmShort(f));
/** The firm buttons. Nothing is drawn when there is only one firm. */
export function FirmSeg({ value, onChange }: { value: Firm3; onChange: (f: Firm3) => void }) {
  const options = useFirmButtons();
  return options.length ? <Seg<Firm3> value={value} onChange={onChange} options={options} /> : null;
}
/** For a page part that always works on one firm: follows the page's choice, else the first firm. */
export function useOneFirm(company: Firm3): [Firm3, (f: Firm3) => void, { key: string; label: string }[]] {
  const buttons = useFirmButtons().filter((f) => f.key !== 'all');
  const first = useCompany((s) => s.firms.find((f) => !f.hidden)?.key || '');
  const [co, setCo] = useState<Firm3>(company === 'all' ? '' : company);
  useEffect(() => { if (company !== 'all') setCo(company); }, [company]);
  return [co || first, setCo, buttons];
}
// What was typed in a form stays here until it is saved or cancelled, so Back or another page does not lose it.
// "stamp" is when the record was last saved. A draft typed before somebody else saved the record is dropped, so it cannot wipe their work.
const drafts = new Map<string, { value: unknown; stamp: string }>();
export type DraftState = '' | 'kept' | 'dropped';
export function useDraft<T extends object>(key: string, start: () => T, stamp = ''): [T, (next: T | ((cur: T) => T)) => void, () => void, DraftState, () => void] {
  const first = useState(() => { const d = drafts.get(key); return { d: d && d.stamp === stamp ? d : null, old: !!d && d.stamp !== stamp }; })[0];
  const [value, setValue] = useState<T>(() => (first.d?.value as T) || start());
  const [typed, setTyped] = useState(!!first.d);
  const [state, setState] = useState<DraftState>(first.d ? 'kept' : first.old ? 'dropped' : '');
  const seen = useRef(stamp);
  const set = useCallback((next: T | ((cur: T) => T)) => { setTyped(true); setValue(next); }, []);
  useEffect(() => { if (!typed) drafts.delete(key); else if (seen.current === stamp) drafts.set(key, { value, stamp }); }, [key, typed, value, stamp]);
  useEffect(() => {
    if (seen.current === stamp) return;
    seen.current = stamp; drafts.delete(key); setState(typed ? 'dropped' : ''); setTyped(false); setValue(start());
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!typed) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [typed]);
  const clear = useCallback(() => { drafts.delete(key); setTyped(false); setState(''); }, [key]);
  const discard = () => { clear(); setValue(start()); };
  return [value, set, clear, state, discard];
}
/** Says when a form shows what was typed earlier and not saved, or why that is gone. */
export function DraftNote({ state, onDiscard }: { state: DraftState; onDiscard: () => void }) {
  if (!state) return null;
  return (
    <div role="status" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', color: 'var(--warn)', fontSize: 'var(--t-sm)' }}>
      {state === 'kept' ? <>Unsaved draft: this is what you typed earlier. <Btn small tone="ghost" onClick={onDiscard}>Discard</Btn></>
        : 'This bill was saved by somebody after you started typing, so your unsaved draft was dropped. These are the saved details.'}
    </div>
  );
}
/** One broken tab shows a message; the rest of the page stays. */
export class TabGuard extends React.Component<{ children: React.ReactNode; name: string }, { failed: string }> {
  state = { failed: '' };
  static getDerivedStateFromError() { return { failed: 'yes' }; }
  componentDidUpdate(prev: { name: string }) { if (prev.name !== this.props.name && this.state.failed) this.setState({ failed: '' }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="pb-card" style={{ padding: 14, color: 'var(--bad)' }}>This part could not be shown. Pick another tab or date, or <button type="button" className="pb-btn pb-btn-quiet pb-btn-sm" onClick={() => this.setState({ failed: '' })}>try again</button></div>;
  }
}

export function PeriodBar({ p, firm, setFirm, busy, periods = PERIODS, children }: {
  p: ReturnType<typeof usePeriod>; firm?: Firm3; setFirm?: (f: Firm3) => void; busy?: boolean; periods?: { key: Period; label: string }[]; children?: React.ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      <Seg<Period> value={p.period} onChange={p.setPeriod} options={periods} />
      {p.period === 'custom' && (
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="date" className="pb-input" style={{ width: 150 }} value={p.custom.from} onChange={(e) => p.setCustom({ ...p.custom, from: e.target.value })} />
          <span style={{ color: 'var(--text-3)' }}>to</span>
          <input type="date" className="pb-input" style={{ width: 150 }} value={p.custom.to} onChange={(e) => p.setCustom({ ...p.custom, to: e.target.value })} />
        </span>
      )}
      {firm && setFirm && <FirmSeg value={firm} onChange={setFirm} />}
      {children}
      {busy && <span className="pb-spin" />}
    </div>
  );
}

export function Card({ title, sub, right, children, pad = false, style }: { title?: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; pad?: boolean; style?: React.CSSProperties }) {
  return (
    <section className="pb-card" style={style}>
      {(title || right) && <div className="pb-card-h"><div>{title && <h3>{title}</h3>}{sub && <p>{sub}</p>}</div>{right}</div>}
      {pad ? <div style={{ padding: '12px 16px 16px' }}>{children}</div> : children}
    </section>
  );
}

export function Headline({ eyebrow, value, tone, sentence, facts }: { eyebrow: React.ReactNode; value: React.ReactNode; tone?: Tone | null; sentence?: React.ReactNode; facts?: React.ReactNode }) {
  return (
    <section className="pb-card" style={{ padding: 20, backgroundImage: 'var(--sig-soft)', display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'flex-end' }}>
        <div style={{ minWidth: 0 }}>
          <div className="pb-eyebrow">{eyebrow}</div>
          <div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 'clamp(34px, 8vw, 56px)', lineHeight: 1, letterSpacing: '-0.03em', color: toneColor(tone), marginTop: 6 }}>{value}</div>
          {sentence && <div style={{ marginTop: 8, fontSize: 'var(--t-md)', color: 'var(--text-2)', maxWidth: 640 }}>{sentence}</div>}
        </div>
        {facts && <div className="pb-facts" style={{ marginTop: 0 }}>{facts}</div>}
      </div>
    </section>
  );
}

export function Note({ tone, children }: { tone?: 'warn' | 'bad' | 'ok'; children: React.ReactNode }) {
  return <div className={`pb-note${tone ? ` ${tone}` : ''}`}>{children}</div>;
}

export function LoadingBooks({ loading }: { loading?: string[] | null }) {
  if (!loading?.length) return null;
  return <Note tone="warn"><b>Older books still loading</b> ({loading.join(', ')}): their bills are not in these figures yet. Open this again in a few minutes for the full year.</Note>;
}

export function Foot({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)', padding: '8px 16px 12px' }}>{children}</div>;
}

export function Bar({ pct, tone }: { pct: number; tone?: Tone }) {
  return <div className="pb-bar"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: toneColor(tone) }} /></div>;
}

export function useMore<T>(rows: T[], first = 50, step = 200) {
  const [n, setN] = useState(first);
  const shown = rows.slice(0, n);
  const left = rows.length - shown.length;
  const more = left > 0 ? <div style={{ padding: '10px 16px' }}><Btn small onClick={() => setN(n + step)}>Show more ({left.toLocaleString('en-IN')} left)</Btn></div> : null;
  return { shown, more, reset: () => setN(first) };
}

export function MonthBars({ months, fmt = lakh, height = 140, tone }: {
  months: { month: string; value: number; last?: number | null; forecast?: boolean; partial?: boolean; tone?: Tone | null }[];
  fmt?: (n: number) => string; height?: number; tone?: Tone;
}) {
  const [hi, setHi] = useState<number | null>(null);
  const max = Math.max(1, ...months.map((m) => Math.max(m.value || 0, m.last || 0)));
  const n = months.length;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(18px, 1fr))`, gap: 6, alignItems: 'end', height: height + 34, padding: '8px 16px 4px', overflowX: 'auto' }} onMouseLeave={() => setHi(null)}>
      {months.map((m, i) => {
        const h = Math.round(((m.value || 0) / max) * height);
        const lh = m.last != null ? Math.round((m.last / max) * height) : null;
        const color = toneColor(m.tone ?? tone) || 'var(--accent)';
        const on = hi === i;
        const note = m.forecast ? 'forecast' : m.partial ? 'month not over' : '';
        const say = `${monthShort(m.month)}: ${fmt(m.value || 0)}${m.last != null ? `, last year ${fmt(m.last)}` : ''}${note ? ` (${note})` : ''}`;
        const side: React.CSSProperties = i < n / 3 ? { left: 0 } : i >= n - n / 3 ? { right: 0 } : { left: '50%', transform: 'translateX(-50%)' };
        return (
          <div key={m.month} style={{ position: 'relative', display: 'grid', gridTemplateRows: `${height}px auto`, gap: 4, minWidth: 18, cursor: 'default', outline: 'none' }}
            tabIndex={0} aria-label={say} onMouseEnter={() => setHi(i)} onFocus={() => setHi(i)} onBlur={() => setHi(null)} onClick={() => setHi(on ? null : i)}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', borderRadius: 4, background: on ? 'var(--surface-2)' : undefined }}>
              <div style={{ width: '70%', height: Math.max(2, h), borderRadius: '4px 4px 0 0', background: m.forecast ? `repeating-linear-gradient(135deg, ${color} 0 3px, transparent 3px 7px)` : color, opacity: hi != null && !on ? 0.45 : m.partial ? 0.6 : 1, border: m.forecast ? `1px dashed ${color}` : undefined, transition: 'opacity .12s' }} />
              {lh != null && <div style={{ position: 'absolute', left: '8%', right: '8%', bottom: lh, height: 2, background: 'var(--text-3)', opacity: 0.7 }} />}
            </div>
            {on && (
              <div role="tooltip" style={{ position: 'absolute', zIndex: 3, top: Math.max(0, height - h - (m.last != null ? 58 : 44)), ...side, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 14px rgba(0,0,0,.14)', padding: '4px 8px', fontSize: 11, lineHeight: 1.35, whiteSpace: 'nowrap', pointerEvents: 'none', color: 'var(--text)' }}>
                <div style={{ color: 'var(--text-3)' }}>{monthShort(m.month)}{note ? ` · ${note}` : ''}</div>
                <div className="pb-num" style={{ fontWeight: 700, fontSize: 12 }}>{fmt(m.value || 0)}</div>
                {m.last != null && <div style={{ color: 'var(--text-3)' }}>last year {fmt(m.last)}</div>}
              </div>
            )}
            <div style={{ fontSize: 11, color: 'var(--text-3)', textAlign: 'center', whiteSpace: 'nowrap' }}>{months.length > 6 && i > 0 && m.month.slice(4, 6) !== '01' ? monthOnly(m.month) : monthShort(m.month)}</div>
          </div>
        );
      })}
    </div>
  );
}
