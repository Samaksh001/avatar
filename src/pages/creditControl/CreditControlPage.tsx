import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { canDecideCredit, canSetCreditLimit } from '../../lib/permissions';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState, TableSkeleton } from '../../components/common/States';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import type { OutstandingRiskRow, Promise as PromiseRow, PaymentHold } from '../../types/creditControl';
import { fmtDate, inr, encodeRetailerId } from '../retailer360/Retailer360Page';
import { historyAbout } from './historyAbout';
import { RetailerProfileDrawer } from '../retailer360/RetailerProfileDrawer';
import { owedNote } from '../../utils/format';
import { CreateHoldModal, CreatePromiseModal, holdSavedText } from '../../components/creditControl/CreditActionModals';
import { indiaDateLabel } from '../../utils/indiaDate';

const TABS = ['Outstanding Risk', 'Collection Promises', 'Payment Holds', 'Dashboard', 'Reliability', 'Settings', 'Audit Log'] as const;
const TAB_LABEL: Record<string, string> = { 'Outstanding Risk': 'Who owes', 'Collection Promises': 'Promises', 'Payment Holds': 'Holds', Dashboard: 'Summary', Reliability: 'Who keeps promises', Settings: 'Credit rules', 'Audit Log': 'History' };
type Tab = typeof TABS[number];

const KPI_TONES: Record<string, string> = {
  ink: 'var(--text)', blue: 'var(--info)', green: 'var(--ok)',
  red: 'var(--bad)', amber: 'var(--warn)', purple: 'var(--accent-text)',
};
function Kpi({ label, value, tone = 'ink', hint }: { label: string; value: string | number; tone?: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" title={hint}>
      <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-4)' }}>{label}</div>
      <div className="mt-1 text-xl font-semibold" style={{ color: KPI_TONES[tone] || KPI_TONES.ink }}>{value}</div>
    </div>
  );
}
function Bar({ rows, onClick }: { rows: { label: string; value: number }[]; onClick?: (label: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-1.5">
      {rows.map((r, i) => (
        <div key={r.label} onClick={() => onClick?.(r.label)}
          className={`group flex items-center gap-2 text-xs ${onClick ? 'cursor-pointer' : ''}`}>
          <div className="w-20 shrink-0 transition-colors" style={{ color: 'var(--text-3)' }}>{r.label}</div>
          <div className="h-3 flex-1 overflow-hidden rounded" style={{ background: 'var(--surface-3)' }}>
            <div data-grow="x" className="h-3 rounded transition-[filter]" style={{ width: `${(r.value / max) * 100}%`, background: 'var(--accent)', ['--grow-i' as any]: Math.min(i, 12) }} />
          </div>
          <div className="w-24 shrink-0 text-right tabular-nums" style={{ color: 'var(--text-2)' }}>{typeof r.value === 'number' && r.value > 1000 ? inr(r.value) : r.value}</div>
        </div>
      ))}
    </div>
  );
}

function actionTone(action: string) {
  if (action === 'Admin review') return 'var(--bad)';
  if (action === 'Require collection promise') return 'var(--warn)';
  if (action === 'Monitor') return 'var(--info)';
  return 'var(--ok)';
}

function ActionKpi({ label, value, count, tone, hint, sub, onClick }: { label: string; value: string | number; count?: number | null; tone?: string; hint?: string; sub?: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} disabled={!onClick} title={hint}
      className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors ${onClick ? 'cursor-pointer hover:bg-[var(--surface-2)]' : 'cursor-default'}`}>
      <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-4)' }}>{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: KPI_TONES[tone || 'ink'] }}>
        {count != null ? <AnimatedNumber value={count} format={() => String(value)} /> : value}
      </div>
      {sub && <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-3)' }}>{sub}</div>}
    </button>
  );
}

function Dashboard({ firm, onNavigate }: { firm: string; onNavigate: (tab: Tab, filter?: string) => void }) {
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.overview(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <ActionKpi label="Total Outstanding" value={inr(c.totalOutstanding)} tone="red" sub={owedNote(c)} onClick={() => onNavigate('Outstanding Risk')} />
        <ActionKpi label="Overdue Amount" value={inr(c.overdueAmount)} tone="red" hint="Bill-wise ageing, past its credit period" onClick={() => onNavigate('Outstanding Risk')} />
        <ActionKpi label="Retailers w/ Outstanding" value={c.retailersWithOutstanding ?? 0} onClick={() => onNavigate('Outstanding Risk')} />
        <ActionKpi label="Risky Retailers" value={c.riskyRetailers ?? 0} tone="amber" onClick={() => onNavigate('Outstanding Risk')} />
        <ActionKpi label="Active Holds" value={c.activeHolds ?? 0} tone="purple" onClick={() => onNavigate('Payment Holds')} />
        <ActionKpi label="Open Promises" value={c.openPromises ?? 0} tone="blue" onClick={() => onNavigate('Collection Promises')} />
        <ActionKpi label="Due Today" value={c.dueToday ?? 0} tone="amber" onClick={() => onNavigate('Collection Promises', 'due')} />
        <ActionKpi label="Overdue Promises" value={c.overduePromises ?? 0} tone="red" onClick={() => onNavigate('Collection Promises', 'overdue')} />
        <ActionKpi label="Broken Promises" value={c.brokenPromises ?? 0} tone="red" onClick={() => onNavigate('Collection Promises', 'broken')} />
        <ActionKpi label="Fulfilled Promises" value={c.fulfilledPromises ?? 0} tone="green" onClick={() => onNavigate('Collection Promises')} />
        <ActionKpi label="Fulfillment %" value={c.promiseFulfillmentPct != null ? `${c.promiseFulfillmentPct}%` : '—'} tone="green" />
        <ActionKpi label="Failed Promise Value" value={inr(c.failedPromiseValue)} tone="red" onClick={() => onNavigate('Collection Promises', 'broken')} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">Outstanding Ageing</div><Bar rows={data.ageingBuckets} onClick={(label) => onNavigate('Outstanding Risk', label)} /></div>
        <div className="card p-4"><div className="mb-2 text-sm font-semibold">Promise Status</div><Bar rows={data.promiseStatusSplit} onClick={(label) => onNavigate('Collection Promises', label)} /></div>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">Salesman Promise Performance</div>
        <SalesmanPerfTable rows={data.salesmanPerformance} />
      </div>
    </div>
  );
}

function SalesmanPerfTable({ rows }: { rows: { salesman: string; created: number; fulfilled: number; failed: number; fulfilledValue: number; failedValue: number; reliability: number | null }[] }) {
  if (rows.length === 0) return <p className="px-3 pb-3 text-sm text-[var(--text-4)]">No promises recorded yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
          <th className="px-3 py-2">Salesman</th><th className="px-2 py-2 text-right">Created</th><th className="px-2 py-2 text-right">Fulfilled</th>
          <th className="px-2 py-2 text-right">Failed</th><th className="px-2 py-2 text-right">Fulfilled ₹</th><th className="px-2 py-2 text-right">Failed ₹</th><th className="px-2 py-2 text-right">Reliability</th>
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.salesman} className="border-b border-[var(--border)] last:border-0">
            <td className="px-3 py-1.5">{r.salesman}</td><td className="px-2 py-1.5 text-right">{r.created}</td>
            <td className="px-2 py-1.5 text-right text-emerald-600 dark:text-emerald-400">{r.fulfilled}</td>
            <td className="px-2 py-1.5 text-right text-red-600 dark:text-red-400">{r.failed}</td>
            <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.fulfilledValue)}</td>
            <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.failedValue)}</td>
            <td className="px-2 py-1.5 text-right">{r.reliability != null ? `${r.reliability}%` : '—'}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

const ACTION_PRIORITY: Record<string, number> = { 'Admin review': 0, 'Require collection promise': 1, 'Monitor': 2, 'Allow order': 3 };
const ACTION_FILTERS = ['all', 'Admin review', 'Require collection promise', 'Monitor'] as const;

const AGEING_BUCKETS = ['0-30', '31-60', '61-90', '90+'] as const;

type RiskView = 'over' | 'old' | 'all';
export type LimitNotice = { text: string; undo?: () => Promise<void> };
function LimitCell({ row, canEdit, onSaved, onNotice }: { row: OutstandingRiskRow; canEdit: boolean; onSaved: (limit: number | null, manual: boolean) => void; onNotice?: (n: LimitNotice | null) => void }) {
  const [val, setVal] = useState(row.creditLimit != null ? String(Math.round(row.creditLimit)) : '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  React.useEffect(() => { setVal(row.creditLimit != null ? String(Math.round(row.creditLimit)) : ''); }, [row.creditLimit]);
  if (!row.retailerId) return <span className="text-xs text-[var(--text-4)]">—</span>;
  if (!canEdit) return <div className="text-right tabular-nums">{row.creditLimit != null ? inr(row.creditLimit) : <span className="text-xs text-[var(--text-4)]">no limit</span>}</div>;
  const reset = () => setVal(row.creditLimit != null ? String(Math.round(row.creditLimit)) : '');
  const write = async (limit: number | null, reason: string) => {
    await retailerRepo.setScoreOverride(row.retailerId!, { credit_limit: limit, reason, formula_limit: row.creditLimitComputed ?? null });
    onSaved(limit ?? row.creditLimitComputed ?? null, limit != null);
  };
  const save = async (next: string | null) => {
    const current = row.creditLimit != null ? String(Math.round(row.creditLimit)) : '';
    if (next !== null && next.trim() === current) return;
    const limit = next === null || next.trim() === '' ? null : Math.max(0, Number(next.replace(/[^\d.]/g, '')) || 0);
    const fromText = row.creditLimit != null ? inr(row.creditLimit) : 'no limit';
    const toText = limit == null ? `the formula (${row.creditLimitComputed != null ? inr(row.creditLimitComputed) : 'no limit'})` : inr(limit);
    const reason = window.prompt(`Change the credit limit of ${row.retailer} from ${fromText} to ${toText}?\nWhy? (kept in History)`);
    if (reason == null) { reset(); return; }
    if (!reason.trim()) { reset(); onNotice?.({ text: `Limit for ${row.retailer} not changed: write why.` }); return; }
    const prevManual = row.creditLimitManual ? (row.creditLimit ?? null) : null;
    setState('saving');
    try {
      await write(limit, reason.trim());
      setState('saved'); window.setTimeout(() => setState('idle'), 1200);
      onNotice?.({ text: `Limit for ${row.retailer} changed ${fromText} → ${toText}.`, undo: async () => { await write(prevManual, `Undo of: ${reason.trim()}`); } });
    } catch { setState('error'); reset(); onNotice?.({ text: `Could not change the limit for ${row.retailer}.` }); }
  };
  return (
    <div className="flex items-center justify-end gap-1">
      <span className="text-xs text-[var(--text-4)]">₹</span>
      <input value={val} inputMode="numeric" aria-label={`Credit limit for ${row.retailer}`}
        onChange={(e) => setVal(e.target.value.replace(/[^\d]/g, ''))}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setVal(row.creditLimit != null ? String(Math.round(row.creditLimit)) : ''); (e.target as HTMLInputElement).blur(); } }}
        onBlur={() => void save(val)}
        className={`w-28 rounded-lg border bg-[var(--surface)] px-2 py-1 text-right text-sm tabular-nums outline-none focus:border-[var(--accent)] ${state === 'error' ? 'border-[var(--bad)]' : state === 'saved' ? 'border-[var(--ok)]' : 'border-[var(--border)]'}`} />
      {row.creditLimitManual
        ? <button type="button" title="Go back to the formula" onClick={() => void save(null)} className="grid h-6 w-6 place-items-center rounded-full text-sm text-[var(--text-4)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]">×</button>
        : <span title="From the formula" className="w-6 text-center text-[10px] font-semibold uppercase text-[var(--text-4)]">auto</span>}
    </div>
  );
}

function OutstandingRisk({ firm, onPromise, onHold, onOpenRetailer, initialBucket, shop = '', refresh = 0, onNotice }: { firm: string; onPromise: (r: OutstandingRiskRow) => void; onHold: (r: OutstandingRiskRow) => void; onOpenRetailer: (firm: string, ledgerName: string) => void; initialBucket?: string; shop?: string; refresh?: number; onNotice?: (n: LimitNotice | null) => void }) {
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.outstandingRisk(firm), [firm, refresh]);
  const { user, permissions } = useAuth();
  const canHold = canDecideCredit(user, permissions);
  const canLimit = canSetCreditLimit(user, permissions);
  const [search, setSearch] = useState(shop);
  const [salesman, setSalesman] = useState('');
  const [view, setView] = useState<RiskView>(shop ? 'all' : initialBucket === '90+' ? 'old' : 'over');
  const [limits, setLimits] = useState<Record<string, { limit: number | null; manual: boolean }>>({});
  React.useEffect(() => { if (initialBucket === '90+') setView('old'); }, [initialBucket]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const k = (r: OutstandingRiskRow) => `${r.firm}::${r.retailer}`;
  const withLimit = data.rows.map((r) => (limits[k(r)] ? { ...r, creditLimit: limits[k(r)].limit, creditLimitManual: limits[k(r)].manual } : r));
  const owes = withLimit.filter((r) => r.outstanding > 0);
  const overdueOf = (r: OutstandingRiskRow) => Math.min(r.overdue || 0, Math.max(0, r.outstanding));
  const isOver = (r: OutstandingRiskRow) => r.creditLimit != null && r.outstanding > r.creditLimit;
  const isOld = (r: OutstandingRiskRow) => !!r.buckets && Number((r.buckets as any)['90+'] || 0) > 0;
  const groups: Record<RiskView, OutstandingRiskRow[]> = { over: owes.filter(isOver), old: owes.filter(isOld), all: owes };
  const sum = (list: OutstandingRiskRow[]) => list.reduce((n, r) => n + r.outstanding, 0);
  /** Only the part older than 90 days, never more than the shop owes. */
  const oldPart = (r: OutstandingRiskRow) => Math.min(Number((r.buckets as any)?.['90+'] || 0), Math.max(0, r.outstanding));
  const cardTotal = (v: RiskView) => (v === 'old' ? groups.old.reduce((n, r) => n + oldPart(r), 0) : sum(groups[v]));
  const salesmen = [...new Set(owes.map((r) => r.salesman).filter(Boolean))].sort();
  const q = search.trim().toLowerCase();
  const match = (r: OutstandingRiskRow) => (!salesman || r.salesman === salesman) && (!q || r.retailer.toLowerCase().includes(q));
  const inView = groups[view].filter(match);
  const fromAll = q && !inView.length && view !== 'all' ? owes.filter(match) : [];
  const owesNothing = q && !inView.length && !fromAll.length ? withLimit.filter((r) => r.outstanding <= 0 && match(r)) : [];
  const rows = (fromAll.length ? fromAll : inView)
    .sort((a, b) => view === 'over' && !fromAll.length ? (b.outstanding - (b.creditLimit || 0)) - (a.outstanding - (a.creditLimit || 0)) : b.outstanding - a.outstanding);
  const VIEWS: { key: RiskView; title: string; hint: string; tone: string }[] = [
    { key: 'over', title: 'Over their limit', hint: 'Owe more than their credit limit', tone: 'var(--bad)' },
    { key: 'old', title: 'Bills 90+ days old', hint: `Only the part over 90 days. These shops owe ${inr(sum(groups.old))} in all`, tone: 'var(--warn)' },
    { key: 'all', title: 'Everyone who owes', hint: 'All shops with a balance', tone: 'var(--text-2)' },
  ];
  const th = 'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]';
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        {VIEWS.map((v) => (
          <button key={v.key} type="button" onClick={() => setView(v.key)}
            className={`rounded-2xl border bg-[var(--surface)] p-4 text-left transition-shadow hover:shadow-[var(--sh-2)] ${view === v.key ? 'border-transparent ring-2 ring-[var(--accent)]' : 'border-[var(--border)]'}`}>
            <div className="text-sm font-semibold text-[var(--text)]">{v.title}</div>
            <div className="mt-1 flex items-baseline gap-2"><span className="text-2xl font-bold tabular-nums" style={{ color: groups[v.key].length ? v.tone : 'var(--text-4)' }}>{groups[v.key].length.toLocaleString('en-IN')}</span><span className="text-sm tabular-nums text-[var(--text-3)]">shops · {inr(cardTotal(v.key))}</span></div>
            <div className="mt-1 text-xs text-[var(--text-4)]">{v.hint}</div>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-64" placeholder="Find a shop" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input w-52" value={salesman} onChange={(e) => setSalesman(e.target.value)} aria-label="Salesman"><option value="">Every salesman</option>{salesmen.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <span className="ml-auto text-xs text-[var(--text-4)]">{canLimit ? 'Credit limit: type a number and press Enter · × goes back to the formula · as of' : 'As of'} {fmtDate(data.asOf)}</span>
      </div>
      {fromAll.length > 0 && <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm">
        "{search.trim()}" is not {view === 'over' ? 'over its limit' : 'in the 90+ days list'}; showing {fromAll.length === 1 ? 'it' : 'them'} from Everyone who owes.
        <button className="btn-ghost ml-2 text-xs" onClick={() => setView('all')}>Open Everyone who owes</button>
      </div>}
      <div className="card overflow-hidden p-0">
        <div className="max-h-[680px] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-[1] bg-[var(--surface-2)]"><tr>
              <th className={th}>Shop</th><th className={`${th} text-right`}>Owes</th><th className={`${th} text-right`}>Overdue</th><th className={th}>Oldest bill</th>
              <th className={`${th} text-right`}>Credit limit</th><th className={th}>Used</th><th className={th} />
            </tr></thead>
            <tbody>{rows.slice(0, 400).map((r) => {
              const used = r.creditLimit ? Math.round((r.outstanding / r.creditLimit) * 100) : null;
              return (
                <tr key={k(r)} className="border-t border-[var(--border)] hover:bg-[var(--surface-2)]">
                  <td className="min-w-[200px] px-3 py-2.5">
                    <button className="text-left font-semibold text-[var(--text)] hover:underline" onClick={() => onOpenRetailer(r.firm, r.retailer)}>{r.retailer}</button>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-4)]">
                      <span>{r.salesman || 'No salesman'}</span>
                      {r.openPromises > 0 && <span className="rounded-full bg-[var(--info-bg)] px-1.5 font-semibold text-[var(--info)]">{r.openPromises} promise{r.openPromises > 1 ? 's' : ''}</span>}
                      {r.brokenPromises > 0 && <span className="rounded-full bg-[var(--bad-bg)] px-1.5 font-semibold text-[var(--bad)]">{r.brokenPromises} broken</span>}
                      {r.activeHolds > 0 && <span className="rounded-full bg-[var(--warn-bg)] px-1.5 font-semibold text-[var(--warn)]">on hold</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(r.outstanding)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${overdueOf(r) > 0 ? 'text-[var(--bad)]' : 'text-[var(--text-4)]'}`}>{overdueOf(r) > 0 ? inr(overdueOf(r)) : '—'}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-xs text-[var(--text-3)]">{fmtDate(r.oldestBillDate)}</td>
                  <td className="px-3 py-2.5"><LimitCell row={r} canEdit={canLimit} onNotice={onNotice} onSaved={(limit, manual) => setLimits((m) => ({ ...m, [k(r)]: { limit, manual } }))} /></td>
                  <td className="px-3 py-2.5">
                    {used == null ? <span className="text-xs text-[var(--text-4)]">no limit</span> : (
                      <div className="flex w-28 items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)]"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, used)}%`, background: used > 100 ? 'var(--bad)' : used > 80 ? '#d68a12' : 'var(--ok)' }} /></span>
                        <span className={`w-10 text-right text-xs tabular-nums ${used > 100 ? 'font-bold text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>{used}%</span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <button className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-3)]" onClick={() => onPromise(r)}>Promise</button>
                    {canHold && <button className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--text-3)] hover:bg-[var(--surface-3)]" onClick={() => onHold(r)}>Hold</button>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
          {!rows.length && <div className="p-10 text-center text-sm text-[var(--text-4)]">{q
            ? (owesNothing.length ? `${owesNothing[0].retailer} owes nothing now.` : `No shop matching "${search.trim()}" owes money${salesman ? ` under ${salesman}` : ''}.`)
            : view === 'over' ? 'Nobody is over their limit.' : 'Nothing here.'}</div>}
        </div>
      </div>
    </div>
  );
}

const sameShop = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
function PaymentHolds({ firm, onOpenRetailer, shop = '' }: { firm: string; onOpenRetailer: (firm: string, ledgerName: string) => void; shop?: string }) {
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.holds(firm), [firm]);
  const { user, permissions } = useAuth();
  const canRelease = canDecideCredit(user, permissions);
  const [busyId, setBusyId] = useState<number | null>(null);
  const release = async (id: number, holdFirm: string) => { setBusyId(id); try { await creditControlRepo.releaseHold(id, holdFirm); reload();  } finally { setBusyId(null); } };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const holdRows = shop ? data.rows.filter((h: PaymentHold) => sameShop(h.retailer_ledger_name, shop)) : data.rows;
  return (
    <div className="card overflow-hidden p-0">
      <div className="px-3 py-2 text-xs text-[var(--text-4)]">{holdRows.length} holds</div>
      {holdRows.length === 0 && <p className="px-3 pb-3 text-sm text-[var(--text-4)]">{shop ? 'This shop has no payment holds.' : canRelease ? 'No payment holds yet. Put one on from Who owes.' : 'No payment holds.'}</p>}
      {holdRows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Retailer</th><th className="px-2 py-2">Order</th><th className="px-2 py-2">Reason</th>
              <th className="px-2 py-2 text-right">Outstanding</th><th className="px-2 py-2">Status</th><th className="px-2 py-2"></th>
            </tr></thead>
            <tbody>{holdRows.map((h: PaymentHold) => (
              <tr key={h.id} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5"><button className="text-left hover:underline" onClick={() => onOpenRetailer(h.firm, h.retailer_ledger_name)}>{h.retailer_ledger_name}</button>
                  <div className="text-[10px] text-[var(--text-4)]">{indiaDateLabel(h.created_at)}{h.created_by ? ` · by ${h.created_by}` : ''}</div></td><td className="px-2 py-1.5 text-xs">{h.order_ref || 'Whole shop'}</td>
                <td className="px-2 py-1.5 text-xs">{h.hold_reason}</td><td className="px-2 py-1.5 text-right tabular-nums">{inr(h.outstanding_amount)}</td>
                <td className="px-2 py-1.5"><span className={`chip text-[11px] ${h.hold_status === 'Active' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{h.hold_status}</span></td>
                <td className="px-2 py-1.5 text-right">{canRelease && h.hold_status === 'Active' && <button className="btn-ghost text-xs" disabled={busyId === h.id} onClick={() => release(h.id, h.firm)}>{busyId === h.id ? 'Releasing…' : 'Release'}</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const PROMISE_STATUSES = ['Open', 'Fulfilled', 'Partially Fulfilled', 'Failed', 'Cancelled'];
type PromiseFilter = 'all' | 'due' | 'overdue' | 'broken' | typeof PROMISE_STATUSES[number];
function Promises({ firm, initialFilter, onOpenRetailer, shop = '' }: { firm: string; initialFilter?: string; onOpenRetailer: (firm: string, ledgerName: string) => void; shop?: string }) {
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const [filter, setFilter] = useState<PromiseFilter>((initialFilter as PromiseFilter) || 'all');
  React.useEffect(() => { if (initialFilter) setFilter(initialFilter as PromiseFilter); }, [initialFilter]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const setStatus = async (id: number, promiseFirm: string, patch: Record<string, any>) => {
    setBusyId(id); setSaid(null);
    try {
      const r = await creditControlRepo.updatePromiseStatus(id, promiseFirm, patch);
      if (r && r.ok === false) setSaid({ ok: false, text: r.error || 'Could not change the promise.' });
      else { setSaid({ ok: true, text: r?.message || 'Saved.' }); reload(); }
    } catch (e: any) { setSaid({ ok: false, text: e?.message || 'Could not change the promise.' }); } finally { setBusyId(null); }
  };
  const cancel = (p: PromiseRow) => {
    const reason = window.prompt(`Cancel the promise of ${inr(p.promise_amount)} from ${p.retailer_ledger_name}?\nWhy? (for example: typed by mistake)`);
    if (reason == null) return;
    if (!reason.trim()) { setSaid({ ok: false, text: 'Write why the promise is cancelled.' }); return; }
    void setStatus(p.id, p.firm, { promise_status: 'Cancelled', cancel_reason: reason.trim() });
  };
  const { user, permissions } = useAuth();
  const canCheck = canDecideCredit(user, permissions);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState('');
  const checkNow = async () => {
    setChecking(true); setCheckMsg('');
    try { const r = await creditControlRepo.checkPromises(firm); setCheckMsg(`Checked. ${r.escalated ?? 0} marked not kept, ${r.reminded ?? 0} reminder${r.reminded === 1 ? '' : 's'} put on the salesmen's bell.`); reload(); }
    catch (e: any) { setCheckMsg(`Not checked: ${e?.message || e}`); }
    finally { setChecking(false); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  let rows = shop ? data.rows.filter((p) => sameShop(p.retailer_ledger_name, shop)) : data.rows;
  if (filter === 'due') rows = rows.filter((p) => p.liveStatus === 'Due Today');
  else if (filter === 'overdue') rows = rows.filter((p) => p.liveStatus === 'Overdue');
  else if (filter === 'broken') rows = rows.filter((p) => p.promise_status === 'Failed');
  else if (filter !== 'all') rows = rows.filter((p) => p.promise_status === filter);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {(['all', 'due', 'overdue', 'broken'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`chip cursor-pointer text-xs capitalize ${filter === f ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{f === 'due' ? 'Due Today' : f}</button>
        ))}
        <span className="mx-1 text-[var(--text-4)]">|</span>
        {PROMISE_STATUSES.map((s) => (
          <button key={s} onClick={() => setFilter(s)} className={`chip cursor-pointer text-xs ${filter === s ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{s}</button>
        ))}
        {canCheck && <button className="btn-ghost ml-auto text-xs" disabled={checking} onClick={checkNow} title="Match promises with Tally receipts and send today's in-app reminders">{checking ? 'Checking…' : 'Check promises now'}</button>}
      </div>
      {checkMsg && <p className="text-xs text-[var(--text-3)]">{checkMsg}</p>}
      {said && <div role="status" className={`rounded-lg border px-3 py-2 text-sm ${said.ok ? 'border-[var(--ok)] text-[var(--ok)]' : 'border-[var(--bad)] text-[var(--bad)]'}`}>{said.text}</div>}
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs text-[var(--text-4)]">{rows.length} promises</div>
        {rows.length === 0 && <p className="px-3 pb-3 text-sm text-[var(--text-4)]">No promises in this filter.</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-3 py-2">Retailer</th><th className="px-2 py-2">Taken by</th><th className="px-2 py-2 text-right">Amount</th>
                <th className="px-2 py-2">Promise Date</th><th className="px-2 py-2">Order</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Approval</th><th className="px-2 py-2"></th>
              </tr></thead>
              <tbody>{rows.map((p: PromiseRow) => (
                <tr key={p.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-3 py-1.5"><button className="text-left hover:underline" onClick={() => onOpenRetailer(p.firm, p.retailer_ledger_name)}>{p.retailer_ledger_name}</button></td>
                  { }
                  <td className="px-2 py-1.5 text-xs">{p.recordedBy || p.salesman || '—'}{p.recordedBy && p.salesman && p.recordedBy !== p.salesman ? <div className="text-[10px] text-[var(--text-4)]">Tally group: {p.salesman}</div> : null}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{inr(p.promise_amount)}
                    {p.balanceNow != null && <div className={`text-[10px] ${p.overBalance ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-4)]'}`}>{p.overBalance ? 'more than ' : ''}owes {inr(p.balanceNow)} now</div>}
                    {p.over_balance_reason ? <div className="max-w-40 truncate text-[10px] text-[var(--text-4)]" title={p.over_balance_reason}>Why: {p.over_balance_reason}</div> : null}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap text-xs">{fmtDate(String(p.promise_date || '').replace(/-/g, ''))}</td>
                  <td className="px-2 py-1.5 text-xs">{p.related_order || <span className="text-[var(--text-4)]">—</span>}{p.promise_note ? <div className="max-w-56 truncate text-[10px] text-[var(--text-4)]" title={p.promise_note}>{p.promise_note}</div> : null}</td>
                  <td className="px-2 py-1.5"><span className={`chip text-[11px] ${p.liveStatus === 'Overdue' || p.promise_status === 'Failed' ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' : p.promise_status === 'Fulfilled' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-[var(--surface-3)] text-[var(--text-2)]'}`}>{p.liveStatus}</span>
                    {p.suggestedFulfilled && <span className="ml-1 text-[10px] text-emerald-600 dark:text-emerald-400">receipt seen (₹{p.receiptSince?.toLocaleString('en-IN')})</span>}
                    {p.promise_status === 'Cancelled' && p.cancel_reason ? <div className="max-w-48 truncate text-[10px] text-[var(--text-4)]" title={p.cancel_reason}>{p.cancelled_by ? `${p.cancelled_by}: ` : ''}{p.cancel_reason}</div> : null}</td>
                  <td className="px-2 py-1.5 text-xs">{p.promise_status === 'Cancelled' ? '—' : p.approval_status}</td>
                  <td className="px-2 py-1.5 text-right whitespace-nowrap">
                    {canCheck && p.approval_status === 'Pending' && p.promise_status === 'Open' && <button className="btn-ghost px-1.5 py-0.5 text-xs" disabled={busyId === p.id} onClick={() => setStatus(p.id, p.firm, { approval_status: 'Approved' })}>Approve</button>}
                    {p.promise_status === 'Open' && <>
                      { }
                      {canCheck && <button className="btn-ghost px-1.5 py-0.5 text-xs text-emerald-600" disabled={busyId === p.id} onClick={() => setStatus(p.id, p.firm, { promise_status: 'Fulfilled', fulfilled_amount: p.promise_amount, fulfilled_date: new Date().toISOString() })}>Fulfilled</button>}
                      <button className="btn-ghost px-1.5 py-0.5 text-xs text-red-600" disabled={busyId === p.id} onClick={() => setStatus(p.id, p.firm, { promise_status: 'Failed', failure_reason: 'Not paid by promise date' })}>Failed</button>
                      {canCheck && <button className="btn-ghost px-1.5 py-0.5 text-xs text-[var(--text-3)]" disabled={busyId === p.id} title="A wrong entry: not counted as broken" onClick={() => cancel(p)}>Cancel</button>}
                    </>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Reliability({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.reliability(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="space-y-4">
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">Retailer Reliability</div>
        {data.rows.length === 0 && <p className="px-3 pb-3 text-sm text-[var(--text-4)]">No promise history yet.</p>}
        {data.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-3 py-2">Retailer</th><th className="px-2 py-2 text-right">Made</th><th className="px-2 py-2 text-right">Kept</th>
                <th className="px-2 py-2 text-right">Broken</th><th className="px-2 py-2 text-right">Avg Delay</th><th className="px-2 py-2 text-right">Reliability</th>
              </tr></thead>
              <tbody>{data.rows.map((r) => (
                <tr key={r.firm + r.retailer} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-3 py-1.5">{r.retailer}</td><td className="px-2 py-1.5 text-right">{r.made}</td>
                  <td className="px-2 py-1.5 text-right text-emerald-600 dark:text-emerald-400">{r.kept}</td>
                  <td className="px-2 py-1.5 text-right text-red-600 dark:text-red-400">{r.broken}</td>
                  <td className="px-2 py-1.5 text-right">{r.avgDelay}d</td>
                  <td className="px-2 py-1.5 text-right">{r.reliability != null ? `${r.reliability}%` : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card overflow-hidden p-0"><div className="px-3 py-2 text-sm font-semibold">Salesman Promise Performance</div><SalesmanPerfTable rows={data.salesmanPerformance} /></div>
    </div>
  );
}

function Settings() {
  const { user, permissions } = useAuth();
  const canEdit = canDecideCredit(user, permissions);
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.settings(), []);
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [saving, setSaving] = useState(false);
  React.useEffect(() => { if (data) setForm(data); }, [data]);
  const save = async () => { if (!form) return; setSaving(true); setProblem(''); try { await creditControlRepo.saveSettings(form); reload(); } catch (e: any) { setProblem(String(e?.message || e)); } finally { setSaving(false); } };
  const [problem, setProblem] = useState('');
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!form) return null;
  const numField = (key: string, label: string) => (
    <label className="text-xs">{label}<input type="number" disabled={!canEdit} className="input mt-1 block w-full" value={form[key] ?? ''} onChange={(e) => setForm((f) => ({ ...f!, [key]: Number(e.target.value) }))} /></label>
  );
  const boolField = (key: string, label: string) => (
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" disabled={!canEdit} checked={!!form[key]} onChange={(e) => setForm((f) => ({ ...f!, [key]: e.target.checked ? 1 : 0 }))} />{label}</label>
  );
  return (
    <div className="card max-w-2xl space-y-4 p-4">
      <p className="text-xs text-[var(--text-4)]">The rules Credit Control works by. {canEdit ? 'Changes apply to every company.' : 'Only the owner or a credit manager can change them.'}</p>
      <div className="grid grid-cols-2 gap-3">
        {numField('default_overdue_days', 'Default Overdue Days')}
        {numField('high_outstanding_threshold', 'High Outstanding Threshold (₹)')}
        {numField('require_promise_threshold', 'Require Promise Above (₹)')}
        {numField('reminder_days', 'Reminder Days Before Due')}
        {numField('escalation_days', 'Escalation Days After Due')}
      </div>
      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        {boolField('allow_salesman_release', 'Allow salesman to request release')}
        {boolField('require_accountant_approval', 'Require accountant approval')}
        {boolField('require_admin_for_risky', 'Require admin approval for risky retailers')}
        {boolField('auto_detect_fulfillment', 'Auto-detect promise fulfilment from receipts')}
      </div>
      {problem && <p role="alert" className="text-sm text-[var(--bad)]">{problem}</p>}
      {canEdit && <button className="btn-primary text-sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save credit rules'}</button>}
    </div>
  );
}

function AuditLog({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.auditLog(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="card overflow-hidden p-0">
      <div className="px-3 py-2 text-xs text-[var(--text-4)]">{data.rows.length} recent actions</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">When</th><th className="px-2 py-2">What</th><th className="px-2 py-2">Shop</th><th className="px-2 py-2">Who</th><th className="px-2 py-2">Note</th>
          </tr></thead>
          <tbody>{data.rows.map((a) => {
            const about = historyAbout(a);
            return (
              <tr key={a.id} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5 text-xs text-[var(--text-3)]">{new Date(a.created_at).toLocaleString('en-IN')}</td>
                <td className="px-2 py-1.5">{a.action}{about.change && <div className="text-xs tabular-nums text-[var(--text-2)]">{about.change}</div>}</td><td className="px-2 py-1.5 text-xs">{about.what}</td>
                <td className="px-2 py-1.5 text-xs">{a.author}</td><td className="px-2 py-1.5 text-xs text-[var(--text-3)]">{a.note}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}

export default function CreditControlPage({ only }: { only?: Tab } = {}) {
  const { firm } = useApp();
  const [params, setParams] = useSearchParams();
  const shop = (params.get('retailer') || '').trim();
  const sentView = params.get('view');
  const [tab, setTab] = useState<Tab>(only || (sentView === 'promises' ? 'Collection Promises' : sentView === 'holds' ? 'Payment Holds' : 'Outstanding Risk'));
  const showEveryShop = () => { const next = new URLSearchParams(params); next.delete('retailer'); next.delete('view'); setParams(next, { replace: true }); };
  const [promiseRow, setPromiseRow] = useState<OutstandingRiskRow | null>(null);
  const [holdRow, setHoldRow] = useState<OutstandingRiskRow | null>(null);
  const [bump, setBump] = useState(0);
  const [notice, setNotice] = useState<LimitNotice | null>(null);
  const [navFilter, setNavFilter] = useState<string | undefined>(undefined);
  const [openRetailerId, setOpenRetailerId] = useState<string | null>(null);
  const openRetailer = (retailerFirm: string, ledgerName: string) => setOpenRetailerId(encodeRetailerId(retailerFirm, ledgerName));

  const navigate = (t: Tab, filter?: string) => { setNavFilter(filter); setTab(t); };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{only === 'Collection Promises' ? 'Payment Promises' : 'Credit Control'}</h1>
        <p className="text-sm text-[var(--text-4)]">{only === 'Collection Promises'
          ? 'Every promise to pay -- taken with an order, on a call or by hand -- with its order, its date and whether it was kept.'
          : <>Who owes, who is over their limit, and promises and holds. From Tally; nothing here writes back to it.</>}</p>
      </div>
      {!only && <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{TAB_LABEL[t] || t}</button>
        ))}
      </div>}
      {shop && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm">
        <span>Showing <b>{shop}</b> only</span>
        <button className="btn-ghost text-xs" onClick={showEveryShop}>Show every shop</button>
      </div>}
      {notice && <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--ok)] bg-[var(--surface)] px-3 py-2 text-sm">
        <span>{notice.text}</span>
        {notice.undo && <button className="btn-ghost text-xs font-semibold" onClick={async () => {
          const undo = notice.undo!;
          try { await undo(); setNotice({ text: 'Undone.' }); setBump((b) => b + 1); } catch (e: any) { setNotice({ text: e?.message || 'Could not undo.' }); }
        }}>Undo</button>}
        <button className="btn-ghost ml-auto text-xs" aria-label="Close" onClick={() => setNotice(null)}>×</button>
      </div>}
      {tab === 'Dashboard' && <Dashboard key={bump} firm={firm} onNavigate={navigate} />}
      {tab === 'Outstanding Risk' && <OutstandingRisk key={shop} refresh={bump} onNotice={setNotice} firm={firm} onPromise={setPromiseRow} onHold={setHoldRow} onOpenRetailer={openRetailer} initialBucket={navFilter} shop={shop} />}
      {tab === 'Payment Holds' && <PaymentHolds key={bump} firm={firm} onOpenRetailer={openRetailer} shop={shop} />}
      {tab === 'Collection Promises' && <Promises key={bump} firm={firm} initialFilter={navFilter} onOpenRetailer={openRetailer} shop={shop} />}
      {tab === 'Reliability' && <Reliability key={bump} firm={firm} />}
      {tab === 'Settings' && <Settings key={bump} />}
      {tab === 'Audit Log' && <AuditLog key={bump} firm={firm} />}

      {promiseRow && <CreatePromiseModal row={promiseRow} onClose={() => setPromiseRow(null)} onCreated={(message) => { setNotice({ text: message || `Promise saved for ${promiseRow.retailer}.` }); setBump((b) => b + 1); }} />}
      { }
      {holdRow && <CreateHoldModal row={holdRow} onClose={() => setHoldRow(null)} onCreated={(r) => {
        const holdFirm = holdRow.firm;
        setNotice({ text: holdSavedText(r), undo: r?.id && !r.alreadyActive ? async () => { await creditControlRepo.releaseHold(r.id!, holdFirm); } : undefined });
        setBump((b) => b + 1);
      }} />}
      {openRetailerId && <RetailerProfileDrawer id={openRetailerId} onClose={() => setOpenRetailerId(null)} />}
    </div>
  );
}
