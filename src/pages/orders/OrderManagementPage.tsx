import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useHideTopDates } from '../../app/asOnPages';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { Loading, ErrorState } from '../../components/common/States';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { orderDraftsRepo, type OrderDraft } from '../../data/repositories/orderDraftsRepo';
import { ORDER_DATE_PRESETS, orderDateBounds, inOrderDates, type OrderDatePreset } from '../../app/orderDateRange';
import { priceLevelsRepo, type PriceLevelRate, type PriceLevelRow } from '../../data/repositories/priceLevelsRepo';
import { creditAfterWords } from '../../lib/creditAfter';
import { approveAndPushToTally } from '../../data/services/tallyExportFlow';
import { can } from '../../lib/permissions';
import { firmShort } from '../../app/company';
import type { OrderRow, OrderStatus, StockItemSearchRow, OrderHold, OrderAsk } from '../../types/orderManagement';
import { useOrderDialogs, FlashBar, type Flash } from './OrderDialogs';
import type { RetailerRow } from '../../types/retailer';
import type { OrderDispatchInfo } from '../../types/dispatchShortage';
import { dispatchWord, transportWords, type DispatchTone } from '../../utils/dispatchWords';
import { inr } from '../retailer360/Retailer360Page';
import { indiaDateLabel } from '../../utils/indiaDate';
const fmtDate = (v?: string | null) => indiaDateLabel(v);
import { todayIndiaYmd, inrExact } from '../../utils/format';
import { READY_TO_DISPATCH_STATUSES, TO_CHECK_STATUSES, isTallyFailed, isToCheck } from '../../utils/openOrders';
import { officeNotes } from '../../utils/orderNotes';
import { indiaDay, worklistOf, plainStatus, nextStep, lineCheckWords, isHeld, twinGap, type LineChecks } from '../../../server/lib/orderWorklist.mjs';
import { RETIRED_NAME } from '../../../server/lib/shopWords.mjs';
import { paise, rateSourceLabel, shopRateOf, type ShopRate } from '../../utils/rateSource';
import { TallySalesOrderPush } from '../../components/avatarSync/TallySalesOrderPush';
import SalesOrdersPage from './SalesOrdersPage';
import { orderService } from '../../services';
import { billsFor } from '../../data/repositories/dispatchShortageRepo';
import { RecordSheet, type RecordRequest } from '../../components/records/RecordSheet';
import { Link } from 'react-router-dom';
import { IconChevron, IconClose, IconSearch } from '../../components/ui/Icons';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { aiTrainingRepo } from '../../data/repositories/aiTrainingRepo';
import type { Promise as PromiseRow } from '../../types/creditControl';

const TABS = ['Dashboard', 'New Order', 'Orders', 'WhatsApp Orders', 'Tally Orders', 'Audit Log'] as const;
type Tab = typeof TABS[number];

const STATUS_FILTERS: (OrderStatus | 'all')[] = ['all', 'Draft', 'Submitted', 'Approved', 'Partially Approved', 'Payment Hold', 'Shortage Pending', 'Rejected', 'Sent to Dispatch', 'Cancelled'];

const round2 = (n: number) => Math.round(n * 100) / 100;
/** The money an order stands for: what was approved, once that differs from what was ordered. */
const inPlay = (o: { approved_value?: number; total_amount: number }) => Number(o.approved_value ?? o.total_amount) || 0;

function statusTone(status: string) {
  if (['Approved', 'Sent to Dispatch', 'Dispatched', 'Delivered'].includes(status)) return 'bg-[var(--ok-bg)] text-[var(--ok)]';
  if (['Submitted', 'Partially Approved'].includes(status)) return 'bg-[var(--warn-bg)] text-[var(--warn)]';
  if (['Rejected', 'Shortage Pending'].includes(status)) return 'bg-[var(--bad-bg)] text-[var(--bad)]';
  if (status === 'Payment Hold') return 'bg-[var(--accent-soft)] text-[var(--accent-text)]';
  if (status === 'Draft') return 'bg-[var(--info-bg)] text-[var(--info)]';
  return 'bg-[var(--surface-3)] text-[var(--text-2)]';
}
function StatusBadge({ status }: { status: string }) { return <span className={`chip text-[11px] ${statusTone(status)}`}>{status}</span>; }
const DISPATCH_TONE: Record<DispatchTone, string> = { amber: 'bg-[var(--warn-bg)] text-[var(--warn)]', blue: 'bg-[var(--info-bg)] text-[var(--info)]', green: 'bg-[var(--ok-bg)] text-[var(--ok)]', red: 'bg-[var(--bad-bg)] text-[var(--bad)]', ink: 'bg-[var(--surface-3)] text-[var(--text-2)]' };

function DispatchPanel({ d }: { d?: OrderDispatchInfo | null }) {
  if (!d) return null;
  const w = dispatchWord(d);
  const tw = transportWords(d);
  return (
    <div className="mb-2 rounded-lg border border-[var(--border)] p-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--text-4)]">Dispatch</span>
        {w && <span className={`chip text-[11px] ${DISPATCH_TONE[w.tone]}`}>{w.text}</span>}
        <span className="font-semibold text-[var(--text)]">{d.statusLine}</span>
      </div>
      {(tw || d.dispatcher) && <div className="mt-1 text-xs text-[var(--text-3)]">{tw}{tw && d.dispatcher ? ' · ' : ''}{d.dispatcher ? `by ${d.dispatcher}` : ''}</div>}
      {d.issueReason && d.status === 'Delivery Issue' && <div className="mt-1 text-xs text-[var(--bad)]">Problem: {d.issueReason}</div>}
      {d.items.some((it) => it.sentQty > 0 || it.shortQty > 0) && (
        <table className="mt-2 w-full text-xs">
          <thead><tr className="text-left text-[var(--text-4)]"><th className="py-0.5 font-normal">Item</th><th className="py-0.5 text-right font-normal">Sent</th><th className="py-0.5 text-right font-normal">Still to send</th><th className="py-0.5 text-right font-normal">Short</th></tr></thead>
          <tbody>{d.items.map((it) => (
            <tr key={it.name} className="border-t border-[var(--border-soft)]">
              <td className="py-1 pr-2">{it.name}</td>
              <td className="py-1 text-right tabular-nums">{it.sentQty} / {it.orderedQty}{it.unit ? ` ${it.unit}` : ''}</td>
              <td className={`py-1 text-right tabular-nums ${it.leftQty > 0 ? 'text-[var(--warn)]' : ''}`}>{it.leftQty || '—'}</td>
              <td className={`py-1 text-right tabular-nums ${it.shortQty > 0 ? 'font-semibold text-[var(--bad)]' : ''}`}>{it.shortQty || '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}


function useDebouncedSearch<T>(search: string, fn: (s: string) => Promise<T>, deps: any[] = []) {
  const [result, setResult] = useState<T | null>(null);
  useEffect(() => {
    if (!search.trim()) { setResult(null); return; }
    let current = true;
    const t = setTimeout(() => { fn(search).then((r) => { if (current) setResult(r); }).catch(() => { if (current) setResult(null); }); }, 250);
    return () => { current = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, ...deps]);
  return result;
}

function closestProducts(note?: string | null): string[] {
  const m = String(note || '').match(/Closest: (.+?)\. Pick one\./);
  return m ? m[1].split('; ').map((s) => s.trim()).filter((s) => s && !RETIRED_NAME.test(s)).slice(0, 6) : [];
}

function LineChecks({ warnings }: { warnings: string[] }) {
  return <>{warnings.map((w) => <div key={w} className="mt-1 text-[11px] text-[var(--warn)]">{w}</div>)}</>;
}

function MoreProductSearch({ firm, initialQuery, onChoose, label = 'search more products' }: { firm: string; initialQuery: string; onChoose: (name: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const results = useDebouncedSearch(query, (s) => orderManagementRepo.stockItemSearch(firm, s).then((r) => r.rows), [firm]);
  if (!open) return <button className="whitespace-nowrap text-[10px] text-[var(--accent-text)] underline" onClick={() => setOpen(true)}>{label}</button>;
  const pick = (name: string) => { onChoose(name); setOpen(false); };
  const first = results?.findIndex((item: any) => !RETIRED_NAME.test(item.name)) ?? -1;
  return (
    <div className="relative">
      <div className="absolute left-0 top-0 z-30 w-[420px] max-w-[80vw] rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-lg">
        <div className="flex gap-1">
          <input autoFocus className="input w-full py-1 text-[13px]" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type code or name…"
            onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && results?.[first]) pick(results[first].name); }} />
          <button className="btn-ghost px-2 text-[12px]" onClick={() => setOpen(false)} title="Close (Esc)">✕</button>
        </div>
        <div className="mt-1 max-h-[60vh] overflow-auto">
          {results?.length ? results.map((item: any, i: number) => (
            <button key={item.name} className={`flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left text-[12px] hover:bg-[var(--surface-2)] ${i === first ? 'bg-[var(--surface-2)]' : ''}`} onClick={() => pick(item.name)}>
              <span className="min-w-0 flex-1 break-words" title={item.name}>{item.name}</span>
              {RETIRED_NAME.test(item.name) && <span className="shrink-0 text-[11px] text-[var(--bad)]">closed</span>}
              {item.closingQty != null && <span className={`shrink-0 tabular-nums text-[11px] ${Number(item.closingQty) > 0 ? 'text-[var(--ok)]' : 'text-[var(--text-4)]'}`}>{item.closingQty} in stock</span>}
            </button>
          )) : <div className="px-2 py-1.5 text-[12px] text-[var(--text-4)]">{query.trim() ? 'Searching the full catalog…' : 'Type to search'}</div>}
        </div>
      </div>
    </div>
  );
}

const NEEDS_ACTION: OrderStatus[] = ['Submitted', 'Payment Hold', 'Shortage Pending', 'Partially Approved'];
const STAGES: { status: OrderStatus; label: string; key: 'draft' | 'submitted' | 'approved' | 'partiallyApproved' | 'sentToDispatch' }[] = [
  { status: 'Draft', label: 'Draft', key: 'draft' },
  { status: 'Submitted', label: 'Waiting for approval', key: 'submitted' },
  { status: 'Partially Approved', label: 'Part approved', key: 'partiallyApproved' },
  { status: 'Approved', label: 'Approved', key: 'approved' },
  { status: 'Sent to Dispatch', label: 'Sent to dispatch', key: 'sentToDispatch' },
];

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-soft)' }}>
        <h2 className="text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function LinkButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return <button onClick={onClick} className="text-[length:var(--t-xs)] font-semibold" style={{ color: 'var(--accent-text)' }}>{children}</button>;
}

function Dashboard({ firm, onOpen }: { firm: string; onOpen: (tab: Tab) => void }) {
  const { range, companies } = useApp();
  const firms = firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [firm];
  const bills = useAsync(() => billsFor(firms), [firms.join('|')]);
  const companyKeyFor = (name: string) => companies.find((co) => co.name === name || co.key === name)?.key || name;
  const overview = useAsync(() => orderManagementRepo.overview(firm), [firm]);
  const appOrders = useAsync(() => orderManagementRepo.list({ firm }), [firm]);
  const tally = useAsync(() => orderService.salesOrders(firm, range, ''), [firm, range]);
  const [record, setRecord] = useState<RecordRequest | null>(null);
  if (overview.loading && appOrders.loading && tally.loading) return <Loading />;
  const o = overview.data;
  const needsAction = (appOrders.data?.rows || []).filter((row) => NEEDS_ACTION.includes(row.status))
    .sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)));
  const tallyRows = [...(tally.data?.rows || [])].sort((a: any, b: any) => String(b.date).localeCompare(String(a.date)));
  const exceptions = o ? [
    { label: 'On payment hold', value: o.paymentHold, color: 'var(--viz-1)' },
    { label: 'Short of stock', value: o.shortagePending, color: 'var(--bad)' },
    { label: 'Rejected', value: o.rejected, color: 'var(--bad)' },
    { label: 'Cancelled', value: o.cancelled, color: 'var(--text-3)' },
  ].filter((e) => e.value > 0) : [];
  const figure = (label: string, value: React.ReactNode, sub: string, onClick?: () => void, color = 'var(--text)') => (
    <button onClick={onClick} disabled={!onClick} className="min-w-0 p-4 text-left transition-colors enabled:hover:bg-[var(--surface-3)]">
      <div className="text-[length:var(--t-xs)]" style={{ color: 'var(--text-3)' }}>{label}</div>
      <div className="mt-1 truncate text-[length:var(--t-2xl)] font-semibold tabular-nums" style={{ color, fontFamily: 'var(--f-display)' }}>{value}</div>
      <div className="mt-0.5 break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{sub}</div>
    </button>
  );
  const tallyTotal = tally.data?.total;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border lg:grid-cols-4 lg:divide-y-0"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
        {figure('Orders waiting in Tally', tally.loading ? '…' : tally.error ? '—' : (tallyTotal?.count || 0).toLocaleString('en-IN'), tally.loading || tally.error ? 'sales orders' : `${inr(tallyTotal?.amount || 0)} · sales orders, last 10 days`, () => onOpen('Tally Orders'))}
        {figure('App orders in play', o ? o.totalOrders.toLocaleString('en-IN') : '—', o ? `${inr(o.totalValue)} in all` : 'could not load', () => onOpen('Orders'))}
        {figure('Waiting for approval', o ? inr(o.pendingApprovalValue) : '—', o ? `${o.submitted} order${o.submitted === 1 ? '' : 's'}` : '', () => onOpen('Orders'), o && o.submitted ? 'var(--warn)' : 'var(--text)')}
        {figure('Bills to send today', bills.loading ? '…' : bills.data ? bills.data.counts.toSend.toLocaleString('en-IN') : '—', bills.data ? `${bills.data.counts.notSent} not sent · ${bills.data.counts.sentToday} sent today` : 'billed in Tally', () => onOpen('Tally Orders'), bills.data?.counts.notSent ? 'var(--bad)' : 'var(--text)')}
      </div>

      {o && (
        <div className="flex flex-wrap items-center gap-x-1 gap-y-2 rounded-[var(--r-lg)] border px-4 py-3 text-[length:var(--t-sm)]" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <span className="mr-2 font-semibold" style={{ color: 'var(--text-2)' }}>App orders</span>
          {STAGES.map((stage, index) => (
            <React.Fragment key={stage.key}>
              {index > 0 && <span aria-hidden style={{ color: 'var(--text-4)' }}>→</span>}
              <span className="rounded-full px-2.5 py-1 tabular-nums" style={{ color: o[stage.key] ? 'var(--text)' : 'var(--text-4)', background: o[stage.key] ? 'var(--accent-soft)' : 'transparent' }}>
                {stage.label} <b>{o[stage.key]}</b>
              </span>
            </React.Fragment>
          ))}
          {exceptions.length > 0 && <span className="mx-2 h-4 w-px" style={{ background: 'var(--border)' }} />}
          {exceptions.map((e) => (
            <span key={e.label} className="rounded-full px-2.5 py-1 tabular-nums" style={{ color: e.color, background: 'var(--surface-3)' }}>{e.label} <b>{e.value}</b></span>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Needs action${needsAction.length ? ` · ${needsAction.length}` : ''}`} action={<LinkButton onClick={() => onOpen('Orders')}>All app orders →</LinkButton>}>
          {appOrders.loading ? <div className="p-4"><Loading /></div>
            : appOrders.error ? <div className="p-4"><ErrorState error={appOrders.error} onRetry={appOrders.reload} /></div>
            : needsAction.length === 0 ? <div className="px-4 py-6 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>Nothing is waiting. Orders appear here when they need approval, are held for payment or are short of stock.</div>
            : needsAction.slice(0, 8).map((row) => (
              <button key={row.id} onClick={() => onOpen('Orders')} className="flex w-full items-center gap-3 border-b px-4 py-2.5 text-left last:border-0 hover:bg-[var(--surface-3)]" style={{ borderColor: 'var(--border-soft)' }}>
                <div className="min-w-0 flex-1">
                  <div className="break-words text-[length:var(--t-sm)] font-medium" style={{ color: 'var(--text)' }}>{row.retailer_ledger_name}</div>
                  <div className="break-words text-[length:var(--t-xs)]" style={{ color: 'var(--text-4)' }}>{row.order_number} · {fmtDate(row.order_date)}{row.salesman ? ` · ${row.salesman}` : ''}</div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[length:var(--t-tiny)] font-semibold ${statusTone(row.status)}`}>{row.status}</span>
                <span className="w-24 shrink-0 text-right text-[length:var(--t-sm)] font-medium tabular-nums">{inr(inPlay(row))}{row.approved_value != null && <span className="block text-[length:var(--t-tiny)] font-normal" style={{ color: 'var(--text-4)' }}>of {inr(row.total_amount)} ordered</span>}</span>
              </button>
            ))}
        </Panel>

        <Panel title="Orders waiting in Tally" action={<LinkButton onClick={() => onOpen('Tally Orders')}>All Tally orders →</LinkButton>}>
          {tally.loading ? <div className="p-4"><Loading /></div>
            : tally.error ? <div className="p-4"><ErrorState error={tally.error} onRetry={tally.reload} /></div>
            : tallyRows.length === 0 ? <div className="px-4 py-6 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>No sales orders waiting in Tally in the last 10 days.</div>
            : tallyRows.slice(0, 8).map((row: any, index: number) => (
              <button key={`${row.key || row.no}-${index}`} className="flex w-full items-center gap-3 border-b px-4 py-2.5 text-left last:border-0 hover:bg-[var(--surface-3)]" style={{ borderColor: 'var(--border-soft)' }}
                onClick={() => setRecord({ kind: 'tallyBill', firm: firm === '__combined__' ? companyKeyFor(row.firm) : firm, billKey: row.key, label: `${row.type} ${row.no}` })}>
                <div className="min-w-0 flex-1">
                  <div className="break-words text-[length:var(--t-sm)] font-medium" style={{ color: 'var(--text)' }}>{row.party}</div>
                  <div className="break-words text-[length:var(--t-xs)]" style={{ color: 'var(--text-4)' }}>{row.type} {row.no} · {fmtDate(row.date)} · {row.itemCount} item{row.itemCount === 1 ? '' : 's'}</div>
                </div>
                <span className="w-24 shrink-0 text-right text-[length:var(--t-sm)] font-medium tabular-nums">{inr(row.amount)}</span>
              </button>
            ))}
        </Panel>
      </div>
      <RecordSheet request={record} onClose={() => setRecord(null)} />
    </div>
  );
}

interface DraftLine {
  stockItemName: string; displayProductName: string; quantity: string; unit: string; rate: string; amount: string;
  classification: string | null; productStatus: string[] | null; availableStock: number | null;
  rateTyped?: boolean;
}

function useShopRates(firm: string, retailer: string | null, names: string[]): Record<string, ShopRate> {
  const [rates, setRates] = useState<Record<string, ShopRate>>({});
  const key = names.slice(0, 200).join('\n');
  useEffect(() => { setRates({}); }, [firm, retailer]);
  useEffect(() => {
    if (!firm || !key) return;
    let alive = true;
    orderManagementRepo.priceLookupBatch(firm, key.split('\n'), retailer || undefined)
      .then((r) => { if (alive) setRates((m) => ({ ...m, ...Object.fromEntries((r.rows || []).map((row) => [row.itemName, shopRateOf(row)])) })); })
      .catch(() => {  });
    return () => { alive = false; };
  }, [firm, retailer, key]);
  return rates;
}
function RateCell({ rate }: { rate: ShopRate | undefined }) {
  if (!rate) return <span className="text-[var(--text-4)]">…</span>;
  return <span title={rateSourceLabel(rate.rate, rate.src, rate.level)}>{rate.rate > 0 ? inrExact(rate.rate) : 'no rate yet'}</span>;
}

function CatalogBrowser({ firm, priceFirm, retailer, onAdd }: { firm: string; priceFirm: string; retailer: string | null; onAdd: (name: string, qty: number, unit: string, rate: number, stock: number | null) => Promise<void> }) {
  const { data: tree } = useAsync(() => orderManagementRepo.catalogTree(firm), [firm]);
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('');
  const [sub, setSub] = useState('');
  const [filter, setFilter] = useState('');
  const [qtyByItem, setQtyByItem] = useState<Record<string, string>>({});
  const [addedFlash, setAddedFlash] = useState<string | null>(null);
  useEffect(() => { setBrand(''); setCategory(''); setSub(''); setFilter(''); }, [firm]);

  const brandNode = tree?.brands.find((b) => b.brand === brand);
  const categoryNode = brandNode?.categories.find((c) => c.category === category);
  const { data: items, loading: itemsLoading } = useAsync(
    () => (brand && category && sub) ? orderManagementRepo.catalogItems(firm, { brand, category, sub, search: filter || undefined }) : Promise.resolve(null),
    [firm, brand, category, sub, filter],
  );
  const rates = useShopRates(priceFirm, retailer, (items?.rows || []).map((r) => r.name));

  const add = async (name: string, unit: string, rate: number, stock: number | null) => {
    const qty = Number(qtyByItem[name] || 1) || 1;
    await onAdd(name, qty, unit || '', rate, stock); 
    setAddedFlash(name);
    setTimeout(() => setAddedFlash((f) => (f === name ? null : f)), 1500);
  };

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="text-xs">Brand
          <select className="input mt-1 block w-full" value={brand} onChange={(e) => { setBrand(e.target.value); setCategory(''); setSub(''); }}>
            <option value="">Select brand…</option>
            {(tree?.brands || []).map((b) => <option key={b.brand} value={b.brand}>{b.brand} ({b.itemCount})</option>)}
          </select>
        </label>
        <label className="text-xs">Category
          <select className="input mt-1 block w-full" value={category} disabled={!brandNode} onChange={(e) => { setCategory(e.target.value); setSub(''); }}>
            <option value="">{brandNode ? 'Select category…' : 'Pick a brand first'}</option>
            {(brandNode?.categories || []).map((c) => <option key={c.category} value={c.category}>{c.category} ({c.itemCount})</option>)}
          </select>
        </label>
        <label className="text-xs">Sub-category
          <select className="input mt-1 block w-full" value={sub} disabled={!categoryNode} onChange={(e) => setSub(e.target.value)}>
            <option value="">{categoryNode ? 'Select sub-category…' : 'Pick a category first'}</option>
            {(categoryNode?.subs || []).map((s) => <option key={s.sub} value={s.sub}>{s.sub} ({s.itemCount})</option>)}
          </select>
        </label>
      </div>
      {sub && (
        <>
          <input className="input w-full py-1 text-sm" placeholder="Filter items in this sub-category…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {itemsLoading && <div className="p-2 text-xs text-[var(--text-4)]">Loading items…</div>}
          {items && items.rows.length === 0 && <div className="p-2 text-xs text-[var(--text-4)]">No items match.</div>}
          {items && items.rows.length > 0 && (
            <div className="max-h-72 overflow-y-auto rounded border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[var(--surface-2)]"><tr className="border-b border-[var(--border)] text-left uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-2 py-1.5">Item ({items.total})</th><th className="px-2 py-1.5 text-right">In Stock</th><th className="px-2 py-1.5 text-right" title="Order rates are without GST, like a Tally bill">Rate without GST</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5"></th>
                </tr></thead>
                <tbody>{items.rows.map((r) => (
                  <tr key={r.name} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-2 py-1.5">{r.name}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${r.closingQty != null && r.closingQty <= 0 ? 'text-[var(--bad)]' : ''}`}>{r.closingQty ?? '—'}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums"><RateCell rate={rates[r.name]} /></td>
                    <td className="px-2 py-1.5 text-right"><input type="number" min={1} className="input w-16 py-0.5 text-right" value={qtyByItem[r.name] || ''} placeholder="1" onChange={(e) => setQtyByItem((m) => ({ ...m, [r.name]: e.target.value }))} /></td>
                    <td className="px-2 py-1.5 text-right">
                      <button className="btn-outline px-2 py-0.5 text-[11px]" onClick={() => add(r.name, r.unit, rates[r.name]?.rate ?? paise(r.rate || 0), r.closingQty)}>
                        {addedFlash === r.name ? '✓ Added' : '+ Add'}
                      </button>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      {!sub && <p className="px-1 text-[11px] text-[var(--text-4)]">Pick brand → category → sub-category to see every item in it with live stock and rate — or use the search box below for a direct lookup.</p>}
    </div>
  );
}

const newRequestId = () => { try { return crypto.randomUUID(); } catch { return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`; } };

/** What to say, and which order to open, after a new order is saved. */
interface Made { id: number; firm: string; text: string; tone?: 'ok' | 'warn' }
type OnCreated = (made?: Made) => void;

function CreateOrderTab({ firm, onCreated }: { firm: string; onCreated: OnCreated }) {
  const { permissions } = useAuth();
  const canExpressExport = can(permissions, 'approveOrders') && can(permissions, 'exportToTally');
  const rateFixed = !(can(permissions, 'approveOrders') || can(permissions, 'managePricing'));
  const [retailerSearch, setRetailerSearch] = useState('');
  const [retailer, setRetailer] = useState<RetailerRow | null>(null);
  const retailerResults = useDebouncedSearch(retailerSearch, (s) => retailerRepo.list({ firm, search: s, limit: 20 }).then((r) => r.rows), [firm]);

  const [itemSearch, setItemSearch] = useState('');
  // Once a shop is chosen, stock is that of the shop's own company.
  const stockFirm = retailer?.firm || firm;
  const itemResults = useDebouncedSearch(itemSearch, (s) => orderManagementRepo.stockItemSearch(stockFirm, s, undefined, stockFirm !== '__combined__').then((r) => r.rows), [stockFirm]);

  const [lines, setLines] = useState<DraftLine[]>([]);
  const [orderDate] = useState(todayIndiaYmd());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setRetailer(null); setRetailerSearch(''); setLines([]); setItemSearch(''); setError(null); }, [firm]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeFirmForLevels = retailer?.firm || (firm !== '__combined__' ? firm : '');
  const levelShop = retailer?.ledgerName || null;
  const { data: levelData } = useAsync(() => (activeFirmForLevels ? priceLevelsRepo.list(activeFirmForLevels, levelShop) : Promise.resolve({ rows: [] as PriceLevelRow[], limited: false })), [activeFirmForLevels, levelShop]);
  const [priceLevel, setPriceLevel] = useState('');
  useEffect(() => { setPriceLevel(''); }, [activeFirmForLevels, levelShop]);

  useEffect(() => {
    if (!priceLevel || !activeFirmForLevels || !lines.length) return;
    let cancelled = false;
    const names = [...new Set(lines.map((l) => l.stockItemName))];
    priceLevelsRepo.rates(activeFirmForLevels, priceLevel, names, levelShop).then((r) => {
      if (cancelled) return;
      setLines((ls) => ls.map((l) => {
        const levelRate = r.rates[l.stockItemName]?.rate;
        if (levelRate == null) return l;
        const qty = Number(l.quantity || 0);
        return { ...l, rate: String(paise(levelRate)), amount: String(round2(qty * paise(levelRate))) };
      }));
    }).catch(() => {  });
    return () => { cancelled = true; };
  }, [priceLevel, activeFirmForLevels]); // eslint-disable-line react-hooks/exhaustive-deps

  const priceFirm = activeFirmForLevels || firm;
  const shopName = retailer?.ledgerName || null;
  const searchRates = useShopRates(priceFirm, shopName, (itemResults || []).map((r) => r.name));
  const shopRatesFor = async (names: string[]): Promise<Record<string, ShopRate>> => {
    try {
      const b = await orderManagementRepo.priceLookupBatch(priceFirm, names, shopName || undefined);
      return Object.fromEntries((b.rows || []).map((row) => [row.itemName, shopRateOf(row)]));
    } catch { return {}; }
  };
  useEffect(() => {
    if (!shopName || !lines.length) return;
    let cancelled = false;
    const names = [...new Set(lines.filter((l) => !l.rateTyped).map((l) => l.stockItemName))];
    if (!names.length) return;
    shopRatesFor(names).then((got) => {
      if (cancelled) return;
      setLines((ls) => ls.map((l) => {
        const r = got[l.stockItemName]?.rate;
        if (l.rateTyped || r == null) return l;
        return { ...l, rate: String(r), amount: String(round2(Number(l.quantity || 0) * r)) };
      }));
    });
    return () => { cancelled = true; };
  }, [shopName, priceFirm]); // eslint-disable-line react-hooks/exhaustive-deps

  const addItemByName = async (name: string, qty = 1, unit = '', fallbackRate = 0, availableStock: number | null = null) => {
    let rate = paise(fallbackRate);
    const own = (await shopRatesFor([name]))[name];
    if (own) rate = own.rate;
    if (priceLevel && activeFirmForLevels) {
      try { const lr = await priceLevelsRepo.rates(activeFirmForLevels, priceLevel, [name], levelShop); if (lr.rates[name]?.rate != null) rate = paise(lr.rates[name]!.rate); } catch {  }
    }
    let classification: string | null = null, productStatus: string[] | null = null;
    try { const s = await orderManagementRepo.productStatusLookup(stockFirm, name); if (s.status) { classification = s.status.classification; productStatus = s.status.statuses; } } catch {  }
    setLines((ls) => [...ls, { stockItemName: name, displayProductName: name, quantity: String(qty), unit, rate: String(rate), amount: String(round2(rate * qty)), classification, productStatus, availableStock }]);
  };
  const addItem = async (row: StockItemSearchRow) => {
    await addItemByName(row.name, 1, row.unit || '', searchRates[row.name]?.rate || 0, row.closingQty);
    setItemSearch('');
  };

  const updateLine = (i: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l, idx) => {
    if (idx !== i) return l;
    const next = { ...l, ...patch };
    if (patch.quantity != null || patch.rate != null) next.amount = String(round2(Number(next.quantity || 0) * Number(next.rate || 0)));
    return next;
  }));
  const removeLine = (i: number) => setLines((ls) => ls.filter((_, idx) => idx !== i));
  const totalAmount = lines.reduce((a, l) => a + Number(l.amount || 0), 0);

  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const requestId = useRef(newRequestId());
  const createOrder = async () => {
    const res = await orderManagementRepo.create({
      requestId: requestId.current,
      firm: priceFirm, retailerLedgerName: retailer!.ledgerName, salesman: retailer!.salesman, orderDate,
      items: lines.map((l) => ({
        stockItemName: l.stockItemName, displayProductName: l.displayProductName, quantity: Number(l.quantity),
        unit: l.unit, rate: Number(l.rate), amount: Number(l.amount), classification: l.classification, productStatus: l.productStatus,
      })),
    });
    if (res.alreadySaved) requestId.current = newRequestId();
    if (!res.ok || !res.id) throw new Error(res.error || 'Could not create order');
    return { id: res.id, number: res.orderNumber || `Order #${res.id}`, status: res.status || 'Draft' };
  };
  const resetDraft = (made: Made) => { requestId.current = newRequestId(); setLines([]); setRetailer(null); setRetailerSearch(''); setExportMsg(null); onCreated(made); };

  const askedTotal = useDebouncedValue(String(totalAmount), 400);
  const { data: ahead } = useAsync(() => (shopName && Number(askedTotal) > 0 && priceFirm !== '__combined__' ? orderManagementRepo.creditAhead(priceFirm, shopName, Number(askedTotal)).catch(() => null) : Promise.resolve(null)), [shopName, priceFirm, askedTotal]);
  const afterThis = shopName && lines.length ? creditAfterWords(ahead?.check) : null;

  const submit = async (alsoSubmit: boolean) => {
    if (!retailer) { setError('Select a retailer first'); return; }
    if (!lines.length) { setError('Add at least one item'); return; }
    setSaving(true); setError(null); setExportMsg(null);
    try {
      const { id, number, status } = await createOrder();
      if (alsoSubmit && status === 'Draft') {
        const r = await orderManagementRepo.submit(id, priceFirm);
        if (r?.ok === false) { resetDraft({ id, firm: priceFirm, tone: 'warn', text: `${number} is saved as a draft, but not sent for approval: ${r.error || 'try again from the order'}.` }); return; }
      }
      resetDraft({ id, firm: priceFirm, text: alsoSubmit ? `${number} saved and sent for approval.` : `${number} saved as a draft. Find it under All orders, Drafts.` });
    } catch (e: any) { setError(String(e.message || e)); } finally { setSaving(false); }
  };

  const exportToTally = async () => {
    if (!retailer) { setError('Select a retailer first'); return; }
    if (!lines.length) { setError('Add at least one item'); return; }
    setSaving(true); setError(null); setExportMsg('Creating & approving order…');
    try {
      const { id, number, status } = await createOrder();
      if (status === 'Draft') await orderManagementRepo.submit(id, priceFirm);
      const outcome = await approveAndPushToTally({ orderId: id, firm: priceFirm, retailerName: retailer.ledgerName, itemCount: lines.length, totalAmount, onStatus: setExportMsg });
      resetDraft({ id, firm: priceFirm, tone: outcome.ok ? 'ok' : 'warn', text: outcome.approved ? `${number} is saved and ${outcome.message}` : `${number} is saved and waits for approval. ${outcome.message}` });
    } catch (e: any) { setExportMsg(null); setError(String(e.message || e)); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-2 p-4">
        <div className="text-sm font-semibold">1. Retailer</div>
        {retailer ? (
          <div className="flex items-center justify-between rounded-lg border border-[var(--border)] p-2 text-sm">
            <div>
              <div className="font-medium">{retailer.ledgerName}</div>
              <div className="text-xs text-[var(--text-4)]">{retailer.state} · Salesman: {retailer.salesman || '—'} · Outstanding: {inr(retailer.outstanding)}</div>
            </div>
            <button className="btn-ghost text-xs" onClick={() => setRetailer(null)}>Change</button>
          </div>
        ) : (
          <div className="relative">
            <input className="input w-full" placeholder="Search retailer by name…" value={retailerSearch} onChange={(e) => setRetailerSearch(e.target.value)} />
            {retailerResults && retailerResults.length > 0 && (
              <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
                {retailerResults.map((r) => (
                  <button key={r.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]" onClick={() => { setRetailer(r); setRetailerSearch(''); }}>
                    <div className="font-medium">{r.ledgerName}</div>
                    <div className="text-xs text-[var(--text-4)]">{r.state} · Salesman: {r.salesman || '—'} · Outstanding: {inr(r.outstanding)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card space-y-2 p-4">
        <div className="text-sm font-semibold">2. Items — browse the catalogue</div>
        {!!levelData?.rows.length && (
          <div className="flex items-center gap-2">
            <label className="text-xs text-[var(--text-3)]">Price level</label>
            <select className="input text-xs" value={priceLevel} onChange={(e) => setPriceLevel(e.target.value)} title="Tally's own price level for this order — leave as Standard to use the default price.">
              <option value="">Standard</option>
              {levelData!.rows.map((lvl) => <option key={lvl.name} value={lvl.name}>{lvl.name}</option>)}
            </select>
            {priceLevel && <span className="text-[11px] text-[var(--text-4)]">Applies where this level has its own rate for an item — otherwise the default rate is used.</span>}
            {levelData?.limited && <span className="text-[11px] text-[var(--text-4)]">Only this shop’s own price level is offered to you; the accountant can use another.</span>}
          </div>
        )}
        <CatalogBrowser firm={stockFirm} priceFirm={priceFirm} retailer={shopName} onAdd={addItemByName} />
        <div className="relative">
          <input className="input w-full" placeholder="Search stock item…" value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} />
          {itemResults && itemResults.length > 0 && (
            <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
              {itemResults.map((r) => (
                <button key={r.name} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]" onClick={() => addItem(r)}>
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-[var(--text-4)]">{r.group} · Available{stockFirm === '__combined__' ? ' in all companies' : ''}: {r.closingQty}{(r.elsewhere || []).map((x) => ` (${firmShort(x.firm)} has ${x.qty})`).join('')} · Rate: <RateCell rate={searchRates[r.name]} />{searchRates[r.name]?.rate ? ` (${rateSourceLabel(searchRates[r.name].rate, searchRates[r.name].src, searchRates[r.name].level)})` : ''}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        {lines.length > 0 && (
          <div className="overflow-x-auto rounded border border-[var(--border)]">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-2 py-1.5">Item</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5">Unit</th>
                <th className="px-2 py-1.5 text-right">Rate</th><th className="px-2 py-1.5 text-right">Amount</th><th className="px-2 py-1.5"></th>
              </tr></thead>
              <tbody>{lines.map((l, i) => (
                <tr key={i} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-2 py-1.5">
                    {l.stockItemName}
                    {l.availableStock != null && Number(l.quantity) > l.availableStock && <div className="text-[10px] text-[var(--bad)]">only {l.availableStock} in stock</div>}
                    {l.productStatus && l.productStatus.length > 0 && <div className="text-[10px] text-[var(--warn)]">{l.productStatus.join(', ')}</div>}
                    {!(Number(l.rate) > 0) && <div className="text-[10px] text-[var(--bad)]">{rateFixed ? 'no rate yet: the office will fill it' : 'no rate yet: set it before submitting'}</div>}
                  </td>
                  <td className="px-2 py-1.5 text-right"><input type="number" className="input w-20 py-1 text-right" value={l.quantity} onChange={(e) => updateLine(i, { quantity: e.target.value })} /></td>
                  <td className="px-2 py-1.5"><input className="input w-16 py-1" value={l.unit} onChange={(e) => updateLine(i, { unit: e.target.value })} /></td>
                  <td className="px-2 py-1.5 text-right"><input type="number" className={`input w-24 py-1 text-right ${Number(l.rate) > 0 ? '' : 'border-[var(--bad-line)] bg-[var(--bad-bg)]'}`} value={l.rate} readOnly={rateFixed && Number(l.rate) > 0 && !l.rateTyped} title={rateFixed && Number(l.rate) > 0 && !l.rateTyped ? 'The shop\'s own rate. Ask the accountant to change it.' : undefined} onChange={(e) => updateLine(i, { rate: e.target.value, rateTyped: true })} /></td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{Number(l.rate) > 0 ? inr(Number(l.amount)) : '—'}</td>
                  <td className="px-2 py-1.5 text-right"><button className="btn-ghost text-xs text-[var(--bad)]" onClick={() => removeLine(i)}>Remove</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {lines.length > 0 && <div className="text-right text-sm font-semibold">Total: {inr(totalAmount)}</div>}
        {afterThis && <div className={`text-right text-xs ${afterThis.over ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>{afterThis.text}. {afterThis.more}</div>}
      </div>

      {error && <div className="rounded-lg bg-[var(--bad-bg)] p-2 text-sm text-[var(--bad)]">{error}</div>}
      {exportMsg && <div className="rounded-lg bg-[var(--ok-bg)] p-2 text-sm text-[var(--ok)]">{exportMsg}</div>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-outline text-sm" disabled={saving} onClick={() => submit(false)}>{saving ? 'Saving…' : 'Save as draft'}</button>
        <button className="btn-primary text-sm" disabled={saving} onClick={() => submit(true)}>{saving ? 'Saving…' : 'Save & submit for approval'}</button>
        {canExpressExport && (
          <button className="btn-primary text-sm" disabled={saving} onClick={exportToTally} title="Creates + approves the order, validates it with the Avatar Sync bridge, shows the resolved voucher, and pushes an OPTIONAL Sales Order into Tally on your confirm.">
            {saving ? 'Working…' : '⚡ Save & export to Tally'}
          </button>
        )}
      </div>
    </div>
  );
}


interface OrderBucket { key: string; label: string; statuses: string[]; match?: (o: OrderRow) => boolean }
const TODAY_YMD = () => indiaDay(new Date());
const stockWord = (it: { available_stock: number | null; free_stock?: number; promised_stock?: number }) => (it.promised_stock ? `${it.free_stock} free (${it.available_stock} in stock, ${it.promised_stock} for other orders)` : `${it.available_stock} in stock`);
const ORDER_BUCKETS: OrderBucket[] = [
  { key: 'approve', label: 'Needs approval', statuses: [], match: (o) => worklistOf(o, TODAY_YMD()).includes('approve') },
  { key: 'hold', label: 'On hold', statuses: [], match: (o) => worklistOf(o, TODAY_YMD()).includes('hold') },
  { key: 'tally', label: 'Approved, not in Tally yet', statuses: [], match: (o) => worklistOf(o, TODAY_YMD()).includes('tally') },
  { key: 'today', label: 'Approved today', statuses: [], match: (o) => worklistOf(o, TODAY_YMD()).includes('today') },
  { key: 'all', label: 'All orders', statuses: [] },
];
const WORK_BUCKETS = ['approve', 'hold', 'tally'];
const ALL_SHOWS: { key: string; label: string; match: (o: OrderRow) => boolean }[] = [
  { key: 'open', label: 'Open and done', match: (o) => !['Cancelled', 'Rejected'].includes(o.status) },
  { key: 'to-check', label: 'To check (new, held, short)', match: (o) => (TO_CHECK_STATUSES as readonly string[]).includes(o.status) },
  { key: 'to-dispatch', label: 'Ready to dispatch', match: (o) => (READY_TO_DISPATCH_STATUSES as readonly string[]).includes(o.status) },
  { key: 'to-bill', label: 'In Tally, waiting for bill', match: (o) => (o as any).progress?.key === 'in_tally' },
  { key: 'to-send', label: 'Bill made, not sent yet', match: (o) => ['billed', 'packed', 'not_sent'].includes(String((o as any).progress?.key || '')) },
  { key: 'tally-failed', label: 'Tally refused', match: (o) => isTallyFailed(o) },
  { key: 'draft', label: 'Drafts', match: (o) => o.status === 'Draft' },
  { key: 'cancelled', label: 'Rejected and cancelled', match: (o) => ['Cancelled', 'Rejected'].includes(o.status) },
  { key: 'everything', label: 'Everything', match: () => true },
];
const TONE_STYLE: Record<string, React.CSSProperties> = {
  bad: { background: 'var(--bad-bg)', color: 'var(--bad)' }, warn: { background: 'var(--warn-bg)', color: 'var(--warn)' },
  ok: { background: 'var(--ok-bg)', color: 'var(--ok)' }, accent: { background: 'var(--accent-soft)', color: 'var(--accent-text)' },
  ink: { background: 'var(--surface-3)', color: 'var(--text-2)' },
};
function ageWord(ymd?: string | null): string {
  const d = String(ymd || '').replace(/-/g, '').slice(0, 8);
  if (!/^\d{8}$/.test(d)) return '';
  const t = TODAY_YMD();
  const days = Math.round((Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8)) - Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days old`;
  return fmtDate(ymd);
}

const clockWord = (iso?: string | null) => { const t = Date.parse(String(iso || '')); return Number.isFinite(t) ? new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : ''; };
function withoutOrderLink(params: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(params);
  for (const k of ['order', 'orderFirm', 'q', 'bucket']) p.delete(k);
  return p;
}

const SOURCE_LOOK: Record<string, { label: string; style: React.CSSProperties }> = {
  'Salesman app': { label: 'Salesman', style: { background: 'var(--accent-soft)', color: 'var(--accent-text)' } },
  'Retailer app': { label: 'Shop app', style: { background: 'var(--info-bg)', color: 'var(--info)' } },
  WhatsApp: { label: 'WhatsApp', style: { background: '#dcf8c6', color: '#1f7a3a' } },
  Office: { label: 'Office', style: { background: 'var(--surface-3)', color: 'var(--text-2)' } },
  Tally: { label: 'Typed in Tally', style: { background: 'var(--warn-bg)', color: 'var(--warn)' } },
};
const sourceWord = (k: string) => SOURCE_LOOK[k]?.label || k;
function SourceTag({ source }: { source?: string }) {
  const k = source || 'Office';
  const look = SOURCE_LOOK[k] || SOURCE_LOOK.Office;
  return <span className="rounded px-1.5 py-px" style={look.style}>{SOURCE_LOOK[k] ? look.label : k}</span>;
}

const RAIL = [{ at: 1, word: 'Approved' }, { at: 2, word: 'In Tally' }, { at: 3, word: 'Bill made' }, { at: 5, word: 'Sent' }];
function OrderRail({ step }: { step: number }) {
  const reached = RAIL.filter((r) => step >= r.at).length;
  const label = reached ? `Done: ${RAIL.slice(0, reached).map((r) => r.word).join(', ')}` : 'Not approved yet';
  return (
    <span className="flex items-center gap-[3px]" role="img" aria-label={label} title={label}>
      {RAIL.map((r, i) => (
        <span key={r.word} className="h-[5px] w-5 rounded-full sm:w-6" style={{ background: i < reached ? 'var(--ok)' : 'var(--border)' }} />
      ))}
    </span>
  );
}

function OrderCard({ o, on, who, canApprove, onOpen }: { o: OrderRow; on: boolean; who: string; canApprove: boolean; onOpen: () => void }) {
  const st = plainStatus(o as any);
  const next = nextStep(o as any, { canApprove });
  const warns = lineCheckWords((o as any).lineChecks as LineChecks | undefined);
  const held = isHeld(o as any) && o.hold;
  const dw = dispatchWord(o.dispatch);
  const lines = Number((o as any).lineChecks?.lines ?? (o as any).item_count) || 0;
  const closed = ['Rejected', 'Cancelled'].includes(o.status) || (o as any).readOnly;
  const step = Number((o as any).progress?.step) || 0;
  const waitWord = !next || next.startsWith('Wait');
  return (
    <button id={`ord-row-${o.id}`} onClick={onOpen} aria-current={on ? 'true' : undefined}
      className="block w-full rounded-[var(--r-md)] border px-3 py-2.5 text-left transition-colors hover:border-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      style={on ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', boxShadow: 'inset 4px 0 0 var(--accent)' } : { borderColor: 'var(--border-soft)', background: 'var(--surface)' }}>
      <span className="flex items-baseline gap-2">
        <b className="min-w-0 flex-1 break-words text-[length:var(--t-md)] font-semibold" style={{ color: on ? 'var(--accent-text)' : 'var(--text)' }} title={o.retailer_ledger_name}>{o.retailer_ledger_name}</b>
        <b className="shrink-0 text-[length:var(--t-md)] font-bold tabular-nums" style={{ color: 'var(--text)', fontFamily: 'var(--f-display)' }}>{inr(inPlay(o))}</b>
      </span>
      {o.approved_value != null && <span className="block text-right text-[11px]" style={{ color: 'var(--text-4)' }}>of {inr(o.total_amount)} ordered</span>}
      <span className="mt-0.5 block break-words text-[length:var(--t-xs)]" style={{ color: 'var(--text-3)' }}>
        {o.order_number}{lines ? ` · ${lines} item${lines === 1 ? '' : 's'}` : ''} · {ageWord(o.order_date) || fmtDate(o.order_date)} · {who}
      </span>
      <span className="mt-1.5 flex flex-wrap items-center gap-1 text-[10.5px] font-semibold">
        <SourceTag source={(o as any).source} />
        {!(o as any).readOnly && <span className="rounded px-1.5 py-px" style={TONE_STYLE[st.tone]}>{st.text}</span>}
        {dw && <span className="rounded px-1.5 py-px" style={TONE_STYLE[dw.tone === 'red' ? 'bad' : dw.tone === 'amber' ? 'warn' : 'ink']}>{dw.text}</span>}
        {(o as any).twin && <span className="rounded px-1.5 py-px" style={TONE_STYLE.bad}>Same as {(o as any).twin.orderNumber}</span>}
        {warns.map((w) => <span key={w} className="rounded px-1.5 py-px" style={/no product|no rate/.test(w) ? TONE_STYLE.bad : TONE_STYLE.warn}>{w}</span>)}
      </span>
      {held && <span className="mt-1 block truncate text-[length:var(--t-xs)] font-semibold" style={{ color: 'var(--bad)' }} title={o.hold!.reason}>Hold: {o.hold!.reason || 'no reason given'}</span>}
      {(!closed || next) && (
        <span className="mt-2 flex items-center justify-between gap-2">
          {!closed ? <OrderRail step={step} /> : <span />}
          {next && (waitWord
            ? <span className="text-[length:var(--t-xs)] font-semibold" style={{ color: 'var(--text-3)' }}>{next}</span>
            : <span className="rounded-full px-2.5 py-0.5 text-[length:var(--t-xs)] font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent, #fff)' }}>{next} ›</span>)}
        </span>
      )}
    </button>
  );
}

function WorkbenchSkeleton() {
  const block = (cls: string) => <div className={`rounded-[var(--r-lg)] motion-safe:animate-pulse ${cls}`} style={{ background: 'var(--surface-3)' }} />;
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading orders">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <React.Fragment key={i}>{block('h-[92px]')}</React.Fragment>)}</div>
      {block('h-10')}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <React.Fragment key={i}>{block('h-[104px]')}</React.Fragment>)}</div>
        {block('hidden h-[420px] lg:block')}
      </div>
    </div>
  );
}

function OrdersWorkbench({ firm, onChanged }: { firm: string; onChanged: () => void }) {
  const [linkParams, setLinkParams] = useSearchParams();
  const { key: linkKey } = useLocation();
  const linkedId = Number(linkParams.get('order')) || 0;
  const linkedShow = linkParams.get('bucket') === 'cancelled' ? 'cancelled' : 'everything';
  const linkedQueue = ['approve', 'hold', 'tally', 'today'].includes(linkParams.get('queue') || '') ? linkParams.get('queue') as string : '';
  const [bucket, setBucket] = useState<string>(linkedId ? 'all' : linkedQueue || 'approve');
  const [show, setShow] = useState<string>(linkedId ? linkedShow : 'open');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listCap, setListCap] = useState(200);
  const [sheet, setSheet] = useState(false);
  const canApprove = can(useAuth().permissions, 'approveOrders');
  const picked = useRef(!!linkedId || !!linkedQueue);
  const [search, setSearch] = useState(linkedId ? (linkParams.get('q') || '') : '');
  const [salesman, setSalesman] = useState<string>('');
  const [selected, setSelected] = useState<{ id: number | string; firm: string; tallyKey?: string | null } | null>(linkedId ? { id: linkedId, firm: linkParams.get('orderFirm') || firm } : null);
  const [from, setFrom] = useState<string>('');
  const [datePreset, setDatePreset] = useState<OrderDatePreset>(linkedId ? 'all' : 'last30');
  const [customDates, setCustomDates] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const dateBounds = orderDateBounds(datePreset, customDates);
  const { data: waitingDrafts, reload: reloadWaiting } = useAsync(() => orderDraftsRepo.list({ sourceChannel: 'whatsapp', firm: firm === '__combined__' ? undefined : firm }).then((r) => r.rows.filter((d) => d.status !== 'submitted' && d.status !== 'cancelled')).catch(() => [] as OrderDraft[]), [firm]);
  const waiting = waitingDrafts?.length || 0;
  const WA = '__whatsapp__';
  const onWa = bucket === WA;
  const [waPick, setWaPick] = useState<number | null>(null);
  const waRows = (waitingDrafts || []).filter((d) => inOrderDates(d.created_at, dateBounds)).filter((d) => !search || String(d.retailer_ledger_name || '').toLowerCase().includes(search.toLowerCase()) || String(d.raw_input || '').toLowerCase().includes(search.toLowerCase()));
  const waShown = waRows.find((d) => d.id === waPick) || waRows[0] || null;
  const waTotal = (d: OrderDraft) => d.lines.filter((l) => !l.removed).reduce((a, l) => a + (l.resolvedPrice || 0) * (l.normalizedQty || 0), 0);
  const asked = useDebouncedValue(search); 
  const { data, loading, error, reload } = useAsync(() => orderManagementRepo.list({ firm, search: asked || undefined, withTally: true }), [firm, asked]);
  const setAppFirm = useApp((st) => st.setFirm);

  const active = ORDER_BUCKETS.find((b) => b.key === bucket) || ORDER_BUCKETS[0];
  const everyDate = data?.rows || [];
  const all = everyDate.filter((o: any) => inOrderDates(o.order_date, dateBounds));
  const showRule = ALL_SHOWS.find((x) => x.key === show) || ALL_SHOWS[0];
  const inBucket = (b: OrderBucket) => (b.key === 'all' ? all.filter(showRule.match) : everyDate.filter((o: OrderRow) => !!b.match?.(o)));
  const countFor = (b: OrderBucket) => inBucket(b).length;
  const searching = !!search.trim();
  const inQueue = (searching ? everyDate : inBucket(active)).filter((o: any) => !from || (o.source || 'Office') === from);
  useEffect(() => {
    if (picked.current || !data) return;
    picked.current = true;
    const first = WORK_BUCKETS.find((k) => countFor(ORDER_BUCKETS.find((b) => b.key === k)!) > 0);
    setBucket(first || (waiting ? WA : 'all'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const pickBucket = (k: string) => { picked.current = true; setBucket(k); };
  const filtersOn = (from ? 1 : 0) + (salesman ? 1 : 0) + (bucket === 'all' && datePreset !== 'last30' ? 1 : 0);
  const who = (o: any) => { const n = String(o.salesmanLabel || o.salesman || '').trim(); return !n || /^\(?\s*(no salesman|unassigned|ungrouped|none)\s*\)?$/i.test(n) ? 'No salesman' : n; };
  const bySalesman = new Map<string, number>();
  for (const o of inQueue) bySalesman.set(who(o), (bySalesman.get(who(o)) || 0) + 1);
  const salesmen = [...bySalesman.entries()].sort((a, b) => b[1] - a[1]);
  const rows = salesman ? inQueue.filter((o: OrderRow) => who(o) === salesman) : inQueue;

  const [stay, setStay] = useState<number | string | null>(linkedId || null);
  const selectedInView = selected && (rows.some((o: OrderRow) => o.id === selected.id) || stay === selected.id);
  const pick = (o: any) => ({ id: o.id as number | string, firm: o.firm as string, tallyKey: o.readOnly ? (o.tally_key as string | null) : undefined });
  const shown = selectedInView ? selected : (rows[0] ? pick(rows[0]) : null);

  const unsaved = useRef('');
  const { askConfirm, dialog: leaveDialog } = useOrderDialogs();
  const mayLeave = async () => !unsaved.current || askConfirm({
    title: 'Leave this order without saving?', body: `Typed here and not saved: ${unsaved.current}.`,
    confirmText: 'Leave without saving', cancelText: 'Stay on this order', tone: 'warn',
  });
  const openOrder = async (next: NonNullable<typeof selected>) => {
    if (shown && next.id === shown.id) { setSheet(true); return; }
    if (!(await mayLeave())) return;
    unsaved.current = '';
    setSelected(next);
    setSheet(true);
    if (linkedId && linkedId !== next.id) setLinkParams(withoutOrderLink, { replace: true });
  };
  const seenLink = useRef(linkKey);
  useEffect(() => {
    if (seenLink.current === linkKey) return;
    seenLink.current = linkKey;
    if (!linkedId) return;
    void (async () => {
      if (shown?.id !== linkedId && !(await mayLeave())) { setLinkParams(withoutOrderLink, { replace: true }); return; }
      if (shown?.id !== linkedId) unsaved.current = '';
      picked.current = true; setBucket('all'); setShow(linkedShow); setSearch(linkParams.get('q') || ''); setSalesman(''); setFrom(''); setDatePreset('all');
      setSelected({ id: linkedId, firm: linkParams.get('orderFirm') || firm }); setStay(linkedId);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"]'))) return;
      if (onWa || !rows.length) return;
      const at = shown ? rows.findIndex((o: any) => o.id === shown.id) : -1;
      const next = rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (!next || (shown && next.id === shown.id)) return;
      e.preventDefault();
      void openOrder(pick(next));
      document.getElementById(`ord-row-${next.id}`)?.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (loading && !data) return <WorkbenchSkeleton />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const chip = (on: boolean): React.CSSProperties => (on ? { background: 'var(--accent)', color: 'var(--on-accent, #fff)', borderColor: 'var(--accent)' } : { borderColor: 'var(--border)', color: 'var(--text-2)' });
  const sumOf = (list: any[]) => list.reduce((a, o) => a + inPlay(o), 0);
  const bucketOf = (k: string) => ORDER_BUCKETS.find((b) => b.key === k) || ORDER_BUCKETS[0];
  const STATION_SHOWS = ['to-bill', 'to-send'];
  const showList = (k: string) => all.filter((ALL_SHOWS.find((x) => x.key === k) || ALL_SHOWS[0]).match);
  const goBucket = (k: string) => { pickBucket(k); if (k === 'all' && STATION_SHOWS.includes(show)) setShow('open'); if (searching) setSearch(''); };
  const goShow = (k: string) => { pickBucket('all'); setShow(k); if (searching) setSearch(''); };
  const dateWord = datePreset === 'custom' ? 'picked dates' : (ORDER_DATE_PRESETS.find((p) => p.key === datePreset)?.label || '').toLowerCase();
  const approveList = inBucket(bucketOf('approve'));
  const tallyList = inBucket(bucketOf('tally'));
  const refused = tallyList.filter((o: OrderRow) => isTallyFailed(o)).length;
  const inLine = tallyList.filter((o: OrderRow) => o.tally_export_status === 'Queued').length;
  const notSent = tallyList.length - refused - inLine;
  const tallyOff = data?.tallyOff || null;
  const tallyWord = [refused ? `${refused} refused by Tally` : '', notSent ? `${notSent} not sent yet` : '', inLine ? `${inLine} ${tallyOff ? 'waiting, office PC is off' : 'sending now'}` : ''].filter(Boolean).join(' · ') || 'nothing waiting to go in';
  const billList = showList('to-bill');
  const sendList = showList('to-send');
  const stations = [
    { key: 'approve', label: 'Check and approve', n: approveList.length, sub: approveList.length ? `${inr(sumOf(approveList))} waiting` : 'nothing waiting', color: 'var(--accent-text)', on: !searching && bucket === 'approve', go: () => goBucket('approve') },
    { key: 'tally', label: 'Into Tally', n: tallyList.length, sub: tallyWord, color: refused ? 'var(--bad)' : 'var(--warn)', on: !searching && bucket === 'tally', go: () => goBucket('tally') },
    { key: 'to-bill', label: 'Make the bill', n: billList.length, sub: `in Tally, no bill yet · ${dateWord}`, color: 'var(--warn)', on: !searching && bucket === 'all' && show === 'to-bill', go: () => goShow('to-bill') },
    { key: 'to-send', label: 'Send it out', n: sendList.length, sub: `bill made, not sent · ${dateWord}`, color: 'var(--info)', on: !searching && bucket === 'all' && show === 'to-send', go: () => goShow('to-send') },
  ];
  const sideQueues = [
    { key: 'hold', label: 'On hold', n: countFor(bucketOf('hold')) as number | null, urgent: true },
    ...(waiting > 0 ? [{ key: WA, label: 'WhatsApp to confirm', n: waiting as number | null, urgent: true }] : []),
    { key: 'today', label: 'Approved today', n: countFor(bucketOf('today')) as number | null, urgent: false },
    { key: 'all', label: 'All orders', n: null as number | null, urgent: false },
  ];
  const sideOn = (k: string) => !searching && bucket === k && !(k === 'all' && STATION_SHOWS.includes(show));
  const station = stations.find((s) => s.on);
  const viewTitle = searching ? `Found for “${search.trim()}”` : onWa ? 'WhatsApp orders to confirm' : station ? station.label
    : bucket === 'all' ? `All orders · ${showRule.label.toLowerCase()}` : active.label;
  const clearFilters = () => { setFrom(''); setSalesman(''); setDatePreset('last30'); };
  const activeFilters = [
    from ? { key: 'from', text: `From: ${sourceWord(from)}`, clear: () => setFrom('') } : null,
    salesman ? { key: 'who', text: `Salesman: ${salesman}`, clear: () => setSalesman('') } : null,
    bucket === 'all' && datePreset !== 'last30' ? { key: 'dates', text: `Dates: ${datePreset === 'custom' ? 'picked' : ORDER_DATE_PRESETS.find((p) => p.key === datePreset)?.label}`, clear: () => setDatePreset('last30') } : null,
  ].filter(Boolean) as { key: string; text: string; clear: () => void }[];
  const emptyWord = searching ? `No order matches “${search.trim()}”. Check the spelling, or type the order number.`
    : bucket === 'approve' ? 'Nothing to approve. New orders from salesmen, the shop app and WhatsApp land here.'
    : bucket === 'tally' ? 'No approved order is waiting to go into Tally.'
    : bucket === 'hold' ? 'No order is on payment hold.'
    : bucket === 'today' ? 'Nothing approved yet today.'
    : show === 'to-bill' ? `No order is waiting for its bill (${dateWord}).`
    : show === 'to-send' ? `Every billed order has gone out (${dateWord}).`
    : `No orders here for ${dateWord}. Change the dates under Filters.`;
  const closeSheet = () => setSheet(false);
  return (
    <div className="space-y-3">
      { }
      {(data?.shopOrdersElsewhere || []).map((x) => (
        <p key={x.firm} role="status" className="text-[length:var(--t-sm)]" style={{ color: 'var(--warn)' }}>
          {x.waiting} shop app order{x.waiting === 1 ? '' : 's'} waiting in {x.firm}. <button className="font-semibold underline" onClick={() => setAppFirm(x.firm)}>Open {x.firm}</button>
        </p>
      ))}
      { }
      {tallyOff && inLine > 0 && (
        <p role="status" className="rounded-[var(--r-md)] border px-3 py-2 text-[length:var(--t-sm)]" style={{ borderColor: 'var(--warn)', background: 'var(--warn-bg)', color: 'var(--warn)' }}>
          The office PC or Tally is off. {inLine} approved order{inLine === 1 ? ' waits' : 's wait'} and will go by {inLine === 1 ? 'itself' : 'themselves'} when it is back.{clockWord(tallyOff.last) && ` Last try ${clockWord(tallyOff.last)}.`}
        </p>
      )}
      <nav aria-label="Where the orders are" className="space-y-2">
        <ol className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 lg:grid lg:grid-cols-4 lg:gap-5 lg:overflow-visible lg:pb-0">
          {stations.map((s, i) => (
            <li key={s.key} className="relative min-w-[158px] flex-1 snap-start lg:min-w-0">
              <button onClick={s.go} aria-pressed={s.on}
                className="flex h-full w-full flex-col rounded-[var(--r-lg)] border px-3.5 py-3 text-left transition-colors hover:border-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                style={s.on ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', boxShadow: 'var(--sh-1)' } : { borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
                <span className="flex items-center gap-2 text-[length:var(--t-sm)] font-semibold" style={{ color: s.on ? 'var(--accent-text)' : 'var(--text-2)' }}>
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold" style={s.on ? { background: 'var(--accent)', color: 'var(--on-accent, #fff)' } : { background: 'var(--surface-3)', color: 'var(--text-3)' }}>{i + 1}</span>
                  {s.label}
                </span>
                <span className="mt-2 text-[length:var(--t-3xl)] font-bold leading-none tabular-nums" style={{ fontFamily: 'var(--f-display)', color: s.n ? s.color : 'var(--text-4)' }}>{s.n}</span>
                <span className="mt-1.5 break-words text-[length:var(--t-xs)]" style={{ color: 'var(--text-4)' }}>{s.sub}</span>
              </button>
              {i < stations.length - 1 && (
                <span aria-hidden className="absolute -right-5 top-1/2 z-10 hidden h-6 w-6 -translate-y-1/2 place-items-center rounded-full border lg:grid" style={{ background: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text-4)' }}>
                  <IconChevron width={14} height={14} />
                </span>
              )}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-1.5">
          {sideQueues.map((q) => {
            const on = sideOn(q.key);
            const loud = q.urgent && !!q.n;
            return (
              <button key={q.key} onClick={() => goBucket(q.key)} aria-pressed={on}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-[var(--r-pill)] border px-3 py-1.5 text-[length:var(--t-sm)] font-semibold transition-colors"
                style={on ? { borderColor: 'var(--accent)', background: 'var(--accent)', color: 'var(--on-accent, #fff)' } : loud ? { borderColor: 'var(--bad)', background: 'var(--bad-bg)', color: 'var(--bad)' } : { borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text-2)' }}>
                {q.label}
                {q.n != null && <span className="min-w-[1.25rem] rounded-full px-1.5 text-center text-[11px] tabular-nums" style={on ? { background: 'rgba(255,255,255,.25)' } : loud ? { background: 'var(--bad)', color: '#fff' } : { background: 'var(--surface-3)', color: 'var(--text-3)' }}>{q.n}</span>}
              </button>
            );
          })}
        </div>
      </nav>

      { }
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex min-w-[220px] flex-[2_1_260px] items-center">
          <IconSearch className="pointer-events-none absolute left-3" width={16} height={16} style={{ color: 'var(--text-4)' }} />
          <input className="w-full rounded-[var(--r-md)] border py-2 pl-9 pr-3 text-[length:var(--t-sm)] outline-none focus:border-[var(--accent)]" type="search"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Find a shop or order number"
            placeholder="Find a shop or order number (every date)" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {bucket === 'all' && !searching && !onWa && (
          <label className="flex items-center gap-1.5 text-[length:var(--t-sm)]">
            <span style={{ color: 'var(--text-4)' }}>Show</span>
            <select className="rounded-[var(--r-md)] border px-2 py-2" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} value={show} onChange={(e) => setShow(e.target.value)}>
              {ALL_SHOWS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </label>
        )}
        {bucket === 'all' && !searching && !onWa && (
          <button onClick={() => setFiltersOpen(true)} className="rounded-[var(--r-md)] border px-3 py-2 text-[length:var(--t-sm)]" style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text-2)' }}>
            Dates: <b>{datePreset === 'custom' ? 'picked' : ORDER_DATE_PRESETS.find((p) => p.key === datePreset)?.label}</b>
          </button>
        )}
        <button onClick={() => setFiltersOpen((v) => !v)} className="rounded-[var(--r-md)] border px-3 py-2 text-[length:var(--t-sm)] font-semibold" aria-expanded={filtersOpen}
          style={filtersOpen || filtersOn ? { borderColor: 'var(--accent)', color: 'var(--accent-text)', background: 'var(--accent-soft)' } : { borderColor: 'var(--border)', color: 'var(--text-2)', background: 'var(--surface)' }}>
          Filters{filtersOn ? ` (${filtersOn})` : ''} {filtersOpen ? '▴' : '▾'}
        </button>
      </div>
      {(searching || (!filtersOpen && activeFilters.length > 0)) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
          {searching && <span>Searching every list and date for “{search.trim()}”. <button className="font-semibold underline" onClick={() => setSearch('')}>Clear search</button></span>}
          {!filtersOpen && activeFilters.map((f) => (
            <span key={f.key} className="inline-flex items-center gap-1 rounded-full border py-0.5 pl-2.5 pr-1" style={{ borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
              {f.text}
              <button onClick={f.clear} aria-label={`Remove ${f.text}`} className="grid h-5 w-5 place-items-center rounded-full hover:bg-[var(--surface)]"><IconClose width={12} height={12} /></button>
            </span>
          ))}
          {!filtersOpen && activeFilters.length > 1 && <button className="underline" onClick={clearFilters}>Clear all</button>}
        </div>
      )}
      {filtersOpen && (
        <div className="space-y-2.5 rounded-[var(--r-lg)] border p-3 text-[length:var(--t-sm)]" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-24 shrink-0 font-semibold" style={{ color: 'var(--text-3)' }}>Dates</span>
            {ORDER_DATE_PRESETS.map((p) => (
              <button key={p.key} onClick={() => { setDatePreset(p.key); pickBucket('all'); }} className="rounded-full border px-2.5 py-1" style={chip(datePreset === p.key)}>{p.label}</button>
            ))}
            <button onClick={() => { setDatePreset('custom'); pickBucket('all'); }} className="rounded-full border px-2.5 py-1" style={chip(datePreset === 'custom')}>Pick dates</button>
            {datePreset === 'custom' && <>
              <input type="date" className="rounded-[var(--r-md)] border px-2 py-1" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }} value={customDates.from} onChange={(e) => setCustomDates((c) => ({ ...c, from: e.target.value }))} aria-label="From date" />
              <span style={{ color: 'var(--text-4)' }}>to</span>
              <input type="date" className="rounded-[var(--r-md)] border px-2 py-1" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }} value={customDates.to} onChange={(e) => setCustomDates((c) => ({ ...c, to: e.target.value }))} aria-label="To date" />
            </>}
            <span className="w-full text-[length:var(--t-xs)] sm:w-auto" style={{ color: 'var(--text-4)' }}>Dates narrow All orders, Make the bill and Send it out; the other lists show every date.</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-24 shrink-0 font-semibold" style={{ color: 'var(--text-3)' }}>Came from</span>
            {['', 'Salesman app', 'WhatsApp', 'Retailer app', 'Office', 'Tally'].map((k) => {
              const n = k === 'Tally' ? all.filter((o: any) => o.source === 'Tally').length : k ? inBucket(active).filter((o: any) => (o.source || 'Office') === k).length : inBucket(active).length;
              if (k === 'Tally' && !n) return null;
              return (
                <button key={k || 'all'} onClick={() => { setFrom(k); if (k === 'Tally') { pickBucket('all'); setShow('everything'); } }} className="rounded-full border px-2.5 py-1" style={chip(from === k)}>
                  {k ? sourceWord(k) : 'Everywhere'} <span className="tabular-nums opacity-70">{n}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-24 shrink-0 font-semibold" style={{ color: 'var(--text-3)' }}>Salesman</span>
            {[['', inQueue.length] as [string, number], ...salesmen].map(([name, n]) => (
              <button key={name || 'all'} onClick={() => setSalesman(name)} className="rounded-full border px-2.5 py-1" style={chip(salesman === name)}>
                {name || 'All salesmen'} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: 'var(--border-soft)' }}>
            {filtersOn > 0 ? <button className="underline" style={{ color: 'var(--text-3)' }} onClick={clearFilters}>Clear filters</button> : <span />}
            <button className="btn-outline px-3 py-1 text-[length:var(--t-sm)]" onClick={() => setFiltersOpen(false)}>Done</button>
          </div>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start">
        <section aria-label={viewTitle} className="overflow-hidden rounded-[var(--r-lg)] border lg:sticky lg:top-2" style={{ borderColor: 'var(--border)', background: 'var(--surface-2, var(--surface))', boxShadow: 'var(--sh-1)' }}>
          <header className="flex items-baseline justify-between gap-2 border-b px-3 py-2.5" style={{ borderColor: 'var(--border-soft)', background: 'var(--surface)' }}>
            <h2 className="min-w-0 break-words text-[length:var(--t-md)] font-semibold" style={{ color: 'var(--text)' }}>{viewTitle}</h2>
            <span className="shrink-0 text-[length:var(--t-xs)] tabular-nums" style={{ color: 'var(--text-3)' }}>
              {onWa ? `${waRows.length} to confirm` : <>{rows.length} order{rows.length === 1 ? '' : 's'} · <b style={{ color: 'var(--text-2)' }}>{inr(sumOf(rows))}</b></>}
            </span>
          </header>
          <div className="max-h-[70vh] space-y-2 overflow-y-auto p-2 lg:max-h-[calc(100vh-15rem)]">
            {onWa ? <>
              {waRows.length === 0 && <p className="px-4 py-10 text-center text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>No WhatsApp orders are waiting. When a shop finishes an order on WhatsApp it appears here for you to check.</p>}
              {waRows.map((d) => {
                const on = waShown?.id === d.id;
                const n = d.lines.filter((l) => !l.removed).length;
                return (
                  <button key={d.id} onClick={() => { setWaPick(d.id); setSheet(true); }}
                    className="block w-full rounded-[var(--r-md)] border px-3 py-2.5 text-left transition-colors hover:border-[var(--accent)]"
                    style={on ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', boxShadow: 'inset 4px 0 0 var(--accent)' } : { borderColor: 'var(--border-soft)', background: 'var(--surface)' }}>
                    <span className="flex items-baseline gap-2">
                      <b className="min-w-0 flex-1 break-words text-[length:var(--t-md)] font-semibold" style={{ color: on ? 'var(--accent-text)' : 'var(--text)' }}>{d.retailer_ledger_name || '(shop not linked yet)'}</b>
                      <b className="shrink-0 text-[length:var(--t-md)] font-bold tabular-nums" style={{ color: 'var(--text)', fontFamily: 'var(--f-display)' }}>{inr(waTotal(d))}</b>
                    </span>
                    <span className="mt-0.5 block truncate text-[length:var(--t-xs)]" style={{ color: 'var(--text-3)' }}>{n} line{n === 1 ? '' : 's'} · {fmtDate(d.created_at)}{d.salesman ? ` · ${d.salesman}` : ''}</span>
                    <span className="mt-2 flex items-center justify-between gap-2 text-[10.5px] font-semibold">
                      <SourceTag source="WhatsApp" />
                      <span className="rounded-full px-2.5 py-0.5 text-[length:var(--t-xs)] font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent, #fff)' }}>Confirm ›</span>
                    </span>
                  </button>
                );
              })}
            </> : <>
              {rows.length === 0 && (
                <div className="px-4 py-10 text-center text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
                  <p>{emptyWord}</p>
                  {activeFilters.length > 0 && <button className="mt-2 font-semibold underline" style={{ color: 'var(--accent-text)' }} onClick={clearFilters}>Clear filters</button>}
                </div>
              )}
              {rows.slice(0, listCap).map((o: OrderRow) => (
                <OrderCard key={o.id} o={o} on={shown?.id === o.id} who={who(o)} canApprove={canApprove} onOpen={() => void openOrder(pick(o))} />
              ))}
              {rows.length > listCap && <button className="block w-full rounded-[var(--r-md)] border px-3 py-2 text-center text-[length:var(--t-sm)] font-semibold" style={{ borderColor: 'var(--border)', color: 'var(--accent-text)', background: 'var(--surface)' }} onClick={() => setListCap((n) => n + 200)}>Show {Math.min(200, rows.length - listCap)} more of {rows.length - listCap}</button>}
            </>}
          </div>
          <footer className="border-t px-3 py-2 text-[length:var(--t-tiny)]" style={{ borderColor: 'var(--border-soft)', color: 'var(--text-4)', background: 'var(--surface)' }}>
            {onWa ? <>{waRows.length} WhatsApp order{waRows.length === 1 ? '' : 's'} to confirm</> : <>{rows.length} order{rows.length === 1 ? '' : 's'} {searching ? 'found' : bucket === 'all' ? `on ${dateWord}` : 'here'}{salesman ? ` · ${salesman}` : ''}{from ? ` · ${sourceWord(from)}` : ''} · ↑ ↓ keys move through the list</>}
            {data?.tally?.error ? <> · Tally orders not shown: {data.tally.error}</> : data?.tally?.count ? <> · {data.tally.count} typed in Tally (orders since {fmtDate(data.tally.from)}, waiting optional bills){data.tally.truncated ? ', newest only' : ''}</> : null}
          </footer>
        </section>

        { }
        <div className={`min-w-0 ${sheet ? 'fixed inset-0 z-[65] overflow-y-auto bg-[var(--bg)] p-3' : 'hidden'} lg:static lg:z-auto lg:block lg:overflow-visible lg:rounded-[var(--r-lg)] lg:border lg:bg-[var(--surface)] lg:p-3`}
          style={{ borderColor: 'var(--border)', boxShadow: 'var(--sh-1)' }}>

          <div className="sticky top-0 z-30 -mx-3 -mt-3 mb-3 flex items-center gap-2 border-b px-3 py-2 lg:hidden" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
            <button onClick={closeSheet} className="btn-outline px-3 py-1.5 text-[length:var(--t-sm)] font-semibold">‹ Back to list</button>
            <span className="min-w-0 break-words text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>{viewTitle}</span>
          </div>
          {onWa
            ? (waShown ? <WhatsAppOrderReview key={waShown.id} draft={waShown} onChanged={() => { reloadWaiting(); reload(); onChanged(); }} />
              : <p className="py-16 text-center text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>No WhatsApp orders are waiting. When a shop finishes an order on WhatsApp it appears here for you to check.</p>)
            : shown && shown.tallyKey !== undefined
            ? <TallyOrderPane key={String(shown.id)} tallyKey={shown.tallyKey || ''} firm={shown.firm} />
            : shown && typeof shown.id === 'number'
            ? <OrderDetailDrawer key={shown.id} orderId={shown.id} orderFirm={shown.firm} mode="inline" onClose={() => setSelected(null)} onChanged={() => { setSelected(shown); setStay(shown.id); reload(); onChanged(); }}
                onUnsaved={(what) => { unsaved.current = what; if (what) { setSelected(shown); setStay(shown.id); } }} />
            : <div className="py-16 text-center" style={{ color: 'var(--text-4)' }}>
                <p className="text-[length:var(--t-md)] font-semibold" style={{ color: 'var(--text-3)' }}>Pick an order on the left</p>
                <p className="mt-1 text-[length:var(--t-sm)]">Its lines, the shop's payments and the next step open here.</p>
              </div>}
        </div>
      </div>
      {leaveDialog}
    </div>
  );
}

function TallyOrderPane({ tallyKey, firm }: { tallyKey: string; firm: string }) {
  const { data, loading, error, reload } = useAsync(() => orderManagementRepo.tallyOrder(tallyKey, firm), [tallyKey, firm]);
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data?.ok || !data.order) return <p className="py-16 text-center text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>{data?.error || 'This Tally order could not be read.'}</p>;
  const o = data.order;
  const items = data.items || [];
  const day = o.date; 
  return (
    <div className="space-y-3">
      <div>
        <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--warn-bg, #fdf1dc)', color: 'var(--warn, #9a5b00)' }}>Tally</span>
        <h3 className="mt-1 text-[length:var(--t-lg)] font-semibold" style={{ color: 'var(--text)' }}>{o.party}</h3>
        <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
          {o.kind === 'optional' ? `Optional bill (${o.type})` : 'Sales order'} {o.number} · {fmtDate(day)} · {o.salesman || 'No salesman'} · {o.firm}
        </p>
        <p className="mt-1 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>
          {o.appSourceOrder ? `Sent to Tally from the Avatar app (${o.appSourceOrder}). ` : 'Typed in Tally. '}Read only here: change it in Tally{o.kind === 'optional' ? '; it goes to the dispatcher once it is made a regular bill' : ''}.
        </p>
      </div>
      <div className="overflow-x-auto rounded-[var(--r-md)] border" style={{ borderColor: 'var(--border-soft)' }}>
        <table className="w-full text-[length:var(--t-sm)]">
          <thead><tr style={{ color: 'var(--text-4)' }}><th className="px-2 py-1.5 text-left font-medium">Item</th><th className="px-2 py-1.5 text-right font-medium">Qty</th><th className="px-2 py-1.5 text-right font-medium">Rate</th><th className="px-2 py-1.5 text-right font-medium">Amount</th></tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i} className="border-t" style={{ borderColor: 'var(--border-soft)' }}>
                <td className="px-2 py-1.5">{it.item}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{it.qty} {it.unit}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{inrExact(it.rate)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{inr(it.amount)}</td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={4} className="px-2 py-3 text-center" style={{ color: 'var(--text-4)' }}>No lines synced for this order.</td></tr>}
          </tbody>
          <tfoot><tr className="border-t font-semibold" style={{ borderColor: 'var(--border)' }}><td className="px-2 py-1.5" colSpan={3}>Total</td><td className="px-2 py-1.5 text-right tabular-nums">{inr(o.amount)}</td></tr></tfoot>
        </table>
      </div>
      {o.narration && <p className="text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>Narration: {o.narration}</p>}
    </div>
  );
}

const ITEM_EDITABLE_STATUSES = ['Draft', 'Submitted', 'Payment Hold', 'Shortage Pending'];
const AFTER_APPROVAL_STATUSES = ['Approved', 'Partially Approved'];
const askUnit = (it: { billed_unit?: string; rate: number }) => !!it.billed_unit && !(Number(it.rate) > 0);
function itemsEditable(order: OrderRow): boolean {
  if (order.tally_export_status === 'Exported') return false;
  return ITEM_EDITABLE_STATUSES.includes(order.status) || AFTER_APPROVAL_STATUSES.includes(order.status);
}
const qtyLockedAfterApproval = (order: OrderRow) => AFTER_APPROVAL_STATUSES.includes(order.status) && !['Queued', 'Failed'].includes(String(order.tally_export_status || ''));

function OrderDetailDrawer({ orderId, orderFirm, onClose, onChanged, onUnsaved, mode = 'modal' }: { orderId: number; orderFirm: string; onClose: () => void; onChanged: () => void; onUnsaved?: (what: string) => void; mode?: 'modal' | 'inline' }) {
  const { permissions } = useAuth();
  const { data: loaded, loading, error, reload } = useAsync(() => orderManagementRepo.detail(orderId, orderFirm), [orderId, orderFirm]);
  const [data, setData] = useState<typeof loaded>(null);
  useEffect(() => { if (loaded) setData(loaded); }, [loaded]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<Record<number, string>>({});
  const [partialQty, setPartialQty] = useState<Record<number, string>>({});
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [editQty, setEditQty] = useState('');
  const [editRate, setEditRate] = useState('');
  const [why, setWhy] = useState<null | 'stock' | 'payment' | 'rates'>(null);
  const [noteText, setNoteText] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const unsavedText = [
    data?.order?.status === 'Submitted' && (data.items || []).some((it) => partialQty[it.id] != null && Number(partialQty[it.id]) !== Number(it.ordered_qty)) && 'changed quantities to approve',
    (data?.items || []).some((it) => it.id === editingItemId && (Number(editQty) !== Number(it.ordered_qty) || Number(editRate) !== Number(it.rate))) && 'an item being edited',
    noteText.trim() && 'a note',
  ].filter(Boolean).join(', ');
  useEffect(() => { onUnsaved?.(unsavedText); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unsavedText]);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const el = gridRef.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= 1240));
    ro.observe(el); return () => ro.disconnect();
  });
  const { askReason, askConfirm, dialog } = useOrderDialogs();
  const [flash, setFlash] = useState<Flash | null>(null);
  const addNote = async (id: number, firm: string) => {
    if (!noteText.trim()) return;
    setNoteBusy(true);
    try { const r: any = await orderManagementRepo.addNote(id, firm, noteText.trim()); if (r && r.ok === false) { setFlash({ tone: 'bad', text: r.error || 'Note not saved' }); return; } setNoteText(''); reload(); }
    catch (e: any) { setFlash({ tone: 'bad', text: String(e.message || e) }); }
    finally { setNoteBusy(false); }
  };
  const goToLine = (id: number) => { const el = document.getElementById(`ord-line-${id}`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('ring-2', 'ring-[var(--accent)]'); setTimeout(() => el.classList.remove('ring-2', 'ring-[var(--accent)]'), 1800); } };
  const canApprove = can(permissions, 'approveOrders');
  const canEditItems = can(permissions, 'createOrders');
  const whoWhat = () => { const o = data?.order; return o ? `${o.retailer_ledger_name} · ${inr(o.total_amount)}` : ''; };

  const act = async (fn: (overrideReason?: string) => Promise<any>, done?: string | ((r: any) => Flash | null)) => {
    setBusy(true); setFlash(null);
    try {
      const r = await fn();
      if (r && r.ok === false) {
        if (r.cancelled) return;
        if (r.changed) { setPartialQty({}); setFlash({ tone: 'warn', text: r.error }); reload(); onChanged(); return; }
        if ((r.onHold || r.notReady) && r.canOverride) {
          setFlash({ tone: 'warn', text: r.error, action: { label: 'Go ahead anyway', run: () => { void (async () => {
            const why = await askReason({ title: `Go ahead with ${data?.order?.order_number || 'this order'} ${r.notReady ? 'without the payment check' : 'while on hold'}?`, subject: whoWhat(), label: 'Why is it all right to go ahead? (kept on the order)', confirmText: 'Go ahead', tone: 'warn', quick: ['Payment received, not in Tally yet', 'Cheque in hand', 'Owner spoke to the shop'] });
            if (why) void act(() => fn(why), done);
          })(); } } });
        } else setFlash({ tone: r.onHold || r.notReady ? 'warn' : 'bad', text: r.error || 'That did not go through.' });
        return;
      }
      const f = typeof done === 'function' ? done(r) : done ? { tone: 'ok' as const, text: done } : null;
      if (f) setFlash(f);
      reload(); onChanged();
    }
    catch (e: any) { setFlash({ tone: 'bad', text: String(e.message || e) }); }
    finally { setBusy(false); }
  };
  const reopen = (id: number, firm: string, number: string) => act(() => orderManagementRepo.reopen(id, firm, 'Undo'), `${number} is back in the queue for approval.`);
  const QUICK_HOLD = ['High outstanding', 'Overdue bills', 'Over credit limit', 'Cheque bounced', 'Promise not kept'];
  const QUICK_REJECT = ['Duplicate order', 'Shop cancelled', 'Wrong shop', 'Rates not agreed', 'Not in stock'];
  const holdIt = async (o: { id: number; firm: string; order_number: string }) => {
    const reason = await askReason({ title: `Put ${o.order_number} on payment hold?`, subject: whoWhat(), label: 'Why? The salesman and the shop see this.', quick: QUICK_HOLD, confirmText: 'Put on hold', tone: 'warn', note: 'Approve, send to dispatch and packing stop until it is released.' });
    if (reason) void act(() => orderManagementRepo.hold(o.id, o.firm, reason), `${o.order_number} is on payment hold. The salesman and the shop's app are told.`);
  };
  const rejectIt = async (o: { id: number; firm: string; order_number: string }) => {
    let shopMessage = '';
    const reason = await askReason({ title: `Reject ${o.order_number}?`, subject: whoWhat(), onShopMessage: (m) => { shopMessage = m; }, label: 'Why? The salesman sees this.', quick: QUICK_REJECT, confirmText: 'Reject this order', tone: 'bad' });
    if (reason) void act(() => orderManagementRepo.reject(o.id, o.firm, reason, shopMessage), () => ({ tone: 'ok', text: `${o.order_number} rejected.`, ...(canApprove ? { action: { label: 'Undo', run: () => void reopen(o.id, o.firm, o.order_number) } } : {}) }));
  };
  const cancelIt = async (o: { id: number; firm: string; order_number: string }) => {
    let shopMessage = '';
    const reason = await askReason({ title: `Cancel ${o.order_number}?`, subject: whoWhat(), onShopMessage: (m) => { shopMessage = m; }, label: 'Why is it cancelled?', quick: ['Shop cancelled', 'Duplicate order', 'Made by mistake'], confirmText: 'Cancel the order', tone: 'bad' });
    if (reason) void act(() => orderManagementRepo.cancel(o.id, o.firm, reason, shopMessage), () => ({ tone: 'ok', text: `${o.order_number} cancelled.`, ...(canApprove ? { action: { label: 'Undo', run: () => void reopen(o.id, o.firm, o.order_number) } } : {}) }));
  };
  const seenNow = () => (data?.linesKey ? { lines: data.linesKey } : undefined);
  const approveFull = async (o:{ id: number; firm: string; order_number: string }) => {
    const twin = data?.twin;
    if (twin) {
      const yes = await askConfirm({ title: `Is ${o.order_number} the same order as ${twin.orderNumber}?`, subject: whoWhat(), body: `Both have the same products and quantities, ${twinGap(twin.minutesApart)} apart. Approve only if the shop wants the goods twice.`, confirmText: 'Approve, it is a second order', tone: 'warn' });
      if (!yes) return;
    }
    const seen = seenNow();
    void act((overrideReason) => orderManagementRepo.approve(o.id, o.firm, undefined, {
      overrideReason, ask: askFirst, seen,
    }), (r: any) => ({ tone: r?.tallyFailed || r?.tallyWaits ? 'warn' : 'ok', text: r?.tallyMessage || `${o.order_number} approved.` }));
  };
  const askFirst = (a: OrderAsk) => askConfirm({ title: a.title, subject: `${data?.order?.order_number || ''} · ${whoWhat()}`, body: a.body, lines: a.lines, confirmText: a.yes, tone: 'warn' });
  const changeProduct = async (itemId: number, stockItemName: string) => {
    const patchItem = (fields: Record<string, unknown>) => setData((d) => (d && d.items ? { ...d, items: d.items.map((it) => (it.id === itemId ? { ...it, ...fields } : it)) } : d));
    patchItem({ display_product_name: stockItemName, stock_item_name: stockItemName });
    setSaving((m) => ({ ...m, [itemId]: 'Saving…' }));
    try {
      const r: any = await orderManagementRepo.editItem(orderId, data?.order?.firm || orderFirm, itemId, { stockItemName }, askFirst);
      if (r && r.ok === false) { setFlash({ tone: 'bad', text: r.error || 'Could not change the product' }); reload(); return; }
      if (r?.item) patchItem(r.item);
      if (r?.totalAmount != null) setData((d) => (d && d.order ? { ...d, order: { ...d.order, total_amount: r.totalAmount, subtotal: r.subtotal ?? d.order.subtotal } } : d));
      setSaving((m) => ({ ...m, [itemId]: `${r?.remembered ? 'Saved · remembered for next time' : 'Saved'}${r?.unitDiffers ? ` · now press Edit and set how many ${r.item?.billed_unit || ''} and the rate` : ''}` }));
      reload(); onChanged();
    } catch (e: any) { setFlash({ tone: 'bad', text: String(e.message || e) }); reload(); }
  };
  const fillRates = async (lines: { id: number; name: string }[]) => {
    setBusy(true); setFlash(null);
    let missing = 0, otherUnit = 0;
    try {
      setSaving((m) => { const n = { ...m }; for (const l of lines) n[l.id] = 'Looking up the rate…'; return n; });
      await Promise.all(lines.map(async (line) => {
        try {
          const r: any = await orderManagementRepo.editItem(orderId, data?.order?.firm || orderFirm, line.id, { stockItemName: line.name });
          if (r?.item) setData((d) => (d && d.items ? { ...d, items: d.items.map((it) => (it.id === line.id ? { ...it, ...r.item } : it)) } : d));
          const filled = Number(r?.item?.rate) > 0;
          if (r?.unitDiffers) otherUnit += 1; else if (!filled) missing += 1;
          setSaving((m) => ({ ...m, [line.id]: filled ? 'Rate filled' : (r?.ok === false && r.error) || 'No rate on record -- type it with Edit' }));
        } catch (e: any) { missing += 1; setSaving((m) => ({ ...m, [line.id]: `Not filled: ${String(e?.message || e)}` })); }
      }));
    } finally { setBusy(false); reload(); onChanged(); }
    setFlash(missing || otherUnit
      ? { tone: 'warn', text: [
        missing ? `${missing} line${missing === 1 ? ' has' : 's have'} no rate on record anywhere. Type ${missing === 1 ? 'it' : 'them'} with Edit.` : '',
        otherUnit ? `${otherUnit} line${otherUnit === 1 ? ' is' : 's are'} written in another unit than the item is billed in, so no rate was filled. The line says what to set.` : '',
      ].filter(Boolean).join(' ') }
      : { tone: 'ok', text: `Rates filled on ${lines.length} line${lines.length === 1 ? '' : 's'}.` });
  };
  const teachBot = async (it: { id: number; stock_item_name: string; note?: string | null }) => {
    const written = String(it.note || '').match(/wrote "([^"]+)"/)?.[1] || '';
    const text = await askReason({
      title: 'Remember this wording', subject: it.stock_item_name, initial: written,
      label: written ? 'When an order says this, it means this product:' : 'What do people write for this product?',
      confirmText: 'Remember it', tone: 'accent', note: 'Later orders written this way get this product.',
    });
    if (!text || !text.trim()) return;
    try {
      const r: any = await aiTrainingRepo.addAlias({ firm: data?.order?.firm || orderFirm, alias: text.trim(), itemName: it.stock_item_name, orderLine: !!written && text.trim() === written });
      setSaving((m) => ({ ...m, [it.id]: `Remembered: orders that say "${r?.alias || text.trim()}" get this product` }));
    } catch (e: any) {
      setSaving((m) => ({ ...m, [it.id]: /403|permitted|forbidden/i.test(String(e?.message)) ? 'Only an admin or accountant can teach the order reader new words.' : `Not saved: ${String(e?.message || e)}` }));
    }
  };
  const saveItemEdit = async (itemId: number) => {
    setBusy(true);
    try {
      const r = await orderManagementRepo.editItem(orderId, data?.order?.firm || orderFirm, itemId, { quantity: Number(editQty), rate: Number(editRate) }, askFirst);
      if (r?.cancelled) return;
      if (r && (r as any).ok === false) { setFlash({ tone: 'bad', text: (r as any).error || 'Could not save the change' }); return; }
      setEditingItemId(null); reload(); onChanged();
    } catch (e: any) { setFlash({ tone: 'bad', text: String(e.message || e) }); }
    finally { setBusy(false); }
  };

  const inline = mode === 'inline';
  const body = (
    <>
      {dialog}
      {loading && !data && <Loading />}
      {!loading && !data && (error || !loaded?.ok) && <ErrorState error={error || loaded?.error || 'Order not found'} onRetry={reload} />}
      {data?.ok && data.order && (() => {
          const order = data.order!;
          const items = data.items || [];
          const statusHistory = data.statusHistory || [];
          const editable = itemsEditable(order) && (canEditItems || canApprove);
          const afterApproval = qtyLockedAfterApproval(order);
          const unpriced = items.filter((it) => !(Number(it.rate) > 0) && !String(it.stock_item_name).startsWith('To match: '));
          const stockHere = (it: (typeof items)[number]) => (it.fits_qty != null ? it.fits_qty : Math.max(0, Number(it.available_stock) || 0));
          const shortLines = items.filter((it) => it.available_stock != null && Number(it.ordered_qty) > stockHere(it));
          const toMatch = items.filter((it) => String(it.stock_item_name).startsWith('To match: '));
          const flagged = items.filter((it) => /Check: |AI checker: not sure|AI checker: this line was missing/.test(String(it.note || '')));
          const aiChanged = items.filter((it) => /AI checker changed this/.test(String(it.note || '')));
          const message = (data as any).salesmanMessage as null | { text: string; note: string | null; channel: string | null; by: string | null; at: string | null };
          const holdAt = (data as any).paymentHoldThreshold as number | null;
          const pc = data.paymentCheck;
          const holdSuggested = pc ? pc.status === 'Hold Suggested' : order.payment_status === 'Hold Suggested';
          const notReady = pc?.status === 'Not Ready';
          const hold:OrderHold | null = data.hold || null;
          const approvedValue = data.approvedValue ?? null;
          const showApproved = approvedValue != null && items.some((it) => it.approved_qty != null && Number(it.approved_qty) !== Number(it.ordered_qty));
          const salesmanName = order.salesmanLabel || order.salesman || '—';
          const reviewable = ['Submitted', 'Payment Hold', 'Shortage Pending'].includes(order.status);
          const approved = !reviewable && !['Draft', 'Rejected', 'Cancelled'].includes(order.status);
          const tallyTop = ['Approved', 'Partially Approved', 'Sent to Dispatch'].includes(order.status) && order.tally_export_status !== 'Exported';
          const after = reviewable || order.status === 'Draft' || (approved && (pc?.thisOrder || 0) > 0) ?creditAfterWords(pc) : null;
          const issues: { key: string; tone: 'bad' | 'warn' | 'info'; text: string; hint: string; lines: number[] }[] = [];
          if (toMatch.length) issues.push({ key: 'match', tone: 'bad', text: `${toMatch.length} line${toMatch.length === 1 ? '' : 's'} with no product yet`, hint: 'Pick the product on each (the closest ones are offered). Approval waits for this.', lines: toMatch.map((it) => it.id) });
          if (unpriced.length) issues.push({ key: 'rates', tone: 'bad', text: `${unpriced.length} line${unpriced.length === 1 ? '' : 's'} with no rate`, hint: 'Press "Fill rates" (price list, then past bills), or type the rate with Edit.', lines: unpriced.map((it) => it.id) });
          if (flagged.length) issues.push({ key: 'check', tone: 'warn', text: `${flagged.length} line${flagged.length === 1 ? '' : 's'} to double-check`, hint: 'What he wrote and the product picked disagree (red "Check" or "AI: not sure"). Compare with his message on the right; change the product if needed.', lines: flagged.map((it) => it.id) });
          if (shortLines.length) issues.push({ key: 'stock', tone: 'warn', text: `${shortLines.length} line${shortLines.length === 1 ? '' : 's'} short in stock`, hint: 'Approve what is there with the "Approve qty" boxes and "Save Partial Approval", or approve in full if stock is coming.', lines: shortLines.map((it) => it.id) });
          const twin = reviewable ? data.twin : null;
          if (twin) issues.unshift({ key: 'twin', tone: 'bad', text: `Same products and quantities as ${twin.orderNumber}`, hint: `This shop has both orders, ${twinGap(twin.minutesApart)} apart (${twin.orderNumber}: ${twin.status}). Ask if it was sent twice; if so, reject one with "Duplicate order".`, lines: [] });
          if (hold) issues.unshift({ key: 'hold', tone: 'bad', text: hold.kind === 'shop' ? 'This shop is on payment hold' : 'This order is on payment hold', hint: `${hold.reason}${hold.amount > 0 ? ` · owed ${inr(hold.amount)} when held` : ''}. Release the hold first${hold.kind === 'shop' ? ' (Credit Control → Payment holds)' : ''}; the owner can go ahead with a reason.`, lines: [] });
          if (notReady) issues.unshift({ key: 'payment', tone: 'bad', text: 'Payment check not ready', hint: `${pc?.message || ''} Press "Check again" in a minute; the owner can go ahead with a reason.`, lines: [] });
          if (holdSuggested) issues.push({ key: 'payment', tone: 'warn', text: pc?.basis === 'limit' ? (pc.over ? 'Payment: over its credit limit' : 'Payment: this order takes it over the credit limit') : 'Payment: outstanding is high', hint: pc && !pc.over && after?.over ? `This shop owes ${inr(pc.owes || 0)} now. ${after.text}. ${after.more} Approve if you are fine with it, or press "Payment Hold".` : pc?.basis === 'limit' ? `This shop owes ${inr(pc.owes || 0)} against its ${inr(pc.limit || 0)} limit (over by ${inr(pc.overBy)}). Approve if you are fine with it, or press "Payment Hold".` : `This shop owed ${inr(order.outstanding_amount)} when the order came${holdAt ? `, above the ${inr(holdAt)} line set in Credit Control (it has no credit limit of its own)` : ''}. Approve if you are fine with it, or press "Payment Hold".`, lines: [] });
          if (aiChanged.length) issues.push({ key: 'ai', tone: 'info', text: `AI corrected ${aiChanged.length} line${aiChanged.length === 1 ? '' : 's'}`, hint: 'Blue "AI changed this" lines. Check them once; keeping them teaches the bot.', lines: aiChanged.map((it) => it.id) });
          const toneStyle = (t: string) => (t === 'bad' ? { background: 'var(--bad-bg)', color: 'var(--bad)' } : t === 'warn' ? { background: 'var(--warn-bg)', color: 'var(--warn)' } : { background: 'var(--info-bg, #e8f0fe)', color: 'var(--info, #1a56db)' });
          return (
            <div ref={gridRef} className={wide ? "grid gap-4 grid-cols-[minmax(0,1fr)_340px]" : "flex flex-col gap-3"}>
            <div className="min-w-0">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <h3 className="text-[length:var(--t-xl)] font-bold leading-tight" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{order.retailer_ledger_name}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[length:var(--t-xs)] text-[var(--text-3)]">
                    <span className="text-[10.5px] font-semibold"><SourceTag source={order.source} /></span>
                    <span className="font-semibold text-[var(--text-2)]">{order.order_number}</span>
                    <span>· {fmtDate(order.order_date)} · {order.firm} · Salesman: <span title={order.salesman && order.salesman !== salesmanName ? `Credited in the books as ${order.salesman}` : undefined}>{salesmanName}</span></span>
                    {order.tally_voucher_number && <span>· In Tally as <span className="font-medium text-[var(--text-2)]">{order.tally_voucher_number}</span></span>}
                  </p>
                </div>
                <span className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end sm:gap-1">
                  <span className="text-[length:var(--t-xl)] font-bold tabular-nums" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{inr(showApproved && approvedValue != null ? approvedValue : order.total_amount)}</span>
                  {showApproved && <span className="text-[11px] text-[var(--text-4)]">of {inr(order.total_amount)} ordered</span>}

                  {dispatchWord(data.dispatch) && <span className={`chip text-[11px] ${DISPATCH_TONE[dispatchWord(data.dispatch)!.tone]}`}>{dispatchWord(data.dispatch)!.text}</span>}
                </span>
              </div>


              { }
              {(() => {
                const st = plainStatus({ ...order, hold, progress: (data as any).progress } as any);
                const cut = items.filter((it) => partialQty[it.id] != null && Number(partialQty[it.id]) !== Number(it.ordered_qty));
                const orderHeld = order.status === 'Payment Hold' || (hold?.kind === 'order' && !['Rejected', 'Cancelled'].includes(order.status));
                const savePart = () => act((overrideReason) => orderManagementRepo.partialApprove(order.id, order.firm, items.map((it) => ({ orderItemId: it.id, approvedQty: Number(partialQty[it.id] ?? it.ordered_qty) })), undefined, overrideReason, askFirst, seenNow()), (r: any) => ({
                  tone: r?.tallyWaits ? 'warn' : 'ok', text: (cut.length ? `Approved with changes: ${cut.slice(0, 3).map((it) => `${it.display_product_name || it.stock_item_name} ${Number(partialQty[it.id]) || 0} of ${it.ordered_qty}`).join('; ')}${cut.length > 3 ? ` and ${cut.length - 3} more` : ''}.` : 'Saved: every line approved in full.') + (r?.tallyWaits ? ` ${r.tallyWaits}` : ''),
                }));
                const firstLine = items.find((it) => shortLines.includes(it) || flagged.includes(it)) || items[0];
                const startEdit = () => { if (!firstLine) return; setEditingItemId(firstLine.id); setEditQty(askUnit(firstLine) && !afterApproval ? '' : String(firstLine.ordered_qty)); setEditRate(String(firstLine.rate)); goToLine(firstLine.id); };
                const big = 'px-4 py-2 text-sm font-semibold';
                let main: React.ReactNode = null;
                if (order.status === 'Draft') main = <button className={`btn-primary ${big}`} disabled={busy} onClick={() => act(() => orderManagementRepo.submit(order.id, order.firm), `${order.order_number} sent for approval.`)}>Send for approval</button>;
                else if (orderHeld && canApprove) main = <button className={`btn-primary ${big}`} disabled={busy} onClick={() => act(() => orderManagementRepo.releaseHold(order.id, order.firm, undefined, askFirst), (r: any) => ({ tone: 'ok', text: `Hold released. ${order.order_number} is back to ${r?.order?.status === 'Submitted' ? 'waiting for approval' : (r?.order?.status || 'where it was')}.` }))}>Release hold</button>;
                else if (order.status === 'Submitted' && canApprove) main = cut.length
                  ? <button className={`btn-primary ${big}`} disabled={busy} title="Approves the quantities typed in the Approve qty boxes" onClick={() => void savePart()}>{busy ? 'Working…' : `Approve with ${cut.length} change${cut.length === 1 ? '' : 's'}`}</button>
                  : <button className={`btn-primary ${big}`} disabled={busy} title={hold ? 'On payment hold: the owner can go ahead with a reason' : undefined} onClick={() => void approveFull(order)}>{busy ? 'Working…' : hold ? 'Approve (on hold)' : 'Approve'}</button>;
                else if (order.status === 'Shortage Pending' && canApprove) main = <button className={`btn-primary ${big}`} disabled={busy} onClick={() => void approveFull(order)}>Approve (stock arrived)</button>;
                else if (['Approved', 'Partially Approved'].includes(order.status) && canApprove && !data.dispatch) main = <button className={`${tallyTop ? 'btn-outline' : 'btn-primary'} ${big}`} disabled={busy} title="Marks it handed to dispatch" onClick={() => act((overrideReason) => orderManagementRepo.sendToDispatch(order.id, order.firm, overrideReason), `${order.order_number} sent to dispatch.`)}>{hold ? 'Send to dispatch (on hold)' : 'Send to dispatch'}</button>;
                const canHold = canApprove && !orderHeld && ['Submitted', 'Shortage Pending', 'Approved', 'Partially Approved', 'Sent to Dispatch'].includes(order.status);
                const canReject = canApprove && ['Submitted', 'Shortage Pending'].includes(order.status);
                const canCancel = ['Draft', 'Submitted', 'Payment Hold', 'Shortage Pending'].includes(order.status);
                const more: { label: string; run: () => void; tone?: string }[] = [];
                if (order.status === 'Submitted' && canApprove && shortLines.length) more.push({ label: `Approve only what is in stock (${shortLines.length} line${shortLines.length === 1 ? '' : 's'})`, run: () => { setPartialQty((m) => { const n = { ...m }; for (const it of shortLines) n[it.id] = String(Math.floor(stockHere(it))); return n; }); setFlash({ tone: 'warn', text: 'Stock put in the Approve qty boxes of the short lines. Check them, then press "Approve with changes".' }); } });
                if (order.status === 'Submitted' && canApprove && cut.length) more.push({ label: 'Approve all in full instead', run: () => void approveFull(order) });
                if (order.status === 'Submitted' && canApprove && cut.length) more.push({ label: 'Undo my changed quantities', run: () => setPartialQty({}) });
                if (canReject && canCancel) more.push({ label: 'Cancel the order', run: () => void cancelIt(order), tone: 'var(--bad)' });
                const nothing = !main && !editable && !canHold && !canReject && !canCancel && !more.length;
                return (
                  <div className="sticky top-0 z-20 -mx-1 mb-3 rounded-[var(--r-md)] border px-3 py-2 shadow-[0_4px_12px_rgba(0,0,0,0.06)]" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="What to do with this order">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-auto flex min-w-0 flex-col">
                        <span className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">Now</span>
                        <span className="truncate text-sm font-semibold" style={{ color: TONE_STYLE[st.tone].color }} title={`Status in the app: ${order.status}${order.tally_export_status ? ` · Tally: ${order.tally_export_status}` : ''}`}>{st.text}{hold?.reason && st.tone === 'bad' && isHeld({ ...order, hold } as any) ? `: ${hold.reason}` : ''}</span>
                      </span>
                      {main}
                      {editable && firstLine && <button className="btn-outline px-3 py-2 text-sm" disabled={busy} title="Change a line's quantity or rate (each line also has its own Edit)" onClick={startEdit}>Edit qty</button>}
                      {canHold && <button className="btn-outline px-3 py-2 text-sm text-[var(--warn)]" disabled={busy} title="Stops approval, dispatch and packing until released" onClick={() => void holdIt(order)}>Hold</button>}
                      {canReject ? <button className="btn-outline px-3 py-2 text-sm text-[var(--bad)]" disabled={busy} onClick={() => void rejectIt(order)}>Reject</button>
                        : canCancel ? <button className="btn-outline px-3 py-2 text-sm text-[var(--bad)]" disabled={busy} onClick={() => void cancelIt(order)}>Cancel order</button> : null}
                      {more.length > 0 && (
                        <details className="relative">
                          <summary className="btn-ghost cursor-pointer list-none px-2 py-2 text-sm" aria-label="More actions">More ▾</summary>
                          <div className="absolute right-0 z-30 mt-1 min-w-[240px] overflow-hidden rounded-[var(--r-md)] border shadow-lg" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                            {more.map((m) => <button key={m.label} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface-3)]" style={m.tone ? { color: m.tone } : undefined} disabled={busy}
                              onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); m.run(); }}>{m.label}</button>)}
                          </div>
                        </details>
                      )}
                      {nothing && <span className="text-xs text-[var(--text-4)]">Nothing to do here{order.status === 'Rejected' || order.status === 'Cancelled' ? '' : ' now'}.</span>}
                      {!inline && <button className="btn-ghost text-xs" onClick={onClose}>Close</button>}
                    </div>
                    {order.status === 'Submitted' && canApprove && cut.length > 0 && <div className="mt-1 text-[11px] text-[var(--warn)]">{cut.length} line{cut.length === 1 ? '' : 's'} changed in the Approve qty boxes; "Approve with changes" approves those quantities.</div>}
                  </div>
                );
              })()}
              {tallyTop && (
                <div className="mb-3">
                  <TallySalesOrderPush order={order} items={items} off={data.tallyOff} onExported={() => { reload(); onChanged(); }} />
                </div>
              )}
              <FlashBar flash={flash} onClose={() => setFlash(null)} />
              {hold && !['Rejected', 'Cancelled'].includes(order.status) && (
                <div role="status" className="mb-2 rounded-lg border-2 px-3 py-2 text-sm" style={{ borderColor: 'var(--bad)', background: 'var(--bad-bg)', color: 'var(--bad)' }}>
                  <b>{hold.kind === 'shop' ? 'Shop on payment hold' : 'Order on payment hold'}:</b> {hold.reason}
                  {hold.amount > 0 && <> · owed {inr(hold.amount)} when held</>}{hold.since && <> · since {fmtDate(hold.since)}</>}
                  <div className="text-xs opacity-90">Approve, Send to dispatch and packing are stopped until it is released{hold.kind === 'shop' ? <> in <Link className="underline" to="/credit-control">Credit Control</Link></> : ' (Release Hold below)'}. The owner can go ahead with a reason.</div>
                </div>
              )}
              {notReady && !['Rejected', 'Cancelled'].includes(order.status) && (
                <div role="status" className="mb-2 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--warn)', background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                  <span className="flex-1">{pc?.message}</span>
                  <button type="button" className="btn-outline shrink-0 px-2 py-1 text-xs" disabled={busy || loading} onClick={() => reload()}>Check again</button>
                </div>
              )}
              {['Rejected', 'Cancelled'].includes(order.status) && canApprove && (
                <div className="mb-2 flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
                  <span className="flex-1">{order.order_number} is {order.status.toLowerCase()}.</span>
                  <button type="button" className="btn-outline px-2 py-1 text-xs" disabled={busy} onClick={() => void reopen(order.id, order.firm, order.order_number)}>Reopen for approval</button>
                </div>
              )}

              <div className="mb-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 [&>*]:py-1.5">
                <div className="rounded-lg border border-[var(--border)] p-2"><div className="text-xs text-[var(--text-4)]">{showApproved ? 'Approved value' : 'Order total'}</div><div className="text-base font-semibold tabular-nums">{inr(showApproved ? approvedValue : order.total_amount)}</div><div className="text-[11px] text-[var(--text-4)]">{showApproved ? <>of {inr(order.total_amount)} ordered · </> : null}{items.length} line{items.length === 1 ? '' : 's'}</div></div>
                <button type="button" onClick={() => setWhy(why === 'payment' ? null : 'payment')} className="rounded-lg border border-[var(--border)] p-2 text-left hover:bg-[var(--surface-2)]" title="Why? Click to see">
                  <div className="text-xs text-[var(--text-4)]">{pc ? 'Shop owes now' : 'Shop owed (at order time)'}</div><div className="text-base font-semibold tabular-nums">{notReady ? 'Not known yet' : inr(pc ? pc.owes || 0 : order.outstanding_amount)}</div>
                  <div className={`text-[11px] font-medium ${holdSuggested || notReady ? 'text-[var(--warn)]' : 'text-[var(--ok)]'}`}>
                    {notReady ? (pc?.notReady === 'loading' ? 'Books are loading' : 'Books could not be read') : pc?.basis === 'limit' ? <>{pc.usedPct != null ? `${pc.usedPct}% of ` : ''}{inr(pc.limit || 0)} limit · {pc.over ? 'over ▸ why' : after?.over ? 'over with this order ▸ why' : 'OK'}</> : holdSuggested ? 'Payment: hold suggested ▸ why' : 'Payment: OK'}
                  </div>
                  {after && <div className={`text-[11px] ${after.over ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-4)]'}`}>{after.text}</div>}
                </button>
                <button type="button" onClick={() => setWhy(why === 'stock' ? null : 'stock')} className="rounded-lg border border-[var(--border)] p-2 text-left hover:bg-[var(--surface-2)]" title="Which lines? Click to see">
                  <div className="text-xs text-[var(--text-4)]">Stock</div><div className={`text-base font-semibold ${shortLines.length ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}`}>{shortLines.length ? `${shortLines.length} short` : 'All in stock'}</div>
                  <div className="text-[11px] text-[var(--text-4)]">{notReady ? 'as it was when the order came' : shortLines.length ? 'which lines ▸' : approved ? 'in the books; what went is under Dispatch' : 'nothing short'}</div>
                </button>
                { }
                {approved ? (
                  <div className="rounded-lg border border-[var(--border)] p-2">
                    <div className="text-xs text-[var(--text-4)]">Approved</div>
                    <div className="text-base font-semibold text-[var(--ok)]">Yes</div>
                    <div className="text-[11px] text-[var(--text-4)]">{dispatchWord(data.dispatch)?.text || (['Dispatched', 'Delivered'].includes(order.status) ? order.status : 'not packed yet')}</div>
                  </div>
                ) : <button type="button" onClick={() => setWhy(why === 'rates' ? null : 'rates')} className="rounded-lg border border-[var(--border)] p-2 text-left hover:bg-[var(--surface-2)]">
                  <div className="text-xs text-[var(--text-4)]">Ready to approve?</div>
                  <div className={`text-base font-semibold ${issues.some((x) => x.tone === 'bad') ? 'text-[var(--bad)]' : issues.some((x) => x.tone === 'warn') ? 'text-[var(--warn)]' : 'text-[var(--ok)]'}`}>{issues.some((x) => x.tone === 'bad') ? 'Not yet' : issues.some((x) => x.tone === 'warn') ? 'Check first' : 'Yes'}</div>
                  <div className="text-[11px] text-[var(--text-4)]">{issues.length ? `${issues.length} thing${issues.length === 1 ? '' : 's'} below ▸` : 'nothing pending'}</div>
                </button>}
              </div>
              {why === 'payment' && (
                <div className="mb-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm">
                  <b>Payment check.</b>{' '}
                  {notReady ? pc?.message : pc?.basis === 'limit' ? <>
                    {order.retailer_ledger_name} owes {inr(pc.owes || 0)} now. Its credit limit is {inr(pc.limit || 0)}{pc.limitManual ? ' (set by hand)' : ' (worked out from its buying and paying)'}{pc.usedPct != null ? `, ${pc.usedPct}% used` : ''}, so it is {pc.over ? <b>over the limit by {inr(pc.overBy)}</b> : 'within it'}. The same limit is on Credit Control.
                  </> : <>
                    When the order came, {order.retailer_ledger_name} owed {inr(order.outstanding_amount)}. This shop has no credit limit of its own.
                    {holdAt ? <> The hold line set in Credit Control is {inr(holdAt)}, so this order is {Number(pc ? pc.owes : order.outstanding_amount) > holdAt ? <b>above it</b> : 'within it'}.</> : ' No hold line is set in Credit Control.'}
                  </>}
                  {after && <> <b>{after.text}.</b> {after.more}</>}
                  {' '}Approve if the shop is fine to supply, or press <b>Payment Hold</b> and ask the salesman to collect first. Their statement is in Retailer 360.
                </div>
              )}
              {why === 'stock' && (
                <div className="mb-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm">
                  {shortLines.length ? (<>
                    <b>Short in stock</b> (free now, after goods approved for other orders, against what he ordered):
                    <ul className="mt-1 space-y-0.5">{shortLines.map((it) => <li key={it.id}><button className="text-left underline-offset-2 hover:underline" onClick={() => goToLine(it.id)}>{it.display_product_name || it.stock_item_name}: ordered {it.ordered_qty}, {stockWord(it)}</button></li>)}</ul>
                    <div className="mt-1 text-[var(--text-3)]">Approve what is there: set the "Approve qty" box on those lines and press <b>Save Partial Approval</b>. Or approve in full if stock is on the way.</div>
                  </>) : 'Every line is in stock in Tally right now.'}
                </div>
              )}
              {(why === 'rates' || issues.some((x) => x.tone === 'bad')) && reviewable && issues.length > 0 && (
                <div className="mb-2 rounded-lg border border-[var(--border)] p-2">
                  <div className="mb-1 text-xs font-semibold">Before you approve</div>
                  <div className="space-y-1">
                    {issues.map((x) => (
                      <div key={x.key} className="rounded px-2 py-1 text-xs leading-snug" style={toneStyle(x.tone)}>
                        <b>{x.text}.</b> <span className="text-[11px] opacity-80">{x.hint}</span>
                        {x.key === 'rates' && editable && <button className="btn-primary ml-2 px-2 py-0.5 text-[11px]" disabled={busy} onClick={() => void fillRates(unpriced.map((it) => ({ id: it.id, name: it.stock_item_name })))}>Fill rates</button>}
                        {x.lines.length > 0 && <span className="ml-1">{x.lines.slice(0, 8).map((id) => <button key={id} className="ml-1 underline" onClick={() => goToLine(id)}>line {items.findIndex((it) => it.id === id) + 1}</button>)}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <OrderPromises order={order} />
              {order.rejection_reason && <div className="mb-2 rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">Rejected: {order.rejection_reason}</div>}
              {order.payment_hold_reason && !hold && <div className="mb-2 rounded bg-[var(--accent-soft)] p-2 text-xs text-[var(--accent-text)]">On hold: {order.payment_hold_reason}</div>}
              {order.shortage_reason && <div className="mb-2 rounded bg-[var(--warn-bg)] p-2 text-xs text-[var(--warn)]">Shortage: {order.shortage_reason}</div>}
              <DispatchPanel d={data.dispatch} />

              <div className="mb-3 overflow-x-auto rounded border border-[var(--border)]">
                <table className="w-full text-xs">
                  <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-3)] text-left uppercase tracking-wide text-[var(--text-3)]">
                    <th className="px-2 py-1.5">Item</th><th className="px-2 py-1.5 text-right">Ordered</th><th className="px-2 py-1.5 text-right">Available</th>
                    <th className="px-2 py-1.5 text-right">Rate</th><th className="px-2 py-1.5 text-right">Amount</th><th className="px-2 py-1.5">Status</th>
                    {showApproved && <th className="px-2 py-1.5 text-right">Approved</th>}
                    {order.status === 'Submitted' && canApprove && <th className="px-2 py-1.5 text-right">Approve Qty</th>}
                    {editable && <th className="px-2 py-1.5"></th>}
                  </tr></thead>
                  <tbody>{items.map((it) => {
                    const statuses: string[] = it.product_status_json ? JSON.parse(it.product_status_json) : [];
                    const isEditing = editingItemId === it.id;
                    return (
                      <tr key={it.id} id={`ord-line-${it.id}`} className="border-b border-[var(--border)] transition-shadow last:border-0">
                        <td className="min-w-[260px] px-2 py-1">
                          <span className="mr-1 text-[var(--text-4)]">{items.indexOf(it) + 1}.</span><span className="text-[13px] font-medium">{it.display_product_name || it.stock_item_name}</span>
                          {String(it.stock_item_name).startsWith('To match: ') && <div className="text-[10px] font-semibold text-[var(--bad)]">No product yet — pick one before approving</div>}
                          { }
                          {((it as any).stock_elsewhere || []).some((s: any) => (!s.own && Number(s.qty) > 0) || (s.own && s.godowns)) && (
                            <div className="text-[10px] text-[var(--text-4)]">
                              Stock: {((it as any).stock_elsewhere || []).filter((s: any) => (!s.own && Number(s.qty) > 0) || (s.own && s.godowns)).map((s: any) => (
                                <span key={s.firm} className="mr-2" style={{ color: !s.own && Number(s.qty) >= Number(it.ordered_qty) ? 'var(--ok)' : undefined }}
                                  title={s.godowns ? Object.entries(s.godowns).map(([g, q]) => `${g}: ${q}`).join('\n') : undefined}>
                                  {s.own ? Object.entries(s.godowns || {}).filter(([, q]) => Number(q) !== 0).map(([g, q]) => `${String(g).replace(/repla\w*ment\s*godown/i, 'Repl.').replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ')} ${q}`).join(' · ') || '0 here' : <b>{String(s.firm).split(/\s+/).slice(0, 2).join(' ')} {s.qty}</b>}
                                </span>
                              ))}
                            </div>
                          )}
                          {it.note && <div className="max-w-[380px] break-words text-[11px] text-[var(--text-3)]">{String(it.note).split(/(?=Check: |AI checker)/)[0]}</div>}
                          {/AI checker/.test(String(it.note || '')) && (() => {
                            const n = String(it.note); const ai = n.slice(n.indexOf('AI checker')).split(/(?=Check: )/)[0];
                            const bad = /not sure|missing/.test(ai);
                            return <div className="mt-0.5 mr-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: bad ? 'var(--bad-bg)' : 'var(--info-bg, #e8f0fe)', color: bad ? 'var(--bad)' : 'var(--info, #1a56db)' }}>🤖 {ai.replace(/^AI checker:?\s*/, 'AI: ').replace('AI checker changed this', 'AI changed this')}</div>;
                          })()}
                          {/Check: /.test(String(it.note || '')) && <div className="mt-0.5 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--bad-bg)', color: 'var(--bad)' }}>⚠ {String(it.note).slice(String(it.note).indexOf('Check: '))}</div>}
                          {editable && String(it.stock_item_name).startsWith('To match: ') && closestProducts(it.note).length > 0 && (
                            <div className="my-1 flex flex-wrap gap-1">
                              {closestProducts(it.note).map((name) => (
                                <button key={name} className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] hover:bg-[var(--surface-2)]" onClick={() => void changeProduct(it.id, name)}>Use {name}</button>
                              ))}
                            </div>
                          )}
                          {saving[it.id] &&<div className="text-[10px] font-semibold text-[var(--ok)]">{saving[it.id]}</div>}
                          {statuses.length > 0 && <div className="text-[10px] text-[var(--warn)]">{statuses.join(', ')}</div>}
                          <div className="flex flex-wrap items-center gap-x-3">
                          {!String(it.stock_item_name).startsWith('To match: ') && (
                            <button className="whitespace-nowrap text-[10px] text-[var(--accent-text)] underline" title="Later orders written the same way get this product" onClick={() => void teachBot(it)}>remember this wording</button>
                          )}
                          {editable && (
                            <MoreProductSearch firm={order.firm} initialQuery={String(it.stock_item_name).startsWith('To match: ') ? (it.display_product_name || '') : ''}
                              label={String(it.stock_item_name).startsWith('To match: ') ? 'pick the product' : 'change product'} onChoose={(name) => void changeProduct(it.id, name)} />
                          )}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {isEditing && !afterApproval ? <input type="number" className="input w-20 py-0.5 text-right text-xs" value={editQty} onChange={(e) => setEditQty(e.target.value)} /> : <>{it.ordered_qty} {it.unit}</>}
                          {askUnit(it) && <div className="text-[10px] font-semibold text-[var(--bad)]">{isEditing && !afterApproval ? `how many ${it.billed_unit}? (he wrote ${it.ordered_qty} ${it.unit})` : `billed per ${it.billed_unit}`}</div>}
                        </td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${shortLines.includes(it) ? 'text-[var(--bad)]' : ''}`}>
                          {it.free_stock ?? it.available_stock ?? '—'}
                          {!!it.promised_stock && <div className="text-[10px] text-[var(--text-4)]">{it.available_stock} in stock, {it.promised_stock} for other orders</div>}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {isEditing ? <input type="number" className="input w-24 py-0.5 text-right text-xs" value={editRate} onChange={(e) => setEditRate(e.target.value)} /> : Number(it.rate) > 0 ? inrExact(it.rate) : 'no rate yet'}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{isEditing ? inr(Number(editQty || 0) * Number(editRate || 0)) : inr(it.amount)}</td>
                        <td className="px-2 py-1.5"><StatusBadge status={it.item_status} /></td>
                        {showApproved && (
                          <td className="px-2 py-1.5 text-right tabular-nums" title={Number(it.shortage_qty) > 0 ? `${it.shortage_qty} short in stock` : undefined}>
                            <b>{Number(it.approved_qty) || 0}</b> of {it.ordered_qty}
                            {Number(it.approved_qty) !== Number(it.ordered_qty) && <div className="text-[10px] text-[var(--text-4)]">{inr((Number(it.approved_qty) || 0) * Number(it.rate || 0))}{Number(it.shortage_qty) > 0 ? ` · ${it.shortage_qty} short` : ' · cut'}</div>}
                          </td>
                        )}
                        {order.status === 'Submitted' && canApprove && (
                          <td className="px-2 py-1.5 text-right"><input type="number" min={0} className="input w-20 py-0.5 text-right text-xs" style={partialQty[it.id] != null && Number(partialQty[it.id]) !== Number(it.ordered_qty) ? { borderColor: 'var(--warn)', background: 'var(--warn-bg)' } : undefined} value={partialQty[it.id] ?? String(it.ordered_qty)} onChange={(e) => setPartialQty((m) => ({ ...m, [it.id]: e.target.value }))} /></td>
                        )}
                        {editable && (
                          <td className="px-2 py-1.5 text-right whitespace-nowrap">
                            {isEditing ? (
                              <>
                                <button className="btn-primary px-1.5 py-0.5 text-[11px]" disabled={busy} onClick={() => saveItemEdit(it.id)}>Save</button>{''}
                                <button className="btn-ghost px-1.5 py-0.5 text-[11px]" disabled={busy} onClick={() => setEditingItemId(null)}>Cancel</button>
                              </>
                            ) : (
                              <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => { setEditingItemId(it.id); setEditQty(askUnit(it) && !afterApproval ? '' : String(it.ordered_qty)); setEditRate(String(it.rate)); }}>Edit</button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>


              {['Approved', 'Partially Approved', 'Sent to Dispatch'].includes(order.status) && !tallyTop && (
                <div className="mt-3 border-t border-[var(--border)] pt-3">
                  <TallySalesOrderPush order={order} items={items} off={data.tallyOff} onExported={() => { reload(); onChanged(); }} />
                </div>
              )}
            </div>

            { }
            <aside className={wide ? "min-w-0 space-y-3 sticky top-2 max-h-[calc(100vh-1rem)] self-start overflow-y-auto" : "min-w-0 space-y-3"}>
              <div className="rounded-lg border-2 border-[var(--accent-border,var(--border))] bg-[var(--surface-2)] p-3">
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold">What the salesman wrote</div>
                  {message?.at && <div className="text-[11px] text-[var(--text-4)]">{message.by || order.salesman || ''} · {new Date(message.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>}
                </div>
                {message?.text ? (
                  <pre className="whitespace-pre-wrap break-words font-sans text-[14px] leading-6 text-[var(--text)]">{message.text}</pre>
                ) : items.some((it: any) => /Salesman wrote "/.test(String(it.note || ''))) ? (
                  <>
                    <pre className="whitespace-pre-wrap break-words font-sans text-[14px] leading-6 text-[var(--text)]">{items.map((it: any) => (/Salesman wrote "([^"]*)"/.exec(String(it.note || '')) || [])[1]).filter(Boolean).map((w: string) => w.replace(/\s*›\s*/g, '\n')).join('\n')}</pre>
                    <div className="mt-1 text-[11px] text-[var(--text-4)]">This order was made before the full message was kept; these are the lines as read.</div>
                  </>
                ) : order.source === 'Salesman app'
                  ? <div className="text-sm text-[var(--text-3)]">Picked on {salesmanName === '—' ? 'the salesman' : salesmanName}'s phone (Pick products), so there is no message: the lines on the left are what he picked.</div>
                  : <div className="text-sm text-[var(--text-4)]">{order.source === 'Retailer app' ? 'Sent by the shop from its app, not by a salesman.' : order.source === 'WhatsApp' ? 'Came by WhatsApp; the message itself was not kept.' : 'Typed in the office, not sent by a salesman.'}</div>}
                {message?.note && <div className="mt-2 rounded bg-[var(--warn-bg)] px-2 py-1 text-sm text-[var(--warn)]"><b>His note:</b> {message.note}</div>}
              </div>

              <div className="rounded-lg border border-[var(--border)] p-3">
                <div className="mb-1.5 text-sm font-semibold">Notes</div>
                {officeNotes(statusHistory).map((n) => (
                  <div key={n.id} className="mb-1.5 rounded bg-[var(--surface-2)] px-2 py-1 text-sm">
                    <div>{n.text}</div>
                    <div className="text-[11px] text-[var(--text-4)]">{n.by} · {new Date(n.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
                  </div>
                ))}
                {canEditItems && (
                  <div className="flex gap-1.5">
                    <textarea className="input min-h-[2.5rem] flex-1 text-sm" rows={2} placeholder="Add a note (scheme, delivery, why a line changed)…" value={noteText} onChange={(e) => setNoteText(e.target.value)} />
                    <button className="btn-primary self-end px-2 py-1 text-xs" disabled={noteBusy || !noteText.trim()} onClick={() => void addNote(order.id, order.firm)}>{noteBusy ? '…' : 'Add'}</button>
                  </div>
                )}
              </div>

              {statusHistory.length > 0 && (
                <details className="rounded-lg border border-[var(--border)] p-3">
                  <summary className="cursor-pointer text-sm font-semibold">What happened ({statusHistory.filter((h) => !(h.note && /^Note:/.test(h.note))).length})</summary>
                  <div className="mt-1 space-y-1.5 text-xs">
                    {statusHistory.filter((h) => !(h.note && /^Note:/.test(h.note))).map((h) => (
                      <div key={h.id} className="text-[var(--text-3)]">
                        <div className="text-[var(--text-2)]">{h.from_status && h.from_status !== h.to_status ? `${h.from_status} → ${h.to_status}` : h.to_status}{h.note ? `: ${h.note}` : ''}</div>
                        <div className="text-[11px] text-[var(--text-4)]">{h.changed_by} · {new Date(h.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </aside>
            </div>
          );
      })()}
    </>
  );

  if (inline) return body;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        {body}
      </div>
    </div>
  );
}

function OrderPromises({ order }: { order: OrderRow }) {
  const { data } = useAsync(() => creditControlRepo.promises(order.firm).catch(() => ({ rows: [] as PromiseRow[], asOf: '' })), [order.firm, order.id]);
  const rows = (data?.rows || []).filter((p) => p.related_order === order.order_number
    || (p.retailer_ledger_name === order.retailer_ledger_name && ['Open', 'Partially Fulfilled'].includes(p.promise_status)));
  if (!rows.length) return null;
  return (
    <div className="mb-3 rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-semibold text-[var(--text-2)]">Payment promise{rows.length > 1 ? 's' : ''}</span>
        <Link to="/promises" className="text-[var(--accent-text)] hover:underline">All promises</Link>
      </div>
      {rows.map((p) => (
        <div key={p.id} className="flex flex-wrap justify-between gap-x-3 py-0.5">
          <span>
            <b className="tabular-nums">{inr(p.promise_amount)}</b> by {fmtDate(String(p.promise_date).replace(/-/g, ''))}
            {p.related_order === order.order_number ? ' · taken with this order' : p.related_order ? ` · with ${p.related_order}` : ''}
            {p.salesman ? ` · ${p.salesman}` : ''}
          </span>
          <span style={{ color: p.liveStatus === 'Overdue' || p.promise_status === 'Failed' ? 'var(--bad)' : p.promise_status === 'Fulfilled' ? 'var(--ok)' : 'var(--text-3)' }}>
            {p.approval_status === 'Pending' ? 'Waiting approval · ' : ''}{p.liveStatus || p.promise_status}
          </span>
        </div>
      ))}
    </div>
  );
}

function AuditLog({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => orderManagementRepo.auditLog(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="card overflow-hidden p-0">
      <div className="px-3 py-2 text-xs text-[var(--text-4)]">{data.rows.length} recent actions</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-3)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">When</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Entity</th><th className="px-2 py-2">Author</th><th className="px-2 py-2">Note</th>
          </tr></thead>
          <tbody>{data.rows.map((a) => (
            <tr key={a.id} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5 text-xs text-[var(--text-3)]">{new Date(a.created_at).toLocaleString('en-IN')}</td>
              <td className="px-2 py-1.5">{a.action}</td><td className="px-2 py-1.5 text-xs">{a.entity} #{a.entity_id}</td>
              <td className="px-2 py-1.5 text-xs">{a.author}</td><td className="px-2 py-1.5 text-xs text-[var(--text-3)]">{a.note}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

const CONF_TONE: Record<string, string> = {
  High: 'bg-[var(--ok-bg)] text-[var(--ok)]',
  Medium: 'bg-[var(--info-bg)] text-[var(--info)]',
  Low: 'bg-[var(--warn-bg)] text-[var(--warn)]',
  None: 'bg-[var(--bad-bg)] text-[var(--bad)]',
};

function ChatBlockCard({ draft, firm, onCreated, onRefresh }: { draft: OrderDraft; firm: string; onCreated: () => void; onRefresh: (updated: OrderDraft) => void }) {
  const { permissions } = useAuth();
  const canExpressExport = can(permissions, 'approveOrders') && can(permissions, 'exportToTally');
  const [retailerSearch, setRetailerSearch] = useState('');
  const retailerResults = useDebouncedSearch(retailerSearch, (s) => retailerRepo.list({ firm, search: s, limit: 10 }).then((r) => r.rows), [firm]);
  const [remember, setRemember] = useState<Record<number, boolean>>({});
  const [status, setStatus] = useState<'idle' | 'creating' | 'created' | 'error'>('idle');
  const [msg, setMsg] = useState<string | null>(null);
  const [ack, setAck] = useState<{ warnings: string[]; toTally: boolean } | null>(null);
  const [stuck, setStuck] = useState<number[]>([]);

  const activeLines = draft.lines.filter((l) => !l.removed);
  const removedLines = draft.lines.filter((l) => l.removed);
  const resolvedCount = activeLines.filter((l) => l.matchedItem).length;

  async function refresh() {
    setAck(null); setStuck([]); setMsg(null); setStatus('idle');
    const res = await orderDraftsRepo.get(draft.id);
    if (res.ok && res.draft) onRefresh(res.draft);
  }
  const pickRetailer = async (r: RetailerRow) => {
    const res = await orderDraftsRepo.setRetailer(draft.id, r.ledgerName, r.id);
    if (res.ok && res.draft) onRefresh(res.draft);
    setRetailerSearch('');
  };
  const correct = async (lineId: number, chosenItemName: string) => {
    const res = await orderDraftsRepo.correctLine(draft.id, lineId, { chosenItemName, remember: remember[lineId] !== false });
    if (res.ok) await refresh();
  };
  const setQty = async (lineId: number, quantity: number) => { const res = await orderDraftsRepo.correctLine(draft.id, lineId, { quantity }); if (res.ok) await refresh(); };
  const removeLine = async (lineId: number) => { const res = await orderDraftsRepo.correctLine(draft.id, lineId, { remove: true }); if (res.ok) await refresh(); };
  const restoreLine = async (lineId: number) => { const res = await orderDraftsRepo.correctLine(draft.id, lineId, { restore: true }); if (res.ok) await refresh(); };

  // Makes the order. Lines that need a look are shown first and the order waits for a second yes, on the way to Tally too.
  const submitted = async (seen: boolean, toTally: boolean) => {
    const res = await orderDraftsRepo.submit(draft.id, seen).catch((e) => ({ ok: false, error: String((e as Error).message || e) } as Awaited<ReturnType<typeof orderDraftsRepo.submit>>));
    setAck(null); setStuck(res.blockingLineIds || []);
    if (res.ok && res.orderId) return res;
    if (res.requiresAcknowledgement) { setStatus('idle'); setMsg(null); setAck({ warnings: res.warnings || [], toTally }); }
    else { setStatus('error'); setMsg(res.error || (res.blockingErrors || []).join('; ') || 'Could not create order'); }
    return null;
  };
  const create = async (seen = false) => {
    setStatus('creating'); setMsg(null);
    const res = await submitted(seen, false);
    if (!res) return;
    setStatus('created'); setMsg(`Order ${res.orderNumber} sent for approval with ${resolvedCount} item${resolvedCount === 1 ? '' : 's'}.`);
    onCreated();
  };

  const exportToTally = async (seen = false) => {
    setStatus('creating'); setMsg('Creating & approving order…');
    const res = await submitted(seen, true);
    if (!res?.orderId) return;
    const outcome = await approveAndPushToTally({
      orderId: res.orderId, firm: draft.firm, retailerName: draft.retailer_ledger_name || '', itemCount: resolvedCount,
      totalAmount: activeLines.reduce((a, l) => a + (l.resolvedPrice || 0) * (l.normalizedQty || 0), 0),
      onStatus: setMsg,
    });
    setStatus('created');
    setMsg(`Order ${res.orderNumber}: ${outcome.message}`);
    onCreated();
  };

  return (
    <div className="card space-y-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">{draft.retailer_ledger_name || '(retailer not resolved)'}</div>
          {!draft.retailer_ledger_name && <div className="text-xs text-[var(--bad)]">No confident retailer match — search and pick one below</div>}
        </div>
        <span className="text-xs text-[var(--text-4)]">{resolvedCount}/{activeLines.length} items resolved</span>
      </div>

      {!draft.retailer_ledger_name && (
        <div className="relative">
          <input className="input w-full text-sm" placeholder="Search retailer by name…" value={retailerSearch} onChange={(e) => setRetailerSearch(e.target.value)} />
          {retailerResults && retailerResults.length > 0 && (
            <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
              {retailerResults.map((r) => (
                <button key={r.id} className="block w-full px-3 py-1.5 text-left text-xs hover:bg-[var(--surface-2)]" onClick={() => void pickRetailer(r)}>{r.ledgerName}</button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="space-y-1">
        {activeLines.map((l) => (
          <div key={l.lineId} className={`rounded border p-1.5 text-xs ${stuck.includes(l.lineId) ? 'border-[var(--bad)] bg-[var(--bad-bg)]' : 'border-[var(--border)]'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1 text-[var(--text-3)]">
                {l.matchedItem ? (
                  <input key={l.normalizedQty ?? 0} className="input w-16 shrink-0 px-1 py-0.5 text-xs" type="number" min={1} aria-label="Quantity" defaultValue={l.normalizedQty ?? ''}
                    onBlur={(e) => { const q = Number(e.target.value); if (q > 0 && q !== l.normalizedQty) void setQty(l.lineId, q); }} />
                ) : (l.normalizedQty ?? '?')}
                <span>{l.unit || ''} — "{l.originalText}"</span>
              </span>
              <span className={`chip shrink-0 text-[10px] ${CONF_TONE[l.confidence]}`}>{l.confidence}</span>
            </div>
            {l.matchedItem ? (
              <div className="mt-1 flex items-center justify-between text-[var(--ok)]">
                <span>→ {l.matchedItem.name}</span>
                <span className="flex items-center gap-1.5">
                  <span>{inrExact(l.resolvedPrice || 0)}</span>
                  {l.priceLevel && <span className="chip bg-[var(--info-bg)] px-1 py-0 text-[9px] text-[var(--info)]" title="This retailer's real Tally price level">{l.priceLevel}</span>}
                  <button className="text-[var(--bad)] hover:underline" onClick={() => void removeLine(l.lineId)}>remove</button>
                </span>
              </div>
            ) : l.candidates.length > 0 ? (
              <div className="mt-1 space-y-1">
                <div className="flex flex-wrap gap-1">
                  {l.candidates.map((cand) => (
                    <button key={cand.name} className="btn-outline px-1.5 py-0.5 text-[10px]" onClick={() => void correct(l.lineId, cand.name)}>{cand.name} ({Math.round(cand.score * 100)}%)</button>
                  ))}
                  <MoreProductSearch firm={firm} initialQuery={l.interpretedText || l.originalText} onChoose={(name) => void correct(l.lineId, name)} />
                  <button className="px-1.5 py-0.5 text-[10px] text-[var(--text-4)] hover:underline" onClick={() => void removeLine(l.lineId)}>skip</button>
                </div>
                {!l.whichOne && <label className="flex items-center gap-1 text-[10px] text-[var(--text-4)]">
                  <input type="checkbox" checked={remember[l.lineId] !== false} onChange={(e) => setRemember((r) => ({ ...r, [l.lineId]: e.target.checked }))} />
                  Remember this correction for "{l.interpretedText}" next time
                </label>}
              </div>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2 text-[var(--bad)]">
                <span className="flex flex-wrap items-center gap-2">No matching product found
                  <MoreProductSearch firm={firm} initialQuery={l.interpretedText || l.originalText} onChoose={(name) => void correct(l.lineId, name)} />
                </span>
                <button className="text-[var(--text-4)] hover:underline" onClick={() => void removeLine(l.lineId)}>skip</button>
              </div>
            )}
            <LineChecks warnings={l.warnings || []} />
          </div>
        ))}
        {removedLines.map((l) => (
          <div key={l.lineId} className="flex items-center justify-between rounded border border-dashed border-[var(--border)] p-1.5 text-xs text-[var(--text-4)] opacity-70">
            <span>skipped: "{l.originalText}"</span>
            <button className="text-[var(--accent-text)] hover:underline" onClick={() => void restoreLine(l.lineId)}>restore</button>
          </div>
        ))}
      </div>

      {draft.note && draft.retailer_ledger_name && <div className="text-[11px] text-[var(--text-3)]">Not a product, goes with the order as a note: {draft.note}</div>}

      {ack && (
        <div className="rounded bg-[var(--warn-bg)] p-2 text-[11px] text-[var(--warn)]">
          <div className="font-semibold">Please confirm before creating:</div>
          <ul className="list-disc pl-4">{ack.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          <button className="btn-primary mt-1 px-2 py-1 text-[11px]" disabled={status === 'creating'} onClick={() => void (ack.toTally ? exportToTally(true) : create(true))}>Create anyway</button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary text-xs" disabled={status === 'creating' || status === 'created' || !draft.retailer_ledger_name || resolvedCount === 0} onClick={() => void create(false)}>
          {status === 'creating' ? 'Creating…' : status === 'created' ? 'Created ✓' : `Create order (${resolvedCount} item${resolvedCount === 1 ? '' : 's'})`}
        </button>
        {canExpressExport && (
          <button className="btn-primary text-xs" disabled={status === 'creating' || status === 'created' || !draft.retailer_ledger_name || resolvedCount === 0} onClick={() => void exportToTally()} title="Creates + approves the order, starts the Tally Sync bridge if it isn't already running, validates it with the bridge, shows the resolved voucher, and pushes an OPTIONAL Sales Order into Tally on your confirm.">
            {status === 'creating' ? 'Working…' : '⚡ Export to Tally'}
          </button>
        )}
        {msg && <span className={`text-xs ${status === 'error' ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}`}>{msg}</span>}
      </div>
    </div>
  );
}

function PostOrderTab({ firm, onCreated }: { firm: string; onCreated: () => void }) {
  const [retailerSearch, setRetailerSearch] = useState('');
  const [retailer, setRetailer] = useState<RetailerRow | null>(null);
  const retailerResults = useDebouncedSearch(retailerSearch, (s) => retailerRepo.list({ firm, search: s, limit: 10 }).then((r) => r.rows), [firm]);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mineDrafts, setMineDrafts] = useState<OrderDraft[]>([]);
  const [rememberMap, setRememberMap] = useState<Record<number, boolean>>({});
  const [ackWarnings, setAckWarnings] = useState<string[] | null>(null);
  const [stuck, setStuck] = useState<number[]>([]);

  const loadMine = () => orderDraftsRepo.list({ firm, mine: true }).then((r) => setMineDrafts(r.rows.filter((d) => d.status !== 'submitted' && d.status !== 'cancelled'))).catch(() => {});
  useEffect(() => { loadMine(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [firm]);

  const refreshDraft = async (id: number) => {
    const res = await orderDraftsRepo.get(id);
    if (res.ok && res.draft) setDraft(res.draft);
  };

  const parse = async () => {
    if (!text.trim()) return;
    setLoading(true); setError(null); setAckWarnings(null);
    try {
      const res = await orderDraftsRepo.create({ firm, retailerLedgerName: retailer?.ledgerName, text, sourceChannel: 'desktop_paste' });
      if (!res.ok) { setError(res.error || 'Could not parse order text'); return; }
      setDraft(res.draft!);
      loadMine();
    } catch (e: any) { setError(String(e.message || e)); } finally { setLoading(false); }
  };

  const reopen = async (id: number) => {
    const res = await orderDraftsRepo.get(id);
    if (res.ok && res.draft) { setDraft(res.draft); setText(res.draft.raw_input); setAckWarnings(null); setError(null); }
  };

  const correct = async (lineId: number, patch: { chosenItemName?: string; quantity?: number; unit?: string; remove?: boolean; restore?: boolean; remember?: boolean }) => {
    if (!draft) return;
    const res = await orderDraftsRepo.correctLine(draft.id, lineId, patch);
    setAckWarnings(null); setStuck([]); setError(null);
    if (res.ok) await refreshDraft(draft.id); else setError(res.error || 'Correction failed');
  };

  const submit = async (ack = false) => {
    if (!draft) return;
    setLoading(true); setError(null);
    try {
      const res = await orderDraftsRepo.submit(draft.id, ack);
      if (res.ok) {
        setDraft(null); setText(''); setAckWarnings(null); setRetailer(null);
        onCreated(); loadMine();
      } else if (res.requiresAcknowledgement) {
        setAckWarnings(res.warnings || []);
      } else {
        setStuck(res.blockingLineIds || []);
        setError(res.error || (res.blockingErrors || []).join('; ') || 'Could not submit');
      }
    } catch (e: any) { setError(String(e.message || e)); } finally { setLoading(false); }
  };

  const discard = async () => {
    if (!draft) return;
    await orderDraftsRepo.discard(draft.id);
    setDraft(null); setText(''); setAckWarnings(null);
    loadMine();
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-2 p-4">
        <div className="text-sm font-semibold">Post Order (canonical draft)</div>
        <p className="text-xs text-[var(--text-4)]">Type or paste one retailer's order. Every line is matched against the real product catalog and priced at the retailer's own Tally price level — nothing is created until you review and submit. The draft saves itself as soon as it's parsed, so it survives a refresh or reopening later.</p>
        <div className="relative max-w-sm">
          <input className="input w-full text-sm" placeholder="Search retailer…" value={retailer ? retailer.ledgerName : retailerSearch}
            onChange={(e) => { setRetailer(null); setRetailerSearch(e.target.value); }} />
          {retailerResults && !retailer && retailerSearch && (
            <div className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
              {retailerResults.map((r) => (
                <button key={r.id} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-[var(--surface-2)]" onClick={() => { setRetailer(r); setRetailerSearch(''); }}>{r.ledgerName}</button>
              ))}
            </div>
          )}
        </div>
        <textarea className="input w-full text-sm" rows={6} placeholder={'20 pixel 9w\n10 20w cob ww\n5 box 2 pin top'} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex gap-2">
          <button className="btn-primary text-sm" disabled={loading || !text.trim()} onClick={parse}>{loading ? 'Working…' : 'Parse order'}</button>
          {draft && <button className="btn-ghost text-sm" onClick={discard}>Discard draft</button>}
        </div>
        {error && <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{error}</div>}
      </div>

      {mineDrafts.length > 0 && !draft && (
        <div className="card space-y-1 p-4">
          <div className="text-sm font-semibold">Your open drafts</div>
          {mineDrafts.map((d) => (
            <button key={d.id} className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--surface-2)]" onClick={() => reopen(d.id)}>
              #{d.id} · {d.retailer_ledger_name || '(retailer not set)'} · {d.lines.length} line(s) · <span className="chip">{d.status}</span>
            </button>
          ))}
        </div>
      )}

      {draft && (
        <div className="card space-y-3 p-4">
          <div className="text-sm font-semibold">Draft #{draft.id} · {draft.retailer_ledger_name || 'retailer not resolved'} · <span className="chip">{draft.status}</span></div>
          {!draft.retailer_ledger_name && (
            <div className="rounded bg-[var(--warn-bg)] p-2 text-xs text-[var(--warn)]">This draft has no resolved retailer yet — search and pick one above, then Parse Order again.</div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[var(--text-4)]">
                  <th className="p-1">Original</th><th className="p-1">Interpreted</th><th className="p-1">Matched Product</th>
                  <th className="p-1">Code</th><th className="p-1">Qty</th><th className="p-1">Unit</th><th className="p-1">Price</th>
                  <th className="p-1">Stock</th><th className="p-1">Confidence</th><th className="p-1">Issues</th><th className="p-1">Actions</th>
                </tr>
              </thead>
              <tbody>
                {draft.lines.map((line) => (
                  <tr key={line.lineId} className={`border-t border-[var(--border)] ${line.removed ? 'opacity-40' : stuck.includes(line.lineId) ? 'bg-[var(--bad-bg)]' : ''}`}>
                    <td className="p-1">{line.originalText}</td>
                    <td className="p-1 text-[var(--text-4)]">{line.interpretedText}</td>
                    <td className="p-1">{line.matchedItem?.name || <span className="text-[var(--bad)]">unmatched</span>}</td>
                    <td className="p-1">{line.itemCode || '—'}</td>
                    <td className="p-1">
                      <input type="number" className="input w-16 text-xs" defaultValue={line.normalizedQty ?? ''} disabled={line.removed}
                        onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v !== line.normalizedQty) correct(line.lineId, { quantity: v }); }} />
                    </td>
                    <td className="p-1">
                      <input key={line.unit ?? ''} className="input w-16 text-xs" defaultValue={line.unit ?? ''} disabled={line.removed}
                        onBlur={(e) => { if (e.target.value && e.target.value !== line.unit) correct(line.lineId, { unit: e.target.value }); }} />
                    </td>
                    <td className="p-1">
                      {line.resolvedPrice != null ? <>{inrExact(line.resolvedPrice)}{line.priceLevel && <div className="text-[10px] text-[var(--text-4)]">{line.priceLevel}</div>}</> : <span className="text-[var(--bad)]">no price</span>}
                    </td>
                    <td className="p-1">{line.availableStock ?? '—'}</td>
                    <td className="p-1"><span className={`chip ${line.confidence === 'High' ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : line.confidence === 'Medium' ? 'bg-[var(--warn-bg)] text-[var(--warn)]' : 'bg-[var(--bad-bg)] text-[var(--bad)]'}`}>{line.confidence}</span></td>
                    <td className="p-1">{[...line.validationErrors, ...line.warnings].map((m, i) => <div key={i} className="text-[10px] text-[var(--bad)]">{m}</div>)}</td>
                    <td className="p-1 space-y-1">
                      {!line.removed && line.candidates.length > 0 && line.matchReason !== 'staff_corrected' && (
                        <div className="flex flex-wrap gap-1">
                          {line.candidates.slice(0, 3).map((c) => (
                            <button key={c.name} className="chip text-[10px] hover:bg-[var(--accent-soft)]" onClick={() => correct(line.lineId, { chosenItemName: c.name, remember: rememberMap[line.lineId] !== false })}>{c.name} ({Math.round(c.score * 100)}%)</button>
                          ))}
                        </div>
                      )}
                      {!line.removed && line.matchReason !== 'staff_corrected' && (
                        <MoreProductSearch firm={firm} initialQuery={line.interpretedText || line.originalText} onChoose={(name) => correct(line.lineId, { chosenItemName: name, remember: rememberMap[line.lineId] !== false })} />
                      )}
                      {!line.removed && !line.whichOne && line.candidates.length > 0 && (
                        <label className="flex items-center gap-1 text-[10px] text-[var(--text-4)]">
                          <input type="checkbox" defaultChecked onChange={(e) => setRememberMap((m) => ({ ...m, [line.lineId]: e.target.checked }))} /> remember this correction
                        </label>
                      )}
                      {!line.removed ? (
                        <button className="text-[10px] text-[var(--bad)] underline" onClick={() => correct(line.lineId, { remove: true })}>{line.matchedItem ? 'remove' : 'skip'}</button>
                      ) : (
                        <button className="text-[10px] text-[var(--accent-text)] underline" onClick={() => correct(line.lineId, { restore: true })}>restore</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ackWarnings && (
            <div className="rounded bg-[var(--warn-bg)] p-2 text-xs text-[var(--warn)]">
              <div className="font-semibold">Please confirm before submitting:</div>
              <ul className="list-disc pl-4">{ackWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              <button className="btn-primary mt-2 text-xs" onClick={() => submit(true)}>Submit anyway</button>
            </div>
          )}
          {!ackWarnings && (
            <button className="btn-primary text-sm" disabled={loading} onClick={() => submit(false)}>Submit for accountant approval</button>
          )}
        </div>
      )}
    </div>
  );
}

function PasteChatTab({ firm, onCreated, initialText = '' }: { firm: string; onCreated: OnCreated; initialText?: string }) {
  const [notRead, setNotRead] = useState<string[]>([]);
  // What is typed but not read yet is kept on this device, for this login, so F5 or a closed tab does not lose it.
  const draftKey = `orders.pasteDraft.${useAuth((s) => s.user?.username) || ''}`;
  const [text, setText] = useState(() => { if (initialText) return initialText; try { return localStorage.getItem(draftKey) || ''; } catch { return ''; } });
  const keep = (v: string) => { setText(v); try { if (v.trim()) localStorage.setItem(draftKey, v); else localStorage.removeItem(draftKey); } catch { /* no room on the device */ } };
  const [parsing, setParsing] = useState(false);
  const [drafts, setDrafts] = useState<OrderDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parse = async () => {
    if (!text.trim() || !firm || firm === '__combined__') return;
    setParsing(true); setError(null);
    try {
      const res = await orderDraftsRepo.createFromPastedChat({ firm, text, sourceChannel: 'desktop_paste' });
      if (!res.ok || !res.drafts) { setError(res.error || 'Could not parse this chat'); return; }
      setDrafts(res.drafts); setNotRead(res.notRead || []);
      try { localStorage.removeItem(draftKey); } catch { /* nothing kept */ }
    } catch (e: any) { setError(String(e.message || e)); } finally { setParsing(false); }
  };

  return (
    <div className="space-y-4">
      <div className="card space-y-2 p-4">
        <div className="text-sm font-semibold">Paste a whole order chat</div>
        <p className="text-xs text-[var(--text-4)]">Paste a full multi-retailer WhatsApp-style message — one retailer's name/city starts each block, followed by its items. Each block becomes its own saved draft below — nothing is created until you click "Create order" on that block. Every line is priced at that retailer's own real Tally price level automatically.</p>
        <textarea className="input w-full text-sm" rows={8} placeholder={'Name of the shop and town\nProduct name 10 pcs\nProduct name 2 box\n\nName of the next shop\nBrand or range\nProduct and size 5 pcs\n...'} value={text} onChange={(e) => keep(e.target.value)} />
        <button className="btn-primary text-sm" disabled={parsing || !text.trim() || firm === '__combined__'} onClick={() => void parse()}>{parsing ? 'Parsing…' : 'Parse chat'}</button>
        {firm === '__combined__' && <span className="ml-2 text-xs text-[var(--warn)]">Choose a company at the top first</span>}
        {error && <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{error}</div>}
      </div>
      {drafts && (
        <div className="space-y-2">
          {notRead.length > 0 && <div role="alert" className="rounded bg-[var(--warn-bg)] p-2 text-xs text-[var(--warn)]"><b>Not put in any order:</b> {notRead.map((n) => `“${n}”`).join(', ')}. Check these lines and add them yourself if they matter.</div>}
          <div className="text-xs text-[var(--text-4)]">{drafts.length} retailer block(s) detected. Review each — nothing is created until you click "Create order" on that block.</div>
          {drafts.map((d, i) => (
            <ChatBlockCard key={d.id} draft={d} firm={firm} onCreated={onCreated}
              onRefresh={(updated) => setDrafts((cur) => cur ? cur.map((x, xi) => xi === i ? updated : x) : cur)} />
          ))}
        </div>
      )}
    </div>
  );
}

function WhatsAppOrdersTab({ firm }: { firm: string }) {
  const [drafts, setDrafts] = useState<OrderDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => orderDraftsRepo.list({ sourceChannel: 'whatsapp', firm: firm === '__combined__' ? undefined : firm })
    .then((r) => { setDrafts(r.rows.filter((d) => d.status !== 'submitted' && d.status !== 'cancelled')); setError(null); })
    .catch((e) => setError(String((e as Error).message || e)));
  useEffect(() => { void load(); }, [firm]);
  if (error) return <ErrorState error={error} onRetry={() => void load()} />;
  if (!drafts) return <Loading />;
  if (!drafts.length) return <div className="card p-6 text-sm text-[var(--text-3)]">No WhatsApp orders are waiting. When a retailer finishes an order on WhatsApp it appears here for you to check.</div>;
  return (
    <div className="space-y-4">
      <p className="text-xs text-[var(--text-3)]">{drafts.length} WhatsApp order{drafts.length === 1 ? '' : 's'} waiting. Check each line, then approve the order to send it to Tally.</p>
      {drafts.map((d) => <WhatsAppOrderReview key={d.id} draft={d} onChanged={() => void load()} />)}
    </div>
  );
}

function WhatsAppOrderReview({ draft: initial, onChanged }: { draft: OrderDraft; onChanged: () => void }) {
  const { permissions } = useAuth();
  const canSendToTally = can(permissions, 'approveOrders') && can(permissions, 'exportToTally');
  const [draft, setDraft] = useState(initial);
  const [approved, setApproved] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const active = draft.lines.filter((l) => !l.removed);
  const removed = draft.lines.filter((l) => l.removed);
  const ready = active.length > 0 && active.every((l) => l.matchedItem && (l.normalizedQty || 0) > 0 && approved.has(l.lineId));

  const refresh = async () => { const res = await orderDraftsRepo.get(draft.id); if (res.ok && res.draft) setDraft(res.draft); };
  const act = async (lineId: number, patch: Parameters<typeof orderDraftsRepo.correctLine>[2], keepApproval = false) => {
    setMsg(null);
    const res = await orderDraftsRepo.correctLine(draft.id, lineId, patch).catch((e) => ({ ok: false, error: String((e as Error).message || e) }));
    if (!res.ok) { setMsg({ tone: 'bad', text: res.error || 'Could not update this line' }); return; }
    if (!keepApproval) setApproved((s) => { const n = new Set(s); n.delete(lineId); return n; });
    await refresh();
  };
  const toggleApprove = (lineId: number) => setApproved((s) => { const n = new Set(s); if (n.has(lineId)) n.delete(lineId); else n.add(lineId); return n; });
  // A line with something to check is approved by itself, so it is not passed unseen.
  const clear = active.filter((l) => l.matchedItem && !l.checks?.length);
  const approveAll = () => setApproved((s) => new Set([...s, ...clear.map((l) => l.lineId)]));

  const approveOrder = async (sendToTally: boolean) => {
    setBusy(true); setMsg(null);
    const res = await orderDraftsRepo.submit(draft.id, true).catch((e) => ({ ok: false, error: String((e as Error).message || e) } as Awaited<ReturnType<typeof orderDraftsRepo.submit>>));
    if (!res.ok || !res.orderId) { setBusy(false); setMsg({ tone: 'bad', text: res.error || (res.blockingErrors || []).join('; ') || 'Could not create the order' }); return; }
    if (!sendToTally) { setBusy(false); setMsg({ tone: 'ok', text: `Order ${res.orderNumber} sent for approval. Approve and push it from Orders.` }); onChanged(); return; }
    const outcome = await approveAndPushToTally({
      orderId: res.orderId, firm: draft.firm, retailerName: draft.retailer_ledger_name || '', itemCount: active.length,
      totalAmount: active.reduce((a, l) => a + (l.resolvedPrice || 0) * (l.normalizedQty || 0), 0),
      onStatus: (text) => setMsg({ tone: 'ok', text }),
    });
    setBusy(false);
    setMsg({ tone: 'ok', text: `Order ${res.orderNumber}: ${outcome.message}` });
    onChanged();
  };
  const { askConfirm, dialog } = useOrderDialogs();
  const reject = async () => {
    const yes = await askConfirm({ title: 'Reject this WhatsApp order?', subject: `${draft.retailer_ledger_name || 'Shop not linked'} · ${draft.lines.filter((l) => !l.removed).length} lines`, body: 'The retailer is not messaged automatically.', confirmText: 'Reject it', tone: 'bad' });
    if (!yes) return;
    await orderDraftsRepo.discard(draft.id, 'Rejected in WhatsApp order review');
    onChanged();
  };

  return (
    <div className="card overflow-hidden p-0">
      {dialog}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div>
          <div className="text-sm font-semibold">{draft.retailer_ledger_name || '(retailer not linked)'}</div>
          <div className="text-xs text-[var(--text-4)]">WhatsApp · {fmtDate(draft.created_at)} · {active.length} line{active.length === 1 ? '' : 's'}</div>
        </div>
        <button className="btn-outline text-xs" onClick={approveAll} disabled={!clear.length} title="Lines with something to check are approved one by one">Approve all matched lines</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[var(--text-4)]">
              <th className="px-4 py-2 font-semibold">Customer wrote</th>
              <th className="px-4 py-2 font-semibold">Bot picked</th>
              <th className="px-4 py-2 font-semibold">Approve / Delete / Change</th>
              <th className="px-4 py-2 font-semibold">Bot memory</th>
            </tr>
          </thead>
          <tbody>
            {active.map((l) => (
              <tr key={l.lineId} className="border-t border-[var(--border)] align-top">
                <td className="px-4 py-2 font-medium">"{l.originalText}"</td>
                <td className="px-4 py-2">
                  {l.matchedItem ? (
                    <div className="space-y-1">
                      <div className="text-[var(--ok)]">{l.matchedItem.name}</div>
                      <label className="flex items-center gap-1 text-[var(--text-3)]">
                        Qty
                        <input className="input w-16 px-1 py-0.5 text-xs" type="number" min={1} defaultValue={l.normalizedQty ?? ''}
                          onBlur={(e) => { const q = Number(e.target.value); if (q > 0 && q !== l.normalizedQty) void act(l.lineId, { quantity: q }); }} />
                        <span>{l.unit || l.matchedItem.unit || ''}</span>
                      </label>
                      <LineChecks warnings={l.warnings || []} />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="text-[var(--bad)]">No product matched</div>
                      <LineChecks warnings={l.warnings || []} />
                      {l.candidates.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {l.candidates.map((c) => <button key={c.name} className="btn-outline px-1.5 py-0.5 text-[10px]" onClick={() => void act(l.lineId, { chosenItemName: c.name, remember: false })}>{c.name}</button>)}
                        </div>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button className={approved.has(l.lineId) ? 'btn-primary px-2 py-0.5 text-[11px]' : 'btn-outline px-2 py-0.5 text-[11px]'} disabled={!l.matchedItem} onClick={() => toggleApprove(l.lineId)}>
                      {approved.has(l.lineId) ? 'Approved ✓' : 'Approve'}
                    </button>
                    <button className="text-[11px] text-[var(--bad)] hover:underline" onClick={() => void act(l.lineId, { remove: true })}>Delete</button>
                  </div>
                  <div className="mt-1"><MoreProductSearch firm={draft.firm} initialQuery={l.interpretedText || l.originalText} onChoose={(name) => void act(l.lineId, { chosenItemName: name, remember: false })} /></div>
                </td>
                <td className="px-4 py-2">
                  {l.correctionState === 'remembered' ? (
                    <span className="text-[var(--ok)]">Saved ✓</span>
                  ) : (
                    <button className="btn-outline px-2 py-0.5 text-[11px]" disabled={!l.matchedItem} title={l.matchedItem ? `Next time "${l.interpretedText || l.originalText}" picks ${l.matchedItem.name}` : 'Pick a product first'}
                      onClick={() => l.matchedItem && void act(l.lineId, { chosenItemName: l.matchedItem.name, remember: true }, true)}>
                      Save to bot memory
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {removed.map((l) => (
              <tr key={l.lineId} className="border-t border-dashed border-[var(--border)] text-[var(--text-4)]">
                <td className="px-4 py-2 line-through">"{l.originalText}"</td>
                <td className="px-4 py-2">Deleted</td>
                <td className="px-4 py-2"><button className="text-[11px] text-[var(--accent-text)] hover:underline" onClick={() => void act(l.lineId, { restore: true })}>Restore</button></td>
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] px-4 py-3">
        {canSendToTally && (
          <button className="btn-primary text-xs" disabled={busy || !ready || !draft.retailer_ledger_name} onClick={() => void approveOrder(true)}
            title={ready ? 'Creates and approves the order, checks it with Tally, and pushes it on your confirm.' : 'Approve every line first (each needs a product and a quantity).'}>
            {busy ? 'Working…' : 'Approve order & send to Tally'}
          </button>
        )}
        <button className={canSendToTally ? 'btn-outline text-xs' : 'btn-primary text-xs'} disabled={busy || !ready || !draft.retailer_ledger_name} onClick={() => void approveOrder(false)}>Approve order</button>
        <button className="text-xs text-[var(--bad)] hover:underline" disabled={busy} onClick={() => void reject()}>Reject</button>
        {!ready && active.length > 0 && <span className="text-xs text-[var(--text-4)]">{active.filter((l) => approved.has(l.lineId)).length} of {active.length} lines approved</span>}
        {msg && <span className={`text-xs ${msg.tone === 'bad' ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

function NewOrderHub({ firm, onCreated, initialPaste = '' }: { firm: string; onCreated: OnCreated; initialPaste?: string }) {
  const [mode, setMode] = useState<'guided'|'manual'>('guided');
  return <div className="space-y-4">
    <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
      <div><h2 className="font-semibold">Create one reliable order</h2><p className="mt-1 text-xs text-[var(--text-3)]">Use the guided chat parser for WhatsApp notes and continuation lines, or build a manual order from the live catalogue. Both create the same canonical draft and approval workflow.</p></div>
      <div className="flex gap-1 rounded-lg bg-[var(--surface-2)] p-1"><button className={mode === 'guided' ? 'btn-primary text-xs' : 'btn-ghost text-xs'} onClick={() => setMode('guided')}>Paste / AI guided</button><button className={mode === 'manual' ? 'btn-primary text-xs' : 'btn-ghost text-xs'} onClick={() => setMode('manual')}>Manual catalogue</button></div>
    </div>
    {/* Both stay on the page, so what is typed in one is still there after looking at the other. */}
    <div hidden={mode !== 'guided'}><PasteChatTab firm={firm} onCreated={onCreated} initialText={initialPaste} /></div>
    <div hidden={mode !== 'manual'}><CreateOrderTab firm={firm} onCreated={onCreated} /></div>
  </div>;
}
export default function OrderManagementPage() {
  const { firm } = useApp();
  const { permissions } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPaste = searchParams.get('paste') || '';
  const [tab, setTab] = useState<Tab>(searchParams.get('tab') === 'new' && can(permissions, 'createOrders') ? 'New Order' : 'Orders');
  useHideTopDates(tab !== 'Dashboard' && tab !== 'Tally Orders');
  const { key: linkKey } = useLocation();
  const seenLink = useRef(linkKey);
  const [newOpened, setNewOpened] = useState(tab === 'New Order');
  const [made, setMade] = useState<Flash | null>(null);
  useEffect(() => { if (tab === 'New Order') { setNewOpened(true); setMade(null); } }, [tab]);
  useEffect(() => {
    if (seenLink.current === linkKey) return;
    seenLink.current = linkKey;
    if (!searchParams.get('order') || tab === 'Orders') return;
    setTab('Orders');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkKey]);
  const [bump, setBump] = useState(0);
  const [full, setFull] = useState<boolean>(() => { try { return localStorage.getItem('orders.fullScreen') !== '0'; } catch { return true; } });
  const [moreOpen, setMoreOpen] = useState(false);
  const canCreate = can(permissions, 'createOrders');
  const setFullAndRemember = (on: boolean) => { setFull(on); try { localStorage.setItem('orders.fullScreen', on ? '1' : '0'); } catch {  } };
  React.useEffect(() => {
    if (!full) return;
    // Esc in a box belongs to that box (it closes a list or a date picker), not to the page.
    const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !typing(e.target)) setFullAndRemember(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);
  const MAIN: Tab[] = ['Orders', ...(canCreate ? ['New Order' as Tab] : []), 'Tally Orders'];
  const MORE: Tab[] = ['Dashboard', 'WhatsApp Orders', 'Audit Log'];
  const tabLabel = (t: Tab) => (t === 'New Order' ? 'New order' : t === 'Tally Orders' ? 'Tally orders' : t === 'WhatsApp Orders' ? 'WhatsApp orders' : t === 'Audit Log' ? 'Audit log' : t);

  const body = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[length:var(--t-2xl)] font-bold tracking-[-0.02em]" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>Order Workspace</h1>
          <p className="mt-0.5 max-w-[62ch] text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>Orders from salesmen, the shop app, WhatsApp and the office. Approve, it goes into Tally, the bill is made, it goes out.</p>
        </div>
        <div className="flex items-center gap-2">
          {canCreate && <button className="btn-primary px-4 py-2 font-semibold" onClick={() => setTab('New Order')}>+ New order</button>}
          <button className="btn-ghost border px-3 py-2" style={{ borderColor: 'var(--border)' }} onClick={() => setFullAndRemember(!full)} title={full ? 'Back to the normal app (Esc)' : 'Fill the whole screen'}>{full ? 'Exit full screen' : 'Full screen'}</button>
        </div>
      </div>
      <div className="module-view-set w-fit max-w-full" role="tablist" aria-label="Order screens">
        {MAIN.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setMoreOpen(false); }} className={`module-view-link${tab === t ? ' is-active' : ''}`}>
            {tabLabel(t)}
          </button>
        ))}
        <div className="relative">
          <button onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} className={`module-view-link${MORE.includes(tab) ? ' is-active' : ''}`}>
            {MORE.includes(tab) ? tabLabel(tab) : 'More'} ▾
          </button>
          {moreOpen && (
            <div className="absolute left-0 top-full z-20 mt-1 min-w-[180px] overflow-hidden rounded-[var(--r-md)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-2)' }}>
              {MORE.map((t) => <button key={t} onClick={() => { setTab(t); setMoreOpen(false); }} className="block w-full px-3 py-2 text-left text-[length:var(--t-sm)] hover:bg-[var(--surface-3)]">{tabLabel(t)}</button>)}
            </div>
          )}
        </div>
      </div>
      {tab === 'Dashboard' && <Dashboard key={bump} firm={firm} onOpen={setTab} />}
      {/* Kept while other tabs are open, so an unsaved order is not lost. */}
      {(tab === 'New Order' || newOpened) && canCreate && <div hidden={tab !== 'New Order'}><NewOrderHub firm={firm} initialPaste={initialPaste} onCreated={(m) => {
        setBump((b) => b + 1);
        if (!m) return; // a pasted chat makes several orders: stay with the rest of it
        setMade({ tone: m.tone || 'ok', text: m.text }); setSearchParams(new URLSearchParams({ order: String(m.id), orderFirm: m.firm }));
        setTab('Orders');
      }} /></div>}
      {tab === 'Orders' && <FlashBar flash={made} onClose={() => setMade(null)} />}
      { }
      {tab === 'Orders' && <OrdersWorkbench firm={firm} onChanged={() => setBump((b) => b + 1)} />}
      {tab === 'WhatsApp Orders' && <WhatsAppOrdersTab key={bump} firm={firm} />}
      {tab === 'Tally Orders' && <SalesOrdersPage />}
      {tab === 'Audit Log' && <AuditLog key={bump} firm={firm} />}
    </div>
  );
  // One wrapper for both sizes: leaving full screen must not rebuild the page and lose what is typed.
  return <div className={full ? 'fixed inset-0 z-[60] overflow-y-auto px-4 py-4 sm:px-6' : undefined} style={full ? { background: 'var(--bg)' } : undefined}>{body}</div>;
}
