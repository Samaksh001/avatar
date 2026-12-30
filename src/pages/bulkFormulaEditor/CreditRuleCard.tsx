import React, { useEffect, useMemo, useState } from 'react';
import { retailerRepo, type ScoreWeights } from '../../data/repositories/retailerRepo';
import { useAuth } from '../../app/useAuth';
import { COMBINED, useCombinedEligible } from '../../app/firmScope';
import { can } from '../../lib/permissions';

const MIN_MONTHS = 0.5;
const MAX_MONTHS = 24;
const DEFAULT_MONTHS = 4;
const inr = (n?: number | null) => (n == null ? 'No limit' : `₹${Math.round(n).toLocaleString('en-IN')}`);

interface PreviewRow { ledgerName: string; firm: string; before: number | null; after: number | null; change: number; manual: boolean; manualLimit: number | null }

export function CreditRuleCard({ firm, companies }: { firm: string; companies: { key: string; name: string }[] }) {
  const { permissions, user } = useAuth();
  const combinedEligible = useCombinedEligible();
  const canSave = can(permissions, 'manageCreditControl') || user?.role === 'Admin';
  const [weights, setWeights] = useState<ScoreWeights | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [months, setMonths] = useState('');
  const [previewFirm, setPreviewFirm] = useState(firm);
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [previewFor, setPreviewFor] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [show, setShow] = useState(30);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const loadWeights = () => {
    setLoadErr(null);
    retailerRepo.getScoreWeights()
      .then((r) => { setWeights(r.weights); setMonths(String(r.weights.creditLimitMonths ?? DEFAULT_MONTHS)); })
      .catch((e) => setLoadErr(e?.status === 403 || e?.status === 401 ?'Only people who manage credit can see and change the credit rule.' : `Could not load the rule: ${e?.message || e}`));
  };
  useEffect(loadWeights, []);
  useEffect(() => { setPreviewFirm(firm); }, [firm]);

  const current = Number(weights?.creditLimitMonths ?? DEFAULT_MONTHS);
  const n = Number(months);
  const valid = months.trim() !== '' && Number.isFinite(n) && n >= MIN_MONTHS && n <= MAX_MONTHS;
  const changed = valid && n !== current;
  const stale = rows != null && previewFor !== n;

  const runPreview = async () => {
    if (!valid) return;
    setPreviewing(true); setMsg(null);
    try {
      const single = previewFirm && previewFirm !== COMBINED;
      const [pre, list] = await Promise.all([
        retailerRepo.previewScoreWeights(previewFirm || firm, { creditLimitMonths: n }, 100000),
        single ? retailerRepo.list({ firm: previewFirm, limit: 5000 }).catch(() => null) : Promise.resolve(null),
      ]);
      if (!pre.ok) { setMsg({ tone: 'bad', text: (pre as any).error || 'Could not preview.' }); return; }
      const manual = new Map<string, number | null>();
      for (const r of list?.rows || []) if (r.creditLimitManual) manual.set(`${r.firm}::${r.ledgerName}`, r.creditLimit ?? null);
      const out: PreviewRow[] = pre.rows.map((r) => {
        const key = `${r.firm}::${r.ledgerName}`;
        return {
          ledgerName: r.ledgerName, firm: r.firm, before: r.creditLimitBefore, after: r.creditLimitAfter,
          change: (r.creditLimitAfter ?? 0) - (r.creditLimitBefore ?? 0),
          manual: manual.has(key), manualLimit: manual.get(key) ?? null,
        };
      });
      out.sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.ledgerName.localeCompare(b.ledgerName));
      setRows(out); setPreviewFor(n); setShow(30);
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || 'Could not preview.' }); }
    finally { setPreviewing(false); }
  };

  const sum = useMemo(() => {
    if (!rows) return null;
    let up = 0, down = 0, same = 0, before = 0, after = 0, manual = 0;
    for (const r of rows) {
      if (r.manual) { manual++; continue; }
      if (r.change > 0) up++; else if (r.change < 0) down++; else same++;
      before += r.before ?? 0; after += r.after ?? 0;
    }
    return { up, down, same, before, after, manual };
  }, [rows]);

  const save = async () => {
    if (!changed || !reason.trim()) return;
    const moved = sum ? sum.up + sum.down : 0;
    if (!window.confirm(`Change the credit rule from ${current} to ${n} months of usual buying?\n\n${moved} shop limit(s) in the preview change. Limits set by hand stay as they are.\n\nThe change is saved in the formula history and can be rolled back.`)) return;
    setSaving(true); setMsg(null);
    try {
      const res = await retailerRepo.setScoreWeights({ creditLimitMonths: n, note: reason.trim() });
      if (!res.ok) { setMsg({ tone: 'bad', text: (res as any).error || 'Not saved: the value was refused.' }); return; }
      setMsg({ tone: 'ok', text: `Saved. Credit limits now use ${n} months of usual buying.` });
      setReason(''); setRows(null); setPreviewFor(null);
      loadWeights();
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || 'Could not save.' }); }
    finally { setSaving(false); }
  };

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[var(--text)]">Credit limit rule</h2>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            Limit = <b>months</b> × the shop's average monthly buying (last 12 months, or since its first bill).
            Under ₹5,000 of sales: no limit. Rounded to the nearest ₹1,000. A limit set by hand on a shop stays.
          </p>
        </div>
        <a href="#advanced" className="text-xs text-[var(--accent-text)] hover:underline">Raw formulas (Advanced)</a>
      </div>

      {loadErr ? <div className="text-xs text-[var(--text-4)]">{loadErr}</div> : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="label">Months of usual buying</label>
              <input className="input mt-1 w-28" type="number" min={MIN_MONTHS} max={MAX_MONTHS} step={0.5} value={months}
                onChange={(e) => { setMonths(e.target.value); setMsg(null); }} disabled={!weights} />
              <div className="mt-0.5 text-[11px] text-[var(--text-4)]">Now {weights ? current : '…'} · allowed {MIN_MONTHS}–{MAX_MONTHS}</div>
            </div>
            <div>
              <label className="label">Preview shops of</label>
              <select className="input mt-1" value={previewFirm} onChange={(e) => { setPreviewFirm(e.target.value); setRows(null); }}>
                {companies.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                {combinedEligible && <option value={COMBINED}>All companies</option>}
              </select>
            </div>
            <button className="btn-outline text-xs" disabled={!valid || previewing || !weights} onClick={runPreview}>
              {previewing ? 'Working out…' : 'Preview old vs new limit'}
            </button>
          </div>
          {!valid && months.trim() !== '' && <div className="text-xs text-red-600 dark:text-red-400">Enter a number from {MIN_MONTHS} to {MAX_MONTHS}.</div>}

          {rows && sum && (
            <div className="space-y-2">
              {stale && <div className="rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">The months changed after this preview. Preview again before saving.</div>}
              <div className="flex flex-wrap gap-3 text-xs text-[var(--text-2)]">
                <span>With {previewFor} months: <b>{sum.up}</b> limits go up, <b>{sum.down}</b> go down, {sum.same} stay the same</span>
                <span>Total of formula limits {inr(sum.before)} → <b>{inr(sum.after)}</b></span>
                {sum.manual > 0 && <span>{sum.manual} set by hand (not changed)</span>}
              </div>
              <div className="overflow-x-auto rounded border border-[var(--border)]">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                    <th className="px-3 py-2">Shop</th><th className="px-2 py-2 text-right">Old limit</th><th className="px-2 py-2 text-right">New limit</th><th className="px-2 py-2 text-right">Change</th><th className="px-2 py-2" />
                  </tr></thead>
                  <tbody>{rows.slice(0, show).map((r) => (
                    <tr key={`${r.firm}::${r.ledgerName}`} className="border-b border-[var(--border)] last:border-0">
                      <td className="px-3 py-1.5">{r.ledgerName}<div className="text-[11px] text-[var(--text-4)]">{r.firm}</div></td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.before)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-semibold">{inr(r.after)}</td>
                      <td className={`px-2 py-1.5 text-right tabular-nums ${r.change > 0 ? 'text-emerald-600 dark:text-emerald-400' : r.change < 0 ? 'text-red-600 dark:text-red-400' : 'text-[var(--text-4)]'}`}>
                        {r.change === 0 ? '—' : `${r.change > 0 ? '+' : '−'}₹${Math.abs(r.change).toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-2 py-1.5 text-xs">
                        {r.manual && <span className="chip border border-[var(--border)] text-[var(--text-3)]" title="This shop's limit was set by hand, so the rule does not change it">Set by hand: stays {inr(r.manualLimit)}</span>}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
                {rows.length === 0 && <div className="p-4 text-center text-xs text-[var(--text-4)]">No shops in this company yet.</div>}
              </div>
              {rows.length > show && <button className="btn-outline text-xs" onClick={() => setShow((s) => s + 100)}>Show more ({rows.length - show} left)</button>}
              <div className="text-[11px] text-[var(--text-4)]">To set one shop's limit by hand, use "Change shops by hand" below with Formula system = Credit limit.</div>
            </div>
          )}

          {canSave ? (
            <div className="flex flex-wrap items-end gap-3 border-t border-[var(--border)] pt-3">
              <div className="min-w-[14rem] flex-1">
                <label className="label">Reason for the change (kept in the history)</label>
                <input className="input mt-1 w-full" placeholder="e.g. Festival season, give shops more room" value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <button className="btn-primary text-xs" disabled={!changed || !rows || stale || !reason.trim() || saving} onClick={save}
                title={!changed ? 'Change the months first' : !rows || stale ? 'Preview first' : !reason.trim() ? 'Write a reason' : ''}>
                {saving ? 'Saving…' : 'Save the new rule'}
              </button>
            </div>
          ) : <div className="text-xs text-[var(--text-4)]">You can preview. Saving the rule needs the "manage credit" permission.</div>}
          {msg && <div className={`text-xs ${msg.tone === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{msg.text}</div>}
        </>
      )}
    </div>
  );
}
