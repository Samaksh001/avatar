import { ownBrand } from '../../app/company';
import React, { useMemo, useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import type { PIRule } from '../../types/productIntelligence';


const FIELDS: { key: string; label: string }[] = [
  { key: 'name', label: 'product name' },
  { key: 'rootStockGroup', label: 'brand (top stock group)' },
  { key: 'parentStockGroup', label: 'parent stock group' },
  { key: 'stockGroup', label: 'stock group' },
  { key: 'category', label: 'stock category' },
  { key: 'salesmen', label: 'salesman' },
];
const OPERATORS: { key: string; label: string }[] = [
  { key: 'contains', label: 'contains' },
  { key: 'startsWith', label: 'starts with' },
  { key: 'equals', label: 'is exactly' },
  { key: 'regex', label: 'matches the pattern' },
];
const RESULTS: { key: string; label: string; hint: string; tone: React.CSSProperties }[] = [
  { key: 'Avatar', get label() { return ownBrand(); }, hint: 'our own brand', tone: { background: 'var(--accent-soft)', color: 'var(--accent-text)' } },
  { key: 'Wholesale', label: 'Wholesale', hint: 'other companies’ brands we trade', tone: { background: 'var(--info-bg, #e7edf9)', color: 'var(--info, #3a63a6)' } },
  { key: 'Unknown', label: 'Unknown', hint: 'leave for a person to decide', tone: { background: 'var(--surface-3)', color: 'var(--text-3)' } },
];
const fieldLabel = (k: string) => FIELDS.find((f) => f.key === k)?.label || k;
const opLabel = (k: string) => OPERATORS.find((o) => o.key === k)?.label || k;
const resultOf = (k: string) => RESULTS.find((r) => r.key === k) || RESULTS[2];

type Outcome = { kind: 'preview'; count: number; examples: string[] } | { kind: 'applied'; applied: number } | { kind: 'error'; text: string };

export default function ClassificationRules() {
  const [tick, setTick] = useState(0);
  const { data, loading, error, reload } = useAsync(() => piRepo.rules(), [tick]);
  const rules = (data as PIRule[] | null) || [];
  const [form, setForm] = useState({ ruleName: '', field: 'name', operator: 'contains', value: '', result: 'Avatar', active: true });
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<Record<number, Outcome>>({});
  const [applyingAll, setApplyingAll] = useState(false);
  const [allMsg, setAllMsg] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);

  const sentence = (f: { field: string; operator: string; value: string; result: string }) => (
    <>If the <b>{fieldLabel(f.field)}</b> {opLabel(f.operator)} <code className="rounded bg-[var(--surface-3)] px-1.5 py-0.5 text-[13px]">{f.value || '…'}</code>, it is <span className="rounded px-1.5 py-0.5 text-[13px] font-semibold" style={resultOf(f.result).tone}>{resultOf(f.result).label}</span></>
  );

  const save = async () => {
    if (!form.value.trim()) return;
    setSaving(true);
    try {
      const name = form.ruleName.trim() || `${fieldLabel(form.field)} ${opLabel(form.operator)} ${form.value.trim()}`;
      await piRepo.createRule({ ...form, ruleName: name, value: form.value.trim() });
      setForm({ ruleName: '', field: 'name', operator: 'contains', value: '', result: form.result, active: true });
      setAdding(false); setTick((t) => t + 1);
    } catch (e: any) { alert(e.message); }
    finally { setSaving(false); }
  };
  const preview = async (id: number) => {
    setBusyId(id);
    try { const r = await piRepo.previewRule(id); setOutcome((o) => ({ ...o, [id]: r.ok ? { kind: 'preview', count: r.count, examples: r.examples } : { kind: 'error', text: 'Preview failed' } })); }
    catch (e: any) { setOutcome((o) => ({ ...o, [id]: { kind: 'error', text: e.message } })); }
    finally { setBusyId(null); }
  };
  const apply = async (id: number) => {
    setBusyId(id);
    try { const r = await piRepo.applyRule(id); setOutcome((o) => ({ ...o, [id]: r.ok ? { kind: 'applied', applied: r.applied } : { kind: 'error', text: 'Not applied' } })); }
    catch (e: any) { setOutcome((o) => ({ ...o, [id]: { kind: 'error', text: e.message } })); }
    finally { setBusyId(null); }
  };
  const applyAll = async () => {
    setApplyingAll(true); setAllMsg(null);
    try { const r = await piRepo.applyAllRules(); setAllMsg(`Done: ${r.rulesRun} rules run, ${r.totalApplied} products classified.`); setTick((t) => t + 1); }
    catch (e: any) { setAllMsg(`Error: ${e.message}`); }
    finally { setApplyingAll(false); }
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rules.filter((r) => `${r.rule_name} ${r.value} ${r.field} ${r.result}`.toLowerCase().includes(t)) : rules;
  }, [rules, q]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text)]">How products are classified</h2>
          <p className="max-w-2xl text-sm text-[var(--text-3)]">Each rule is one sentence. When a product matches, it is marked {ownBrand()} (our brand), Wholesale (other companies' brands) or Unknown. Check a rule with <b>Preview</b> before you <b>Apply</b> it.</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="flex gap-2">
            <button className="btn-outline text-sm" onClick={() => setAdding((v) => !v)}>{adding ? 'Cancel' : '+ New rule'}</button>
            <button className="btn-primary text-sm" onClick={() => void applyAll()} disabled={applyingAll || !rules.length}>{applyingAll ? 'Applying…' : 'Apply all rules'}</button>
          </div>
          {allMsg && <p className={`text-xs ${allMsg.startsWith('Error') ? 'text-red-600' : 'text-[var(--ok)]'}`}>{allMsg}</p>}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {RESULTS.map((r) => (
          <div key={r.key} className="card p-3">
            <div className="flex items-center justify-between"><span className="rounded px-2 py-0.5 text-sm font-semibold" style={r.tone}>{r.label}</span><span className="text-2xl font-semibold tabular-nums">{rules.filter((x) => x.result === r.key).length}</span></div>
            <div className="mt-1 text-xs text-[var(--text-4)]">rules · {r.hint}</div>
          </div>
        ))}
      </div>

      {adding && (
        <div className="card space-y-3 p-4">
          <div className="text-sm font-semibold">New rule</div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>If the</span>
            <select className="input text-sm" value={form.field} onChange={(e) => setForm({ ...form, field: e.target.value })}>{FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select>
            <select className="input text-sm" value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value })}>{OPERATORS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
            <input className="input w-48 text-sm" placeholder="e.g. Avatar" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            <span>, it is</span>
            <select className="input text-sm" value={form.result} onChange={(e) => setForm({ ...form, result: e.target.value })}>{RESULTS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input className="input w-72 text-sm" placeholder="Name (optional)" value={form.ruleName} onChange={(e) => setForm({ ...form, ruleName: e.target.value })} />
            <button className="btn-primary text-sm" onClick={() => void save()} disabled={saving || !form.value.trim()}>{saving ? 'Saving…' : 'Add rule'}</button>
            <span className="text-xs text-[var(--text-4)]">After adding, press Preview on it to see which products it catches.</span>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <input className="input w-72 text-sm" placeholder="Find a rule (brand, word, result)…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-xs text-[var(--text-4)]">{shown.length} of {rules.length} rules</span>
      </div>

      {RESULTS.map((r) => {
        const list = shown.filter((x) => (x.result || 'Unknown') === r.key);
        if (!list.length) return null;
        return (
          <section key={r.key} className="space-y-2">
            <div className="flex items-center gap-2"><span className="rounded px-2 py-0.5 text-sm font-semibold" style={r.tone}>{r.label}</span><span className="text-xs text-[var(--text-4)]">{list.length} rule{list.length === 1 ? '' : 's'}</span></div>
            <div className="card divide-y divide-[var(--border-soft)]">
              {list.map((rule) => {
                const o = outcome[rule.id];
                return (
                  <div key={rule.id} className="p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm">{sentence({ field: rule.field, operator: rule.operator, value: rule.value, result: rule.result })}</div>
                        <div className="mt-0.5 text-xs text-[var(--text-4)]">{rule.rule_name}{!rule.active ? ' · switched off' : ''}</div>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <button className="btn-outline px-2.5 py-1 text-xs" disabled={busyId === rule.id} onClick={() => void preview(rule.id)}>{busyId === rule.id ? '…' : 'Preview'}</button>
                        <button className="btn-primary px-2.5 py-1 text-xs" disabled={busyId === rule.id} onClick={() => void apply(rule.id)}>Apply</button>
                      </div>
                    </div>
                    {o && (
                      <div className="mt-2 rounded px-2.5 py-1.5 text-sm" style={o.kind === 'error' ? { background: 'var(--bad-bg)', color: 'var(--bad)' } : { background: 'var(--surface-2)' }}>
                        {o.kind === 'preview' && <><b>{o.count} product{o.count === 1 ? '' : 's'}</b> match this rule{o.examples.length ? <>: <span className="text-[var(--text-3)]">{o.examples.slice(0, 8).join(' · ')}{o.count > 8 ? ' …' : ''}</span></> : null}</>}
                        {o.kind === 'applied' && <span className="text-[var(--ok)]">Applied: <b>{o.applied}</b> product{o.applied === 1 ? '' : 's'} marked {resultOf(rule.result).label}.</span>}
                        {o.kind === 'error' && o.text}
                        <button className="ml-2 text-xs underline" onClick={() => setOutcome((x) => { const n = { ...x }; delete n[rule.id]; return n; })}>hide</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {!rules.length && <div className="card p-8 text-center text-sm text-[var(--text-3)]">No rules yet. Press <b>+ New rule</b> to write the first one.</div>}
      {rules.length > 0 && !shown.length && <div className="text-sm text-[var(--text-4)]">No rule matches “{q}”.</div>}
    </div>
  );
}
