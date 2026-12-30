import React from 'react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import { inr } from '../../utils/format';

const PALETTE = [
  'var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)', 'var(--viz-5)', 'var(--viz-6)',
  'var(--viz-1-ink)', 'var(--viz-2-ink)', 'var(--viz-3-ink)', 'var(--viz-4-ink)', 'var(--viz-5-ink)', 'var(--viz-6-ink)',
];

const axisProps = { tick: { fontSize: 11, fill: 'var(--text-4)' }, axisLine: false, tickLine: false } as const;
const tip = (v: any) => inr(Number(v));
/** The mark carries the colour; the word stays in the text colour, so it can be read. */
const legendWord = (v: any) => <span style={{ color: 'var(--text-2)' }}>{v}</span>;

export function useReducedMotion() {
  const [reduced, setReduced] = React.useState(() => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
  });
  React.useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { return; }
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

function useMarkAnim() {
  const reduced = useReducedMotion();
  return { isAnimationActive: !reduced, animationDuration: 480, animationEasing: 'ease-out' as const };
}

export function ChartCard({ title, action, icon, children, height = 280 }: { title: string; action?: React.ReactNode; icon?: React.ReactNode; children: React.ReactNode; height?: number }) {
  return (
    <div className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      <div className="flex items-center gap-2 border-b px-[var(--card-p)] py-3" style={{ borderColor: 'var(--border-soft)' }}>
        {icon}
        <h3 className="flex-1 text-[length:var(--t-md)] font-bold" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{title}</h3>
        {action}
      </div>
      <div className="p-[var(--card-p)]" style={{ height: height + 32 }}>{children}</div>
    </div>
  );
}

export function Sparkline({ values, tone = 'var(--viz-1)', w = 92, h = 24 }: { values: number[]; tone?: string; w?: number; h?: number }) {
  if (!values || values.length < 2) return null;
  const min = Math.min(...values); const max = Math.max(...values);
  const span = max - min || 1;
  const step = w / (values.length - 1);
  const xy = values.map((v, i) => [i * step, h - 2 - ((v - min) / span) * (h - 4)] as const);
  const pts = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`);
  const traceLen = xy.reduce((sum, [x, y], i) => (i === 0 ? 0 : sum + Math.hypot(x - xy[i - 1][0], y - xy[i - 1][1])), 0);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden style={{ overflow: 'visible' }}>
      { }
      <polyline data-trace style={{ ['--trace-len' as any]: traceLen.toFixed(1) }}
        points={pts.join(' ')} fill="none" stroke={tone} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={pts[pts.length - 1].split(',')[0]} cy={pts[pts.length - 1].split(',')[1]} r={2} fill={tone}
        style={{ animation: 'fadein var(--dur-2) var(--ease) var(--dur-trace) backwards' }} />
    </svg>
  );
}

export function Ring({ value, max = 100, size = 68, thick = 6, label }: { value: number; max?: number; size?: number; thick?: number; label?: React.ReactNode }) {
  const r = (size - thick) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, (Number(value) / max) * 100));
  const tone = pct >= 75 ? 'var(--ok)' : pct >= 45 ? 'var(--viz-3)' : 'var(--bad)';
  return (
    <span className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={thick} />
        { }
        <circle data-arc style={{ ['--arc-len' as any]: c }}
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth={thick} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
      </svg>
      {label != null && (
        <span className="absolute text-[length:var(--t-md)] font-bold tabular-nums" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{label}</span>
      )}
    </span>
  );
}

export function Delta({ pct, goodWhenUp = true }: { pct: number | null | undefined; goodWhenUp?: boolean }) {
  if (pct == null || !Number.isFinite(pct)) return null;
  const up = pct >= 0;
  const good = goodWhenUp ? up : !up;
  return (
    <span className="inline-flex items-center gap-0.5 text-[length:var(--t-tiny)] font-semibold tabular-nums"
      style={{ color: pct === 0 ? 'var(--text-4)' : good ? 'var(--ok)' : 'var(--bad)' }}>
      {up ? '▲' : '▼'}{Math.abs(pct).toFixed(1)}%
    </span>
  );
}

export function BarSeries({ data, onClick, horizontal, mono }: { data: { name: string; value: number }[]; onClick?: (name: string) => void; horizontal?: boolean; mono?: boolean }) {
  const anim = useMarkAnim();
  if (horizontal) {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
          <CartesianGrid horizontal={false} stroke="var(--border)" />
          <XAxis type="number" {...axisProps} tickFormatter={(v) => inr(v)} />
          <YAxis type="category" dataKey="name" width={190} {...axisProps} interval={0} />
          <Tooltip formatter={tip} cursor={{ fill: 'rgba(39,72,232,.06)' }} />
          <Bar {...anim} dataKey="value" radius={[0, 5, 5, 0]} cursor={onClick ? 'pointer' : 'default'} onClick={(d: any) => onClick?.(d.name)}>
            {data.map((_, i) => <Cell key={i} fill={mono ? 'var(--accent)' : PALETTE[i % PALETTE.length]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ left: 4, right: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="name" {...axisProps} height={56} />
        <YAxis {...axisProps} tickFormatter={(v) => inr(v)} />
        <Tooltip formatter={tip} cursor={{ fill: 'rgba(39,72,232,.06)' }} />
        <Bar {...anim} dataKey="value" radius={[5, 5, 0, 0]} cursor={onClick ? 'pointer' : 'default'} onClick={(d: any) => onClick?.(d.name)}>
          {data.map((_, i) => <Cell key={i} fill={mono ? 'var(--accent)' : PALETTE[i % PALETTE.length]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function MultiLine({ data, series, onClick, curve = 'monotone', showDots = false }: { data: any[]; series: { key: string; label: string; color: string }[]; onClick?: (name: string) => void; curve?: 'linear' | 'monotone'; showDots?: boolean }) {
  const anim = useMarkAnim();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ left: 4, right: 8 }} onClick={(e: any) => { if (onClick && e?.activeLabel) onClick(e.activeLabel); }} style={onClick ? { cursor: 'pointer' } : undefined}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="name" {...axisProps} />
        <YAxis {...axisProps} tickFormatter={(v) => inr(v)} />
        <Tooltip formatter={tip} />
        <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendWord} />
        {series.map((s) => <Line key={s.key} {...anim} type={curve} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2.2} dot={showDots ? { r: 3 } : false} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function AreaTrend({ data, dataKey, color = 'var(--viz-1)', onClick, showDots = false, curve = 'monotone', everyTick = false }: { data: any[]; dataKey: string; color?: string; onClick?: (name: string) => void; showDots?: boolean; curve?: 'linear' | 'monotone'; everyTick?: boolean }) {
  const anim = useMarkAnim();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ left: 4, right: everyTick ? 24 : 8 }} onClick={(e: any) => { if (onClick && e?.activeLabel) onClick(e.activeLabel); }} style={onClick ? { cursor: 'pointer' } : undefined}>
        <defs>
          <linearGradient id={`g-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.3} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="name" {...axisProps} {...(everyTick ? { interval: 0, tick: { ...axisProps.tick, fontSize: 11 } } : {})} />
        <YAxis {...axisProps} tickFormatter={(v) => inr(v)} />
        <Tooltip formatter={tip} />
        <Area {...anim} connectNulls={false} type={curve} dataKey={dataKey} stroke={color} strokeWidth={2.2} fill={`url(#g-${dataKey})`}
          dot={showDots ? { r: 2.6, fill: 'var(--surface)', stroke: color, strokeWidth: 1.8 } : false}
          activeDot={showDots ? { r: 4, fill: 'var(--surface)', stroke: color, strokeWidth: 2 } : undefined} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, onClick, showLegend = true, centerLabel, centerSub }: {
  data: { name: string; value: number }[]; onClick?: (name: string) => void;
  showLegend?: boolean; centerLabel?: React.ReactNode; centerSub?: React.ReactNode;
}) {
  const anim = useMarkAnim();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie {...anim} data={data} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="82%" paddingAngle={2} onClick={(d: any) => onClick?.(d.name)} cursor={onClick ? 'pointer' : 'default'}>
          {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip formatter={tip} />
        {showLegend && <Legend wrapperStyle={{ fontSize: 11 }} formatter={legendWord} />}
        {centerLabel != null && (
          <text x="50%" y="46%" textAnchor="middle" dominantBaseline="middle" fill="var(--text)" fontFamily="var(--f-display)" fontSize="20" fontWeight="700">
            {centerLabel as any}
          </text>
        )}
        {centerSub != null && (
          <text x="50%" y="59%" textAnchor="middle" dominantBaseline="middle" fill="var(--text-4)" fontFamily="var(--f-ui)" fontSize="10.5">
            {centerSub as any}
          </text>
        )}
      </PieChart>
    </ResponsiveContainer>
  );
}

export { PALETTE };
