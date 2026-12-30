import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { COMBINED, useAllFirmsScope, useNamedFirmOptions, useNamedFirmScope } from '../../app/firmScope';
import { useAuth } from '../../app/useAuth';
import { can } from '../../lib/permissions';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { retailerPrestigeRepo } from '../../data/repositories/retailerPrestigeRepo';
import { RetailerTierIdentity } from '../../components/retailerPrestige/RetailerTierIdentity';
import { RetailerProfileDrawer } from '../retailer360/RetailerProfileDrawer';
import type { TierDefinition, ScoreComponent, Benefit, CompactAssignment } from '../../types/retailerPrestige';

const TABS = ['Dashboard', 'Tier Directory', 'Tier Rules', 'Score Formula', 'Benefits', 'Movement', 'Overrides'] as const;
type Tab = typeof TABS[number];

function ScopeSelect({ scope, setScope }: { scope: string; setScope: (s: string) => void }) {
  const choices = useNamedFirmOptions('Combined relationship tier');
  return (
    <select className="input text-xs" value={scope} onChange={(e) => setScope(e.target.value)}>
      {choices.map((c) => (
        <option key={c.key} value={c.key}>{c.key === COMBINED ? c.name : `${c.name} (own-firm tier)`}</option>
      ))}
    </select>
  );
}

function CompactRow({ a, onOpen }: { a: CompactAssignment; onOpen: (id: string) => void }) {
  return (
    <button onClick={() => onOpen(a.retailerId)} className="flex w-full items-center justify-between border-b border-[var(--border)] py-1.5 text-left text-xs last:border-0 hover:bg-[var(--surface-2)]">
      <span className="text-[var(--accent-text)]">{a.retailerLedgerName} <span className="text-[var(--text-4)]">· {a.firm}</span></span>
      <span className="flex items-center gap-2">
        <span className="text-[var(--text-4)]">{a.score}</span>
        <span className={`chip text-[10px] ${a.movement === 'Promoted' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : a.movement === 'Demoted' || a.movement === 'At Risk' ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' : ''}`}>{a.movement}</span>
      </span>
    </button>
  );
}

function DashboardTab({ scope, onOpen }: { scope: string; onOpen: (id: string) => void }) {
  const { data, loading, error, reload } = useAsync(() => retailerPrestigeRepo.dashboard(scope), [scope]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed to load'} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card p-3"><div className="text-[11px] uppercase text-[var(--text-4)]">Total Retailers</div><div className="text-xl font-semibold">{data.totalRetailers}</div></div>
        <div className="card p-3"><div className="text-[11px] uppercase text-[var(--text-4)]">Promoted</div><div className="text-xl font-semibold text-emerald-600 dark:text-emerald-400">{data.movementCounts.Promoted || 0}</div></div>
        <div className="card p-3"><div className="text-[11px] uppercase text-[var(--text-4)]">Demoted</div><div className="text-xl font-semibold text-red-600 dark:text-red-400">{data.movementCounts.Demoted || 0}</div></div>
        <div className="card p-3"><div className="text-[11px] uppercase text-[var(--text-4)]">At Risk</div><div className="text-xl font-semibold text-amber-600 dark:text-amber-400">{data.movementCounts['At Risk'] || 0}</div></div>
      </div>
      <div className="card p-4">
        <p className="mb-2 text-sm font-semibold">Tier Distribution</p>
        <div className="flex flex-wrap gap-2">
          {data.tierCounts.map((t) => (
            <div key={t.tierKey} className="flex items-center gap-2 rounded border border-[var(--border)] px-2 py-1">
              <RetailerTierIdentity compact tierName={t.name} visualToken={t.visualToken} showScore={false} />
              <span className="text-xs text-[var(--text-4)]">{t.count}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="card p-4">
          <p className="mb-2 text-sm font-semibold">Promotion Candidates ({data.promotionCandidates.length})</p>
          <p className="mb-2 text-[11px] text-[var(--text-4)]">Qualified for a higher tier but still inside the confirmation window.</p>
          {data.promotionCandidates.length === 0 ? <p className="text-xs text-[var(--text-4)]">None right now.</p> : data.promotionCandidates.map((a) => <CompactRow key={a.retailerId} a={a} onOpen={onOpen} />)}
        </div>
        <div className="card p-4">
          <p className="mb-2 text-sm font-semibold">At-Risk Retailers ({data.atRiskList.length})</p>
          <p className="mb-2 text-[11px] text-[var(--text-4)]">Scoring below their current tier but still inside the demotion grace window.</p>
          {data.atRiskList.length === 0 ? <p className="text-xs text-[var(--text-4)]">None right now.</p> : data.atRiskList.map((a) => <CompactRow key={a.retailerId} a={a} onOpen={onOpen} />)}
        </div>
        <div className="card p-4">
          <p className="mb-2 text-sm font-semibold">Recently Promoted ({data.recentlyPromoted.length})</p>
          {data.recentlyPromoted.length === 0 ? <p className="text-xs text-[var(--text-4)]">None yet.</p> : data.recentlyPromoted.map((a) => <CompactRow key={a.retailerId} a={a} onOpen={onOpen} />)}
        </div>
        <div className="card p-4">
          <p className="mb-2 text-sm font-semibold">Recently Demoted ({data.recentlyDemoted.length})</p>
          {data.recentlyDemoted.length === 0 ? <p className="text-xs text-[var(--text-4)]">None yet.</p> : data.recentlyDemoted.map((a) => <CompactRow key={a.retailerId} a={a} onOpen={onOpen} />)}
        </div>
      </div>
    </div>
  );
}

function TierDirectoryTab({ scope, onOpen }: { scope: string; onOpen: (id: string) => void }) {
  const { data, loading, error, reload } = useAsync(() => retailerPrestigeRepo.tiers(scope), [scope]);
  const { data: assignData } = useAsync(() => retailerPrestigeRepo.assignments(scope), [scope]);
  const [openTier, setOpenTier] = useState<string | null>(null);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed to load'} onRetry={reload} />;
  const rows = assignData?.rows || [];
  return (
    <div className="space-y-3">
      {data.rows.sort((a, b) => a.tier_order - b.tier_order).map((t) => (
        <div key={t.tier_key} className="card p-4">
          <div className="flex cursor-pointer items-center justify-between" onClick={() => setOpenTier(openTier === t.tier_key ? null : t.tier_key)}>
            <div className="flex items-center gap-3">
              <RetailerTierIdentity tierName={t.name} visualToken={t.visual_token} showScore={false} />
              <span className="text-xs text-[var(--text-4)]">Score {t.min_score}–{t.max_score} · min {t.min_relationship_months}mo relationship</span>
            </div>
            <span className="text-sm font-semibold">{t.retailerCount} retailer{t.retailerCount === 1 ? '' : 's'}</span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-3)]">{t.description}</p>
          {openTier === t.tier_key && (
            <div className="mt-3 max-h-64 overflow-y-auto border-t border-[var(--border)] pt-2">
              {rows.filter((r) => r.approved_tier_key === t.tier_key).length === 0 && <p className="text-xs text-[var(--text-4)]">No retailers in this tier yet.</p>}
              {rows.filter((r) => r.approved_tier_key === t.tier_key).slice(0, 200).map((r) => (
                <button key={r.id} onClick={() => onOpen(r.retailer_id)} className="flex w-full items-center justify-between border-b border-[var(--border)] py-1 text-left text-xs last:border-0 hover:bg-[var(--surface-2)]">
                  <span className="text-[var(--accent-text)]">{r.retailer_ledger_name} <span className="text-[var(--text-4)]">· {r.firm}</span></span>
                  <span className="text-[var(--text-4)]">{r.score}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function TierRulesTab({ scope }: { scope: string }) {
  const { permissions } = useAuth();
  const editable = can(permissions, 'manageTierRules');
  const { data, loading, error, reload } = useAsync(() => retailerPrestigeRepo.tiers(scope), [scope]);
  const { data: benefits } = useAsync(() => retailerPrestigeRepo.benefits(), []);
  const [drafts, setDrafts] = useState<Record<string, Partial<TierDefinition>>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const draftFor = (t: TierDefinition) => drafts[t.tier_key] || t;
  const benefitKeysOf = (t: TierDefinition): string[] => {
    try { const v = JSON.parse((drafts[t.tier_key]?.benefit_keys_json ?? t.benefit_keys_json) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  };
  const toggleBenefit = (t: TierDefinition, key: string) => {
    const keys = benefitKeysOf(t);
    setDraft(t.tier_key, { benefit_keys_json: JSON.stringify(keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]) });
  };
  const setDraft = (key: string, patch: Partial<TierDefinition>) => setDrafts((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
  const save = async (t: TierDefinition) => {
    const d = draftFor(t);
    setSaving(t.tier_key);
    try {
      await retailerPrestigeRepo.saveTierDefinition({
        firm: scope, tierKey: t.tier_key, tierOrder: t.tier_order, name: d.name || t.name, shortLabel: d.short_label ?? t.short_label ?? undefined,
        description: d.description ?? t.description ?? undefined, visualToken: (d.visual_token ?? t.visual_token) || undefined,
        minScore: Number(d.min_score ?? t.min_score), maxScore: Number(d.max_score ?? t.max_score),
        minRelationshipMonths: Number(d.min_relationship_months ?? t.min_relationship_months),
        gates: JSON.parse(t.gates_json || '{}'), benefitKeys: benefitKeysOf(t), reviewFrequencyDays: t.review_frequency_days,
      });
      setDrafts((all) => { const next = { ...all }; delete next[t.tier_key]; return next; });
      reload();
    } finally { setSaving(null); }
  };

  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed to load'} onRetry={reload} />;
  return (
    <div className="space-y-3">
      {!editable && <p className="rounded bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">You can view tier rules but don't have permission to edit them.</p>}
      {data.rows.sort((a, b) => a.tier_order - b.tier_order).map((t) => {
        const d = draftFor(t);
        return (
          <div key={t.tier_key} className="card grid grid-cols-2 gap-2 p-3 sm:grid-cols-6">
            <label className="text-[11px] col-span-2">Name<input className="input mt-0.5 block w-full text-xs" disabled={!editable} value={d.name ?? ''} onChange={(e) => setDraft(t.tier_key, { name: e.target.value })} /></label>
            <label className="text-[11px]">Min Score<input type="number" className="input mt-0.5 block w-full text-xs" disabled={!editable} value={d.min_score ?? 0} onChange={(e) => setDraft(t.tier_key, { min_score: Number(e.target.value) })} /></label>
            <label className="text-[11px]">Max Score<input type="number" className="input mt-0.5 block w-full text-xs" disabled={!editable} value={d.max_score ?? 100} onChange={(e) => setDraft(t.tier_key, { max_score: Number(e.target.value) })} /></label>
            <label className="text-[11px]">Min Relationship (mo)<input type="number" className="input mt-0.5 block w-full text-xs" disabled={!editable} value={d.min_relationship_months ?? 0} onChange={(e) => setDraft(t.tier_key, { min_relationship_months: Number(e.target.value) })} /></label>
            {editable && <button className="btn-primary self-end text-xs" disabled={saving === t.tier_key} onClick={() => save(t)}>{saving === t.tier_key ? 'Saving…' : 'Save'}</button>}
            <div className="col-span-full text-[11px] text-[var(--text-4)]">Gates: {t.gates_json === '{}' ? 'none' : t.gates_json}</div>
            <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              <span className="text-[var(--text-4)]">Benefits:</span>
              {(benefits?.rows || []).filter((b) => b.active !== 0 || benefitKeysOf(t).includes(b.benefit_key)).map((b) => (
                <label key={b.benefit_key} className="inline-flex items-center gap-1">
                  <input type="checkbox" disabled={!editable} checked={benefitKeysOf(t).includes(b.benefit_key)} onChange={() => toggleBenefit(t, b.benefit_key)} />
                  {b.name}
                </label>
              ))}
              {benefits && !benefits.rows.length && <span className="text-[var(--text-4)]">none set up yet. Add them in the Benefits tab.</span>}
              {editable && drafts[t.tier_key] && <span className="text-[var(--warn)]">Not saved yet</span>}
            </div>
          </div>
        );
      })}
      <p className="text-[11px] text-[var(--text-4)]">Score component weights (Net Sales Contribution, Payment Discipline, etc.) are edited in the Score Formula tab.</p>
    </div>
  );
}

function ScoreFormulaTab({ scope }: { scope: string }) {
  const { permissions } = useAuth();
  const editable = can(permissions, 'manageTierRules');
  const { data, loading, error, reload } = useAsync(() => retailerPrestigeRepo.scoreComponents(scope), [scope]);
  const [drafts, setDrafts] = useState<Record<string, { maxPoints: number; minPoints: number }>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const { data: history, reload: reloadHistory } = useAsync(() => retailerPrestigeRepo.scoreComponentsHistory(scope, 20), [scope]);
  const [rollingBack, setRollingBack] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{ changedCount: number; totalRetailers: number; rows: { firm: string; retailerLedgerName: string; scoreBefore: number; scoreAfter: number }[] } | null>(null);

  const draftFor = (c: ScoreComponent) => drafts[c.component_key] || { maxPoints: c.max_points, minPoints: c.min_points };
  const setDraft = (c: ScoreComponent, patch: Partial<{ maxPoints: number; minPoints: number }>) => setDrafts((d) => ({ ...d, [c.component_key]: { ...draftFor(c), ...patch } }));
  const isDirty = (c: ScoreComponent) => { const d = drafts[c.component_key]; return !!d && (d.maxPoints !== c.max_points || d.minPoints !== c.min_points); };

  const save = async (c: ScoreComponent) => {
    const d = draftFor(c);
    if (!(d.maxPoints >= 0)) { setSaveError('Max points must be zero or positive.'); return; }
    if (!(d.minPoints <= 0)) { setSaveError('Min points must be zero or negative — it is a penalty floor, not a bonus.'); return; }
    setSaving(c.component_key); setSaveError(null);
    try {
      const res = await retailerPrestigeRepo.saveScoreComponent({ firm: scope, componentKey: c.component_key, label: c.label, maxPoints: d.maxPoints, minPoints: d.minPoints, period: c.period, active: !!c.active });
      if (!res.ok) { setSaveError(res.error || 'Could not save'); return; }
      setDrafts((prev) => { const n = { ...prev }; delete n[c.component_key]; return n; });
      reload(); reloadHistory();
    } catch (e: any) { setSaveError(e.message || 'Could not save'); }
    finally { setSaving(null); }
  };

  const runPreview = async () => {
    if (!data?.rows.length) return;
    setPreviewing(true);
    try {
      const draftComponents = data.rows.map((c) => { const d = draftFor(c); return { componentKey: c.component_key, maxPoints: d.maxPoints, minPoints: d.minPoints }; });
      const res = await retailerPrestigeRepo.previewScoreComponents(scope, draftComponents, 15);
      if (res.ok) setPreview(res);
    } finally { setPreviewing(false); }
  };

  const rollback = async (versionId: number) => {
    if (!window.confirm('Restore this exact prior version of the score formula? The current version stays recoverable too.')) return;
    setRollingBack(versionId);
    try { const res = await retailerPrestigeRepo.rollbackScoreComponents(scope, versionId); if (!res.ok) setSaveError(res.error || 'Rollback failed'); else { setDrafts({}); reload(); reloadHistory(); } }
    finally { setRollingBack(null); }
  };

  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed to load'} onRetry={reload} />;
  const anyDirty = data.rows.some((c) => isDirty(c));

  return (
    <div className="space-y-3">
      {!editable && <p className="rounded bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">You can view the score formula but don't have permission to edit it.</p>}
      <p className="text-xs text-[var(--text-4)]">Every retailer's 0-100 prestige score is built from these weighted components. Adjust the points each one can contribute, preview the effect on real retailers, then save — every change is versioned and can be rolled back.</p>
      {saveError && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{saveError}</div>}
      <div className="overflow-x-auto rounded border border-[var(--border)]">
        <table className="w-full text-xs">
          <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-2 py-1.5">Component</th><th className="px-2 py-1.5">Period</th><th className="px-2 py-1.5 text-right">Max Points</th><th className="px-2 py-1.5 text-right">Min Points (penalty floor)</th><th className="px-2 py-1.5"></th>
          </tr></thead>
          <tbody>{data.rows.map((c) => {
            const d = draftFor(c);
            return (
              <tr key={c.component_key} className="border-b border-[var(--border)] last:border-0">
                <td className="px-2 py-1.5 font-medium">{c.label}</td>
                <td className="px-2 py-1.5 text-[var(--text-4)]">{c.period.replace('_', ' ')}</td>
                <td className="px-2 py-1.5 text-right"><input type="number" step="1" className="input w-20 text-right text-xs" disabled={!editable} value={d.maxPoints} onChange={(e) => setDraft(c, { maxPoints: Number(e.target.value) })} /></td>
                <td className="px-2 py-1.5 text-right"><input type="number" step="1" className="input w-20 text-right text-xs" disabled={!editable} value={d.minPoints} onChange={(e) => setDraft(c, { minPoints: Number(e.target.value) })} /></td>
                <td className="px-2 py-1.5 text-right">{editable && isDirty(c) && <button className="btn-primary px-1.5 py-0.5 text-xs" disabled={saving === c.component_key} onClick={() => save(c)}>{saving === c.component_key ? 'Saving…' : 'Save'}</button>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-outline text-xs" disabled={previewing || !anyDirty} onClick={runPreview} title="Score real retailers with these draft values — nothing is saved.">
            {previewing ? 'Computing…' : 'Preview effect on real retailers'}
          </button>
          <button className="text-xs text-[var(--text-3)] underline" onClick={() => setShowHistory((s) => !s)}>{showHistory ? 'Hide version history' : `Version history (${history?.rows.length || 0})`}</button>
        </div>
      )}
      {preview && (
        <div className="rounded-lg border border-[var(--border)] p-2 text-xs">
          <div className="mb-1 font-medium">{preview.changedCount} of {preview.totalRetailers} retailer(s) would change score</div>
          <div className="space-y-0.5">
            {preview.rows.map((r) => (
              <div key={r.firm + r.retailerLedgerName} className="flex justify-between">
                <span className="break-words pr-2">{r.retailerLedgerName} <span className="text-[var(--text-4)]">· {r.firm}</span></span>
                <span className="shrink-0 tabular-nums">{r.scoreBefore} → <span className={r.scoreAfter > r.scoreBefore ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>{r.scoreAfter}</span></span>
              </div>
            ))}
            {preview.changedCount === 0 && <p className="text-[var(--text-4)]">No real retailer's score would change with these values.</p>}
          </div>
        </div>
      )}
      {showHistory && (
        <div className="space-y-1.5">
          {(history?.rows || []).map((v) => (
            <div key={v.id} className="flex items-center justify-between rounded border border-[var(--border)] p-2 text-xs">
              <div><span className="font-medium">{new Date(v.createdAt).toLocaleString('en-IN')}</span> <span className="text-[var(--text-4)]">· {v.author || 'system'}</span>{v.note && <div className="text-[var(--text-4)]">{v.note}</div>}</div>
              {editable && <button className="btn-outline px-1.5 py-0.5 text-xs" disabled={rollingBack === v.id} onClick={() => rollback(v.id)}>{rollingBack === v.id ? 'Restoring…' : 'Restore this version'}</button>}
            </div>
          ))}
          {!(history?.rows || []).length && <p className="text-xs text-[var(--text-4)]">No changes recorded yet — this formula is still at its defaults.</p>}
        </div>
      )}
    </div>
  );
}

function BenefitsTab({ scope, onOpenTierRules }: { scope: string; onOpenTierRules: () => void }) {
  const { permissions } = useAuth();
  const editable = can(permissions, 'manageTierRules');
  const { data, loading, error, reload } = useAsync(() => retailerPrestigeRepo.benefits(), []);
  const { data: tiers } = useAsync(() => retailerPrestigeRepo.tiers(scope), [scope]);
  const tiersWith = (key: string) => (tiers?.rows || []).filter((t) => { try { return (JSON.parse(t.benefit_keys_json || '[]') as string[]).includes(key); } catch { return false; } }).map((t) => t.name);
  const [form, setForm] = useState({ benefitKey: '', name: '', description: '', category: '', requiresApproval: false });
  const [saving, setSaving] = useState(false);
  const create = async () => {
    if (!form.benefitKey.trim() || !form.name.trim()) return;
    setSaving(true);
    try { await retailerPrestigeRepo.saveBenefit(form); setForm({ benefitKey: '', name: '', description: '', category: '', requiresApproval: false }); reload(); } finally { setSaving(false); }
  };
  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed to load'} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <p className="text-xs text-[var(--text-4)]">Benefits are non-financial by design — this app never auto-grants credit, discounts or free goods from a tier. To give a benefit to a tier, tick it on that tier in <button type="button" className="font-semibold text-[var(--accent-text)] underline" onClick={onOpenTierRules}>Tier Rules</button>.</p>
      {editable && (
        <div className="card grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
          <input className="input text-xs" placeholder="key e.g. priority_scheme" value={form.benefitKey} onChange={(e) => setForm((f) => ({ ...f, benefitKey: e.target.value }))} />
          <input className="input text-xs" placeholder="Name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <input className="input text-xs" placeholder="Category" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} />
          <input className="input col-span-2 text-xs" placeholder="Description" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          <button className="btn-primary text-xs" disabled={saving} onClick={create}>Add benefit</button>
        </div>
      )}
      <div className="space-y-2">
        {data.rows.map((b) => (
          <div key={b.benefit_key} className="card flex items-center justify-between p-3 text-sm">
            <div><span className="font-medium">{b.name}</span> <span className="text-xs text-[var(--text-4)]">({b.benefit_key}) {b.category ? `· ${b.category}` : ''}</span><div className="text-xs text-[var(--text-3)]">{b.description}</div><div className="text-[11px] text-[var(--text-4)]">{tiersWith(b.benefit_key).length ? `On: ${tiersWith(b.benefit_key).join(', ')}` : 'Not on any tier yet'}</div></div>
            {!!b.requires_approval && <span className="chip text-[11px]">Needs approval</span>}
          </div>
        ))}
        {data.rows.length === 0 && <p className="text-sm text-[var(--text-4)]">No benefits defined yet.</p>}
      </div>
    </div>
  );
}

function MovementTab({ scope, onOpen }: { scope: string; onOpen: (id: string) => void }) {
  const movementFirm = useAllFirmsScope();
  const { data, loading, error, reload } = useAsync(() => retailerPrestigeRepo.movement(movementFirm, scope, undefined, 100), [movementFirm, scope]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed to load'} onRetry={reload} />;
  return (
    <div className="card p-4">
      <p className="mb-2 text-sm font-semibold">Recent Tier Changes</p>
      {data.rows.length === 0 && <p className="text-xs text-[var(--text-4)]">No tier changes recorded yet.</p>}
      {data.rows.map((h: any) => (
        <button key={h.id} onClick={() => onOpen(h.retailer_id)} className="flex w-full items-center justify-between border-b border-[var(--border)] py-1.5 text-left text-xs last:border-0 hover:bg-[var(--surface-2)]">
          <span className="text-[var(--accent-text)]">{h.retailer_ledger_name} <span className="text-[var(--text-4)]">· {h.firm}</span></span>
          <span>{h.from_tier_key || '—'} → <span className="font-medium">{h.to_tier_key}</span></span>
          <span className="text-[var(--text-4)]">{h.movement_type} · {new Date(h.changed_at).toLocaleDateString('en-IN')}</span>
        </button>
      ))}
    </div>
  );
}

function OverridesTab({ scope, onOpen }: { scope: string; onOpen: (id: string) => void }) {
  const { companies } = useApp();
  const { data, loading, error, reload } = useAsync(() => retailerPrestigeRepo.overrides(scope === '__combined__' ? (companies[0]?.key || scope) : scope), [scope, companies]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed to load'} onRetry={reload} />;
  return (
    <div className="card p-4">
      <p className="mb-2 text-sm font-semibold">Manual Overrides</p>
      <p className="mb-2 text-[11px] text-[var(--text-4)]">Create an override from a retailer's Prestige tab in Retailer 360. Every override requires a reason, an expiry date, and is fully audited.</p>
      {data.rows.length === 0 && <p className="text-xs text-[var(--text-4)]">No overrides on record.</p>}
      {data.rows.map((o) => (
        <button key={o.id} onClick={() => onOpen(o.retailer_id)} className="flex w-full items-center justify-between border-b border-[var(--border)] py-1.5 text-left text-xs last:border-0 hover:bg-[var(--surface-2)]">
          <span className="text-[var(--accent-text)]">{o.retailer_ledger_name} → <span className="font-medium">{o.override_tier_key}</span></span>
          <span className="text-[var(--text-4)]">{o.reason}</span>
          <span className={`chip text-[10px] ${o.status === 'active' ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300' : ''}`}>{o.status}</span>
        </button>
      ))}
    </div>
  );
}

export default function RetailerPrestigePage() {
  const [selectedScope, setSelectedScope] = useState('__combined__');
  const scope = useNamedFirmScope(selectedScope);
  const [tab, setTab] = useState<Tab>('Dashboard');
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Retailer Prestige</h1>
          <p className="text-sm text-[var(--text-4)]">Relationship tiers, scoring, movement and benefits — computed from real Tally sales, payment and engagement data. Never a manual label.</p>
          <p className="mt-1 text-xs text-[var(--text-4)]">This page is the rules/monitoring console for the tier badge shown next to every retailer's name across Retailer 360, Credit Control and the mobile app — click any retailer below to open their full profile. Nothing here is edited per-retailer; tiers recalculate from real data, and the only per-retailer action (a manual override) happens from that retailer's own Prestige tab.</p>
        </div>
        <ScopeSelect scope={scope} setScope={setSelectedScope} />
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--border)]">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'Dashboard' && <DashboardTab scope={scope} onOpen={setOpenId} />}
      {tab === 'Tier Directory' && <TierDirectoryTab scope={scope} onOpen={setOpenId} />}
      {tab === 'Tier Rules' && <TierRulesTab scope={scope} />}
      {tab === 'Score Formula' && <ScoreFormulaTab scope={scope} />}
      {tab === 'Benefits' && <BenefitsTab scope={selectedScope} onOpenTierRules={() => setTab('Tier Rules')} />}
      {tab === 'Movement' && <MovementTab scope={scope} onOpen={setOpenId} />}
      {tab === 'Overrides' && <OverridesTab scope={scope} onOpen={setOpenId} />}
      {openId && <RetailerProfileDrawer id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
