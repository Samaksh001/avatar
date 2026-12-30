import React from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { dataQualityService } from '../../services';
import { PageHeader } from '../../components/filters/Filters';
import { Loading, ErrorState, WarningBanner } from '../../components/common/States';
import { isoToTimeAgo } from '../../utils/format';
import { IconShield, IconAlert, IconClock, IconDB } from '../../components/ui/Icons';

const COUNT_LABELS: [string, string][] = [
  ['ledger_groups', 'Ledger Groups'], ['voucher_types', 'Voucher Types'], ['ledgers', 'Ledgers'],
  ['ledger_report_balances', 'Ledger Balances'], ['receivables', 'Receivables'], ['payables', 'Payables'],
  ['stock_groups', 'Stock Groups'], ['stock_categories', 'Stock Categories'], ['units', 'Units'],
  ['godowns', 'Godowns'], ['stock_items', 'Stock Items'], ['price_levels', 'Price Levels'],
  ['vouchers', 'Vouchers'], ['sales_orders', 'Sales Orders'], ['voucher_items', 'Voucher Items'],
  ['bill_references', 'Bill References'], ['stock_batches', 'Stock Batches'], ['voucher_ledger_entries', 'Voucher Ledger Entries'],
  ['sales_order_items', 'Sales Order Items'], ['trial_balance_lines', 'Trial Balance Lines'], ['stock_summary_lines', 'Stock Summary'],
  ['cost_centres', 'Cost Centres'], ['cost_categories', 'Cost Categories'], ['purchase_orders', 'Purchase Orders'],
];

const VERDICT_STYLE: Record<string, string> = {
  OK: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REVIEW_REQUIRED: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  SYNCING: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  FAILED: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
};

export default function DataQualityPage() {
  const { firm } = useApp();
  const { data, loading, error, reload } = useAsync(() => dataQualityService.load(firm), [firm]);
  if (loading) return <Loading label="Auditing synced data…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <PageHeader title="Data Quality Report" subtitle="Sync verdicts, entity counts, skipped entities and warnings" />
      {(data?.companies || []).map((c: any) => (
        <div key={c.key} className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] p-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]"><IconDB width={18} height={18} /></span>
              <div>
                <h3 className="font-bold text-[var(--text)]">{c.company}</h3>
                <p className="flex items-center gap-2 text-xs text-[var(--text-4)]">
                  <IconClock width={12} height={12} /> Last synced {isoToTimeAgo(c.lastSyncedAt)} · DB {c.dbSizeMB} MB · {c.syncRun?.type || 'sync'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {c.failedTotal > 0 && <span className="chip bg-red-100 text-red-700">{c.failedTotal} failed</span>}
              <span className={`chip ${VERDICT_STYLE[c.verdict.code] || ''}`}><IconShield width={13} height={13} /> {c.verdict.code}</span>
            </div>
          </div>

          <div className="border-b border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm text-[var(--text-2)]">
            {c.verdict.note}
          </div>

          {c.freshness?.daysBehind > 2 && (
            <div className="border-b border-[var(--border)] bg-red-50 dark:bg-red-950/20 p-3 flex items-start gap-2 text-sm text-red-800 dark:text-red-300">
              <IconAlert width={15} height={15} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Voucher data is {c.freshness.daysBehind} day(s) behind</p>
                <p className="text-xs mt-0.5 opacity-90">
                  Last available voucher is dated {c.freshness.voucherMaxDate}. This usually means the latest sync attempt could not fetch the most recent date range
                  (see Sync History below for the exact reason) — not that data was deleted.
                </p>
              </div>
            </div>
          )}

          {c.reconciliation && (
            <div className="border-b border-[var(--border)] bg-amber-50 dark:bg-amber-950/20 p-3 flex items-start gap-2 text-sm text-amber-800 dark:text-amber-300">
              <IconAlert width={15} height={15} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Sync self-check flagged a reconciliation issue</p>
                <p className="text-xs mt-0.5 opacity-90">{c.reconciliation.error}</p>
              </div>
            </div>
          )}

          <div className="p-4">
            <p className="label mb-2">Synced entity counts</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
              {COUNT_LABELS.map(([key, label]) => {
                const v = c.counts[key];
                const zero = !v;
                return (
                  <div key={key} className={`rounded-lg border p-2.5 ${zero ? 'border-amber-200 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/20' : 'border-[var(--border)]'}`}>
                    <p className="text-[11px] text-[var(--text-4)]">{label}</p>
                    <p className={`text-base font-bold ${zero ? 'text-amber-600' : 'text-[var(--text)]'}`}>{v === null ? 'n/a' : (v || 0).toLocaleString('en-IN')}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {c.skipped?.length > 0 && (
            <div className="border-t border-[var(--border)] p-4">
              <p className="label mb-2 flex items-center gap-1.5"><IconAlert width={14} height={14} className="text-amber-500" /> Skipped entities (not fatal)</p>
              <ul className="space-y-1 text-sm">
                {c.skipped.map((s: any) => <li key={s.entity} className="text-[var(--text-2)]"><b>{s.entity}</b> — {s.reason}</li>)}
              </ul>
            </div>
          )}

          {c.hierarchy && <HierarchyDiagnostics h={c.hierarchy} />}

          {c.warnings?.length > 0 && (
            <div className="border-t border-[var(--border)] p-4">
              <WarningBanner warnings={c.warnings} />
            </div>
          )}

          {c.failedBatchDetail?.length > 0 && (
            <div className="border-t border-[var(--border)] p-4">
              <p className="label mb-2 flex items-center gap-1.5"><IconAlert width={14} height={14} className="text-red-500" /> Failed / partial batches this sync — exact reason</p>
              <div className="space-y-1.5">
                {c.failedBatchDetail.map((b: any, i: number) => (
                  <div key={i} className="rounded-lg border border-red-200 bg-red-50/60 dark:border-red-900/40 dark:bg-red-950/20 p-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text)]">{b.entity_type}</span>
                      <span className="chip bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300 text-xs">{b.status}</span>
                    </div>
                    <p className="text-xs text-[var(--text-2)] mt-1">{b.error_message || '—'}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {c.syncHistory?.length > 0 && (
            <div className="border-t border-[var(--border)] p-4">
              <p className="label mb-2">Sync History (tracked independently — survives the sync agent's own data wipes)</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase text-[var(--text-4)]">
                    <th className="py-1.5">Captured</th>
                    <th className="py-1.5">Status</th>
                    <th className="py-1.5 text-right">Vouchers</th>
                    <th className="py-1.5 text-right">Ledgers</th>
                    <th className="py-1.5 text-right">Stock Items</th>
                    <th className="py-1.5">Voucher Range</th>
                    <th className="py-1.5">Issue</th>
                  </tr></thead>
                  <tbody>
                    {c.syncHistory.map((h: any, i: number) => (
                      <tr key={i} className="border-t border-[var(--border)]">
                        <td className="py-1.5 text-xs text-[var(--text-3)] whitespace-nowrap">{(h.capturedAt || '').slice(0, 16).replace('T', ' ')}</td>
                        <td className="py-1.5">
                          <span className={`chip text-xs ${h.syncStatus === 'success' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'}`}>
                            {h.syncStatus || 'unknown'}
                          </span>
                        </td>
                        <td className="py-1.5 text-right tabular-nums">
                          {(h.counts.vouchers || 0).toLocaleString('en-IN')}
                          {h.deltas?.vouchers ? <DeltaTag v={h.deltas.vouchers} /> : null}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">
                          {(h.counts.ledgers || 0).toLocaleString('en-IN')}
                          {h.deltas?.ledgers ? <DeltaTag v={h.deltas.ledgers} /> : null}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">
                          {(h.counts.stock_items || 0).toLocaleString('en-IN')}
                          {h.deltas?.stock_items ? <DeltaTag v={h.deltas.stock_items} /> : null}
                        </td>
                        <td className="py-1.5 text-xs text-[var(--text-3)] whitespace-nowrap">{h.voucherMinDate} → {h.voucherMaxDate}</td>
                        <td className="py-1.5 text-xs text-amber-600 dark:text-amber-400 max-w-[240px] truncate">
                          {h.reconciliation?.error || (h.failedBatches?.length ? `${h.failedBatches.length} failed batch type(s)` : '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {c.batches?.length > 0 && (
            <div className="border-t border-[var(--border)] p-4">
              <p className="label mb-2">Sync batch summary (raw → parsed → normalized → saved)</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase text-[var(--text-4)]">
                    <th className="py-1.5">Entity</th><th className="py-1.5 text-right">Raw</th><th className="py-1.5 text-right">Parsed</th><th className="py-1.5 text-right">Normalized</th><th className="py-1.5 text-right">Saved</th><th className="py-1.5 text-right">Failed</th>
                  </tr></thead>
                  <tbody>
                    {c.batches.map((b: any) => (
                      <tr key={b.entity} className="border-t border-[var(--border)]">
                        <td className="py-1.5">{b.entity}</td>
                        <td className="py-1.5 text-right tabular-nums">{(b.raw || 0).toLocaleString('en-IN')}</td>
                        <td className="py-1.5 text-right tabular-nums">{(b.parsed || 0).toLocaleString('en-IN')}</td>
                        <td className="py-1.5 text-right tabular-nums">{(b.normalized || 0).toLocaleString('en-IN')}</td>
                        <td className="py-1.5 text-right tabular-nums">{(b.saved || 0).toLocaleString('en-IN')}</td>
                        <td className={`py-1.5 text-right tabular-nums ${b.failed ? 'font-semibold text-red-500' : ''}`}>{(b.failed || 0).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function DeltaTag({ v }: { v: number }) {
  if (!v) return null;
  const up = v > 0;
  return (
    <span className={`ml-1 text-[10px] font-semibold ${up ? 'text-emerald-600' : 'text-red-500'}`}>
      {up ? '▲' : '▼'}{Math.abs(v).toLocaleString('en-IN')}
    </span>
  );
}

function HierarchyDiagnostics({ h }: { h: any }) {
  const incomplete = (h.ledgerGroups.unresolvedParents > 0 || h.ledgerGroups.groupsWithParent === 0)
    || (h.stockGroups.unresolvedParents > 0 || h.stockGroups.groupsWithParent === 0);
  const Stat = ({ label, value, warn }: { label: string; value: any; warn?: boolean }) => (
    <div className="rounded-lg border border-[var(--border)] p-2.5">
      <p className="text-[11px] text-[var(--text-4)]">{label}</p>
      <p className={`text-base font-bold ${warn ? 'text-amber-600' : 'text-[var(--text)]'}`}>{value}</p>
    </div>
  );
  const Block = ({ title, g, withCount, ofTotal }: { title: string; g: any; withCount: number; ofTotal: number }) => (
    <div>
      <p className="mb-2 text-sm font-semibold text-[var(--text-2)]">{title}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Total groups" value={g.totalGroups.toLocaleString('en-IN')} />
        <Stat label="With parent" value={g.groupsWithParent.toLocaleString('en-IN')} />
        <Stat label="Root groups" value={g.rootGroups.toLocaleString('en-IN')} />
        <Stat label="Max depth" value={g.maxDepth} />
        <Stat label="Unresolved parents" value={g.unresolvedParents} warn={g.unresolvedParents > 0} />
        <Stat label="Mapped to a group" value={`${withCount.toLocaleString('en-IN')} / ${ofTotal.toLocaleString('en-IN')}`} />
      </div>
      {g.samplePaths?.length > 0 && (
        <div className="mt-2">
          <p className="text-[11px] text-[var(--text-4)]">Sample paths</p>
          <ul className="mt-1 space-y-0.5 font-mono text-xs text-[var(--text-2)]">
            {g.samplePaths.map((p: string, i: number) => <li key={i} className="truncate">{p}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
  return (
    <div className="space-y-4 border-t border-[var(--border)] p-4">
      <p className="label">Group Hierarchy Diagnostics</p>
      {incomplete && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <IconAlert width={15} height={15} className="mt-0.5 shrink-0" />
          <span>Some Tally group hierarchy data is unavailable. Fallback grouping is being used (root = direct group where the parent chain is missing).</span>
        </div>
      )}
      <Block title="Ledger Groups" g={h.ledgerGroups} withCount={h.ledgers.withParentOrRoot} ofTotal={h.ledgers.total} />
      <Block title="Stock Groups" g={h.stockGroups} withCount={h.stockItems.withParentOrRoot} ofTotal={h.stockItems.total} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-[var(--border)] p-2.5"><p className="text-[11px] text-[var(--text-4)]">Ledgers with direct group</p><p className="text-base font-bold">{h.ledgers.withDirect.toLocaleString('en-IN')} / {h.ledgers.total.toLocaleString('en-IN')}</p></div>
        <div className="rounded-lg border border-[var(--border)] p-2.5"><p className="text-[11px] text-[var(--text-4)]">Ledgers with parent/root</p><p className="text-base font-bold">{h.ledgers.withParentOrRoot.toLocaleString('en-IN')}</p></div>
        <div className="rounded-lg border border-[var(--border)] p-2.5"><p className="text-[11px] text-[var(--text-4)]">Items with direct group</p><p className="text-base font-bold">{h.stockItems.withDirect.toLocaleString('en-IN')} / {h.stockItems.total.toLocaleString('en-IN')}</p></div>
        <div className="rounded-lg border border-[var(--border)] p-2.5"><p className="text-[11px] text-[var(--text-4)]">Items with parent/root</p><p className="text-base font-bold">{h.stockItems.withParentOrRoot.toLocaleString('en-IN')}</p></div>
      </div>
    </div>
  );
}
