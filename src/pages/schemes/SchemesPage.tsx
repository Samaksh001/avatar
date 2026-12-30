import React, { useState } from 'react';
import { roleText } from '../../../server/lib/companyProfileCore.mjs';
import { useApp } from '../../app/store';
import { useNamedFirmOptions } from '../../app/firmScope';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { schemeRepo } from '../../data/repositories/schemeRepo';
import { ChatPhotoLink } from '../../components/chat/ChatImage';
import { taskRepo } from '../../data/repositories/taskRepo';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { useSearch } from '../../mobile/useSearch';
import { can } from '../../lib/permissions';
import type { Scheme, SchemeItem, SchemeNotice } from '../../types/scheme';
import { fmtDate, inr } from '../retailer360/Retailer360Page';
import { ShopsNotBuying } from './ShopsNotBuying';

const TABS = ['Overview', 'Schemes', 'Notice Board', 'Audit Log'] as const;
type Tab = typeof TABS[number];

function ymdToInput(ymd: string) { return ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : ''; }
function inputToYmd(v: string) { return v.replace(/-/g, ''); }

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
    'Fully Verified': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    Disputed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    Rejected: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    Returned: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    'Pending Salesman Verification': 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    'Billed but not sent': 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    Billed: 'border border-[var(--border)] text-[var(--text-3)]',
    Active: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    Completed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    Failed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  };
  return <span className={`chip text-[11px] ${tone[status] || 'border border-[var(--border)] text-[var(--text-3)]'}`}>{status}</span>;
}

function OverviewTab({ firm, onOpen }: { firm: string; onOpen: (id: number) => void }) {
  const { data, loading, error, reload } = useAsync(() => schemeRepo.overview(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Kpi label="Active Schemes" value={c.activeSchemes} tone="green" />
        <Kpi label="Completed" value={c.completedSchemes} tone="green" />
        <Kpi label="Failed" value={c.failedSchemes} tone="red" />
        <Kpi label="Disputed Items" value={c.totalDisputed} tone={c.totalDisputed > 0 ? 'red' : 'ink'} />
        <Kpi label="Pending Salesman Verification" value={c.totalPendingVerification} tone={c.totalPendingVerification > 0 ? 'amber' : 'ink'} />
      </div>
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Scheme</th><th className="px-2 py-2">Firm</th><th className="px-2 py-2">Window</th>
              <th className="px-2 py-2 text-right">Completion</th><th className="px-2 py-2">Status</th><th className="px-2 py-2 text-right">Days Left</th>
              <th className="px-2 py-2 text-right">Disputed</th><th className="px-2 py-2 text-right">Pending Verif.</th>
            </tr></thead>
            <tbody>{data.schemes.map((s) => (
              <tr key={s.id} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]" onClick={() => onOpen(s.id)}>
                <td className="px-3 py-1.5 font-medium">{s.name}</td><td className="px-2 py-1.5 text-xs">{s.firm === '__combined__' ? 'Both' : s.firm}</td>
                <td className="px-2 py-1.5 text-xs">{fmtDate(s.startDate)} – {fmtDate(s.endDate)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{s.overallCompletionPct}%</td>
                <td className="px-2 py-1.5"><StatusChip status={s.status} /></td>
                <td className="px-2 py-1.5 text-right text-xs">{s.daysLeft >= 0 ? s.daysLeft : '—'}</td>
                <td className="px-2 py-1.5 text-right text-xs text-red-600 dark:text-red-400">{s.disputedCount || '—'}</td>
                <td className="px-2 py-1.5 text-right text-xs text-amber-600 dark:text-amber-400">{s.pendingVerification || '—'}</td>
              </tr>
            ))}</tbody>
          </table>
          {data.schemes.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No schemes yet — create one in the Schemes tab.</div>}
        </div>
      </div>
    </div>
  );
}

type Who = 'all' | 'seniors' | 'pick';
function WhoSeesIt({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const mode: Who = !value.length ? 'all' : value.length === 1 && value[0] === 'role:Senior Salesman' ? 'seniors' : 'pick';
  const [picking, setPicking] = useState(mode === 'pick');
  const people = useAsync(() => taskRepo.assignees(), []);
  const rows = people.data?.rows || [];
  const seniors = rows.filter((r) => r.role === 'Senior Salesman');
  const set = (m: Who) => { setPicking(m === 'pick'); onChange(m === 'all' ? [] : m === 'seniors' ? ['role:Senior Salesman'] : value.filter((v) => v.startsWith('u:'))); };
  const toggle = (id: number) => { const k = `u:${id}`; onChange(value.includes(k) ? value.filter((v) => v !== k) : [...value.filter((v) => v.startsWith('u:')), k]); };
  const cur: Who = picking ? 'pick' : mode;
  const picked = rows.filter((r) => value.includes(`u:${r.id}`));
  return (
    <div className="text-xs">
      <div className="mb-1">Who sees it</div>
      <div className="flex flex-wrap gap-1.5">
        {([['all', 'Everyone'], ['seniors', `Senior partners${seniors.length ? ` (${seniors.length})` : ''}`], ['pick', 'Pick people']] as [Who, string][]).map(([k, l]) => (
          <button key={k} type="button" onClick={() => set(k)} className={`rounded-full border px-3 py-1 ${cur === k ? 'border-[var(--accent)] bg-[var(--accent-soft,#eef)] font-semibold text-[var(--accent-text)]' : 'border-[var(--border)]'}`}>{l}</button>
        ))}
      </div>
      {cur === 'seniors' && <div className="mt-1 text-[var(--text-4)]">{seniors.length ? seniors.map((s) => s.name).join(', ') : 'No one has the Senior Salesman role yet.'}</div>}
      {cur === 'pick' && (
        <div className="mt-2 max-h-44 overflow-y-auto rounded border border-[var(--border)] p-2">
          {rows.map((r) => (
            <label key={r.id} className="flex items-center gap-2 py-0.5">
              <input type="checkbox" checked={value.includes(`u:${r.id}`)} onChange={() => toggle(r.id)} />
              <span>{r.name}</span>{r.role === 'Senior Salesman' && <span className="text-[var(--text-4)]">· senior</span>}
            </label>
          ))}
          {!rows.length && <div className="text-[var(--text-4)]">{people.loading ? 'Loading…' : 'No salesmen found.'}</div>}
        </div>
      )}
      {cur === 'pick' && <div className="mt-1 text-[var(--text-4)]">{picked.length ? `Only ${picked.map((p) => p.name).join(', ')} will see it.` : 'Tick at least one person.'}</div>}
    </div>
  );
}

function CreateSchemeForm({ firm, onCreated, onCancel }: { firm: string; onCreated: () => void; onCancel: () => void }) {
  const firmChoices = useNamedFirmOptions('Both');
  const [form, setForm] = useState({
    name: '', firm: firm === '__combined__' ? '__combined__' : firm, productFilterType: 'item' as 'item' | 'stockGroup',
    productFilterValue: '', quantityTarget: 0, ratioCondition: '', incentiveAmount: 0, retailerGiftCondition: '',
    startDate: '', endDate: '', notes: '',
  });
  const [forUsers, setForUsers] = useState<string[]>([]);
  const [itemSearch, setItemSearch] = useState('');
  const found = useSearch(itemSearch, (q, signal) => orderManagementRepo.stockItemSearch(form.firm, q, signal), { key: form.firm });
  const itemResults = itemSearch.trim() ? (found.data?.rows || []).slice(0, 10) : [];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    if (!form.name || !form.productFilterValue || !form.startDate || !form.endDate) { setError('Name, product, start date, and end date are required'); return; }
    setSaving(true);
    try {
      await schemeRepo.create({ ...form, startDate: inputToYmd(form.startDate), endDate: inputToYmd(form.endDate), forUsers });
      onCreated();
    } catch (e: any) { setError(e.message || 'Failed to create scheme'); }
    finally { setSaving(false); }
  };

  return (
    <div className="card max-w-2xl space-y-3 p-4">
      <div className="text-sm font-semibold">New Scheme</div>
      {error && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      <label className="block text-xs">Scheme name<input className="input mt-1 block w-full" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs">Firm
          <select className="input mt-1 block w-full" value={form.firm} onChange={(e) => setForm((f) => ({ ...f, firm: e.target.value }))}>
            {firmChoices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        </label>
        <label className="text-xs">Filter type
          <select className="input mt-1 block w-full" value={form.productFilterType} onChange={(e) => setForm((f) => ({ ...f, productFilterType: e.target.value as any, productFilterValue: '' }))}>
            <option value="item">Specific product</option>
            <option value="stockGroup">Product group</option>
          </select>
        </label>
      </div>
      <div className="relative">
        <label className="block text-xs">{form.productFilterType === 'item' ? 'Product' : 'Product group'}
          <input className="input mt-1 block w-full" value={form.productFilterValue || itemSearch}
            onChange={(e) => { setItemSearch(e.target.value); setForm((f) => ({ ...f, productFilterValue: '' })); }}
            placeholder="Search…" />
        </label>
        {itemResults.length > 0 && !form.productFilterValue && (
          <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
            {[...new Map(itemResults.map((r) => [form.productFilterType === 'item' ? r.name : r.group, r])).values()].map((r) => (
              <button key={form.productFilterType === 'item' ? r.name : r.group} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]"
                onClick={() => { setForm((f) => ({ ...f, productFilterValue: form.productFilterType === 'item' ? r.name : r.group })); setItemSearch(''); }}>
                {form.productFilterType === 'item' ? r.name : r.group}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <label className="text-xs">Quantity target<input type="number" className="input mt-1 block w-full" value={form.quantityTarget} onChange={(e) => setForm((f) => ({ ...f, quantityTarget: Number(e.target.value) }))} /></label>
        <label className="text-xs">Incentive amount (₹)<input type="number" className="input mt-1 block w-full" value={form.incentiveAmount} onChange={(e) => setForm((f) => ({ ...f, incentiveAmount: Number(e.target.value) }))} /></label>
        <label className="text-xs">Ratio condition<input className="input mt-1 block w-full" placeholder="e.g. 1 free per 10" value={form.ratioCondition} onChange={(e) => setForm((f) => ({ ...f, ratioCondition: e.target.value }))} /></label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs">Start date<input type="date" className="input mt-1 block w-full" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} /></label>
        <label className="text-xs">End date<input type="date" className="input mt-1 block w-full" value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} /></label>
      </div>
      <label className="block text-xs">Retailer gift condition (optional)<input className="input mt-1 block w-full" value={form.retailerGiftCondition} onChange={(e) => setForm((f) => ({ ...f, retailerGiftCondition: e.target.value }))} /></label>
      <label className="block text-xs">Notes<textarea className="input mt-1 block w-full" rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} /></label>
      <WhoSeesIt value={forUsers} onChange={setForUsers} />
      <div className="flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onCancel}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={submit}>{saving ? 'Creating…' : 'Create scheme'}</button></div>
    </div>
  );
}

function VerifyItemRow({ item, role, onChanged }: { item: SchemeItem; role: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const canAccountant = role === 'Admin' || role === 'Accountant';
  const canSalesman = role === 'Admin' || role === 'Salesman' || role === 'Senior Salesman';
  const doAccountant = async (dispatched: boolean) => {
    setBusy(true);
    try { await schemeRepo.accountantVerify(item.id, { approved: true, dispatched, qtyConfirmed: item.qty }); onChanged(); } finally { setBusy(false); }
  };
  const doSalesman = async (received: boolean) => {
    setBusy(true);
    try { await schemeRepo.salesmanVerify(item.id, { received, explained: true, accepted: received }); onChanged(); } finally { setBusy(false); }
  };
  return (
    <tr className="border-b border-[var(--border)] last:border-0">
      <td className="px-3 py-1.5 text-xs">{fmtDate(item.voucher_date || '')}</td>
      <td className="px-2 py-1.5">{item.item_name}</td>
      <td className="px-2 py-1.5 text-xs">{item.retailer_ledger_name}</td>
      <td className="px-2 py-1.5 text-xs">{item.salesman || '—'}</td>
      <td className="px-2 py-1.5 text-right tabular-nums">{item.qty}</td>
      <td className="px-2 py-1.5"><StatusChip status={item.status} /></td>
      <td className="px-2 py-1.5">
        <div className="flex flex-wrap gap-1">
          {canAccountant && !item.accountant_dispatched && (
            <button disabled={busy} className="btn-outline px-2 py-0.5 text-[11px]" onClick={() => doAccountant(true)}>Mark dispatched</button>
          )}
          {canAccountant && item.accountant_approved === 0 && (
            <button disabled={busy} className="btn-outline px-2 py-0.5 text-[11px]" onClick={() => doAccountant(false)}>Approve (not sent)</button>
          )}
          {canSalesman && item.accountant_dispatched === 1 && item.salesman_received == null && (
            <>
              <button disabled={busy} className="btn-primary px-2 py-0.5 text-[11px]" onClick={() => doSalesman(true)}>Received ✓</button>
              <button disabled={busy} className="btn-outline px-2 py-0.5 text-[11px] text-red-600" onClick={() => doSalesman(false)}>Not received</button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

function SchemeDetail({ id, role, onBack }: { id: number; role: string; onBack: () => void }) {
  const { data, loading, error, reload } = useAsync(() => schemeRepo.reports(id), [id]);
  const [filter, setFilter] = useState<'all' | 'billedNotVerified' | 'accountantVerifiedSalesmanPending' | 'fullyVerified' | 'disputed' | 'returned' | 'billedButNotSent'>('all');
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const s = data.scheme;
  const filteredItems = filter === 'all'
    ? [...data.billedNotVerified, ...data.accountantVerifiedSalesmanPending, ...data.fullyVerified, ...data.disputed, ...data.billedButNotSent]
    : (data as any)[filter];
  return (
    <div className="space-y-4">
      <button className="text-xs text-[var(--accent-text)] hover:underline" onClick={onBack}>&larr; Back to schemes</button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{s.name}</h2>
          <p className="text-xs text-[var(--text-4)]">{s.product_filter_type === 'item' ? 'Product' : 'Product group'}: {s.product_filter_value} · {fmtDate(s.start_date)} – {fmtDate(s.end_date)} · Target {s.quantity_target} units · Incentive {inr(s.incentive_amount)}</p>
        </div>
        <StatusChip status={s.derivedStatus} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Overall Completion" value={`${s.overallCompletionPct}%`} tone="green" />
        <Kpi label="Total Qty Sold" value={s.totalQty} />
        <Kpi label="Days Left" value={s.daysLeft >= 0 ? s.daysLeft : 'Ended'} />
        <Kpi label="Total Incentive Payable" value={inr(data.incentivePayable.reduce((a, r) => a + r.incentiveEarned, 0))} tone="green" />
      </div>

      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">Rank-wise Salesman Progress</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Rank</th><th className="px-2 py-2">Salesman</th><th className="px-2 py-2 text-right">Qty Sold</th>
              <th className="px-2 py-2 text-right">Remaining</th><th className="px-2 py-2 text-right">Completion</th>
              <th className="px-2 py-2 text-right">Fully Verified</th><th className="px-2 py-2 text-right">Disputed</th><th className="px-2 py-2 text-right">Incentive Earned</th>
            </tr></thead>
            <tbody>{data.rankWise.map((r) => (
              <tr key={r.salesman} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5 tabular-nums">#{r.rank}</td><td className="px-2 py-1.5">{r.salesman}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{r.qtySold}</td><td className="px-2 py-1.5 text-right tabular-nums">{r.qtyRemaining}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{r.completionPct}%</td>
                <td className="px-2 py-1.5 text-right text-emerald-600 dark:text-emerald-400">{r.fullyVerified}</td>
                <td className="px-2 py-1.5 text-right text-red-600 dark:text-red-400">{r.disputed || '—'}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.incentiveEarned)}</td>
              </tr>
            ))}</tbody>
          </table>
          {data.rankWise.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No sales matching this scheme's filter yet.</div>}
        </div>
      </div>

      <ShopsNotBuying scheme={s} />

      <div className="flex flex-wrap gap-1.5">
        {(['all', 'billedNotVerified', 'accountantVerifiedSalesmanPending', 'fullyVerified', 'disputed', 'billedButNotSent', 'returned'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`chip cursor-pointer text-xs ${filter === f ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>
            {f === 'all' ? `All (${filteredItems.length})` : `${f.replace(/([A-Z])/g, ' $1')} (${(data as any)[f].length})`}
          </button>
        ))}
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">Scheme Product Verification — dual sign-off (Accountant + Salesman)</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Date</th><th className="px-2 py-2">Product</th><th className="px-2 py-2">Retailer</th><th className="px-2 py-2">Salesman</th>
              <th className="px-2 py-2 text-right">Qty</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Actions</th>
            </tr></thead>
            <tbody>{filteredItems.slice(0, 300).map((it: SchemeItem) => <VerifyItemRow key={it.id} item={it} role={role} onChanged={reload} />)}</tbody>
          </table>
          {filteredItems.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">Nothing in this view.</div>}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card overflow-hidden p-0">
          <div className="px-3 py-2 text-sm font-semibold">Product-wise</div>
          <div className="space-y-1 p-3 text-xs">{data.productWise.map((p) => (
            <div key={p.product} className="flex justify-between"><span className="text-[var(--text-3)]">{p.product}</span><span className="tabular-nums">{p.qty} units · {inr(p.amount)}</span></div>
          ))}</div>
        </div>
        <div className="card overflow-hidden p-0">
          <div className="px-3 py-2 text-sm font-semibold">Retailer-wise Adoption</div>
          <div className="space-y-1 p-3 text-xs">{data.retailerWiseAdoption.slice(0, 15).map((r) => (
            <div key={r.retailer} className="flex justify-between"><span className="text-[var(--text-3)]">{r.retailer}</span><span className="tabular-nums">{r.qty} units</span></div>
          ))}</div>
        </div>
      </div>
      {s.ratio_condition && <div className="card p-4 text-sm"><span className="font-semibold">Ratio condition: </span>{s.ratio_condition}</div>}
      {s.retailer_gift_condition && <div className="card p-4 text-sm"><span className="font-semibold">Retailer gift condition: </span>{s.retailer_gift_condition}</div>}
    </div>
  );
}

function SchemesTab({ firm, onOpen }: { firm: string; onOpen: (id: number) => void }) {
  const { permissions } = useAuth();
  const { data, loading, error, reload } = useAsync(() => schemeRepo.list({ firm }), [firm]);
  const [creating, setCreating] = useState(false);
  const canCreate = can(permissions, 'createSchemes');
  return (
    <div className="space-y-3">
      {canCreate && !creating && <button className="btn-primary text-sm" onClick={() => setCreating(true)}>+ New scheme</button>}
      {creating && <CreateSchemeForm firm={firm} onCreated={() => { setCreating(false); reload(); }} onCancel={() => setCreating(false)} />}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.rows.map((s: Scheme) => (
            <button key={s.id} onClick={() => onOpen(s.id)} className="card space-y-1 p-4 text-left hover:border-[var(--accent-border)]">
              <div className="flex items-center justify-between"><span className="font-medium">{s.name}</span><StatusChip status={s.status} /></div>
              <div className="text-xs text-[var(--text-4)]">{s.product_filter_value} · {fmtDate(s.start_date)} – {fmtDate(s.end_date)}</div>
              <div className="text-xs text-[var(--text-4)]">Target {s.quantity_target} · Incentive {inr(s.incentive_amount)}</div>
            </button>
          ))}
          {data.rows.length === 0 && <div className="col-span-full p-6 text-center text-sm text-[var(--text-4)]">No schemes yet.</div>}
        </div>
      )}
    </div>
  );
}

function fileSizeLabel(bytes: number | null) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PostNoticeForm({ firm, onCreated, onCancel }: { firm: string; onCreated: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [forUsers, setForUsers] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    if (!title.trim()) { setError('Title is required'); return; }
    setSaving(true);
    try { await schemeRepo.createNotice({ title: title.trim(), description: description.trim() || undefined, firm, file, forUsers }); onCreated(); }
    catch (e: any) { setError(e.message || 'Failed to post notice'); }
    finally { setSaving(false); }
  };
  return (
    <div className="card max-w-xl space-y-3 p-4">
      <div className="text-sm font-semibold">New Notice</div>
      {error && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      <label className="block text-xs">Title<input className="input mt-1 block w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Diwali Scheme Circular" /></label>
      <label className="block text-xs">Description<textarea className="input mt-1 block w-full" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <label className="block text-xs">Attachment (PDF, image — optional)
        <input type="file" className="input mt-1 block w-full" accept=".pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      </label>
      <WhoSeesIt value={forUsers} onChange={setForUsers} />
      <div className="flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onCancel}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={submit}>{saving ? 'Posting…' : 'Post notice'}</button></div>
    </div>
  );
}

function NoticeCard({ notice, canManage, onChanged }: { notice: SchemeNotice; canManage: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [showAcks, setShowAcks] = useState(false);
  const [acks, setAcks] = useState<{ user_name: string; role: string | null; acknowledged_at: string }[] | null>(null);
  const ack = async () => { setBusy(true); try { await schemeRepo.acknowledgeNotice(notice.id); onChanged(); } finally { setBusy(false); } };
  const del = async () => { if (!confirm('Delete this notice?')) return; setBusy(true); try { await schemeRepo.deleteNotice(notice.id); onChanged(); } finally { setBusy(false); } };
  const toggleAcks = async () => {
    if (!showAcks && !acks) { const r = await schemeRepo.noticeAcks(notice.id); setAcks(r.rows); }
    setShowAcks((s) => !s);
  };
  return (
    <div className="card space-y-2 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-medium">{notice.title}</div>
          <div className="text-[11px] text-[var(--text-4)]">{notice.posted_by} · {new Date(notice.created_at).toLocaleString('en-IN')}{notice.firm && notice.firm !== '__combined__' ? ` · ${notice.firm}` : ''}</div>
        </div>
        {notice.ackedByMe ? <span className="chip shrink-0 text-[11px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">✓ Acknowledged</span>
          : <button disabled={busy} onClick={ack} className="btn-primary shrink-0 px-2 py-1 text-[11px]">{busy ? '…' : 'Acknowledge'}</button>}
      </div>
      {notice.description && <p className="text-sm text-[var(--text-2)]">{notice.description}</p>}
      {notice.file_path && (
        <ChatPhotoLink url={schemeRepo.noticeFileUrl(notice.id)} name={notice.file_name || ''} failed="Could not load the file." className="inline-flex items-center gap-1.5 text-xs text-[var(--accent-text)] hover:underline"
          label={<>📎 {notice.file_name} {notice.file_size ? <span className="text-[var(--text-4)]">({fileSizeLabel(notice.file_size)})</span> : null}</>} />
      )}
      <div className="flex items-center gap-3 text-[11px] text-[var(--text-4)]">
        <button onClick={toggleAcks} className="hover:underline">{notice.ackCount} acknowledged{canManage ? ' — view' : ''}</button>
        {canManage && <button onClick={del} disabled={busy} className="text-red-500 hover:underline">Delete</button>}
      </div>
      {showAcks && acks && (
        <div className="rounded border border-[var(--border)] p-2 text-xs">
          {acks.length === 0 && <p className="text-[var(--text-4)]">No one has acknowledged this yet.</p>}
          {acks.map((a, i) => <div key={i} className="flex justify-between py-0.5"><span>{a.user_name} <span className="text-[var(--text-4)]">({roleText(a.role)})</span></span><span className="text-[var(--text-4)]">{new Date(a.acknowledged_at).toLocaleDateString('en-IN')}</span></div>)}
        </div>
      )}
    </div>
  );
}

function NoticeBoardTab({ firm }: { firm: string }) {
  const { permissions } = useAuth();
  const { data, loading, error, reload } = useAsync(() => schemeRepo.notices(firm), [firm]);
  const [creating, setCreating] = useState(false);
  const canCreate = can(permissions, 'createSchemes');
  return (
    <div className="space-y-3">
      {canCreate && !creating && <button className="btn-primary text-sm" onClick={() => setCreating(true)}>+ New notice</button>}
      {creating && <PostNoticeForm firm={firm} onCreated={() => { setCreating(false); reload(); }} onCancel={() => setCreating(false)} />}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="space-y-3">
          {data.rows.map((n) => <NoticeCard key={n.id} notice={n} canManage={canCreate} onChanged={reload} />)}
          {data.rows.length === 0 && <div className="card p-6 text-center text-sm text-[var(--text-4)]">No notices posted yet.</div>}
        </div>
      )}
    </div>
  );
}

function AuditLogTab() {
  const { data, loading, error, reload } = useAsync(() => schemeRepo.auditLog(200), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">When</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Firm</th><th className="px-2 py-2">Author</th>
          </tr></thead>
          <tbody>{(data?.rows || []).map((r: any) => (
            <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5 text-xs">{new Date(r.created_at).toLocaleString('en-IN')}</td>
              <td className="px-2 py-1.5">{r.action}</td><td className="px-2 py-1.5 text-xs">{r.firm || '—'}</td><td className="px-2 py-1.5 text-xs">{r.author}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

export default function SchemesPage() {
  const { firm } = useApp();
  const { user, permissions } = useAuth();
  const [tab, setTab] = useState<Tab>('Overview');
  const [openId, setOpenId] = useState<number | null>(null);
  const visibleTabs = TABS.filter((t) => t !== 'Audit Log' || can(permissions, 'viewAuditLogs'));

  if (openId != null) return <div className="space-y-4"><SchemeDetail id={openId} role={user?.role || ''} onBack={() => setOpenId(null)} /></div>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Scheme Intelligence</h1>
        <p className="text-sm text-[var(--text-4)]">Real billed-vs-delivered scheme tracking — a scheme product only counts once BOTH the accountant (billed/dispatched) and the salesman (retailer received) confirm it.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {visibleTabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'Overview' && <OverviewTab firm={firm} onOpen={setOpenId} />}
      {tab === 'Schemes' && <SchemesTab firm={firm} onOpen={setOpenId} />}
      {tab === 'Notice Board' && <NoticeBoardTab firm={firm} />}
      {tab === 'Audit Log' && <AuditLogTab />}
    </div>
  );
}
