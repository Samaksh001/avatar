import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync, type AsyncState } from '../../app/useAsync';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { dispatchRepo, shortageRepo, billsFor } from '../../data/repositories/dispatchShortageRepo';
import { orderService } from '../../services';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { taskRepo } from '../../data/repositories/taskRepo';
import { fieldForceRepo } from '../../data/repositories/fieldForceRepo';
import { reportRepo } from '../../data/repositories/reportRepo';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import { notificationRepo } from '../../data/repositories/iamRepo';
import { salesTargetsRepo } from '../../data/repositories/salesTargetsRepo';
import { metricLabel, type SalesTargetsResponse } from '../../types/salesTargets';
import type { DispatchOrderRow } from '../../types/dispatchShortage';
import type { OrderRow } from '../../types/orderManagement';
import type { TaskRow } from '../../types/task';
import type { Role } from '../../types/iam';
import type { RetailerRow } from '../../types/retailer';
import { ShopRow } from '../components/ShopRow';
import { presetToRange } from '../../utils/dateRanges';
import { isReady, isToBill } from '../../utils/shortageBilled';
import { isOpenOrder, isShopOrderWaiting, isShopOwnOrder } from '../../utils/openOrders';
import { displayDate, inr } from '../../utils/format';
import { indiaIsoDate, indiaYmd } from '../../utils/indiaDate';
import { useRegisterRefresh } from '../usePullToRefresh';
import { ActionRow } from '../ActionRow';
import Dashboard from './Dashboard';
import { SyncCard } from '../offline/SyncCard';
import { OtherCompanyHint, leftWords } from './dispatchShared';
import { pointsRepo, productTasksRepo } from '../../data/repositories/taskMachineRepo';
import { pointsBalanceText, pointsWaiting } from '../pointsWaiting';
import { Group, ListRow, EmptyState, Notice, Skeleton, StatusText, TextAction, toneText, type Tone } from '../ui';

const OPEN_DISPATCH = new Set(['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport']);
const ORDER_TONE: Record<string, Tone> = { Submitted: 'amber', Approved: 'green', 'Payment Hold': 'red', 'Shortage Pending': 'amber', Rejected: 'red', Draft: 'ink' };

const plural = (n: number) => (n === 1 ? '' : 's');
const whoText = (names: (string | null | undefined)[]) => {
  const shops = [...new Set(names.filter((n): n is string => !!n))];
  return shops.length <= 1 ? (shops[0] || '') : `${shops[0]} and ${shops.length - 1} other shop${plural(shops.length - 1)}`;
};

function queryMetric(value: number | null | undefined, query: Pick<AsyncState<unknown>, 'loading' | 'error'>): React.ReactNode {
  if (query.loading) return '…';
  return query.error || value === null || value === undefined ? '—' : value.toLocaleString('en-IN');
}

function queryMoney(value: number | null | undefined, query: Pick<AsyncState<unknown>, 'loading' | 'error'>): string {
  if (query.loading) return '…';
  return query.error ? '—' : inr(value);
}

function currentMonth(): string {
  return indiaIsoDate().slice(0, 7);
}

function normalizeDate(value: string | null | undefined): string {
  if (!value) return '';
  return value.slice(0, 10).replace(/\D/g, '').slice(0, 8);
}

function isToday(value: string | null | undefined, today: string): boolean {
  return normalizeDate(value) === today;
}

function isOpenTask(task: TaskRow): boolean {
  return task.status === 'Assigned' || task.status === 'Pending';
}

function isDelayed(order: DispatchOrderRow, today: string): boolean {
  const expected = normalizeDate(order.expectedDeliveryDate);
  return OPEN_DISPATCH.has(order.status) && !!expected && expected < today;
}

function disputedConfirmations(myRetailers: { firm: string; ledgerName: string; id: string }[], confirmationRows: { firm: string; retailer_ledger_name: string; retailer_id: string; status: string }[] | undefined) {
  const mine = new Set(myRetailers.map((r) => `${r.firm}::${r.ledgerName}`));
  return (confirmationRows || []).filter((c) => c.status === 'Disputed' && mine.has(`${c.firm}::${c.retailer_ledger_name}`));
}

function RefreshWarning({ errors }: { errors: (string | null)[] }) {
  const failed = errors.filter(Boolean).length;
  if (!failed) return null;
  return <Notice>{failed} part{plural(failed)} of this page could not refresh. Figures that could not load show —. Pull down to try again.</Notice>;
}

type ActionItem = { key: string; title: string; subtitle?: string; right?: React.ReactNode; tone: Tone; to: string };

function appOrdersWaiting(orders: OrderRow[]): ActionItem[] {
  const rows = orders.filter(isShopOrderWaiting);
  if (!rows.length) return [];
  return [{ key: 'apporders', title: `${rows.length} order${plural(rows.length)} from your shops' app`, subtitle: `Waiting for the office to approve · ${whoText(rows.map((r) => r.retailer_ledger_name))}`, tone: 'purple', to: '/m/orders' }];
}


function DayHeader({ items, loading, from }: { items: ActionItem[]; loading: boolean; from: { error: string | null }[] }) {
  const date = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const headline = loading ? 'Checking your day…'
    : items.length === 0 && from.some((q) => q.error) ? 'Your day could not be checked yet. Pull down to try again.'
    : items.length === 0 ? 'Nothing needs you right now.'
    : `${items.length} thing${plural(items.length)} need${items.length === 1 ? 's' : ''} you today.`;
  return (
    <div className="-mx-3 -mt-3 bg-[image:var(--aurora)] px-4 pb-4 pt-4">
      <div className="text-[13px] text-[var(--text-3)]">{date}</div>
      <div className="mt-0.5 font-[family-name:var(--f-display)] text-[24px] font-semibold leading-tight tracking-[-0.01em] text-[var(--text)]" aria-live="polite">{headline}</div>
    </div>
  );
}

function NeedsYou({ items }: { items: ActionItem[] }) {
  const nav = useNavigate();
  if (items.length === 0) return null;
  return (
    <Group title="Needs you">
      {items.map((item) => (
        <ListRow key={item.key} title={item.title} subtitle={item.subtitle} right={item.right}
          leading={<span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${item.tone === 'red' ? 'bg-[var(--bad)]' : item.tone === 'amber' ? 'bg-[var(--warn)]' : 'bg-[var(--accent)]'}`} />}
          onClick={() => nav(item.to)} />
      ))}
    </Group>
  );
}

type Figure = { label: string; value: React.ReactNode; tone?: Tone; to: string; sub?: string };
function Figures({ items }: { items: Figure[] }) {
  const nav = useNavigate();
  return (
    <section aria-label="Key numbers" className="grid grid-cols-2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--border-soft)] shadow-[var(--sh-1)]" style={{ gap: 1 }}>
      {items.map((f) => (
        <button key={f.label} onClick={() => nav(f.to)} className="flex min-h-[76px] min-w-0 flex-col items-start justify-start bg-[var(--surface)] px-4 py-3 text-left active:bg-[var(--surface-3)]">
          <div className="text-[12.5px] text-[var(--text-3)]">{f.label}</div>
          <div className={`mt-1 truncate font-[family-name:var(--f-display)] text-[21px] font-semibold leading-tight tabular-nums ${toneText[f.tone || 'ink']}`}>{f.value}</div>
          {f.sub && <div className="mt-0.5 break-words text-[11.5px] text-[var(--text-4)]">{f.sub}</div>}
        </button>
      ))}
    </section>
  );
}

function Preview({ title, to, empty, children, count }: { title: string; to: string; empty: string; children: React.ReactNode[]; count?: number }) {
  const nav = useNavigate();
  return (
    <Group title={count ? `${title} · ${count.toLocaleString('en-IN')}` : title} action={<TextAction onClick={() => nav(to)}>See all</TextAction>}>
      {children.length === 0 ? <EmptyState title={empty} /> : children}
    </Group>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="space-y-5 pb-2">{children}</div>;
}


function AttendanceStrip({ checkedIn, done, loading, failed, since, visits }: { checkedIn: boolean; done: boolean; loading: boolean; failed?: boolean; since?: string | null; visits?: number | null }) {
  const nav = useNavigate();
  const text = loading ? 'Checking attendance…' : failed ? 'Attendance did not load' : checkedIn ? `Checked in${since ? ` at ${since}` : ''}` : done ? 'Checked out' : 'Not checked in yet';
  return (
    <div className="flex items-center gap-3 rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] py-2 pl-4 pr-2 shadow-[var(--sh-1)]">
      <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${checkedIn ? 'bg-[var(--ok)]' : done ? 'bg-[var(--text-4)]' : 'bg-[var(--warn)]'}`} />
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-semibold text-[var(--text)]">{text}</div>
        {visits != null && visits > 0 && <div className="text-[12px] text-[var(--text-3)]">{visits} visit{plural(visits)} today</div>}
      </div>
      { }
      {!loading && (
        <button onClick={() => nav('/m/visits?tab=attendance')} className={`min-h-11 shrink-0 rounded-[var(--r-md)] px-4 text-[14px] font-semibold ${checkedIn ? 'border border-[var(--border)] text-[var(--text-2)] active:bg-[var(--surface-3)]' : 'bg-[var(--accent)] text-[var(--on-accent)] active:bg-[var(--accent-hover)]'}`}>
          {checkedIn ? 'Check out' : done ? 'Check in again' : 'Check in'}
        </button>
      )}
    </div>
  );
}

function timeOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value.includes('T') ? value : value.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

const METRIC_ORDER: Record<string, number> = { total_sales: 0, avatar_sales: 1, collection: 3 };
const TARGET_TONE: Record<string, { bar: string; text: string }> = {
  Achieved: { bar: 'bg-[var(--ok)]', text: 'text-[var(--ok)]' },
  'On Track': { bar: 'bg-[var(--accent)]', text: 'text-[var(--accent-text)]' },
  Behind: { bar: 'bg-[var(--warn)]', text: 'text-[var(--warn)]' },
  'At Risk': { bar: 'bg-[var(--bad)]', text: 'text-[var(--bad)]' },
  Missed: { bar: 'bg-[var(--bad)]', text: 'text-[var(--bad)]' },
  'Not started': { bar: 'bg-[var(--text-4)]', text: 'text-[var(--text-3)]' },
};

function ymdToDate(ymd: string): Date {
  const d = normalizeDate(ymd);
  return new Date(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
}

function TargetCard({ targets }: { targets: AsyncState<SalesTargetsResponse> }) {
  const today = indiaYmd();
  const current = (targets.data?.rows || [])
    .filter((t) => t.scopeType === 'salesman' && normalizeDate(t.periodStart) <= today && today <= normalizeDate(t.periodEnd))
    .sort((a, b) => (METRIC_ORDER[a.metric] ?? 2) - (METRIC_ORDER[b.metric] ?? 2) || normalizeDate(a.periodEnd).localeCompare(normalizeDate(b.periodEnd)));
  const soonestEnd = current.map((t) => ymdToDate(t.periodEnd)).sort((a, b) => a.getTime() - b.getTime())[0];
  const daysLeft = soonestEnd ? Math.max(0, Math.ceil((soonestEnd.getTime() - ymdToDate(today).getTime()) / 864e5) + 1) : null;
  const month = new Date().toLocaleDateString('en-IN', { month: 'long' });
  return (
    <section aria-label="Your target" className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3.5 shadow-[var(--sh-1)]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-[var(--text-2)]">Your target{current.length ? '' : ` for ${month}`}</h2>
        {daysLeft !== null && <span className="text-[12.5px] text-[var(--text-3)]">{daysLeft} day{plural(daysLeft)} left</span>}
      </div>
      {targets.loading ? <div className="mt-3 h-10 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-3)]" />
        : targets.error ? <div className="mt-1.5 text-[13px] text-[var(--text-3)]">Target could not load. Pull down to try again.</div>
        : current.length === 0 ? <div className="mt-1.5 text-[13px] text-[var(--text-3)]">No target set yet. Your manager sets it on the Sales Targets page.</div>
        : (
          <div className="mt-2.5 space-y-3.5">
            {current.map((t) => {
              const tone = TARGET_TONE[t.status] || TARGET_TONE['On Track'];
              const pct = Math.max(0, Math.round(t.pct));
              return (
                <div key={t.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13.5px] font-medium text-[var(--text-2)]">{metricLabel(t.metric, true)}</span>
                    <span className={`text-[13px] font-semibold tabular-nums ${tone.text}`}>{pct}% · {t.status}</span>
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2">
                    <span className="font-[family-name:var(--f-display)] text-[19px] font-semibold leading-tight tabular-nums text-[var(--text)]">
                      {inr(t.actual)} <span className="text-[14px] font-medium text-[var(--text-3)]">of {inr(t.targetAmount)}</span>
                    </span>
                    {t.remaining > 0 && <span className="shrink-0 text-[12px] tabular-nums text-[var(--text-4)]">{inr(t.remaining)} to go</span>}
                  </div>
                  <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-3)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} aria-label={`${metricLabel(t.metric, true)} target`}>
                    <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.min(100, pct)}%` }} />
                    {t.expectedPct != null && t.expectedPct > 0 && t.expectedPct < 100 && <div aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-[var(--text-2)]" style={{ left: `${t.expectedPct}%` }} />}
                  </div>
                  {t.expectedByToday != null && t.expectedPct != null && t.expectedPct > 0 && t.expectedPct < 100 && (
                    <div className="mt-1 text-[12px] text-[var(--text-3)]">By today it should be {inr(t.expectedByToday)} ({Math.round(t.expectedPct)}% of the period gone){t.actual >= t.expectedByToday ? ' · ahead' : ` · ${inr(t.expectedByToday - t.actual)} behind`}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
    </section>
  );
}

function GapShops({ targets, retailers }: { targets: AsyncState<SalesTargetsResponse>; retailers: RetailerRow[] }) {
  const { firm } = useApp();
  const nav = useNavigate();
  const today = indiaYmd();
  const target = (targets.data?.rows || [])
    .filter((t) => t.scopeType === 'salesman' && t.metric === 'total_sales' && normalizeDate(t.periodStart) <= today && today <= normalizeDate(t.periodEnd))
    .sort((a, b) => normalizeDate(a.periodEnd).localeCompare(normalizeDate(b.periodEnd)))[0];
  const from = target ? normalizeDate(target.periodStart) : '';
  const to = target ? normalizeDate(target.periodEnd) : '';
  const gap = target ? Math.max(0, target.remaining) : 0;
  const wanted = gap > 0 && !!from && !!to;
  const shops = useAsync(async () => {
    if (!wanted) return null;
    const range = { from, to };
    const lastYear = await reportRepo.grouped({ firm, fact: 'sales', groupBy: 'ledger', range, compareWith: 'prev_year' });
    const picks = new Map<string, { name: string; before: number; when: string }>();
    const add = (rows: { name: string; amount: number; prev: number }[], when: string) => {
      for (const row of rows) {
        const key = row.name.trim().toLowerCase();
        if (row.prev > 0 && row.amount <= 0 && !picks.has(key)) picks.set(key, { name: row.name, before: row.prev, when });
      }
    };
    add(lastYear.rows || [], 'last year');
    if (picks.size < 5) {
      const end = ymdToDate(to);
      const wholeMonth = from.endsWith('01') && from.slice(0, 6) === to.slice(0, 6) && new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate() === end.getDate();
      const before = await reportRepo.grouped({ firm, fact: 'sales', groupBy: 'ledger', range, compareWith: 'prev_period' });
      add(before.rows || [], wholeMonth ? 'last month' : 'just before this period');
    }
    return [...picks.values()];
  }, [firm, from, to, wanted]);
  if (!wanted || shops.error || (shops.data && shops.data.length === 0)) return null;
  const mine = new Map(retailers.map((row) => [row.ledgerName.trim().toLowerCase(), row]));
  const rows = (shops.data || [])
    .map((s) => ({ ...s, shop: mine.get(s.name.trim().toLowerCase()) }))
    .filter((s): s is typeof s & { shop: RetailerRow } => !!s.shop)
    .sort((a, b) => b.before - a.before).slice(0, 5);
  if (!shops.loading && rows.length === 0) return null;
  const together = rows.reduce((sum, s) => sum + s.before, 0);
  return (
    <Group title="Shops that can close the gap">
      {shops.loading ? <div className="p-3"><Skeleton rows={2} /></div> : (
        <>
          <div className="border-b border-[var(--border-soft)] px-4 py-2.5 text-[12.5px] text-[var(--text-3)]">
            They bought before but have no bill yet this time. {together >= gap ? `Together they bought ${inr(together)}; you need ${inr(gap)} more.` : `You need ${inr(gap)} more.`}
          </div>
          {rows.map((s) => (
            <ShopRow key={s.shop.id} title={s.shop.ledgerName} phone={s.shop.mobile}
              subtitle={`Bought ${inr(s.before)} ${s.when}`}
              right={s.shop.outstanding > 0 ? inr(s.shop.outstanding) : undefined} rightSub={s.shop.outstanding > 0 ? 'owes' : undefined} tone="red"
              onClick={() => nav(`/m/retailer/${encodeURIComponent(s.shop.id)}`)} />
          ))}
        </>
      )}
    </Group>
  );
}

function PointsCard({ fieldTasks, userId }: { fieldTasks: TaskRow[] | null | undefined; userId: number }) {
  const nav = useNavigate();
  const { firm } = useApp();
  const balance = useAsync(() => pointsRepo.balance(), [firm]);
  const goals = useAsync(() => productTasksRepo.list({ firm }).catch(() => null), [firm]);
  const openTaskPoints = pointsWaiting(fieldTasks, goals.data?.rows, userId);
  return (
    <button type="button" onClick={() => nav('/m/task-machine')}
      className="flex w-full items-center justify-between gap-3 rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-3.5 py-3 text-left active:bg-[var(--surface-3)]">
      <div className="min-w-0">
        <div className="text-[12px] text-[var(--text-3)]">Your points</div>
        <div className="text-[22px] font-bold leading-tight tabular-nums text-[var(--accent-text)]">{pointsBalanceText(balance.data, balance.loading)}</div>
      </div>
      <div className="text-right text-[12px] text-[var(--text-3)]">
        {openTaskPoints > 0 ? <div><b className="text-[var(--text)]">+{openTaskPoints}</b> waiting in your tasks</div> : <div>Do tasks to earn points</div>}
        <div className="font-semibold text-[var(--accent-text)]">Leaderboard & gifts</div>
      </div>
    </button>
  );
}

function SalesmanHome({ userId }: { userId: number }) {
  const { firm } = useApp();
  const nav = useNavigate();
  const retailers = useAsync(() => retailerRepo.listAll({ firm, sort: 'outstanding' }), [firm]);
  const overdue = useAsync(() => creditControlRepo.outstandingRisk(firm), [firm]);
  const month = presetToRange('thisMonth');
  const collected = useAsync(() => reportRepo.grouped({ firm, fact: 'receipt', groupBy: 'salesmen', range: month, compareWith: 'none' }), [firm, month?.from]);
  const promises = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const attendance = useAsync(() => fieldForceRepo.attendanceToday(), []);
  const visits = useAsync(() => fieldForceRepo.visits({ firm, month: currentMonth() }), [firm]);
  const tasks = useAsync(() => taskRepo.list({ firm, assignedToUserId: userId }), [firm, userId]);
  const orders = useAsync(() => orderManagementRepo.list({ firm }), [firm]);
  const route = useAsync(() => fieldForceRepo.todayShops(firm, 60).catch(() => null), [firm]);
  const confirmations = useAsync(() => accountConfirmationRepo.latestPerRetailer(firm), [firm]);
  const targets = useAsync(() => salesTargetsRepo.list(firm, 'salesman'), [firm]);

  const today = indiaYmd();
  const myRetailers = retailers.data?.rows || [];
  const myPromises = (promises.data?.rows || []).filter((row) => row.promise_status === 'Open').sort((x, y) => String(x.promise_date).localeCompare(String(y.promise_date)));
  const myTasks = (tasks.data?.rows || []).filter(isOpenTask);
  const myOrders = (orders.data?.rows || []).filter(isOpenOrder);
  const myDisputes = disputedConfirmations(myRetailers, confirmations.data?.rows);
  const todayVisits = (visits.data?.rows || []).filter((row) => isToday(row.visit_date, today));
  const a = attendance.data?.attendance;
  const checkedIn = !!a?.check_in_time && !a.check_out_time;
  const toCollect = myRetailers.reduce((sum, row) => sum + Math.max(0, row.outstanding || 0), 0);
  const overdueAmount = (overdue.data?.rows || []).reduce((sum, row) => sum + Math.max(0, row.overdue || 0), 0);
  const collectedAmount = collected.data?.total?.amount ?? null;
  const tasksByDue = myTasks.slice().sort((x, y) => normalizeDate(x.due_date).localeCompare(normalizeDate(y.due_date)));
  const lateTasks = tasksByDue.filter((task) => !!task.due_date && normalizeDate(task.due_date) < today);
  const overduePromises = myPromises.filter((row) => row.liveStatus === 'Overdue');
  const overduePromiseAmount = overduePromises.reduce((sum, row) => sum + (row.promise_amount || 0), 0);
  const holdOrders = myOrders.filter((row) => row.status === 'Payment Hold' && !isShopOwnOrder(row));
  const openVisits = (visits.data?.rows || []).filter((row) => row.user_id === userId && !!row.time_in && !row.time_out);
  const promisesToday = myPromises.filter((row) => row.liveStatus === 'Due Today');
  const tasksToday = tasksByDue.filter((task) => !!task.due_date && normalizeDate(task.due_date) === today);
  const routeShops = (route.data?.rows || []).filter((row) => row.rank === 1 && !row.visitedToday);
  const overdueShops = (overdue.data?.rows || []).filter((row) => (row.overdue || 0) > 0).sort((x, y) => (y.overdue || 0) - (x.overdue || 0));

  const attention: ActionItem[] = [
    ...(openVisits.length > 0 ? [{ key: 'visit', title: openVisits.length === 1 ? 'A visit is still open' : `${openVisits.length} visits are still open`, subtitle: `${whoText(openVisits.map((r) => r.retailer_ledger_name))} · end it when you leave`, tone: 'amber' as Tone, to: '/m/visits?tab=visit' }] : []),
    ...(overduePromises.length > 0 ? [{ key: 'overdue', title: `Collect ${inr(overduePromiseAmount)}`, subtitle: `${overduePromises.length} promise${plural(overduePromises.length)} past the date · ${whoText(overduePromises.map((r) => r.retailer_ledger_name))}`, tone: 'red' as Tone, to: '/m/credit' }] : []),
    ...(myDisputes.length > 0 ? [{ key: 'disputes', title: `${myDisputes.length} statement${plural(myDisputes.length)} disputed`, subtitle: whoText(myDisputes.map((r) => r.retailer_ledger_name)), tone: 'red' as Tone, to: `/m/retailer/${encodeURIComponent(myDisputes[0].retailer_id)}` }] : []),
    ...(holdOrders.length > 0 ? [{ key: 'holds', title: `${holdOrders.length} order${plural(holdOrders.length)} held for payment`, subtitle: whoText(holdOrders.map((r) => r.retailer_ledger_name)), tone: 'amber' as Tone, to: '/m/orders' }] : []),
    ...appOrdersWaiting(myOrders),
    ...(lateTasks.length > 0 ? [{ key: 'tasks', title: `${lateTasks.length} task${plural(lateTasks.length)} past the due date`, subtitle: lateTasks[0].title, tone: 'red' as Tone, to: '/m/tasks' }] : []),
    ...(promisesToday.length > 0 ? [{ key: 'promises-today', title: `${promisesToday.length} promise${plural(promisesToday.length)} due today`, subtitle: whoText(promisesToday.map((r) => r.retailer_ledger_name)), tone: 'amber' as Tone, to: '/m/credit?tab=promises' }] : []),
    ...(tasksToday.length > 0 ? [{ key: 'tasks-today', title: `${tasksToday.length} task${plural(tasksToday.length)} due today`, subtitle: tasksToday[0].title, tone: 'amber' as Tone, to: '/m/tasks' }] : []),
    ...(routeShops.length > 0 ? [{ key: 'route', title: `${routeShops.length} shop${plural(routeShops.length)} on today's route`, subtitle: whoText(routeShops.map((r) => r.ledgerName)), tone: 'purple' as Tone, to: '/m/visits' }] : []),
    ...(overdueShops.length > 0 ? [{ key: 'overdue-shops', title: `${overdueShops.length} shop${plural(overdueShops.length)} past the credit days`, subtitle: whoText(overdueShops.map((r) => r.retailer)), right: inr(overdueAmount), tone: 'red' as Tone, to: '/m/credit?tab=outstanding' }] : []),
  ].slice(0, 6);

  useRegisterRefresh(() => { route.reload(); retailers.reload(); overdue.reload(); collected.reload(); promises.reload(); attendance.reload(); visits.reload(); tasks.reload(); orders.reload(); confirmations.reload(); targets.reload(); });
  const loading = [retailers, promises, orders, tasks, overdue, visits].some((q) => q.loading);
  const quiet = myRetailers.filter((row) => row.inactiveDays != null && row.inactiveDays >= 30 && (row.totalSales || 0) > 0)
    .sort((x, y) => (y.totalSales || 0) - (x.totalSales || 0)).slice(0, 4);

  return (
    <Page>
      <DayHeader items={attention} loading={loading} from={[retailers, promises, orders, tasks, overdue, visits, confirmations]} />
      <AttendanceStrip checkedIn={checkedIn} done={!!a?.check_out_time} loading={attendance.loading} failed={!!attendance.error && !a} since={timeOf(a?.check_in_time)} visits={visits.loading || visits.error ? null : todayVisits.length} />
      {openVisits[0] && (
        <div className="flex items-center gap-3 rounded-[var(--r-lg)] border-2 border-[var(--ok-line)] bg-[var(--surface)] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] text-[var(--ok)]">Visit in progress{timeOf(openVisits[0].time_in) ? ` since ${timeOf(openVisits[0].time_in)}` : ''}</div>
            <div className="break-words text-[15px] font-semibold">{openVisits[0].retailer_ledger_name}</div>
          </div>
          <button type="button" onClick={() => nav('/m/visits?tab=visit', { state: { end: true } })} className="min-h-11 shrink-0 rounded-[var(--r-md)] bg-[var(--accent)] px-4 text-[14px] font-semibold text-[var(--on-accent)] active:bg-[var(--accent-hover)]">End visit</button>
        </div>
      )}
      <ActionRow role="Salesman" />
      <PointsCard fieldTasks={tasks.data?.rows} userId={userId} />
      <SyncCard />
      <NeedsYou items={attention} />
      <TargetCard targets={targets} />
      {!retailers.loading && <GapShops targets={targets} retailers={myRetailers} />}
      <Figures items={[
        { label: 'Your retailers owe', value: queryMoney(toCollect, retailers), tone: toCollect > 0 ? 'red' : 'ink', to: '/m/credit?tab=outstanding', sub: overdue.loading ? '…' : overdue.error ? 'from your retailers' : `${inr(overdueAmount)} past credit days` },
        { label: 'Collected this month', value: queryMoney(collectedAmount, collected), tone: 'green', to: '/m/retailers?v=sales&r=receipts', sub: 'receipts in Tally' },
        { label: 'Open orders', value: queryMetric(myOrders.length, orders), to: '/m/orders' },
        { label: 'Tasks to do', value: queryMetric(myTasks.length, tasks), tone: myTasks.length ? 'purple' : 'ink', to: '/m/tasks' },
      ]} />
      {!tasks.loading && !tasks.error && tasksByDue.length > 0 && (
        <Preview title="My tasks" to="/m/tasks" empty="No tasks for you" count={tasksByDue.length}>
          {tasksByDue.slice(0, 3).map((task) => {
            const late = !!task.due_date && normalizeDate(task.due_date) < today;
            return (
              <ListRow key={task.id} title={task.title}
                subtitle={task.target_retailer_ledger_name || task.target_product_name || task.task_type}
                right={<StatusText tone={late ? 'red' : 'ink'}>{late ? 'Late' : 'Due'} {displayDate(task.due_date)}</StatusText>}
                onClick={() => nav('/m/tasks')} />
            );
          })}
        </Preview>
      )}
      { }
      {promises.loading ? <Skeleton rows={2} /> : !promises.error && (
        <Preview title="Payment promises" to="/m/credit?tab=promises" empty="No open promises. Record one when a retailer says when he will pay." count={myPromises.length}>
          {myPromises.slice(0, 4).map((row) => (
            <ListRow key={row.id} title={row.retailer_ledger_name}
              subtitle={<StatusText tone={row.liveStatus === 'Overdue' ? 'red' : row.liveStatus === 'Due Today' ? 'amber' : 'ink'}>{row.liveStatus === 'Overdue' ? 'Missed' : row.liveStatus === 'Due Today' ? 'Due today' : 'Due'} {displayDate(row.promise_date)}{row.related_order ? ` · ${row.related_order}` : ''}</StatusText>}
              right={inr(row.promise_amount)} onClick={() => nav('/m/credit?tab=promises')} />
          ))}
        </Preview>
      )}
      {!retailers.loading && quiet.length > 0 && (
        <Preview title="Not billed lately" to="/m/retailers" empty="">
          {quiet.map((row) => (
            <ListRow key={row.id} title={row.ledgerName}
              subtitle={`Last bill ${row.inactiveDays} days ago`}
              right={row.outstanding > 0 ? inr(row.outstanding) : undefined} rightSub={row.outstanding > 0 ? 'owes' : undefined} tone="red"
              onClick={() => nav(`/m/retailer/${encodeURIComponent(row.id)}`)} />
          ))}
        </Preview>
      )}
      <RefreshWarning errors={[retailers.error, overdue.error, collected.error, promises.error, attendance.error, visits.error, tasks.error, orders.error, confirmations.error, targets.error]} />
    </Page>
  );
}

function SeniorHome() {
  const { firm } = useApp();
  const nav = useNavigate();
  const retailers = useAsync(() => retailerRepo.listAll({ firm, oldBooks: 1 }), [firm]); 
  const attendance = useAsync(() => fieldForceRepo.attendance({ date: indiaYmd() }), [firm]);
  const visits = useAsync(() => fieldForceRepo.visits({ firm, month: currentMonth() }), [firm]);
  const orders = useAsync(() => orderManagementRepo.list({ firm }), [firm]);
  const promises = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const confirmations = useAsync(() => accountConfirmationRepo.latestPerRetailer(firm), [firm]);

  const today = indiaYmd();
  const teamRetailers = retailers.data?.rows || [];
  const teamSales = teamRetailers.reduce((sum, row) => sum + (row.totalSales || 0), 0);
  const present = (attendance.data?.rows || []).filter((row) => !!row.check_in_time);
  const teamVisits = (visits.data?.rows || []).filter((row) => isToday(row.visit_date, today));
  const pendingOrders = (orders.data?.rows || []).filter(isOpenOrder);
  const openPromises = (promises.data?.rows || []).filter((row) => row.promise_status === 'Open');
  const teamDisputes = disputedConfirmations(teamRetailers, confirmations.data?.rows);
  const overdueTeamPromises = openPromises.filter((row) => row.liveStatus === 'Overdue');

  const attention: ActionItem[] = [
    ...(overdueTeamPromises.length > 0 ? [{ key: 'overdue', title: `${overdueTeamPromises.length} payment promise${plural(overdueTeamPromises.length)} past the date`, subtitle: whoText(overdueTeamPromises.map((r) => r.retailer_ledger_name)), tone: 'red' as Tone, to: '/m/credit' }] : []),
    ...(teamDisputes.length > 0 ? [{ key: 'disputes', title: `${teamDisputes.length} statement${plural(teamDisputes.length)} disputed`, subtitle: whoText(teamDisputes.map((r) => r.retailer_ledger_name)), tone: 'red' as Tone, to: '/m/retailers' }] : []),
    ...appOrdersWaiting(pendingOrders),
  ].slice(0, 4);

  useRegisterRefresh(() => { retailers.reload(); attendance.reload(); visits.reload(); orders.reload(); promises.reload(); confirmations.reload(); });
  const loading = [retailers, orders, promises].some((q) => q.loading);

  return (
    <Page>
      <DayHeader items={attention} loading={loading} from={[retailers, promises, orders, confirmations]} />
      <ActionRow role="Senior Salesman" />
      <NeedsYou items={attention} />
      <Figures items={[
        { label: 'Team sales', value: queryMoney(teamSales, retailers), to: '/m/team', sub: 'team retailers, all time' },
        { label: 'Out in the field', value: queryMetric(present.length, attendance), to: '/m/visits' },
        { label: 'Visits today', value: queryMetric(teamVisits.length, visits), to: '/m/visits' },
        { label: 'Open orders', value: queryMetric(pendingOrders.length, orders), to: '/m/orders' },
      ]} />
      {attendance.loading ? <Skeleton rows={3} /> : !attendance.error && (
        <Preview title="Team today" to="/m/visits" empty="Nobody has checked in yet">
          {present.slice(0, 6).map((row) => {
            const who = row.user_name || row.salesman || 'Salesman';
            const count = teamVisits.filter((visit) => (visit.user_id != null && visit.user_id === row.user_id) || (visit.user_id == null && (visit.user_name || visit.salesman) === who)).length;
            return <ListRow key={row.id} title={who} subtitle={<StatusText tone={row.check_out_time ? 'ink' : 'green'}>{row.check_out_time ? 'Checked out' : 'In the field'}</StatusText>} right={`${count} visit${plural(count)}`} onClick={() => nav('/m/visits')} />;
          })}
        </Preview>
      )}
      <RefreshWarning errors={[retailers.error, attendance.error, visits.error, orders.error, promises.error, confirmations.error]} />
    </Page>
  );
}

function AccountantHome() {
  const { firm } = useApp();
  const nav = useNavigate();
  const credit = useAsync(() => creditControlRepo.overview(firm), [firm]);
  const holds = useAsync(() => creditControlRepo.holds(firm, 'Active'), [firm]);
  const promises = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const shortages = useAsync(() => shortageRepo.list(firm), [firm]);
  const orders = useAsync(() => orderManagementRepo.list({ firm }), [firm]);

  const c = credit.data?.cards;
  const promiseRows = promises.data?.rows || [];
  const dueToday = promiseRows.filter((row) => row.liveStatus === 'Due Today');
  const broken = promiseRows.filter((row) => row.promise_status === 'Failed' || row.liveStatus === 'Overdue');
  const toMark = (shortages.data?.rows || []).filter(isToBill);
  const arrived = toMark.filter(isReady);
  const toApprove = (orders.data?.rows || []).filter((row) => row.status === 'Submitted');
  const onHold = holds.data?.rows || [];

  const attention: ActionItem[] = [
    ...(toApprove.length > 0 ? [toApprove.length === 1
      ? { key: 'approve', title: '1 order to approve', subtitle: toApprove[0].retailer_ledger_name, right: inr(toApprove[0].total_amount || 0), tone: 'purple' as Tone, to: '/m/approvals' }
      : { key: 'approve', title: `${toApprove.length} orders to approve`, subtitle: `${inr(toApprove.reduce((s, r) => s + (r.total_amount || 0), 0))} in all · ${toApprove[0].retailer_ledger_name} and ${toApprove.length - 1} more`, tone: 'purple' as Tone, to: '/m/approvals' }] : []),
    ...(broken.length > 0 ? [{ key: 'broken', title: `${broken.length} payment promise${plural(broken.length)} missed`, subtitle: whoText(broken.map((r) => r.retailer_ledger_name)), tone: 'red' as Tone, to: '/m/credit' }] : []),
    ...(dueToday.length > 0 ? [{ key: 'due', title: `${dueToday.length} payment${plural(dueToday.length)} promised for today`, subtitle: whoText(dueToday.map((r) => r.retailer_ledger_name)), tone: 'amber' as Tone, to: '/m/credit' }] : []),
    ...(arrived.length > 0 ? [{ key: 'shortage', title: `${arrived.length} short item${plural(arrived.length)} in stock, to bill`, subtitle: whoText(arrived.map((r) => r.retailer)), tone: 'amber' as Tone, to: '/m/shortage?show=ready' }]
      : toMark.length > 0 ? [{ key: 'shortage', title: `${toMark.length} short item${plural(toMark.length)} to settle`, subtitle: whoText(toMark.map((r) => r.retailer)), tone: 'amber' as Tone, to: '/m/shortage' }] : []),
  ].slice(0, 4);

  useRegisterRefresh(() => { credit.reload(); holds.reload(); promises.reload(); shortages.reload(); orders.reload(); });
  const loading = [orders, promises, holds].some((q) => q.loading);

  return (
    <Page>
      <DayHeader items={attention} loading={loading} from={[orders, promises, holds, shortages]} />
      <ActionRow role="Accountant" />
      <NeedsYou items={attention} />
      <Figures items={[
        { label: 'To approve', value: queryMetric(toApprove.length, orders), tone: toApprove.length ? 'purple' : 'ink', to: '/m/approvals' },
        { label: 'Held for payment', value: queryMetric(onHold.length, holds), to: '/m/credit?tab=holds' },
        { label: 'Overdue to collect', value: queryMoney(c?.overdueAmount, credit), tone: 'red', to: '/m/credit?tab=outstanding' },
        { label: 'Promised today', value: queryMetric(dueToday.length, promises), to: '/m/credit' },
      ]} />
      {orders.loading ? <Skeleton rows={3} /> : !orders.error && (
        <Preview title="Orders to approve" to="/m/approvals" empty="No orders waiting for you" count={toApprove.length}>
          {toApprove.slice(0, 5).map((row) => (
            <ListRow key={row.id} title={row.retailer_ledger_name} subtitle={`${row.order_number}${row.salesman ? ` · ${row.salesman}` : ''}`} right={inr(row.total_amount)} rightSub={displayDate(row.order_date)} onClick={() => nav('/m/approvals')} />
          ))}
        </Preview>
      )}
      {!promises.loading && (dueToday.length > 0 || broken.length > 0) && (
        <Preview title="Payment promises to chase" to="/m/credit" empty="No promises to chase">
          {[...dueToday, ...broken].slice(0, 5).map((row) => (
            <ListRow key={row.id} title={row.retailer_ledger_name} subtitle={<StatusText tone={row.liveStatus === 'Due Today' ? 'amber' : 'red'}>{row.liveStatus === 'Due Today' ? 'Due today' : 'Missed'} · {displayDate(row.promise_date)}</StatusText>} right={inr(row.promise_amount)} onClick={() => nav('/m/credit')} />
          ))}
        </Preview>
      )}
      <RefreshWarning errors={[credit.error, holds.error, promises.error, shortages.error, orders.error]} />
    </Page>
  );
}

function DispatcherHome() {
  const { firm, companies } = useApp();
  const nav = useNavigate();
  const firms = firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [firm];
  const bills = useAsync(() => billsFor(firms), [firms.join('|')]);
  const orders = useAsync(() => dispatchRepo.orders(firm, undefined, undefined, 'app'), [firm]);

  const c = bills.data?.counts;
  const rows = bills.data?.rows || [];
  const toSend = rows.filter((row) => row.status === 'to_send');
  const notSent = rows.filter((row) => row.status === 'not_sent');
  const packing = (orders.data?.rows || []).filter((row) => row.status === 'Packing Pending');
  const problems = (orders.data?.rows || []).filter((row) => row.status === 'Delivery Issue');
  const partLeft = (orders.data?.rows || []).filter((row) => row.dispatchedQty > 0 && row.pendingQty > 0 && !['Delivered', 'Delivery Issue', 'Cancelled', 'Returned'].includes(row.status));

  const attention: ActionItem[] = [
    ...(notSent.length > 0 ? [{ key: 'notsent', title: `${notSent.length} bill${plural(notSent.length)} not sent yet`, subtitle: whoText(notSent.map((r) => r.party)), tone: 'red' as Tone, to: '/m/bills?tab=not_sent' }] : []),
    ...(toSend.length > 0 ? [{ key: 'tosend', title: `${toSend.length} bill${plural(toSend.length)} to send`, subtitle: 'Last 3 days · tap a bill: Packed, then Sent', tone: 'amber' as Tone, to: '/m/bills' }] : []),
    ...(problems.length > 0 ? [{ key: 'problems', title: `${problems.length} delivery problem${plural(problems.length)}`, subtitle: `${whoText(problems.map((r) => r.retailer))}${problems.length === 1 && problems[0].issueReason ? ` · ${problems[0].issueReason}` : ''}`, tone: 'red' as Tone, to: '/m/transport' }] : []),
    ...(packing.length > 0 ? [{ key: 'packing', title: `${packing.length} app order${plural(packing.length)} to pack`, subtitle: whoText(packing.map((r) => r.retailer)), tone: 'purple' as Tone, to: '/m/packing' }] : []),
    ...(partLeft.length > 0 ? [{ key: 'partleft', title: `${partLeft.length} app order${plural(partLeft.length)} part sent`, subtitle: `${partLeft[0].retailer} · ${leftWords(partLeft[0])} still to send`, tone: 'amber' as Tone, to: '/m/transport' }] : []),
  ];

  useRegisterRefresh(() => { bills.reload(); orders.reload(); });

  return (
    <Page>
      <DayHeader items={attention} loading={bills.loading} from={[bills, orders]} />
      <ActionRow role="Dispatcher" />
      <OtherCompanyHint />
      <NeedsYou items={attention} />
      { }
      <Figures items={[
        { label: 'Tally bills to pack', value: queryMetric(toSend.filter((row) => !row.packed).length, bills), tone: toSend.some((row) => !row.packed) ? 'amber' : 'ink', to: '/m/bills', sub: 'last 3 days' },
        { label: 'Bills packed, not sent', value: queryMetric(toSend.filter((row) => row.packed).length, bills), tone: 'blue', to: '/m/bills' },
        { label: 'Bills not sent', value: queryMetric(c?.notSent, bills), tone: c?.notSent ? 'red' : 'ink', to: '/m/bills' },
        { label: 'Bills sent today', value: queryMetric(c?.sentToday, bills), tone: 'green', to: '/m/bills?tab=sent' },
      ]} />
      {bills.loading ? <Skeleton rows={3} /> : !bills.error && (
        <Preview title="To send" to="/m/bills" empty="Nothing to send" count={notSent.length + toSend.length}>
          {[...notSent, ...toSend].slice(0, 8).map((row) => (
            <ListRow key={`${row.firm}-${row.key}`} title={row.party} subtitle={row.status === 'not_sent' ? (row.reason || row.no) : `${row.no} · ${row.itemCount} item${plural(row.itemCount)}`}
              right={<StatusText tone={row.status === 'not_sent' ? 'red' : row.packed ? 'blue' : 'amber'}>{row.status === 'not_sent' ? 'Not sent' : row.packed ? 'Packed' : 'To pack'}</StatusText>}
              rightSub={displayDate(row.date)} onClick={() => nav('/m/bills')} />
          ))}
        </Preview>
      )}
      {!orders.loading && packing.length > 0 && (
        <Preview title="App orders to pack" to="/m/packing" empty="Nothing to pack" count={packing.length}>
          {packing.slice(0, 4).map((row) => (
            <ListRow key={`${row.source}-${row.orderNumber}`} title={row.retailer} subtitle={`${row.orderVoucherNo || row.orderNumber} · ${row.itemCount || 0} item${plural(row.itemCount || 0)}`} onClick={() => nav('/m/packing')} />
          ))}
        </Preview>
      )}
      <RefreshWarning errors={[bills.error, orders.error]} />
    </Page>
  );
}

export default function Home() {
  const { user } = useAuth();
  if (!user) return null;
  switch (user.role) {
    case 'Salesman': return <SalesmanHome userId={user.id} />;
    case 'Senior Salesman': return <SeniorHome />;
    case 'Accountant': return <AccountantHome />;
    case 'Dispatcher': return <DispatcherHome />;
    case 'Admin':
    default: return <Dashboard />;
  }
}
