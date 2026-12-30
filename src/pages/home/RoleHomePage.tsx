import { noOwnBrandCard, ownBrand } from '../../app/company';
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync, type AsyncState } from '../../app/useAsync';
import { Loading } from '../../components/common/States';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { dispatchRepo, shortageRepo } from '../../data/repositories/dispatchShortageRepo';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import { productStrategyRepo } from '../../data/repositories/productStrategyRepo';
import { reportService, salesService } from '../../services';
import { getToken, iamRepo } from '../../data/repositories/iamRepo';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import type { OrderOverview } from '../../types/orderManagement';
import { isoToTimeAgo, inr as inrShort, owedNote } from '../../utils/format';
import { indiaYmd } from '../../utils/indiaDate';
import { periodFigure, ownFirmsNote, avatarShare, monthTrend, useAfterFirst } from './homeFigures';
import { isOpenOrder } from '../../utils/openOrders';
import { salesTargetsRepo } from '../../data/repositories/salesTargetsRepo';
import { syncQueueRepo } from '../../data/repositories/syncQueueRepo';
import { loadNeedsYou, type NeedsYouData } from './needsYouApi';
import { NeedsYouList, UrgentBanner, ShopList, PromisePicker, countActions, useRowActions, shopDaysOld, type Action } from './NeedsYouToday';
import { IconAlert, IconArrow, IconBox, IconClock, IconReceipt, IconSpark, IconUsers, IconWallet } from '../../components/ui/Icons';
import { PRESET_LABELS, presetToRange } from '../../utils/dateRanges';
import { MultiLine, PALETTE, Sparkline, Donut, Delta } from '../../components/charts/Charts';

function myConfirmationCounts(myRetailers: { firm: string; ledgerName: string }[], confirmationRows: { firm: string; retailer_ledger_name: string; status: string }[] | undefined) {
  const mine = new Set(myRetailers.map((r) => `${r.firm}::${r.ledgerName}`));
  const rows = (confirmationRows || []).filter((c) => mine.has(`${c.firm}::${c.retailer_ledger_name}`));
  return {
    disputed: rows.filter((c) => c.status === 'Disputed').length,
    neverSent: myRetailers.length - rows.length,
  };
}

const inr = (n: number | null | undefined) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const daysSpanned = (from: string, to: string) => {
  const day = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8));
  return Math.round((day(to) - day(from)) / 86400000) + 1;
};

async function serviceOverview(firm: string, companies: { key: string }[]) {
  const scopes = firm === '__combined__' ? companies.filter((company) => company.key !== '__combined__').map((company) => company.key).slice(0, 1) : [firm];
  const token = getToken();
  const results = await Promise.allSettled(scopes.filter(Boolean).map(async (sourceFirm) => {
    const response = await fetch(`/api/customer-operations/overview?firm=${encodeURIComponent(sourceFirm)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new Error('Could not load service overview');
    return response.json() as Promise<{ openComplaints?: number }>;
  }));
  if (results.length && results.every((r) => r.status === 'rejected')) throw new Error('Could not load the service cases');
  return {
    openComplaints: results.reduce((sum, result) => (
      result.status === 'fulfilled' ? sum + Number(result.value.openComplaints || 0) : sum
    ), 0),
  };
}

const KPI_TONES: Record<string, string> = {
  ink: 'var(--text)', blue: 'var(--viz-5)', green: 'var(--ok)',
  red: 'var(--bad)', amber: 'var(--warn)', purple: 'var(--viz-1)',
};
function Kpi({ label, value, tone = 'ink', note, sub, onClick }: { label: string; value: string | number; tone?: string; note?: string; sub?: string; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={`flex flex-col rounded-[var(--r-lg)] border p-3.5 text-left transition-all ${onClick ? 'cursor-pointer hover:-translate-y-px hover:shadow-[var(--sh-2)]' : 'cursor-default'}`}
      style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
    >
      <span className="text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-4)' }}>{label}</span>
      <span className="mt-1 text-[length:var(--t-2xl)] font-bold tabular-nums" style={{ color: KPI_TONES[tone] || KPI_TONES.ink, fontFamily: 'var(--f-display)' }}>{value}</span>
      {note && <span className="text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{note}</span>}
      {sub && <span className="text-[11px]" style={{ color: 'var(--text-3)' }}>{sub}</span>}
    </button>
  );
}
function SectionCard({ title, sub, children, flush, action }: { title: string; sub?: string; children: React.ReactNode; flush?: boolean; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      <div className="flex items-start justify-between gap-3 border-b px-[var(--card-p)] py-3" style={{ borderColor: 'var(--border-soft)' }}>
        <div className="min-w-0">
          <h3 className="text-[length:var(--t-md)] font-bold" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{title}</h3>
          {sub && <p className="mt-0.5 text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>{sub}</p>}
        </div>
        {action && <button type="button" className="shrink-0 text-sm font-semibold text-[var(--accent-text)]" onClick={action.onClick}>{action.label} →</button>}
      </div>
      <div className={flush ? '' : 'p-[var(--card-p)]'}>{children}</div>
    </div>
  );
}

function RoleHomeHeader({ title, sub, userName }: { title: string; sub: string; userName?: string }) {
  return (
    <div className="overflow-hidden rounded-[var(--r-2xl)] border px-6 py-5" style={{ borderColor: 'var(--border)', background: 'var(--surface)', backgroundImage: 'var(--sig-soft)' }}>
      <p className="text-[length:var(--t-micro)] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--accent)' }}>{title}</p>
      <h1 className="mt-1 text-[length:var(--t-3xl)] font-bold tracking-[-0.03em]" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>
        {greet()}{userName ? `, ${userName.split(' ')[0]}` : ''}.
      </h1>
      <p className="mt-1 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>{sub}</p>
    </div>
  );
}

function ProgressRing({ pct, size = 74, thick = 7 }: { pct: number; size?: number; thick?: number }) {
  const r = (size - thick) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={thick} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={thick} strokeLinecap="round"
        className={clamped >= 100 ? 'text-emerald-500' : 'text-[var(--accent-text)]'} stroke="currentColor"
        strokeDasharray={c} strokeDashoffset={c * (1 - clamped / 100)} />
    </svg>
  );
}

function CollectionBySalesmanCard({ enabled = true }: { enabled?: boolean }) {
  const { firm } = useApp();
  const nav = useNavigate();
  const { data, loading, stale, error, reload } = useAsync(() => (enabled ? salesTargetsRepo.list(firm, 'salesman', 'collection') : Promise.resolve(null)), [firm, enabled]);
  const today = indiaYmd();
  const rows = (data?.rows || []).filter((r) => String(r.periodStart) <= today && today <= String(r.periodEnd));

  if (enabled && error && (!data || stale)) return <SectionCard title="Collections by salesman" sub="This month"><p role="status" className="text-[length:var(--t-sm)] text-[var(--warn)]">Could not load: {error} <button type="button" className="font-semibold underline" onClick={reload}>Try again</button></p></SectionCard>;
  if (!enabled || (loading && !data) || stale) return <SectionCard title="Collections by salesman"><p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>Loading…</p></SectionCard>;

  if (!rows.length) {
    return <SectionCard title="Collections by salesman" sub="This month">
      <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>No collection targets are set for any salesman this month.</p>
      <button className="btn-outline mt-3 text-xs max-md:min-h-[44px]" onClick={() => nav('/sales-targets')}>Set targets<IconArrow width={14} height={14} /></button>
    </SectionCard>;
  }

  const totalTarget = rows.reduce((sum, r) => sum + Number(r.targetAmount || 0), 0);
  const totalActual = rows.reduce((sum, r) => sum + Number(r.actual || 0), 0);
  const overallPct = totalTarget > 0 ? Math.round((totalActual / totalTarget) * 100) : 0;

  return <SectionCard title="Collections by salesman" sub="This month, against each salesman's target">
    <div className="flex items-center gap-4">
      <div className="relative grid shrink-0 place-items-center">
        <ProgressRing pct={overallPct} />
        <span className="absolute text-[length:var(--t-sm)] font-bold tabular-nums">{overallPct}%</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[length:var(--t-xl)] font-bold tabular-nums" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{inr(totalActual)}</div>
        <div className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>collected of {inr(totalTarget)} across {rows.length} salesmen</div>
        <div className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{inr(Math.max(0, totalTarget - totalActual))} to go</div>
      </div>
    </div>
    <div className="mt-4 space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-soft)' }}>
      {rows.slice(0, 8).map((r) => {
        const pct = Number(r.pct || 0);
        const tone = pct >= 95 ? 'var(--ok)' : pct >= 70 ? 'var(--viz-3)' : 'var(--bad)';
        return <button key={r.id} onClick={() => nav('/sales-targets')} className="flex w-full items-center gap-3 text-left">
          <span className="min-w-0 flex-1 break-words text-[length:var(--t-sm)] font-medium" style={{ color: 'var(--text)' }}>{r.scopeValue}</span>
          <span className="hidden shrink-0 text-[length:var(--t-tiny)] tabular-nums sm:inline" style={{ color: 'var(--text-4)' }}>{inr(r.actual)} / {inr(r.targetAmount)}</span>
          <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full" style={{ background: 'var(--surface-3)' }}>
            <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: tone }} />
          </span>
          <span className="w-10 shrink-0 text-right text-[length:var(--t-tiny)] font-semibold tabular-nums" style={{ color: tone }}>{Math.round(pct)}%</span>
        </button>;
      })}
    </div>
  </SectionCard>;
}


const STAT_TONES: Record<string, string> = {
  ink: 'var(--text)', brand: 'var(--accent-text)', green: 'var(--ok)',
  red: 'var(--bad)', amber: 'var(--warn)', blue: 'var(--viz-5)',
};
function HeadlineStat({ label, value, count, format, sub, tone = 'ink', spark, sparkTone, sparkTitle, delta, deltaGoodWhenUp = true, onClick }: {
  label: string; value: string; count?: number | null; format?: (n: number) => string; sub?: string; tone?: string;
  spark?: number[]; sparkTone?: string; sparkTitle?: string;
  delta?: number | null; deltaGoodWhenUp?: boolean; onClick?: () => void;
}) {
  if (noOwnBrandCard(label)) return null;
  return (
    <button onClick={onClick} disabled={!onClick}
      className={`flex min-w-0 flex-col p-3.5 text-left transition-colors ${onClick ? 'cursor-pointer hover:bg-[var(--surface-2)]' : 'cursor-default'}`}>
      <span className="text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-4)' }}>{label}</span>
      <span className="mt-1 text-[length:var(--t-lg)] font-bold tabular-nums [overflow-wrap:anywhere] sm:text-[length:var(--t-2xl)]" style={{ color: STAT_TONES[tone] || STAT_TONES.ink, fontFamily: 'var(--f-display)' }}>
        {count != null && format ? <AnimatedNumber value={count} format={format} /> : value}
      </span>
      {(delta != null || sub) && (
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5">
          <Delta pct={delta} goodWhenUp={deltaGoodWhenUp} />
          {sub && <span className="text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{sub}</span>}
        </span>
      )}
      { }
      {spark && spark.length > 1 && (
        <span className="mt-2 block" title={sparkTitle}><Sparkline values={spark} tone={sparkTone} /></span>
      )}
    </button>
  );
}

type TodayFlowItem = { label: string; value: string; detail: string; cta: string; to: string; tone: string; icon: any; pip?: 'ok' | 'warn' | 'risk'; onClick?: () => void };

function TodayFlowStep({ item, nav }: { item: TodayFlowItem; nav: ReturnType<typeof useNavigate> }) {
  const Icon = item.icon;
  const pipTone = item.value === '…' || item.value === '—' ? 'bg-[var(--text-4)]' : { ok: 'bg-emerald-500', warn: 'bg-amber-500', risk: 'bg-red-500' }[item.pip || 'ok'];
  return <button onClick={() => (item.onClick ? item.onClick() : nav(item.to))} className="group flex min-w-0 flex-col items-center px-2 py-3 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
    { }
    <span className="relative flex w-full items-center justify-center">
      <span aria-hidden className="absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-[var(--border)]" />
      <span className={`relative grid h-14 w-14 place-items-center rounded-full border-2 border-[var(--border)] bg-[var(--surface)] ${item.tone}`}><Icon width={25} height={25} />
        <span aria-hidden className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[var(--surface)] ${pipTone}`} />
      </span>
    </span>
    <strong className="mt-3 text-sm text-[var(--text)]">{item.label}</strong>
    <b className="mt-1 text-2xl tabular-nums text-[var(--text)]">{item.value}</b>
    <span className="mt-0.5 text-xs text-[var(--text-3)]">{item.detail}</span>
    <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent-text)] transition-transform group-hover:translate-x-0.5">{item.cta}<IconArrow width={14} height={14} /></span>
  </button>;
}

type Waiting = { credit: boolean; dispatch: boolean; orders: boolean; retailers: boolean; period: boolean; service: boolean; stock: boolean; brands: boolean; needs: boolean; chart: boolean };

function TodayAdminSurface({ billsToSend, firm, userName, firmLabel, periodLabel, cards, dispatchCards, orderCards, retailerCards, forecastCards, stockCombined, serviceCases, sales, collections, ownFirmsLine, share, brandRows, ageingBuckets, ageingOther, teamAttainment, activity, actions, needs, needsLoading, needsError, reloadNeeds, failedPhoneOrders, monthlyTrend, fyLabel, waiting, loadError, retry, secondWave, nav }: {
  billsToSend: number | null;
  firm: string; userName?: string; firmLabel: string; periodLabel: string; cards: Record<string, number | null> | undefined; dispatchCards: Record<string, number> | undefined; orderCards?: OrderOverview | null; retailerCards: Record<string, number> | undefined; forecastCards?: { highStockoutRisk: number; reorderNow: number }; stockCombined: boolean; serviceCases: number | null;
  sales: { amount: number; delta: number | null; against?: string } | null; collections: { amount: number; delta: number | null; against?: string } | null; ownFirmsLine: string | null; share: { pct: number; amount: number } | null;
  brandRows: { name: string; amount: number }[]; ageingBuckets: { label: string; value: number }[]; ageingOther: number; teamAttainment: { salesman: string; visits: number; productivePct: number }[]; activity: { author: string | null; action: string; entity: string | null; createdAt: string }[]; actions: Action[];
  needs: NeedsYouData | null; needsLoading: boolean; needsError: string | null; reloadNeeds: () => void; failedPhoneOrders: number;
  monthlyTrend: { name: string; billed: number; collected: number }[]; fyLabel: string;
  waiting: Waiting; loadError: string | null; retry: () => void; secondWave: boolean;
  nav: ReturnType<typeof useNavigate>;
}) {
  const [openOverdue, setOpenOverdue] = useState(0);
  const showOverdue = () => (needs && needs.overdue.count > 0 ? setOpenOverdue((n) => n + 1) : nav('/credit-control'));
  const [bucket, setBucket] = useState<string | null>(null);
  const [promisePicker, setPromisePicker] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  React.useEffect(() => { if (!savedNote) return; const t = setTimeout(() => setSavedNote(''), 5000); return () => clearTimeout(t); }, [savedNote]);
  const show = (wait: boolean, ok: boolean, text: () => string) => (wait ? '…' : ok ? text() : '—');
  const toPack = Number(dispatchCards?.pendingPacking || 0);
  const packed = Number(dispatchCards?.packedNotDispatched || 0);
  const anyWaiting = Object.values(waiting).some(Boolean);
  const flow = ([
    { label: 'Customers', value: show(waiting.retailers, !!retailerCards, () => `${retailerCards!.activeRetailers ?? 0}`), detail: retailerCards && !waiting.retailers ? `active of ${retailerCards.totalRetailers ?? 0} accounts` : 'active accounts', cta: 'Open customers', to:'/retailer-360', tone: 'text-[var(--accent-text)]', icon: IconUsers, pip: 'ok' },
    { label: 'Orders', value: show(waiting.orders, orderCards?.needsApproval != null, () => `${orderCards!.needsApproval}`), detail: orderCards?.needsApproval != null && !waiting.orders ? `need approval${orderCards.onHold ? ` · On hold: ${orderCards.onHold}` : ''}${orderCards.tallyQueue ? ` · Tally sending / failed: ${orderCards.tallyQueue}` : ''}` : 'need approval', cta: 'Open orders', to:'/order-management?queue=approve', tone: 'text-plum-600', icon: IconReceipt, pip: Number(orderCards?.needsApproval || 0) + Number(orderCards?.onHold || 0) + Number(orderCards?.tallyQueue || 0) > 0 ? 'warn' : 'ok' },
    { label: `${ownBrand()} stock`, value: show(waiting.stock, !!forecastCards, () => `${forecastCards!.highStockoutRisk ?? 0}`), detail: stockCombined ? 'at stockout risk (all firms, each product once)' : 'products at stockout risk', cta: 'Open forecast', to:'/product-strategy', tone: 'text-emerald-600', icon: IconBox, pip: (forecastCards?.highStockoutRisk || 0) > 0 ? 'warn' : 'ok' },
    { label: 'Dispatch', value: show(waiting.dispatch, billsToSend != null || !!dispatchCards, () => `${billsToSend ?? toPack + packed}`), detail: !waiting.dispatch && (billsToSend != null || dispatchCards) ? [billsToSend != null ? 'Tally bills to send' : '', dispatchCards ? `App orders: ${toPack} to pack, ${packed} packed` : ''].filter(Boolean).join(' · ') : 'to pack or send', cta: 'Plan dispatch', to:'/dispatch-shortage', tone: 'text-orange-600', icon: IconArrow, pip: Number(dispatchCards?.deliveryIssues || 0) > 0 ? 'risk' : toPack + packed + (billsToSend || 0) > 0 ? 'warn' : 'ok' },
    { label: 'Money', value: show(waiting.credit, cards?.totalOutstanding != null, () => inr(cards!.totalOutstanding)), detail: owedNote(cards) || 'outstanding now', cta: needs && needs.overdue.count > 0 ? 'See who is late' : 'Review money', to:'/credit-control', tone: 'text-amber-700', icon: IconWallet, pip: Number(cards?.overdueAmount || 0) > 0 ? 'risk' : 'ok', onClick: needs && needs.overdue.count > 0 ? showOverdue : undefined },
    { label: 'Service', value: show(waiting.service, serviceCases != null, () => `${serviceCases}`), detail: 'open cases now', cta: 'Open service', to:'/service-centres', tone: 'text-emerald-600', icon: IconSpark, pip: (serviceCases || 0) > 0 ? 'warn' : 'ok' },
  ] as TodayFlowItem[]).filter((x) => !noOwnBrandCard(x.label));
  const ageingTotal = ageingBuckets.reduce((a, b) => a + b.value, 0) + ageingOther;
  return <section className="space-y-6 pb-6">
    { }
    <div className="aurora rounded-[24px] border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-6 md:px-8">
        <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent-text)]">Dashboard</p><h1 className="mt-1 text-4xl font-bold tracking-[-0.05em] text-[var(--text)] dark:text-white">{greet()}{userName ? `, ${userName.split(' ')[0]}` : ''}.</h1><p className="mt-1 font-serif text-3xl italic tracking-tight text-[var(--text)]">Here is how the business is moving.</p>
          { }
          <p className="mt-2 text-xs text-[var(--text-3)]">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} · {firmLabel} · {periodLabel}{anyWaiting && <span role="status" className="ml-2 inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[var(--text-4)]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />updating</span>}</p>
          {loadError && <p role="status" className="mt-2 text-xs text-[var(--warn)]">Some figures could not load ({loadError}). They show —. <button type="button" className="font-semibold underline" onClick={retry}>Try again</button></p>}
        </div>
        { }
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary px-4 py-2 max-md:min-h-[44px]" onClick={() => nav('/order-management')}><IconReceipt width={16} height={16} /> Take an order</button>
          <button className="btn-outline px-4 py-2 max-md:min-h-[44px]" onClick={() => window.dispatchEvent(new Event('avatar:open-ai-assistant'))}><IconSpark width={16} height={16} /> Ask the business</button>
        </div>
      </div>
      <div className={`grid grid-cols-2 divide-y divide-[var(--border)] border-t border-[var(--border)] sm:grid-cols-3 ${flow.length < 6 ? 'lg:grid-cols-5' : 'lg:grid-cols-6'} lg:divide-x lg:divide-y-0`}>{flow.map((item) => <TodayFlowStep key={item.label} item={item} nav={nav} />)}</div>
    </div>
    { }
    <UrgentBanner data={waiting.needs ? null : needs} loading={waiting.needs || (!needs && (waiting.credit || waiting.dispatch))} fallback={actions[0]} onChanged={reloadNeeds}
      problem={(!needs && needsError) || loadError} retry={() => { reloadNeeds(); retry(); }} />
    { }
    {failedPhoneOrders > 0 && <button type="button" onClick={() => nav('/sync-queue')}
      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-[var(--r-lg)] border px-5 py-3 text-left text-sm hover:bg-[var(--surface-2)]"
      style={{ borderColor: 'var(--bad)', background: 'var(--surface)' }}>
      <span className="flex items-center gap-2 font-semibold" style={{ color: 'var(--bad)' }}><IconAlert width={16} height={16} />{failedPhoneOrders.toLocaleString('en-IN')} phone {failedPhoneOrders === 1 ? 'order' : 'orders'} failed to sync</span>
      <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-text)]">Open sync queue<IconArrow width={14} height={14} /></span>
    </button>}
    { }
    <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border sm:grid-cols-3 xl:grid-cols-5 xl:divide-y-0"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      { }
      <HeadlineStat label="Sales" value={show(waiting.period, !!sales, () => inr(sales!.amount))} count={waiting.period || !sales ? null : sales.amount} format={inr} sub={waiting.period ? 'updating…' : sales?.delta != null && sales.against ? `against ${sales.against}` : 'selected period'} tone="brand" onClick={() => nav('/sales')}
        delta={waiting.period ? null : sales?.delta ?? null}
        spark={waiting.chart ? undefined : monthlyTrend.map((m) => m.billed)} sparkTone="var(--viz-1)" sparkTitle={`Billed by month, ${fyLabel.toLowerCase()}`} />
      <HeadlineStat label="Collections" value={show(waiting.period, !!collections, () => inr(collections!.amount))} count={waiting.period || !collections ? null : collections.amount} format={inr} sub={waiting.period ? 'updating…' : collections?.delta != null && collections.against ? `against ${collections.against}` : 'selected period'} tone="green" onClick={() => nav('/receipt')}
        delta={waiting.period ? null : collections?.delta ?? null}
        spark={waiting.chart ? undefined : monthlyTrend.map((m) => m.collected)} sparkTone="var(--viz-2)" sparkTitle={`Collected by month, ${fyLabel.toLowerCase()}`} />
      { }
      <HeadlineStat label="Outstanding" value={show(waiting.credit, cards?.totalOutstanding != null, () => inr(cards!.totalOutstanding))} count={waiting.credit || cards?.totalOutstanding == null ? null : cards.totalOutstanding} format={inr} sub={cards?.advances ? `shops owe ${inr(cards.grossOutstanding)} · paid ahead ${inr(cards.advances)}` : 'current'} tone="amber" onClick={() => nav('/outstanding/receivable')} />
      <HeadlineStat label="Overdue" value={show(waiting.credit, cards?.overdueAmount != null, () => inr(cards!.overdueAmount))} count={waiting.credit || cards?.overdueAmount == null ? null : cards.overdueAmount} format={inr} sub={waiting.credit ? 'updating…' : cards?.overdueAmount == null ? 'could not load' : cards.overdueAmount > 0 ? (needs && !waiting.needs ? `${needs.overdue.count.toLocaleString('en-IN')} shops · see who` : 'needs follow-up') : 'clear'} tone={cards?.overdueAmount == null ? 'ink' : cards.overdueAmount > 0 ? 'red' : 'green'} onClick={showOverdue} />
      { }
      <HeadlineStat label={`${ownBrand()} share`} value={show(waiting.brands, !!share, () => `${share!.pct}%`)} sub={waiting.brands ? 'updating…' : share ? `${inr(share.amount)} this period` : 'not available'} tone="green" onClick={() => nav('/sales', { state: { groupBy: 'rootStockGroup' } })} />
    </div>
    {ownFirmsLine && !waiting.period && <p className="-mt-4 px-1 text-xs text-[var(--text-4)]">{ownFirmsLine}</p>}

    { }
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
    <div className="flex min-w-0 flex-col gap-4">
    { }
    {(needs || needsLoading || needsError || waiting.needs || actions.length > 0) && <NeedsYouList data={waiting.needs ? null : needs} loading={needsLoading || waiting.needs} error={waiting.needs ? null : needsError} reload={reloadNeeds} extras={actions} openOverdue={openOverdue} />}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
    {!secondWave && <section className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4"><h2 className="font-bold">Where revenue comes from</h2><p className="mt-1 text-xs text-[var(--text-4)]">Loading after the figures above…</p></section>}
    {brandRows.length > 0 && <section className={`overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)] ${waiting.brands ? 'opacity-60' : ''}`}><div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4"><div><h2 className="font-bold">Where revenue comes from</h2><p className="mt-0.5 text-xs text-[var(--text-3)]">{waiting.brands ? 'Updating…' : 'Brands in the selected period'}</p></div><button className="text-sm font-semibold text-[var(--accent-text)]" onClick={() => nav('/sales', { state: { groupBy: 'rootStockGroup' } })}>View sales report →</button></div>{ }
<div className="divide-y divide-[var(--border-soft)]">{brandRows.slice(0, 5).map((brand, i) => {
  const top = Math.max(...brandRows.slice(0, 5).map((b) => b.amount), 0);
  return <button key={brand.name} onClick={() => nav('/sales', { state: { groupBy: 'rootStockGroup', search: brand.name } })} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--surface-3)]">
    <span className="min-w-0 flex-1">
      <span className="block break-words text-[length:var(--t-base)] font-medium" style={{ color: 'var(--text)' }}>{brand.name}</span>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--surface-3)' }}>
        <span className="block h-full rounded-full" style={{ width: `${top > 0 ? Math.max(2, (brand.amount / top) * 100) : 0}%`, background: `var(--viz-${(i % 6) + 1})` }} />
      </span>
    </span>
    <strong className="shrink-0 text-[length:var(--t-base)] tabular-nums" style={{ color: 'var(--text)' }}>{inr(brand.amount)}</strong>
    <IconArrow style={{ color: 'var(--text-4)' }} width={15} height={15} />
  </button>;
})}</div></section>}
    {!waiting.credit && (ageingBuckets.some((b) => b.value > 0) || ageingOther !== 0) && <section className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)]"><div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-4"><div className="min-w-0"><h2 className="font-bold">Ageing of what you are owed</h2><p className="mt-0.5 text-xs text-[var(--text-3)]">₹{Math.round(cards?.grossOutstanding ?? cards?.totalOutstanding ?? 0).toLocaleString('en-IN')} shops owe, before advances, by age of the open bills</p></div><button className="shrink-0 text-sm font-semibold text-[var(--accent-text)] max-md:min-h-[44px]" onClick={() => nav('/outstanding/receivable')}>View outstanding →</button></div>{ }
<div className="flex flex-col items-center gap-4 p-5">
  <div className="shrink-0" style={{ width: 140, height: 140 }}>
    { }
    <Donut showLegend={false} data={ageingBuckets.map((b) => ({ name: `${b.label} days`, value: Math.max(0, b.value) }))} />
  </div>
  { }
  <div className="w-full min-w-0">{ageingBuckets.map((b, i) => {
    const canOpen = !!needs?.ageing?.[b.label]?.rows.length && !waiting.needs;
    return <button key={b.label} type="button" disabled={!canOpen} onClick={() => setBucket(bucket === b.label ? null : b.label)}
      className={`flex w-full items-center justify-between gap-3 border-b py-2 text-left ${canOpen ? 'cursor-pointer hover:bg-[var(--surface-2)]' : 'cursor-default'}`} style={{ borderColor: 'var(--border-soft)' }}>
      <span className="flex min-w-0 items-start gap-2" style={{ color: 'var(--text-3)' }}>
        <i className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: `var(--viz-${(i % 6) + 1})` }} />
        <span className="min-w-0">
          <span className="block text-[length:var(--t-sm)]">Bills {b.label} days old</span>
          {canOpen && <span className="block text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{needs!.ageing[b.label].count.toLocaleString('en-IN')} shops</span>}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-[length:var(--t-base)] font-semibold tabular-nums" style={{ color: b.label === '90+' && b.value > 0 ? 'var(--bad)' : 'var(--text)' }}>{inr(b.value)}{canOpen && <IconArrow width={12} height={12} style={{ color: 'var(--text-4)', transform: bucket === b.label ? 'rotate(90deg)' : undefined }} />}</span>
    </button>;
  })}
    {Math.round(ageingOther) !== 0 && <div className="flex w-full items-center justify-between gap-3 border-b py-2" style={{ borderColor: 'var(--border-soft)' }}>
      <span className="min-w-0 pl-[18px]" style={{ color: 'var(--text-3)' }}>
        <span className="block text-[length:var(--t-sm)]">{ageingOther > 0 ? 'Not on a dated bill' : 'Paid on account, not yet set against bills'}</span>
        <span className="block text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{ageingOther > 0 ? 'Opening balance, on account or bill without a date' : 'Takes this much off the bills above'}</span>
      </span>
      <span className="shrink-0 text-[length:var(--t-base)] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>{ageingOther < 0 ? '−' : ''}{inr(Math.abs(ageingOther))}</span>
    </div>}
    <div className="flex w-full items-center justify-between gap-3 pt-2">
      <span className="pl-[18px] text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>Total receivable</span>
      <span className="shrink-0 text-[length:var(--t-base)] font-bold tabular-nums" style={{ color: 'var(--text)' }}>{inr(ageingTotal)}</span>
    </div>
  </div>
</div>
{bucket && needs?.ageing?.[bucket] && <div className="border-t border-[var(--border)]">
  <div className="flex items-center justify-between bg-[var(--surface-2)] px-4 py-2 text-xs font-bold uppercase tracking-[0.08em] text-[var(--text-3)]">
    <span>Most money in {bucket} days</span>
    <button type="button" className="font-semibold normal-case tracking-normal text-[var(--accent-text)]" onClick={() => setBucket(null)}>Close</button>
  </div>
  <ShopList rows={needs.ageing[bucket].rows} onChanged={reloadNeeds} metric={(r) => `${inrShort(r.bucketAmount)} in ${bucket} days`} />
</div>}
</section>}
      </div>
    {monthlyTrend.length > 0 && <section className={`overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)] ${waiting.chart ? 'opacity-60' : ''}`}>
      <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4"><div><h2 className="font-bold">Billed vs collected</h2><p className="mt-0.5 text-xs text-[var(--text-3)]">{waiting.chart ? 'Updating…' : `${fyLabel}, by month · same figures as the Sales and Receipt reports`}</p></div></div>
      <div className="p-5" style={{ height: 240 }}>
        <MultiLine data={monthlyTrend} curve="linear" showDots series={[{ key: 'billed', label: 'Billed', color: PALETTE[0] }, { key: 'collected', label: 'Collected', color: PALETTE[2] }]} />
      </div>
    </section>}
    </div>

    { }
    <div className="flex min-w-0 flex-col gap-4">
      { }
      { }
      <SectionCard title="Quick actions">
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {([
            { key: 'receipts', label: 'Payments received', sub: 'Receipts synced from Tally', icon: IconWallet, go: () => nav('/receipt') },
            { key: 'promise', label: 'Record a promise', sub: 'When a shop says it will pay', icon: IconClock, go: () => setPromisePicker(true) },
            { key: 'stock', label: 'Check stock', sub: 'Live from Tally', icon: IconBox, go: () => nav('/stock') },
            { key: 'shop', label: 'Open a retailer', sub: 'Full 360 view', icon: IconUsers, go: () => nav('/retailer-360') },
            { key: 'statement', label: 'Send a statement', sub: 'Get the balance confirmed', icon: IconReceipt, go: () => nav('/account-confirmation') },
          ]).map((q) => (
            <button key={q.key} onClick={q.go}
              className="flex items-center gap-2.5 rounded-[var(--r-md)] border p-2.5 text-left transition-colors hover:bg-[var(--surface-2)]"
              style={{ borderColor: 'var(--border-soft)' }}>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[var(--r-sm)]" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
                <q.icon width={15} height={15} />
              </span>
              <span className="min-w-0">
                <b className="block break-words text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>{q.label}</b>
                <small className="block break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{q.sub}</small>
              </span>
            </button>
          ))}
        </div>
      </SectionCard>
      <CollectionBySalesmanCard enabled={secondWave} />
      {teamAttainment.length > 0 && <SectionCard title={`Team attainment (${periodLabel.toLowerCase()})`}>
        <div className="space-y-2">{teamAttainment.slice(0, 6).map((s) => <div key={s.salesman} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-1.5 text-sm last:border-0"><span className="min-w-0 break-words font-medium">{s.salesman}</span><span className="shrink-0 text-xs text-[var(--text-4)]">{s.visits} visits</span><span className={`shrink-0 text-xs font-semibold ${s.productivePct >= 70 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>{s.productivePct}% productive</span></div>)}</div>
      </SectionCard>}
      {activity.length > 0 && <SectionCard title="Live activity">
        <div className="space-y-2">{activity.slice(0, 6).map((row, i) => <div key={i} className="border-b border-[var(--border)] py-1.5 text-sm last:border-0"><span className="font-medium">{row.author || 'System'}</span> <span className="text-[var(--text-3)]">{row.action}{row.entity ? ` — ${row.entity}` : ''}</span><div className="text-xs text-[var(--text-4)]">{isoToTimeAgo(row.createdAt)}</div></div>)}</div>
      </SectionCard>}
    </div>
    </div>
    {promisePicker && <PromisePicker firm={firm} onClose={() => setPromisePicker(false)} onSaved={(shop) => { setSavedNote(`Promise saved for ${shop}.`); reloadNeeds(); }} />}
    {savedNote && <div role="status" className="fixed bottom-4 left-1/2 z-[70] -translate-x-1/2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm shadow-[var(--sh-2)]">{savedNote} <button type="button" className="ml-2 text-xs font-semibold text-[var(--accent-text)]" onClick={() => setSavedNote('')}>OK</button></div>}
  </section>;
}
function AdminHome() {
  const { firm, companies, range, preset } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const credit = useAsync(() => creditControlRepo.overview(firm), [firm]);
  const dispatch = useAsync(() => dispatchRepo.overview(firm), [firm]);
  const bills = useAsync(() => dispatchRepo.bills(firm, 'to_send'), [firm]);
  const orders = useAsync(() => orderManagementRepo.overview(firm), [firm]);
  const retailers = useAsync(() => retailerRepo.overview(firm, range), [firm, range]);
  const salesReport = useAsync(() => reportService.grouped({ firm, range, fact: 'sales', groupBy: 'month', valueMode: 'amount' }), [firm, range]);
  const receiptReport = useAsync(() => reportService.grouped({ firm, range, fact: 'receipt', groupBy: 'month', valueMode: 'amount' }), [firm, range]);
  const service = useAsync(() => serviceOverview(firm, companies), [firm, companies]);
  const { data: needsData, loading: needsLoading, error: needsError, reload: reloadNeeds, stale: needsStale } = useAsync(() => loadNeedsYou(firm), [firm]);
  const needs = needsStale ? null : needsData;
  const firstWave: AsyncState<unknown>[] = [credit, dispatch, orders, retailers, salesReport, receiptReport];
  const secondWave = useAfterFirst(`${firm}|${range?.from || ''}|${range?.to || ''}`, firstWave.every((s) => !s.loading && !s.stale));

  const brandRevenue = useAsync(() => (secondWave ? salesService.report(firm, range, 'rootStockGroup', 'amount', '') : Promise.resolve(null)), [firm, range, secondWave]);
  const stock = useAsync(() => (secondWave ? stockRiskSummary(firm) : Promise.resolve(null)), [firm, secondWave]);
  const { data: salesmanExecution } = useAsync(() => (secondWave ? productStrategyRepo.salesmanExecution(firm, range) : Promise.resolve(null)), [firm, range, secondWave]);
  const { data: activity } = useAsync(() => (secondWave ? iamRepo.unifiedAuditLogs({ firm, from: range?.from, to: range?.to, limit: 6 }) : Promise.resolve(null)), [firm, range, secondWave]);
  const { data: syncReports } = useAsync(() => (secondWave ? syncQueueRepo.reports(firm).catch(() => null) : Promise.resolve(null)), [firm, secondWave]);
  const failedPhoneOrders = useMemo(() => {
    if (!syncReports) return 0;
    const extra = (syncReports as unknown as { unauthorizedSync?: typeof syncReports.failedSync }).unauthorizedSync || [];
    const ids = new Set([...(syncReports.failedSync || []), ...extra].filter((q) => q.entity_type === 'order' && q.status !== 'Synced').map((q) => q.id));
    return ids.size;
  }, [syncReports]);

  const followsPeriod = preset === 'all' || (!!range?.from && !!range?.to && daysSpanned(range.from, range.to) >= 60);
  const fyRange = useMemo(() => (followsPeriod ? range ?? null : presetToRange('thisFY')), [followsPeriod, range]);
  const fyBilled = useAsync(() => (!followsPeriod && secondWave ? reportService.grouped({ firm, range: fyRange, fact: 'sales', groupBy: 'month', valueMode: 'amount' }) : Promise.resolve(null)), [firm, fyRange, followsPeriod, secondWave]);
  const fyCollected = useAsync(() => (!followsPeriod && secondWave ? reportService.grouped({ firm, range: fyRange, fact: 'receipt', groupBy: 'month', valueMode: 'amount' }) : Promise.resolve(null)), [firm, fyRange, followsPeriod, secondWave]);


  const cr = shown(credit); const dp = shown(dispatch); const tb = shown(bills); const od = shown(orders); const rt = shown(retailers);
  const sr = shown(salesReport); const rr = shown(receiptReport); const sv = shown(service);
  const br = shown(brandRevenue); const st = shown(stock);
  const billed = followsPeriod ? sr.data : shown(fyBilled).data;
  const collected = followsPeriod ? rr.data : shown(fyCollected).data;
  const monthlyTrend = useMemo(() => monthTrend(billed, collected, fyRange), [billed, collected, fyRange]);
  const waiting = {
    credit: cr.waiting, dispatch: dp.waiting || tb.waiting, orders: od.waiting, retailers: rt.waiting,
    period: sr.waiting || rr.waiting, service: sv.waiting,
    stock: !secondWave || st.waiting, brands: !secondWave || br.waiting,
    needs: needsStale ? needsLoading || !needsError : needsLoading && !needsData,
    chart: followsPeriod ? sr.waiting || rr.waiting : !secondWave || shown(fyBilled).waiting || shown(fyCollected).waiting,
  };
  const loadError = firstWave.map((s) => (shown(s).data == null && !shown(s).waiting ? s.error : null)).find(Boolean) || null;

  const c = cr.data?.cards; const d = dp.data?.cards; const r = rt.data?.cards;
  const actions: Action[] = countActions({
    c, d, r,
    highStockoutRisk: st.data?.cards.highStockoutRisk || 0,
    riskProducts: st.data?.topRisk || [],
  });

  return <TodayAdminSurface
    firm={firm}
    needs={needs}
    needsLoading={needsLoading}
    needsError={needsError}
    reloadNeeds={reloadNeeds}
    failedPhoneOrders={failedPhoneOrders}
    userName={user?.name}
    firmLabel={firm === '__combined__' ? 'All firms' : (companies.find((company) => company.key === firm)?.name || firm)}
    periodLabel={PRESET_LABELS[preset] || 'Selected period'}
    cards={c}
    dispatchCards={d}
    billsToSend={tb.data?.counts ? tb.data.counts.toSend : null}
    orderCards={od.data}
    retailerCards={r}
    forecastCards={st.data?.cards}
    stockCombined={!!st.data?.combined}
    serviceCases={sv.data ? sv.data.openComplaints : null}
    sales={periodFigure(sr.data)}
    collections={periodFigure(rr.data)}
    ownFirmsLine={ownFirmsNote(sr.data, rr.data)}
    share={avatarShare(br.data)}
    brandRows={br.data?.rows ?? []}
    ageingBuckets={cr.data?.ageingBuckets ?? []}
    ageingOther={Number(cr.data?.ageingOther) || 0}
    teamAttainment={salesmanExecution?.rows ?? []}
    activity={activity?.rows ?? []}
    actions={actions}
    monthlyTrend={monthlyTrend}
    fyLabel={followsPeriod ? (PRESET_LABELS[preset] || 'Selected period') : PRESET_LABELS.thisFY}
    waiting={waiting}
    loadError={loadError}
    retry={() => firstWave.forEach((s) => s.reload())}
    secondWave={secondWave}
    nav={nav}
  />;

}

function shown<T>(s: AsyncState<T>): { data: T | null; waiting: boolean } {
  if (s.stale) return { data: null, waiting: s.loading || !s.error };
  return { data: s.data, waiting: s.loading && s.data == null };
}

type AnyList = AsyncState<unknown>;
function figure<T>(s: AsyncState<T>, value: (d: T) => string | number) {
  const { data, waiting } = shown(s);
  return data != null ? value(data) : waiting ? '…' : '—';
}
const emptyText = (s: AnyList, text: string) => (shown(s).data != null ? text : shown(s).waiting ? 'Loading…' : 'Not known yet: this list could not be read.');

function useAnswered(lists: AnyList[]) {
  const all = lists.every((s) => !s.loading);
  const [once, setOnce] = useState(false);
  React.useEffect(() => { if (all) setOnce(true); }, [all]);
  return all || once;
}

function NotReadNote({ lists }: { lists: AnyList[] }) {
  const failed = lists.filter((s) => { const x = shown(s); return x.data == null && !x.waiting; });
  const booksLoading = failed.some((s) => /books are loading/i.test(s.error || ''));
  const again = () => failed.forEach((s) => s.reload());
  const latest = React.useRef(again);
  latest.current = again;
  React.useEffect(() => {
    if (!booksLoading) return;
    const t = setInterval(() => latest.current(), 30_000);
    return () => clearInterval(t);
  }, [booksLoading]);
  if (!failed.length) return null;
  const why = Array.from(new Set(failed.map((s) => s.error).filter(Boolean))).join(' · ');
  return <p role="status" className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-4 py-3 text-[var(--warn)]">
    {booksLoading ? 'The books are still loading after a restart. What is not known yet shows —, not 0. This page asks again by itself.' : `Some sections could not load (${why}). They show —, not 0.`}
    {' '}<button type="button" className="font-semibold underline" onClick={again}>Try again now</button>
  </p>;
}

async function stockRiskSummary(firm: string) {
  try {
    return await productStrategyRepo.stockRisk(firm);
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e;
    const rep = await productStrategyRepo.report(firm);
    return {
      cards: { totalProducts: rep.cards?.totalProducts ?? 0, highStockoutRisk: rep.cards?.highStockoutRisk ?? 0, reorderNow: rep.cards?.reorderNow ?? 0 },
      topRisk: (rep.forecasts || []).filter((f) => f.stockoutRisk === 'High').sort((a, b) => b.salesValue - a.salesValue).slice(0, 5).map((f) => f.tallyName),
      combined: firm === '__combined__',
    };
  }
}

function SalesmanHome() {
  const { firm } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const retailers = useAsync(() => retailerRepo.listAll({ firm }), [firm]);
  const credit = useAsync(() => creditControlRepo.outstandingRisk(firm), [firm]);
  const dispatch = useAsync(() => dispatchRepo.orders(firm), [firm]);
  const shortages = useAsync(() => shortageRepo.list(firm), [firm]);
  const promises = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const confirmations = useAsync(() => accountConfirmationRepo.latestPerRetailer(firm), [firm]);
  const orders = useAsync(() => orderManagementRepo.list({ firm }), [firm]);
  const lists = [retailers, credit, dispatch, shortages, promises, confirmations, orders];

  if (!useAnswered(lists)) return <Loading />;
  const myRetailers = shown(retailers).data?.rows;
  const myOrders = shown(dispatch).data?.rows || [];
  const myOutstanding = (shown(credit).data?.rows || []).filter((r) => r.outstanding > 0)
    .sort((a, b) => (b.overdue - a.overdue) || (b.outstanding - a.outstanding))
    .map((r) => ({ ...r, daysOld: shopDaysOld(r) }));
  const statements = shown(confirmations).data?.rows;
  const myConfirmations = myRetailers && statements ? myConfirmationCounts(myRetailers, statements) : { disputed: 0, neverSent: 0 };

  return (
    <div className="space-y-4">
      <RoleHomeHeader title="My work" sub="Only your own retailers, orders, shortages and promises." userName={user?.name} />
      <NotReadNote lists={lists} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="My Retailers" value={figure(retailers, (d) => d.rows.length)} tone="blue" onClick={() => nav('/retailer-360')} />
        <Kpi label="My Orders (Pending)" value={figure(orders, (d) => d.rows.filter(isOpenOrder).length)} tone="amber" onClick={() => nav('/order-management')} />
        <Kpi label="My Shortages" value={figure(shortages, (d) => d.rows.filter((s) => s.recoveryStatus === 'Shortage Pending').length)} tone="red" onClick={() => nav('/dispatch-shortage')} />
        <Kpi label="My Open Promises" value={figure(promises, (d) => d.rows.filter((p) => p.promise_status === 'Open').length)} tone="amber" onClick={() => nav('/credit-control?view=promises')} />
      </div>
      {(myConfirmations.disputed > 0 || myConfirmations.neverSent > 0) && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {myConfirmations.disputed > 0 && <Kpi label="Statements Disputed" value={myConfirmations.disputed} tone="red" onClick={() => nav('/retailer-360')} />}
          {myConfirmations.neverSent > 0 && <Kpi label="Never Sent a Statement" value={myConfirmations.neverSent} tone="amber" onClick={() => nav('/retailer-360')} />}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        { }
        <SectionCard title="My Outstanding Retailers" sub={myOutstanding.length > 6 ? `Top 6 of ${myOutstanding.length}, most overdue first` : 'Most overdue first'} flush action={myOutstanding.length > 6 ? { label: 'All', onClick: () => nav('/credit-control') } : undefined}>
          <ShopList rows={myOutstanding.slice(0, 6)} showTask={false} empty={emptyText(credit, 'No outstanding — clean slate.')} />
        </SectionCard>
        <SectionCard title="My Dispatch Updates" sub="Tap an order to see where it is" flush>
          <OrderLines rows={myOrders.slice(0, 6)} readOnly empty={emptyText(dispatch, 'No orders yet.')} right={(o) => o.status} />
        </SectionCard>
      </div>
    </div>
  );
}

type OrderLike = { firm: string; orderNumber: string; orderVoucherNo?: string; retailer?: string };
function OrderLines<T extends OrderLike>({ rows, readOnly, empty, right, title }: { rows: T[]; readOnly?: boolean; empty: string; right: (r: T) => React.ReactNode; title?: (r: T) => React.ReactNode }) {
  const acts = useRowActions();
  if (!rows.length) return <p className="px-[var(--card-p)] py-3 text-sm text-[var(--text-4)]">{empty}</p>;
  return <div className="text-xs">
    {rows.map((o, i) => <button key={`${o.firm}::${o.orderNumber}::${i}`} type="button" onClick={() => acts.openOrder({ firm: o.firm, orderNumber: o.orderNumber, readOnly })}
      className="flex w-full items-center justify-between gap-3 border-b border-[var(--border)] px-[var(--card-p)] py-2 text-left last:border-0 hover:bg-[var(--surface-2)]">
      <span className="min-w-0 break-words">{title ? title(o) : <><b className="font-semibold text-[var(--text)]">{o.orderVoucherNo || o.orderNumber}</b>{o.retailer ? <span className="text-[var(--text-3)]"> — {o.retailer}</span> : null}</>}</span>
      <span className="flex shrink-0 items-center gap-1 text-[var(--text-4)]">{right(o)}<IconArrow width={12} height={12} /></span>
    </button>)}
    {acts.modals}
  </div>;
}

function SeniorSalesmanHome() {
  const { firm } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const retailers = useAsync(() => retailerRepo.listAll({ firm, oldBooks: 1 }), [firm]); 
  const dispatch = useAsync(() => dispatchRepo.orders(firm), [firm]);
  const promises = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const shortages = useAsync(() => shortageRepo.list(firm), [firm]);
  const confirmations = useAsync(() => accountConfirmationRepo.latestPerRetailer(firm), [firm]);
  const teamOrders = useAsync(() => orderManagementRepo.list({ firm }), [firm]);
  const needs = useAsync(() => loadNeedsYou(firm), [firm]);
  const lists = [retailers, dispatch, promises, shortages, confirmations];

  if (!useAnswered(lists)) return <Loading />;
  const teamRetailers = shown(retailers).data?.rows;
  const statements = shown(confirmations).data?.rows;
  const teamConfirmations = teamRetailers && statements ? myConfirmationCounts(teamRetailers, statements) : { disputed: 0, neverSent: 0 };
  const money = shown(needs);

  return (
    <div className="space-y-4">
      <RoleHomeHeader title="My team" sub="You + your junior salesmen, combined." userName={user?.name} />
      <NotReadNote lists={[...lists, teamOrders, needs]} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Team Retailers" value={figure(retailers, (d) => d.rows.filter((r) => !r.oldBookOnly).length)} tone="blue" onClick={() => nav('/retailer-360')} />
        <Kpi label="Team Sales" value={figure(retailers, (d) => inr(d.rows.reduce((a, r) => a + (r.totalSales || 0), 0)))} tone="green" />
        <Kpi label="Team Open Orders" value={figure(teamOrders, (d) => d.rows.filter(isOpenOrder).length)} tone="amber" onClick={() => nav('/order-management')} />
        <Kpi label="Team Open Promises" value={figure(promises, (d) => d.rows.filter((p) => p.promise_status === 'Open').length)} tone="amber" onClick={() => nav('/credit-control?view=promises')} />
      </div>
      { }
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Team Orders in Dispatch" value={figure(dispatch, (d) => d.rows.length)} tone="blue" onClick={() => nav('/dispatch-shortage')} />
      </div>
      {teamConfirmations.disputed > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Statements Disputed" value={teamConfirmations.disputed} tone="red" onClick={() => nav('/retailer-360')} />
        </div>
      )}
      <NeedsYouList title="Team money to collect" data={money.data} loading={needs.loading} error={needs.error} reload={needs.reload} extras={[]} only={['overdue', 'latePromises']} />
      <SectionCard title="Team Shortages" sub="Tap a row to open its order" flush>
        <OrderLines rows={(shown(shortages).data?.rows || []).slice(0, 8)} readOnly empty={emptyText(shortages, 'No shortages for the team.')}
          title={(s) => <><b className="font-semibold text-[var(--text)]">{s.itemName}</b><span className="text-[var(--text-3)]"> — {s.retailer}</span></>}
          right={(s) => <span className="text-amber-600 dark:text-amber-400">{s.recoveryStatus}</span>} />
      </SectionCard>
    </div>
  );
}

function AccountantHome() {
  const { firm } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const credit = useAsync(() => creditControlRepo.overview(firm), [firm]);
  const holdList = useAsync(() => creditControlRepo.holds(firm, 'Active'), [firm]);
  const promises = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const shortages = useAsync(() => shortageRepo.list(firm, 'Shortage Pending'), [firm]);
  const needs = useAsync(() => loadNeedsYou(firm), [firm]);
  const lists = [credit, holdList, promises, shortages];

  if (!useAnswered(lists)) return <Loading />;
  const moneyCounts = countActions({ c: shown(credit).data?.cards }).filter((a) => ['overdue', 'latePromises', 'broken', 'holds'].includes(a.key));
  const money = shown(needs), holds = shown(holdList).data;

  return (
    <div className="space-y-4">
      <RoleHomeHeader title="Accountant" sub="Approval queue, payment holds, promises due, shortages." userName={user?.name} />
      <NotReadNote lists={[...lists, needs]} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Total Outstanding" value={figure(credit, (d) => (d.cards.totalOutstanding == null ? '—' : inr(d.cards.totalOutstanding)))} sub={owedNote(credit.data?.cards)} tone="red" onClick={() => nav('/credit-control')} />
        <Kpi label="Active Holds" value={figure(holdList, (d) => d.rows.length)} tone="amber" onClick={() => nav('/credit-control?view=holds')} />
        <Kpi label="Promises Due/Overdue" value={figure(promises, (d) => d.rows.filter((p) => p.liveStatus === 'Due Today' || p.liveStatus === 'Overdue').length)} tone="amber" onClick={() => nav('/credit-control?view=promises')} />
        <Kpi label="Shortage Items Pending" value={figure(shortages, (d) => d.rows.length)} tone="amber" onClick={() => nav('/dispatch-shortage')} />
      </div>
      <NeedsYouList title="Money to follow up" data={money.data} loading={needs.loading} error={needs.error} reload={needs.reload} only={['overdue', 'latePromises', 'holds']} extras={moneyCounts} />
      { }
      {needs.error && !money.data && <SectionCard title="Payment Holds — Active" sub="Tap a shop to open its hold" flush>
        {!holds ? <p className="px-[var(--card-p)] py-3 text-sm text-[var(--text-4)]">{emptyText(holdList, '')}</p> : holds.rows.length === 0 ? <p className="px-[var(--card-p)] py-3 text-sm text-[var(--text-4)]">No active holds.</p> : (
          <div className="text-xs">{holds.rows.slice(0, 8).map((h) => <button key={h.id} type="button" onClick={() => nav(`/credit-control?view=holds&retailer=${encodeURIComponent(h.retailer_ledger_name)}`)}
            className="flex w-full items-center justify-between gap-3 border-b border-[var(--border)] px-[var(--card-p)] py-2 text-left last:border-0 hover:bg-[var(--surface-2)]">
            <span className="min-w-0 break-words font-semibold text-[var(--text)]">{h.retailer_ledger_name}</span>
            <span className="flex shrink-0 items-center gap-1 text-[var(--text-4)]">{h.hold_reason}<IconArrow width={12} height={12} /></span>
          </button>)}</div>
        )}
      </SectionCard>}
    </div>
  );
}

function DispatcherHome() {
  const { firm } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const overview = useAsync(() => dispatchRepo.overview(firm), [firm]);
  const orders = useAsync(() => dispatchRepo.orders(firm), [firm]);

  if (!useAnswered([overview, orders])) return <Loading />;
  const cards = shown(overview).data?.cards;
  const pending = (shown(orders).data?.rows || []).filter((o) => o.status === 'Packing Pending');
  const issues = (shown(orders).data?.rows || []).filter((o) => o.status === 'Delivery Issue');

  return (
    <div className="space-y-4">
      <RoleHomeHeader title="Dispatch" sub="Packing queue, dispatch queue, transport, delivery issues." userName={user?.name} />
      <NotReadNote lists={[overview, orders]} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Pending Packing" value={figure(overview, (d) => d.cards.pendingPacking ?? 0)} tone="amber" onClick={() => nav('/dispatch-shortage')} />
        <Kpi label="Packed, Not Dispatched" value={figure(overview, (d) => d.cards.packedNotDispatched ?? 0)} tone="blue" onClick={() => nav('/dispatch-shortage')} />
        <Kpi label="In Transport" value={figure(overview, (d) => d.cards.inTransport ?? 0)} tone="blue" onClick={() => nav('/dispatch-shortage')} />
        { }
        <Kpi label="Sent Today" value={figure(overview, (d) => d.cards.dispatchedToday ?? 0)} tone="blue" onClick={() => nav('/dispatch-shortage')} />
        <Kpi label="Part Sent Orders" value={figure(overview, (d) => d.cards.partialDispatches ?? 0)} tone="amber" note={cards?.partialDispatches ? `${cards.partLeftText || cards.partLeftQty} still to send` : undefined} onClick={() => nav('/dispatch-shortage')} />
        <Kpi label="Delivery Issues" value={figure(overview, (d) => d.cards.deliveryIssues ?? 0)} tone="red" onClick={() => nav('/dispatch-shortage')} />
      </div>
      <SectionCard title="Packing Queue" sub="Tap an order to open it and update its status" flush
        action={pending.length > 10 ? { label: `All ${pending.length}`, onClick: () => nav('/dispatch-shortage') } : undefined}>
        <OrderLines rows={pending.slice(0, 10)} empty={emptyText(orders, 'Nothing pending packing.')} right={(o) => `${o.itemCount} items`} />
      </SectionCard>
      {issues.length > 0 && <SectionCard title="Delivery Issues" sub="Tap an order to open it" flush
        action={issues.length > 10 ? { label: `All ${issues.length}`, onClick: () => nav('/dispatch-shortage') } : undefined}>
        <OrderLines rows={issues.slice(0, 10)} empty="No delivery issues." right={(o) => <span className="text-red-600 dark:text-red-400">{o.issueReason || 'Issue'}</span>} />
      </SectionCard>}
    </div>
  );
}

export default function RoleHomePage() {
  const { user } = useAuth();
  if (!user) return null;
  switch (user.role) {
    case 'Admin': return <AdminHome />;
    case 'Salesman': return <SalesmanHome />;
    case 'Senior Salesman': return <SeniorSalesmanHome />;
    case 'Accountant': return <AccountantHome />;
    case 'Dispatcher': return <DispatcherHome />;
    default: return <AdminHome />;
  }
}
