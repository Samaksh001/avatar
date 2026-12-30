import React, { useEffect, useMemo, useState } from 'react';
import { hasOwnBrand, profile } from '../../../server/lib/companyProfileCore.mjs';
import { noOwnBrandCard } from '../../app/company';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState, TableSkeleton, CardSkeleton } from '../../components/common/States';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { retailerRepo, type RetailerListParams } from '../../data/repositories/retailerRepo';
import { retailerPrestigeRepo } from '../../data/repositories/retailerPrestigeRepo';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import { RetailerTierIdentity } from '../../components/retailerPrestige/RetailerTierIdentity';
import type { RetailerRow } from '../../types/retailer';
import type { ConfirmationRequest } from '../../types/accountConfirmation';
import { type Tab } from './RetailerProfileDrawer';
import { useAuth } from '../../app/useAuth';
import { pcPathOpen } from '../../app/routeAccess';
import { can } from '../../lib/permissions';
import { CreditLimitEdit } from '../../components/retailer/CreditLimitEdit';
import { CreditLimitsBulk } from '../../components/retailer/CreditLimitsBulk';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { CreateHoldModal, CreatePromiseModal, holdSavedText } from '../../components/creditControl/CreditActionModals';
import type { OutstandingRiskRow } from '../../types/creditControl';
import { IconArrow, IconClock, IconReceipt, IconRefresh, IconSearch, IconShield, IconUsers, IconWallet } from '../../components/ui/Icons';
import { indiaDaysAgo, indiaIsoDate } from '../../utils/indiaDate';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(when?: string | number | null) {
  const iso = indiaIsoDate(when);
  if (!iso) return '—';
  return `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(2, 4)}`;
}
import { owedNote } from '../../utils/format';
export const inr = (n?: number | null) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

export function encodeRetailerId(firm: string, ledgerName: string): string {
  const bytes = new TextEncoder().encode(`${firm}::${ledgerName}`);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeRetailerId(id: string): { firm: string; ledgerName: string } | null {
  try {
    const padded = id.replace(/-/g, '+').replace(/_/g,'/').padEnd(id.length + ((4 - (id.length % 4)) % 4), '=');
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    const sep = decoded.indexOf('::');
    if (sep === -1) return null;
    return { firm: decoded.slice(0, sep), ledgerName: decoded.slice(sep + 2) };
  } catch { return null; }
}

function Kpi({ label, value, tone = 'ink', hint, sub, count, format }: { label: string; value: string | number; tone?: string; hint?: string; sub?: string; count?: number; format?: (n: number) => string }) {
  const tones: Record<string, string> = {
    ink: 'text-[var(--text)]', blue: 'text-blue-600 dark:text-blue-400', green: 'text-emerald-600 dark:text-emerald-400',
    red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400', purple: 'text-purple-600 dark:text-purple-400',
  };
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" title={hint}>
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tones[tone] || tones.ink}`}>
        {count != null ? <AnimatedNumber value={count} format={format} /> : value}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-[var(--text-3)]">{sub}</div>}
    </div>
  );
}

function Bar({ rows, onClick }: { rows: { label: string; value: number }[]; onClick?: (label: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-1.5">
      {rows.map((r, i) => (
        <div key={r.label} onClick={() => onClick?.(r.label)} style={{ ['--enter-i' as any]: Math.min(i, 12) }}
          className={`enter row-live flex items-center gap-2 text-xs ${onClick ? 'group cursor-pointer' : ''}`}>
          <div className={`w-28 shrink-0 text-[var(--text-3)] ${onClick ? 'group-hover:text-[var(--accent-text)]' : ''}`}>{r.label}</div>
          <div className="h-3 flex-1 rounded bg-[var(--surface-3)]">
            <div className={`h-3 rounded bg-[var(--accent)] ${onClick ? 'group-hover:bg-[var(--accent)]' : ''}`} style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
          <div className="w-10 text-right tabular-nums text-[var(--text-2)]">{r.value}</div>
        </div>
      ))}
    </div>
  );
}

const CONFIRMATION_TONE: Record<string, string> = {
  Confirmed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  Reconciled: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  Disputed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  Sent: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  Viewed: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  Draft: 'bg-[var(--surface-3)] text-[var(--text-3)]', Expired: 'bg-[var(--surface-3)] text-[var(--text-3)]',
};

function ScorePill({ score, kind }: { score: number; kind: 'risk' | 'opp' }) {
  const tone = kind === 'risk'
    ? (score >= 50 ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' : score >= 25 ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-[var(--surface-3)] text-[var(--text-3)]')
    : (score >= 50 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : score >= 25 ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'bg-[var(--surface-3)] text-[var(--text-3)]');
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium tabular-nums ${tone}`}>{score}</span>;
}

function ActionRow({ tone, title, metric, detail, onClick }: { tone: 'red' | 'amber' | 'blue'; title: string; metric: number | string; detail: string; onClick: () => void }) {
  const dot = { red: 'bg-red-500', amber: 'bg-amber-500', blue: 'bg-blue-500' }[tone];
  const mt = { red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400', blue: 'text-blue-600 dark:text-blue-400' }[tone];
  return (
    <button onClick={onClick} className="group flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-3 text-left last:border-0 hover:bg-[var(--surface-2)]">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-sm font-semibold text-[var(--text)]">{title}</span><span className={`text-sm font-bold ${mt}`}>{metric}</span></div>
        <p className="text-xs text-[var(--text-4)]">{detail}</p>
      </div>
      <span className="shrink-0 whitespace-nowrap rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--accent-text)] group-hover:border-[var(--accent-border)] group-hover:bg-[var(--accent-soft)]">Review →</span>
    </button>
  );
}

const PENETRATION_BAND_FILTER: Record<string, string> = { '0% Avatar': 'none', '1–25%': 'low', '26–60%': 'mid', '60%+': 'high' };
const OUTSTANDING_BUCKET_FILTER: Record<string, Partial<RetailerListParams>> = {
  'No outstanding': { maxOutstanding: 0 },
  'Under ₹25k': { minOutstanding: 0.01, maxOutstanding: 24999.99 },
  '₹25k–₹1L': { minOutstanding: 25000, maxOutstanding: 99999.99 },
  'Over ₹1L': { minOutstanding: 100000 },
};

function Dashboard({ firm, onOpen, onAct }: { firm: string; onOpen: (id: string) => void; onAct: (p: Partial<RetailerListParams>) => void }) {
  const { range } = useApp();
  const { data, loading, error, reload } = useAsync(() => retailerRepo.overview(firm, range), [firm, range]);
  if (loading) return <div className="space-y-4"><CardSkeleton count={3} height={72} /><CardSkeleton count={3} /></div>;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  const actions = [
    c.highOutstanding > 0 && { tone: 'red', title: 'High outstanding (≥ ₹1L)', metric: c.highOutstanding, detail: 'Collect from your biggest debtors before it ages further.', preset: { sort: 'outstanding' } },
    c.riskyRetailers > 0 && { tone: 'red', title: 'At-risk retailers', metric: c.riskyRetailers, detail: 'High risk score — protect the account before it slips away.', preset: { riskLevel: 'risky', sort: 'riskScore' } },
    hasOwnBrand() && c.notBuyingAvatar > 0 && { tone: 'amber', title: 'Buy wholesale, zero Avatar', metric: c.notBuyingAvatar, detail: 'Cross-sell a Avatar equivalent to convert these buyers.', preset: { penetration: 'none', sort: 'totalSales' } },
    c.inactiveRetailers > 0 && { tone: 'amber', title: 'Inactive retailers', metric: c.inactiveRetailers, detail: `No purchase in ${profile().money.inactiveDays}+ days — win them back.`, preset: { activity: 'inactive', sort: 'totalSales' } },
    c.opportunityRetailers > 0 && { tone: 'blue', title: 'High-opportunity retailers', metric: c.opportunityRetailers, detail: 'Strong headroom to grow — push Avatar into the account.', preset: { riskLevel: 'opportunity', sort: 'opportunityScore' } },
  ].filter(Boolean) as { tone: 'red' | 'amber' | 'blue'; title: string; metric: number; detail: string; preset: Partial<RetailerListParams> }[];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div className="enter" style={{ ['--enter-i' as any]: 0 }}><Kpi label="Retailers" value={c.totalRetailers} count={c.totalRetailers} format={(n) => Math.round(n).toLocaleString('en-IN')} /></div>
        <div className="enter" style={{ ['--enter-i' as any]: 1 }}><Kpi label="Total Sales" value={inr(c.totalSales)} count={c.totalSales} format={inr} tone="blue" /></div>
        <div className="enter" style={{ ['--enter-i' as any]: 2 }}><Kpi label="Total Outstanding" value={inr(c.totalOutstanding)} count={c.totalOutstanding} format={inr} tone="red" sub={owedNote(c)} /></div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-[var(--border)] px-4 py-2.5 text-sm font-semibold">Where to focus</div>
        {actions.length === 0
          ? <div className="px-4 py-8 text-center text-sm text-[var(--text-4)]">No standout risks or opportunities right now.</div>
          : actions.map((a, i) => <div key={i} className="enter row-live" style={{ ['--enter-i' as any]: Math.min(i, 12) }}><ActionRow tone={a.tone} title={a.title} metric={a.metric} detail={a.detail} onClick={() => onAct(a.preset)} /></div>)}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="enter" style={{ ['--enter-i' as any]: 0 }}><TopList title="Top by Sales" rows={data.topBySales} metric={(r) => inr(r.totalSales)} onOpen={onOpen} /></div>
        <div className="enter" style={{ ['--enter-i' as any]: 1 }}><TopList title="Top by Outstanding" rows={data.topByOutstanding} metric={(r) => inr(r.outstanding)} onOpen={onOpen} /></div>
        <div className="enter" style={{ ['--enter-i' as any]: 2 }}><TopList title="Biggest Opportunity" rows={data.topByOpportunity} metric={(r) => `${r.opportunityScore}`} onOpen={onOpen} /></div>
      </div>

      { }
      <details data-adv className="card">
        <summary className="cursor-pointer list-none px-4 py-2.5 text-sm font-semibold text-[var(--text-2)]">▸ Full breakdown — all segments &amp; distributions</summary>
        <div className="space-y-4 border-t border-[var(--border)] p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Active', value: c.activeRetailers, tone: 'green', hint: `Bought within the last ${profile().money.inactiveDays} days` },
              { label: 'Inactive', value: c.inactiveRetailers, tone: 'amber' },
              { label: 'Buying Avatar', value: c.buyingAvatar, tone: 'blue' },
              { label: 'Not Buying Avatar', value: c.notBuyingAvatar, tone: 'amber' },
              { label: 'Wholesale Heavy', value: c.wholesaleHeavy, tone: 'purple', hint: '≥70% of sales is wholesale' },
              { label: 'High Outstanding', value: c.highOutstanding, tone: 'red' },
              { label: 'Risky', value: c.riskyRetailers, tone: 'red' },
              { label: 'Key Retailers', value: c.keyRetailers, tone: 'green' },
              { label: 'Opportunity', value: c.opportunityRetailers, tone: 'blue' },
            ].filter((k) => !noOwnBrandCard(k.label)).map((k, i) => (
              <div key={k.label} className="enter" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
                <Kpi label={k.label} value={k.value} tone={k.tone} hint={k.hint} />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div><div className="mb-2 text-sm font-semibold">Active vs Inactive</div>
              <Bar rows={data.distributions.activitySplit} onClick={(label) => onAct({ activity: label === 'Active' ? 'active' : 'inactive', sort: 'totalSales' })} />
            </div>
            <div><div className="mb-2 text-sm font-semibold">Outstanding Risk</div>
              <Bar rows={data.distributions.outstandingRisk} onClick={(label) => {
                const preset = OUTSTANDING_BUCKET_FILTER[label];
                if (preset) onAct({ ...preset, sort: 'outstanding' });
              }} />
            </div>
            <div><div className="mb-2 text-sm font-semibold">Avatar Penetration</div>
              <Bar rows={data.distributions.penetrationBands} onClick={(label) => {
                const p = PENETRATION_BAND_FILTER[label];
                if (p) onAct({ penetration: p, sort: 'totalSales' });
              }} />
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}

function TopList({ title, rows, metric, onOpen }: { title: string; rows: RetailerRow[]; metric: (r: RetailerRow) => string; onOpen: (id: string) => void }) {
  return (
    <div className="card p-4">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <div className="space-y-1">
        {rows.slice(0, 8).map((r, i) => (
          <button key={r.id} disabled={r.oldBookOnly} title={r.oldBookOnly ? 'Only in the old book' : undefined} onClick={() => onOpen(r.id)} className="row-live enter flex w-full items-center justify-between gap-2 rounded px-1 py-1 text-left text-xs hover:bg-[var(--surface-2)]" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
            <span className="break-words text-[var(--accent-text)]">{r.ledgerName}</span>
            <span className="shrink-0 tabular-nums text-[var(--text-2)]">{metric(r)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Master({ firm, onOpen, preset }: { firm: string; onOpen: (id: string, tab?: Tab) => void; preset?: Partial<RetailerListParams> }) {
  const { permissions } = useAuth();
  const canBulkEdit = can(permissions, 'manageCreditControl');
  const [params, setParams] = useState<RetailerListParams>({ firm, sort: 'totalSales', limit: 200, ...preset });
  const merged: RetailerListParams = { ...params, firm, oldBooks: 1 };
  const { data, loading, error, reload } = useAsync(() => retailerRepo.list(merged), [JSON.stringify(merged)]);
  const set = (p: Partial<RetailerListParams>) => setParams((s) => ({ ...s, ...p }));

  const [selected, setSelected] = useState<Set<string>>(new Set());
  React.useEffect(() => { setSelected(new Set()); }, [JSON.stringify(merged)]);
  const toggleSelect = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [bulkLimit, setBulkLimit] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  const applyBulkLimit = async () => {
    if (!selected.size) return;
    setBulkBusy(true); setBulkMsg(null);
    try {
      const r = await retailerRepo.bulkSetScoreOverride([...selected], { credit_limit: bulkLimit.trim() === '' ? null : Number(bulkLimit) });
      setBulkMsg(`Applied to ${r.count} retailer${r.count === 1 ? '' : 's'}.`);
      setSelected(new Set()); setBulkLimit(''); reload();
    } catch (e: any) { setBulkMsg(e?.message || 'Could not apply.'); } finally { setBulkBusy(false); }
  };

  const { data: tierDefs } = useAsync(() => retailerPrestigeRepo.tiers(firm), [firm]);
  const { data: tierAssignments } = useAsync(() => retailerPrestigeRepo.assignments(firm), [firm]);
  const { data: confirmations } = useAsync(() => accountConfirmationRepo.latestPerRetailer(firm), [firm]);
  const key = (f: string, name: string) => `${f}::${name}`;
  const tierByRetailer = useMemo(() => {
    const tierMeta = new Map((tierDefs?.rows || []).map((t) => [t.tier_key, t]));
    const m = new Map<string, { tierName: string; visualToken: any; score: number | null; movement: any }>();
    for (const a of tierAssignments?.rows || []) {
      if (!a.approved_tier_key) continue;
      const t = tierMeta.get(a.approved_tier_key);
      m.set(key(a.firm, a.retailer_ledger_name), { tierName: t?.name || a.approved_tier_key, visualToken: t?.visual_token, score: a.score, movement: a.movement });
    }
    return m;
  }, [tierDefs, tierAssignments]);
  const confirmationByRetailer = useMemo(() => {
    const m = new Map<string, ConfirmationRequest>();
    for (const c of confirmations?.rows || []) m.set(key(c.firm, c.retailer_ledger_name), c);
    return m;
  }, [confirmations]);

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <label className="text-xs">Search
          <input className="input mt-1 w-56 block" placeholder="name, mobile, GST…" defaultValue={params.search}
            onChange={(e) => { const v = e.target.value; clearTimeout((window as any)._rt); (window as any)._rt = setTimeout(() => set({ search: v }), 300); }} />
        </label>
        <label className="text-xs">Salesman
          <select className="input mt-1 block" value={params.salesman || ''} onChange={(e) => set({ salesman: e.target.value || undefined })}>
            <option value="">All</option>
            {(data?.salesmen || []).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="text-xs">Activity
          <select className="input mt-1 block" value={params.activity || ''} onChange={(e) => set({ activity: e.target.value || undefined })}>
            <option value="">All</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select>
        </label>
        <label className="text-xs">Flag
          <select className="input mt-1 block" value={params.riskLevel || ''} onChange={(e) => set({ riskLevel: e.target.value || undefined })}>
            <option value="">All</option><option value="risky">Risky</option><option value="opportunity">Opportunity</option>
          </select>
        </label>
        <label className="text-xs">Avatar
          <select className="input mt-1 block" value={params.penetration || ''} onChange={(e) => set({ penetration: e.target.value || undefined })}>
            <option value="">All</option><option value="none">0%</option><option value="low">1–25%</option><option value="mid">26–60%</option><option value="high">60%+</option>
          </select>
        </label>
        <label className="text-xs">Sort by
          <select className="input mt-1 block" value={params.sort} onChange={(e) => set({ sort: e.target.value })}>
            <option value="totalSales">Sales</option><option value="outstanding">Outstanding</option>
            <option value="riskScore">Risk</option><option value="opportunityScore">Opportunity</option>
            <option value="avatarPenetration">Avatar %</option><option value="wholesaleDependency">Wholesale %</option>
          </select>
        </label>
      </div>

      {loading && <TableSkeleton rows={8} cols={canBulkEdit ? 11 : 10} />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {canBulkEdit && selected.size > 0 && (
        <div className="card flex flex-wrap items-center gap-2 p-3">
          <span className="text-xs font-medium">{selected.size} selected</span>
          <label className="text-xs">Set credit limit ₹<input type="number" min={0} className="input ml-1 w-32" value={bulkLimit} onChange={(e) => setBulkLimit(e.target.value)} placeholder="blank = no limit" /></label>
          <button className="btn-primary text-xs" disabled={bulkBusy} onClick={applyBulkLimit}>{bulkBusy ? 'Applying…' : `Apply to ${selected.size}`}</button>
          <button className="btn-ghost text-xs" onClick={() => setSelected(new Set())}>Clear selection</button>
          {bulkMsg && <span className="text-xs text-[var(--text-3)]">{bulkMsg}</span>}
        </div>
      )}
      {data && (
        <div className="card overflow-hidden p-0">
          <div className="flex items-center justify-between px-3 py-2 text-xs text-[var(--text-4)]">
            <span>
              {data.total.toLocaleString('en-IN')} {data.total === 1 ? 'retailer' : 'retailers'}
              {data.rows.length > 0 && data.total > data.rows.length ? ` · showing top ${data.rows.length.toLocaleString('en-IN')}` : ''}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                  {canBulkEdit && <th className="w-8 px-2 py-2"></th>}
                  <th className="px-3 py-2">Retailer</th><th className="px-2 py-2">Salesman</th>
                  <th className="px-2 py-2 text-right">Sales</th><th className="px-2 py-2 text-right">Avatar %</th>
                  <th className="px-2 py-2 text-right">Wholesale %</th><th className="px-2 py-2 text-right">Outstanding</th>
                  <th className="px-2 py-2 text-right">Last Sale</th><th className="px-2 py-2 text-center">Risk</th><th className="px-2 py-2 text-center">Opp</th>
                  <th className="px-2 py-2 text-center">Confirmation</th>
                </tr>
              </thead>
              <tbody>
                { }
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={canBulkEdit ? 11 : 10} className="px-3 py-6 text-center text-sm text-[var(--text-4)]">
                      No retailers match these filters.
                    </td>
                  </tr>
                )}
                {data.rows.map((r, i) => {
                  const tier = tierByRetailer.get(key(r.firm, r.ledgerName));
                  const confirmation = confirmationByRetailer.get(key(r.firm, r.ledgerName));
                  return (
                  <tr key={r.id} className={`enter border-b border-[var(--border)] last:border-0 ${r.oldBookOnly ? '' : 'row-live cursor-pointer hover:bg-[var(--surface-2)]'}`} style={{ ['--enter-i' as any]: Math.min(i, 12) }} onClick={r.oldBookOnly ? undefined : () => onOpen(r.id)}>
                    {canBulkEdit && (
                      <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" disabled={r.oldBookOnly} checked={selected.has(r.id)} onChange={() => toggleSelect(r.id)} />
                      </td>
                    )}
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-[var(--accent-text)]">{r.ledgerName}</span>
                        {tier && <RetailerTierIdentity compact showScore={false} tierName={tier.tierName} visualToken={tier.visualToken} />}
                        {r.oldBookOnly && <span className="chip bg-[var(--surface-3)] text-[11px] text-[var(--text-3)]">Only in the old book</span>}
                      </div>
                      <div className="text-[11px] text-[var(--text-4)]">{r.parentLedgerGroup}{r.state ? ` · ${r.state}` : ''}</div>
                    </td>
                    <td className="px-2 py-1.5 text-xs text-[var(--text-3)]">{r.salesman}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.totalSales)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.avatarPenetration}%</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.wholesaleDependency}%</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${r.outstanding > 0 ? 'text-red-600 dark:text-red-400' : 'text-[var(--text-4)]'}`}>{inr(r.outstanding)}</td>
                    <td className="px-2 py-1.5 text-right text-xs text-[var(--text-3)]">{fmtDate(r.lastSaleDate)}</td>
                    <td className="px-2 py-1.5 text-center"><ScorePill score={r.riskScore} kind="risk" /></td>
                    <td className="px-2 py-1.5 text-center"><ScorePill score={r.opportunityScore} kind="opp" /></td>
                    <td className="px-2 py-1.5 text-center">
                      {r.oldBookOnly ? '—' : confirmation ? (
                        <button
                          className={`chip text-[11px] ${CONFIRMATION_TONE[confirmation.status] || 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}
                          onClick={(e) => { e.stopPropagation(); onOpen(r.id, 'Account Statement'); }}
                          title="Open Account Statement"
                        >
                          {confirmation.status}
                        </button>
                      ) : (
                        <button className="chip bg-[var(--surface-3)] text-[11px] text-[var(--text-4)]" onClick={(e) => { e.stopPropagation(); onOpen(r.id, 'Account Statement'); }} title="No statement sent yet — open Account Statement">
                          Not sent
                        </button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function CelebrationsTab({ firm }: { firm: string }) {
  const [withinDays, setWithinDays] = useState(30);
  const { data, loading, error, reload } = useAsync(() => retailerRepo.celebrations(firm, withinDays), [firm, withinDays]);
  if (loading) return <TableSkeleton rows={6} cols={5} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <label className="text-xs">Within
          <select className="input ml-2" value={withinDays} onChange={(e) => setWithinDays(Number(e.target.value))}>
            <option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>365 days</option><option value={0}>All (any date)</option>
          </select>
        </label>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs text-[var(--text-4)]">{rows.length} upcoming</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Retailer</th><th className="px-2 py-2">Firm</th><th className="px-2 py-2">Type</th><th className="px-2 py-2">Date</th><th className="px-2 py-2 text-right">Days Away</th>
            </tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i} className="enter row-live border-b border-[var(--border)] last:border-0" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
                <td className="px-3 py-1.5">{r.retailerLedgerName}</td>
                <td className="px-2 py-1.5 text-xs">{r.firm}</td>
                <td className="px-2 py-1.5"><span className={`chip text-[11px] ${r.type === 'Birthday' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300'}`}>{r.type}</span></td>
                <td className="px-2 py-1.5 text-xs">{r.date}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{r.daysAway === 0 ? 'Today' : `${r.daysAway}d`}</td>
              </tr>
            ))}</tbody>
          </table>
          {rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No birthdays/anniversaries on file within this window — add them from a retailer's profile drawer.</div>}
        </div>
      </div>
    </div>
  );
}

type WorkbenchStatus = 'open' | 'hold' | 'promised' | 'settled' | 'all';
interface WorkbenchRow {
  id: string; firm: string; name: string; salesman: string; state: string; mobile: string;
  outstanding: number; ageNote: string; riskScore: number; creditLimit: number | null; overCreditLimit: boolean;
}

function ageNoteOf(outstanding: number, oldestBillDate: string | null | undefined, lastBillDays: number | null | undefined): string {
  const days = outstanding > 0 && oldestBillDate ? indiaDaysAgo(oldestBillDate) : null;
  if (days != null) return `oldest unpaid bill ${Math.max(0, days)} days`;
  if (lastBillDays != null) return lastBillDays <= 0 ? 'billed today' : `last bill ${lastBillDays} days ago`;
  return outstanding > 0 ? 'open receivable' : 'current';
}

const RUPEE = '\u20B9';
function compactInr(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `${RUPEE}${(value / 1e7).toFixed(2).replace(/\.00$/, '')}Cr`;
  if (abs >= 1e5) return `${RUPEE}${(value / 1e5).toFixed(2).replace(/\.00$/, '')}L`;
  if (abs >= 1e3) return `${RUPEE}${(value / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return `${RUPEE}${Math.round(value).toLocaleString('en-IN')}`;
}
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
}
function displayEventDate(value?: string | null) {
  if (!value) return 'Date not recorded';
  if (/^\d{8}$/.test(value)) return fmtDate(value);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });
}
function fromRetailer(row: RetailerRow, oldestBillDate?: string | null): WorkbenchRow {
  return {
    id: row.id, firm: row.firm, name: row.ledgerName, salesman: row.salesman || 'Unassigned',
    state: row.state || '', mobile: row.mobile || '', outstanding: row.outstanding || 0,
    ageNote: ageNoteOf(row.outstanding || 0, oldestBillDate, row.inactiveDays), riskScore: row.riskScore || 0, creditLimit: row.creditLimit ?? null,
    overCreditLimit: Boolean(row.overCreditLimit),
  };
}

function RetailerWorkbench({ firm, onOpen }: { firm: string; onOpen: (id: string, tab?: Tab) => void }) {
  const navigate = useNavigate();
  const { permissions, user } = useAuth();
  const canInbox = pcPathOpen(user?.role, '/whatsapp-connect', permissions);
  const canUseCreditFeeds = can(permissions, 'manageCreditControl');
  const [status, setStatus] = useState<WorkbenchStatus>('open');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data: bundle, loading: bundleLoading, error: bundleError, reload } = useAsync(async () => {
    const allCount = await retailerRepo.list({ firm, sort: 'outstanding', limit: 200 });
    const counts = allCount.outstandingCounts;
    const openCount = counts ? counts.open : (await retailerRepo.list({ firm, sort: 'outstanding', minOutstanding: 0.01, limit: 1 })).total;
    const settledCount = counts ? counts.settled : (await retailerRepo.list({ firm, sort: 'totalSales', maxOutstanding: 0, limit: 1 })).total;
    if (!canUseCreditFeeds) {
      return {
        allCount: allCount.total, allRows: allCount.rows, openCount, settledCount,
        activeHolds: [], activePromises: [], riskRows: [], creditFeedsAvailable: false,
      };
    }
    const [holdsResult, promisesResult, riskResult] = await Promise.allSettled([
      creditControlRepo.holds(firm),
      creditControlRepo.promises(firm),
      creditControlRepo.outstandingRisk(firm),
    ]);
    const holds = holdsResult.status === 'fulfilled' ? holdsResult.value : { rows: [] };
    const promises = promisesResult.status === 'fulfilled' ? promisesResult.value : { rows: [] };
    const risk = riskResult.status === 'fulfilled' ? riskResult.value : { rows: [] };
    const activeHolds = holds.rows.filter((row) => !['Released', 'Closed', 'Cancelled'].includes(row.hold_status));
    const activePromises = promises.rows.filter((row) => !['Fulfilled', 'Failed', 'Cancelled', 'Closed'].includes(row.liveStatus || row.promise_status));
    return {
      allCount: allCount.total, allRows: allCount.rows, openCount, settledCount,
      activeHolds, activePromises, riskRows: risk.rows,
      creditFeedsAvailable: holdsResult.status === 'fulfilled' && promisesResult.status === 'fulfilled' && riskResult.status === 'fulfilled',
    };
  }, [firm, canUseCreditFeeds]);

  const { data: list, loading: listLoading, error: listError } = useAsync(async () => {
    if (status !== 'settled') return null;
    return retailerRepo.list({ firm, sort: 'totalSales', maxOutstanding: 0, limit: 200 });
  }, [firm, status]);

  const rows = useMemo(() => {
    if (!bundle) return (list?.rows || []).map((row) => fromRetailer(row));
    const oldest = new Map(bundle.riskRows.map((row) => [`${row.firm}::${row.retailer}`, row.oldestBillDate]));
    const toRow = (row: RetailerRow) => fromRetailer(row, oldest.get(`${row.firm}::${row.ledgerName}`));
    if (status === 'hold' && bundle.activeHolds.length) return bundle.activeHolds.map((hold) => {
      const risk = bundle.riskRows.find((row) => row.firm === hold.firm && row.retailer === hold.retailer_ledger_name);
      const outstanding = hold.outstanding_amount || risk?.outstanding || 0;
      return {
        id: encodeRetailerId(hold.firm, hold.retailer_ledger_name), firm: hold.firm, name: hold.retailer_ledger_name,
        salesman: risk?.salesman || 'Unassigned', state: '', mobile: risk?.mobile || '',
        outstanding, ageNote: ageNoteOf(outstanding, risk?.oldestBillDate, null),
        riskScore: 0, creditLimit: null, overCreditLimit: true,
      };
    });
    if (status === 'hold') return bundle.allRows.filter((row) => row.overCreditLimit).map(toRow);
    if (status === 'promised' && bundle.activePromises.length) return bundle.activePromises.map((promise) => {
      const risk = bundle.riskRows.find((row) => row.firm === promise.firm && row.retailer === promise.retailer_ledger_name);
      const outstanding = promise.outstanding_amount || risk?.outstanding || 0;
      return {
        id: encodeRetailerId(promise.firm, promise.retailer_ledger_name), firm: promise.firm, name: promise.retailer_ledger_name,
        salesman: promise.salesman || risk?.salesman || 'Unassigned', state: '', mobile: risk?.mobile || '',
        outstanding, ageNote: ageNoteOf(outstanding, risk?.oldestBillDate, null),
        riskScore: 0, creditLimit: null, overCreditLimit: false,
      };
    });
    if (status === 'promised') return [];
    if (status === 'settled') return (list?.rows || []).map(toRow);
    if (status === 'open') return bundle.allRows.filter((row) => row.outstanding >= 0.01).map(toRow);
    return bundle.allRows.map(toRow);
  }, [bundle, list, status]);

  const matchingRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? rows.filter((row) => (row.name + ' ' + row.salesman + ' ' + row.state).toLowerCase().includes(query)) : rows;
  }, [rows, search]);
  const visibleRows = useMemo(() => matchingRows.slice(0, 8), [matchingRows]);

  useEffect(() => {
    if (!visibleRows.some((row) => row.id === selectedId)) setSelectedId(visibleRows[0]?.id || null);
  }, [visibleRows, selectedId]);

  const selected = visibleRows.find((row) => row.id === selectedId) || visibleRows[0] || null;
  const selectedFirm = selected?.firm || firm;
  const { data: detail, loading: detailLoading, reload: reloadDetail } = useAsync(
    () => selected ? retailerRepo.detail(selected.id, selectedFirm) : Promise.resolve(null),
    [selected?.id, selectedFirm],
  );
  const retailer = detail?.retailer;
  const { data: prestigeOfSelected } = useAsync(
    () => selected ? retailerPrestigeRepo.retailer(selected.id, undefined, selectedFirm).catch(() => null) : Promise.resolve(null),
    [selected?.id, selectedFirm],
  );
  const selectedTier = useMemo(() => {
    const key = prestigeOfSelected?.ok ? prestigeOfSelected.assignment?.approved_tier_key : null;
    if (!key) return null;
    const t = (prestigeOfSelected?.tiers || []).find((x) => x.tier_key === key);
    return { tierName: t?.name || key, visualToken: t?.visual_token };
  }, [prestigeOfSelected]);
  const activeHold = bundle?.activeHolds.find((row) => row.firm === selectedFirm && row.retailer_ledger_name === selected?.name);
  const activePromise = bundle?.activePromises.find((row) => row.firm === selectedFirm && row.retailer_ledger_name === selected?.name);
  const risk = bundle?.riskRows.find((row) => row.firm === selectedFirm && row.retailer === selected?.name);
  const [decide, setDecide] = useState<null | 'promise' | 'hold'>(null);
  const [decideNote, setDecideNote] = useState('');
  const [releasing, setReleasing] = useState(false);
  useEffect(() => { setDecide(null); setDecideNote(''); }, [selected?.id]);
  const shopRow: OutstandingRiskRow | null = selected
    ? (risk || ({ firm: selectedFirm, retailer: selected.name, salesman: selected.salesman || '', outstanding: Number(retailer?.outstanding ?? selected.outstanding ?? 0), overdue: 0 } as unknown as OutstandingRiskRow))
    : null;
  const afterDecide = (note: string) => { setDecideNote(note); reload(); reloadDetail(); };
  const releaseActiveHold = async () => {
    if (!activeHold) return;
    if (!window.confirm(`Release the payment hold on ${activeHold.retailer_ledger_name}${activeHold.order_ref ? ` (order ${activeHold.order_ref})` : ''}? New orders for this shop will no longer wait on payment.`)) return;
    setReleasing(true);
    try {
      const r: any = await creditControlRepo.releaseHold(activeHold.id, activeHold.firm, 'admin');
      afterDecide(r && r.ok === false ? (r.error || 'Could not release the hold.') : 'Hold released.');
    } catch (e: any) { setDecideNote(e?.message || 'Could not release the hold.'); } finally { setReleasing(false); }
  };
  const exposure = retailer?.outstanding ?? selected?.outstanding ?? 0;
  const creditLimit = retailer?.creditLimit ?? selected?.creditLimit ?? 0;
  const exposurePct = creditLimit > 0 ? Math.round((exposure / creditLimit) * 100) : 0;
  const exposureLabel = exposurePct > 300 ? `${Math.round(exposurePct / 100)}× over limit` : `${exposurePct}%`;
  const decisionRequired = Boolean(activeHold || retailer?.overCreditLimit || exposure > 0);
  const fallbackHoldCount = bundle?.allRows.filter((row) => row.overCreditLimit).length || 0;
  const tabs: { id: WorkbenchStatus; label: string; count: number | string }[] = [
    { id: 'open', label: 'Open', count: bundle?.openCount || 0 },
    { id: 'hold', label: 'On hold', count: bundle?.creditFeedsAvailable ? bundle.activeHolds.length : fallbackHoldCount },
    { id: 'promised', label: 'Promised', count: bundle?.creditFeedsAvailable ? bundle.activePromises.length : '-' },
    { id: 'settled', label: 'Settled', count: bundle?.settledCount || 0 },
    { id: 'all', label: 'All', count: bundle?.allCount || 0 },
  ];

  if (bundleError && !bundle) return <ErrorState error={bundleError} onRetry={reload} />;

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto border-b border-[var(--border)]">
        {tabs.map((tab) => <button key={tab.id} onClick={() => setStatus(tab.id)} className={"-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold " + (status === tab.id ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text)]')}>
          {tab.label}<span className="rounded-full bg-[var(--surface-3)] px-1.5 py-0.5 text-[10px]">{tab.count}</span>
        </button>)}
      </div>

      <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-1)]">
          <div className="border-b border-[var(--border)] p-3">
            <label className="relative block">
              <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-4)]" width={15} height={15} />
              <input className="input w-full pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find account..." />
            </label>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-4)]">{status === 'open' && bundle && !search.trim() ? `${bundle.openCount.toLocaleString('en-IN')} in this list` : status === 'all' && bundle && !search.trim() ? `${bundle.allCount.toLocaleString('en-IN')} in this list` : `${matchingRows.length.toLocaleString('en-IN')} shown`}</span>
              <CreditLimitsBulk rows={matchingRows} firm={firm} onDone={() => { reload(); reloadDetail(); }}
                loadAll={status === 'hold' || status === 'promised' ? undefined : async () => {
                  const res = await retailerRepo.list({ firm, sort: 'outstanding', limit: 100000, search: search.trim() || undefined,
                    ...(status === 'open' ? { minOutstanding: 0.01 } : status === 'settled' ? { maxOutstanding: 0 } : {}) } as any);
                  return (res.rows || []).map((r: any) => ({ id: r.id, name: r.ledgerName }));
                }}
                scopeLabel={`${tabs.find((t) => t.id === status)?.label || 'All'}${search.trim() ? ` matching "${search.trim()}"` : ''}`} />
            </div>
          </div>
          {(bundleLoading || listLoading) && <div className="p-6"><Loading label="Loading accounts..." /></div>}
          {listError && status !== 'hold' && status !== 'promised' && <div className="p-3 text-xs text-red-600">{listError}</div>}
          {!bundleLoading && !listLoading && visibleRows.length === 0 && <div className="p-8 text-center text-sm text-[var(--text-4)]">{status === 'promised' && bundle && !bundle.creditFeedsAvailable ? 'Promise status needs Credit Control read access for this account.' : 'No accounts in this state.'}</div>}
          {visibleRows.map((row, index) => <button key={row.id + index} onClick={() => setSelectedId(row.id)} style={{ ['--enter-i' as any]: Math.min(index, 12) }} className={"enter row-live flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-3 text-left last:border-0 " + (selected?.id === row.id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-2)]')}>
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-[var(--accent-soft-2)] text-[10px] font-bold text-[var(--accent-text)]">{initials(row.name)}</span>
            <span className="min-w-0 flex-1"><b className="block break-words text-[13px]">{row.name}</b><span className="block break-words text-[11px] text-[var(--text-4)]">{[row.state, row.salesman].filter(Boolean).join(' - ')}</span></span>
            <span className="text-right"><b className={"block text-[13px] " + (row.outstanding > 0 ? 'text-red-600' : 'text-[var(--text)]')}>{row.outstanding > 0 ? compactInr(row.outstanding) : '-'}</b><span className="text-[10px] normal-nums text-[var(--text-4)]">{row.ageNote}</span></span>
          </button>)}
          <div className="border-t border-[var(--border)] px-4 py-2.5 text-xs text-[var(--text-4)]">{visibleRows.length} shown{status === 'all' && bundle ? ` of ${bundle.allCount}` : ''}</div>
        </section>

        <div className="space-y-4">
          <section className="overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-1)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3"><div className="flex items-center gap-2"><IconShield width={15} height={15} /><b className="text-sm">Account under review</b></div><span className="text-xs text-[var(--text-4)]">{decisionRequired ? 'decision required' : 'account current'}</span></div>
            {!selected ? <div className="p-10 text-center text-sm text-[var(--text-4)]">Choose an account to review.</div> : <>
              <div className="flex flex-wrap items-center gap-4 px-5 py-4">
                <span className="grid h-12 w-12 place-items-center rounded-[12px] bg-[var(--accent-soft-2)] text-sm font-bold text-[var(--accent-text)]">{initials(selected.name)}</span>
                <div className="min-w-[min(100%,12rem)] flex-1"><h2 className="break-words font-[family-name:var(--f-display)] text-[20px] font-bold">{selected.name}</h2><div className="mt-1 flex flex-wrap gap-1.5">
                  {selectedTier && <RetailerTierIdentity compact showScore={false} tierName={selectedTier.tierName} visualToken={selectedTier.visualToken} title="Prestige tier (Retailer Prestige)" />}
                  {retailer?.importanceLevel && <span className="rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[11px] text-[var(--accent-text)]">{retailer.importanceLevel}</span>}
                  {selected.state &&<span className="rounded-full border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--text-3)]">{selected.state}</span>}
                  <span className="rounded-full border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--text-3)]">Salesman: {selected.salesman}</span>
                  {activeHold && <span className="rounded-full bg-red-100 px-2 py-1 text-[11px] text-red-700">Credit hold</span>}
                </div></div>
                <div className="flex flex-wrap gap-2">
                  {canInbox && <button onClick={() => navigate(`/whatsapp-connect?retailer=${encodeURIComponent(selected.name)}`)} className="flex items-center gap-1.5 rounded-[9px] border border-[var(--border)] px-3 py-2 text-xs font-semibold"><IconUsers width={13} height={13} /> WhatsApp</button>}
                  {selected.mobile && <a href={`tel:${selected.mobile}`} className="flex items-center gap-1.5 rounded-[9px] border border-[var(--border)] px-3 py-2 text-xs font-semibold"><IconArrow width={13} height={13} /> Call</a>}
                  <button onClick={() => onOpen(selected.id)} className="rounded-[9px] bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white">Open full 360</button>
                </div>
              </div>
              <div className="grid border-t border-[var(--border)] sm:grid-cols-2 xl:grid-cols-4">
                {[['Exposure', compactInr(exposure)], ['Credit limit', creditLimit > 0 ? compactInr(creditLimit) : 'Not set'], ['Oldest bill', risk?.oldestBillDate ? displayEventDate(risk.oldestBillDate) : 'Not available'], ['Open promises', detail?.pending.openPromiseCount ?? (activePromise ? 1 : 0)]].map(([label, value]) => <div key={String(label)} className="border-b border-r border-[var(--border)] px-5 py-4 last:border-r-0 xl:border-b-0"><div className="text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--text-4)]">{label}</div><div className="mt-1 text-[17px] font-bold">{value}</div>
                  {label === 'Credit limit' && retailer && <CreditLimitEdit retailerId={selected.id} manual={!!retailer.creditLimitManual} computed={retailer.creditLimitComputed} onSaved={() => { reloadDetail(); reload(); }} className="mt-1" />}
                </div>)}
              </div>
              {creditLimit > 0 && <div className="px-5 py-3"><div className="mb-2 flex items-center justify-between text-xs text-[var(--text-3)]"><span>Exposure against limit</span><b className={exposurePct > 100 ? 'text-red-600' : ''}>{exposureLabel}</b></div><div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]"><div className={"h-full rounded-full " + (exposurePct > 100 ? 'bg-red-500' : 'bg-[var(--accent)]')} style={{ width: `${Math.min(100, exposurePct)}%` }} /></div></div>}
            </>}
          </section>

          {selected && <div className="grid gap-4 xl:grid-cols-2">
            <section className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-1)]">
              <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3"><IconClock width={15} height={15} /><b className="text-sm">What happened so far</b></div>
              <div className="space-y-1 p-4">
                {detailLoading && <Loading label="Loading account history..." />}
                {!detailLoading && (detail?.timeline || []).slice(0, 4).map((event, index) => <div key={index} className="enter flex gap-3 pb-4 last:pb-0" style={{ ['--enter-i' as any]: Math.min(index, 12) }}><span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"><IconClock width={12} height={12} /></span><div><b className="block text-[13px]">{event.action}</b><p className="mt-0.5 text-xs text-[var(--text-3)]">{[event.module, event.status, event.note].filter(Boolean).join(' - ') || 'Account event'}</p><time className="mt-1 block text-[10px] text-[var(--text-4)]">{displayEventDate(event.date)}</time></div></div>)}
                {!detailLoading && !(detail?.timeline || []).length && <div className="py-8 text-center text-sm text-[var(--text-4)]">No account events are recorded yet.</div>}
              </div>
            </section>
            <section className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-1)]">
              <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3"><IconRefresh width={15} height={15} /><b className="text-sm">Decide</b></div>
              <div className="space-y-2 p-4">
                <button disabled={!activeHold || !canUseCreditFeeds || releasing} title={!canUseCreditFeeds ? 'Needs the Credit Control permission' : !activeHold ? 'This shop has no hold' : undefined} onClick={() => void releaseActiveHold()} className="flex w-full items-center gap-2 rounded-[9px] bg-[var(--accent)] px-3 py-2 text-left text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"><IconShield width={13} height={13} /> {releasing ? 'Releasing…' : activeHold ? 'Release the hold for this order' : 'No hold to release'}</button>
                <button onClick={() => navigate(`/payment-reminders?retailer=${encodeURIComponent(selected.name)}${String(selected.mobile || '').replace(/\D/g, '').length >= 10 ? `&phone=${encodeURIComponent(selected.mobile)}` : ''}`)} className="flex w-full items-center gap-2 rounded-[9px] border border-[var(--border)] px-3 py-2 text-left text-xs font-semibold"><IconReceipt width={13} height={13} /> Send a reminder with the statement</button>
                <button onClick={() => { setDecideNote(''); setDecide('promise'); }} className="flex w-full items-center gap-2 rounded-[9px] border border-[var(--border)] px-3 py-2 text-left text-xs font-semibold"><IconClock width={13} height={13} /> Record a payment promise</button>
                <button onClick={() => navigate(`/bulk-formula-editor?retailer=${encodeURIComponent(selected.name)}`)} className="flex w-full items-center gap-2 rounded-[9px] border border-[var(--border)] px-3 py-2 text-left text-xs font-semibold"><IconRefresh width={13} height={13} /> Recalculate the limit formula</button>
                <button disabled={!canUseCreditFeeds} title={!canUseCreditFeeds ? 'Needs the Credit Control permission' : undefined} onClick={() => { setDecideNote(''); setDecide('hold'); }} className="flex w-full items-center gap-2 rounded-[9px] border border-red-200 bg-red-50 px-3 py-2 text-left text-xs font-semibold text-red-700 disabled:cursor-not-allowed disabled:opacity-45"><IconWallet width={13} height={13} /> {activeHold ? 'Keep on hold and notify the salesman' : 'Put on hold and notify the salesman'}</button>
                {decideNote && <p role="status" className="rounded-[8px] bg-[var(--surface-2)] px-2 py-1.5 text-[11px] font-medium text-[var(--text-2)]">{decideNote}</p>}
                <p className="pt-1 text-[11px] leading-4 text-[var(--text-4)]">Release, promise and hold are saved here, each in the Credit Control audit log. Reminders and the limit formula open their own page on this shop. The salesman note goes to their bell in this app, not WhatsApp.</p>
                {decide === 'promise' && shopRow && <CreatePromiseModal row={shopRow} onClose={() => setDecide(null)} onCreated={() => afterDecide('Promise saved.')} />}
                {decide === 'hold' && shopRow && <CreateHoldModal row={shopRow} notifyDefault defaultOrderRef={activeHold?.order_ref || ''} onClose={() => setDecide(null)}
                  onCreated={(r) => afterDecide(holdSavedText({ ...r, retailer: undefined }))} />}
              </div>
            </section>
          </div>}
        </div>
      </div>
    </div>
  );
}

export default function Retailer360Page() {
  const { firm } = useApp();
  const [tab, setTab] = useState<'workbench' | 'dashboard' | 'master' | 'celebrations'>('workbench');
  const navigate = useNavigate();
  const openRetailer = (id: string, t?: Tab) => {
    navigate(`/retailer-360/${encodeURIComponent(id)}${t ? `?tab=${encodeURIComponent(t)}` : ''}`);
  };
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const id = searchParams.get('id');
    if (id) {
      openRetailer(id, (searchParams.get('tab') as Tab) || undefined);
      setSearchParams({}, { replace: true });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [masterPreset, setMasterPreset] = useState<Partial<RetailerListParams>>({});
  const goMaster = (p: Partial<RetailerListParams>) => { setMasterPreset(p); setTab('master'); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
        <div className="text-[length:var(--t-micro)] font-bold text-[var(--accent-text)]">Customers &amp; Sales · Retailer 360</div>
        <h1 className="mt-1 font-[family-name:var(--f-display)] text-[length:var(--t-2xl)] font-bold tracking-tight">Retailer 360</h1>
          <p className="text-[length:var(--t-base)] text-[var(--text-3)]">Everything about one retailer on a single page.</p>
        </div>
        { }
        <div className="flex flex-wrap gap-1 rounded-[var(--r-pill)] p-1" style={{ background: 'var(--surface-3)' }}>
          {([['workbench', 'Account workbench'], ['dashboard', 'Analytics'], ['master', 'Full directory'], ['celebrations', 'Celebrations']] as const).map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)}
              className="whitespace-nowrap rounded-[var(--r-pill)] px-3 py-1.5 text-[length:var(--t-sm)] font-semibold transition-colors"
              style={tab === key
                ? { background: 'var(--surface)', color: 'var(--accent-text)', boxShadow: 'var(--sh-1)' }
                : { color: 'var(--text-3)' }}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'workbench' && <RetailerWorkbench firm={firm} onOpen={openRetailer} />}
      {tab === 'dashboard' && <Dashboard firm={firm} onOpen={openRetailer} onAct={goMaster} />}
      {tab === 'master' && <Master key={JSON.stringify(masterPreset)} firm={firm} onOpen={openRetailer} preset={masterPreset} />}
      {tab === 'celebrations' && <CelebrationsTab firm={firm} />}
    </div>
  );
}
