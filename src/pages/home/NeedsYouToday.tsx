import { ownBrand, ownOr } from '../../app/company';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { AssignTaskModal, telHref, waHref, shop360Href } from '../../components/tasks/AssignTaskModal';
import { CreatePromiseModal } from '../../components/creditControl/CreditActionModals';
import { OrderDetailModal } from '../../components/dispatch/OrderDetailModal';
import { IconAlert, IconArrow } from '../../components/ui/Icons';
import { inr as inrShort, displayDate } from '../../utils/format';
import type { OutstandingRiskRow } from '../../types/creditControl';
import { holdWhat, holdsTitle } from './holdWords';
import { asRiskRow, daysText, type NeedsYouData, type NeedsShop, type NeedsPromise, type NeedsHold, type NeedsOrder } from './needsYouApi';


const rupees = (n: number | null | undefined) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

export interface Action { key: string; tone: 'red' | 'amber' | 'blue'; title: string; metric: string; detail: string; cta: string; to: string }
export function ActionRow({ a, onClick }: { a: Action; onClick: () => void }) {
  const dot = { red: 'bg-red-500', amber: 'bg-amber-500', blue: 'bg-blue-500' }[a.tone];
  const metricTone = { red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400', blue: 'text-blue-600 dark:text-blue-400' }[a.tone];
  return (
    <button onClick={onClick} className="group flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-3 text-left last:border-0 hover:bg-[var(--surface-2)]">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold text-[var(--text)]">{a.title}</span>
          <span className={`text-sm font-bold ${metricTone}`}>{a.metric}</span>
        </div>
        <p className="text-xs text-[var(--text-4)]">{a.detail}</p>
      </div>
      <span className="shrink-0 whitespace-nowrap rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--accent-text)] group-hover:border-[var(--accent-border)] group-hover:bg-[var(--accent-soft)]">{a.cta} →</span>
    </button>
  );
}

export function countActions({ c, d, r, highStockoutRisk, riskProducts }: {
  c?: Record<string, number | null> | null; d?: Record<string, number> | null; r?: Record<string, number> | null;
  highStockoutRisk?: number; riskProducts?: string[];
}): Action[] {
  const names = (riskProducts || []).slice(0, 3);
  const more = (highStockoutRisk || 0) - names.length;
  return ([
    (c?.overdueAmount || 0) > 0 && { key: 'overdue', tone: 'red', title: 'Overdue money', metric: rupees(c!.overdueAmount), detail: 'Owed past the due date.', cta: 'Credit Control', to: '/credit-control' },
    (c?.overduePromises || 0) > 0 && { key: 'latePromises', tone: 'red', title: 'Promise date passed', metric: `${c!.overduePromises}`, detail: 'Shops that did not pay on the date they gave.', cta: 'Promises', to: '/credit-control?view=promises' },
    (c?.brokenPromises || 0) > 0 && { key: 'broken', tone: 'red', title: 'Broken promises', metric: `${c!.brokenPromises}`, detail: 'Promises marked as not kept. Take a new date from these shops.', cta: 'Promises', to: '/credit-control?view=promises' },
    (c?.activeHolds || 0) > 0 && { key: 'holds', tone: 'amber', title: 'On payment hold', metric: `${c!.activeHolds}`, detail: 'Shops or orders held until the shop pays. Release or keep.', cta: 'Holds', to: '/credit-control?view=holds' },
    (highStockoutRisk || 0) > 0 && { key: 'stock', tone: 'amber', title: ownOr(`${ownBrand()} stock running out`, 'Stock running out'), metric: `${highStockoutRisk}`, detail: names.length ? `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}.` : 'Products likely to run out. Check what to reorder.', cta: 'Product Forecast', to: '/product-strategy' },
    (d?.pendingPacking || 0) > 0 && { key: 'packing', tone: 'amber', title: 'Orders waiting to pack', metric: `${d!.pendingPacking}`, detail: 'Approved orders in the packing queue.', cta: 'Dispatch', to: '/dispatch-shortage' },
    (d?.deliveryIssues || 0) > 0 && { key: 'issues', tone: 'red', title: 'Delivery problems', metric: `${d!.deliveryIssues}`, detail: 'Orders marked with a delivery issue.', cta: 'Dispatch', to: '/dispatch-shortage' },
    (r?.riskyRetailers || 0) > 0 && { key: 'risky', tone: 'red', title: 'Shops at risk', metric: `${r!.riskyRetailers}`, detail: 'Overdue or owing a lot. Protect the account.', cta: 'Shops', to: '/retailer-360' },
  ].filter(Boolean) as Action[]);
}


const chipCls = 'inline-flex items-center whitespace-nowrap rounded-lg border border-[var(--border)] px-2 py-1 text-xs font-medium text-[var(--accent-text)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] max-md:min-h-[44px] max-md:px-3 max-md:text-sm';
function Chip({ label, href, onClick, external, title }: { label: string; href?: string; onClick?: () => void; external?: boolean; title?: string }) {
  if (href) return <a className={chipCls} href={href} title={title} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{label}</a>;
  return <button type="button" className={chipCls} title={title} onClick={onClick}>{label}</button>;
}

type TaskSpec = { firm: string; retailer: string; title: string; taskType: string; notes?: string; dueInDays?: number };
type OrderRef = { firm: string; orderNumber: string; readOnly?: boolean };

export function useRowActions(onChanged?: () => void) {
  const [promiseRow, setPromiseRow] = useState<OutstandingRiskRow | null>(null);
  const [task, setTask] = useState<TaskSpec | null>(null);
  const [order, setOrder] = useState<OrderRef | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 5000); return () => clearTimeout(t); }, [note]);
  const modals = <>
    {promiseRow && <CreatePromiseModal row={promiseRow} onClose={() => setPromiseRow(null)} onCreated={() => { setNote(`Promise saved for ${promiseRow.retailer}.`); onChanged?.(); }} />}
    {task && <AssignTaskModal firm={task.firm} heading="Give to salesman" defaultTitle={task.title} defaultTaskType={task.taskType} targetRetailerLedgerName={task.retailer} defaultNotes={task.notes} dueInDays={task.dueInDays ?? 2} onClose={() => setTask(null)} onCreated={() => setNote(`Task given: ${task.title}.`)} />}
    {order && <OrderDetailModal row={{ firm: order.firm, orderNumber: order.orderNumber }} readOnly={order.readOnly} onClose={() => setOrder(null)} onSaved={() => onChanged?.()} />}
    {note && <div role="status" className="fixed bottom-4 left-1/2 z-[70] -translate-x-1/2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm shadow-[var(--sh-2)]">{note}</div>}
  </>;
  return { openPromise: setPromiseRow, openTask: setTask, openOrder: setOrder, modals };
}
type RowActions = ReturnType<typeof useRowActions>;

function ContactChips({ mobile, waText }: { mobile?: string; waText: string }) {
  const tel = telHref(mobile);
  const wa = waHref(mobile, waText);
  if (!tel && !wa) return <span className="text-[11px] text-[var(--text-4)]">No phone in Tally</span>;
  return <>
    {tel && <Chip label="Call" href={tel} />}
    {wa && <Chip label="WhatsApp" href={wa} external title="Opens WhatsApp with the message ready. You press send." />}
  </>;
}

const DOT = { red: 'bg-red-500', amber: 'bg-amber-500', blue: 'bg-blue-500' };
const METRIC = { red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400', blue: 'text-blue-600 dark:text-blue-400' };
function NamedRow({ tone, name, metric, detail, onOpenName, children }: { tone: 'red' | 'amber' | 'blue'; name: string; metric: string; detail: string; onOpenName: () => void; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--border)] px-4 py-3 last:border-0">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[tone]}`} />
      <button type="button" onClick={onOpenName} className="min-w-[12rem] flex-1 text-left">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold text-[var(--text)] hover:underline">{name}</span>
          <span className={`text-sm font-bold tabular-nums ${METRIC[tone]}`}>{metric}</span>
        </span>
        <span className="block text-xs text-[var(--text-4)]">{detail}</span>
      </button>
      <span className="flex flex-wrap items-center gap-1.5">{children}</span>
    </div>
  );
}


type ShopLike = OutstandingRiskRow & { daysOld?: number | null; bucketAmount?: number };
export const shopDaysOld = (r: { oldestBillDate?: string; daysOld?: number | null }) => {
  if (r.daysOld != null) return r.daysOld;
  const s = String(r.oldestBillDate || '').replace(/-/g, '');
  if (s.length < 8) return null;
  const now = new Date();
  return Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))) / 86400000);
};

export function ShopRow({ row, acts, metric, tone = 'red', showTask = true }: { row: ShopLike; acts: RowActions; metric?: string; tone?: 'red' | 'amber' | 'blue'; showTask?: boolean }) {
  const nav = useNavigate();
  const days = shopDaysOld(row);
  const owed = row.overdue > 0 ? row.overdue : row.outstanding;
  const detail = [
    row.overdue > 0 && row.overdue < row.outstanding ? `${rupees(row.outstanding)} owed in all` : '',
    days != null ? `oldest bill ${daysText(days)}` : '',
    row.salesman ? row.salesman : '',
  ].filter(Boolean).join(' · ');
  const waText = row.overdue > 0
    ? `Namaste. A reminder: ${rupees(owed)} of your bills is past due. Please tell us when you can pay. Thank you.`
    : `Namaste. Your balance with us is ${rupees(owed)}. Please tell us when you can pay. Thank you.`;
  return (
    <NamedRow tone={tone} name={row.retailer} metric={metric || `${inrShort(owed)} ${row.overdue > 0 ? 'overdue' : 'owed'}`} detail={detail || 'Open the shop for its bills'} onOpenName={() => nav(shop360Href(row.firm, row.retailer))}>
      <ContactChips mobile={row.mobile} waText={waText} />
      <Chip label="Promise" onClick={() => acts.openPromise(row)} title="Note the date and amount the shop says it will pay" />
      {showTask && <Chip label="Give to salesman" onClick={() => acts.openTask({ firm: row.firm, retailer: row.retailer, title: `Collect ${rupees(owed)} from ${row.retailer}`, taskType: 'Collect payment', notes: `${rupees(row.overdue)} overdue of ${rupees(row.outstanding)}.${days != null ? ` Oldest bill ${daysText(days)}.` : ''}` })} />}
      <Chip label="Open" onClick={() => nav(shop360Href(row.firm, row.retailer))} />
    </NamedRow>
  );
}

function PromiseRow({ p, acts }: { p: NeedsPromise; acts: RowActions }) {
  const nav = useNavigate();
  const late = p.liveStatus === 'Due Today' ? 'due today' : `${daysText(p.daysLate)} late`;
  const detail = [`promised for ${displayDate(p.promiseDate)}`, p.receiptSince > 0 ? `${rupees(p.receiptSince)} paid since` : '', p.salesman].filter(Boolean).join(' · ');
  return (
    <NamedRow tone={p.liveStatus === 'Due Today' ? 'amber' : 'red'} name={p.retailer} metric={`${inrShort(p.promiseAmount)} · ${late}`} detail={detail} onOpenName={() => nav(shop360Href(p.firm, p.retailer))}>
      <ContactChips mobile={p.mobile} waText={`Namaste. You had promised to pay ${rupees(p.promiseAmount)} by ${displayDate(p.promiseDate)}. Please tell us when it will be paid. Thank you.`} />
      <Chip label="New promise" onClick={() => acts.openPromise(asRiskRow(p))} title="Take a new date from the shop" />
      <Chip label="Give to salesman" onClick={() => acts.openTask({ firm: p.firm, retailer: p.retailer, title: `Collect promised ${rupees(p.promiseAmount)} from ${p.retailer}`, taskType: 'Collect payment', notes: `Promised for ${displayDate(p.promiseDate)}; not paid yet.` })} />
      <Chip label="Open" onClick={() => nav(`/credit-control?view=promises&retailer=${encodeURIComponent(p.retailer)}`)} title="Mark kept or not kept in Credit Control" />
    </NamedRow>
  );
}

function HoldRow({ h, acts }: { h: NeedsHold; acts: RowActions }) {
  const nav = useNavigate();
  const detail = [holdWhat(h), h.daysHeld != null ? `held ${daysText(h.daysHeld)}` : '', h.reason].filter(Boolean).join(' · ');
  return (
    <NamedRow tone="amber" name={h.retailer} metric={h.outstanding > 0 ? `${inrShort(h.outstanding)} owed` : 'on hold'} detail={detail} onOpenName={() => nav(shop360Href(h.firm, h.retailer))}>
      <ContactChips mobile={h.mobile} waText={`Namaste. ${h.orderRef ? `Your order ${h.orderRef} is` : 'Your orders are'} on hold until the old balance${h.outstanding > 0 ? ` of ${rupees(h.outstanding)}` : ''} is paid. Please tell us when you can pay. Thank you.`} />
      <Chip label="Promise" onClick={() => acts.openPromise(asRiskRow(h))} />
      <Chip label="Give to salesman" onClick={() => acts.openTask({ firm: h.firm, retailer: h.retailer, title: `Collect old balance from ${h.retailer} (${h.orderRef ? 'order' : 'shop'} on hold)`, taskType: 'Collect payment', notes: h.orderRef ? `Order ${h.orderRef} is on hold.` : 'The whole shop is on payment hold.' })} />
      <Chip label="Open" onClick={() => nav(`/credit-control?view=holds&retailer=${encodeURIComponent(h.retailer)}`)} title="Release or keep the hold in Credit Control" />
    </NamedRow>
  );
}

function OrderRow({ o, acts, kind }: { o: NeedsOrder; acts: RowActions; kind: 'issue' | 'packing' }) {
  const nav = useNavigate();
  const no = o.orderVoucherNo || o.orderNumber;
  const detail = kind === 'issue'
    ? [`order ${no}`, o.issueReason || 'delivery problem', o.salesman].filter(Boolean).join(' · ')
    : [`order ${no}`, `${o.itemCount} items`, o.daysWaiting != null ? `waiting ${daysText(o.daysWaiting)}` : '', o.salesman].filter(Boolean).join(' · ');
  return (
    <NamedRow tone={kind === 'issue' ? 'red' : 'amber'} name={o.retailer} metric={kind === 'issue' ? 'delivery problem' : 'to pack'} detail={detail} onOpenName={() => nav(shop360Href(o.firm, o.retailer))}>
      {kind === 'issue' && <ContactChips mobile={o.mobile} waText={`Namaste. About your order ${no}: we heard there was a delivery problem. Please tell us what happened.`} />}
      {kind === 'issue' && <Chip label="Give to salesman" onClick={() => acts.openTask({ firm: o.firm, retailer: o.retailer, title: `Sort out delivery problem: ${o.retailer}, order ${no}`, taskType: 'Visit retailer', notes: o.issueReason || undefined })} />}
      <Chip label="Open order" onClick={() => acts.openOrder({ firm: o.firm, orderNumber: o.orderNumber })} />
    </NamedRow>
  );
}


type GroupKey = 'overdue' | 'latePromises' | 'promisesToday' | 'holds' | 'deliveryIssues' | 'packing';
function Group({ title, sub, allLabel, allTo, count, shown, total, onMore, children, innerRef }: {
  title: string; sub?: string; allLabel: string; allTo: string; count: number; shown: number; total: number; onMore?: () => void; children: React.ReactNode; innerRef?: React.Ref<HTMLDivElement>;
}) {
  const nav = useNavigate();
  return (
    <div ref={innerRef} className="border-b border-[var(--border)] last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-2)] px-4 py-2">
        <span className="text-xs font-bold text-[var(--text-3)]">{title} <span className="font-semibold text-[var(--text-4)]">· {count.toLocaleString('en-IN')}{sub ? ` · ${sub}` : ''}</span></span>
        <button type="button" className="text-xs font-semibold text-[var(--accent-text)] max-md:inline-flex max-md:min-h-[44px] max-md:items-center max-md:text-sm" onClick={() => nav(allTo)}>{allLabel} →</button>
      </div>
      {children}
      {onMore && shown < total && <button type="button" onClick={onMore} className="flex w-full items-center justify-center gap-1.5 border-t border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-2)] max-md:min-h-[44px]">
        Show {total - shown} more<IconArrow width={12} height={12} />
      </button>}
      {count > total && shown >= total && <button type="button" onClick={() => nav(allTo)} className="flex w-full items-center justify-center gap-1.5 border-t border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-2)]">
        {count - total} more in {allLabel.replace(/^All in /, '')}<IconArrow width={12} height={12} />
      </button>}
    </div>
  );
}

export function NeedsYouList({ data, error, loading, reload, extras, compact = true, openOverdue = 0, title = 'Needs you today', only }: {
  data: NeedsYouData | null; error?: string | null; loading?: boolean; reload?: () => void;
  extras: Action[]; compact?: boolean; openOverdue?: number; title?: string; only?: GroupKey[];
}) {
  const nav = useNavigate();
  const acts = useRowActions(reload);
  const first = compact ? 3 : 1000;
  const [open, setOpen] = useState<Partial<Record<GroupKey, boolean>>>({});
  const overdueRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!openOverdue) return;
    setOpen((o) => ({ ...o, overdue: true }));
    overdueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [openOverdue]);
  const want = (k: GroupKey) => !only || only.includes(k);
  const limit = (k: GroupKey, total: number) => (open[k] ? total : Math.min(first, total));
  const more = (k: GroupKey) => (compact ? () => setOpen((o) => ({ ...o, [k]: true })) : undefined);

  const named: Record<string, boolean> = data ? { overdue: want('overdue'), latePromises: want('latePromises'), holds: want('holds'), packing: want('packing'), issues: want('deliveryIssues') } : {};
  const restCounts = extras.filter((a) => !named[a.key]);
  const allPromises = data ? [...(data.promisesToday?.rows || []), ...data.latePromises.rows] : [];
  const today = data ? {
    count: data.promisesToday ? data.promisesToday.count : data.latePromises.rows.filter((p) => p.liveStatus === 'Due Today').length,
    amount: data.promisesToday ? data.promisesToday.amount : data.latePromises.rows.filter((p) => p.liveStatus === 'Due Today').reduce((n, p) => n + p.promiseAmount, 0),
    rows: allPromises.filter((p) => p.liveStatus === 'Due Today'),
  } : null;
  const late = data ? {
    count: data.promisesToday ? data.latePromises.count : data.latePromises.count - (today?.count || 0),
    amount: data.promisesToday ? data.latePromises.amount : data.latePromises.amount - (today?.amount || 0),
    rows: allPromises.filter((p) => p.liveStatus !== 'Due Today'),
  } : null;
  const groups = data ? [
    want('overdue') && data.overdue.count > 0,
    want('latePromises') && !!today && today.count > 0,
    want('latePromises') && !!late && late.count > 0,
    want('holds') && data.holds.count > 0,
    want('deliveryIssues') && data.deliveryIssues.count > 0,
    want('packing') && data.packing.count > 0,
  ].filter(Boolean).length : 0;
  const total = (data ? (want('overdue') ? data.overdue.count : 0) + (want('latePromises') ? (today?.count || 0) + (late?.count || 0) : 0) + (want('holds') ? data.holds.count : 0) + (want('deliveryIssues') ? data.deliveryIssues.count : 0) + (want('packing') ? data.packing.count : 0) : 0) + restCounts.length;

  return (
    <section className="overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-4">
        <div><h2 className="font-bold">{title}</h2><p className="mt-0.5 text-xs text-[var(--text-3)]">{loading && !data ? 'Loading names…' : error && !data && !total ? 'Could not load the list' : total ?`${total.toLocaleString('en-IN')} to deal with · biggest money first` : 'Nothing waiting on you'}</p></div>
        {error && !data && <span className="text-xs text-[var(--text-4)]">Names could not load. Showing counts. {reload && <button type="button" className="font-semibold text-[var(--accent-text)]" onClick={reload}>Try again</button>}</span>}
      </div>
      {data && want('overdue') && data.overdue.count > 0 && <Group innerRef={overdueRef} title="Overdue money" sub={inrShort(data.overdue.amount)} allLabel="All in Credit Control" allTo="/credit-control" count={data.overdue.count} total={data.overdue.rows.length} shown={limit('overdue', data.overdue.rows.length)} onMore={more('overdue')}>
        {data.overdue.rows.slice(0, limit('overdue', data.overdue.rows.length)).map((r: NeedsShop) => <ShopRow key={`${r.firm}::${r.retailer}`} row={r} acts={acts} />)}
      </Group>}
      {data && want('latePromises') && today && today.count > 0 && <Group title="Promised for today" sub={inrShort(today.amount)} allLabel="All in Promises" allTo="/credit-control?view=promises" count={today.count} total={today.rows.length} shown={limit('promisesToday', today.rows.length)} onMore={more('promisesToday')}>
        {today.rows.slice(0, limit('promisesToday', today.rows.length)).map((p) => <PromiseRow key={p.id} p={p} acts={acts} />)}
      </Group>}
      {data && want('latePromises') && late && late.count > 0 && <Group title="Promise date passed" sub={inrShort(late.amount)} allLabel="All in Promises" allTo="/credit-control?view=promises" count={late.count} total={late.rows.length} shown={limit('latePromises', late.rows.length)} onMore={more('latePromises')}>
        {late.rows.slice(0, limit('latePromises', late.rows.length)).map((p) => <PromiseRow key={p.id} p={p} acts={acts} />)}
      </Group>}
      {data && want('holds') && data.holds.count > 0 && <Group title={holdsTitle(data.holds.rows)} allLabel="All in Holds" allTo="/credit-control?view=holds" count={data.holds.count} total={data.holds.rows.length} shown={limit('holds', data.holds.rows.length)} onMore={more('holds')}>
        {data.holds.rows.slice(0, limit('holds', data.holds.rows.length)).map((h) => <HoldRow key={h.id} h={h} acts={acts} />)}
      </Group>}
      {data && want('deliveryIssues') && data.deliveryIssues.count > 0 && <Group title="Delivery problems" allLabel="All in Dispatch" allTo="/dispatch-shortage" count={data.deliveryIssues.count} total={data.deliveryIssues.rows.length} shown={limit('deliveryIssues', data.deliveryIssues.rows.length)} onMore={more('deliveryIssues')}>
        {data.deliveryIssues.rows.slice(0, limit('deliveryIssues', data.deliveryIssues.rows.length)).map((o) => <OrderRow key={`${o.firm}::${o.orderNumber}`} o={o} acts={acts} kind="issue" />)}
      </Group>}
      {data && want('packing') && data.packing.count > 0 && <Group title="Waiting longest to pack" allLabel="All in Dispatch" allTo="/dispatch-shortage" count={data.packing.count} total={data.packing.rows.length} shown={limit('packing', data.packing.rows.length)} onMore={more('packing')}>
        {data.packing.rows.slice(0, limit('packing', data.packing.rows.length)).map((o) => <OrderRow key={`${o.firm}::${o.orderNumber}`} o={o} acts={acts} kind="packing" />)}
      </Group>}
      {restCounts.length > 0 && <div className={groups ? 'border-t border-[var(--border)]' : ''}>
        {groups > 0 && <div className="bg-[var(--surface-2)] px-4 py-2 text-xs font-bold uppercase tracking-[0.08em] text-[var(--text-3)]">Also</div>}
        {restCounts.map((a) => <ActionRow key={a.key} a={a} onClick={() => nav(a.to)} />)}
      </div>}
      {!loading && !(error && !data) && total === 0 && <div className="px-5 py-4 text-sm text-[var(--text-3)]">No overdue money, late promises, holds or delivery problems right now.</div>}
      {acts.modals}
    </section>
  );
}

export function UrgentBanner({ data, fallback, onChanged, loading, problem, retry }: { data: NeedsYouData | null; fallback?: Action; onChanged?: () => void; loading?: boolean; problem?: string | null; retry?: () => void }) {
  const nav = useNavigate();
  const acts = useRowActions(onChanged);
  const top = data?.overdue.rows[0];
  if (loading && !data) return <div className="rounded-[20px] border border-[var(--line)] bg-[var(--surface-2)] px-6 py-5 text-sm text-[var(--text-3)]">Checking what needs you most…</div>;
  if (!top && !fallback && problem) return <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-amber-300 bg-amber-50 px-6 py-5 text-amber-950 dark:border-[var(--warn-line)] dark:bg-[var(--warn-bg)] dark:text-[var(--text)]"><span><strong>Not checked yet.</strong><span className="ml-2 text-sm">{problem} What is overdue, held or short is not known until then.</span></span>{retry && <button type="button" className="btn-outline px-4 py-2" onClick={retry}>Try again</button>}</div>;
  if (!top && !fallback) return <div className="rounded-[20px] border border-emerald-200 bg-emerald-50 px-6 py-5 text-emerald-900 dark:border-[var(--ok-line)] dark:bg-[var(--ok-bg)] dark:text-[var(--text)]"><strong>Everything is clear right now.</strong><span className="ml-2 text-sm">No overdue money, holds, shortages or delivery problems need a decision.</span></div>;
  if (!top) return <div className="rounded-[20px] border border-amber-300 bg-amber-50 px-6 py-5 text-amber-950 dark:border-[var(--warn-line)] dark:bg-[var(--warn-bg)] dark:text-[var(--text)]"><div className="flex flex-wrap items-start justify-between gap-5"><div className="flex max-w-3xl gap-4"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-amber-700 text-white"><IconAlert width={23} height={23} /></span><div><p className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800 dark:text-[var(--warn)]">Most urgent</p><h2 className="mt-1 text-lg font-bold">{fallback!.title}</h2><p className="mt-1 font-semibold">{fallback!.metric}</p><p className="mt-2 text-sm leading-6 text-amber-900 dark:text-[var(--text-2)]">{fallback!.detail}</p></div></div><button className="btn-primary self-center" onClick={() => nav(fallback!.to)}>{fallback!.cta}<IconArrow width={16} height={16} /></button></div></div>;
  const days = shopDaysOld(top);
  const tel = telHref(top.mobile);
  const wa = waHref(top.mobile, `Namaste. A reminder: ${rupees(top.overdue)} of your bills is past due. Please tell us when you can pay. Thank you.`);
  const btn = 'inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white/70 px-3 py-1.5 text-sm font-semibold text-amber-900 hover:bg-white dark:border-[var(--warn-line)] dark:bg-transparent dark:text-[var(--text)] dark:hover:bg-[var(--surface-3)] max-md:min-h-[44px]';
  return (
    <div className="rounded-[20px] border border-amber-300 bg-amber-50 px-6 py-5 text-amber-950 dark:border-[var(--warn-line)] dark:bg-[var(--warn-bg)] dark:text-[var(--text)]">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="flex max-w-3xl gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-amber-700 text-white"><IconAlert width={23} height={23} /></span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-amber-800 dark:text-[var(--warn)]">Most urgent</p>
            <h2 className="mt-1 text-lg font-bold"><button type="button" className="text-left hover:underline" onClick={() => nav(shop360Href(top.firm, top.retailer))}>{top.retailer}</button></h2>
            <p className="mt-1 font-semibold">{inrShort(top.overdue)} overdue{days != null ? ` · oldest bill ${daysText(days)}` : ''}</p>
            <p className="mt-2 text-sm leading-6 text-amber-900 dark:text-[var(--text-2)]">The most money past its due date of {data!.overdue.count.toLocaleString('en-IN')} shops ({inrShort(data!.overdue.amount)} in all).{top.salesman ? ` Salesman: ${top.salesman}.` : ''}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-center">
          {tel && <a className={btn} href={tel}>Call</a>}
          {wa && <a className={btn} href={wa} target="_blank" rel="noopener noreferrer" title="Opens WhatsApp with the message ready. You press send.">WhatsApp</a>}
          <button type="button" className={btn} onClick={() => acts.openPromise(top)}>Promise</button>
          <button type="button" className={btn} onClick={() => acts.openTask({ firm: top.firm, retailer: top.retailer, title: `Collect ${rupees(top.overdue)} from ${top.retailer}`, taskType: 'Collect payment', notes: `${rupees(top.overdue)} overdue of ${rupees(top.outstanding)}.` })}>Give to salesman</button>
          <button className="btn-primary max-md:min-h-[44px]" onClick={() => nav(shop360Href(top.firm, top.retailer))}>Open shop<IconArrow width={16} height={16} /></button>
        </div>
      </div>
      {acts.modals}
    </div>
  );
}

export function ShopList({ rows, onChanged, showTask = true, empty, metric }: { rows: ShopLike[]; onChanged?: () => void; showTask?: boolean; empty?: string; metric?: (r: ShopLike) => string }) {
  const acts = useRowActions(onChanged);
  if (!rows.length) return <p className="px-4 py-3 text-sm text-[var(--text-4)]">{empty || 'Nobody here.'}</p>;
  return <div>{rows.map((r) => <ShopRow key={`${r.firm}::${r.retailer}`} row={r} acts={acts} showTask={showTask} metric={metric?.(r)} tone={r.overdue > 0 ? 'red' : 'amber'} />)}{acts.modals}</div>;
}

export function PromisePicker({ firm, onClose, onSaved }: { firm: string; onClose: () => void; onSaved?: (shop: string) => void }) {
  const nav = useNavigate();
  const { data, loading, error } = useAsync(() => creditControlRepo.outstandingRisk(firm), [firm]);
  const rows = data?.rows || null;
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<OutstandingRiskRow | null>(null);
  const saved = useRef(false);
  if (picked) return <CreatePromiseModal row={picked} onClose={() => { setPicked(null); if (saved.current) onClose(); }} onCreated={() => { saved.current = true; onSaved?.(picked.retailer); }} />;
  const needle = q.trim().toLowerCase();
  const list = (rows || []).filter((r) => r.outstanding > 0 && (!needle || r.retailer.toLowerCase().includes(needle))).slice(0, 30);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="flex max-h-[80vh] w-full max-w-md flex-col rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 text-sm font-semibold">Record a promise</h3>
        <p className="mb-3 text-xs text-[var(--text-4)]">Pick the shop that promised to pay. A payment itself counts only once its Receipt comes in from Tally.</p>
        <input autoFocus className="input w-full" placeholder="Search a shop…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
          {loading ? <p className="py-3 text-sm text-[var(--text-4)]">Loading shops…</p>
            : error ? <p className="py-3 text-sm text-[var(--bad)]">Shops could not load: {error}</p>
            : list.length === 0 ? <p className="py-3 text-sm text-[var(--text-4)]">No shop that owes money matches.</p>
            : list.map((r) => <button key={`${r.firm}::${r.retailer}`} type="button" onClick={() => setPicked(r)} className="flex w-full items-center justify-between gap-3 border-b border-[var(--border)] px-1 py-2 text-left text-sm last:border-0 hover:bg-[var(--surface-2)]">
              <span className="min-w-0 break-words font-medium">{r.retailer}</span>
              <span className="shrink-0 text-xs tabular-nums text-[var(--text-3)]">{inrShort(r.outstanding)} owed{r.overdue > 0 ? ` · ${inrShort(r.overdue)} overdue` : ''}</span>
            </button>)}
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-2">
          <button className="btn-ghost text-xs" onClick={() => nav('/credit-control?view=promises')}>See all promises</button>
          <button className="btn-outline text-xs" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
