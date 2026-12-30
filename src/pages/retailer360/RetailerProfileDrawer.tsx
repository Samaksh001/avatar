import { inrExact } from '../../utils/format';
import { visitOrderWord } from '../../utils/visitOrder';
import { noOwnBrandCard } from '../../app/company';
import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { EmptyState, Loading, ErrorState, TableSkeleton } from '../../components/common/States';
import { ShopAccount } from '../../components/retailer/ShopAccount';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { retailerRepo, type ScoreWeights } from '../../data/repositories/retailerRepo';
import { retailerPrestigeRepo } from '../../data/repositories/retailerPrestigeRepo';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import { schemeRepo } from '../../data/repositories/schemeRepo';
import { getToken } from '../../data/repositories/iamRepo';
import { RetailerTierIdentity } from '../../components/retailerPrestige/RetailerTierIdentity';
import { useAuth } from '../../app/useAuth';
import { pcPathOpen } from '../../app/routeAccess';
import { useApp } from '../../app/store';
import { useNamedFirmScope } from '../../app/firmScope';
import { can } from '../../lib/permissions';
import { CreditLimitEdit } from '../../components/retailer/CreditLimitEdit';
import { fmtDate, inr, decodeRetailerId } from './Retailer360Page';
import { Ring, AreaTrend, Donut, Delta } from '../../components/charts/Charts';
import { IconReceipt, IconSpark, IconUsers, IconWallet, IconClock, IconLayers, IconBook, IconArrow, IconMap, IconBox, IconSales, IconSearch, IconAlert, IconRefresh } from '../../components/ui/Icons';
import type { RetailerMismatch } from '../../types/retailer';
import type { ConfirmationRequest } from '../../types/accountConfirmation';
import { DrilldownDrawer, DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { ProductDetailDrawer } from '../product-intelligence/ProductDetailDrawer';
import { RecordSheet, type RecordRequest } from '../../components/records/RecordSheet';
import { StaleSyncOverride, isStaleSyncError } from '../accountConfirmation/StaleSyncOverride';
import { Narration } from '../../components/records/Narration';

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const compactInr = (value?: number | null) => {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const n = Number(value); const abs = Math.abs(n); const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)}L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
};

const productItemKey = (firmKey: string, tallyName: string) => `${firmKey.toLowerCase().trim()}::${(tallyName || '').toLowerCase().trim()}`;

function OvCard({ icon, title, sub, action, foot, pad = true, children }: {
  icon?: React.ReactNode; title: string; sub?: string; action?: React.ReactNode; foot?: React.ReactNode; pad?: boolean; children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      <div className="flex items-center gap-3 border-b px-[var(--card-p)] py-[13px]" style={{ borderColor: 'var(--border-soft)' }}>
        {icon && <span style={{ color: 'var(--text-3)' }}>{icon}</span>}
        <h3 className="min-w-0 flex-1 text-[length:var(--t-base)] font-semibold tracking-[-0.005em]" style={{ color: 'var(--text)' }}>{title}</h3>
        {sub && <span className="break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{sub}</span>}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      <div className={pad ? 'p-[var(--card-p)]' : ''}>{children}</div>
      {foot && <div className="border-t bg-[var(--surface-2)] px-[var(--card-p)] py-[11px]" style={{ borderColor: 'var(--border-soft)' }}>{foot}</div>}
    </section>
  );
}
function KV({ k, v, tone }: { k: React.ReactNode; v: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-[7px] last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
      { }
      <span className="min-w-0 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>{k}</span>
      <span className="shrink-0 text-[length:var(--t-sm)] font-semibold tabular-nums" style={{ color: tone || 'var(--text)' }}>{v}</span>
    </div>
  );
}
function OvEmpty({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>{children}</p>;
}

function TabMetricStrip({ items }: { items: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: string }[] }) {
  return (
    <section className="grid overflow-hidden rounded-[var(--r-lg)] border bg-[var(--surface)] shadow-[var(--sh-1)] sm:grid-cols-2 lg:grid-cols-4" style={{ borderColor: 'var(--border)' }}>
      {items.map((item, index) => (
        <div key={item.label} className={`min-w-0 px-[var(--card-p)] py-4 ${index ? 'sm:border-l' : ''} ${index > 1 ? 'border-t lg:border-t-0' : ''}`} style={{ borderColor: 'var(--border-soft)' }}>
          <div className="text-[length:var(--t-micro)] font-bold uppercase tracking-[0.09em]" style={{ color: 'var(--text-4)' }}>{item.label}</div>
          <div className="mt-1 text-[length:var(--t-xl)] font-bold leading-none tracking-[-0.025em] tabular-nums" style={{ color: item.tone || 'var(--text)', fontFamily: 'var(--f-display)' }}>{item.value}</div>
          {item.note != null && <div className="mt-1.5 truncate text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{item.note}</div>}
        </div>
      ))}
    </section>
  );
}

const TABS = ['Overview', 'Sales', 'Products', 'Outstanding & Promises', 'Orders & Dispatch', 'Schemes', 'Complaints', 'Timeline', 'Risk & Opportunity', 'Prestige', 'Account Statement', 'Profile & Notes'] as const;
export type Tab = typeof TABS[number];

const IMPORTANCE = ['Normal', 'Important', 'Key Retailer', 'Project Retailer', 'Risky', 'Inactive'];
const CREDIT = ['Unknown', 'Good', 'Average', 'Slow', 'Risky', 'Blocked'];

const SEVERITY_TONE: Record<RetailerMismatch['severity'], string> = {
  OK: 'bg-[var(--surface-3)] text-[var(--text-3)]',
  Pending: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  Mismatch: 'bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300',
  Risk: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  'Needs Action': 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300 font-semibold',
};

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  if (noOwnBrandCard(label)) return null;
  return <div><div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div><div className="text-sm">{value ?? '—'}</div></div>;
}

const WEIGHT_FIELDS: { key: keyof ScoreWeights; label: string; step?: number; min: number; max: number }[] = [
  { key: 'riskOutstandingMaxPts', label: 'Risk: outstanding balance (max)', min: 0, max: 100 },
  { key: 'riskInactiveMaxPts', label: 'Risk: long inactivity (max)', min: 0, max: 100 },
  { key: 'riskLowRepeatPts', label: 'Risk: fewer than 3 bills ever', min: 0, max: 100 },
  { key: 'riskOutstandingOverHalfSalesPts', label: 'Risk: outstanding over half of sales', min: 0, max: 100 },
  { key: 'oppWholesaleGapMaxPts', label: 'Opportunity: wholesale-heavy, low Avatar (max)', min: 0, max: 100 },
  { key: 'oppLowPenetrationPts', label: 'Opportunity: low Avatar penetration', min: 0, max: 100 },
  { key: 'oppActiveBuyerPts', label: 'Opportunity: bought within 45 days', min: 0, max: 100 },
  { key: 'oppBroadBasketPts', label: 'Opportunity: 5+ categories', min: 0, max: 100 },
  { key: 'oppFrequentBuyerPts', label: 'Opportunity: 6+ bills ever', min: 0, max: 100 },
  { key: 'creditLimitMonths', label: 'Credit limit: months of average monthly sale', min: 0.5, max: 24 },
];

function ScoreWeightsPanel({ firm }: { firm: string }) {
  const { data, reload } = useAsync(() => retailerRepo.getScoreWeights(firm), [firm]);
  const [form, setForm] = useState<Partial<ScoreWeights>>({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const { data: history, reload: reloadHistory } = useAsync(() => retailerRepo.scoreWeightsHistory(20, firm), [firm]);
  const [rollingBack, setRollingBack] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{ totalRetailers: number; rows: { ledgerName: string; firm: string; riskBefore: number; riskAfter: number; opportunityBefore: number; opportunityAfter: number; creditLimitBefore: number | null; creditLimitAfter: number | null }[] } | null>(null);
  React.useEffect(() => { if (data?.weights) setForm(data.weights); }, [data]);
  const isDirty = data?.weights && WEIGHT_FIELDS.some((f) => form[f.key] !== data.weights[f.key]);
  const fieldErrors = React.useMemo(() => {
    const errs: Partial<Record<keyof ScoreWeights, string>> = {};
    for (const f of WEIGHT_FIELDS) {
      const v = form[f.key];
      if (v === undefined || v === null || (v as any) === '') { errs[f.key] = 'Required.'; continue; }
      const n = Number(v);
      if (!Number.isFinite(n)) { errs[f.key] = 'Must be a number.'; continue; }
      if (n < f.min) errs[f.key] = `Cannot be below ${f.min}.`;
      else if (n > f.max) errs[f.key] = `Cannot be above ${f.max}.`;
    }
    return errs;
  }, [form]);
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const save = async () => {
    setErr(null); setSaving(true);
    try {
      const res = await retailerRepo.setScoreWeights(form);
      if (!res.ok) { setErr((res as any).error || 'Could not save -- invalid values.'); return; }
      reload(); reloadHistory(); setPreview(null);
    }
    catch (e: any) { setErr(e?.message || 'Could not save.'); } finally { setSaving(false); }
  };
  const resetDefaults = () => data?.defaults && setForm(data.defaults);
  const runPreview = async () => {
    setPreviewing(true);
    try { const res = await retailerRepo.previewScoreWeights(firm, form, 15); if (res.ok) setPreview(res); }
    catch (e: any) { setErr(e?.message || 'Could not preview.'); } finally { setPreviewing(false); }
  };
  const rollback = async (versionId: number) => {
    if (!window.confirm('Restore this exact prior version of the weights? The current version stays recoverable too.')) return;
    setRollingBack(versionId);
    try { const res = await retailerRepo.rollbackScoreWeights(versionId); if (!res.ok) setErr(res.error || 'Rollback failed'); else { reload(); reloadHistory(); setPreview(null); } }
    finally { setRollingBack(null); }
  };
  if (!data?.weights) return null;
  return (
    <div className="border-t border-[var(--border)] pt-3">
      <p className="mb-1 font-semibold text-[var(--text)]">Edit the point values (applies to every retailer)</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {WEIGHT_FIELDS.map((f) => (
          <label key={f.key} className="flex items-center justify-between gap-2 text-[11px]">
            <span>{f.label}{fieldErrors[f.key] && <span className="ml-1 text-red-600 dark:text-red-400">— {fieldErrors[f.key]}</span>}</span>
            <input
              type="number" min={0} step={f.step ?? 1}
              className={`input w-16 py-0.5 text-right text-xs ${fieldErrors[f.key] ? 'border-red-500 focus:border-red-500' : ''}`}
              value={form[f.key] ?? ''}
              aria-invalid={!!fieldErrors[f.key]}
              onChange={(e) => setForm((s) => ({ ...s, [f.key]: Number(e.target.value) }))}
            />
          </label>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className="btn-primary px-2 py-1 text-[11px]" disabled={saving || hasFieldErrors} title={hasFieldErrors ? 'Fix the highlighted field(s) first.' : ''} onClick={save}>{saving ? 'Saving…' : 'Save point values'}</button>
        <button className="btn-outline px-2 py-1 text-[11px]" disabled={saving} onClick={resetDefaults}>Reset to defaults</button>
        <button className="btn-outline px-2 py-1 text-[11px]" disabled={previewing || !isDirty || hasFieldErrors} title={hasFieldErrors ? 'Fix the highlighted field(s) first.' : 'Score real retailers with these draft values — nothing is saved.'} onClick={runPreview}>{previewing ? 'Computing…' : 'Preview effect'}</button>
        <button className="text-[11px] text-[var(--text-3)] underline" onClick={() => setShowHistory((s) => !s)}>{showHistory ? 'Hide history' : `Version history (${history?.rows.length || 0})`}</button>
        {err && <span className="text-red-600 dark:text-red-400">{err}</span>}
      </div>
      {preview && (
        <div className="mt-2 rounded-lg border border-[var(--border)] p-2 text-[11px]">
          <div className="mb-1 font-medium">Sample of {preview.totalRetailers} retailer(s), biggest movers:</div>
          {preview.rows.map((r) => (
            <div key={r.firm + r.ledgerName} className="flex justify-between">
              <span className="break-words pr-2">{r.ledgerName} <span className="text-[var(--text-4)]">· {r.firm}</span></span>
              <span className="shrink-0 tabular-nums">Risk {r.riskBefore}→{r.riskAfter} · Opp {r.opportunityBefore}→{r.opportunityAfter}{r.creditLimitBefore !== r.creditLimitAfter && <> · Limit {r.creditLimitBefore ?? '—'}→{r.creditLimitAfter ?? '—'}</>}</span>
            </div>
          ))}
        </div>
      )}
      {showHistory && (
        <div className="mt-2 space-y-1">
          {(history?.rows || []).map((v) => (
            <div key={v.id} className="flex items-center justify-between rounded border border-[var(--border)] p-1.5 text-[11px]">
              <div><span className="font-medium">{new Date(v.createdAt).toLocaleString('en-IN')}</span> <span className="text-[var(--text-4)]">· {v.author || 'system'}</span>{v.note && <div className="text-[var(--text-4)]">{v.note}</div>}</div>
              <button className="btn-outline px-1.5 py-0.5 text-[11px]" disabled={rollingBack === v.id} onClick={() => rollback(v.id)}>{rollingBack === v.id ? 'Restoring…' : 'Restore'}</button>
            </div>
          ))}
          {!(history?.rows || []).length && <p className="text-[var(--text-4)]">No changes recorded yet — still at defaults.</p>}
        </div>
      )}
    </div>
  );
}

function MismatchBanner({ mismatches, onOpenTab }: { mismatches: RetailerMismatch[]; onOpenTab: (t: Tab) => void }) {
  const active = mismatches.filter((m) => m.severity !== 'OK');
  if (active.length === 0) return null;
  const target = (m: RetailerMismatch): { tab: Tab; label: string } => {
    const t = `${m.issue} ${m.source}`.toLowerCase();
    if (/short|dispatch|transit|deliver/.test(t)) return { tab: 'Orders & Dispatch', label: 'See orders' };
    if (/outstanding|credit|promise|payment|collect/.test(t)) return { tab: 'Outstanding & Promises', label: 'See what they owe' };
    if (/visit|field/.test(t)) return { tab: 'Timeline', label: 'See visits' };
    if (/complaint/.test(t)) return { tab: 'Complaints', label: 'See complaints' };
    return { tab: 'Risk & Opportunity', label: 'See details' };
  };
  const tone = (sev: RetailerMismatch['severity']) => (sev === 'Needs Action' || sev === 'Risk' ? 'var(--bad)' : 'var(--warn)');
  return (
    <div className="mx-5 mt-3">
      <div className="mb-2 text-[11px] font-semibold text-[var(--text-4)]">To do for this shop · {active.length}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {active.slice(0, 4).map((m, i) => {
          const go = target(m);
          return (
            <div key={i} className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" style={{ borderLeft: `4px solid ${tone(m.severity)}` }}>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold leading-snug text-[var(--text)]">{m.issue.replace(/\s*—.*$/, '')}</div>
                <div className="mt-0.5 text-xs leading-snug text-[var(--text-3)]">{m.detail}</div>
              </div>
              <button type="button" className="shrink-0 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-text)] hover:border-[var(--accent)]" onClick={() => onOpenTab(go.tab)}>{go.label}</button>
            </div>
          );
        })}
      </div>
      {active.length > 4 && <button className="mt-2 text-xs font-semibold text-[var(--accent-text)] hover:underline" onClick={() => onOpenTab('Risk & Opportunity')}>+{active.length - 4} more</button>}
    </div>
  );
}

function PendingStrip({ pending }: { pending: import('../../types/retailer').RetailerDetailResponse['pending'] }) {
  const items = [
    { label: 'Pending Dispatch', value: pending.pendingDispatchCount, tone: pending.pendingDispatchCount > 0 ? 'amber' : 'ink' },
    { label: 'Shortage Value', value: inr(pending.shortageValue), tone: pending.shortageValue > 0 ? 'red' : 'ink' },
    { label: 'Open Promises', value: pending.openPromiseCount, tone: pending.openPromiseCount > 0 ? 'blue' : 'ink' },
    { label: 'Broken Promises', value: pending.brokenPromiseCount, tone: pending.brokenPromiseCount > 0 ? 'red' : 'ink' },
    { label: 'Last Visit', value: pending.lastVisitDate ? fmtDate(pending.lastVisitDate) : 'Never', tone: 'ink' },
  ];
  const toneClass: Record<string, string> = {
    ink: 'text-[var(--text)]', amber: 'text-amber-600 dark:text-amber-400',
    red: 'text-red-600 dark:text-red-400', blue: 'text-blue-600 dark:text-blue-400',
  };
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {items.map((it) => (
        <div key={it.label} className="rounded-lg border border-[var(--border)] p-2.5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-4)]">{it.label}</div>
          <div className={`mt-0.5 text-base font-semibold ${toneClass[it.tone]}`}>{it.value}</div>
        </div>
      ))}
    </div>
  );
}

function AccountConfirmationStatus({ requests, onOpenTab }: { requests: ConfirmationRequest[]; onOpenTab: (t: Tab) => void }) {
  if (!requests.length) return null;
  const latest = [...requests].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0];
  const openDisputeCount = requests.filter((r) => r.status === 'Disputed').length;
  const STATUS_TONE: Record<string, string> = {
    Confirmed: 'text-emerald-600 dark:text-emerald-400', Reconciled: 'text-blue-600 dark:text-blue-400',
    Disputed: 'text-red-600 dark:text-red-400', Sent: 'text-amber-600 dark:text-amber-400',
    Viewed: 'text-amber-600 dark:text-amber-400', Draft: 'text-[var(--text-4)]', Expired: 'text-[var(--text-4)]',
  };
  const isoDate = latest.resolved_at || latest.sent_at || latest.created_at;
  const dateLabel = isoDate ? new Date(isoDate).toLocaleDateString('en-IN') : '';
  return (
    <button className="flex w-full items-center justify-between rounded-lg border border-[var(--border)] p-2.5 text-left hover:bg-[var(--surface-2)]" onClick={() => onOpenTab('Account Statement')}>
      <div>
        <div className="text-[10px] uppercase tracking-wide text-[var(--text-4)]">Account Confirmation</div>
        <div className={`mt-0.5 text-sm font-semibold ${STATUS_TONE[latest.status] || 'text-[var(--text)]'}`}>
          {latest.status}{dateLabel ? ` · ${dateLabel}` : ''}
          {openDisputeCount > 0 && <span className="ml-2 chip bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300">{openDisputeCount} open dispute{openDisputeCount === 1 ? '' : 's'}</span>}
        </div>
      </div>
      <span className="text-xs text-[var(--text-4)]">View →</span>
    </button>
  );
}

export function RetailerProfileDrawer({ id, onClose, initialTab, mode = 'drawer' }: { id: string; onClose: () => void; initialTab?: Tab; mode?: 'drawer' | 'page' }) {
  const navigate = useNavigate();
  const asPage = mode === 'page';
  const { permissions, user } = useAuth();
  const canInbox = pcPathOpen(user?.role, '/whatsapp-connect', permissions);
  const { firm: companyId } = useApp();
  const weightsScope = useNamedFirmScope(companyId);
  const firm = decodeRetailerId(id)?.firm || '';
  const { data, loading, error, reload } = useAsync(() => retailerRepo.detail(id, companyId), [id, companyId]);
  const { data: prestige, reload: reloadPrestige } = useAsync(() => retailerPrestigeRepo.retailer(id, undefined, companyId), [id, companyId]);
  const [showScoreMethodology, setShowScoreMethodology] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [recalcError, setRecalcError] = useState<string | null>(null);
  const recalculatePrestige = async () => {
    setRecalcError(null); setRecalculating(true);
    try { await retailerPrestigeRepo.recalculateOne(id); reloadPrestige(); }
    catch (e: any) { setRecalcError(e?.message || 'Failed to recalculate.'); }
    finally { setRecalculating(false); }
  };
  const canOverrideScores = can(permissions, 'manageCreditControl');
  const [overrideRisk, setOverrideRisk] = useState('');
  const [overrideOpp, setOverrideOpp] = useState('');
  const [overrideLimit, setOverrideLimit] = useState('');
  const [overridePrestige, setOverridePrestige] = useState('');
  const [overrideNote, setOverrideNote] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  React.useEffect(() => {
    if (!data?.retailer) return;
    setOverrideRisk(data.retailer.riskScoreManual ? String(data.retailer.riskScore) : '');
    setOverrideOpp(data.retailer.opportunityScoreManual ? String(data.retailer.opportunityScore) : '');
    setOverrideLimit(data.retailer.creditLimitManual ? String(data.retailer.creditLimit) : '');
    setOverrideNote(data.retailer.scoreOverrideNote || '');
  }, [data?.retailer]);
  React.useEffect(() => {
    if (!prestige?.ok) return;
    setOverridePrestige(prestige.scoreOverride?.prestige_score_override != null ? String(prestige.scoreOverride.prestige_score_override) : '');
  }, [prestige?.scoreOverride?.prestige_score_override]);
  const saveOverride = async () => {
    setOverrideError(null); setSavingOverride(true);
    try {
      await retailerRepo.setScoreOverride(id, {
        risk_score_override: overrideRisk.trim() === '' ? null : Number(overrideRisk),
        opportunity_score_override: overrideOpp.trim() === '' ? null : Number(overrideOpp),
        credit_limit: overrideLimit.trim() === '' ? null : Number(overrideLimit),
        prestige_score_override: overridePrestige.trim() === '' ? null : Number(overridePrestige),
        note: overrideNote.trim() || null,
      });
      reload();
      reloadPrestige();
    } catch (e: any) { setOverrideError(e?.message || 'Could not save.'); } finally { setSavingOverride(false); }
  };
  const clearOverride = async (fields: string[]) => {
    setOverrideError(null); setSavingOverride(true);
    try { await retailerRepo.clearScoreOverride(id, fields); reload(); reloadPrestige(); }
    catch (e: any) { setOverrideError(e?.message || 'Could not clear.'); } finally { setSavingOverride(false); }
  };
  const { data: statements, reload: reloadStatements } = useAsync(() => accountConfirmationRepo.snapshotsByRetailerId(id, companyId), [id, companyId]);
  const { data: requests, reload: reloadRequests } = useAsync(() => (data?.retailer ? accountConfirmationRepo.requests(data.retailer.firm, data.retailer.ledgerName, companyId) : Promise.resolve({ rows: [] })), [id, companyId, data?.retailer?.firm, data?.retailer?.ledgerName]);
  const [inviting, setInviting] = useState<number | null>(null);
  const [inviteResult, setInviteResult] = useState<{ snapshotId: number; ok: boolean; link: string; linkIsPublic: boolean; phone?: string; error?: string } | null>(null);
  const sendInvite = async (snapshotId: number) => {
    setInviting(snapshotId); setInviteResult(null);
    try {
      const res = await accountConfirmationRepo.invite(snapshotId);
      if (res.ok && res.token) {
        setInviteResult({ snapshotId, ok: true, link: res.link || '', linkIsPublic: !!res.linkIsPublic, phone: res.phone });
        reloadRequests();
      } else {
        setInviteResult({ snapshotId, ok: false, link: '', linkIsPublic: false, error: res.error || 'Could not create invitation.' });
      }
    } catch (e: any) {
      setInviteResult({ snapshotId, ok: false, link: '', linkIsPublic: false, error: e?.message || 'Could not create invitation.' });
    } finally { setInviting(null); }
  };
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<{ text: string; stale: boolean } | null>(null);
  const generateStatement = async (staleReason?: string) => {
    if (!r) return;
    setGenError(null); setGenerating(true);
    try {
      const res = await accountConfirmationRepo.generateSnapshot({
        firm: r.firm, retailerLedgerName: r.ledgerName,
        ...(staleReason ? { forceStale: true, staleOverrideReason: `${staleReason} (${user?.name || 'staff'})` } : {}),
      });
      if (!res.ok) { setGenError({ text: res.error || 'Could not make the statement.', stale: isStaleSyncError(res) }); return; }
      reloadStatements();
    } catch (e: any) {
      setGenError({ text: e?.message || 'Could not make the statement.', stale: isStaleSyncError(e) });
    } finally { setGenerating(false); }
  };
  const [tab, setTab] = useState<Tab>(initialTab || 'Overview');
  const [productQuery, setProductQuery] = useState('');
  const [productClass, setProductClass] = useState('All');
  const [billDrill, setBillDrill] = useState<DrillRequest | null>(null);
  const [record, setRecord] = useState<RecordRequest | null>(null);
  const openOrder = (o: { no: string; date: string; key?: string; appOrderId?: number | null; status?: string }) => setRecord({
    kind: 'order', firm, orderNumber: o.no, party: data?.retailer?.ledgerName, date: o.date, label: `${o.appOrderId ? 'Order' : 'Sales order'} ${o.no} · ${fmtDate(o.date)}`,
    ...(o.appOrderId ? { appOrderId: o.appOrderId, status: o.status } : { orderKey: o.key || undefined }),
  });
  const openEvent = (event: { voucherId?: number | null; orderNumber?: string | null; orderKey?: string | null; appOrderId?: number | null; date: string; action: string; firm?: string }) => {
    if (event.voucherId) setRecord({ kind: 'bill', firm: event.firm || firm, voucherId: event.voucherId, label: event.action });
    else if (event.orderNumber) openOrder({ no: event.orderNumber, date: event.date, key: event.orderKey || undefined, appOrderId: event.appOrderId, status: data?.orders.find((o) => o.appOrderId && o.appOrderId === event.appOrderId)?.status });
  };
  const [openProductKey, setOpenProductKey] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [profile, setProfile] = useState<Record<string, any> | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const r = data?.retailer;
  React.useEffect(() => {
    if (r) setProfile({
      owner_name: r.ownerName, secondary_mobile: r.secondaryMobile, email: r.email,
      importance_level: r.importanceLevel, credit_behavior: r.creditBehavior,
      birthday: r.birthday, anniversary: r.anniversary, shop_opening_date: r.shopOpeningDate,
      competitor_brands: r.competitorBrands, notes: r.profileNotes,
    });
  }, [data]); // eslint-disable-line

  const [profileError, setProfileError] = useState<string | null>(null);
  const saveProfile = async () => {
    if (!profile) return;
    setProfileError(null); setSavingProfile(true);
    try { await retailerRepo.saveProfile(id, profile); reload(); }
    catch (e: any) { setProfileError(e?.message || 'Failed to save profile.'); }
    finally { setSavingProfile(false); }
  };
  const [noteError, setNoteError] = useState<string | null>(null);
  const addNote = async () => {
    if (!noteText.trim()) return;
    setNoteError(null); setSavingNote(true);
    try { await retailerRepo.addNote(id, noteText.trim()); setNoteText(''); reload(); }
    catch (e: any) { setNoteError(e?.message || 'Failed to add note.'); }
    finally { setSavingNote(false); }
  };

  const monthsFromLines = Array.isArray(data?.salesByMonth);
  const monthlyBilled = React.useMemo(() => {
    const buckets = new Map<string, number>();
    for (const m of data?.salesByMonth || []) {
      const digits = String(m.month || '').replace(/\D/g, '');
      if (digits.length < 6) continue;
      const key = `${digits.slice(0, 4)}-${digits.slice(4, 6)}`;
      buckets.set(key, (buckets.get(key) || 0) + (Number(m.value) || 0));
    }
    for (const sale of data?.salesByMonth ? [] : data?.salesHistory || []) {
      const digits = String(sale.date || '').replace(/\D/g, '');
      if (digits.length < 6) continue;
      const key = `${digits.slice(0, 4)}-${digits.slice(4, 6)}`;
      const signed = /credit/i.test(sale.type || '') ? -Math.abs(Number(sale.amount) || 0) : Number(sale.amount) || 0;
      buckets.set(key, (buckets.get(key) || 0) + signed);
    }
    const keys = [...buckets.keys()].sort();
    if (!keys.length) return [];
    const latest = keys[keys.length - 1];
    const latestYear = Number(latest.slice(0, 4));
    const latestMonth = Number(latest.slice(5, 7));
    const fyStartYear = latestMonth >= 4 ? latestYear : latestYear - 1;
    return Array.from({ length: 12 }, (_, index) => {
      const date = new Date(fyStartYear, 3 + index, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      return { name: `${MONTH_ABBR[date.getMonth()]} ${String(date.getFullYear()).slice(2)}`, billed: buckets.has(key) ? buckets.get(key)! : null };
    });
  }, [data?.salesHistory, data?.salesByMonth]);
  const chartTotal = monthlyBilled.reduce((a, p) => a + (p.billed || 0), 0);
  const chartNote = !monthsFromLines
    ? '₹ billed, bill totals with GST'
    : Math.abs(chartTotal - Number(data?.retailer?.totalSales || 0)) < 1
      ? `₹ before GST, ${data?.retailer?.firm || 'this firm'} · adds up to Billed above`
      : `₹ before GST · ${monthlyBilled[0]?.name || ''} to ${monthlyBilled[monthlyBilled.length - 1]?.name || ''} only; Billed above covers every date`;

  const categoryMix = React.useMemo(() => {
    const buckets = new Map<string, number>();
    for (const product of data?.products || []) {
      const key = (product.stockGroup || product.category || 'Ungrouped').trim() || 'Ungrouped';
      buckets.set(key, (buckets.get(key) || 0) + (Number(product.value) || 0));
    }
    return [...buckets.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 6);
  }, [data?.products]);

  const productSummary = React.useMemo(() => {
    const rows = data?.products || [];
    let value = 0; let qty = 0; let avatarValue = 0;
    const groups = new Set<string>(); const classes = new Set<string>();
    for (const product of rows) {
      value += Number(product.value) || 0;
      qty += Number(product.qty) || 0;
      if (/avatar/i.test(product.classification || '')) avatarValue += Number(product.value) || 0;
      if (product.stockGroup) groups.add(product.stockGroup);
      if (product.classification) classes.add(product.classification);
    }
    return {
      value, qty, groupCount: groups.size,
      avatarShare: value > 0 ? Math.round((avatarValue / value) * 100) : 0,
      classes: ['All', ...Array.from(classes).sort()],
    };
  }, [data?.products]);
  const visibleProducts = React.useMemo(() => {
    const query = productQuery.trim().toLowerCase();
    return (data?.products || []).filter((product) => {
      if (productClass !== 'All' && product.classification !== productClass) return false;
      if (!query) return true;
      return [product.name, product.classification, product.stockGroup, product.category, ...(product.statuses || [])].some((value) => String(value || '').toLowerCase().includes(query));
    });
  }, [data?.products, productClass, productQuery]);

  const VISIT_WEEKS = 10;
  const visitRhythm = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const visit of data?.pending?.visits || []) {
      const digits = String(visit.visit_date || '').replace(/\D/g, '');
      if (digits.length < 8) continue;
      const key = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const start = new Date(); start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (VISIT_WEEKS - 1) * 7);
    const days: { date: Date; count: number }[] = [];
    for (let i = 0; i < VISIT_WEEKS * 7; i++) {
      const day = new Date(start); day.setDate(day.getDate() + i);
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      days.push({ date: day, count: counts.get(key) || 0 });
    }
    return days;
  }, [data?.pending?.visits]);

  const ledgerName = r?.ledgerName || '';
  const { data: schemeHistory } = useAsync(
    () => (firm && ledgerName ? schemeRepo.retailerHistory(firm, ledgerName).catch(() => ({ rows: [] })) : Promise.resolve({ rows: [] })),
    [firm, ledgerName],
  );
  const { data: serviceCases, error: casesError } = useAsync(async (): Promise<{ complaints: any[]; replacements: any[]; outsideList?: boolean }> => {
    const token = getToken();
    const response = await fetch(`/api/retailers/${encodeURIComponent(id)}/complaints`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.ok === false) throw new Error(body.error || 'Could not load the complaints.');
    return body;
  }, [id]);
  const retailerCases = [...(serviceCases?.complaints || []), ...(serviceCases?.replacements || [])];
  const casesUnknown = casesError ? `Not loaded: ${casesError}` : !serviceCases ? 'Loading…' : serviceCases.outsideList ? 'Complaints show for your own shops only.' : '';

  const { promisesKept = 0, promisesDue = 0, promisesNotDue = 0 } = data?.pending || {};
  const promisesKeptLabel = !promisesDue && !promisesNotDue ? 'None on file'
    : promisesDue ? `${promisesKept} of ${promisesDue}${promisesNotDue ? ` · ${promisesNotDue} not due yet` : ''}`
    : `${promisesNotDue} not due yet`;
  const exposurePct = r && Number(r.creditLimit) > 0 ? Math.round((Number(r.outstanding) / Number(r.creditLimit)) * 100) : null;

  const priorBilled = data?.priorPeriod?.billed;
  const billedDelta = r && priorBilled != null && priorBilled > 0
    ? ((Number(r.totalSales) - priorBilled) / Math.abs(priorBilled)) * 100
    : null;
  const latestConfirmation = React.useMemo(() => {
    const rows = requests?.rows || [];
    return [...rows].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0] || null;
  }, [requests?.rows]);
  const confirmationDate = latestConfirmation?.resolved_at || latestConfirmation?.sent_at || latestConfirmation?.created_at;
  const confirmationLabel = latestConfirmation
    ? `${latestConfirmation.status}${confirmationDate ? ` · ${new Date(confirmationDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}`
    : 'Not sent yet';

  const PAGE_TAB_GROUPS: { id: string; label: string; tabs: { tab: Tab; label: string; count?: number }[] }[] = [
    { id: 'overview', label: 'Overview', tabs: [
      { tab: 'Overview', label: 'Overview' },
    ] },
    { id: 'business', label: 'Business', tabs: [
      { tab: 'Sales', label: 'Ledger' },
      { tab: 'Orders & Dispatch', label: 'Orders', count: r?.orderCount || 0 },
      { tab: 'Products', label: 'Products' },
    ] },
    { id: 'credit', label: 'Credit', tabs: [
      { tab: 'Outstanding & Promises', label: 'Outstanding' },
      { tab: 'Risk & Opportunity', label: 'Risk & Opportunity' },
      { tab: 'Account Statement', label: 'Documents' },
    ] },
    { id: 'engagement', label: 'Engagement', tabs: [
      { tab: 'Timeline', label: 'Visits' },
      { tab: 'Schemes', label: 'Schemes', count: schemeHistory?.rows?.length || 0 },
      { tab: 'Complaints', label: 'Complaints', count: retailerCases.length },
    ] },
    { id: 'account', label: 'Account', tabs: [
      { tab: 'Prestige', label: 'Prestige' },
      { tab: 'Profile & Notes', label: 'Notes' },
    ] },
  ];
  const activePageGroup = PAGE_TAB_GROUPS.find((g) => g.tabs.some((t) => t.tab === tab)) || PAGE_TAB_GROUPS[0];
  const tabRail = asPage ? (
    <>
      <nav className="module-view-switcher mt-5" aria-label="Retailer profile view groups">
        <span className="module-view-set">
          {PAGE_TAB_GROUPS.map((g) => (
            <button key={g.id} onClick={() => setTab(g.tabs[0].tab)}
              className={`module-view-link ${activePageGroup.id === g.id ? 'is-active' : ''}`}>
              {g.label}
            </button>
          ))}
        </span>
      </nav>
      {activePageGroup.tabs.length > 1 && <div className="flex gap-2 overflow-x-auto border-b border-[var(--border)]">
        {activePageGroup.tabs.map((item) => {
          const active = tab === item.tab;
          return (
            <button key={item.tab} onClick={() => setTab(item.tab)}
              className="relative whitespace-nowrap px-3 py-2.5 text-[length:var(--t-base)] transition-colors"
              style={active ? { color: 'var(--accent-text)', fontWeight: 650 } : { color: 'var(--text-3)', fontWeight: 550 }}>
              {item.label}
              {item.count != null && item.count > 0 && <span className="ml-1.5 rounded-full bg-[var(--surface-3)] px-1.5 py-0.5 text-[length:var(--t-micro)] text-[var(--text-4)]">{item.count}</span>}
              {active && <span aria-hidden className="absolute bottom-[-1px] left-2 right-2 h-0.5 rounded-t" style={{ background: 'var(--accent)' }} />}
            </button>
          );
        })}
      </div>}
    </>
  ) : (
    <div className="mt-3 flex gap-4 overflow-x-auto">
      {TABS.map((t) => {
        const active = tab === t;
        return (
          <button key={t} onClick={() => setTab(t)}
            className="relative whitespace-nowrap py-3 text-[length:var(--t-sm)] transition-colors"
            style={active ? { color: 'var(--accent-text)', fontWeight: 650 } : { color: 'var(--text-3)', fontWeight: 550 }}>
            {t}
            {active && <span aria-hidden className="absolute bottom-[-1px] left-2 right-2 h-0.5 rounded-t" style={{ background: 'var(--accent)' }} />}
          </button>
        );
      })}
    </div>
  );
  const body = (
    <>
      {loading && <div className="p-6"><Loading /></div>}
      {error && !/not found/i.test(error) && <div className="p-6"><ErrorState error={error} onRetry={reload} /></div>}
      {!loading && ((error && /not found/i.test(error)) || (data && !r && !(data as any).notYourParty)) && (
        <div className="flex flex-col items-center gap-3 p-6">
          <EmptyState title="This shop was not found" message="The link may be old, or the shop's name was changed in Tally." />
          <button type="button" className="btn-primary text-sm" onClick={() => { onClose(); }}>Open the shop list</button>
        </div>
      )}
      {!loading && (data as any)?.notYourParty && (
        <div className="m-6 rounded-[var(--r-md)] border px-4 py-3 text-[length:var(--t-sm)]" style={{ borderColor: 'var(--warn-line, var(--border))', background: 'var(--warn-bg)', color: 'var(--warn)' }}>
          <b>Not one of your parties.</b> {(data as any).error}
        </div>
      )}
      {data && r && (data as any).outsideList && (
        <div className={`${asPage ? 'mb-3' : 'mx-5 mt-3'} rounded-[var(--r-md)] border px-4 py-2.5 text-[length:var(--t-sm)]`} style={{ borderColor: 'var(--warn-line, var(--border))', background: 'var(--warn-bg)', color: 'var(--warn)' }}>
          <b>Not one of your regular shops</b>{(data as any).underSalesman ? ` · under ${(data as any).underSalesman}` : ''}. {(data as any).outsideAccess === 'all' ? 'You can see every shop; its sales stay with its own salesman.' : <>It opens because you {(data as any).outsideAccess === 'visit' ? 'are visiting it' : 'found it in the search'}.</>}
        </div>
      )}
      {data && r && (
        <div className="flex h-full flex-col">
            <div
              className={asPage
                ? 'relative overflow-hidden rounded-[var(--r-xl)] border border-[var(--border)] bg-[var(--surface)] px-[18px] pt-[22px] shadow-[var(--sh-1)]'
                : 'sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-4'}
              style={{ backgroundImage: asPage ? 'var(--aurora)' : 'var(--sig-soft)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-4">
                  <span className={`${asPage ? 'h-16 w-16 text-xl' : 'h-14 w-14 text-lg'} grid shrink-0 place-items-center rounded-[var(--r-lg)] bg-[var(--viz-1-soft)] font-bold text-[var(--viz-1-ink)]`}>
                    {r.ledgerName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[length:var(--t-micro)] font-bold uppercase tracking-[0.12em] text-[var(--accent-text)]">Retailer 360</div>
                     <h2 className="break-words font-[family-name:var(--f-display)] text-[length:var(--t-2xl)] font-bold leading-tight tracking-[-0.028em]">{r.ledgerName}</h2>
                    { }
                    {!asPage && <p className="text-[length:var(--t-sm)] text-[var(--text-4)]">
                      {[...new Set([r.parentLedgerGroup, r.salesman || 'No salesman', r.state, r.firm].map((part) => String(part || '').trim()).filter(Boolean))].join(' · ')}
                    </p>}
                    {asPage && (
                      <div className="mt-[9px] flex flex-wrap items-center gap-[7px]">
                        <RetailerTierIdentity
                          tierName={prestige?.ok ? prestige.tiers.find((t) => t.tier_key === prestige.assignment?.approved_tier_key)?.name : null}
                          visualToken={prestige?.ok ? prestige.tiers.find((t) => t.tier_key === prestige.assignment?.approved_tier_key)?.visual_token : null}
                          score={prestige?.ok ? prestige.assignment?.score : null}
                          movement={prestige?.ok ? prestige.assignment?.movement : null}
                        />
                        {r.state && <span className="chip border border-[var(--border)] bg-transparent text-[var(--text-3)]">{r.state}</span>}
                        {r.salesman && <span className="chip border border-[var(--border)] bg-transparent text-[var(--text-3)]">{r.salesman}</span>}
                        {data.tags.map((t) => <span key={t} className="chip">{t}</span>)}
                        <span className={`chip ${r.riskScore >= 50 ? 'bg-[var(--bad-bg)] text-[var(--bad)]' : ''}`}>Risk {r.riskScore}</span>
                        <span className={`chip ${r.opportunityScore >= 50 ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : ''}`}>Opportunity {r.opportunityScore}</span>
                        {latestConfirmation && <span className="chip bg-[var(--ok-bg)] text-[var(--ok)]">{confirmationLabel}</span>}
                      </div>
                    )}
                  </div>
                </div>
                { }
                <div className="flex shrink-0 items-center gap-4">
                  {(asPage || (prestige?.ok && prestige.assignment?.score != null)) && (
                    <button className="text-center" onClick={() => asPage ? navigate('/retailer-prestige') : setTab('Prestige')} title="Open Retailer Prestige">
                      <Ring value={Number(prestige?.assignment?.score || 0)} size={68} label={prestige?.assignment?.score != null ? Math.round(Number(prestige.assignment.score)) : '—'} />
                      <div className="mt-1.5 text-[length:var(--t-micro)] font-bold uppercase tracking-[0.06em] text-[var(--text-4)]">Prestige</div>
                    </button>
                  )}
                  <div className="flex flex-col gap-2">
                    <button className="btn-primary whitespace-nowrap text-xs" onClick={() => navigate('/order-management')}>
                      <IconReceipt width={14} height={14} /> Take an order
                    </button>
                    {canInbox && <button className="btn-outline whitespace-nowrap text-xs" onClick={() => navigate('/whatsapp-connect')}>
                      <IconSpark width={14} height={14} /> Message
                    </button>}
                    { }
                    {!asPage && <button className="btn-ghost whitespace-nowrap text-xs" onClick={onClose}>Close</button>}
                  </div>
                </div>
              </div>
              {!asPage && <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <RetailerTierIdentity
                  tierName={prestige?.ok ? prestige.tiers.find((t) => t.tier_key === prestige.assignment?.approved_tier_key)?.name : null}
                  visualToken={prestige?.ok ? prestige.tiers.find((t) => t.tier_key === prestige.assignment?.approved_tier_key)?.visual_token : null}
                  score={prestige?.ok ? prestige.assignment?.score : null}
                  movement={prestige?.ok ? prestige.assignment?.movement : null}
                />
                {data.tags.map((t) => <span key={t} className="chip text-[11px]">{t}</span>)}
                <span className={`chip text-[11px] ${r.riskScore >= 50 ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' : ''}`}>Risk {r.riskScore}</span>
                <span className={`chip text-[11px] ${r.opportunityScore >= 50 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : ''}`}>Opportunity {r.opportunityScore}</span>
              </div>}
              <div className={`${asPage ? '-mx-[18px] mt-5 border-t' : 'mt-5 border-y'} grid grid-cols-2 border-[var(--border-soft)] sm:grid-cols-3 lg:grid-cols-5`}>
                {[
                  ['Billed', asPage ? compactInr(r.totalSales) : inr(r.totalSales), data?.priorPeriod ? 'before GST, selected dates' : 'before GST, all dates in the books', billedDelta],
                  ['Outstanding', asPage ? compactInr(r.outstanding) : inr(r.outstanding), r.outstanding > 0 && r.oldestUnpaidDays != null ? `oldest unpaid bill ${r.oldestUnpaidDays} days` : r.outstanding > 0 ? 'open receivable' : 'payments current'],
                  ['Credit limit', asPage ? compactInr(r.creditLimit) : inr(r.creditLimit), r.creditLimitManual ? 'manual override' : '4 × average monthly sale'],
                  [asPage ? 'Orders (FY)' : 'Orders', r.orderCount.toLocaleString('en-IN'), 'in the selected range'],
                  ['Categories carried', asPage ? `${r.activeCategories} / ${Math.max(r.activeCategories, r.avatarCategories)}` : r.activeCategories.toLocaleString('en-IN'), `${r.avatarCategories} Avatar categories`],
                ].map(([label, value, note, delta], index) => {
                  const goes: Record<string, (() => void) | undefined> = {
                    'Billed (FY)': () => setTab('Sales'), Billed: () => setTab('Sales'),
                    Outstanding: () => setTab('Outstanding & Promises'),
                    'Credit limit': () => setTab('Risk & Opportunity'),
                    'Orders (FY)': () => setTab('Orders & Dispatch'), Orders: () => setTab('Orders & Dispatch'),
                    'Categories carried': () => setTab('Products'),
                  };
                  const go = goes[String(label)];
                  const tile = (
                    <button key={String(label)} onClick={go} disabled={!go}
                      title={go ? `Open ${String(label)}` : undefined}
                      className={`${asPage ? 'px-[18px] py-[15px]' : 'px-3 py-3'} ${index ? 'border-l border-[var(--border-soft)]' : ''} w-full text-left transition-colors ${go ? 'cursor-pointer hover:bg-[var(--surface-2)]' : 'cursor-default'}`}>
                      <div className="text-[length:var(--t-micro)] font-bold uppercase tracking-[0.09em] text-[var(--text-4)]">{label}</div>
                      <div className={`${asPage ? 'mt-[5px] text-[length:var(--t-2xl)]' : 'mt-0.5 text-[length:var(--t-lg)]'} font-[family-name:var(--f-display)] font-bold leading-none tracking-[-0.03em] tabular-nums ${label === 'Outstanding' && r.outstanding > 0 ? 'text-[var(--bad)]' : 'text-[var(--text)]'}`}>{value}</div>
                      <div className={`${asPage ? 'mt-1.5' : ''} flex flex-wrap items-center gap-x-1.5 text-[length:var(--t-tiny)] text-[var(--text-4)]`}>
                        {typeof delta === 'number' && <Delta pct={delta} />}
                        <span>{note}</span>
                      </div>
                    </button>
                  );
                  if (label !== 'Credit limit') return tile;
                  return (
                    <div key={String(label)} className="relative">
                      {tile}
                      <CreditLimitEdit retailerId={id} manual={!!r.creditLimitManual} computed={r.creditLimitComputed} onSaved={reload}
                        className={`${asPage ? 'mx-[18px] mb-3 -mt-2' : 'mx-3 mb-2 -mt-1.5'}`} />
                    </div>
                  );
                })}
              </div>
              {!asPage && tabRail}
            </div>

            {asPage && tabRail}

            <MismatchBanner mismatches={data.mismatches} onOpenTab={setTab} />

            <div className={asPage ? 'flex-1' : 'flex-1 p-4 lg:p-5'}>
              {tab === 'Overview' && (
                <div className="space-y-4">
                  {!asPage && <PendingStrip pending={data.pending} />}
                  {!asPage && !!requests?.rows?.length && <AccountConfirmationStatus requests={requests.rows} onOpenTab={setTab} />}
                  { }
                  <div className="grid gap-4 xl:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
                    <div className="flex min-w-0 flex-col gap-4">
                      <OvCard icon={<IconArrow width={16} height={16} />} title="What they buy, month by month" sub={chartNote}>
                        { }
                        {monthlyBilled.length > 1
                          ? <div style={{ height: 200 }}><AreaTrend data={monthlyBilled} dataKey="billed" color="var(--viz-1)" showDots={asPage} curve={asPage ? 'linear' : 'monotone'} everyTick={asPage} /></div>
                          : <OvEmpty>Not enough billing history in this range to draw a trend.</OvEmpty>}
                      </OvCard>

                      <div className="grid gap-4 md:grid-cols-2">
                        <OvCard icon={<IconLayers width={16} height={16} />} title="Depth of range">
                          {categoryMix.length ? (
                            <div className="flex flex-wrap items-center gap-4">
                              <div className="shrink-0" style={{ width: 140, height: 140 }}>
                                <Donut data={categoryMix} showLegend={false} centerLabel={`${r.activeCategories}/${Math.max(r.activeCategories, r.avatarCategories)}`} centerSub="categories" />
                              </div>
                              <div className="min-w-[180px] flex-1">
                                {categoryMix.slice(0, 4).map((c, i) => (
                                  <KV key={c.name} k={
                                    <span className="flex min-w-0 items-center gap-2">
                                      <i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: `var(--viz-${(i % 6) + 1})` }} />
                                      <span className="break-words">{c.name}</span>
                                    </span>
                                  } v={compactInr(c.value)} />
                                ))}
                                <KV k="Portfolio coverage" v={`${r.activeCategories} of ${Math.max(r.activeCategories, r.avatarCategories)}`} />
                              </div>
                            </div>
                          ) : <OvEmpty>No product purchases in this range.</OvEmpty>}
                        </OvCard>

                        <OvCard icon={<IconWallet width={16} height={16} />} title="How they pay">
                          {exposurePct != null && (
                            <>
                              <div className="mb-1.5 flex items-center justify-between gap-2 text-[length:var(--t-sm)]">
                                <span style={{ color: 'var(--text-3)' }}>Exposure against limit</span>
                                { }
                                <span className="shrink-0 font-semibold tabular-nums" style={{ color: exposurePct > 100 ? 'var(--bad)' : 'var(--ok)' }}>
                                  {exposurePct > 300 ? `${Math.round(exposurePct / 100)}× over limit` : `${exposurePct}%`}
                                </span>
                              </div>
                              <div className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--surface-3)' }}>
                                <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, exposurePct))}%`, background: exposurePct > 100 ? 'var(--bad)' : 'var(--ok)' }} />
                              </div>
                              <div className="my-3 border-t" style={{ borderColor: 'var(--border-soft)' }} />
                            </>
                          )}
                          <KV k="Average days to pay" v="Not available" />
                          <KV k="Promises kept" v={promisesKeptLabel} />
                          <KV k="Cheque returns" v="Not available" />
                          <KV k="Statement confirmed" v={confirmationLabel} />
                        </OvCard>
                      </div>

                      <OvCard icon={<IconReceipt width={16} height={16} />} title="Recent orders" pad={false}
                        foot={<button className="btn-ghost text-xs" onClick={() => setTab('Orders & Dispatch')}>All {r.orderCount} orders →</button>}>
                        <div className="overflow-x-auto">
                          <table className="w-full text-[length:var(--t-sm)]">
                            <thead>
                              <tr className="uppercase tracking-[0.05em]" style={{ color: 'var(--text-4)' }}>
                                <th className="px-4 py-2 text-left text-[length:var(--t-micro)] font-semibold">Order</th>
                                <th className="px-4 py-2 text-left text-[length:var(--t-micro)] font-semibold">Date</th>
                                <th className="px-4 py-2 text-right text-[length:var(--t-micro)] font-semibold">Value</th>
                                <th className="px-4 py-2 text-left text-[length:var(--t-micro)] font-semibold">State</th>
                                <th className="px-4 py-2 text-right text-[length:var(--t-micro)] font-semibold">Lines</th>
                                <th className="w-8 px-2 py-2" />
                              </tr>
                            </thead>
                            <tbody>
                              {data.orders.slice(0, 6).map((o, i) => {
                                const day = String(o.date || '').replace(/-/g, '');
                                const dispatch = data.pending.dispatch.find((d) => String(d.orderNumber || d.orderVoucherNo || '') === String(o.no) && (!d.orderDate || String(d.orderDate).replace(/-/g, '') === day));
                                const state = dispatch?.status || o.status || 'Ordered';
                                const stateTone = /issue|short|hold|block/i.test(state) ? 'bg-red-100 text-red-700' : /dispatch|deliver/i.test(state) ? 'bg-emerald-100 text-emerald-700' : 'bg-[var(--surface-3)] text-[var(--text-3)]';
                                return (
                                  <tr key={o.key || `${o.no}|${o.date}|${i}`} className="cursor-pointer border-t transition-colors hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border-soft)' }}
                                    title={`Open order ${o.no}`}
                                    onClick={() => openOrder(o)}>
                                    <td className="px-4 py-2 font-medium"><span className="rounded bg-[var(--surface-3)] px-1.5 py-1 font-mono text-[length:var(--t-tiny)]">{o.no}</span></td>
                                    <td className="px-4 py-2" style={{ color: 'var(--text-3)' }}>{fmtDate(o.date)}</td>
                                    <td className="px-4 py-2 text-right font-semibold tabular-nums">{inr(o.amount)}</td>
                                    <td className="px-4 py-2"><span className={`chip text-[length:var(--t-tiny)] ${stateTone}`}>{state}</span></td>
                                    <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-3)' }}>{o.itemCount}</td>
                                    <td className="px-2 py-2 text-[var(--text-4)]">›</td>
                                  </tr>
                                );
                              })}
                              {!data.orders.length && <tr className="border-t" style={{ borderColor: 'var(--border-soft)' }}><td colSpan={6} className="px-4 py-7 text-center text-[length:var(--t-sm)] text-[var(--text-4)]">No sales orders in the selected range.</td></tr>}
                            </tbody>
                          </table>
                        </div>
                      </OvCard>
                    </div>

                    <div className="flex min-w-0 flex-col gap-4">
                      <OvCard icon={<IconUsers width={16} height={16} />} title="Reach them">
                        <div className="flex flex-col gap-1.5">
                          {[
                            { icon: <IconUsers width={15} height={15} />, label: r.mobile ? 'Call the shop' : 'No number on file', sub: r.mobile || 'Add one in Profile & Notes', to: r.mobile ? `tel:${r.mobile}` : null },
                            ...(canInbox ? [{ icon: <IconSpark width={15} height={15} />, label: 'WhatsApp', sub: 'Open Connect', nav:'/whatsapp-connect' }] : []),
                            { icon: <IconMap width={15} height={15} />, label: 'Visit route', sub: [r.state, r.salesman].filter(Boolean).join(' · ') || 'Open Field Force', nav:'/field-force' },
                            { icon: <IconBook width={15} height={15} />, label: 'Send a statement', sub: confirmationLabel, tab: 'Account Statement' as Tab },
                          ].map((a) => (
                            <button key={a.label} className="flex items-center gap-2.5 rounded-[var(--r-md)] border p-2.5 text-left transition-colors hover:bg-[var(--surface-2)]"
                              style={{ borderColor: 'var(--border-soft)' }}
                              onClick={() => { if (a.tab) setTab(a.tab); else if (a.nav) navigate(a.nav); else if (a.to) window.location.href = a.to; }}>
                              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[var(--r-sm)]" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>{a.icon}</span>
                              <span className="min-w-0">
                                <b className="block break-words text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>{a.label}</b>
                                <small className="block break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{a.sub}</small>
                              </span>
                            </button>
                          ))}
                        </div>
                      </OvCard>

                      <OvCard icon={<IconMap width={16} height={16} />} title="Visit rhythm">
                        <div className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(13px, 1fr))' }}>
                          {visitRhythm.map((d, i) => (
                            <span key={i} title={`${d.date.toLocaleDateString('en-IN')} · ${d.count} visit${d.count === 1 ? '' : 's'}`}
                              className="aspect-square rounded-[3px]"
                              style={{ background: d.count ? `color-mix(in srgb, var(--accent) ${Math.min(100, 30 + d.count * 25)}%, var(--surface-3))` : 'var(--surface-3)' }} />
                          ))}
                        </div>
                        <p className="mt-2.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>
                          10 weeks of visits. {visitRhythm.reduce((s, d) => s + d.count, 0) ? 'Darker means more contact.' : 'No visits recorded in this period.'}
                        </p>
                      </OvCard>

                      <OvCard icon={<IconClock width={16} height={16} />} title="Everything that happened"
                        foot={!asPage ? <button className="btn-ghost text-xs" onClick={() => setTab('Timeline')}>Full timeline →</button> : undefined}>
                        {data.timeline.length ? (
                          <div className="ml-1 border-l-2 pl-5" style={{ borderColor: 'var(--accent-line)' }}>
                            {data.timeline.slice(0, 6).map((e, i) => {
                              const openable = !!(e.voucherId || e.orderNumber);
                              return (
                                <div key={i} className="relative pb-4 last:pb-0">
                                  <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: 'var(--accent-line)', background: i === 0 ? 'var(--accent)' : 'var(--surface)' }} />
                                  {openable ? (
                                    <button className="block w-full text-left" onClick={() => openEvent(e)} title={`Open ${e.action}`}>
                                      <b className="block text-[length:var(--t-sm)] font-semibold underline decoration-[var(--accent-line)] decoration-1 underline-offset-2 hover:decoration-[var(--accent)]" style={{ color: 'var(--accent-text)' }}>{e.action}</b>
                                    </button>
                                  ) : (
                                    <b className="block text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>{e.action}</b>
                                  )}
                                  <p className="text-[length:var(--t-tiny)]" style={{ color: 'var(--text-3)' }}>
                                    {e.module}{e.amount != null ? ` · ${inr(e.amount)}` : ''}{e.status ? ` · ${e.status}` : ''}
                                  </p>
                                  <time className="text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{fmtDate(e.date)}</time>
                                </div>
                              );
                            })}
                          </div>
                        ) : <OvEmpty>Nothing recorded yet.</OvEmpty>}
                      </OvCard>
                    </div>
                  </div>

                  {!asPage && <OvCard icon={<IconBook width={16} height={16} />} title="Account details">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <Field label="Lifetime Sales" value={inr(r.totalSales)} />
                      <Field label="Avatar Sales" value={inr(r.avatarSales)} />
                      <Field label="Wholesale Sales" value={inr(r.wholesaleSales)} />
                      <Field label="Outstanding" value={<span className={r.outstanding > 0 ? 'text-red-600 dark:text-red-400' : ''}>{inr(r.outstanding)}</span>} />
                      <Field label="Avatar Penetration" value={`${r.avatarPenetration}%`} />
                      <Field label="Wholesale Dependency" value={`${r.wholesaleDependency}%`} />
                      <Field label="Bills" value={r.salesCount} />
                      <Field label="Orders" value={r.orderCount} />
                      <Field label="Active Categories" value={r.activeCategories} />
                      <Field label="Avatar Categories" value={r.avatarCategories} />
                      <Field label="Last Sale" value={fmtDate(r.lastSaleDate)} />
                      <Field label="Last Order" value={fmtDate(r.lastOrderDate)} />
                      <Field label="GSTIN" value={r.gstin} />
                      <Field label="Mobile" value={r.mobile || r.ownerName} />
                      <Field label="Owner" value={r.ownerName} />
                      <Field label="Importance" value={r.importanceLevel} />
                      <Field label="Credit Behavior" value={r.creditBehavior} />
                      <Field label="Address" value={r.address} />
                    </div>
                  </OvCard>}
                </div>
              )}

              {tab === 'Schemes' && (
                <OvCard icon={<IconLayers width={16} height={16} />} title="Schemes" sub={`What ${r.ledgerName} has earned`} pad={false}
                  foot={<button className="btn-ghost text-xs" onClick={() => navigate('/schemes')}>All schemes →</button>}>
                  {(schemeHistory?.rows || []).length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[length:var(--t-sm)]">
                        <thead><tr style={{ color: 'var(--text-4)' }}>
                          <th className="px-4 py-2 text-left font-semibold">Scheme</th>
                          <th className="px-4 py-2 text-left font-semibold">Item</th>
                          <th className="px-4 py-2 text-left font-semibold">Voucher</th>
                          <th className="px-4 py-2 text-right font-semibold">Qty</th>
                          <th className="px-4 py-2 text-right font-semibold">Value</th>
                          <th className="px-4 py-2 text-left font-semibold">State</th>
                        </tr></thead>
                        <tbody>
                          {(schemeHistory?.rows || []).map((row) => (
                            <tr key={row.id} className="cursor-pointer border-t transition-colors hover:bg-[var(--surface-2)]"
                              style={{ borderColor: 'var(--border-soft)' }}
                              title="Open this scheme" onClick={() => navigate('/schemes')}>
                              <td className="px-4 py-2 font-medium">{row.schemeName}</td>
                              <td className="px-4 py-2" style={{ color: 'var(--text-3)' }}>{row.itemName}</td>
                              <td className="px-4 py-2" style={{ color: 'var(--text-3)' }}>{row.voucherNo} · {fmtDate(row.voucherDate)}</td>
                              <td className="px-4 py-2 text-right tabular-nums">{row.qty}</td>
                              <td className="px-4 py-2 text-right font-semibold tabular-nums">{inr(row.amount)}</td>
                              <td className="px-4 py-2">
                                <span className="chip text-[11px]">{row.status}</span>
                                {row.disputeReason && <span className="chip ml-1 bg-red-100 text-[11px] text-red-700 dark:bg-red-950/40 dark:text-red-300">Disputed</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <OvEmpty>No scheme entitlements recorded for this retailer.</OvEmpty>}
                </OvCard>
              )}

              {tab === 'Complaints' && (
                <div className="space-y-4">
                  <OvCard icon={<IconAlert width={16} height={16} />} title="Service complaints" sub={casesUnknown || `${(serviceCases?.complaints || []).length} for this retailer`} pad={false}
                    foot={<button className="btn-ghost text-xs" onClick={() => navigate('/service-centres')}>Open Service Centre →</button>}>
                    {(serviceCases?.complaints || []).length ? (
                      <div>
                        {(serviceCases?.complaints || []).map((c: any) => (
                          <button key={c.id} onClick={() => navigate(`/service-centres?complaint=${c.id}`)} title="Open this complaint in Service Centre"
                            className="flex w-full items-start gap-3 border-b px-4 py-3 text-left transition-colors last:border-0 hover:bg-[var(--surface-2)]"
                            style={{ borderColor: 'var(--border-soft)' }}>
                            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: /closed|resolved/i.test(c.status || '') ? 'var(--ok)' : /escalat/i.test(c.status || '') ? 'var(--bad)' : 'var(--warn)' }} />
                            <span className="min-w-0 flex-1">
                              <b className="block break-words text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>{c.product || c.suspected || 'Complaint'}</b>
                              <small className="block break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>
                                {[c.status, c.priority, c.warrantyStatus, c.centre].filter(Boolean).join(' · ')}
                              </small>
                            </span>
                            <span className="shrink-0 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{fmtDate(c.date)}</span>
                          </button>
                        ))}
                      </div>
                    ) : <OvEmpty>{casesUnknown || 'No service complaints for this retailer.'}</OvEmpty>}
                  </OvCard>

                  <OvCard icon={<IconRefresh width={16} height={16} />} title="Replacement cases" sub={casesUnknown || `${(serviceCases?.replacements || []).length} for this retailer`} pad={false}
                    foot={<button className="btn-ghost text-xs" onClick={() => navigate('/replacement-management')}>Open Replacement Operations →</button>}>
                    {(serviceCases?.replacements || []).length ? (
                      <div>
                        {(serviceCases?.replacements || []).map((c: any) => (
                          <button key={c.id} onClick={() => navigate(`/replacement-management?replacement=${c.id}`)} title="Open this case in Replacement Operations"
                            className="flex w-full items-start gap-3 border-b px-4 py-3 text-left transition-colors last:border-0 hover:bg-[var(--surface-2)]"
                            style={{ borderColor: 'var(--border-soft)' }}>
                            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: /closed|rejected|cancelled/i.test(c.status || '') ? 'var(--text-4)' : 'var(--viz-3)' }} />
                            <span className="min-w-0 flex-1">
                              <b className="block break-words text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>{c.reference} · {c.product || 'Replacement'}</b>
                              <small className="block break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{[c.status, c.reason].filter(Boolean).join(' · ')}</small>
                            </span>
                            {c.review && <span className="chip shrink-0 bg-red-100 text-[11px] text-red-700 dark:bg-red-950/40 dark:text-red-300">Review</span>}
                            <span className="shrink-0 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{fmtDate(c.date)}</span>
                          </button>
                        ))}
                      </div>
                    ) : <OvEmpty>{casesUnknown || 'No replacement cases for this retailer.'}</OvEmpty>}
                  </OvCard>
                </div>
              )}

              {tab === 'Sales' && (
                <div className="space-y-4">
                  <TabMetricStrip items={[
                    { label: 'Billed value', value: compactInr(r.totalSales), note: data?.priorPeriod ? 'before GST, less returns, selected dates' : 'before GST, less returns, all dates; bills below include GST' },
                    { label: 'Bills', value: r.salesCount.toLocaleString('en-IN'), note: 'posted vouchers' },
                    { label: 'Average bill', value: r.salesCount ? compactInr(r.totalSales / r.salesCount) : '—', note: 'billed value per voucher' },
                    { label: 'Last sale', value: fmtDate(r.lastSaleDate), note: r.salesCount ? 'most recent invoice' : 'no sale recorded' },
                  ]} />
                  <SimpleTable
                    icon={<IconSales width={16} height={16} />}
                    title="Bill history"
                    subtitle="Every invoice in the selected reporting range, at its bill total with GST (sales figures elsewhere are before GST, less returns). Click a row to open the voucher."
                    head={['Bill', 'Type', 'Date', 'Narration', 'Bill total (with GST)']}
                    rows={data.salesHistory.map((s) => [
                      <span className="rounded bg-[var(--surface-3)] px-1.5 py-1 font-mono text-[length:var(--t-tiny)]">{s.no}</span>,
                      <span className={`chip text-[length:var(--t-tiny)] ${/credit/i.test(s.type) ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>{s.type}</span>,
                      fmtDate(s.date),
                      <Narration text={s.narration} />,
                      <b>{inr(s.amount)}</b>,
                    ])}
                    empty="No sales bills in this reporting range."
                    footer={`${data.salesHistory.length.toLocaleString('en-IN')} transaction${data.salesHistory.length === 1 ? '' : 's'} shown`}
                    onRowClick={(i) => {
                      const s = data.salesHistory[i];
                      if (s.voucherId) setRecord({ kind: 'bill', firm: s.firm || firm, voucherId: s.voucherId, label: `${s.type} ${s.no}` });
                      else setBillDrill({ title: `${s.type} ${s.no}`, dim: 'ledger', value: r.ledgerName, filters: [{ field: 'voucherNumber', values: [s.no] }] });
                    }}
                  />
                </div>
              )}

              {tab === 'Products' && (
                <div className="space-y-4">
                  <TabMetricStrip items={[
                    { label: 'Products bought', value: data.products.length.toLocaleString('en-IN'), note: `${productSummary.groupCount} product groups` },
                    { label: 'Purchase value', value: compactInr(productSummary.value), note: 'net product value' },
                    { label: 'Quantity', value: productSummary.qty.toLocaleString('en-IN', { maximumFractionDigits: 2 }), note: 'units across the range' },
                    { label: 'Avatar mix', value: `${productSummary.avatarShare}%`, note: 'share of product value', tone: productSummary.avatarShare >= 50 ? 'var(--ok)' : 'var(--accent-text)' },
                  ]} />
                  <SimpleTable
                    icon={<IconBox width={16} height={16} />}
                    title="Product portfolio"
                    subtitle="What this retailer buys, how often, and from which range. Click a row for full product intelligence."
                    action={
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <label className="relative">
                          <span className="pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center text-[var(--text-4)]"><IconSearch width={14} height={14} /></span>
                          <input className="input h-8 w-56 pl-8 text-[length:var(--t-sm)]" value={productQuery} onChange={(event) => setProductQuery(event.target.value)} placeholder="Find a product…" />
                        </label>
                        <select className="input h-8 min-w-32 text-[length:var(--t-sm)]" value={productClass} onChange={(event) => setProductClass(event.target.value)}>
                          {productSummary.classes.map((value) => <option key={value}>{value}</option>)}
                        </select>
                      </div>
                    }
                    head={['Product', 'Class', 'Group', 'Qty', 'Value', 'Repeats', 'Last buy', 'Last rate', 'Flags']}
                    rows={visibleProducts.map((p) => [
                      <span className="font-semibold">{p.name}</span>,
                      <span className={`chip text-[length:var(--t-tiny)] ${/avatar/i.test(p.classification || '') ? 'bg-purple-100 text-purple-700' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>{p.classification || 'Unclassified'}</span>,
                      <span className="text-[var(--text-3)]">{p.stockGroup || '—'}</span>,
                      p.qty.toLocaleString('en-IN', { maximumFractionDigits: 2 }),
                      <b>{inr(p.value)}</b>,
                      p.repeatCount,
                      fmtDate(p.lastPurchaseDate),
                      inrExact(p.lastRate),
                      (p.statuses || []).length ? <span className="chip text-[length:var(--t-tiny)]">{p.statuses.join(', ')}</span> : <span className="text-[var(--text-4)]">—</span>,
                    ])}
                    empty={productQuery || productClass !== 'All' ? 'No products match these filters.' : 'No product purchases in this reporting range.'}
                    footer={`${visibleProducts.length.toLocaleString('en-IN')} of ${data.products.length.toLocaleString('en-IN')} products shown`}
                    onRowClick={(i) => setOpenProductKey(productItemKey(firm, visibleProducts[i].name))}
                  />
                </div>
              )}

              {tab === 'Outstanding & Promises' && (
                <div className="space-y-4">
                  <TabMetricStrip items={[
                    { label: 'Owes', value: compactInr(r.outstanding), note: 'balance in Tally today', tone: r.outstanding > 0 ? 'var(--bad)' : 'var(--text)' },
                    { label: 'Credit limit', value: r.creditLimit != null ? compactInr(r.creditLimit) : 'None', note: r.creditLimit ? `${Math.round((r.outstanding / r.creditLimit) * 100)}% used${r.creditLimitManual ? ' · set by hand' : ' · from the formula'}` : 'not set', tone: r.creditLimit != null && r.outstanding > r.creditLimit ? 'var(--bad)' : 'var(--text)' },
                    { label: 'Bought', value: compactInr(r.totalSales), note: 'in the selected dates' },
                    { label: 'Owes ÷ bought', value: r.totalSales > 0 ? `${Math.round((r.outstanding / r.totalSales) * 100)}%` : '—', note: 'lower is better' },
                  ]} />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button className="btn-outline text-xs" onClick={() => navigate('/credit-control')}>Change credit limit</button>
                    <button className="btn-outline text-xs" onClick={() => navigate(`/ledger?ledger=${encodeURIComponent(r.ledgerName)}`)}>Full ledger statement →</button>
                  </div>
                  <ShopAccount id={id} wide />
                  <div className="border-t border-[var(--border)] pt-3">
                    <p className="mb-2 text-sm font-semibold">Collection Promises ({data.pending.collectionPromises.length})</p>
                    {data.pending.collectionPromises.length === 0 ? <p className="text-sm text-[var(--text-4)]">No payment promises on file for this retailer.</p> : (
                      <div className="space-y-1.5">
                        {data.pending.collectionPromises.map((p) => (
                          <div key={p.id} className="flex items-center justify-between rounded border border-[var(--border)] px-3 py-1.5 text-sm">
                            <span>{inr(p.promise_amount)} by {fmtDate(p.promise_date)}</span>
                            <span className={`chip text-[11px] ${['Broken', 'Failed', 'Overdue'].includes(p.liveStatus) ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' : ['Kept', 'Fulfilled'].includes(p.liveStatus) ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'}`}>{p.liveStatus}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'Orders & Dispatch' && (
                <div className="space-y-4">
                  <TabMetricStrip items={[
                    { label: 'Orders', value: data.orders.length.toLocaleString('en-IN'), note: 'selected reporting range' },
                    { label: 'Order value', value: compactInr(data.orders.reduce((sum, order) => sum + Number(order.amount || 0), 0)), note: 'total booked value' },
                    { label: 'Pending dispatch', value: data.pending.pendingDispatchCount.toLocaleString('en-IN'), note: `${data.pending.dispatch.length} tracked dispatches`, tone: data.pending.pendingDispatchCount ? 'var(--warn)' : 'var(--text)' },
                    { label: 'Shortage value', value: compactInr(data.pending.shortageValue), note: `${data.pending.shortages.length} short line${data.pending.shortages.length === 1 ? '' : 's'}`, tone: data.pending.shortageValue ? 'var(--bad)' : 'var(--text)' },
                  ]} />
                  <SimpleTable
                    icon={<IconReceipt width={16} height={16} />}
                    title="Sales orders"
                    subtitle="Orders raised for this retailer in the selected reporting range."
                    head={['Order', 'Date', 'Items', 'Amount']}
                    rows={data.orders.map((order) => [
                      <span className="rounded bg-[var(--surface-3)] px-1.5 py-1 font-mono text-[length:var(--t-tiny)]">{order.no}</span>,
                      fmtDate(order.date),
                      order.itemCount,
                      <b>{inr(order.amount)}</b>,
                    ])}
                    empty="No sales orders for this retailer in the selected range."
                    footer={`${data.orders.length.toLocaleString('en-IN')} order${data.orders.length === 1 ? '' : 's'} shown`}
                    onRowClick={(i) => openOrder(data.orders[i])}
                  />
                  <SimpleTable
                    icon={<IconArrow width={16} height={16} />}
                    title="Dispatch status"
                    subtitle="From ordered quantity through billing and delivery."
                    head={['Order', 'Status', 'Ordered', 'Billed', 'Pending', 'Expected']}
                    rows={data.pending.dispatch.map((dispatch) => [
                      <span className="rounded bg-[var(--surface-3)] px-1.5 py-1 font-mono text-[length:var(--t-tiny)]">{dispatch.orderVoucherNo || dispatch.orderNumber}</span>,
                      <span className={`chip text-[length:var(--t-tiny)] ${/dispatch|deliver/i.test(dispatch.status) ? 'bg-emerald-100 text-emerald-700' : /short|hold|block/i.test(dispatch.status) ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{dispatch.status}</span>,
                      dispatch.orderedText || dispatch.totalOrderedQty,
                      dispatch.source === 'app' ? '—' : dispatch.billedText || dispatch.totalBilledQty,
                      <b style={{ color: dispatch.pendingQty ? 'var(--warn)' : 'var(--text)' }}>{dispatch.leftText || dispatch.pendingQty}</b>,
                      fmtDate(dispatch.expectedDeliveryDate),
                    ])}
                    empty="Nothing is currently pending dispatch."
                    footer={`${data.pending.dispatch.length.toLocaleString('en-IN')} dispatch record${data.pending.dispatch.length === 1 ? '' : 's'}`}
                  />
                  <SimpleTable
                    icon={<IconBox width={16} height={16} />}
                    title="Short lines"
                    subtitle="Items the dispatch workflow cannot fulfil in full."
                    head={['Order', 'Item', 'Shortage qty', 'Shortage value']}
                    rows={data.pending.shortages.map((shortage) => [
                      <span className="whitespace-nowrap rounded bg-[var(--surface-3)] px-1.5 py-1 font-mono text-[length:var(--t-tiny)]">{shortage.orderVoucherNo || String(shortage.orderNumber || '').split(':').pop()}</span>,
                      <span className="font-medium">{shortage.item}</span>,
                      shortage.shortageQty,
                      <b style={{ color: 'var(--bad)' }}>{inr(shortage.shortageValue)}</b>,
                    ])}
                    empty="No shortage lines for this retailer."
                    footer={data.pending.shortages.length ? `${data.pending.shortages.length} line${data.pending.shortages.length === 1 ? '' : 's'} need attention` : 'All known lines are fulfilled'}
                  />
                </div>
              )}

              {tab === 'Timeline' && (
                <div className="space-y-4">
                  <TabMetricStrip items={[
                    { label: 'Activity events', value: data.timeline.length.toLocaleString('en-IN'), note: 'across connected modules' },
                    { label: 'Field visits', value: data.pending.visits.length.toLocaleString('en-IN'), note: 'recorded visits' },
                    { label: 'Visit orders', value: data.pending.visits.filter((visit) => visit.order_created).length.toLocaleString('en-IN'), note: 'visits that created an order' },
                    { label: 'Last visit', value: data.pending.lastVisitDate ? fmtDate(data.pending.lastVisitDate) : 'Never', note: data.pending.lastVisitDate ? 'most recent field contact' : 'no visit recorded' },
                  ]} />
                  <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)]">
                    <OvCard icon={<IconClock width={16} height={16} />} title="Everything that happened" sub={`${data.timeline.length} events`}>
                      {data.timeline.length ? (
                        <div className="ml-1 border-l-2 pl-6" style={{ borderColor: 'var(--accent-line)' }}>
                          {data.timeline.map((event, index) => {
                            const openable = !!(event.voucherId || event.orderNumber);
                            return (
                              <div key={index} className={`relative pb-5 last:pb-0 ${openable ? 'group cursor-pointer' : ''}`}
                                onClick={openable ? () => openEvent(event) : undefined}
                                title={openable ? `Open ${event.action}` : undefined}>
                                <span className="absolute -left-[29px] top-1 h-3 w-3 rounded-full border-[3px]" style={{ borderColor: 'var(--surface)', background: index === 0 ? 'var(--accent)' : 'var(--accent-line)', boxShadow: '0 0 0 1px var(--accent-line)' }} />
                                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                  <b className={`text-[length:var(--t-sm)] font-semibold ${openable ? 'text-[var(--accent-text)] group-hover:underline' : ''}`}>{event.action}</b>
                                  <time className="text-[length:var(--t-tiny)] tabular-nums" style={{ color: 'var(--text-4)' }}>{fmtDate(event.date)}</time>
                                </div>
                                <p className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-3)' }}>
                                  {event.module}{event.amount != null ? ` · ${inr(event.amount)}` : ''}{event.status ? ` · ${event.status}` : ''}
                                </p>
                                {event.note && <p className="mt-1 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{event.note}</p>}
                              </div>
                            );
                          })}
                        </div>
                      ) : <OvEmpty>No activity has been recorded for this retailer yet.</OvEmpty>}
                    </OvCard>

                    <div className="flex min-w-0 flex-col gap-4">
                      <OvCard icon={<IconMap width={16} height={16} />} title="Visit rhythm" sub="last 10 weeks">
                        <div className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(13px, 1fr))' }}>
                          {visitRhythm.map((day, index) => (
                            <span key={index} title={`${day.date.toLocaleDateString('en-IN')} · ${day.count} visit${day.count === 1 ? '' : 's'}`} className="aspect-square rounded-[3px]"
                              style={{ background: day.count ? `color-mix(in srgb, var(--accent) ${Math.min(100, 30 + day.count * 25)}%, var(--surface-3))` : 'var(--surface-3)' }} />
                          ))}
                        </div>
                        <p className="mt-2.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>Darker cells mean more field contact.</p>
                      </OvCard>
                      <OvCard icon={<IconUsers width={16} height={16} />} title="Recent field visits" sub={`${data.pending.visits.length} visits`}>
                        {data.pending.visits.length ? (
                          <div className="space-y-2">
                            {data.pending.visits.slice(0, 8).map((visit) => (
                              <div key={visit.id} className="flex items-center gap-3 rounded-[var(--r-md)] border p-3" style={{ borderColor: 'var(--border-soft)', background: 'var(--surface-2)' }}>
                                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[var(--r-sm)]" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}><IconMap width={15} height={15} /></span>
                                <span className="min-w-0 flex-1">
                                  <b className="block break-words text-[length:var(--t-sm)]">{visit.salesman || 'Field team'}</b>
                                  <small className="text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{fmtDate(visit.visit_date)}</small>
                                </span>
                                <span className={`chip text-[length:var(--t-tiny)] ${visit.order_created ? 'bg-emerald-100 text-emerald-700' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>{visit.order_created ? 'Order placed' : visit.no_order_reason || visitOrderWord(visit)}</span>
                              </div>
                            ))}
                          </div>
                        ) : <OvEmpty>No field visits are on file.</OvEmpty>}
                      </OvCard>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'Risk & Opportunity' && (
                <div className="space-y-4">
                  <button className="text-xs text-[var(--accent-text)] hover:underline" onClick={() => setShowScoreMethodology((v) => !v)}>{showScoreMethodology ? 'Hide' : 'How is this calculated?'}</button>
                  {showScoreMethodology && (
                    <div className="card space-y-3 p-4 text-xs text-[var(--text-2)]">
                      <div>
                        <p className="mb-1 font-semibold text-[var(--text)]">Risk (0–100, higher = more concerning)</p>
                        <ul className="list-disc space-y-0.5 pl-4">
                          <li>Outstanding balance — up to +35, scaling with how large it is</li>
                          <li>No sale in a long time — up to +25, growing the longer it's been inactive</li>
                          <li>Fewer than 3 bills ever — flat +12 (low repeat business)</li>
                          <li>Outstanding is more than half of lifetime sales — flat +15</li>
                        </ul>
                      </div>
                      <div>
                        <p className="mb-1 font-semibold text-[var(--text)]">Opportunity (0–100, higher = more upside)</p>
                        <ul className="list-disc space-y-0.5 pl-4">
                          <li>Buys mostly wholesale (60%+) but little Avatar (under 40%) — up to +35, cross-sell headroom</li>
                          <li>Low Avatar penetration (under 25%) on a meaningful buyer (over ₹10,000 lifetime) — flat +20</li>
                          <li>Bought something within the last 45 days (still active) — flat +15</li>
                          <li>Buys across 5+ categories — flat +12 (broad basket)</li>
                          <li>6+ bills ever — flat +10 (frequent, easier to upsell)</li>
                        </ul>
                      </div>
                      <p className="text-[11px] text-[var(--text-4)]">Every factor that actually fired for this retailer, with its exact points, is listed below — this box only explains what the rules are in general.</p>
                      {canOverrideScores && <ScoreWeightsPanel firm={data?.retailer?.firm || weightsScope} />}
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="card p-4">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-sm font-semibold">Risk</span>
                        <span className="flex items-center gap-1.5">
                          {r.riskScoreManual && <span className="chip bg-purple-100 px-1.5 py-0 text-[10px] text-purple-700 dark:bg-purple-950/40 dark:text-purple-300" title={`Formula would say ${r.riskScoreComputed}`}>manual</span>}
                          <span className="text-2xl font-bold text-red-600 dark:text-red-400">{r.riskScore}</span>
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[var(--text-2)]">{r.riskFactors.length ? r.riskFactors.map((f, i) => <li key={i}>• {f}</li>) : <li className="text-[var(--text-4)]">No risk factors.</li>}</ul>
                    </div>
                    <div className="card p-4">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-sm font-semibold">Opportunity</span>
                        <span className="flex items-center gap-1.5">
                          {r.opportunityScoreManual && <span className="chip bg-purple-100 px-1.5 py-0 text-[10px] text-purple-700 dark:bg-purple-950/40 dark:text-purple-300" title={`Formula would say ${r.opportunityScoreComputed}`}>manual</span>}
                          <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{r.opportunityScore}</span>
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[var(--text-2)]">{r.opportunityFactors.length ? r.opportunityFactors.map((f, i) => <li key={i}>• {f}</li>) : <li className="text-[var(--text-4)]">No opportunity factors.</li>}</ul>
                    </div>
                    <div className="card p-4">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-sm font-semibold">Credit limit</span>
                        <span className="flex items-center gap-1.5">
                          {r.creditLimitManual && <span className="chip bg-purple-100 px-1.5 py-0 text-[10px] text-purple-700 dark:bg-purple-950/40 dark:text-purple-300" title={r.creditLimitComputed != null ? `Formula would say ${inr(r.creditLimitComputed)}` : 'Formula has no suggestion'}>manual</span>}
                          <span className="text-2xl font-bold text-blue-600 dark:text-blue-400">{r.creditLimit != null ? inr(r.creditLimit) : '—'}</span>
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[var(--text-2)]">{r.creditLimitFactors?.length ? r.creditLimitFactors.map((f, i) => <li key={i}>• {f}</li>) : <li className="text-[var(--text-4)]">No suggestion.</li>}</ul>
                      <CreditLimitEdit retailerId={id} manual={!!r.creditLimitManual} computed={r.creditLimitComputed} onSaved={reload} className="mt-2" />
                    </div>
                  </div>
                  {r.overCreditLimit && <div className="rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-2 text-xs text-red-700 dark:text-red-300">Outstanding ({inr(r.outstanding)}) is over the credit limit ({inr(r.creditLimit || 0)}).</div>}
                  {canOverrideScores && (
                    <div className="card space-y-2 p-4">
                      <p className="text-sm font-semibold">Manual override</p>
                      <p className="text-[11px] text-[var(--text-4)]">Set your own number instead of the formula's — the computed score stays visible alongside it, never hidden. Leave a field blank to use the formula. One shared override record covers Risk, Opportunity, Credit limit and Prestige score together.</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="text-xs">Risk score<input type="number" min={0} max={100} className="input mt-1 block w-full" value={overrideRisk} onChange={(e) => setOverrideRisk(e.target.value)} placeholder={String(r.riskScoreComputed ?? r.riskScore)} /></label>
                        <label className="text-xs">Opportunity score<input type="number" min={0} max={100} className="input mt-1 block w-full" value={overrideOpp} onChange={(e) => setOverrideOpp(e.target.value)} placeholder={String(r.opportunityScoreComputed ?? r.opportunityScore)} /></label>
                        <label className="text-xs">Credit limit ₹<input type="number" min={0} className="input mt-1 block w-full" value={overrideLimit} onChange={(e) => setOverrideLimit(e.target.value)} placeholder={r.creditLimitComputed != null ? String(r.creditLimitComputed) : 'No suggestion'} /></label>
                        <label className="text-xs">Prestige score<input type="number" min={0} max={100} className="input mt-1 block w-full" value={overridePrestige} onChange={(e) => setOverridePrestige(e.target.value)} placeholder={prestige?.ok && prestige.snapshot ? String(prestige.snapshot.total_score) : 'Not calculated yet'} /></label>
                        <label className="text-xs sm:col-span-4">Note<input className="input mt-1 block w-full" value={overrideNote} onChange={(e) => setOverrideNote(e.target.value)} placeholder="Why?" /></label>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button className="btn-primary text-xs" disabled={savingOverride} onClick={saveOverride}>{savingOverride ? 'Saving…' : 'Save override'}</button>
                        {(r.riskScoreManual || r.opportunityScoreManual || r.creditLimitManual || prestige?.scoreOverride?.prestige_score_override != null) && (
                          <button className="btn-outline text-xs" disabled={savingOverride} onClick={() => clearOverride(['risk_score_override', 'opportunity_score_override', 'credit_limit', 'prestige_score_override'])}>Clear all overrides</button>
                        )}
                        {overrideError && <span className="text-xs text-red-600 dark:text-red-400">{overrideError}</span>}
                      </div>
                    </div>
                  )}
                  <div className="card p-4">
                    <p className="mb-2 text-sm font-semibold">Cross-Module Consistency ({data.mismatches.length} checks)</p>
                    <div className="space-y-1.5">
                      {data.mismatches.map((m, i) => (
                        <div key={i} className="flex items-start gap-2 text-xs">
                          <span className={`chip shrink-0 ${SEVERITY_TONE[m.severity]}`}>{m.severity}</span>
                          <span><span className="font-medium">{m.issue}</span> — {m.detail} <span className="text-[var(--text-4)]">({m.source})</span></span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'Prestige' && (
                <div className="space-y-4">
                  {recalcError && <div className="rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-2 text-xs text-red-700 dark:text-red-300">{recalcError}</div>}
                  {!prestige?.ok && (
                    <div className="card space-y-2 p-4">
                      <p className="text-sm text-[var(--text-3)]">{prestige?.error || 'Loading…'}</p>
                      {can(permissions, 'manageTierRules') && (
                        <button className="btn-primary text-xs" disabled={recalculating} onClick={recalculatePrestige}>{recalculating ? 'Calculating…' : 'Calculate now'}</button>
                      )}
                    </div>
                  )}
                  {prestige?.ok && prestige.explanation && (
                    <>
                      <div className="card p-4">
                        <div className="mb-2 flex items-center justify-between">
                          <RetailerTierIdentity
                            tierName={prestige.explanation.currentTier}
                            visualToken={prestige.tiers.find((t) => t.tier_key === prestige.assignment?.approved_tier_key)?.visual_token}
                            score={prestige.explanation.score}
                            movement={prestige.assignment?.movement}
                          />
                          {can(permissions, 'manageTierRules') && (
                            <button className="btn-outline text-xs" disabled={recalculating} onClick={recalculatePrestige}>{recalculating ? 'Calculating…' : 'Recalculate'}</button>
                          )}
                        </div>
                        <p className="text-sm text-[var(--text-2)]">{prestige.explanation.summary}</p>
                        {prestige.assignment?.last_calculated_at && <p className="mt-1 text-[11px] text-[var(--text-4)]">Last calculated {new Date(prestige.assignment.last_calculated_at).toLocaleString('en-IN')}</p>}
                      </div>

                      {prestige.otherScopes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)]">
                          <span>Also scored under:</span>
                          {prestige.otherScopes.map((o) => (
                            <RetailerTierIdentity key={o.rule_scope} compact tierName={prestige.tiers.find((t) => t.tier_key === o.approved_tier_key)?.name || o.approved_tier_key} visualToken={undefined} score={o.score} firm={o.rule_scope} showFirm />
                          ))}
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="card p-4">
                          <p className="mb-2 text-sm font-semibold">Strongest Factors</p>
                          <ul className="space-y-1.5 text-xs text-[var(--text-2)]">
                            {prestige.explanation.strongestFactors.slice(0, 6).map((f, i) => (
                              <li key={i} className="flex items-start justify-between gap-2">
                                <span>{f.label} — {f.explanation}</span>
                                <span className="shrink-0 tabular-nums text-[var(--text-4)]">{f.points}/{f.maxPoints}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="card p-4">
                          <p className="mb-2 text-sm font-semibold">Weakest Factors</p>
                          <ul className="space-y-1.5 text-xs text-[var(--text-2)]">
                            {prestige.explanation.weakestFactors.slice(0, 6).map((f, i) => (
                              <li key={i} className="flex items-start justify-between gap-2">
                                <span>{f.label} — {f.explanation}</span>
                                <span className="shrink-0 tabular-nums text-[var(--text-4)]">{f.points}/{f.maxPoints}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {prestige.explanation.negativeAdjustments.length > 0 && (
                        <div className="card border-red-200 p-4 dark:border-red-900">
                          <p className="mb-2 text-sm font-semibold text-red-700 dark:text-red-300">Negative Adjustments</p>
                          <ul className="space-y-1 text-xs text-[var(--text-2)]">
                            {prestige.explanation.negativeAdjustments.map((f, i) => <li key={i}>{f.label} — {f.explanation} ({f.points})</li>)}
                          </ul>
                        </div>
                      )}

                      {prestige.explanation.nextTier && (
                        <div className="card p-4">
                          <p className="text-sm font-semibold">Next Tier: {prestige.explanation.nextTier.tierName}</p>
                          {prestige.explanation.nextTier.pointsNeeded > 0 && <p className="mt-1 text-xs text-[var(--text-3)]">Needs {prestige.explanation.nextTier.pointsNeeded} more point(s).</p>}
                          {prestige.explanation.nextTier.gateNotes.length > 0 && (
                            <ul className="mt-1 space-y-0.5 text-xs text-[var(--text-3)]">{prestige.explanation.nextTier.gateNotes.map((g, i) => <li key={i}>• {g}</li>)}</ul>
                          )}
                        </div>
                      )}

                      {prestige.activeOverride && (
                        <div className="card border-purple-200 p-4 text-xs dark:border-purple-900">
                          <p className="font-semibold text-purple-700 dark:text-purple-300">Manual tier override active</p>
                          <p className="mt-1 text-[var(--text-2)]">{prestige.activeOverride.reason} — approved by {prestige.activeOverride.approved_by}, expires {fmtDate(prestige.activeOverride.expiry_date.replace(/-/g, ''))}</p>
                        </div>
                      )}
                      {prestige.scoreOverride?.prestige_score_override != null && (
                        <div className="card border-purple-200 p-4 text-xs dark:border-purple-900">
                          <p className="font-semibold text-purple-700 dark:text-purple-300">Manual score override active</p>
                          <p className="mt-1 text-[var(--text-2)]">
                            Effective score {prestige.assignment?.score} used for the tier above (formula alone would say {prestige.snapshot?.total_score}).
                            {prestige.scoreOverride.note ? ` ${prestige.scoreOverride.note}` : ''} — set by {prestige.scoreOverride.author}, {new Date(prestige.scoreOverride.updated_at).toLocaleString('en-IN')}.
                          </p>
                          <p className="mt-1 text-[var(--text-4)]">Editable from the Risk &amp; Opportunity tab's Manual override panel.</p>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {tab === 'Account Statement' && (
                <div className="space-y-4">
                  <TabMetricStrip items={[
                    { label: 'Snapshots', value: (statements?.rows?.length || 0).toLocaleString('en-IN'), note: 'immutable statements' },
                    { label: 'Confirmation requests', value: (requests?.rows?.length || 0).toLocaleString('en-IN'), note: 'sent to this retailer' },
                    { label: 'Latest status', value: latestConfirmation?.status || 'Not sent', note: confirmationDate ? new Date(confirmationDate).toLocaleDateString('en-IN') : 'no request yet' },
                    { label: 'Outstanding', value: compactInr(r.outstanding), note: 'current open receivable', tone: r.outstanding > 0 ? 'var(--bad)' : 'var(--text)' },
                  ]} />
                  <OvCard
                    icon={<IconBook width={16} height={16} />}
                    title="Account statement"
                    sub="Immutable and verifiable"
                    action={can(permissions, 'manageAccountConfirmation') ? (
                      <button className="btn-primary shrink-0 text-xs" disabled={generating} onClick={() => generateStatement()}>{generating ? 'Generating…' : 'Generate statement'}</button>
                    ) : undefined}
                  >
                    <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>Generate a hashed statement snapshot from the connected Tally mirror, then send it to the retailer for confirmation.</p>
                    {genError && (genError.stale
                      ? <StaleSyncOverride message={genError.text} busy={generating} onGo={(reason) => generateStatement(reason)} />
                      : (
                        <div className="mt-3 rounded-[var(--r-md)] border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                          <p>{genError.text}</p>
                        </div>
                      ))}
                  </OvCard>

                  {!statements?.rows?.length && (
                    <OvCard icon={<IconReceipt width={16} height={16} />} title="Statement snapshots" sub="0 generated">
                      <OvEmpty>No statements have been generated for this retailer yet.</OvEmpty>
                    </OvCard>
                  )}
                  {!!statements?.rows?.length && (
                    <OvCard icon={<IconReceipt width={16} height={16} />} title="Statement snapshots" sub={`${statements.rows.length} generated`}>
                      <div className="space-y-3">
                      {statements.rows.map((s) => (
                        <div key={s.id} className="rounded-[var(--r-md)] border p-3" style={{ borderColor: 'var(--border-soft)', background: 'var(--surface-2)' }}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold">{s.statement_number}</p>
                              <p className="text-[11px] text-[var(--text-4)]">Period {s.period_start}–{s.period_end} · Cutoff {s.cutoff_date} {s.cutoff_time} · Generated by {s.generated_by} on {new Date(s.generated_at).toLocaleString('en-IN')}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`chip text-[11px] ${s.status === 'active' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>{s.status}</span>
                              {s.pdf_path && <button className="btn-outline text-[11px]" onClick={() => accountConfirmationRepo.downloadPdf(s.id, s.statement_number)}>Download PDF</button>}
                              {can(permissions, 'manageAccountConfirmation') && (
                                <button className="btn-outline text-[11px]" disabled={inviting === s.id} onClick={() => sendInvite(s.id)}>{inviting === s.id ? 'Creating…' : 'Send for confirmation'}</button>
                              )}
                            </div>
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-2 sm:grid-cols-4">
                            <Field label="Opening" value={inr(s.opening_balance_paise / 100)} />
                            <Field label="Total Debit" value={inr(s.total_debit_paise / 100)} />
                            <Field label="Total Credit" value={inr(s.total_credit_paise / 100)} />
                            <Field label="Closing" value={inr(s.closing_balance_paise / 100)} />
                          </div>
                          {s.stale_override_reason && <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">Stale-sync override: {s.stale_override_reason} (source data was {s.source_sync_age_hours}h old)</p>}
                          {s.content_hash && <p className="mt-1 truncate text-[10px] text-[var(--text-4)]" title={s.content_hash}>Content hash: {s.content_hash}</p>}
                          {inviteResult?.snapshotId === s.id && (
                            <div className="mt-2 rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-[11px]">
                              {inviteResult.ok && inviteResult.linkIsPublic ? (
                                <>
                                  <p className="text-[var(--text-3)]">Confirmation link (copy and send to the retailer — resolved phone: {inviteResult.phone}):</p>
                                  <div className="mt-1 flex items-center gap-1.5">
                                    <input readOnly className="input flex-1 text-[11px]" value={inviteResult.link} onFocus={(e) => e.target.select()} />
                                    <button className="btn-outline text-[11px]" onClick={() => navigator.clipboard.writeText(inviteResult.link)}>Copy</button>
                                  </div>
                                </>
                              ) : inviteResult.ok ? (
                                <p className="text-amber-600 dark:text-amber-400">
                                  Invitation created for {inviteResult.phone}, but no public link could be generated — <code>AVATAR_PUBLIC_APP_URL</code> isn't configured on the server yet, so there's no address a retailer's own phone could reach. Ask whoever manages this server to set it to a real https URL, then use "Send for Confirmation" again (or Reminders, once due) to get a working link.
                                </p>
                              ) : (
                                <p className="text-amber-600 dark:text-amber-400">{inviteResult.error}</p>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      </div>
                    </OvCard>
                  )}

                  <OvCard icon={<IconUsers width={16} height={16} />} title="Confirmation requests" sub={`${requests?.rows?.length || 0} sent`}>
                    {!requests?.rows?.length && <OvEmpty>No confirmation requests have been sent yet.</OvEmpty>}
                    <div className="space-y-2">
                      {requests?.rows?.map((req) => <ConfirmationRequestRow key={req.id} request={req} canManage={can(permissions, 'manageAccountConfirmation')} />)}
                    </div>
                  </OvCard>
                </div>
              )}

              {tab === 'Profile & Notes' && profile && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <label className="text-xs">Owner Name<input className="input mt-1 block w-full" value={profile.owner_name || ''} onChange={(e) => setProfile((p) => ({ ...p!, owner_name: e.target.value }))} /></label>
                    <label className="text-xs">Alt. Mobile<input className="input mt-1 block w-full" value={profile.secondary_mobile || ''} onChange={(e) => setProfile((p) => ({ ...p!, secondary_mobile: e.target.value }))} /></label>
                    <label className="text-xs">Email<input className="input mt-1 block w-full" value={profile.email || ''} onChange={(e) => setProfile((p) => ({ ...p!, email: e.target.value }))} /></label>
                    <label className="text-xs">Importance
                      <select className="input mt-1 block w-full" value={profile.importance_level || 'Normal'} onChange={(e) => setProfile((p) => ({ ...p!, importance_level: e.target.value }))}>{IMPORTANCE.map((x) => <option key={x}>{x}</option>)}</select>
                    </label>
                    <label className="text-xs">Credit Behavior
                      <select className="input mt-1 block w-full" value={profile.credit_behavior || 'Unknown'} onChange={(e) => setProfile((p) => ({ ...p!, credit_behavior: e.target.value }))}>{CREDIT.map((x) => <option key={x}>{x}</option>)}</select>
                    </label>
                    <label className="text-xs">Competitor Brands<input className="input mt-1 block w-full" value={profile.competitor_brands || ''} onChange={(e) => setProfile((p) => ({ ...p!, competitor_brands: e.target.value }))} /></label>
                    <label className="text-xs">Birthday<input type="date" className="input mt-1 block w-full" value={profile.birthday || ''} onChange={(e) => setProfile((p) => ({ ...p!, birthday: e.target.value }))} /></label>
                    <label className="text-xs">Anniversary<input type="date" className="input mt-1 block w-full" value={profile.anniversary || ''} onChange={(e) => setProfile((p) => ({ ...p!, anniversary: e.target.value }))} /></label>
                    <label className="text-xs">Shop Opening<input type="date" className="input mt-1 block w-full" value={profile.shop_opening_date || ''} onChange={(e) => setProfile((p) => ({ ...p!, shop_opening_date: e.target.value }))} /></label>
                  </div>
                  <label className="block text-xs">Profile Notes<textarea className="input mt-1 block w-full" rows={2} value={profile.notes || ''} onChange={(e) => setProfile((p) => ({ ...p!, notes: e.target.value }))} /></label>
                  <button className="btn-primary text-sm" disabled={savingProfile} onClick={saveProfile}>{savingProfile ? 'Saving…' : 'Save profile'}</button>
                  {profileError && <p className="text-xs text-red-600 dark:text-red-400">{profileError}</p>}

                  <div className="border-t border-[var(--border)] pt-4">
                    <div className="mb-2 text-sm font-semibold">Notes ({data.notes.length})</div>
                    <div className="flex gap-2">
                      <input className="input flex-1" placeholder="Add a note…" value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNote()} />
                      <button className="btn-outline text-sm" disabled={savingNote || !noteText.trim()} onClick={addNote}>Add</button>
                    </div>
                    {noteError && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{noteError}</p>}
                    <div className="mt-3 space-y-2">
                      {data.notes.map((n) => (
                        <div key={n.id} className="rounded border border-[var(--border)] p-2 text-sm">
                          <div>{n.note}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-4)]">{n.author} · {new Date(n.created_at).toLocaleString('en-IN')}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
        </div>
      )}

      { }
      <DrilldownDrawer request={billDrill} onClose={() => setBillDrill(null)} />
      { }
      <RecordSheet request={record} onClose={() => setRecord(null)} />
      { }
      {openProductKey && (
        <ProductDetailDrawer productKey={openProductKey} firm={firm} onClose={() => setOpenProductKey(null)} onSaved={() => reload()} />
      )}
    </>
  );

  if (asPage) return body;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30 lg:p-4 lg:pl-16" onClick={onClose}>
      <div className="h-full w-full max-w-[1180px] overflow-y-auto bg-[var(--canvas)] shadow-[var(--sh-4)] lg:rounded-[var(--r-xl)]" onClick={(e) => e.stopPropagation()}>
        {body}
      </div>
    </div>
  );
}

export function RetailerProfilePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const back = () => navigate('/retailer-360');
  if (!id) { back(); return null; }
  return (
    <div className="min-[1700px]:-ml-[30px] min-[1700px]:w-[calc(100%+60px)]">
      <RetailerProfileDrawer id={id} mode="page" initialTab={(searchParams.get('tab') as Tab) || undefined} onClose={back} />
    </div>
  );
}

const REQUEST_STATUS_TONE: Record<string, string> = {
  Sent: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  Confirmed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  Disputed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  Draft: 'bg-[var(--surface-3)] text-[var(--text-3)]',
};

function ConfirmationRequestRow({ request, canManage }: { request: ConfirmationRequest; canManage: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { data: detail } = useAsync(() => (expanded ? accountConfirmationRepo.requestDetail(request.id) : Promise.resolve(null)), [expanded, request.id]);
  const [relay, setRelay] = useState<{ code: string; expiresAt: string } | null | 'loading'>(null);
  const [integrity, setIntegrity] = useState<'loading' | { chainOk: boolean; snapshotOk: boolean | null } | null>(null);

  const fetchRelay = async () => {
    setRelay('loading');
    const res = await accountConfirmationRepo.relayCode(request.id);
    setRelay(res.relay || null);
  };
  const verifyIntegrity = async () => {
    setIntegrity('loading');
    const chain = await accountConfirmationRepo.verifyChain(request.id);
    let snapshotOk: boolean | null = null;
    if (detail?.request?.snapshot_id) {
      const snap = await accountConfirmationRepo.verifySnapshot(detail.request.snapshot_id);
      snapshotOk = snap.ok ? snap.fullyIntact : null;
    }
    setIntegrity({ chainOk: chain.chainIntact, snapshotOk });
  };

  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <button className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setExpanded((v) => !v)}>
        <div>
          <span className={`chip text-[11px] ${REQUEST_STATUS_TONE[request.status] || 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>{request.status}</span>
          <span className="ml-2 text-xs text-[var(--text-4)]">
            Sent {request.sent_at ? new Date(request.sent_at).toLocaleString('en-IN') : '—'}
            {request.viewed_at ? ` · Viewed ${new Date(request.viewed_at).toLocaleString('en-IN')}` : ''}
          </span>
        </div>
        <span className="text-xs text-[var(--text-4)]">{expanded ? '▲' : '▼'}</span>
      </button>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
          {canManage && (
            <div className="flex items-center gap-2 rounded border border-[var(--border)] p-2 text-xs">
              <button className="btn-outline text-[11px]" disabled={integrity === 'loading'} onClick={verifyIntegrity}>{integrity === 'loading' ? 'Verifying…' : 'Verify integrity'}</button>
              {integrity && integrity !== 'loading' && (
                <span className={integrity.chainOk && integrity.snapshotOk !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                  {integrity.chainOk && integrity.snapshotOk !== false
                    ? '✓ Audit trail and statement content are both intact — no tampering detected.'
                    : `✗ ${!integrity.chainOk ? 'Audit trail hash chain has been altered.' : ''} ${integrity.snapshotOk === false ? 'Statement content no longer matches its recorded hash.' : ''}`}
                </span>
              )}
            </div>
          )}
          {request.status === 'Sent' && request.channel === 'manual' && canManage && (
            <div className="rounded border border-[var(--border)] p-2 text-xs">
              <button className="btn-outline text-[11px]" onClick={fetchRelay}>{relay === 'loading' ? 'Checking…' : 'Check for pending OTP code (manual relay)'}</button>
              {relay && relay !== 'loading' && <p className="mt-1">Code: <span className="font-mono font-semibold">{relay.code}</span> — expires {new Date(relay.expiresAt).toLocaleTimeString('en-IN')}</p>}
              {relay === null && <p className="mt-1 text-[var(--text-4)]">No pending manual-relay code (not requested yet, already used, or delivered by a real channel).</p>}
            </div>
          )}
          {!detail?.disputes?.length && <p className="text-xs text-[var(--text-4)]">No disputes on this request.</p>}
          {detail?.ok && detail.disputes?.map((d) => (
            <div key={d.id} className="rounded border border-red-200 p-2 dark:border-red-900">
              <p className="text-xs font-semibold text-red-700 dark:text-red-300">Dispute #{d.id} — {d.status}</p>
              <div className="mt-1 space-y-1">
                {d.items.map((it) => (
                  <div key={it.id} className="text-xs text-[var(--text-2)]">
                    {inr((it.disputed_amount_paise || 0) / 100)} — {it.category}{it.explanation ? `: ${it.explanation}` : ''}
                  </div>
                ))}
              </div>
              <DisputeAttachmentsPanel disputeId={d.id} canManage={canManage} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DisputeAttachmentsPanel({ disputeId, canManage }: { disputeId: number; canManage: boolean }) {
  const { data, reload } = useAsync(() => accountConfirmationRepo.disputeDetail(disputeId), [disputeId]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const onUpload = async (file: File) => {
    setUploadError(null); setUploading(true);
    try { await accountConfirmationRepo.uploadDisputeAttachment(disputeId, file); reload(); }
    catch (e: any) { setUploadError(e?.message || 'Upload failed.'); }
    finally { setUploading(false); }
  };
  return (
    <div className="mt-2 border-t border-red-200 pt-2 dark:border-red-900">
      <p className="text-[11px] font-medium text-[var(--text-3)]">Evidence ({data?.attachments?.length || 0})</p>
      <div className="mt-1 space-y-1">
        {data?.attachments?.map((a) => (
          <div key={a.id} className="flex items-center justify-between text-[11px]">
            <span>{a.original_file_name} · {a.uploaded_by_type} · {Math.round((a.size_bytes || 0) / 1024)}KB</span>
            <button className="btn-outline text-[10px]" onClick={() => accountConfirmationRepo.downloadAttachment(a.id, a.original_file_name || 'attachment')}>Download</button>
          </div>
        ))}
      </div>
      {canManage && (
        <label className="mt-1.5 inline-block cursor-pointer text-[11px] text-[var(--accent-text)]">
          {uploading ? 'Uploading…' : '+ Attach evidence'}
          <input type="file" className="hidden" disabled={uploading} accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} />
        </label>
      )}
      {uploadError && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{uploadError}</p>}
    </div>
  );
}

function SimpleTable({ head, rows, empty, title, subtitle, icon, action, footer, onRowClick }: {
  head: string[]; rows: React.ReactNode[][]; empty: string;
  title?: string; subtitle?: string; icon?: React.ReactNode; action?: React.ReactNode; footer?: React.ReactNode;
  onRowClick?: (index: number) => void;
}) {
  const numeric = new Set(['Qty', 'Value', 'Repeats', 'Last rate', 'Items', 'Amount', 'Ordered', 'Billed', 'Pending', 'Shortage qty', 'Shortage value']);
  return (
    <section className="overflow-hidden rounded-[var(--r-lg)] border bg-[var(--surface)] shadow-[var(--sh-1)]" style={{ borderColor: 'var(--border)' }}>
      {(title || action) && (
        <div className="flex flex-wrap items-center gap-3 border-b px-[var(--card-p)] py-[13px]" style={{ borderColor: 'var(--border-soft)' }}>
          {icon && <span style={{ color: 'var(--text-3)' }}>{icon}</span>}
          <div className="min-w-0 flex-1">
            {title && <h3 className="text-[length:var(--t-base)] font-semibold tracking-[-0.005em]" style={{ color: 'var(--text)' }}>{title}</h3>}
            {subtitle && <p className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-[length:var(--t-sm)]">
          <thead className="bg-[var(--surface-2)]">
            <tr className="border-b uppercase tracking-[0.06em]" style={{ borderColor: 'var(--border-soft)', color: 'var(--text-4)' }}>
              {head.map((h) => <th key={h} className={`whitespace-nowrap px-4 py-2.5 text-[length:var(--t-micro)] font-bold ${numeric.has(h) ? 'text-right' : 'text-left'}`}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}
                className={`border-b transition-colors last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-[var(--surface-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]' : 'hover:bg-[var(--surface-2)]'}`}
                style={{ borderColor: 'var(--border-soft)' }}
                {...(onRowClick ? {
                  role: 'button', tabIndex: 0,
                  onClick: () => onRowClick(i),
                  onKeyDown: (e: React.KeyboardEvent<HTMLTableRowElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(i); } },
                } : {})}>
                {row.map((cell, index) => <td key={index} className={`max-w-[320px] whitespace-nowrap px-4 py-2.5 align-middle tabular-nums ${numeric.has(head[index]) ? 'text-right' : 'text-left'}`}>{cell}</td>)}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={head.length} className="px-4 py-12 text-center text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>{empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {footer != null && <div className="border-t bg-[var(--surface-2)] px-[var(--card-p)] py-2.5 text-[length:var(--t-tiny)]" style={{ borderColor: 'var(--border-soft)', color: 'var(--text-4)' }}>{footer}</div>}
    </section>
  );
}
