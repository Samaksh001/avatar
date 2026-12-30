import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { salesTargetsRepo, type LedgerEvent } from '../../data/repositories/salesTargetsRepo';
import { metricLabel, type SalesTargetRow, type TargetDrilldownRollupRow } from '../../types/salesTargets';
import { fmtDate, inr } from '../retailer360/Retailer360Page';
import { BAR, STATUS_TONE } from './SalesmanTargets';

const UNKNOWN_CITY = '(Unknown)';

export function countLabel(n: number, one: string, many: string) {
  return `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
}
function money(n: number) {
  return n < 0 ? `−${inr(Math.abs(n))}` : inr(n);
}
export function cityName(city: string) {
  return city === UNKNOWN_CITY ? 'No city on the ledger' : city;
}

const LEDGER_EVENT_TYPES = ['order_created', 'order_edited', 'order_cancelled', 'packing_completed', 'dispatched', 'tally_sale', 'credit_note', 'manual_reconciliation'];
const LEDGER_EVENT_LABEL: Record<string, string> = {
  order_created: 'Order created', order_edited: 'Order edited', order_cancelled: 'Order cancelled',
  packing_completed: 'Packed', dispatched: 'Dispatched', tally_sale: 'Tally sale', credit_note: 'Credit note',
  manual_reconciliation: 'Correction',
};
const LEDGER_EVENT_TONE: Record<string, string> = {
  credit_note: 'text-[var(--bad)]', order_cancelled: 'text-[var(--bad)]', manual_reconciliation: 'text-[var(--warn)]',
};

type Selection = { kind: 'city' | 'party'; value: string } | null;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <div className="text-[11px] text-[var(--text-4)]">{label}</div>
      <div className={`mt-0.5 truncate text-sm font-semibold tabular-nums ${tone || 'text-[var(--text)]'}`}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] tabular-nums text-[var(--text-4)]">{sub}</div>}
    </div>
  );
}

function NumberSummary({ target, count, countSub, countNoun, listedTotal }: { target: SalesTargetRow; count: number | null; countSub?: string; countNoun: [string, string]; listedTotal: number | null }) {
  const pace = target.expectedPct != null && target.expectedPct > 0 && target.expectedPct < 100 && target.expectedByToday != null;
  const paceGap = pace ? target.actual - (target.expectedByToday || 0) : 0;
  const mismatch = listedTotal != null && Math.abs(listedTotal - target.actual) >= 1;
  return (
    <section aria-label="The number" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <div className="text-[26px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text)]" style={{ fontFamily: 'var(--f-display)' }}>{inr(target.actual)}</div>
          <div className="mt-1.5 text-xs tabular-nums text-[var(--text-3)]">of {inr(target.targetAmount)} target · {target.pct}%</div>
        </div>
        <span className={`chip text-[11px] ${STATUS_TONE[target.status] || ''}`}>{target.status}</span>
      </div>
      <div className="relative h-2 w-full rounded-full bg-[var(--surface-3)]">
        <div className={`h-2 rounded-full ${BAR[target.status] || 'bg-[var(--text-4)]'}`} style={{ width: `${Math.min(100, Math.max(1, target.pct))}%` }} />
        {pace && <div aria-hidden="true" title="Where it should be by today" className="absolute -top-0.5 h-3 w-0.5 rounded bg-[var(--text-2)]" style={{ left: `${target.expectedPct}%` }} />}
      </div>
      <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-lg border border-[var(--border)] sm:grid-cols-4 sm:divide-y-0">
        <Stat label={countNoun[1][0].toUpperCase() + countNoun[1].slice(1)} value={count == null ? '…' : count.toLocaleString('en-IN')} sub={count == null ? undefined : countSub || 'counted in this number'} />
        <Stat label="To go" value={target.remaining > 0 ? inr(target.remaining) : 'Target met'} sub={target.remaining > 0 ? `${Math.max(0, Math.round(100 - target.pct))}% of the target` : undefined} tone={target.remaining > 0 ? undefined : 'text-[var(--ok)]'} />
        <Stat label="Pace by today" value={pace ? inr(target.expectedByToday) : '—'} sub={pace ? `${Math.round(target.expectedPct || 0)}% of the period gone` : 'Period not running'} />
        <Stat label={pace ? (paceGap >= 0 ? 'Ahead of pace' : 'Behind pace') : 'Against pace'} value={pace ? inr(Math.abs(paceGap)) : '—'} tone={pace ? (paceGap >= 0 ? 'text-[var(--ok)]' : 'text-[var(--warn)]') : undefined} />
      </div>
      {(target.pendingAppOrders > 0 || (target.tallyOrders || 0) > 0) && (
        <div className="space-y-0.5 text-[11px] text-[var(--warn)]">
          {target.pendingAppOrders > 0 && <p>{inr(target.pendingAppOrders)} in app orders is not counted yet (it counts once exported to Tally and confirmed there).</p>}
          {(target.tallyOrders || 0) > 0 && <p>{inr(target.tallyOrders || 0)} in Tally orders is not billed yet.</p>}
        </div>
      )}
      {mismatch && (
        <p className="rounded-md border border-[var(--warn-line)] bg-[var(--warn-bg)] px-2.5 py-1.5 text-[11px] text-[var(--warn)]">
          The {countNoun[1]} below add up to {money(listedTotal!)}; the bar counts {inr(target.actual)}. The bar may have been worked out before the latest sync — reopen the page to refresh it.
        </p>
      )}
    </section>
  );
}

function RollupList({ title, rows, total, limit, countNoun, keyOf, labelOf, subOf, hintOf, selected, onSelect }: {
  title: string; rows: TargetDrilldownRollupRow[]; total: number; limit: number; countNoun: [string, string];
  keyOf: (r: TargetDrilldownRollupRow) => string; labelOf: (r: TargetDrilldownRollupRow) => string;
  subOf?: (r: TargetDrilldownRollupRow) => string | null; hintOf?: (r: TargetDrilldownRollupRow) => string | null;
  selected: string | null; onSelect: (key: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, limit);
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.amount)));
  return (
    <section aria-label={title}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h4 className="text-[13px] font-semibold text-[var(--text)]">{title}</h4>
        <span className="text-[11px] tabular-nums text-[var(--text-4)]">{rows.length.toLocaleString('en-IN')} · share of {inr(total)}</span>
      </div>
      {!rows.length ? <p className="text-xs text-[var(--text-4)]">Nothing in this period.</p> : (
        <ul className="divide-y divide-[var(--border-soft)] rounded-lg border border-[var(--border)]">
          {shown.map((r) => {
            const k = keyOf(r);
            const isSel = selected === k;
            const share = total > 0 ? (r.amount / total) * 100 : 0;
            const sub = subOf?.(r);
            const hint = hintOf?.(r);
            return (
              <li key={k}>
                <button type="button" aria-pressed={isSel} onClick={() => onSelect(k)}
                  className={`block w-full px-3 py-2 text-left transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-line)] ${isSel ? 'bg-[var(--accent-soft)]' : ''}`}>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3">
                    <span className={`break-words text-xs ${isSel ? 'font-semibold text-[var(--accent-text)]' : 'font-medium text-[var(--text)]'} ${hint ? 'italic' : ''}`}>{labelOf(r)}</span>
                    <span className="w-14 text-right text-[11px] tabular-nums text-[var(--text-4)]">{countLabel(r.bills, countNoun[0], countNoun[1])}</span>
                    <span className={`w-24 text-right text-xs font-medium tabular-nums ${r.amount < 0 ? 'text-[var(--bad)]' : 'text-[var(--text)]'}`}>{money(r.amount)}</span>
                  </div>
                  <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
                    <div className="h-1 overflow-hidden rounded-full bg-[var(--surface-3)]" aria-hidden="true">
                      <div className={`h-1 rounded-full ${r.amount < 0 ? 'bg-[var(--bad)]' : isSel ? 'bg-[var(--accent)]' : 'bg-[var(--viz-1)] opacity-60'}`} style={{ width: `${Math.max(r.amount === 0 ? 0 : 1, (Math.abs(r.amount) / maxAbs) * 100)}%` }} />
                    </div>
                    <span className="w-10 text-right text-[10.5px] tabular-nums text-[var(--text-4)]">{r.amount > 0 && total > 0 ? `${share < 1 ? '<1' : Math.round(share)}%` : ''}</span>
                  </div>
                  {(sub || hint) && <div className="mt-0.5 break-words text-[11px] text-[var(--text-4)]">{hint || sub}</div>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > limit && (
        <button type="button" className="btn-ghost mt-1 px-1.5 py-0.5 text-[11px]" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${rows.length.toLocaleString('en-IN')}`}
        </button>
      )}
    </section>
  );
}

function TargetLedgerEventsPanel({ id, selection }: { id: number; selection: Selection }) {
  const empty = { eventType: '', party: '', city: '', salesman: '' };
  const [filters, setFilters] = useState<{ eventType: string; party: string; city: string; salesman: string }>(empty);
  useEffect(() => {
    setFilters((f) => ({
      ...f,
      city: selection?.kind === 'city' && selection.value !== UNKNOWN_CITY ? selection.value : '',
      party: selection?.kind === 'party' ? selection.value : '',
    }));
  }, [selection?.kind, selection?.value]);
  const active = { eventType: filters.eventType || undefined, party: filters.party || undefined, city: filters.city || undefined, salesman: filters.salesman || undefined };
  const { data, loading, error } = useAsync(() => salesTargetsRepo.ledgerDrilldown(id, active), [id, filters.eventType, filters.party, filters.city, filters.salesman]);
  if (loading && !data) return <p className="text-xs text-[var(--text-4)]">Loading the ledger record…</p>;
  if (error) return <p className="text-xs text-[var(--text-4)]">The ledger record could not be read.</p>;
  if (!data?.ok) return <p className="text-xs text-[var(--text-4)]">{data?.error || 'No ledger record for this kind of target.'}</p>;

  const metaOf = (e: LedgerEvent) => { try { return JSON.parse(e.metadata_json || '{}'); } catch { return {}; } };
  const anyFilter = !!(filters.eventType || filters.party || filters.city || filters.salesman);
  const events = data.events || [];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="Event type" className="input px-1.5 py-1 text-[11px]" value={filters.eventType} onChange={(e) => setFilters((f) => ({ ...f, eventType: e.target.value }))}>
          <option value="">All event types</option>
          {LEDGER_EVENT_TYPES.map((t) => <option key={t} value={t}>{LEDGER_EVENT_LABEL[t] || t}</option>)}
        </select>
        <input aria-label="Party" className="input w-28 px-1.5 py-1 text-[11px]" placeholder="Party" value={filters.party} onChange={(e) => setFilters((f) => ({ ...f, party: e.target.value }))} />
        <input aria-label="City" className="input w-24 px-1.5 py-1 text-[11px]" placeholder="City" value={filters.city} onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value }))} />
        <input aria-label="Salesman" className="input w-28 px-1.5 py-1 text-[11px]" placeholder="Salesman" value={filters.salesman} onChange={(e) => setFilters((f) => ({ ...f, salesman: e.target.value }))} />
        {anyFilter && <button type="button" className="btn-ghost px-1.5 py-1 text-[11px]" onClick={() => setFilters(empty)}>Clear filters</button>}
      </div>
      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="w-full text-[11px]">
          <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[10.5px] uppercase tracking-wide text-[var(--text-4)]">
            <th className="px-2 py-1.5 font-medium">Type</th><th className="px-2 py-1.5 font-medium">Date</th><th className="px-2 py-1.5 font-medium">Party</th><th className="px-2 py-1.5 font-medium">City</th>
            <th className="px-2 py-1.5 font-medium">Salesman</th><th className="px-2 py-1.5 font-medium">Source</th><th className="px-2 py-1.5 text-right font-medium">Qty</th><th className="px-2 py-1.5 text-right font-medium">Amount</th>
          </tr></thead>
          <tbody>{events.map((e: LedgerEvent) => {
            const meta = metaOf(e);
            return (
              <tr key={e.id} className="border-b border-[var(--border-soft)] last:border-0">
                <td className={`whitespace-nowrap px-2 py-1 ${LEDGER_EVENT_TONE[e.event_type] || 'text-[var(--text-2)]'}`}>{LEDGER_EVENT_LABEL[e.event_type] || e.event_type}{e.direction === 'reversal' ? ' (reversal)' : e.reversal_of_event_id ? ' (correction)' : ''}</td>
                <td className="whitespace-nowrap px-2 py-1 tabular-nums text-[var(--text-3)]">{fmtDate(e.event_date)}</td>
                <td className="max-w-[280px] break-words px-2 py-1">{e.retailer_ledger_name || '—'}</td>
                <td className="px-2 py-1 text-[var(--text-3)]">{e.city || '—'}</td>
                <td className="px-2 py-1 text-[var(--text-3)]">{e.salesman || '—'}</td>
                <td className="px-2 py-1 text-[var(--text-4)]" title={e.source_id}>{meta.orderNumber || meta.voucherNumber || e.source_type}</td>
                <td className="px-2 py-1 text-right tabular-nums">{e.quantity_impact ?? '—'}</td>
                <td className={`whitespace-nowrap px-2 py-1 text-right tabular-nums ${e.amount_impact < 0 ? 'text-[var(--bad)]' : ''}`}>{money(e.amount_impact)}</td>
              </tr>
            );
          })}</tbody>
          {!events.length && <tbody><tr><td colSpan={8} className="px-2 py-3 text-center text-[var(--text-4)]">{anyFilter ? 'No ledger events match these filters.' : 'No ledger events recorded for this period.'}</td></tr></tbody>}
        </table>
      </div>
      <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-[11px] tabular-nums text-[var(--text-3)]">
        <span>{countLabel(data.eventCount, 'event', 'events')}</span>
        <span>Gross <strong className="font-semibold text-[var(--text-2)]">{inr(data.gross)}</strong></span>
        <span>Deductions <strong className="font-semibold text-[var(--text-2)]">{inr(data.deductions)}</strong></span>
        <span>Net <strong className="font-semibold text-[var(--text-2)]">{inr(data.net)}</strong></span>
      </div>
    </div>
  );
}

function TargetReconcilePanel({ id }: { id: number }) {
  const { data, loading, reload } = useAsync(() => salesTargetsRepo.previewReconcile(id), [id]);
  const [applying, setApplying] = useState(false);
  const [applyResult, setApplyResult] = useState<any>(null);

  if (loading) return null;
  if (!data?.ok) return null;

  const apply = async () => {
    setApplying(true);
    try { setApplyResult(await salesTargetsRepo.applyReconcile(id)); reload(); }
    catch (e: any) { setApplyResult({ ok: false, error: String(e.message || e) }); }
    finally { setApplying(false); }
  };

  return (
    <div className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-semibold text-[var(--text)]">Ledger against the live number</span>
        {data.periodClosed && <span className="rounded bg-[var(--surface-3)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">Period closed</span>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 tabular-nums sm:grid-cols-4">
        <div><dt className="text-[11px] text-[var(--text-4)]">Ledger gross</dt><dd>{inr(data.ledgerGross || 0)}</dd></div>
        <div><dt className="text-[11px] text-[var(--text-4)]">Deductions</dt><dd>{inr(data.ledgerDeductions || 0)}</dd></div>
        <div><dt className="text-[11px] text-[var(--text-4)]">Ledger net</dt><dd>{inr(data.ledgerNet || 0)}</dd></div>
        <div><dt className="text-[11px] text-[var(--text-4)]">Live number</dt><dd>{inr(data.liveTotal || 0)}</dd></div>
      </dl>
      <p className="mt-1 text-[11px] text-[var(--text-4)]">Both count today's Tally book only, with bills between our own firms. The target bar leaves those bills out and adds the older book's dates, so it can differ.</p>
      {data.matches ? (
        <p className="mt-1.5 text-[var(--ok)]">The ledger matches the live number exactly ({countLabel(data.eventCount || 0, 'event', 'events')}).</p>
      ) : (
        <div className="mt-1.5 space-y-1">
          <p className="text-[var(--warn)]">The ledger differs from the live number by {inr(Math.abs(data.diff || 0))}.</p>
          {data.periodClosed ? (
            <p className="text-[var(--text-4)]">Reopen this period first if a correction is genuinely needed.</p>
          ) : (
            <button type="button" className="btn-outline px-2 py-1 text-[11px]" disabled={applying} onClick={apply}>{applying ? 'Applying…' : 'Recalculate & apply correction'}</button>
          )}
        </div>
      )}
      {applyResult && <p className={`mt-1 ${applyResult.ok ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}`}>{applyResult.ok ? (applyResult.applied ? `Applied: corrected by ${inr(applyResult.diff || 0)}.` : (applyResult.message || 'Nothing to apply.')) : applyResult.error}</p>}
    </div>
  );
}

export function TargetDrilldownDrawer({ id, target, onClose }: { id: number; target?: SalesTargetRow; onClose: () => void }) {
  const { data, loading, error, reload } = useAsync(() => salesTargetsRepo.drilldown(id), [id]);
  const [selection, setSelection] = useState<Selection>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isOrders = data?.ok && data.kind === 'app_orders';
  const countNoun: [string, string] = isOrders ? ['order', 'orders'] : target?.metric === 'collection' ? ['receipt', 'receipts'] : ['bill', 'bills'];
  const bills = data?.ok && data.kind === 'tally_bills' ? data.bills || [] : [];
  const listedTotal = data?.ok ? (isOrders ? (data.netAmount ?? null) : Math.round(bills.reduce((a, b) => a + b.amount, 0) * 100) / 100) : null;
  const count = data?.ok ? (isOrders ? (data.rows?.length || 0) : bills.length) : null;
  const creditNotes = bills.filter((b) => /credit/i.test(b.type || '')).length;
  const countSub = creditNotes ? `incl. ${countLabel(creditNotes, 'credit note', 'credit notes')}` : undefined;
  const billsTotal = listedTotal || 0;
  const pick = (kind: 'city' | 'party') => (value: string) => setSelection((s) => (s && s.kind === kind && s.value === value ? null : { kind, value }));
  const shownBills = useMemo(() => {
    if (!selection) return bills;
    if (selection.kind === 'city') return bills.filter((b) => (b.city || UNKNOWN_CITY) === selection.value);
    return bills.filter((b) => b.party === selection.value);
  }, [bills, selection]);
  const shownTotal = shownBills.reduce((a, b) => a + b.amount, 0);
  const canLedger = !target || target.metric === 'total_sales';

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="target-drill-title"
        className="flex h-full w-full max-w-2xl flex-col bg-[var(--surface)] shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div className="min-w-0">
            {target && (
              <div className="break-words text-[11px] text-[var(--text-4)]">
                {target.scopeValue} · {metricLabel(target.metric)} · {fmtDate(target.periodStart)} – {fmtDate(target.periodEnd)}
              </div>
            )}
            <h3 id="target-drill-title" className="mt-0.5 text-[15px] font-semibold text-[var(--text)]">What's behind this number</h3>
          </div>
          <button type="button" className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={onClose} aria-label="Close">Close</button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4">
          {target && <NumberSummary target={target} count={count} countSub={countSub} countNoun={countNoun} listedTotal={listedTotal} />}

          {loading && <Loading />}
          {error && <ErrorState error={error} onRetry={reload} />}
          {data && !data.ok && <div className="text-sm text-[var(--bad)]">{data.error}</div>}

          {data?.ok && data.kind === 'app_orders' && (
            <section aria-label="Orders" className="space-y-3">
              <h4 className="text-[13px] font-semibold text-[var(--text)]">{countLabel(data.rows?.length || 0, 'app order', 'app orders')} counted</h4>
              <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                <table className="w-full text-xs">
                  <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[10.5px] uppercase tracking-wide text-[var(--text-4)]">
                    <th className="px-2 py-1.5 font-medium">Order #</th><th className="px-2 py-1.5 font-medium">Retailer</th><th className="px-2 py-1.5 font-medium">City</th>
                    <th className="px-2 py-1.5 font-medium">Date</th><th className="px-2 py-1.5 font-medium">Status</th><th className="px-2 py-1.5 text-right font-medium">Packed</th><th className="px-2 py-1.5 text-right font-medium">Amount</th>
                  </tr></thead>
                  <tbody>{(data.rows || []).map((r) => (
                    <tr key={r.orderNumber} className="border-b border-[var(--border-soft)] last:border-0">
                      <td className="px-2 py-1.5 font-medium">{r.orderNumber}</td><td className="px-2 py-1.5">{r.retailer}</td><td className="px-2 py-1.5 text-[var(--text-3)]">{r.city || '—'}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-[var(--text-3)]">{fmtDate(r.date)}</td><td className="px-2 py-1.5">{r.status}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-3)]">{r.totalQty != null ? `${r.packedQty}/${r.totalQty}` : '—'}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.amount)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              {!!(data.deductions || []).length && (
                <div>
                  <h4 className="mb-1.5 text-[13px] font-semibold text-[var(--bad)]">Deducted: Tally credit notes (replacements and returns)</h4>
                  <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                    <table className="w-full text-xs">
                      <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[10.5px] uppercase tracking-wide text-[var(--text-4)]">
                        <th className="px-2 py-1.5 font-medium">Voucher #</th><th className="px-2 py-1.5 font-medium">Party</th><th className="px-2 py-1.5 font-medium">Date</th><th className="px-2 py-1.5 text-right font-medium">Amount</th>
                      </tr></thead>
                      <tbody>{(data.deductions || []).map((d, i) => (
                        <tr key={i} className="border-b border-[var(--border-soft)] last:border-0">
                          <td className="px-2 py-1.5 font-medium">{d.voucherNumber}</td><td className="px-2 py-1.5">{d.party}</td>
                          <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-[var(--text-3)]">{fmtDate(d.date)}</td><td className="px-2 py-1.5 text-right tabular-nums text-[var(--bad)]">−{inr(d.amount)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
              )}
              {data.netAmount != null && (
                <dl className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs tabular-nums">
                  <div className="flex justify-between"><dt>Gross</dt><dd>{inr(data.grossAmount || 0)}</dd></div>
                  <div className="flex justify-between text-[var(--bad)]"><dt>Less: replacements (credit notes)</dt><dd>−{inr(data.deductionAmount || 0)}</dd></div>
                  <div className="mt-1 flex justify-between border-t border-[var(--border)] pt-1 font-semibold"><dt>Net, the achieved amount on the card</dt><dd>{inr(data.netAmount)}</dd></div>
                </dl>
              )}
            </section>
          )}

          {data?.ok && data.kind === 'tally_bills' && (
            <>
              <RollupList title="By city" rows={data.byCity || []} total={billsTotal} limit={12} countNoun={countNoun}
                keyOf={(r) => r.city} labelOf={(r) => cityName(r.city)}
                hintOf={(r) => (r.city === UNKNOWN_CITY ? 'These parties have no city set on their ledger in Tally.' : null)}
                selected={selection?.kind === 'city' ? selection.value : null} onSelect={pick('city')} />
              <RollupList title="By party" rows={(data.byParty || []).slice(0, 20)} total={billsTotal} limit={10} countNoun={countNoun}
                keyOf={(r) => r.party || ''} labelOf={(r) => r.party || '—'}
                subOf={(r) => (r.city ? r.city : null)}
                selected={selection?.kind === 'party' ? selection.value : null} onSelect={pick('party')} />
              {(data.byParty || []).length > 20 && <p className="-mt-4 text-[11px] text-[var(--text-4)]">Top 20 of {(data.byParty || []).length.toLocaleString('en-IN')} parties. Every one is in the list below.</p>}

              <section aria-label={countNoun[1]}>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-[13px] font-semibold text-[var(--text)]">
                    {countNoun[1][0].toUpperCase() + countNoun[1].slice(1)} <span className="font-normal tabular-nums text-[var(--text-4)]">{shownBills.length.toLocaleString('en-IN')}{selection ? ` of ${bills.length.toLocaleString('en-IN')}` : ''} · {money(Math.round(shownTotal))}</span>
                  </h4>
                  {selection && (
                    <button type="button" className="chip cursor-pointer border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[11px] text-[var(--accent-text)]" onClick={() => setSelection(null)} aria-label="Clear the filter">
                      {selection.kind === 'city' ? cityName(selection.value) : selection.value} <span aria-hidden="true">×</span>
                    </button>
                  )}
                </div>
                {target?.metric !== 'collection' && (
                  <p className="mb-1.5 text-[11px] text-[var(--text-4)]">
                    {target?.metric === 'avatar_sales' ? 'Avatar items on each bill, before tax, as the target counts them.' : 'Item value of each bill before tax, as the target counts it.'}
                  </p>
                )}
                <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                  <table className="w-full text-xs">
                    <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[10.5px] uppercase tracking-wide text-[var(--text-4)]">
                      <th className="px-2 py-1.5 font-medium">Voucher #</th><th className="px-2 py-1.5 font-medium">Party</th><th className="hidden px-2 py-1.5 font-medium sm:table-cell">City</th>
                      <th className="px-2 py-1.5 font-medium">Date</th><th className="hidden px-2 py-1.5 font-medium sm:table-cell">Type</th><th className="px-2 py-1.5 text-right font-medium">Amount</th>
                    </tr></thead>
                    <tbody>{shownBills.slice(0, 200).map((b, i) => (
                      <tr key={i} className="border-b border-[var(--border-soft)] last:border-0">
                        <td className="whitespace-nowrap px-2 py-1.5 font-medium">{b.voucherNumber}</td><td className="max-w-[76px] break-words px-2 py-1.5 sm:max-w-[160px]">{b.party}</td><td className="hidden px-2 py-1.5 text-[var(--text-3)] sm:table-cell">{b.city || '—'}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-[var(--text-3)]">{fmtDate(b.date)}</td><td className="hidden whitespace-nowrap px-2 py-1.5 text-[var(--text-3)] sm:table-cell">{b.type}</td>
                        <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${b.amount < 0 ? 'text-[var(--bad)]' : ''}`}>{money(b.amount)}</td>
                      </tr>
                    ))}</tbody>
                    {!shownBills.length && <tbody><tr><td colSpan={6} className="px-2 py-3 text-center text-[var(--text-4)]">No {countNoun[1]} in this period.</td></tr></tbody>}
                  </table>
                </div>
                {shownBills.length > 200 && <p className="mt-1 text-[11px] text-[var(--text-4)]">Showing the first 200 of {shownBills.length.toLocaleString('en-IN')}.</p>}
              </section>
            </>
          )}

          <section aria-label="Ledger record" className="border-t border-[var(--border)] pt-4">
            <button type="button" aria-expanded={ledgerOpen} onClick={() => setLedgerOpen((v) => !v)}
              className="flex w-full items-baseline justify-between gap-2 text-left">
              <span>
                <span className="text-[13px] font-semibold text-[var(--text)]">Ledger record</span>
                <span className="ml-2 text-[11px] text-[var(--text-4)]">{canLedger ? 'The durable event log, with credit notes, reversals and corrections' : 'Kept for Total sales targets only'}</span>
              </span>
              <span className="shrink-0 text-[11px] text-[var(--accent-text)]">{ledgerOpen ? 'Hide' : 'Show'}</span>
            </button>
            {ledgerOpen && (
              <div className="mt-3 space-y-3">
                <TargetReconcilePanel id={id} />
                <TargetLedgerEventsPanel id={id} selection={selection} />
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  , document.body);
}
