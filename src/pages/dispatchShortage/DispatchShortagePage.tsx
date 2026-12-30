import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { Loading, ErrorState } from '../../components/common/States';
import { dispatchRepo, shortageRepo } from '../../data/repositories/dispatchShortageRepo';
import type { DispatchOrderRow, ShortageRow, DispatchOverview, PendingBillRow } from '../../types/dispatchShortage';
import { fmtDate, inr } from '../retailer360/Retailer360Page';
import { indiaDateLabel, indiaIsoDate, indiaYmd } from '../../utils/indiaDate';
import { useNotInDispatch } from '../../utils/notInDispatch';
import { OrderDetailModal } from '../../components/dispatch/OrderDetailModal';
import { RecordSheet, type RecordRequest } from '../../components/records/RecordSheet';
import { BillsToday, BillsFlow } from './BillsBoard';
import { useHideTopDates } from '../../app/asOnPages';
import { ORDER_DATE_PRESETS, orderDateBounds, inOrderDates, type OrderDatePreset } from '../../app/orderDateRange';
import { BILLED_FILTERS, billedFrom, billedWord, isReady, type BilledFilter } from '../../utils/shortageBilled';
import { pageOff } from '../../../server/lib/companyProfileCore.mjs';

const TABS = ['Bills Today', 'Bills Flow', 'Orders', 'Transport Report', 'Shortages', 'Pending Confirmation', 'Day Plan', 'App Order Flow', 'Dispatch Dashboard', 'Dispatcher Performance', 'Dispatch Breakdowns', 'Shortage Dashboard', 'Lost Revenue', 'Shortage Breakdowns'] as const;
type Tab = typeof TABS[number];
const tabSlug = (tab: Tab) => tab.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '');
const PRIMARY_TABS: { tab: Tab; label: string }[] = [
  { tab: 'Bills Today', label: 'Today' },
  { tab: 'Bills Flow', label: 'Dispatch' },
  { tab: 'Shortages', label: 'Shortage' },
];
const DISPATCHER_TABS: { tab: Tab; label: string }[] = [...PRIMARY_TABS, { tab: 'Orders', label: 'App orders' }];
const MORE_LABEL: Partial<Record<Tab, string>> = { Orders: 'App orders', 'Transport Report': 'Transport' };

function Kpi({ label, value, tone = 'ink', hint, long }: { label: string; value: string | number; tone?: string; hint?: string; long?: boolean }) {
  const tones: Record<string, string> = {
    ink: 'text-[var(--text)]', blue: 'text-[var(--info)]', green: 'text-[var(--ok)]',
    red: 'text-[var(--bad)]', amber: 'text-[var(--warn)]', purple: 'text-[var(--accent-text)]',
  };
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" title={hint}>
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-1 ${long ? 'text-sm' : 'text-xl'} font-semibold ${tones[tone] || tones.ink}`}>{value}</div>
    </div>
  );
}
function Bar({ rows, money, onClick }: { rows: { label: string; value: number }[]; money?: boolean; onClick?: (label: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <div key={r.label} onClick={() => onClick?.(r.label)}
          className={`flex items-center gap-2 text-xs ${onClick ? 'group cursor-pointer' : ''}`}>
          <div className={`w-32 shrink-0 break-words text-[var(--text-3)] ${onClick ? 'group-hover:text-[var(--accent-text)]' : ''}`}>{r.label}</div>
          <div className="h-3 flex-1 rounded bg-[var(--surface-3)]"><div className={`h-3 rounded bg-[var(--accent)] ${onClick ? 'group-hover:bg-[var(--accent-hover)]' : ''}`} style={{ width: `${(r.value / max) * 100}%` }} /></div>
          <div className="w-24 shrink-0 text-right tabular-nums text-[var(--text-2)]">{money ? inr(r.value) : r.value}</div>
        </div>
      ))}
    </div>
  );
}

const DISPATCH_STATUSES = ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport', 'Delivered', 'Returned', 'Delivery Issue', 'Cancelled'];
const RECOVERY_STATUSES = ['Shortage Pending', 'Restocked', 'Follow-up Required', 'Recovered', 'Lost Permanently', 'Cancelled By Retailer'];
const LOST_REASONS = ['Retailer cancelled', 'Bought competitor product', 'Delayed too long', 'Price issue', 'Payment issue', 'Salesman did not follow up', 'Stock still unavailable', 'Other'];

function statusTone(status: string) {
  if (['Delivered', 'Recovered', 'Fulfilled'].includes(status)) return 'bg-[var(--ok-bg)] text-[var(--ok)]';
  if (['Delivery Issue', 'Lost Permanently', 'Returned'].includes(status)) return 'bg-[var(--bad-bg)] text-[var(--bad)]';
  if (['Dispatched', 'In Transport'].includes(status)) return 'bg-[var(--info-bg)] text-[var(--info)]';
  if (['Restocked', 'Follow-up Required'].includes(status)) return 'bg-[var(--warn-bg)] text-[var(--warn)]';
  return 'bg-[var(--surface-3)] text-[var(--text-2)]';
}

const OPEN_FLOW_STATUSES = ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport'];
const CLOSED_SHORTAGE_STATUSES = ['Recovered', 'Lost Permanently', 'Cancelled By Retailer'];

function compactDate(value: string) {
  if (!value) return null;
  const raw = value.slice(0, 10).replace(/-/g, '');
  if (!/^\d{8}$/.test(raw)) return null;
  const date = new Date(Number(raw.slice(0, 4)), Number(raw.slice(4, 6)) - 1, Number(raw.slice(6, 8)));
  return Number.isNaN(date.getTime()) ? null : date;
}

function averageDispatchDays(rows: DispatchOrderRow[]) {
  const days = rows.flatMap((row) => {
    const from = compactDate(row.orderDate);
    const to = compactDate(row.dispatchedAt);
    return from && to ? [Math.max(0, (to.getTime() - from.getTime()) / 86_400_000)] : [];
  });
  return days.length ? days.reduce((sum, value) => sum + value, 0) / days.length : null;
}

function FlowOrderCard({ row, shortageLines, onOpen }: { row: DispatchOrderRow; shortageLines: number; onOpen: () => void }) {
  const flagged = row.hasShortage || row.status === 'Delivery Issue';
  return (
    <button onClick={onOpen} className="card w-full p-3 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent-line)] hover:shadow-[var(--sh-2)]">
      <div className="flex items-center gap-1.5">
        <code className="rounded border border-[var(--border)] bg-[var(--surface-3)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">{row.orderVoucherNo || row.orderNumber}</code>
        <span className="rounded-full bg-[var(--surface-3)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{row.source}</span>
        {flagged && <span className="rounded-full bg-[var(--bad-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--bad)]">{row.hasShortage ? 'Short' : 'Issue'}</span>}
      </div>
      <b className="mt-2 block break-words text-[length:var(--t-base)] font-semibold text-[var(--text)]">{row.retailer || 'Unknown retailer'}</b>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <span className="text-[length:var(--t-sm)] font-semibold tabular-nums text-[var(--text-2)]">
          {row.pendingQty > 0 ? `${row.leftText || row.pendingQty.toLocaleString('en-IN')} to send` : (row.orderedText || `${row.totalOrderedQty.toLocaleString('en-IN')} qty`)}
        </span>
        <small className="text-right text-[length:var(--t-tiny)] text-[var(--text-4)]">
          {shortageLines > 0 ? `${shortageLines} short line${shortageLines === 1 ? '' : 's'}` : row.lrNumber || row.transporterName || row.status}
        </small>
      </div>
    </button>
  );
}

function LiveFlowBoard({ firm, onNavigate }: { firm: string; onNavigate: (tab: Tab, status?: string) => void }) {
  const { data, loading, error, reload } = useAsync(
    () => Promise.all([dispatchRepo.orders(firm), shortageRepo.list(firm)]),
    [firm],
  );
  const [openOrder, setOpenOrder] = useState<DispatchOrderRow | null>(null);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const [ordersResponse, shortagesResponse] = data;
  const rows = ordersResponse.rows;
  const openShortages = shortagesResponse.rows.filter((row) => !CLOSED_SHORTAGE_STATUSES.includes(row.recoveryStatus));
  const shortageLines = new Map<string, number>();
  openShortages.forEach((row) => shortageLines.set(`${row.firm}::${row.orderNumber}`, (shortageLines.get(`${row.firm}::${row.orderNumber}`) || 0) + 1));
  const shortageCount = (row: DispatchOrderRow) => shortageLines.get(`${row.firm}::${row.orderNumber}`) || 0;

  const billedPart = (row: DispatchOrderRow) => row.status === 'Partially Dispatched' && row.source === 'tally' && !row.updatedAt;
  const columns = [
    { title: 'Ordered', tone: 'var(--viz-5)', rows: rows.filter((row) => row.source === 'app' && row.status === 'Packing Pending' && !row.hasShortage), moreTab: 'Orders' as Tab, filter: 'Packing Pending' },
    { title: 'Billed', tone: 'var(--viz-3)', rows: rows.filter((row) => row.source === 'tally' && row.status === 'Packing Pending' && !row.hasShortage), moreTab: 'Orders' as Tab, filter: 'Packing Pending' },
    { title: 'Short', tone: 'var(--viz-4)', rows: rows.filter((row) => shortageCount(row) > 0), moreTab: 'Shortages' as Tab, filter: undefined },
    { title: 'Packed', tone: 'var(--viz-2)', rows: rows.filter((row) => ['Packed', 'Partially Dispatched'].includes(row.status) && !billedPart(row)), moreTab: 'Orders' as Tab, filter: 'Packed' },
    { title: 'Dispatched', tone: 'var(--viz-6)', rows: rows.filter((row) => ['Dispatched', 'In Transport'].includes(row.status) || billedPart(row)), moreTab: 'Orders' as Tab, filter: 'Dispatched' },
  ];
  const inFlight = rows.filter((row) => OPEN_FLOW_STATUSES.includes(row.status)).length;
  const ready = columns[3].rows.length;
  const avgDays = averageDispatchDays(rows);

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 border-y border-[var(--border-soft)] md:grid-cols-4">
        {[
          ['In flight', inFlight.toLocaleString('en-IN'), 'live open orders'],
          ['Ready to dispatch', ready.toLocaleString('en-IN'), 'packed or partly dispatched'],
          ['Short lines', openShortages.length.toLocaleString('en-IN'), 'still awaiting recovery'],
          ['Avg order to dispatch', avgDays == null ? '—' : `${avgDays.toFixed(1)} days`, avgDays == null ? 'not enough completed orders' : 'from recorded dispatches'],
        ].map(([label, value, note], index) => (
          <div key={label} className={`px-4 py-4 ${index ? 'border-l border-[var(--border-soft)]' : ''}`}>
            <div className="text-[length:var(--t-micro)] font-bold uppercase tracking-[0.1em] text-[var(--text-4)]">{label}</div>
            <div className="mt-1 font-[family-name:var(--f-display)] text-[length:var(--t-2xl)] font-bold tabular-nums text-[var(--text)]">{value}</div>
            <div className="mt-0.5 text-[length:var(--t-tiny)] text-[var(--text-4)]">{note}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-flow-col auto-cols-[minmax(232px,1fr)] gap-3 overflow-x-auto pb-3 xl:grid-flow-row xl:grid-cols-5">
        {columns.map((column) => (
          <section key={column.title} className="min-w-0">
            <div className="flex items-center gap-2 px-1 pb-2.5">
              <span className="h-2 w-2 rounded-[3px]" style={{ background: column.tone }} />
              <b className="text-[length:var(--t-sm)] font-semibold text-[var(--text)]">{column.title}</b>
              <span className="text-[length:var(--t-tiny)] tabular-nums text-[var(--text-4)]">{column.rows.length}</span>
            </div>
            <div className="flex max-h-[560px] flex-col gap-2 overflow-y-auto pr-0.5">
              {column.rows.slice(0, 12).map((row) => (
                <FlowOrderCard key={`${row.source}::${row.firm}::${row.orderNumber}`} row={row} shortageLines={shortageCount(row)} onOpen={() => setOpenOrder(row)} />
              ))}
              {column.rows.length === 0 && <div className="rounded-[var(--r-lg)] border border-dashed border-[var(--border)] px-3 py-8 text-center text-[length:var(--t-sm)] text-[var(--text-4)]">Nothing here</div>}
              {column.rows.length > 12 && (
                <button className="rounded-[var(--r-md)] border border-dashed border-[var(--border)] p-2.5 text-[length:var(--t-sm)] text-[var(--text-4)] hover:border-[var(--accent-line)] hover:text-[var(--accent-text)]" onClick={() => onNavigate(column.moreTab, column.filter)}>
                  + {column.rows.length - 12} more
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
      {openOrder && <OrderDetailModal row={openOrder} onClose={() => setOpenOrder(null)} onSaved={reload} />}
    </div>
  );
}

type SourceFilter = 'app' | 'tally' | undefined;
function SourceToggle({ value, onChange }: { value: SourceFilter; onChange: (v: SourceFilter) => void }) {
  const opts: { key: SourceFilter; label: string }[] = [
    { key: 'app', label: 'New App Orders' }, { key: 'tally', label: 'Tally Historical' }, { key: undefined, label: 'All' },
  ];
  return (
    <div className="flex gap-1.5">
      {opts.map((o) => (
        <button key={o.label} onClick={() => onChange(o.key)} className={`chip cursor-pointer text-xs ${value === o.key ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{o.label}</button>
      ))}
    </div>
  );
}

function tagged<T extends object>(p: Promise<T>, key: string): Promise<T & { key: string }> { return p.then((d) => ({ ...d, key })); }

function DispatchDashboard({ firm, onNavigate }: { firm: string; onNavigate: (tab: Tab, status?: string) => void }) {
  const [source, setSource] = useState<SourceFilter>('app');
  const key = `${firm}|${source ?? 'all'}`;
  const { data, loading, error, reload } = useAsync(() => tagged(dispatchRepo.overview(firm, source), key), [firm, source]);
  const fresh = data && data.key === key ? data : null;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-[var(--text-4)]">New App Orders are orders your team created and approved in this app (Order Management), waiting to be packed and dispatched. Tally Historical are older Sales Order vouchers synced from Tally.</p>
        <SourceToggle value={source} onChange={setSource} />
      </div>
      {loading && !fresh && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {fresh && <DispatchDashboardBody data={fresh} onNavigate={onNavigate} />}
    </div>
  );
}
function DispatchDashboardBody({ data, onNavigate }: { data: DispatchOverview; onNavigate: (tab: Tab, status?: string) => void }) {
  const c = data.cards;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Pending Packing" value={c.pendingPacking} tone="amber" />
        <Kpi label="Packed, Not Dispatched" value={c.packedNotDispatched} tone="blue" />
        <Kpi label="Dispatched Today" value={c.dispatchedToday} tone="blue" hint="India day, part sends included" />
        <Kpi label="In Transport" value={c.inTransport} tone="blue" />
        <Kpi label="Delivered Today" value={c.deliveredToday} tone="green" />
        <Kpi label="Delayed" value={c.delayedDispatches} tone="red" />
        <Kpi label="Partial Dispatches" value={c.partialDispatches} tone="amber" hint="Orders with some goods sent and some still to send, Tally orders billed in part included" />
        { }
        <Kpi label="Still To Send (part sent)" value={c.partLeftText || (c.partLeftQty ?? 0).toLocaleString('en-IN')} tone="amber" long={String(c.partLeftText || '').length > 14} hint={c.partLeftText || undefined} />
        <Kpi label="Delivery Issues" value={c.deliveryIssues} tone="red" />
        <Kpi label="Orders With Shortage" value={c.ordersWithShortage} tone="amber" />
      </div>
      <div className="card p-4"><div className="mb-2 text-sm font-semibold">Dispatch Status</div><Bar rows={data.statusSplit} onClick={(label) => onNavigate('Orders', label)} /></div>
    </div>
  );
}

type SortKey = 'date' | 'retailer' | 'salesman' | 'status';
const rowKeyOf = (r: DispatchOrderRow) => `${r.source}|${r.firm}|${r.orderNumber}`;

function Orders({ firm, initialStatus, initialSearch = '' }: { firm: string; initialStatus?: string; initialSearch?: string }) {
  const { user, permissions } = useAuth();
  const canManage = user?.role === 'Admin' || !!permissions?.manageDispatch;
  const [status, setStatus] = useState(initialStatus && DISPATCH_STATUSES.includes(initialStatus) ? initialStatus : '');
  React.useEffect(() => { if (initialStatus && DISPATCH_STATUSES.includes(initialStatus)) setStatus(initialStatus); }, [initialStatus]);
  const [search, setSearch] = useState(initialSearch);
  const [source, setSource] = useState<SourceFilter>('app');
  const asked = useDebouncedValue(search.trim()); 
  const key = [firm, status, asked, source ?? 'all'].join('|');
  const { data, loading, error, reload } = useAsync(() => tagged(dispatchRepo.orders(firm, status || undefined, asked || undefined, source), key), [firm, status, asked, source]);
  const fresh = data && data.key === key ? data : null;
  const [openOrder, setOpenOrder] = useState<DispatchOrderRow | null>(null);
  const [sort, setSort] = useState<{ by: SortKey; dir: 1 | -1 }>({ by: 'date', dir: -1 });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState({ transporter: '', vehicle: '', lr: '' });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState('');
  React.useEffect(() => { setPicked(new Set()); }, [key]);

  const cmp = (a: DispatchOrderRow, b: DispatchOrderRow) => {
    const v = (r: DispatchOrderRow) => (sort.by === 'date' ? r.orderDate : sort.by === 'retailer' ? r.retailer : sort.by === 'salesman' ? r.salesman : r.status) || '';
    return v(a).localeCompare(v(b), 'en', { sensitivity: 'base', numeric: true }) * sort.dir;
  };
  const rows = [...(fresh?.rows || [])].sort(cmp);
  const shown = rows.slice(0, 300);
  const pickedRows = rows.filter((r) => picked.has(rowKeyOf(r)));
  const head = (label: string, by: SortKey, cls = 'px-2 py-2') => (
    <th className={cls}>
      <button type="button" className="hover:text-[var(--text)]" onClick={() => setSort((s) => ({ by, dir: s.by === by ? (s.dir === 1 ? -1 : 1) : by === 'date' ? -1 : 1 }))} aria-label={`Sort by ${label}`}>
        {label}{sort.by === by ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );

  async function runBulk(kind: 'packed' | 'road') {
    setBulkBusy(true); setBulkMsg('');
    let ok = 0; const failed: string[] = [];
    for (const r of pickedRows) {
      try {
        await dispatchRepo.save(r.orderNumber, r.firm, kind === 'packed'
          ? { status: 'Packed', baseUpdatedAt: r.updatedAt || '', party: r.retailer }
          : { status: 'In Transport', baseUpdatedAt: r.updatedAt || '', party: r.retailer,
              transport: { transporter_name: bulk.transporter.trim(), vehicle_number: bulk.vehicle.trim().toUpperCase(), lr_number: bulk.lr.trim(), ...(r.transportDate ? {} : { transport_date: indiaIsoDate() }) } });
        ok++;
      } catch (e: any) { failed.push(`${r.orderVoucherNo}: ${e?.message || 'did not save'}`); }
    }
    setBulkMsg(`${ok} saved${failed.length ? `, ${failed.length} not saved — ${failed.join('; ')}` : '.'}`);
    setPicked(new Set());
    setBulkBusy(false);
    reload();
  }

  const whyNot = useNotInDispatch(firm, search, !!fresh && rows.length === 0);
  const emptyText = whyNot ? whyNot : search.trim()
    ? `No orders match "${search.trim()}". Search looks at the shop, order number, salesman, transporter, LR, bilty and vehicle number.`
    : status ? `No orders are "${status}" right now.`
    : source === 'app' ? 'No approved app orders are waiting for dispatch right now.' : 'No orders here.';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input className="input w-72" placeholder="Search shop, order, salesman, LR, vehicle…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <SourceToggle value={source} onChange={setSource} />
      </div>
      <div className="flex flex-wrap gap-1">
        <button onClick={() => setStatus('')} className={`chip cursor-pointer text-xs ${status === '' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>All</button>
        {DISPATCH_STATUSES.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`chip cursor-pointer text-xs ${status === s ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{s}</button>
        ))}
      </div>
      {canManage && pickedRows.length > 0 && (
        <div className="card flex flex-wrap items-end gap-2 p-3 text-xs">
          <span className="font-semibold">{pickedRows.length} ticked</span>
          <button className="btn-outline text-xs" disabled={bulkBusy} onClick={() => void runBulk('packed')}>Mark packed</button>
          <span className="text-[var(--text-4)]">or put them on one vehicle:</span>
          <input className="input w-40 py-1 text-xs" placeholder="Transporter" value={bulk.transporter} onChange={(e) => setBulk({ ...bulk, transporter: e.target.value })} />
          <input className="input w-32 py-1 text-xs" placeholder="Vehicle no." value={bulk.vehicle} onChange={(e) => setBulk({ ...bulk, vehicle: e.target.value })} />
          <input className="input w-28 py-1 text-xs" placeholder="LR no." value={bulk.lr} onChange={(e) => setBulk({ ...bulk, lr: e.target.value })} />
          <button className="btn-primary text-xs" disabled={bulkBusy || !(bulk.transporter.trim() || bulk.vehicle.trim() || bulk.lr.trim())} onClick={() => void runBulk('road')}>{bulkBusy ? 'Saving…' : 'Mark on the road'}</button>
          <button className="btn-ghost text-xs" disabled={bulkBusy} onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}
      {bulkMsg && <div role="status" className="rounded bg-[var(--surface-3)] p-2 text-xs">{bulkMsg}</div>}
      {loading && !fresh && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {fresh && (
        <div className="card overflow-hidden p-0">
          <div className="px-3 py-2 text-xs text-[var(--text-4)]">{rows.length.toLocaleString('en-IN')} orders{source === undefined ? ' (app + Tally historical)' : ''}{rows.length > shown.length ? ` · first ${shown.length} shown, narrow with a status or search` : ''}</div>
          {rows.length === 0 && <p className="px-3 pb-3 text-sm text-[var(--text-4)]">{emptyText}</p>}
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                  {canManage && <th className="w-8 px-2 py-2"><input type="checkbox" aria-label="Tick every order shown" checked={shown.length > 0 && shown.every((r) => picked.has(rowKeyOf(r)))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map(rowKeyOf)) : new Set())} /></th>}
                  {head('Order', 'date', 'px-3 py-2')}{head('Retailer', 'retailer')}{head('Salesman', 'salesman')}
                  <th className="px-2 py-2 text-right">{source === 'app' ? 'Ordered' : 'Ordered / Billed'}</th><th className="px-2 py-2 text-right">Sent / Left</th><th className="px-2 py-2">Short?</th>{head('Status', 'status')}<th className="px-2 py-2"></th>
                </tr></thead>
                <tbody>{shown.map((r: DispatchOrderRow) => (
                  <tr key={rowKeyOf(r)} className="border-b border-[var(--border)] last:border-0">
                    {canManage && <td className="px-2 py-1.5"><input type="checkbox" aria-label={`Tick ${r.orderVoucherNo}`} checked={picked.has(rowKeyOf(r))} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(rowKeyOf(r)); else n.delete(rowKeyOf(r)); return n; })} /></td>}
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className={`chip text-[10px] ${r.source === 'app' ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border border-[var(--border)] text-[var(--text-3)]'}`}>{r.source === 'app' ? 'App' : 'Tally'}</span>
                        <div className="font-medium">{r.orderVoucherNo}</div>
                      </div>
                      <div className="text-[11px] text-[var(--text-4)]">{fmtDate(r.orderDate)}</div>
                    </td>
                    <td className="px-2 py-1.5">{r.retailer}</td><td className="px-2 py-1.5 text-xs">{r.salesman}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-xs">{r.orderedText || r.totalOrderedQty}{r.source === 'tally' ? <> / {r.billedText || r.totalBilledQty}{r.overBilled ? <div className="text-[11px] text-[var(--warn)]">billed more than ordered</div> : null}</> : null}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-xs">{r.sentText ? <>{r.sentText}<span className="text-[var(--text-4)]"> / {r.leftText || 0}</span></> : `${r.dispatchedQty}/${r.pendingQty}`}</td>
                    <td className="px-2 py-1.5 text-xs">{r.shortQty ? <span className="text-[var(--bad)]">{r.shortText || r.shortQty}</span> : r.hasShortage ? <span className="text-[var(--warn)]">Yes</span> : '—'}</td>
                    <td className="px-2 py-1.5">
                      <span className={`chip text-[11px] ${statusTone(r.status)}`}>{r.status}</span>{r.late ? <span className="ml-1 text-[11px] font-semibold text-[var(--bad)]">late</span> : null}
                      {r.status === 'Delivery Issue' && r.issueReason ? <div className="text-[11px] text-[var(--bad)]">{r.issueReason}</div> : null}
                      { }
                      {r.paymentHold && OPEN_FIRST.includes(r.status) ? <div className="text-[11px] font-semibold text-[var(--bad)]" title={r.paymentHold.reason}>{r.paymentHold.kind === 'shop' ? 'shop on payment hold' : 'on payment hold'}</div> : null}
                    </td>
                    <td className="px-2 py-1.5 text-right"><button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setOpenOrder(r)}>{canManage ? 'Manage' : 'Open'}</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {openOrder && <OrderDetailModal row={openOrder} readOnly={!canManage} onClose={() => setOpenOrder(null)} onSaved={reload} />}
    </div>
  );
}

function PendingConfirmation({ firm }: { firm: string }) {
  const { permissions, user } = useAuth();
  const canHold = !!permissions?.manageCreditControl;
  const showMoney = user?.role !== 'Dispatcher';
  const { data, loading, error, reload } = useAsync(() => dispatchRepo.pendingBills(firm), [firm]);
  const [holdRow, setHoldRow] = useState<PendingBillRow | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [range, setRange] = useState<'30' | 'all'>('30');
  const [open, setOpen] = useState<string | null>(null);

  const doHold = async () => {
    if (!holdRow || !reason.trim()) return;
    setBusy(holdRow.externalKey);
    try { await dispatchRepo.holdBill(holdRow.firm, holdRow.externalKey, holdRow.voucherNumber, holdRow.retailer, reason.trim()); setHoldRow(null); setReason(''); reload(); }
    finally { setBusy(null); }
  };
  const doRelease = async (row: PendingBillRow) => {
    setBusy(row.externalKey);
    try { await dispatchRepo.releaseBill(row.firm, row.externalKey); reload(); }
    finally { setBusy(null); }
  };

  const all = data?.rows || [];
  const since = indiaYmd(Date.now() - 30 * 864e5);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = all
    .filter((r) => range === 'all' || String(r.voucherDate || '').replace(/-/g, '') >= since)
    .filter((r) => { const t = `${r.voucherNumber} ${r.retailer} ${r.salesman}`.toLowerCase(); return words.every((w) => t.includes(w)); })
    .sort((a, b) => String(b.voucherDate).localeCompare(String(a.voucherDate)));
  const noKey = (r: PendingBillRow) => `${r.firm}|${r.voucherNumber}`;
  const sameNo = new Map<string, number>();
  for (const r of all) sameNo.set(noKey(r), (sameNo.get(noKey(r)) || 0) + 1);
  const today = indiaYmd();
  const older = all.length - all.filter((r) => String(r.voucherDate || '').replace(/-/g, '') >= since).length;

  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--text-4)]">
        Bills your team has entered in Tally as <span className="font-medium">Optional</span> — nothing has shipped yet, nothing has posted to the ledger.
        {canHold ? ' Hold one here if the party’s payment behavior is risky; release it once cleared.' : ''} A bill becomes a real dispatch the moment it's confirmed in Tally. Click a bill to see its items.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-64" placeholder="Search shop, bill no., salesman…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={() => setRange('30')} className={`chip cursor-pointer text-xs ${range === '30' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>Last 30 days</button>
        <button onClick={() => setRange('all')} className={`chip cursor-pointer text-xs ${range === 'all' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>All{older ? ` (+${older} older)` : ''}</button>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="card overflow-hidden p-0">
          <div className="px-3 py-2 text-xs text-[var(--text-4)]">{rows.length.toLocaleString('en-IN')} bills awaiting confirmation{range === '30' ? ' in the last 30 days' : ''}</div>
          {rows.length === 0 && <p className="px-3 pb-3 text-sm text-[var(--text-4)]">{q ? `No optional bill matches "${q}".` : range === '30' && older ? `No optional bills in the last 30 days. ${older} older ones are under All.` : 'No optional bills right now — everything\'s either confirmed or nothing\'s been entered yet.'}</p>}
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-3 py-2">Bill</th><th className="px-2 py-2">Retailer</th><th className="px-2 py-2">Salesman</th>
                  <th className="px-2 py-2 text-right">Items</th>{showMoney && <th className="px-2 py-2 text-right">Amount</th>}<th className="px-2 py-2">Status</th>{canHold && <th className="px-2 py-2"></th>}
                </tr></thead>
                <tbody>{rows.map((r) => {
                  const dup = sameNo.get(noKey(r)) || 1;
                  const ahead = String(r.voucherDate || '').replace(/-/g, '') > today;
                  const isOpen = open === r.externalKey;
                  return (
                    <React.Fragment key={r.externalKey}>
                      <tr onClick={() => setOpen(isOpen ? null : r.externalKey)} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]" title="Show the items">
                        <td className="px-3 py-1.5">
                          <div className="font-medium text-[var(--accent-text)]">{isOpen ? '▾' : '▸'} {r.voucherNumber}</div>
                          <div className="text-[11px] text-[var(--text-4)]">{fmtDate(r.voucherDate)}{ahead ? <b className="text-[var(--warn)]"> · dated ahead</b> : null} · {r.voucherType}{dup > 1 ? <span className="text-[var(--warn)]"> · same number used {dup} times in Tally</span> : null}</div>
                        </td>
                        <td className="px-2 py-1.5">{r.retailer}</td><td className="px-2 py-1.5 text-xs">{r.salesman}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-xs">{r.itemCount}</td>
                        {showMoney && <td className="px-2 py-1.5 text-right tabular-nums text-xs">{inr(r.amount)}</td>}
                        <td className="px-2 py-1.5">
                          {r.holdStatus === 'Held'
                            ? <span className="chip text-[11px] bg-[var(--bad-bg)] text-[var(--bad)]" title={r.holdReason || ''}>⚑ Held{r.holdReason ? `: ${r.holdReason}` : ''}</span>
                            : <span className="chip text-[11px] border border-[var(--border)] text-[var(--text-3)]">Optional</span>}
                        </td>
                        {canHold && (
                          <td className="px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                            {r.holdStatus === 'Held'
                              ? <button className="btn-ghost px-1.5 py-0.5 text-xs" disabled={busy === r.externalKey} onClick={() => doRelease(r)}>{busy === r.externalKey ? 'Releasing…' : 'Release'}</button>
                              : <button className="btn-ghost px-1.5 py-0.5 text-xs text-[var(--bad)]" disabled={busy === r.externalKey} onClick={() => { setHoldRow(r); setReason(''); }}>Hold</button>}
                          </td>
                        )}
                      </tr>
                      {isOpen && (
                        <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]">
                          <td colSpan={4 + (showMoney ? 1 : 0) + 1 + (canHold ? 1 : 0)} className="px-6 py-2 text-xs">
                            {(r.items || []).length === 0 ? 'No item lines in this bill.' : (r.items || []).map((it, i) => (
                              <div key={i} className="flex justify-between gap-3 py-0.5"><span>{it.name}</span><span className="tabular-nums">{it.qty}{showMoney && it.amount != null ? ` · ${inr(it.amount)}` : ''}</span></div>
                            ))}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {holdRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setHoldRow(null)}>
          <div className="w-96 rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 text-sm font-semibold">Hold {holdRow.voucherNumber}</h3>
            <p className="mb-3 text-xs text-[var(--text-4)]">{holdRow.retailer}{showMoney ? ` · ${inr(holdRow.amount)}` : ''}</p>
            <label className="block text-xs">Reason<textarea className="input mt-1 block w-full" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus placeholder="e.g. 3 overdue bills, awaiting payment" /></label>
            <div className="mt-3 flex justify-end gap-2">
              <button className="btn-outline text-xs" onClick={() => setHoldRow(null)}>Cancel</button>
              <button className="btn-primary text-xs" disabled={!reason.trim() || busy === holdRow.externalKey} onClick={doHold}>{busy === holdRow.externalKey ? 'Holding…' : 'Hold'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TransportReport({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => dispatchRepo.transportReport(firm), [firm]);
  const [openOrder, setOpenOrder] = useState<DispatchOrderRow | null>(null);
  const [openBill, setOpenBill] = useState<RecordRequest | null>(null);
  const [q, setQ] = useState('');
  const [today, setToday] = useState(false);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const todayYmd = indiaYmd();
  const sentOn = (r: DispatchOrderRow) => indiaYmd(r.lastSentAt || r.dispatchedAt || r.transportDate || '');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  const rows = data.rows
    .filter((r) => !today || sentOn(r) === todayYmd)
    .filter((r) => {
      const t = [r.orderVoucherNo, r.retailer, r.transporterName, r.station, r.lrNumber, r.biltyNumber, r.vehicleNumber, r.salesman].join(' ').toLowerCase();
      return words.every((w) => t.includes(w) || (!!flat(w) && flat(t).includes(flat(w))));
    });
  const print = () => {
    const w = window.open('', '_blank', 'width=900,height=900');
    if (!w) return;
    const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const body = rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.orderVoucherNo)}</td><td>${esc(r.retailer)}</td><td>${esc(r.transporterName)}${r.station ? ` · ${esc(r.station)}` : ''}</td><td>${esc(r.lrNumber)}</td><td>${esc(r.biltyNumber)}</td><td>${esc(r.vehicleNumber)}</td><td class="n">${r.nag ?? ''}</td><td>${esc(indiaDateLabel(r.expectedDeliveryDate, ''))}</td></tr>`).join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>LR list ${esc(today ? indiaDateLabel(new Date()) : '')}</title><style>body{font:12px system-ui,sans-serif;margin:20px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px;text-align:left}.n{text-align:right}th{background:#eee}@media print{button{display:none}}</style></head><body><button onclick="print()">Print</button><h2>${today ? `LR / bilty list · ${esc(indiaDateLabel(new Date()))}` : 'Transport list'} (${rows.length})</h2><table><thead><tr><th>#</th><th>Order / bill</th><th>Shop</th><th>Transporter</th><th>LR</th><th>Bilty</th><th>Vehicle</th><th class="n">Nag</th><th>Expected</th></tr></thead><tbody>${body}</tbody></table></body></html>`);
    w.document.close();
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-64" placeholder="Search shop, transporter, LR, vehicle…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={() => setToday(false)} className={`chip cursor-pointer text-xs ${!today ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>All</button>
        <button onClick={() => setToday(true)} className={`chip cursor-pointer text-xs ${today ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>Sent today</button>
        <button className="btn-outline ml-auto text-xs" disabled={!rows.length} onClick={print}>Print list</button>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs text-[var(--text-4)]">{rows.length} shipment{rows.length === 1 ? '' : 's'} with transport details{today ? ' sent today' : ''}</div>
        {rows.length === 0 && <p className="px-3 pb-3 text-sm text-[var(--text-4)]">{q || today ? 'Nothing matches.' : 'No transport details recorded yet — add them from a bill on Today, or from App orders → Manage.'}</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-3 py-2">Order / bill</th><th className="px-2 py-2">Retailer</th><th className="px-2 py-2">Transporter</th>
                <th className="px-2 py-2">LR / Bilty</th><th className="px-2 py-2">Vehicle</th><th className="px-2 py-2">Expected</th><th className="px-2 py-2">Delivered</th><th className="px-2 py-2 text-right">Delay</th><th className="px-2 py-2">Status</th>
              </tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.firm + r.orderNumber} onClick={() => (r.bill ? setOpenBill({ kind: 'tallyBill', firm: r.firm, billKey: r.orderNumber, label: `Bill ${r.orderVoucherNo}`, onChanged: reload }) : setOpenOrder(r))} title={r.bill ? 'Open this bill' : 'Open this order'} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]">
                  <td className="px-3 py-1.5 font-medium text-[var(--accent-text)]">{r.orderVoucherNo}</td><td className="px-2 py-1.5">{r.retailer}</td>
                  <td className="px-2 py-1.5 text-xs">{r.transporterName || '—'}{r.station ? <div className="text-[11px] text-[var(--text-4)]">{r.station}{r.nag ? ` · ${r.nag} nag` : ''}</div> : null}</td>
                  <td className="px-2 py-1.5 text-xs">{r.lrNumber ? `LR ${r.lrNumber}` : '—'}{r.biltyNumber ? <div className="text-[11px] text-[var(--text-3)]">Bilty {r.biltyNumber}</div> : null}</td>
                  <td className="px-2 py-1.5 text-xs">{r.vehicleNumber || '—'}</td><td className="px-2 py-1.5 text-xs">{indiaDateLabel(r.expectedDeliveryDate)}</td>
                  <td className="px-2 py-1.5 text-xs">{indiaDateLabel(r.deliveredAt)}</td>
                  <td className={`px-2 py-1.5 text-right text-xs ${(r.delayDays || 0) > 0 ? 'text-[var(--bad)]' : ''}`}>{r.delayDays != null ? `${r.delayDays}d` : '—'}</td>
                  <td className="px-2 py-1.5"><span className={`chip text-[11px] ${statusTone(r.status)}`}>{r.status}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {openOrder && <OrderDetailModal row={openOrder} onClose={() => setOpenOrder(null)} onSaved={reload} />}
      <RecordSheet request={openBill} onClose={() => setOpenBill(null)} />
    </div>
  );
}

const OPEN_FIRST = ['Packing Pending', 'Packed', 'Partially Dispatched', 'Delivery Issue'];
function DispatcherOrders({ firm, dispatcher, onOpen }: { firm: string; dispatcher: string; onOpen: (row: DispatchOrderRow) => void }) {
  const { data, loading, error, reload } = useAsync(() => dispatchRepo.orders(firm), [firm]);
  if (loading) return <div className="px-3 py-3 text-xs text-[var(--text-4)]">Loading orders…</div>;
  if (error) return <div className="px-3 py-3"><ErrorState error={error} onRetry={reload} /></div>;
  const own = (data?.rows || []).filter((o) => (o.dispatcher || '(Unassigned)') === dispatcher);
  const rows = [...own].sort((a, b) => Number(OPEN_FIRST.includes(b.status)) - Number(OPEN_FIRST.includes(a.status)) || (a.orderDate < b.orderDate ? 1 : -1));
  if (!rows.length) return <div className="px-3 py-3 text-xs text-[var(--text-4)]">No orders for this dispatcher.</div>;
  return (
    <div className="px-3 pb-3">
      <div className="py-1.5 text-[11px] text-[var(--text-4)]">{own.length.toLocaleString('en-IN')} orders · open ones first{rows.length > 50 ? ' · showing 50' : ''}</div>
      <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        {rows.slice(0, 50).map((o) => (
          <button key={o.source + o.firm + o.orderNumber} type="button" onClick={() => onOpen(o)} className="flex w-full items-center gap-3 px-3 py-1.5 text-left text-xs hover:bg-[var(--surface-2)]">
            <span className="w-28 shrink-0 font-medium text-[var(--accent-text)]">{o.orderVoucherNo || o.orderNumber}</span>
            <span className="min-w-0 flex-1 break-words">{o.retailer}</span>
            <span className="shrink-0 text-[var(--text-4)]">{fmtDate(o.orderDate)}</span>
            <span className={`chip shrink-0 text-[10px] ${statusTone(o.status)}`}>{o.status}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function DispatcherPerformance({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => dispatchRepo.dispatcherPerformance(firm), [firm]);
  const [openDispatcher, setOpenDispatcher] = useState<string | null>(null);
  const [openOrder, setOpenOrder] = useState<DispatchOrderRow | null>(null);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="card overflow-hidden p-0">
      <div className="px-3 py-2 text-xs text-[var(--text-4)]">Tap a dispatcher to see his orders; tap an order to open it.</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">Dispatcher</th><th className="px-2 py-2 text-right">Packed</th><th className="px-2 py-2 text-right">Dispatched</th>
            <th className="px-2 py-2 text-right">Delays</th><th className="px-2 py-2 text-right">Issues</th><th className="px-2 py-2 text-right">Pending Packing</th><th className="px-2 py-2 text-right">Pending Dispatch</th>
          </tr></thead>
          <tbody>{data.rows.map((r) => (
            <React.Fragment key={r.dispatcher}>
              <tr onClick={() => setOpenDispatcher(openDispatcher === r.dispatcher ? null : r.dispatcher)} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]">
                <td className="px-3 py-1.5 font-medium"><span className="mr-1.5 text-[var(--text-4)]" aria-hidden="true">{openDispatcher === r.dispatcher ? '▾' : '▸'}</span>{r.dispatcher}</td><td className="px-2 py-1.5 text-right">{r.packed}</td><td className="px-2 py-1.5 text-right">{r.dispatched}</td>
                <td className="px-2 py-1.5 text-right text-[var(--bad)]">{r.delayCount}</td><td className="px-2 py-1.5 text-right text-[var(--bad)]">{r.issueCount}</td>
                <td className="px-2 py-1.5 text-right">{r.pendingPacking}</td><td className="px-2 py-1.5 text-right">{r.pendingDispatch}</td>
              </tr>
              {openDispatcher === r.dispatcher && (
                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]"><td colSpan={7} className="p-0"><DispatcherOrders firm={firm} dispatcher={r.dispatcher} onOpen={setOpenOrder} /></td></tr>
              )}
            </React.Fragment>
          ))}</tbody>
        </table>
      </div>
      {openOrder && <OrderDetailModal row={openOrder} onClose={() => setOpenOrder(null)} onSaved={reload} />}
    </div>
  );
}

function DispatchBreakdowns({ firm }: { firm: string }) {
  const [dim, setDim] = useState<'retailer' | 'firm'>('retailer');
  const { data, loading, error, reload } = useAsync(() => (dim === 'retailer' ? dispatchRepo.retailerWise(firm) : dispatchRepo.firmWise(firm)), [firm, dim]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="space-y-3">
      <div className="flex gap-1.5">
        {(['retailer', 'firm'] as const).map((d) => (
          <button key={d} onClick={() => setDim(d)} className={`chip cursor-pointer text-xs capitalize ${dim === d ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{d}-wise</button>
        ))}
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs text-[var(--text-4)]">{data.rows.length} {dim === 'retailer' ? 'retailers' : 'firms'}</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2 capitalize">{dim}</th><th className="px-2 py-2 text-right">Orders</th><th className="px-2 py-2 text-right">Delivered</th>
              <th className="px-2 py-2 text-right">Pending</th><th className="px-2 py-2 text-right">Issues</th><th className="px-2 py-2 text-right">Returned</th><th className="px-2 py-2 text-right">With Shortage</th>
            </tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={r.key} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{r.key}</td><td className="px-2 py-1.5 text-right">{r.orders}</td>
                <td className="px-2 py-1.5 text-right text-[var(--ok)]">{r.delivered}</td>
                <td className="px-2 py-1.5 text-right text-[var(--warn)]">{r.pending}</td>
                <td className="px-2 py-1.5 text-right text-[var(--bad)]">{r.deliveryIssues}</td>
                <td className="px-2 py-1.5 text-right text-[var(--bad)]">{r.returned}</td>
                <td className="px-2 py-1.5 text-right">{r.shortageOrders}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ShortageDashboard({ firm, onNavigate }: { firm: string; onNavigate: (tab: Tab, status?: string, product?: string) => void }) {
  const { data, loading, error, reload } = useAsync(() => shortageRepo.overview(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Shortage Pending Value" value={inr(c.shortagePendingValue)} tone="amber" />
        <Kpi label="Shortage Lines" value={c.shortagePendingCount} tone="amber" />
        <Kpi label="Restocked, Not Followed" value={c.restockedNotFollowedCount} tone="amber" />
        <Kpi label="Recovered Value" value={inr(c.recoveredValue)} tone="green" />
        <Kpi label="Lost Revenue" value={inr(c.lostRevenue)} tone="red" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">Recovery Status</div><Bar rows={data.statusSplit} onClick={(label) => onNavigate('Shortages', label)} /></div>
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">Top Shortage Products (by value)</div><Bar rows={data.topShortageProducts.map((p) => ({ label: p.name, value: p.value }))} money onClick={(label) => onNavigate('Shortages', undefined, label)} /></div>
      </div>
    </div>
  );
}

function ShortageStatusModal({ row, onClose, onSaved }: { row: ShortageRow; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState(row.recoveryStatus);
  const [followUp, setFollowUp] = useState(row.followUpDate || '');
  const [assignedTo, setAssignedTo] = useState(row.assignedTo || row.salesman || '');
  const [reason, setReason] = useState(row.reasonLost || (row.autoReason ? 'Payment issue' : LOST_REASONS[0]));
  const [note, setNote] = useState(row.note || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setSaving(true); setErr('');
    try {
      const patch: Record<string, any> = { recovery_status: status, note };
      if (status === 'Follow-up Required') { patch.follow_up_date = followUp; patch.assigned_to = assignedTo; }
      if (status === 'Recovered') { patch.recovered_qty = row.shortageQty; patch.recovered_value = row.shortageValue; }
      if (status === 'Lost Permanently') { patch.lost_qty = row.shortageQty; patch.lost_value = row.shortageValue; patch.reason_lost = reason; }
      await shortageRepo.updateStatus(row.firm, row.orderNumber, row.itemName, patch);
      onSaved(); onClose();
    } catch (e: any) { setErr(e?.message || 'That did not save. Try again.');
    } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-96 rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 text-sm font-semibold">{row.itemName}</h3>
        <p className="mb-3 text-xs text-[var(--text-4)]">{row.retailer} · short {row.shortageQty} ({inr(row.shortageValue)})</p>
        <div className="space-y-2">
          <label className="block text-xs">Status<select className="input mt-1 block w-full" value={status} onChange={(e) => setStatus(e.target.value)}>{RECOVERY_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
          {status === 'Follow-up Required' && (
            <>
              <label className="block text-xs">Follow-up Date<input type="date" className="input mt-1 block w-full" value={followUp} onChange={(e) => setFollowUp(e.target.value)} /></label>
              <label className="block text-xs">Assigned To<input className="input mt-1 block w-full" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} placeholder="Salesman name" /></label>
            </>
          )}
          {status === 'Lost Permanently' && (
            <label className="block text-xs">
              Reason
              <select className="input mt-1 block w-full" value={reason} onChange={(e) => setReason(e.target.value)}>{LOST_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
              {!row.reasonLost && row.autoReason && (
                <span className="mt-1 block text-[11px] text-[var(--info)]">Auto-suggested — this bill was held by the accountant: "{row.autoReason}". Change it above if that's not why it's short.</span>
              )}
            </label>
          )}
          <label className="block text-xs">Note<textarea className="input mt-1 block w-full" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        {err && <div role="alert" className="mt-2 text-xs text-[var(--bad)]">{err}</div>}
        <div className="mt-3 flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onClose}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button></div>
      </div>
    </div>
  );
}

function Shortages({ firm, initialStatus, initialProduct, initialBilled = 'all' }: { firm: string; initialStatus?: string; initialProduct?: string; initialBilled?: BilledFilter }) {
  const { user, permissions } = useAuth();
  const canMark = user?.role === 'Admin' || !!permissions?.manageDispatch || !!permissions?.manageCreditControl;
  const [billed, setBilled] = useState<BilledFilter>(initialBilled);
  const [saving, setSaving] = useState('');
  const [markError, setMarkError] = useState('');
  const [datePreset, setDatePreset] = useState<OrderDatePreset>('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [status, setStatus] = useState(initialStatus && RECOVERY_STATUSES.includes(initialStatus) ? initialStatus : '');
  const [productFilter, setProductFilter] = useState(initialProduct || '');
  React.useEffect(() => { if (initialStatus && RECOVERY_STATUSES.includes(initialStatus)) setStatus(initialStatus); }, [initialStatus]);
  React.useEffect(() => { setProductFilter(initialProduct || ''); }, [initialProduct]);
  const { data, loading, error, reload } = useAsync(() => shortageRepo.list(firm, status || undefined), [firm, status]);
  const [editRow, setEditRow] = useState<ShortageRow | null>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const bounds = orderDateBounds(datePreset, custom);
  const byProduct = (productFilter ? data.rows.filter((r) => r.itemName === productFilter) : data.rows).filter((r) => inOrderDates(r.orderDate, bounds));
  const rows = byProduct.filter(BILLED_FILTERS.find((f) => f.key === billed)!.test);
  const mark = async (r: ShortageRow, state: string) => {
    const key = r.firm + r.orderNumber + r.itemName;
    setSaving(key); setMarkError('');
    try { await shortageRepo.updateStatus(r.firm, r.orderNumber, r.itemName, { billed_state: state }); reload(); }
    catch (e: any) { setMarkError(e?.message || 'Could not save that.'); }
    finally { setSaving(''); }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1">
        {BILLED_FILTERS.map((f) => (
          <button key={f.key} onClick={() => setBilled(f.key)} className={`chip cursor-pointer text-xs ${billed === f.key ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{f.key === 'all' ? 'Billed or not' : `${f.label} ${byProduct.filter(f.test).length}`}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs font-semibold text-[var(--text-3)]">Bill dates</span>
        {[...ORDER_DATE_PRESETS, { key: 'custom' as OrderDatePreset, label: 'Pick dates' }].map((p) => (
          <button key={p.key} onClick={() => setDatePreset(p.key)} className={`chip cursor-pointer text-xs ${datePreset === p.key ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{p.label}</button>
        ))}
        {datePreset === 'custom' && <>
          <input type="date" aria-label="From date" className="input w-auto py-0.5 text-xs" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
          <span className="text-xs text-[var(--text-4)]">to</span>
          <input type="date" aria-label="To date" className="input w-auto py-0.5 text-xs" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
        </>}
      </div>
      {markError && <div className="text-xs text-[var(--bad)]">{markError}</div>}
      <div className="flex flex-wrap items-center gap-1">
        <button onClick={() => setStatus('')} className={`chip cursor-pointer text-xs ${status === '' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>Any status</button>
        {RECOVERY_STATUSES.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`chip cursor-pointer text-xs ${status === s ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{s}</button>
        ))}
        {productFilter && <button className="chip cursor-pointer bg-[var(--accent)] text-xs text-white" onClick={() => setProductFilter('')}>Product: {productFilter} ✕</button>}
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs text-[var(--text-4)]">{rows.length.toLocaleString('en-IN')} shortage lines{rows.length !== data.rows.length ? ` (of ${data.rows.length.toLocaleString('en-IN')})` : ''}</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Product</th><th className="px-2 py-2">Retailer</th><th className="px-2 py-2">Salesman</th>
              <th className="px-2 py-2 text-right">Short Qty</th><th className="px-2 py-2 text-right">Value</th><th className="px-2 py-2">Order Date</th><th className="px-2 py-2 text-right">In stock now</th><th className="px-2 py-2">Billed?</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Reason</th><th className="px-2 py-2">Assigned</th><th className="px-2 py-2"></th>
            </tr></thead>
            <tbody>{rows.slice(0, 300).map((r) => (
              <tr key={r.firm + r.orderNumber + r.itemName} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{r.itemName}</td><td className="px-2 py-1.5">{r.retailer}</td><td className="px-2 py-1.5 text-xs">{r.salesman}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{r.shortageQty}</td><td className="px-2 py-1.5 text-right tabular-nums">{inr(r.shortageValue)}</td>
                <td className="px-2 py-1.5 text-xs">{fmtDate(r.orderDate)}</td>
                <td className={`px-2 py-1.5 text-right tabular-nums ${isReady(r) ? 'font-semibold text-[var(--ok)]' : 'text-[var(--text-4)]'}`}>{r.stockNow ?? '—'}</td>
                <td className="px-2 py-1.5">
                  {canMark ? (
                    <select aria-label={`Billed or not: ${r.itemName}, ${r.retailer}`} className="input w-auto py-0.5 text-xs" disabled={!!saving} value={r.billedState} onChange={(e) => mark(r, e.target.value)}>
                      {r.billedState === 'Part billed' && <option value="Part billed" disabled>Part billed</option>}
                      {['Not billed', 'Billed', 'Not needed', 'Lost'].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  ) : <span className={`chip text-[11px] ${r.billedState === 'Billed' ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : 'bg-[var(--surface-3)] text-[var(--text-2)]'}`}>{billedWord(r)}</span>}
                  {billedFrom(r) && <div className="mt-0.5 max-w-[200px] text-[11px] text-[var(--text-4)]">{billedFrom(r)}</div>}
                </td>
                <td className="px-2 py-1.5"><span className={`chip text-[11px] ${statusTone(r.recoveryStatus)}`}>{r.recoveryStatus}</span></td>
                <td className="px-2 py-1.5 text-xs max-w-[220px]">
                  {r.reasonLost ? (
                    <span className="text-[var(--text-2)]">{r.reasonLost}</span>
                  ) : r.autoReason ? (
                    <span className="inline-flex max-w-full items-center gap-1" title={`Auto-derived from the accountant's hold reason on this bill (never manually set) — open Update to confirm or pick a different reason.`}>
                      <span className="chip shrink-0 bg-[var(--info-bg)] text-[10px] text-[var(--info)]">Auto</span>
                      <span className="truncate text-[var(--text-3)]">{r.autoReason}</span>
                    </span>
                  ) : (
                    <span className="text-[var(--text-4)]">—</span>
                  )}
                </td>
                <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{r.assignedTo || '—'}</td>
                <td className="px-2 py-1.5 text-right"><button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setEditRow(r)}>Update</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      {editRow && <ShortageStatusModal row={editRow} onClose={() => setEditRow(null)} onSaved={reload} />}
    </div>
  );
}

function LostRevenue({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => shortageRepo.lostRevenue(firm), [firm]);
  const [filter, setFilter] = useState<{ field: 'product' | 'retailer' | 'reason'; value: string } | null>(null);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const rows = !filter ? data.rows : data.rows.filter((r) =>
    filter.field === 'product' ? r.itemName === filter.value
    : filter.field === 'retailer' ? r.retailer === filter.value
    : (r.reasonLost || '') === filter.value);
  return (
    <div className="space-y-4">
      <Kpi label="Total Lost Revenue" value={inr(data.total)} tone="red" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">By Product</div><Bar rows={data.byProduct.slice(0, 8).map((p) => ({ label: p.label, value: p.value }))} money onClick={(label) => setFilter({ field: 'product', value: label })} /></div>
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">By Salesman</div><Bar rows={data.bySalesman.slice(0, 8).map((p) => ({ label: p.label, value: p.value }))} money /></div>
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">By Retailer</div><Bar rows={data.byRetailer.slice(0, 8).map((p) => ({ label: p.label, value: p.value }))} money onClick={(label) => setFilter({ field: 'retailer', value: label })} /></div>
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">By Reason</div><Bar rows={data.byReason.slice(0, 8).map((p) => ({ label: p.label, value: p.value }))} money onClick={(label) => setFilter({ field: 'reason', value: label })} /></div>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-sm font-semibold">Lost Lines ({rows.length}{filter ? ` of ${data.rows.length}` : ''})</span>
          {filter && <button className="btn-ghost text-xs" onClick={() => setFilter(null)}>Clear filter ({filter.field}: {filter.value})</button>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Product</th><th className="px-2 py-2">Retailer</th><th className="px-2 py-2">Salesman</th><th className="px-2 py-2 text-right">Lost Qty</th><th className="px-2 py-2 text-right">Lost Value</th><th className="px-2 py-2">Reason</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.firm + r.orderNumber + r.itemName} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{r.itemName}</td><td className="px-2 py-1.5">{r.retailer}</td><td className="px-2 py-1.5 text-xs">{r.salesman}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{r.lostQty || r.shortageQty}</td><td className="px-2 py-1.5 text-right tabular-nums">{inr(r.lostValue || r.shortageValue)}</td>
                <td className="px-2 py-1.5 text-xs">{r.reasonLost || '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const BREAKDOWN_DIMENSIONS = ['product', 'retailer', 'salesman', 'firm', 'market'] as const;
function ShortageBreakdowns({ firm }: { firm: string }) {
  const [dim, setDim] = useState<(typeof BREAKDOWN_DIMENSIONS)[number]>('product');
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useAsync(() => shortageRepo.breakdown(firm, dim, status || undefined), [firm, dim, status]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5">
          {BREAKDOWN_DIMENSIONS.map((d) => (
            <button key={d} onClick={() => setDim(d)} className={`chip cursor-pointer text-xs capitalize ${dim === d ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{d}-wise</button>
          ))}
        </div>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>{RECOVERY_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {dim === 'market' && <p className="text-xs text-[var(--text-4)]">Market = retailer's ledger state (coarse) — full city/district resolution lives in Geo Distribution Intelligence.</p>}
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs text-[var(--text-4)]">{data.rows.length} {dim === 'market' ? 'states' : `${dim}s`}</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2 capitalize">{dim === 'market' ? 'State' : dim}</th><th className="px-2 py-2 text-right">Lines</th><th className="px-2 py-2 text-right">Short Qty</th>
              <th className="px-2 py-2 text-right">Value</th><th className="px-2 py-2 text-right">Pending</th><th className="px-2 py-2 text-right">Restocked</th><th className="px-2 py-2 text-right">Recovered</th><th className="px-2 py-2 text-right">Lost</th>
            </tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={r.key} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{r.key}</td><td className="px-2 py-1.5 text-right">{r.lines}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{r.shortageQty}</td><td className="px-2 py-1.5 text-right tabular-nums">{inr(r.shortageValue)}</td>
                <td className="px-2 py-1.5 text-right text-[var(--warn)]">{r.pending}</td>
                <td className="px-2 py-1.5 text-right text-[var(--info)]">{r.restocked}</td>
                <td className="px-2 py-1.5 text-right text-[var(--ok)]">{r.recovered}</td>
                <td className="px-2 py-1.5 text-right text-[var(--bad)]">{r.lost}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function DispatchShortagePage() {
  const { firm, companies, setFirm } = useApp();
  const { user } = useAuth();
  // The Shortages line of the menu can be switched off by itself in Company settings.
  const noShortages = pageOff('/dispatch-shortage?tab=shortage');
  const openTabs = TABS.filter((item) => !(noShortages && item === 'Shortages'));
  const primaryTabs = (user?.role === 'Dispatcher' ? DISPATCHER_TABS : PRIMARY_TABS).filter((p) => openTabs.includes(p.tab));
  const moreTabs = openTabs.filter((item) => !primaryTabs.some((p) => p.tab === item));
  const [params, setParams] = useSearchParams();
  const wanted = params.get('tab');
  const wantFirm = params.get('firm');
  React.useEffect(() => { if (wantFirm && firm !== '__combined__' && wantFirm !== firm && companies.some((c) => c.key === wantFirm)) setFirm(wantFirm); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [wantFirm]);
  const linked: Tab | undefined = wanted === 'shortage' && !noShortages ? 'Shortages' : openTabs.find((item) => tabSlug(item) === wanted);
  React.useEffect(() => { if (linked) setTabState(linked); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [wanted, params]);
  const find = (params.get('find') || '').trim();
  const [tab, setTabState] = useState<Tab>(linked ? linked : find ? 'Orders' : (!wanted && user?.role === 'Accountant' && !noShortages) ? 'Shortages' : 'Bills Today');
  useHideTopDates(tab !== 'Bills Flow');
  // The open tab is kept in the address, so a refresh or a shared link opens the same one.
  const setTab = (next: Tab) => {
    if (noShortages && next === 'Shortages') return; // the office switched this tab off
    setTabState(next);
    setParams((cur) => { const p = new URLSearchParams(cur); p.set('tab', tabSlug(next)); if (next !== 'Orders') p.delete('find'); return p; }, { replace: true });
  };
  React.useEffect(() => { if (find && !linked) setTabState('Orders'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [find]);
  const [navFilter, setNavFilter] = useState<string | undefined>(undefined);
  const [navProduct, setNavProduct] = useState<string | undefined>(undefined);
  const navigate = (t: Tab, filter?: string, product?: string) => { setNavFilter(filter); setNavProduct(product); setTab(t); };
  return (
    <div className="space-y-4">
      <div>
        <div className="text-[length:var(--t-micro)] font-bold text-[var(--accent-text)]">Customers &amp; Sales · Order Workspace</div>
        <h1 className="mt-1 font-[family-name:var(--f-display)] text-[length:var(--t-2xl)] font-bold tracking-tight">Dispatch</h1>
        <p className="text-[length:var(--t-base)] text-[var(--text-3)]">Bills made regular in Tally, what went out today, what did not and why, and the orders still waiting to be billed.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)]">
        <div className="flex gap-1 overflow-x-auto">
          {primaryTabs.map((item) => (
            <button key={item.tab} onClick={() => setTab(item.tab)} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === item.tab ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text)]'}`}>{item.label}</button>
          ))}
        </div>
        <select
          aria-label="More dispatch screens"
          className={`input mb-1 w-auto min-w-44 py-1 text-xs ${moreTabs.includes(tab) ? 'border-[var(--accent)] text-[var(--accent-text)]' : ''}`}
          value={moreTabs.includes(tab) ? tab : ''}
          onChange={(event) => event.target.value && setTab(event.target.value as Tab)}
        >
          <option value="">More…</option>
          {moreTabs.map((item) => <option key={item} value={item}>{MORE_LABEL[item] || item}</option>)}
        </select>
      </div>
      {tab === 'Bills Today' && <BillsToday />}
      {tab === 'Bills Flow' && <BillsFlow />}
      { }
      {tab === 'Day Plan' && (
        <div className="card space-y-2 p-4 text-sm">
          <p>The old day plan was replaced on 4 Oct 2026 by <b>Today</b> and <b>Dispatch</b>: every bill made regular in Tally is shown there on its day, with what did not go and why.</p>
          <div className="flex gap-2"><button className="btn-primary text-xs" onClick={() => setTab('Bills Today')}>Open Today</button><button className="btn-outline text-xs" onClick={() => setTab('Bills Flow')}>Open Dispatch</button></div>
        </div>
      )}
      {tab === 'App Order Flow' && <LiveFlowBoard firm={firm} onNavigate={navigate} />}
      {tab === 'Dispatch Dashboard' && <DispatchDashboard firm={firm} onNavigate={navigate} />}
      {tab === 'Orders' && <Orders key={find} firm={firm} initialStatus={navFilter} initialSearch={find} />}
      {tab === 'Pending Confirmation' && <PendingConfirmation firm={firm} />}
      {tab === 'Transport Report' && <TransportReport firm={firm} />}
      {tab === 'Dispatcher Performance' && <DispatcherPerformance firm={firm} />}
      {tab === 'Dispatch Breakdowns' && <DispatchBreakdowns firm={firm} />}
      {tab === 'Shortage Dashboard' && <ShortageDashboard firm={firm} onNavigate={navigate} />}
      {tab === 'Shortages' && <Shortages firm={firm} initialStatus={navFilter} initialProduct={navProduct} initialBilled={params.get('show') === 'ready' ? 'ready' : 'all'} />}
      {tab === 'Lost Revenue' && <LostRevenue firm={firm} />}
      {tab === 'Shortage Breakdowns' && <ShortageBreakdowns firm={firm} />}
    </div>
  );
}
