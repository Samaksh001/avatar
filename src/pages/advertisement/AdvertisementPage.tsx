import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { advertisementRepo } from '../../data/repositories/advertisementRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { can } from '../../lib/permissions';
import type { AdRequest } from '../../types/advertisement';
import { fmtDate, inr } from '../retailer360/Retailer360Page';

const TABS = ['Overview', 'Requests', 'Reports', 'Audit Log'] as const;
type Tab = typeof TABS[number];

function Kpi({ label, value, tone = 'ink' }: { label: string; value: string | number; tone?: string }) {
  const tones: Record<string, string> = {
    ink: 'text-[var(--text)]', green: 'text-emerald-600 dark:text-emerald-400',
    red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400',
  };
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tones[tone] || tones.ink}`}>{value}</div>
    </div>
  );
}
function StatusChip({ status }: { status: string }) {
  const tone: Record<string, string> = {
    Requested: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    Approved: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    Rejected: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    Hold: 'border border-[var(--border)] text-[var(--text-3)]',
    Issued: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    Completed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  };
  return <span className={`chip text-[11px] ${tone[status] || 'border border-[var(--border)] text-[var(--text-3)]'}`}>{status}</span>;
}

function OverviewTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => advertisementRepo.overview(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
      <Kpi label="Total Requests" value={c.totalRequests} />
      <Kpi label="Pending" value={c.pending} tone="amber" />
      <Kpi label="Approved" value={c.approved} tone="green" />
      <Kpi label="Rejected" value={c.rejected} tone={c.rejected > 0 ? 'red' : 'ink'} />
      <Kpi label="Hold" value={c.hold} tone="amber" />
      <Kpi label="Issued" value={c.issued} tone="green" />
      <Kpi label="Total Cost" value={inr(c.totalCost)} />
    </div>
  );
}

function CreateRequestForm({ firm: pageFirm, onCreated, onCancel }: { firm: string; onCreated: () => void; onCancel: () => void }) {
  const { companies } = useApp();
  const books = companies.filter((c) => c.key !== '__combined__');
  const [picked, setPicked] = useState('');
  const firm = pageFirm !== '__combined__' ? pageFirm : books.length === 1 ? books[0].key : picked;
  const { data: types } = useAsync(() => advertisementRepo.itemTypes(), []);
  const [form, setForm] = useState({ retailerLedgerName: '', itemType: '', reason: '', expectedBenefit: '', salesmanNote: '' });
  const [retailerSearch, setRetailerSearch] = useState('');
  const [retailerResults, setRetailerResults] = useState<{ ledgerName: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!retailerSearch.trim() || !firm) { setRetailerResults([]); return; }
    const t = setTimeout(() => { retailerRepo.list({ firm, search: retailerSearch, limit: 10 }).then((r) => setRetailerResults(r.rows)).catch(() => setRetailerResults([])); }, 250);
    return () => clearTimeout(t);
  }, [retailerSearch, firm]);

  const submit = async () => {
    setError(null);
    if (!firm) { setError('Pick the company first.'); return; }
    if (!form.retailerLedgerName || !form.itemType) { setError('Retailer and item type are required'); return; }
    setSaving(true);
    try { await advertisementRepo.create({ firm, ...form }); onCreated(); }
    catch (e: any) { setError(e.message || 'Failed to create request'); }
    finally { setSaving(false); }
  };

  return (
    <div className="card max-w-xl space-y-3 p-4">
      <div className="text-sm font-semibold">New Advertisement Request</div>
      {error && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      {pageFirm === '__combined__' && books.length > 1 && (
        <label className="block text-xs">Company
          <select className="input mt-1 block w-full" value={picked} onChange={(e) => { setPicked(e.target.value); setForm((f) => ({ ...f, retailerLedgerName: '' })); setRetailerSearch(''); setRetailerResults([]); }}>
            <option value="">Pick the company</option>
            {books.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        </label>
      )}
      <div className="relative">
        <label className="block text-xs">Retailer
          <input disabled={!firm} className="input mt-1 block w-full" value={form.retailerLedgerName || retailerSearch}
            onChange={(e) => { setRetailerSearch(e.target.value); setForm((f) => ({ ...f, retailerLedgerName: '' })); }} placeholder={firm ? 'Search…' : 'Pick the company first'} />
        </label>
        {retailerResults.length > 0 && !form.retailerLedgerName && (
          <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
            {retailerResults.map((r) => (
              <button key={r.ledgerName} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]"
                onClick={() => { setForm((f) => ({ ...f, retailerLedgerName: r.ledgerName })); setRetailerResults([]); setRetailerSearch(''); }}>{r.ledgerName}</button>
            ))}
          </div>
        )}
      </div>
      <label className="block text-xs">Item
        <select className="input mt-1 block w-full" value={form.itemType} onChange={(e) => setForm((f) => ({ ...f, itemType: e.target.value }))}>
          <option value="">— select —</option>
          {(types?.rows || []).map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
        </select>
      </label>
      <label className="block text-xs">Reason<textarea className="input mt-1 block w-full" rows={2} value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} /></label>
      <label className="block text-xs">Expected benefit<textarea className="input mt-1 block w-full" rows={2} value={form.expectedBenefit} onChange={(e) => setForm((f) => ({ ...f, expectedBenefit: e.target.value }))} /></label>
      <label className="block text-xs">Note<textarea className="input mt-1 block w-full" rows={2} value={form.salesmanNote} onChange={(e) => setForm((f) => ({ ...f, salesmanNote: e.target.value }))} /></label>
      <div className="flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onCancel}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={submit}>{saving ? 'Submitting…' : 'Submit request'}</button></div>
    </div>
  );
}

function DecisionPanel({ request, onChanged }: { request: AdRequest; onChanged: () => void }) {
  const { data: ctx } = useAsync(() => advertisementRepo.decisionContext(request.id, request.firm), [request.id, request.firm]);
  const [note, setNote] = useState('');
  const [shopMessage, setShopMessage] = useState('');
  const [cost, setCost] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (job: () => Promise<unknown>) => {
    setError('');
    if (cost !== '' && !(Number.isFinite(cost) && cost >= 0)) { setError('Cost must be 0 or more.'); return; }
    setBusy(true);
    try { await job(); onChanged(); } catch (e: any) { setError(e?.message || 'That did not save. Try again.'); } finally { setBusy(false); }
  };
  const decide = (status: 'Approved' | 'Rejected' | 'Hold') => run(() => advertisementRepo.decide(request.id, request.firm, status, note || undefined, cost === '' ? undefined : Number(cost), shopMessage.trim() || undefined));
  const issue = () => run(() => advertisementRepo.markIssued(request.id, request.firm, cost === '' ? undefined : Number(cost)));
  const complete = () => run(() => advertisementRepo.markCompleted(request.id, request.firm));
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
      {ctx?.retailer && (
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div><span className="text-[var(--text-4)]">Importance: </span>{ctx.retailer.importanceLevel}</div>
          <div><span className="text-[var(--text-4)]">Payment behavior: </span>{ctx.retailer.creditBehavior}</div>
          <div><span className="text-[var(--text-4)]">Total sales: </span>{inr(ctx.retailer.totalSales)}</div>
          <div><span className="text-[var(--text-4)]">Avatar %: </span>{ctx.retailer.avatarPenetration}%</div>
        </div>
      )}
      {error && <div role="alert" className="text-xs text-[var(--bad)]">{error}</div>}
      {(request.status === 'Requested' || request.status === 'Hold') && (
        <div className="flex flex-wrap items-center gap-2">
          <input className="input w-24 text-xs" type="number" min={0} placeholder="Cost ₹" value={cost} onChange={(e) => setCost(e.target.value === '' ? '' : Number(e.target.value))} />
          <input className="input flex-1 text-xs" placeholder="Decision note (office only)" aria-label="Decision note, office only" value={note} onChange={(e) => setNote(e.target.value)} />
          <input className="input flex-1 text-xs" placeholder="Message for the shop (the shop reads this in its app)" aria-label="Message for the shop, read in its app" value={shopMessage} onChange={(e) => setShopMessage(e.target.value)} />
          <button disabled={busy} className="btn-primary px-2 py-1 text-xs" onClick={() => decide('Approved')}>Approve</button>
          {request.status !== 'Hold' && <button disabled={busy} className="btn-outline px-2 py-1 text-xs" onClick={() => decide('Hold')}>Hold</button>}
          <button disabled={busy} className="btn-outline px-2 py-1 text-xs text-red-600" onClick={() => decide('Rejected')}>Reject</button>
        </div>
      )}
      {request.status === 'Approved' && (
        <div className="flex items-center gap-2">
          <input className="input w-24 text-xs" type="number" min={0} placeholder="Cost ₹" value={cost} onChange={(e) => setCost(e.target.value === '' ? '' : Number(e.target.value))} />
          <button disabled={busy} className="btn-primary px-2 py-1 text-xs" onClick={issue}>Mark issued</button>
        </div>
      )}
      {request.status === 'Issued' && <button disabled={busy} className="btn-primary px-2 py-1 text-xs" onClick={complete}>Mark completed</button>}
    </div>
  );
}

function RequestsTab({ firm, focusShop = '', focusItem = '' }: { firm: string; focusShop?: string; focusItem?: string }) {
  const { permissions } = useAuth();
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useAsync(() => advertisementRepo.list({ firm, status: status || undefined }), [firm, status]);
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const canDecide = can(permissions, 'approveAdvertisement');
  const focused = React.useRef(false);
  useEffect(() => {
    if (focused.current || !focusShop || !data?.rows?.length) return;
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const hit = data.rows.filter((r) => same(r.retailer_ledger_name || '', focusShop) && (!focusItem || same(r.item_type || '', focusItem)))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    if (!hit) return;
    focused.current = true;
    setExpanded(hit.id);
    window.setTimeout(() => document.getElementById(`ad-request-${hit.id}`)?.scrollIntoView({ block: 'center' }), 50);
  }, [data, focusShop, focusItem]);
  return (
    <div className="space-y-3">
      {!creating && <button className="btn-primary text-sm" onClick={() => setCreating(true)}>+ New request</button>}
      {creating && <CreateRequestForm firm={firm} onCreated={() => { setCreating(false); reload(); }} onCancel={() => setCreating(false)} />}
      <div className="flex flex-wrap gap-1.5">
        {['', 'Requested', 'Approved', 'Hold', 'Rejected', 'Issued', 'Completed'].map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`chip cursor-pointer text-xs ${status === s ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{s || 'All'}</button>
        ))}
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="space-y-2">
          {data.rows.map((r) => (
            <div key={r.id} id={`ad-request-${r.id}`} className="card p-3">
              <button className="flex w-full items-center justify-between text-left" onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
                <div>
                  <div className="text-sm font-medium">{r.item_type} — {r.retailer_ledger_name}</div>
                  { }
                  <div className="text-xs text-[var(--text-4)]">{r.salesman || r.requested_by_name || '—'} · {fmtDate(r.created_at)}{r.cost ? ` · ${inr(r.cost)}` : ''}</div>
                </div>
                <StatusChip status={r.status} />
              </button>
              {expanded === r.id && (
                <div className="mt-2 space-y-1 text-xs text-[var(--text-3)]">
                  {r.reason && <div><span className="text-[var(--text-4)]">Reason: </span>{r.reason}</div>}
                  {r.expected_benefit && <div><span className="text-[var(--text-4)]">Expected benefit: </span>{r.expected_benefit}</div>}
                  {r.salesman_note && <div><span className="text-[var(--text-4)]">Note: </span>{r.salesman_note}</div>}
                  {r.admin_decision_note && <div><span className="text-[var(--text-4)]">Admin note: </span>{r.admin_decision_note}</div>}
                  {r.shop_message && <div><span className="text-[var(--text-4)]">Message for the shop: </span>{r.shop_message}</div>}
                  {canDecide && <DecisionPanel request={r} onChanged={reload} />}
                </div>
              )}
            </div>
          ))}
          {data.rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No requests in this view.</div>}
        </div>
      )}
    </div>
  );
}

function ReportsTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => advertisementRepo.reports(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">By who asked</div>
        <div className="space-y-1 p-3 text-xs">{data.salesmanWise.map((s) => (
          <div key={s.salesman} className="flex justify-between"><span className="text-[var(--text-3)]">{s.salesman}</span><span className="tabular-nums">{s.approved}/{s.requests} · {inr(s.cost)}</span></div>
        ))}</div>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">Retailer-wise</div>
        <div className="space-y-1 p-3 text-xs">{data.retailerWise.slice(0, 15).map((r) => (
          <div key={r.retailer} className="flex justify-between"><span className="text-[var(--text-3)]">{r.retailer}</span><span className="tabular-nums">{r.requests} · {inr(r.cost)}</span></div>
        ))}</div>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">City-wise</div>
        <div className="space-y-1 p-3 text-xs">{data.cityWise.map((c) => (
          <div key={c.city} className="flex justify-between"><span className="text-[var(--text-3)]">{c.city}</span><span className="tabular-nums">{c.requests} · {inr(c.cost)}</span></div>
        ))}</div>
      </div>
    </div>
  );
}

function AuditLogTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => advertisementRepo.auditLog(firm, 200), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">When</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Author</th>
          </tr></thead>
          <tbody>{(data?.rows || []).map((r: any) => (
            <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5 text-xs">{new Date(r.created_at).toLocaleString('en-IN')}</td>
              <td className="px-2 py-1.5">{r.action}</td><td className="px-2 py-1.5 text-xs">{r.author}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

export default function AdvertisementPage() {
  const { firm } = useApp();
  const { permissions } = useAuth();
  const [params, setParams] = useSearchParams();
  const visibleTabs = TABS.filter((t) => t !== 'Audit Log' || can(permissions, 'viewAuditLogs'));
  // The tab is in the address, so a refresh or a shared link opens the same tab.
  const linkedTab = params.get('tab') as Tab | null;
  const tab: Tab = linkedTab && visibleTabs.includes(linkedTab) ? linkedTab : 'Overview';
  const setTab = (t: Tab) => setParams((q) => { const n = new URLSearchParams(q); if (t === 'Overview') n.delete('tab'); else n.set('tab', t); return n; }, { replace: true });
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Advertisement Requests</h1>
        <p className="text-sm text-[var(--text-4)]">Board, shirt, pen, gift, and display material requests — request, decide, issue, complete.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {visibleTabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'Overview' && <OverviewTab firm={firm} />}
      {tab === 'Requests' && <RequestsTab firm={firm} focusShop={params.get('shop') || ''} focusItem={params.get('item') || ''} />}
      {tab === 'Reports' && <ReportsTab firm={firm} />}
      {tab === 'Audit Log' && <AuditLogTab firm={firm} />}
    </div>
  );
}
