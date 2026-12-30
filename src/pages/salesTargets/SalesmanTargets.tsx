import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { taskCompany, taskCompanyChoices } from '../../utils/taskFirm';
import { salesTargetsRepo, salesmanChoices } from '../../data/repositories/salesTargetsRepo';
import { metricLabel, type SalesTargetRow, type TargetMetric } from '../../types/salesTargets';
import { fmtDate, inr } from '../retailer360/Retailer360Page';


const toYmd = (v: string) => v.replace(/-/g, '');
const toInput = (ymd: string) => (ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : '');
const ymdOf = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
function monthRange(offset: number) {
  const now = new Date();
  const a = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const b = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  return { from: ymdOf(a), to: ymdOf(b), label: a.toLocaleString('en-IN', { month: 'long', year: 'numeric' }) };
}
const BASE_METRICS: { metric: TargetMetric; label: string }[] = [
  { metric: 'total_sales', label: 'Total sales ₹' },
  { metric: 'avatar_sales', label: 'Avatar sales ₹' },
  { metric: 'collection', label: 'Collection ₹' },
];
const METRIC_ORDER = (m: string) => (m === 'total_sales' ? 0 : m === 'avatar_sales' ? 1 : m === 'collection' ? 3 : 2);
export const BAR: Record<string, string> = { Achieved: 'bg-emerald-500', 'On Track': 'bg-blue-500', Behind: 'bg-amber-500', 'At Risk': 'bg-red-500', Missed: 'bg-red-500' };
export const STATUS_TONE: Record<string, string> = {
  Achieved: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  'On Track': 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  Behind: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  'At Risk': 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  Missed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  'Not started': 'bg-[var(--surface-3)] text-[var(--text-3)]',
};
const RANK: Record<string, number> = { Missed: 0, 'At Risk': 1, Behind: 2, 'Not started': 3, 'On Track': 4, Achieved: 5 };

/** Which company the target is for: asked only when all companies are shown. */
export function useTargetFirm(topFirm: string, own?: string) {
  const { companies } = useApp();
  const [picked, setPicked] = useState('');
  const choices = own ? [] : taskCompanyChoices(topFirm, null, companies);
  const firm = own || taskCompany(topFirm, null, choices, picked);
  const picker = choices.length > 1 ? (
    <label className="block text-xs">Company
      <select className="input mt-1 block w-full" value={firm} onChange={(e) => setPicked(e.target.value)}>
        <option value="">Pick the company</option>
        {choices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
      </select>
    </label>
  ) : null;
  return { firm, picker };
}
export const firmName = (key: string, companies: { key: string; name?: string }[]) => companies.find((c) => c.key === key)?.name || key;

export function BulkTargetSheet({ firm: topFirm, existing, onClose, onSaved }: { firm: string; existing: SalesTargetRow[]; onClose: () => void; onSaved: () => void }) {
  const { firm, picker } = useTargetFirm(topFirm);
  const presets = [monthRange(0), monthRange(1)];
  const [from, setFrom] = useState(presets[0].from);
  const [to, setTo] = useState(presets[0].to);
  const [brand, setBrand] = useState('');
  const { data: salesmen } = useAsync(() => firm ? salesTargetsRepo.salesmen(firm) : Promise.resolve(null), [firm]);
  const { data: brands } = useAsync(() => firm ? salesTargetsRepo.brands(firm) : Promise.resolve(null), [firm]);
  const metrics = useMemo(() => [...BASE_METRICS.slice(0, 2), ...(brand ? [{ metric: `brand:${brand}` as TargetMetric, label: `${brand} sales ₹` }] : []), BASE_METRICS[2]], [brand]);
  const have = useMemo(() => {
    const m = new Map<string, SalesTargetRow>();
    for (const t of existing) if (t.firm === firm && t.scopeType === 'salesman' && t.periodStart === from && t.periodEnd === to) m.set(`${t.scopeValue}\u001f${t.metric}`, t);
    return m;
  }, [existing, firm, from, to]);
  const [cells, setCells] = useState<Record<string, string>>({});
  React.useEffect(() => { setCells({}); }, [firm]);
  const key = (s: string, m: string) => `${s}\u001f${m}`;
  const valueOf = (s: string, m: string) => cells[key(s, m)] ?? (have.get(key(s, m)) ? String(have.get(key(s, m))!.targetAmount) : '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const choices = salesmanChoices(salesmen);
  const [showOther, setShowOther] = useState(false);
  const peopleGroups = [...new Set(choices.people.map((p) => p.group as string))];
  const hasPeople = !!(salesmen?.people && peopleGroups.length);
  const names = hasPeople ? [...peopleGroups, ...(showOther ? choices.otherGroups : [])] : (salesmen?.rows || []);

  const save = async () => {
    setSaving(true); setMsg('');
    let made = 0; let changed = 0; const fails: string[] = [];
    try {
      for (const s of names) for (const { metric } of metrics) {
        const raw = cells[key(s, metric)];
        if (raw == null) continue;
        const amount = Number(String(raw).replace(/[,\s₹]/g, ''));
        const old = have.get(key(s, metric));
        if (!raw.trim() || !(amount > 0)) continue;
        if (old && Number(old.targetAmount) === amount) continue;
        const res = old
          ? await salesTargetsRepo.update(old.id, { targetAmount: amount })
          : await salesTargetsRepo.create({ firm, scopeType: 'salesman', scopeValue: s, metric, periodStart: from, periodEnd: to, targetAmount: amount });
        if (res.ok) { if (old) changed++; else made++; } else fails.push(`${s} · ${metricLabel(metric)}: ${res.error || 'not saved'}`);
      }
      setMsg(`${made} new, ${changed} changed${fails.length ? ` — ${fails.length} not saved: ${fails.slice(0, 3).join('; ')}` : ''}.`);
      if (!fails.length) { onSaved(); onClose(); } else onSaved();
    } catch (e: any) { setMsg(e?.message || 'Not saved. Try again.'); } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Set targets for every salesman</h3>
            <p className="text-xs text-[var(--text-4)]">Type the amounts in one go. Targets already set for this period are filled in — change a number to update it. Empty boxes are left alone.</p>
          </div>
          <button className="btn-ghost text-xs" onClick={onClose}>Close ✕</button>
        </div>
        {picker}
        <div className="my-2 flex flex-wrap items-end gap-2 text-xs">
          {presets.map((p) => (
            <button key={p.from} className={`chip cursor-pointer ${from === p.from && to === p.to ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}
              onClick={() => { setFrom(p.from); setTo(p.to); setCells({}); }}>{p.label}</button>
          ))}
          <label>From<input type="date" className="input ml-1" value={toInput(from)} onChange={(e) => { setFrom(toYmd(e.target.value)); setCells({}); }} /></label>
          <label>To<input type="date" className="input ml-1" value={toInput(to)} onChange={(e) => { setTo(toYmd(e.target.value)); setCells({}); }} /></label>
          <label className="ml-auto">Also a brand
            <select className="input ml-1" value={brand} onChange={(e) => setBrand(e.target.value)}>
              <option value="">None</option>
              {(brands?.rows || []).map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-auto rounded border border-[var(--border)]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[var(--surface-2)]"><tr className="text-left uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-2 py-1.5">Salesman</th>
              {metrics.map((m) => <th key={m.metric} className="px-2 py-1.5 text-right">{m.label}</th>)}
            </tr></thead>
            <tbody>
              {names.map((s) => (
                <tr key={s} className="border-t border-[var(--border)]">
                  <td className="px-2 py-1 font-medium">{choices.labelOf(s)}</td>
                  {metrics.map(({ metric }) => {
                    const set = have.has(key(s, metric));
                    return (
                      <td key={metric} className="px-1 py-1 text-right">
                        <input inputMode="numeric" className="input w-28 text-right tabular-nums" style={set && cells[key(s, metric)] == null ? { borderColor: 'var(--accent-border)' } : undefined}
                          value={valueOf(s, metric)} placeholder="—" onChange={(e) => setCells((c) => ({ ...c, [key(s, metric)]: e.target.value }))} />
                      </td>
                    );
                  })}
                </tr>
              ))}
              {!names.length && <tr><td colSpan={metrics.length + 1} className="px-2 py-4 text-center text-[var(--text-4)]">{firm ? 'Loading salesmen…' : 'Pick the company first.'}</td></tr>}
              {hasPeople && choices.otherGroups.length > 0 && (
                <tr className="border-t border-[var(--border)]">
                  <td colSpan={metrics.length + 1} className="px-2 py-1.5">
                    <button type="button" className="btn-ghost text-xs" onClick={() => setShowOther((v) => !v)}>
                      {showOther ? 'Hide' : 'Show'} {choices.otherGroups.length} other Tally group{choices.otherGroups.length === 1 ? '' : 's'} with no salesman login
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {msg && <div className="mt-2 text-xs text-[var(--text-2)]">{msg}</div>}
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--text-4)]">Outlined boxes are targets already set. Progress counts real Tally sales and receipts, as before.</span>
          <div className="flex gap-2">
            <button className="btn-outline text-xs" onClick={onClose}>Cancel</button>
            <button className="btn-primary text-xs" disabled={saving || !names.length} onClick={save}>{saving ? 'Saving…' : 'Save all'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export type TargetSort = 'behind' | 'name';
const todayYmd = () => ymdOf(new Date());
export const lowestPct = (items: SalesTargetRow[]) => items.reduce((m, t) => Math.min(m, Number(t.pct) || 0), Infinity);
export function sortTargets<T extends { to: string; name: string; pct: number; from: string }>(list: T[], sort: TargetSort): T[] {
  const today = todayYmd();
  return [...list].sort((a, b) => {
    if (sort === 'name') return b.from.localeCompare(a.from) || a.name.localeCompare(b.name);
    const endedA = a.to < today ? 1 : 0; const endedB = b.to < today ? 1 : 0;
    return endedA - endedB || a.pct - b.pct || a.name.localeCompare(b.name);
  });
}

export function groupBySalesman(rows: SalesTargetRow[], sort: TargetSort = 'behind') {
  const map = new Map<string, { salesman: string; firm: string; from: string; to: string; items: SalesTargetRow[] }>();
  for (const r of rows) {
    if (r.scopeType !== 'salesman') continue;
    const k = `${r.firm}\u001f${r.scopeValue}\u001f${r.periodStart}\u001f${r.periodEnd}`;
    const g = map.get(k) || { salesman: r.scopeValue, firm: r.firm, from: r.periodStart, to: r.periodEnd, items: [] };
    g.items.push(r); map.set(k, g);
  }
  const groups = [...map.values()].map((g) => ({ ...g, items: g.items.sort((a, b) => METRIC_ORDER(a.metric) - METRIC_ORDER(b.metric) || a.metric.localeCompare(b.metric)) }));
  return sortTargets(groups.map((g) => ({ ...g, name: g.salesman, pct: lowestPct(g.items) })), sort);
}

export function SalesmanCard({ group, firmLabel, canManage, onOpen, onEdit, onDelete, deleting }: {
  group: ReturnType<typeof groupBySalesman>[number]; firmLabel?: string; canManage: boolean;
  onOpen: (id: number) => void; onEdit: (t: SalesTargetRow) => void; onDelete: (id: number) => void; deleting: number | null;
}) {
  const worst = group.items.reduce((w, t) => (RANK[t.status] < RANK[w] ? t.status : w), 'Achieved' as string);
  const expected = group.items.find((t) => t.expectedPct != null)?.expectedPct;
  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[11px] text-[var(--text-4)]">{firmLabel ? `${firmLabel} · ` : ''}Salesman · {fmtDate(group.from)} – {fmtDate(group.to)}</div>
          <div className="text-base font-semibold">{group.salesman}</div>
        </div>
        <div className="text-right"><span className={`chip text-[11px] ${STATUS_TONE[worst] || ''}`}>{worst}</span>{expected != null && expected > 0 && expected < 100 && <div className="mt-0.5 text-[11px] text-[var(--text-4)]">{Math.round(expected)}% of the period gone</div>}</div>
      </div>
      {group.items.map((t) => (
        <div key={t.id} className="group cursor-pointer rounded-lg p-1.5 hover:bg-[var(--surface-2)]" onClick={() => onOpen(t.id)}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="font-medium">{metricLabel(t.metric)}</span>
            <span className="tabular-nums"><strong>{inr(t.actual)}</strong> <span className="text-[var(--text-4)]">of {inr(t.targetAmount)} · {t.pct}%</span></span>
          </div>
          <div className="relative h-2 w-full rounded-full bg-[var(--surface-3)]">
            <div className={`h-2 rounded-full ${BAR[t.status] || 'bg-[var(--text-4)]'}`} style={{ width: `${Math.min(100, Math.max(2, t.pct))}%` }} />
            {t.expectedPct != null && t.expectedPct > 0 && t.expectedPct < 100 && <div aria-hidden="true" className="absolute -top-0.5 h-3 w-0.5 rounded bg-[var(--text-2)]" style={{ left: `${t.expectedPct}%` }} />}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-4)]">
            <span>{t.status}{t.remaining > 0 ? ` · ${inr(t.remaining)} to go` : ''}{t.expectedByToday != null && t.expectedPct != null && t.expectedPct > 0 && t.expectedPct < 100 ? ` · ${t.actual >= t.expectedByToday ? 'ahead of pace' : `${inr(t.expectedByToday - t.actual)} behind pace`}` : ''}</span>
            {canManage && (
              <span className="hidden gap-2 group-hover:flex [@media(hover:none)]:flex" onClick={(e) => e.stopPropagation()}>
                <button className="btn-ghost px-1 py-0 text-[11px]" onClick={() => onEdit(t)}>Edit</button>
                <button className="btn-ghost px-1 py-0 text-[11px] text-red-600 dark:text-red-400" disabled={deleting === t.id} onClick={() => onDelete(t.id)}>{deleting === t.id ? '…' : 'Delete'}</button>
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
