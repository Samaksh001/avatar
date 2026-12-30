import { useHasOwnBrand } from '../../app/company';
import React, { useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { useAuth } from '../../app/useAuth';
import { reportService } from '../../services';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { productStrategyRepo } from '../../data/repositories/productStrategyRepo';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { inr } from '../../utils/format';
import { GoneQuietList } from './GoneQuietList';

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const daysSince = (s: string) => { if (!s || s.length < 8) return null; const d = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)); return Math.floor((Date.now() - d.getTime()) / 86_400_000); };
const pct = (a: number, b: number) => (b ? Math.round(((a - b) / Math.abs(b)) * 100) : null);

function Card({ q, children, action, onAction, loading, error, retry }: { q: string; children: React.ReactNode; action: string; onAction: () => void; loading?: boolean; error?: string | null; retry?: () => void }) {
  return (
    <section className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--sh-1)]">
      <h3 className="font-[family-name:var(--f-display)] text-[22px] font-semibold leading-tight text-[var(--text)]">{q}</h3>
      <div className="mt-4 flex-1">{loading ? <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-5 animate-pulse rounded bg-[var(--surface-3)]" />)}</div>
        : error ? <p role="status" className="text-sm text-[var(--warn)]">Could not load: {error}{retry && <> <button type="button" className="font-semibold underline" onClick={retry}>Try again</button></>}</p>
          : children}</div>
      <button type="button" onClick={onAction} className="mt-4 self-start rounded-full border border-[var(--border)] px-4 py-1.5 text-sm font-semibold text-[var(--accent-text)] hover:border-[var(--accent)]">{action} →</button>
    </section>
  );
}
function Row({ label, value, sub, tone, onClick, actionLabel }: { label: string; value: string; sub?: string; tone?: string; onClick?: () => void; actionLabel?: string }) {
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="group flex w-full items-baseline justify-between gap-3 border-b border-[var(--border)] py-2 text-left last:border-0 hover:bg-[var(--surface-2)]">
        <span className="text-sm text-[var(--text-2)]">{label}{sub && <span className="block text-xs text-[var(--text-4)]">{sub}</span>}
          {actionLabel && <span className="mt-0.5 block text-xs font-semibold text-[var(--accent-text)] group-hover:underline">{actionLabel} →</span>}
        </span>
        <span className="shrink-0 text-lg font-bold tabular-nums" style={{ color: tone || 'var(--text)' }}>{value}</span>
      </button>
    );
  }
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] py-2 last:border-0">
      <span className="text-sm text-[var(--text-2)]">{label}{sub && <span className="block text-xs text-[var(--text-4)]">{sub}</span>}</span>
      <span className="shrink-0 text-lg font-bold tabular-nums" style={{ color: tone || 'var(--text)' }}>{value}</span>
    </div>
  );
}
function Versus({ a, b, la, lb }: { a: number; b: number; la: string; lb: string }) {
  const top = Math.max(1, a, b);
  const change = pct(a, b);
  return (
    <div>
      <div className="flex items-baseline gap-3">
        <span className="font-[family-name:var(--f-display)] text-4xl font-bold tabular-nums text-[var(--text)]">{inr(a, { compact: true })}</span>
        {change != null && <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${change >= 0 ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : 'bg-[var(--bad-bg)] text-[var(--bad)]'}`}>{change >= 0 ? '+' : ''}{change}% vs {lb.toLowerCase()}</span>}
      </div>
      <div className="mt-4 flex h-28 items-end gap-6">
        {[{ v: b, l: lb, c: 'var(--surface-3)' }, { v: a, l: la, c: 'var(--accent)' }].map((x) => (
          <div key={x.l} className="flex h-full w-16 flex-col justify-end">
            <div className="rounded-t-lg" style={{ height: `${Math.max(3, (x.v / top) * 100)}%`, background: x.c }} />
            <div className="mt-1.5 text-center text-xs text-[var(--text-3)]">{x.l}<span className="block font-semibold text-[var(--text-2)]">{inr(x.v, { compact: true })}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function BusinessGlance() {
  const { firm } = useApp();
  const nav = useNavigate();
  const t = new Date();
  const fy = t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1;
  const ranges = useMemo(() => {
    const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const lastYearToday = new Date(t.getFullYear() - 1, t.getMonth(), t.getDate());
    const lmSameDay = new Date(t.getFullYear(), t.getMonth() - 1, Math.min(t.getDate(), new Date(t.getFullYear(), t.getMonth(), 0).getDate()));
    return {
      cy: { from: ymd(new Date(fy, 3, 1)), to: ymd(today) }, ly: { from: ymd(new Date(fy - 1, 3, 1)), to: ymd(lastYearToday) },
      tm: { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(today) }, lm: { from: ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1)), to: ymd(lmSameDay) },
    };
  }, [fy]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = (fact: 'sales' | 'receipt', r: { from: string; to: string }) => reportService.grouped({ firm, range: r, fact, groupBy: 'firm' }).then((g) => g.total?.amount || 0);
  const year = useAsync(() => Promise.all([total('sales', ranges.cy), total('sales', ranges.ly)]), [firm, ranges.cy.from]);
  const month = useAsync(() => Promise.all([total('sales', ranges.tm), total('sales', ranges.lm), total('receipt', ranges.tm), total('receipt', ranges.lm)]), [firm, ranges.tm.from]);
  const shops = useAsync(() => retailerRepo.list({ firm, sort: 'totalSales', limit: 5000 } as any), [firm]);
  const risk = useAsync(() => creditControlRepo.outstandingRisk(firm), [firm]);
  const mayPlan = useAuth((s) => s.user?.role === 'Admin' || !!s.permissions?.manageProductIntelligence);
  const plan = useAsync(() => (firm === '__combined__' || !mayPlan ? Promise.resolve(null) : productStrategyRepo.report(firm)), [firm, mayPlan]);
  const grow = useAsync(() => geoDistRepo.expansionFrontier({ firm, level: 'city', radiusKm: 40 }), [firm]);
  const quiet = useAsync(() => miRepo.goneQuiet(firm), [firm]);
  const [params] = useSearchParams();
  const [showQuiet, setShowQuiet] = useState(params.get('list') === 'quiet');
  const hasOwn = useHasOwnBrand();
  const quietRef = useRef<HTMLDivElement>(null);
  const openQuiet = () => {
    setShowQuiet(true);
    setTimeout(() => quietRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const dealers = useMemo(() => {
    const rows = shops.data?.rows || [];
    const withDays = rows.map((r) => ({ r, d: daysSince(r.lastSaleDate) })).filter((x) => x.d != null) as { r: typeof rows[number]; d: number }[];
    const inactive = withDays.filter((x) => x.d > 45 && x.d <= 120);
    const lost = withDays.filter((x) => x.d > 120);
    const noAvatar = rows.filter((r) => r.totalSales > 0 && !r.avatarSales);
    return { inactive, lost, noAvatar };
  }, [shops.data]);
  const late = (risk.data?.rows || []).reduce((n, r) => n + Math.min(r.overdue || 0, Math.max(0, r.outstanding)), 0);
  const stuck = (plan.data?.forecasts || []).filter((f) => f.currentStock > 0 && (f.salesQty === 0 || f.stockCoverageDays > 180)).reduce((n, f) => n + (f.stockValue || 0), 0);
  const lostBusiness = dealers.lost.reduce((n, x) => n + (x.r.totalSales || 0), 0);
  const state = (q: { loading: boolean; data: unknown }) => (q.data ? '' : q.loading ? '…' : '—');
  const leak = [
    { label: 'Late payments', sub: 'overdue bills of shops that owe', v: late, c: 'var(--bad)', not: state(risk) },
    ...(mayPlan ? [{ label: 'Stock not moving', sub: firm === '__combined__' ? 'pick one company to see it' : 'no sales, or over 6 months of stock', v: stuck, c: 'var(--viz-3)', not: firm === '__combined__' ? '—' : state(plan) }] : []),
    { label: 'Shops lost', sub: shops.data ? `what ${dealers.lost.length} shops bought before they stopped` : 'what they bought before they stopped', v: lostBusiness, c: 'var(--accent)', not: state(shops) },
  ];
  const leakTotal = leak.reduce((n, x) => n + x.v, 0) || 1;
  const leakMissing = leak.filter((x) => x.not && !(firm === '__combined__' && x.label === 'Stock not moving')).map((x) => x.label.toLowerCase());
  const untouched = (grow.data?.points || []).filter((p) => p.hasRetailers);

  return (
    <div className="space-y-4">
    <div className="grid gap-4 lg:grid-cols-2">
      <Card q="Where can I grow?" action="Shops to visit" onAction={() => nav('/geo-distribution?tab=shops')} loading={shops.loading} error={shops.data ? null : shops.error} retry={shops.reload}>
        <Row label="Shops gone quiet" sub="no bill for 45 to 120 days: call them" value={String(quiet.data ? quiet.data.total : dealers.inactive.length)} tone="var(--warn)"
          onClick={openQuiet} actionLabel={showQuiet ? 'List is open below' : 'See the shops and call'} />
        <Row label="Shops lost" sub="no bill for over 4 months" value={String(dealers.lost.length)} tone="var(--bad)" />
        {hasOwn && <Row label="Buy from us, but no Avatar" sub="take Avatar to shops already buying other brands" value={String(dealers.noAvatar.length)} tone="var(--accent-text)"
          onClick={() => nav('/geo-distribution?tab=shops')} actionLabel="Shops to visit" />}
        <Row label={hasOwn ? 'Towns nearby with no Avatar' : 'Towns nearby we do not sell in'} sub="within 40 km of where we sell" value={state(grow) || String(untouched.length)}
          onClick={() => nav('/geo-distribution?tab=map')} actionLabel="Open the map" />
      </Card>
      <Card q="Where am I losing money?" action="See who owes" onAction={() => nav('/credit-control')} loading={risk.loading} error={risk.data ? null : risk.error} retry={() => { risk.reload(); shops.reload(); plan.reload(); }}>
        <div className="flex items-baseline gap-2"><span className="font-[family-name:var(--f-display)] text-4xl font-bold tabular-nums text-[var(--bad)]">{inr(leak.reduce((n, x) => n + x.v, 0), { compact: true })}</span><span className="text-sm text-[var(--text-3)]">held up{leakMissing.length ? `, without ${leakMissing.join(' and ')}` : ''}</span></div>
        <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-[var(--surface-3)]">{leak.map((x) => <span key={x.label} style={{ width: `${(x.v / leakTotal) * 100}%`, background: x.c }} />)}</div>
        <div className="mt-3 space-y-1">{leak.map((x) => (
          <div key={x.label} className="flex items-baseline justify-between gap-3 py-1">
            <span className="flex items-baseline gap-2 text-sm text-[var(--text-2)]"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: x.c }} /><span>{x.label}<span className="block text-xs text-[var(--text-4)]">{x.sub}</span></span></span>
            <span className="shrink-0 font-semibold tabular-nums">{x.not || inr(x.v, { compact: true })}</span>
          </div>
        ))}</div>
        {mayPlan && <div className="mt-2 flex gap-3 text-xs font-semibold"><button className="text-[var(--accent-text)]" onClick={() => nav('/product-strategy')}>Stock not moving →</button></div>}
      </Card>
      <Card q="Sales against last year" action="Compare brands and salesmen" onAction={() => nav('/compare')} loading={year.loading} error={year.data ? null : year.error} retry={year.reload}>
        {year.data && <Versus a={year.data[0]} b={year.data[1]} la={`This year`} lb="Last year" />}
        <p className="mt-2 text-xs text-[var(--text-4)]">1 April to today, against the same days last year.</p>
      </Card>
      <Card q="This month against last" action="Open sales" onAction={() => nav('/sales')} loading={month.loading} error={month.data ? null : month.error} retry={month.reload}>
        {month.data && (
          <>
            <Versus a={month.data[0]} b={month.data[1]} la="This month" lb="Last month" />
            <div className="mt-3 border-t border-[var(--border)] pt-2"><Row label="Money collected this month" sub={`last month by this date ${inr(month.data[3], { compact: true })}`} value={inr(month.data[2], { compact: true })} tone={month.data[2] >= month.data[3] ? 'var(--ok)' : 'var(--bad)'} /></div>
          </>
        )}
        <p className="mt-2 text-xs text-[var(--text-4)]">Up to today's date in both months.</p>
      </Card>
    </div>
    {showQuiet && (
      <div ref={quietRef} className="scroll-mt-4">
        <GoneQuietList data={quiet.data} loading={quiet.loading} error={quiet.error} reload={quiet.reload} onClose={() => setShowQuiet(false)} />
      </div>
    )}
    </div>
  );
}
