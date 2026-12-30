import React, { useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { inr } from '../retailer360/Retailer360Page';


const fyNow = () => { const d = new Date(); return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; };
async function authed(url: string, init: RequestInit = {}) {
  const token = getToken();
  return fetch(url, { ...init, headers: { ...(init.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
}
const metricLabel = (m: string) => (m === 'total_sales' ? 'Total sales' : m === 'avatar_sales' ? 'Avatar sales' : 'Collection');

interface PlanRow { key: string; month: string; firmLabel: string; wrote: string; salesman: string; metric: string; amount: number; oldAmount: number | null; action: 'new' | 'change' }
interface Preview { counts: { new: number; change: number; same: number }; plan: PlanRow[]; unmatched: string[]; skipped: string[] }

export function ExcelTargetButtons({ onImported }: { onImported: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [file64, setFile64] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const fy = fyNow();

  const download = async () => {
    setBusy(true); setErr(''); setDone('');
    try {
      const res = await authed(`/api/sales-targets/excel?fy=${fy}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(res.status === 503 ? 'The books are still loading after a restart. Try again in a minute.' : (j.error || `Export refused (${res.status})`)); }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `Targets month-wise FY ${fy}-${String(fy + 1).slice(2)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (e: any) { setErr(e?.message || 'Export failed'); } finally { setBusy(false); }
  };
  const send = async (body: object) => {
    const res = await authed('/api/sales-targets/excel/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json();
    if (!res.ok || j.ok === false) throw new Error(j.error || `Import refused (${res.status})`);
    return j;
  };
  const choose = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr(''); setDone('');
    try {
      const b64 = await new Promise<string>((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1] || '');
        r.onerror = () => no(new Error('Could not read the file'));
        r.readAsDataURL(f);
      });
      const j = await send({ fileBase64: b64, fy, apply: false });
      setFile64(b64); setPreview(j);
      setPicked(new Set((j.plan || []).filter((p: PlanRow) => p.action === 'new').map((p: PlanRow) => p.key)));
    } catch (e: any) { setErr(e?.message || 'Import failed'); } finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true); setErr('');
    try {
      const j = await send({ fileBase64: file64, fy, apply: true, keys: [...picked] });
      setDone(`Saved: ${j.made} new, ${j.changed} changed${j.errors?.length ? `; ${j.errors.length} not saved (${j.errors.slice(0, 2).join('; ')})` : ''}.`);
      setPreview(null); onImported();
    } catch (e: any) { setErr(e?.message || 'Import failed'); } finally { setBusy(false); }
  };
  const toggle = (key: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });

  return (
    <>
      <button className="btn-outline text-sm" disabled={busy} onClick={download} title="Every month: last year, target and this year per salesman">{busy && !preview ? 'Working…' : 'Excel ⬇'}</button>
      <label className="btn-outline cursor-pointer text-sm" title="Your month-wise sheet: figures for months not yet over become targets">
        Import Excel
        <input type="file" accept=".xlsx" className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {(err || done) && <span className={`self-center text-xs ${err ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{err || done}</span>}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-3" onClick={() => setPreview(null)}>
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Check the targets from the Excel</h3>
                <p className="text-xs text-[var(--text-4)]">
                  {preview.counts.new} new · {preview.counts.change} would replace a target already set (yellow, unticked: tick to replace) · {preview.counts.same} already the same. Amounts in the sheet are read as Rs thousands.
                </p>
              </div>
              <button className="btn-ghost text-xs" onClick={() => setPreview(null)}>Close ✕</button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto rounded border border-[var(--border)]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[var(--surface-2)]">
                  <tr className="text-left uppercase tracking-wide text-[var(--text-3)]">
                    <th className="px-2 py-1.5"><input type="checkbox" aria-label="Tick all" checked={picked.size > 0 && picked.size === preview.plan.length} onChange={(e) => setPicked(new Set(e.target.checked ? preview.plan.map((p) => p.key) : []))} /></th>
                    <th className="px-2 py-1.5">Month</th><th className="px-2 py-1.5">Firm</th><th className="px-2 py-1.5">In the sheet</th>
                    <th className="px-2 py-1.5">Salesman</th><th className="px-2 py-1.5">Target</th>
                    <th className="px-2 py-1.5 text-right">Now</th><th className="px-2 py-1.5 text-right">From the sheet</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.plan.map((p) => (
                    <tr key={p.key} className={`border-t border-[var(--border)] ${p.action === 'change' ? 'bg-amber-50 dark:bg-amber-950/20' : ''}`}>
                      <td className="px-2 py-1"><input type="checkbox" checked={picked.has(p.key)} onChange={(e) => toggle(p.key, e.target.checked)} /></td>
                      <td className="px-2 py-1">{p.month}</td>
                      <td className="px-2 py-1">{p.firmLabel}</td>
                      <td className="px-2 py-1 text-[var(--text-3)]">{p.wrote}</td>
                      <td className="px-2 py-1 font-medium">{p.salesman}</td>
                      <td className="px-2 py-1">{metricLabel(p.metric)}</td>
                      <td className="px-2 py-1 text-right tabular-nums text-[var(--text-3)]">{p.oldAmount != null ? inr(p.oldAmount) : '—'}</td>
                      <td className="px-2 py-1 text-right font-medium tabular-nums">{inr(p.amount)}</td>
                    </tr>
                  ))}
                  {!preview.plan.length && <tr><td colSpan={8} className="px-2 py-4 text-center text-[var(--text-4)]">Nothing new in this file.</td></tr>}
                </tbody>
              </table>
            </div>
            {preview.unmatched.length > 0 && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                Not a salesman in that company's books, so skipped: {preview.unmatched.slice(0, 12).join(', ')}{preview.unmatched.length > 12 ? ` and ${preview.unmatched.length - 12} more` : ''}.
              </p>
            )}
            {preview.skipped.length > 0 && <p className="mt-1 text-[11px] text-[var(--text-4)]">Months already over are not read as targets unless the sheet has a TARGET column.</p>}
            <div className="mt-3 flex justify-end gap-2">
              <button className="btn-outline text-xs" onClick={() => setPreview(null)}>Cancel</button>
              <button className="btn-primary text-xs" disabled={busy || picked.size === 0} onClick={apply}>{busy ? 'Saving…' : `Save ${picked.size} target${picked.size === 1 ? '' : 's'}`}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
