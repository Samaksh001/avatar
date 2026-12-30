import { noOwnBrandCard, ownBrand, ownOr } from '../../app/company';
import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { useApp } from '../../app/store';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { inr, numFmt } from '../../utils/format';
import { ProductDetailDrawer } from './ProductDetailDrawer';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
  AreaChart, Area, CartesianGrid,
} from 'recharts';

const STAT_TONES: Record<string, string> = {
  ink: 'var(--text)', brand: 'var(--accent)', violet: 'var(--viz-1)',
  green: 'var(--ok)', amber: 'var(--warn)', red: 'var(--bad)',
};
function HeadlineStat({ label, count, format, sub, tone = 'ink' }: {
  label: string; count: number; format: (n: number) => string; sub?: string; tone?: string;
}) {
  if (noOwnBrandCard(label)) return null;
  return (
    <div className="flex flex-col p-3.5">
      <span className="text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-4)' }}>{label}</span>
      <span className="mt-1 text-[length:var(--t-2xl)] font-bold tabular-nums"
        style={{ color: STAT_TONES[tone] || STAT_TONES.ink, fontFamily: 'var(--f-display)' }}>
        <AnimatedNumber value={count} format={format} />
      </span>
      {sub && <span className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{sub}</span>}
    </div>
  );
}

type NavFilter =
  | { tab: 'weekly'; action?: string; risk?: string; category?: string }
  | { tab: 'review'; reasonTag?: string }
  | { tab: 'avatar'; cat?: string; sub?: string };

const VIZ_PALETTE = [
  'var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)', 'var(--viz-5)', 'var(--viz-6)',
  'var(--viz-1-ink)', 'var(--viz-2-ink)', 'var(--viz-3-ink)', 'var(--viz-4-ink)', 'var(--viz-5-ink)', 'var(--viz-6-ink)',
];
const CAT_COLORS = VIZ_PALETTE;
const SUB_COLORS = VIZ_PALETTE;
const ACTION_COLORS: Record<string, string> = {
  'Push This Week': 'var(--ok)', 'Reorder Watch': 'var(--viz-1)', 'On order': 'var(--viz-2)', 'Watch': 'var(--info)', 'Keep Range Only': 'var(--viz-5)',
  'Hold': 'var(--warn)', 'Clear Slowly': 'var(--viz-3)', 'Do Not Push': 'var(--bad)', 'Manual Review Needed': 'var(--text-3)',
};

function monthLabel(m: string) {
  const [y, mo] = m.split('-');
  return `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+mo - 1]} ${y.slice(2)}`;
}

export default function PIDashboard({ onNavigate }: { onNavigate?: (f: NavFilter) => void } = {}) {
  const { firm, setCustomRange } = useApp();
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedMsg, setSeedMsg] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [openProduct, setOpenProduct] = useState<string | null>(null);

  const { range } = useApp();
  const from = range?.from;
  const to = range?.to;

  const openMonth = (ym: string) => {
    const [y, m] = ym.split('-');
    if (!y || !m) return;
    const lastDay = new Date(Number(y), Number(m), 0).getDate();
    setCustomRange({ from: `${y}${m}01`, to: `${y}${m}${String(lastDay).padStart(2, '0')}` });
    onNavigate?.({ tab: 'avatar' });
  };

  const { data: ov, loading: ovLoad, error: ovErr, reload: ovReload } = useAsync(
    () => piRepo.overview(firm, from, to), [firm, from, to, tick],
  );
  const { data: sd, loading: sdLoad, error: sdErr } = useAsync(
    () => piRepo.avatarDashboard(firm, from, to), [firm, from, to, tick],
  );
  const { data: wa } = useAsync(
    () => piRepo.weeklyActions(firm, from, to), [firm, from, to, tick],
  );
  const { data: orphans } = useAsync(
    () => piRepo.orphanCheck(firm), [firm, tick],
  );

  const runSeed = async () => {
    setSeedBusy(true); setSeedMsg(null);
    try {
      const r = await piRepo.seedBrandRules();
      setSeedMsg(`${r.brands} brands · ${r.rulesCreated} new rules · ${r.classified} products classified.`);
      setTick((t) => t + 1);
    } catch (e: any) { setSeedMsg(`Error: ${e.message}`); }
    finally { setSeedBusy(false); }
  };

  if (ovLoad || sdLoad) return <Loading label={`Loading ${ownOr(ownBrand() + ' ')}analytics…`} />;
  const waSummary = wa?.summary;
  if (ovErr || !ov) return <ErrorState error={ovErr || 'Failed'} onRetry={ovReload} />;

  const totalAvatar = ov.classCounts?.Avatar || 0;
  const unclassified = ov.unclassified || 0;
  const cats = sd?.categories || [];
  const subs = sd?.subGroups || [];
  const monthly = sd?.monthlySales || [];
  const tops = sd?.topProducts || [];
  const statusCounts = sd?.statusCounts || {};

  const totalAvatarSales = cats.reduce((s, c) => s + c.salesValue, 0);
  const totalAvatarStock = cats.reduce((s, c) => s + c.stockValue, 0);

  return (
    <div className="space-y-6">
      { }
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-[var(--text)]">{ownOr(ownBrand())} Product Intelligence</h1>
          <p className="text-sm text-[var(--text-3)] mt-0.5">{ownOr('Own-brand sales', 'Sales')}, stock &amp; category performance</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button onClick={runSeed} disabled={seedBusy} className="btn-primary text-sm">
            {seedBusy ? 'Classifying…' : '⚡ Auto-classify all'}
          </button>
          {seedMsg && <p className="text-xs text-[var(--ok)] max-w-xs text-right">{seedMsg}</p>}
          {unclassified > 0 && !seedMsg && (
            <p className="text-xs text-[var(--warn)]">{numFmt(unclassified)} products unclassified</p>
          )}
        </div>
      </div>

      { }
      <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border sm:grid-cols-4 sm:divide-y-0"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
        <HeadlineStat label={`${ownBrand()} SKUs`} count={totalAvatar} format={(n) => numFmt(n)} sub={`of ${numFmt(ov.totalItems)} total`} tone="ink" />
        <HeadlineStat label={`${ownBrand()} Sales`} count={totalAvatarSales} format={inr} sub="all vouchers" tone="brand" />
        <HeadlineStat label={`${ownBrand()} Stock`} count={totalAvatarStock} format={inr} sub="closing value" tone="violet" />
        <HeadlineStat label="Unclassified" count={unclassified} format={(n) => numFmt(n)} sub={unclassified === 0 ? 'All clean ✓' : 'run auto-classify'} tone={unclassified === 0 ? 'green' : 'amber'} />
      </div>

      { }
      {orphans && (
        orphans.orphaned.length === 0 ? (
          orphans.totalClassified > 0 && (
            <div className="rounded-[var(--r-md)] border border-[var(--ok-line)] bg-[var(--ok-bg)] px-3 py-2 text-xs text-[var(--ok)]">
              ✓ {numFmt(orphans.totalClassified)} classified products — all statuses and classifications survived the last sync.
            </div>
          )
        ) : (
          <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-xs text-[var(--warn)]">
            <p>⚠ {orphans.orphaned.length} of {numFmt(orphans.totalClassified)} classified products no longer match any current Tally item — likely renamed or deleted in Tally, not lost by this app.</p>
            <p className="mt-1 opacity-80">{orphans.orphaned.slice(0, 5).map((o) => o.tallyName).join(', ')}{orphans.orphaned.length > 5 ? `, +${orphans.orphaned.length - 5} more` : ''}</p>
          </div>
        )
      )}

      { }
      {waSummary && waSummary.total > 0 && (
        <div>
          <p className="label mb-3">This Week's Product Intelligence — {numFmt(waSummary.total)} {ownOr(ownBrand())} Products</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            <WeeklyKpi label="Products to Push This Week" count={waSummary.byAction['Push This Week'] || 0} tone="emerald" />
            <WeeklyKpi label="Products Not Safe to Push" count={waSummary.notSafeCount || 0} tone="red" />
            <WeeklyKpi label="Manual Review Needed" count={waSummary.byAction['Manual Review Needed'] || 0} tone="slate" />
            <WeeklyKpi label="High Stock Value Risk" count={waSummary.highStockValueRiskCount || 0} tone="orange" />
            <WeeklyKpi label="Range Keeper Below Safe Stock" count={waSummary.rangeKeeperLowStockCount || 0} tone="sky" />
            <WeeklyKpi label="Reorder Watch Count" count={waSummary.byAction['Reorder Watch'] || 0} tone="purple" />
            <WeeklyKpi label="Slow Moving Stock Value" count={waSummary.slowMovingStockValue || 0} tone="amber" isValue />
            <WeeklyKpi label="Dead Stock Value" count={waSummary.deadStockValue || 0} tone="red" isValue />
          </div>

          { }
          <details className="group mt-5">
            <summary className="label cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
              Full Weekly Action Breakdown <span className="text-[var(--text-4)] normal-case font-normal">— every action, as counts (same data as the chart below)</span>
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {[
                ['Push This Week','emerald'],['Reorder Watch','purple'],['On order','purple'],['Watch','blue'],['Keep Range Only','sky'],
                ['Hold','amber'],['Clear Slowly','orange'],['Do Not Push','red'],['Manual Review Needed','slate'],
              ].map(([action, tone]) => (
                <WeeklyKpi key={action} label={action} count={waSummary.byAction[action] || 0} tone={tone} />
              ))}
            </div>
          </details>
        </div>
      )}

      { }
      {wa && waSummary && waSummary.total > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="card p-4">
            <p className="label mb-4">Weekly Actions Breakdown</p>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={Object.entries(waSummary.byAction).map(([action, count]) => ({ action, count }))} layout="vertical" margin={{ left: 8, right: 40 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="action" tick={{ fontSize: 11 }} width={130} />
                <Tooltip formatter={(v: any) => [numFmt(v), 'Products']} />
                <Bar isAnimationActive={false} dataKey="count" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11 }} cursor="pointer" onClick={(d: any) => onNavigate?.({ tab: 'weekly', action: d.action })}>
                  {Object.keys(waSummary.byAction).map((a, i) => <Cell key={a} fill={(ACTION_COLORS as any)[a] || CAT_COLORS[i % CAT_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="card p-4">
            <p className="label mb-4">Risk Value by Status</p>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={wa.charts.riskValueByLevel} layout="vertical" margin={{ left: 8, right: 48 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
                <YAxis type="category" dataKey="level" tick={{ fontSize: 11 }} width={70} />
                <Tooltip formatter={(v: any) => [inr(v), 'Stock Value']} />
                <Bar isAnimationActive={false} dataKey="stockValue" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, formatter: (v: any) => v > 0 ? `₹${(v/100000).toFixed(1)}L` : '' }} cursor="pointer" onClick={(d: any) => onNavigate?.({ tab: 'weekly', risk: d.level })}>
                  {wa.charts.riskValueByLevel.map((r) => <Cell key={r.level} fill={r.level === 'High' ? 'var(--bad)' : r.level === 'Medium' ? 'var(--warn)' : 'var(--ok)'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="card p-4">
            <p className="label mb-4">Push Candidates by Category</p>
            {wa.charts.pushByCategory.length === 0 ? (
              <p className="text-xs text-[var(--text-3)] py-8 text-center">No push candidates this week.</p>
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(180, wa.charts.pushByCategory.length * 30)}>
                <BarChart data={wa.charts.pushByCategory} layout="vertical" margin={{ left: 8, right: 32 }}>
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="category" tick={{ fontSize: 11 }} width={140} />
                  <Tooltip formatter={(v: any) => [numFmt(v), 'Products']} />
                  <Bar isAnimationActive={false} dataKey="count" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11 }} cursor="pointer" onClick={(d: any) => onNavigate?.({ tab: 'weekly', action: 'Push This Week', category: d.category })}>
                    {wa.charts.pushByCategory.map((_, i) => <Cell key={i} fill={CAT_COLORS[i % CAT_COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="card p-4">
            <p className="label mb-4">Manual Review Reasons</p>
            {wa.charts.manualReviewReasons.length === 0 ? (
              <p className="text-xs text-[var(--text-3)] py-8 text-center">Nothing in manual review this week.</p>
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(180, wa.charts.manualReviewReasons.length * 30)}>
                <BarChart data={wa.charts.manualReviewReasons} layout="vertical" margin={{ left: 8, right: 32 }}>
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={150} />
                  <Tooltip formatter={(v: any) => [numFmt(v), 'Products']} />
                  <Bar isAnimationActive={false} dataKey="count" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11 }} cursor="pointer" onClick={(d: any) => onNavigate?.({ tab: 'review', reasonTag: d.tag })}>
                    {wa.charts.manualReviewReasons.map((_, i) => <Cell key={i} fill={SUB_COLORS[i % SUB_COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="card p-4 lg:col-span-2">
            <p className="label mb-4">Stock Value by Product Action</p>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={wa.charts.stockValueByAction} layout="vertical" margin={{ left: 8, right: 48 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
                <YAxis type="category" dataKey="action" tick={{ fontSize: 11 }} width={140} />
                <Tooltip formatter={(v: any) => [inr(v), 'Stock Value']} />
                <Bar isAnimationActive={false} dataKey="stockValue" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, formatter: (v: any) => v > 0 ? `₹${(v/100000).toFixed(1)}L` : '' }} cursor="pointer" onClick={(d: any) => onNavigate?.({ tab: 'weekly', action: d.action })}>
                  {wa.charts.stockValueByAction.map((s, i) => <Cell key={s.action} fill={(ACTION_COLORS as any)[s.action] || CAT_COLORS[i % CAT_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      { }
      {monthly.length > 1 && (
        <div className="card p-4">
          <p className="label mb-4">{ownOr(ownBrand())} Monthly Sales Trend</p>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart
              data={monthly.map((m) => ({ ...m, label: monthLabel(m.month) }))}
              margin={{ left: 8, right: 8 }}
              onClick={(e: any) => { const month = e?.activePayload?.[0]?.payload?.month; if (month) openMonth(month); }}
              style={{ cursor: 'pointer' }}
            >
              <defs>
                <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--viz-1)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--viz-1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
              <Tooltip formatter={(v: any) => [inr(v), 'Sales']} />
              <Area isAnimationActive={false} type="monotone" dataKey="value" stroke="var(--viz-1)" strokeWidth={2} fill="url(#salesGrad)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      { }
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        { }
        {cats.length > 0 && (
          <div className="card p-4">
            <p className="label mb-4">Sales by Category</p>
            <ResponsiveContainer width="100%" height={Math.max(180, cats.length * 36)}>
              <BarChart data={cats} layout="vertical" margin={{ left: 8, right: 40 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
                <YAxis type="category" dataKey="cat" tick={{ fontSize: 11 }} width={120} />
                <Tooltip
                  formatter={(v: any, name: string) => [name === 'salesValue' ? inr(v) : numFmt(v), name === 'salesValue' ? 'Sales' : 'SKUs']}
                />
                <Bar isAnimationActive={false} dataKey="salesValue" name="salesValue" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, formatter: (v: any) => v > 0 ? `₹${(v/100000).toFixed(1)}L` : '' }} cursor="pointer" onClick={(d: any) => onNavigate?.({ tab: 'avatar', cat: d.cat })}>
                  {cats.map((_, i) => <Cell key={i} fill={CAT_COLORS[i % CAT_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        { }
        {tops.length > 0 && (
          <div className="card p-4">
            <p className="label mb-4">Top Products by Sales</p>
            <ResponsiveContainer width="100%" height={Math.max(180, tops.length * 30)}>
              <BarChart data={tops} layout="vertical" margin={{ left: 8, right: 48 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={150} />
                <Tooltip formatter={(v: any) => [inr(v), 'Sales']} />
                <Bar isAnimationActive={false} dataKey="salesValue" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, formatter: (v: any) => v > 0 ? `₹${(v/100000).toFixed(1)}L` : '' }} cursor="pointer" onClick={(d: any) => d.itemKey && setOpenProduct(d.itemKey)}>
                  {tops.map((t, i) => <Cell key={i} fill={CAT_COLORS[CAT_COLORS.findIndex((_, ci) => cats[ci]?.cat === t.cat) % CAT_COLORS.length] || '#6366f1'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      { }
      {subs.length > 0 && (
        <div className="card p-4">
          <p className="label mb-4">Top Sub-groups by Sales</p>
          <ResponsiveContainer width="100%" height={Math.max(200, subs.length * 28)}>
            <BarChart data={subs} layout="vertical" margin={{ left: 8, right: 56 }}>
              <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={170} />
              <Tooltip
                formatter={(v: any, name: string) => [name === 'salesValue' ? inr(v) : numFmt(v), name === 'salesValue' ? 'Sales' : 'SKUs']}
              />
              <Bar isAnimationActive={false} dataKey="salesValue" name="salesValue" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, formatter: (v: any) => v > 0 ? `₹${(v/100000).toFixed(1)}L` : '' }} cursor="pointer" onClick={(d: any) => onNavigate?.({ tab: 'avatar', cat: d.cat, sub: d.name })}>
                {subs.map((_, i) => <Cell key={i} fill={SUB_COLORS[i % SUB_COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      { }
      {Object.keys(statusCounts).length > 0 && (
        <div>
          <p className="label mb-3">{ownOr(ownBrand())} Product Status Flags</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {[
              ['Range Keeper','blue'],['Selling','green'],['High Potential','purple'],
              ['Priority Push','violet'],['New Launch','teal'],
              ['Complaint Issue','red'],['Product Issue','orange'],['Cost Issue','amber'],
              ['Do Not Push','red'],['Dead Stock','slate'],['Slow Moving','slate'],
            ].map(([name, tone]) => (
              <StatusTile key={name} label={name} count={statusCounts[name] || 0} tone={tone} />
            ))}
          </div>
        </div>
      )}

      {openProduct && (
        <ProductDetailDrawer
          productKey={openProduct}
          firm={firm}
          onClose={() => setOpenProduct(null)}
          onSaved={() => setTick((t) => t + 1)}
        />
      )}
    </div>
  );
}

function Kpi({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  const c: Record<string, string> = {
    blue:   'border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20',
    green:  'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20',
    violet: 'border-violet-200 dark:border-violet-900 bg-violet-50/50 dark:bg-violet-950/20',
    amber:  'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20',
  };
  const v: Record<string, string> = {
    blue: 'text-blue-700 dark:text-blue-300', green: 'text-emerald-700 dark:text-emerald-300',
    violet: 'text-violet-700 dark:text-violet-300', amber: 'text-amber-700 dark:text-amber-300',
  };
  return (
    <div className={`rounded-xl border p-4 ${c[color] || c.blue}`}>
      <p className="text-xs font-semibold text-[var(--text-3)] mb-1">{label}</p>
      <p className={`text-2xl font-bold ${v[color] || v.blue}`}>{value}</p>
      <p className="text-xs text-[var(--text-4)] mt-0.5">{sub}</p>
    </div>
  );
}

function WeeklyKpi({ label, count, tone, isValue }: { label: string; count: number; tone: string; isValue?: boolean }) {
  const t: Record<string, string> = {
    emerald: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900',
    purple:  'text-purple-700 bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-900',
    blue:    'text-blue-700 bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900',
    sky:     'text-sky-700 bg-sky-50 dark:bg-sky-950/20 border-sky-200 dark:border-sky-900',
    amber:   'text-amber-700 bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900',
    orange:  'text-orange-700 bg-orange-50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-900',
    red:     'text-red-700 bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900',
    slate:   'text-slate-600 bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700',
  };
  return (
    <div className={`rounded-xl border p-3 ${t[tone] || t.slate}`}>
      <p className="text-[10px] font-semibold mb-1 leading-tight opacity-80">{label}</p>
      <p className={`text-xl font-bold ${count === 0 ? 'opacity-25' : ''}`}>{isValue ? inr(count) : numFmt(count)}</p>
    </div>
  );
}

function StatusTile({ label, count, tone }: { label: string; count: number; tone: string }) {
  const t: Record<string, string> = {
    red:    'text-red-700 bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900',
    orange: 'text-orange-700 bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900',
    amber:  'text-amber-700 bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900',
    slate:  'text-slate-600 bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700',
    blue:   'text-blue-700 bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900',
    green:  'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900',
    purple: 'text-purple-700 bg-purple-50 dark:bg-purple-950/30 border-purple-200 dark:border-purple-900',
    violet: 'text-violet-700 bg-violet-50 dark:bg-violet-950/30 border-violet-200 dark:border-violet-900',
    teal:   'text-teal-700 bg-teal-50 dark:bg-teal-950/30 border-teal-200 dark:border-teal-900',
  };
  return (
    <div className={`rounded-xl border p-3 ${t[tone] || t.slate}`}>
      <p className="text-[11px] font-semibold mb-1.5 leading-tight opacity-80">{label}</p>
      <p className={`text-2xl font-bold ${count === 0 ? 'opacity-25' : ''}`}>{numFmt(count)}</p>
    </div>
  );
}
