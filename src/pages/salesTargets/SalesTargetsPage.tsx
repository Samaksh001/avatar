import { ownOr } from '../../app/company';
import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { salesTargetsRepo, salesmanChoices } from '../../data/repositories/salesTargetsRepo';
import { can } from '../../lib/permissions';
import { brandOfMetric, metricLabel, type SalesTargetRow, type TargetScopeType, type TargetMetric, type TargetCountStage } from '../../types/salesTargets';
import { fmtDate, inr } from '../retailer360/Retailer360Page';
import { BulkTargetSheet, SalesmanCard, firmName, useTargetFirm, groupBySalesman, sortTargets, type TargetSort } from './SalesmanTargets';
import { ExcelTargetButtons } from './ExcelTargets';
import { TargetDrilldownDrawer } from './TargetDrilldown';

type MetricChoice = 'total_sales' | 'avatar_sales' | 'collection' | 'brand';
const METRIC_CHOICES: { key: MetricChoice; label: string }[] = [
  { key: 'total_sales', label: 'Total Sales' }, { key: 'avatar_sales', label: 'Avatar Sales' },
  { key: 'brand', label: 'Sales of a brand…' }, { key: 'collection', label: 'Collection' },
];
const COUNT_STAGE_LABEL: Record<string, string> = {
  tally_sales: 'Real confirmed Tally sales (default)',
  order_created: 'App order created',
  packing_completed: 'Packing completed (real dispatch event)',
  approved: 'App order approved',
  dispatched: 'App order sent to dispatch',
};
const STATUS_TONE: Record<string, string> = {
  Achieved: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  'On Track': 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  Behind: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  'At Risk': 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  Missed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  'Not started': 'bg-[var(--surface-3)] text-[var(--text-3)]',
};
const toYmd = (dateInputValue: string) => dateInputValue.replace(/-/g, '');
const toDateInput = (ymd: string) => (ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : '');

function ProgressBar({ pct, status, expectedPct }: { pct: number; status: string; expectedPct?: number }) {
  const barTone: Record<string, string> = { Achieved: 'bg-emerald-500', 'On Track': 'bg-blue-500', Behind: 'bg-amber-500', 'At Risk': 'bg-red-500', Missed: 'bg-red-500' };
  return (
    <div className="relative h-2 w-full rounded-full bg-[var(--surface-3)]">
      <div className={`h-2 rounded-full ${barTone[status] || 'bg-[var(--text-4)]'}`} style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} />
      {expectedPct != null && expectedPct > 0 && expectedPct < 100 && <div aria-hidden="true" title="Where it should be by today" className="absolute -top-0.5 h-3 w-0.5 rounded bg-[var(--text-2)]" style={{ left: `${expectedPct}%` }} />}
    </div>
  );
}

function TargetForm({ firm: topFirm, target, onClose, onSaved }: { firm: string; target: SalesTargetRow | null; onClose: () => void; onSaved: () => void }) {
  const { firm, picker } = useTargetFirm(topFirm, target?.firm);
  const [scopeType, setScopeType] = useState<TargetScopeType>(target?.scopeType || 'salesman');
  const [scopeValue, setScopeValue] = useState(target?.scopeValue || '');
  const [metricChoice, setMetricChoice] = useState<MetricChoice>(target && brandOfMetric(target.metric) ? 'brand' : ((target?.metric as MetricChoice) || 'total_sales'));
  const [brand, setBrand] = useState(target ? brandOfMetric(target.metric) || '' : '');
  const metric: TargetMetric = metricChoice === 'brand' ? `brand:${brand}` : metricChoice;
  const [countStage, setCountStage] = useState<TargetCountStage>(target?.countStage || 'tally_sales');
  const [periodStart, setPeriodStart] = useState(toDateInput(target?.periodStart || ''));
  const [periodEnd, setPeriodEnd] = useState(toDateInput(target?.periodEnd || ''));
  const [targetAmount, setTargetAmount] = useState(target?.targetAmount ? String(target.targetAmount) : '');
  const [note, setNote] = useState(target?.note || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { data: salesmen } = useAsync(() => firm ? salesTargetsRepo.salesmen(firm) : Promise.resolve(null), [firm]);
  const { data: cities } = useAsync(() => firm ? salesTargetsRepo.cities(firm) : Promise.resolve(null), [firm]);
  const { data: brands } = useAsync(() => (firm && metricChoice === 'brand' ? salesTargetsRepo.brands(firm) : Promise.resolve(null)), [firm, metricChoice]);
  const options = scopeType === 'salesman' ? (salesmen?.rows || []) : (cities?.rows || []);
  const choices = salesmanChoices(salesmen);
  const [showOtherGroups, setShowOtherGroups] = useState(false);

  const save = async () => {
    setError('');
    if (!firm) { setError('Pick the company this target is for.'); return; }
    if (!scopeValue || !periodStart || !periodEnd || !targetAmount) { setError('All fields except note are required.'); return; }
    if (metricChoice === 'brand' && !brand) { setError('Pick the brand.'); return; }
    setSaving(true);
    try {
      const payload = { firm, scopeType, scopeValue, metric, periodStart: toYmd(periodStart), periodEnd: toYmd(periodEnd), targetAmount: Number(targetAmount), countStage, note: note || undefined };
      const res = target ? await salesTargetsRepo.update(target.id, payload) : await salesTargetsRepo.create(payload);
      if (!res.ok) { setError(res.error || 'Failed to save'); return; }
      onSaved(); onClose();
    } catch (e: any) { setError(e?.message || 'Not saved. Try again.'); } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-[26rem] rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-sm font-semibold">{target ? 'Edit Target' : 'Set a New Target'}</h3>
        <div className="space-y-2.5">
          {picker}
          <div className="flex gap-1.5">
            {(['salesman', 'city'] as TargetScopeType[]).map((s) => (
              <button key={s} className={`chip cursor-pointer flex-1 text-xs capitalize ${scopeType === s ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}
                onClick={() => { setScopeType(s); setScopeValue(''); }}>{s}-wise</button>
            ))}
          </div>
          <label className="block text-xs">{scopeType === 'salesman' ? 'Salesman' : 'City'}
            <select className="input mt-1 block w-full" value={scopeValue} onChange={(e) => setScopeValue(e.target.value)}>
              <option value="">Select…</option>
              {scopeType === 'salesman' ? (
                <>
                  {!!choices.people.length && (
                    <optgroup label="Salesmen">
                      {choices.people.map((p) => <option key={p.userId} value={p.group || ''}>{p.name} · {p.group}</option>)}
                    </optgroup>
                  )}
                  {!!choices.unlinked.length && (
                    <optgroup label="No Tally group linked yet (set it in People)">
                      {choices.unlinked.map((p) => <option key={p.userId} value="" disabled>{p.name}</option>)}
                    </optgroup>
                  )}
                  { }
                  {(() => {
                    const shown = showOtherGroups ? choices.otherGroups : choices.otherGroups.filter((o) => o === scopeValue);
                    return shown.length ? (
                      <optgroup label="Tally groups with no salesman login">
                        {shown.map((o) => <option key={o} value={o}>{o}</option>)}
                      </optgroup>
                    ) : null;
                  })()}
                </>
              ) : options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
            {scopeType === 'salesman' && <span className="mt-0.5 block text-[11px] text-[var(--text-4)]">The target counts the sales of the shops in that person's Tally group.</span>}
            {scopeType === 'salesman' && !!choices.otherGroups.length && (
              <label className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                <input type="checkbox" checked={showOtherGroups} onChange={(e) => setShowOtherGroups(e.target.checked)} />
                Also list the {choices.otherGroups.length} Tally groups with no salesman login
              </label>
            )}
          </label>
          <label className="block text-xs">Metric
            <select className="input mt-1 block w-full" value={metricChoice} onChange={(e) => setMetricChoice(e.target.value as MetricChoice)}>
              {METRIC_CHOICES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </label>
          {metricChoice === 'brand' && (
            <label className="block text-xs">Brand
              <select className="input mt-1 block w-full" value={brand} onChange={(e) => setBrand(e.target.value)}>
                <option value="">{brands ? 'Select…' : 'Loading brands…'}</option>
                {brand && !(brands?.rows || []).includes(brand) && <option value={brand}>{brand}</option>}
                {(brands?.rows || []).map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
              <span className="mt-0.5 block text-[11px] text-[var(--text-4)]">Its sales net of returns, counted from Tally like the other targets.</span>
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs">Period Start<input type="date" className="input mt-1 block w-full" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} /></label>
            <label className="block text-xs">Period End<input type="date" className="input mt-1 block w-full" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></label>
          </div>
          <label className="block text-xs">Target Amount (₹)<input type="number" className="input mt-1 block w-full" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} placeholder="e.g. 500000" /></label>
          <label className="block text-xs">Count it as fulfilled when…
            <select className="input mt-1 block w-full" value={countStage} onChange={(e) => setCountStage(e.target.value as TargetCountStage)}>
              {Object.entries(COUNT_STAGE_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            {countStage !== 'tally_sales' && metric !== 'total_sales' && (
              <span className="mt-0.5 block text-[11px] text-amber-600 dark:text-amber-400">This stage only works with the Total Sales metric — Avatar Sales / Collection targets always count real Tally sales regardless of this setting.</span>
            )}
          </label>
          <label className="block text-xs">Note (optional)<textarea className="input mt-1 block w-full" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        {error && <div className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</div>}
        <div className="mt-3 flex justify-end gap-2">
          <button className="btn-outline text-xs" onClick={onClose}>Cancel</button>
          <button className="btn-primary text-xs" disabled={saving} onClick={save}>{saving ? 'Saving…' : target ? 'Save changes' : 'Set target'}</button>
        </div>
      </div>
    </div>
  );
}

export default function SalesTargetsPage() {
  const { firm, companies } = useApp();
  const allFirms = firm === '__combined__';
  const { permissions, user } = useAuth();
  const canManage = can(permissions, 'manageTargets');
  const isAdmin = user?.role === 'Admin';
  const [scopeFilter, setScopeFilter] = useState<TargetScopeType | ''>('');
  const { data, loading, error, reload } = useAsync(() => salesTargetsRepo.list(firm, scopeFilter || undefined), [firm, scopeFilter]);
  const [drilldownId, setDrilldownId] = useState<number | null>(null);
  const closeDrilldown = useCallback(() => setDrilldownId(null), []);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SalesTargetRow | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [sort, setSort] = useState<TargetSort>('behind');
  const cityRows = sortTargets((data?.rows || []).filter((r) => r.scopeType !== 'salesman')
    .map((r) => ({ row: r, name: r.scopeValue, pct: Number(r.pct) || 0, from: r.periodStart, to: r.periodEnd })), sort).map((x) => x.row);

  const remove = async (id: number) => {
    const t = (data?.rows || []).find((r) => r.id === id);
    const what = t ? `the ${metricLabel(t.metric)} target of ${inr(t.targetAmount)} for ${t.scopeValue} (${fmtDate(t.periodStart)} – ${fmtDate(t.periodEnd)})` : 'this target';
    if (!window.confirm(`Delete ${what}? It cannot be brought back.`)) return;
    setDeleting(id);
    try { await salesTargetsRepo.remove(id); reload(); } finally { setDeleting(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{isAdmin ? 'Sales Targets' : 'My Targets'}</h1>
          <p className="text-sm text-[var(--text-4)]">
            {isAdmin
              ? `Set total sales, ${ownOr('Avatar sales, ')}any brand\'s sales, or collection targets by salesman or by city — progress is computed live from real Tally data, never guessed.`
              : 'Your live progress against the targets set for you — recomputed from real Tally data on every load.'}
          </p>
        </div>
        {canManage && (
          <div className="flex shrink-0 flex-wrap gap-2">
            <ExcelTargetButtons onImported={reload} />
            <button className="btn-outline text-sm" onClick={() => { setEditing(null); setFormOpen(true); }}>+ One target</button>
            <button className="btn-primary text-sm" onClick={() => setBulkOpen(true)}>Set for all salesmen</button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {isAdmin && (
          <>
            <button onClick={() => setScopeFilter('')} className={`chip cursor-pointer text-xs ${scopeFilter === '' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>All</button>
            <button onClick={() => setScopeFilter('salesman')} className={`chip cursor-pointer text-xs ${scopeFilter === 'salesman' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>Salesman-wise</button>
            <button onClick={() => setScopeFilter('city')} className={`chip cursor-pointer text-xs ${scopeFilter === 'city' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>City-wise</button>
          </>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-xs text-[var(--text-4)]">
          Sort
          <button onClick={() => setSort('behind')} title="Targets still running first, lowest % of target at the top" className={`chip cursor-pointer text-xs ${sort === 'behind' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>Behind first</button>
          <button onClick={() => setSort('name')} className={`chip cursor-pointer text-xs ${sort === 'name' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>By name</button>
        </span>
      </div>

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && data.rows.length === 0 && (
        <EmptyState title="No targets yet" message={isAdmin ? 'Set your first target with the button above.' : 'No targets have been set for you yet.'} />
      )}
      {data && data.rows.some((r) => r.scopeType === 'salesman') && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {groupBySalesman(data.rows, sort).map((g) => (
            <SalesmanCard firmLabel={allFirms ? firmName(g.firm, companies) : undefined} key={`${g.firm}|${g.salesman}|${g.from}|${g.to}`} group={g} canManage={canManage} deleting={deleting}
              onOpen={setDrilldownId} onEdit={(t) => { setEditing(t); setFormOpen(true); }} onDelete={remove} />
          ))}
        </div>
      )}
      {data && data.rows.some((r) => r.scopeType !== 'salesman') && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cityRows.map((r) => (
            <div key={r.id} className="card cursor-pointer space-y-2 p-4 hover:border-[var(--accent-border)]" onClick={() => setDrilldownId(r.id)}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] text-[var(--text-4)]">{allFirms ? `${firmName(r.firm, companies)} · ` : ''}{r.scopeType === 'salesman' ? 'Salesman' : 'City'} · {metricLabel(r.metric)}{r.countStage !== 'tally_sales' ? ` · ${COUNT_STAGE_LABEL[r.countStage]}` : ''}</div>
                  <div className="text-sm font-semibold">{r.scopeValue}</div>
                </div>
                <span className={`chip shrink-0 text-[11px] ${STATUS_TONE[r.status]}`}>{r.status}</span>
              </div>
              <ProgressBar pct={r.pct} status={r.status} expectedPct={r.expectedPct} />
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-[var(--text-2)]">{inr(r.actual)}</span>
                <span className="text-[var(--text-4)]">of {inr(r.targetAmount)} ({r.pct}%)</span>
              </div>
              <div className="text-[11px] text-[var(--text-4)]">
                {fmtDate(r.periodStart)} – {fmtDate(r.periodEnd)}{r.remaining > 0 ? ` · ${inr(r.remaining)} to go` : ''}
              </div>
              {r.expectedByToday != null && r.expectedPct != null && r.expectedPct > 0 && r.expectedPct < 100 && (
                <div className="text-[11px] text-[var(--text-3)]">
                  By today: {inr(r.expectedByToday)} ({Math.round(r.expectedPct)}% of the period) · {r.actual >= r.expectedByToday ? 'ahead' : `${inr(r.expectedByToday - r.actual)} behind`}
                </div>
              )}
              {r.pendingAppOrders > 0 && (
                <div className="text-[11px] text-amber-600 dark:text-amber-400" title="Orders created in this app don't count here yet — this progress only reflects real, confirmed Tally sales. It moves once the order is exported to Tally and the optional flag is cleared there.">
                  + {inr(r.pendingAppOrders)} in app orders not yet counted (needs Tally export + confirmation)
                </div>
              )}
              {(r.tallyOrders || 0) > 0 && (
                <div className="text-[11px] text-amber-600 dark:text-amber-400" title="Sales Orders entered directly in Tally for this salesman's retailers in this period. They count once billed.">
                  + {inr(r.tallyOrders || 0)} in Tally orders not yet billed
                </div>
              )}
              {r.note && <div className="text-[11px] text-[var(--text-3)]">{r.note}</div>}
              {canManage && (
                <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-2" onClick={(e) => e.stopPropagation()}>
                  <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => { setEditing(r); setFormOpen(true); }}>Edit</button>
                  <button className="btn-ghost px-1.5 py-0.5 text-xs text-red-600 dark:text-red-400" disabled={deleting === r.id} onClick={() => remove(r.id)}>{deleting === r.id ? 'Deleting…' : 'Delete'}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {bulkOpen && <BulkTargetSheet firm={firm} existing={data?.rows || []} onClose={() => setBulkOpen(false)} onSaved={reload} />}
      {formOpen && <TargetForm firm={firm} target={editing} onClose={() => setFormOpen(false)} onSaved={reload} />}
      {drilldownId != null && <TargetDrilldownDrawer id={drilldownId} target={data?.rows.find((r) => r.id === drilldownId)} onClose={closeDrilldown} />}
    </div>
  );
}
