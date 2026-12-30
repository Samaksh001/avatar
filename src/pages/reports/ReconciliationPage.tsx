import React, { useEffect, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { reportService } from '../../services';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { PageHeader } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { inrFull, numFmt, ymdToShort } from '../../utils/format';
import { IconSearch } from '../../components/ui/Icons';
import { inr, fmtDate } from '../retailer360/Retailer360Page';
import type { ReconciliationResult, ReconciliationRow, DateRange } from '../../types';
import type { RetailerRow, RetailerMismatch } from '../../types/retailer';
import { narrationColumn } from '../../components/records/Narration';

const SEVERITY_TONE: Record<string, string> = {
  Risk: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  'Needs Action': 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  Mismatch: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  Pending: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  OK: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
};

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="card p-3">
      <p className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</p>
      <p className={`mt-1 text-lg font-bold ${tone || 'text-[var(--text)]'}`}>{value}</p>
    </div>
  );
}

export default function ReconciliationPage() {
  const { firm, range } = useApp();
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<RetailerRow[]>([]);
  const [picked, setPicked] = useState<RetailerRow | null>(null);

  useEffect(() => {
    if (query.length < 2 || picked) { setOptions([]); return; }
    const t = setTimeout(() => { retailerRepo.list({ firm, search: query, limit: 15 }).then((r) => setOptions(r.rows || [])); }, 250);
    return () => clearTimeout(t);
  }, [query, picked, firm]);

  return (
    <div className="space-y-4">
      <PageHeader title="Retailer Reconciliation"
        subtitle="Does everything line up for this retailer? Sales, orders, dispatch, outstanding, promises, shortages and visits, cross-checked against each other." />

      <div className="card p-4">
        <p className="label mb-1">Retailer</p>
        <div className="relative max-w-md">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-4)]" width={16} height={16} />
          <input className="input w-full pl-8" placeholder="Type at least 2 letters of a retailer name…" value={query}
            onChange={(e) => { setQuery(e.target.value); setPicked(null); }} />
          {options.length > 0 && !picked && (
            <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-pop">
              {options.map((o) => (
                <button key={o.id} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[var(--surface-3)]"
                  onClick={() => { setPicked(o); setQuery(o.ledgerName); setOptions([]); }}>
                  <span>{o.ledgerName}</span>
                  <span className="text-xs text-[var(--text-4)]">{o.firm}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {!picked
        ? <EmptyState title="No retailer selected" message="Search and pick a retailer above to run the reconciliation." />
        : <RetailerReconciliation retailer={picked} firm={firm} range={range} />}
    </div>
  );
}

function RetailerReconciliation({ retailer, firm, range }: { retailer: RetailerRow; firm: string; range: DateRange | null }) {
  const { data, loading, error, reload } = useAsync(() => retailerRepo.detail(retailer.id), [retailer.id]);
  const [showAudit, setShowAudit] = useState(false);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || !data.ok) return <EmptyState title="No data" message="Could not load this retailer." />;

  const r = data.retailer;
  const p = data.pending;
  const appOrders = p.dispatch.filter((d) => d.source === 'app');
  const dispatchedCount = p.dispatch.filter((d) => ['Dispatched', 'In Transport', 'Delivered'].includes(d.status)).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <Stat label="Total Sales" value={inr(r.totalSales)} />
        <Stat label="Orders (Tally + App)" value={String((data.orders?.length || 0) + appOrders.length)} />
        <Stat label="Orders Dispatched" value={String(dispatchedCount)} />
        <Stat label="Pending Dispatch" value={String(p.pendingDispatchCount)} tone={p.pendingDispatchCount > 0 ? 'text-amber-600 dark:text-amber-400' : undefined} />
        <Stat label="Shortage Value" value={inr(p.shortageValue)} tone={p.shortageValue > 0 ? 'text-red-600 dark:text-red-400' : undefined} />
        <Stat label="Outstanding" value={inr(r.outstanding)} tone={r.outstanding > 100000 ? 'text-red-600 dark:text-red-400' : undefined} />
        <Stat label="Open Promises" value={String(p.openPromiseCount)} />
        <Stat label="Broken Promises" value={String(p.brokenPromiseCount)} tone={p.brokenPromiseCount > 0 ? 'text-red-600 dark:text-red-400' : undefined} />
        <Stat label="Last Visit" value={fmtDate(p.lastVisitDate)} />
        <Stat label="Last Sale" value={fmtDate(r.lastSaleDate)} />
      </div>

      <div className="card p-4">
        <div className="mb-2 text-sm font-semibold">Risk Flags — what doesn't line up</div>
        {data.mismatches.length === 0 ? (
          <div className="rounded bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">Nothing flagged — sales, orders, dispatch, outstanding, promises and visits all line up for this retailer.</div>
        ) : (
          <div className="space-y-1.5">
            {data.mismatches.map((m: RetailerMismatch, i: number) => (
              <div key={i} className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-2.5 text-sm">
                <div>
                  <div className="font-medium">{m.issue}</div>
                  <div className="text-xs text-[var(--text-4)]">{m.detail} · {m.source}</div>
                </div>
                <span className={`chip shrink-0 text-[11px] ${SEVERITY_TONE[m.severity] || SEVERITY_TONE.Pending}`}>{m.severity}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card overflow-hidden p-0">
          <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">Orders → Dispatch</div>
          {p.dispatch.length === 0 ? <div className="p-3 text-sm text-[var(--text-4)]">No orders in scope.</div> : (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-2 py-1.5">Order</th><th className="px-2 py-1.5">Source</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5 text-right">Pending Qty</th>
                </tr></thead>
                <tbody>{p.dispatch.slice(0, 30).map((d) => (
                  <tr key={d.source + d.orderNumber} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-2 py-1">{d.orderVoucherNo}</td>
                    <td className="px-2 py-1">{d.source === 'app' ? 'App' : 'Tally'}</td>
                    <td className="px-2 py-1">{d.status}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{d.pendingQty}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card overflow-hidden p-0">
          <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">Shortage vs Recovery</div>
          {p.shortages.length === 0 ? <div className="p-3 text-sm text-[var(--text-4)]">No shortage lines for this retailer.</div> : (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-2 py-1.5">Item</th><th className="px-2 py-1.5">Order</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5 text-right">Value</th>
                </tr></thead>
                <tbody>{p.shortages.slice(0, 30).map((s, i) => (
                  <tr key={i} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-2 py-1">{s.item}</td><td className="px-2 py-1">{s.orderNumber}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{s.shortageQty}</td><td className="px-2 py-1 text-right tabular-nums">{inr(s.shortageValue)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card overflow-hidden p-0">
          <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">Outstanding vs Promises</div>
          {p.collectionPromises.length === 0 ? <div className="p-3 text-sm text-[var(--text-4)]">No collection promises recorded.</div> : (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-2 py-1.5">Promise Date</th><th className="px-2 py-1.5 text-right">Amount</th><th className="px-2 py-1.5">Status</th>
                </tr></thead>
                <tbody>{p.collectionPromises.slice(0, 30).map((pr) => (
                  <tr key={pr.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-2 py-1">{fmtDate(pr.promise_date.replace(/-/g, ''))}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{inr(pr.promise_amount)}</td>
                    <td className="px-2 py-1">{pr.liveStatus}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card overflow-hidden p-0">
          <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">Visit → Order Conversion</div>
          {p.visits.length === 0 ? <div className="p-3 text-sm text-[var(--text-4)]">No visits logged.</div> : (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Salesman</th><th className="px-2 py-1.5">Order?</th><th className="px-2 py-1.5">Reason if not</th>
                </tr></thead>
                <tbody>{p.visits.slice(0, 30).map((v) => (
                  <tr key={v.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-2 py-1">{fmtDate(v.visit_date)}</td><td className="px-2 py-1">{v.salesman}</td>
                    <td className="px-2 py-1">{v.order_created ? <span className="text-emerald-600 dark:text-emerald-400">Yes</span> : <span className="text-[var(--text-4)]">No</span>}</td>
                    <td className="px-2 py-1 text-[var(--text-4)]">{v.no_order_reason || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card p-0">
        <button className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold" onClick={() => setShowAudit((s) => !s)}>
          <span>Line-level voucher audit (advanced)</span>
          <span className="text-[var(--text-4)]">{showAudit ? '▲ Hide' : '▼ Show'}</span>
        </button>
        {showAudit && <div className="border-t border-[var(--border)] p-4"><LineLevelAudit firm={firm} ledger={r.ledgerName} range={range} /></div>}
      </div>
    </div>
  );
}

function LineLevelAudit({ firm, ledger, range }: { firm: string; ledger: string; range: DateRange | null }) {
  const [rootStockGroup, setRootStockGroup] = useState('');
  const [groupOptions, setGroupOptions] = useState<{ value: string; count: number }[]>([]);
  useEffect(() => { reportService.filterOptions(firm, 'rootStockGroup', '').then((r) => setGroupOptions(r.rows || [])); }, [firm]);
  const { data, loading, error, reload } = useAsync<ReconciliationResult>(
    () => reportService.reconciliation({ firm, range, ledger, rootStockGroup }), [firm, ledger, rootStockGroup, range],
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--text-4)]">Item-line-level proof — Gross Sales, Returns and Net Movement, with every included and excluded voucher line shown. For verifying data accuracy, not day-to-day use.</p>
      <div>
        <p className="label mb-1">Root Stock Group</p>
        <select className="input w-64" value={rootStockGroup} onChange={(e) => setRootStockGroup(e.target.value)}>
          <option value="">(All stock groups)</option>
          {groupOptions.map((o) => <option key={o.value} value={o.value}>{o.value} ({o.count})</option>)}
        </select>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && data.totals && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Gross Sales" value={inrFull(data.totals.grossSales)} />
            <Stat label="Returns (Credit Notes)" value={inrFull(data.totals.returns)} />
            <Stat label="Net Movement" value={inrFull(data.totals.netMovement)} tone="text-[var(--accent-text)]" />
            <Stat label="Vouchers / Lines in scope" value={`${numFmt(data.totals.voucherCount, 0)} / ${numFmt(data.totals.lineCount, 0)}`} />
          </div>
          <DataTable
            exportName={`reconciliation-${ledger}`}
            compareLabel={`Reconciliation — ${ledger}`}
            rows={data.rows}
            rowKey={(r: ReconciliationRow, i: number) => `${r.voucherId}-${r.itemName}-${i}`}
            initialSort={[{ id: 'date', desc: false }]}
            columns={[
              { key: 'date', header: 'Date', width: 95, render: (r: ReconciliationRow) => ymdToShort(r.date) },
              { key: 'voucherNo', header: 'Voucher No', width: 100 },
              narrationColumn,
              { key: 'itemName', header: 'Item' },
              { key: 'qty', header: 'Qty', align: 'right', render: (r: ReconciliationRow) => numFmt(r.qty) },
              { key: 'signedAmount', header: 'Signed Amount (pre-tax)', align: 'right', render: (r: ReconciliationRow) => <span className={r.signedAmount < 0 ? 'font-medium text-rose-600' : 'font-medium'}>{inrFull(r.signedAmount)}</span> },
              { key: 'included', header: 'In Scope', align: 'center', width: 70, render: (r: ReconciliationRow) => r.included ? <span className="text-emerald-600">✓</span> : <span className="text-[var(--text-4)]">✕</span> },
              { key: 'reason', header: 'Reason', width: 280 },
            ]}
          />
        </>
      )}
    </div>
  );
}
