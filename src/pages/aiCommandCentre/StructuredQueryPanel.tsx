import React, { useEffect, useState } from 'react';
import { useApp } from '../../app/store';
import { useFirm, useFirmOptions } from '../../app/firmScope';
import { useAsync } from '../../app/useAsync';
import { aiCommandCentreRepo, type QueryPlan, type PlanPreviewResult, type QueryHistoryEntry } from '../../data/repositories/aiCommandCentreRepo';
import { inr } from '../../utils/format';
import { Loading } from '../../components/common/States';

const SORT_LABEL: Record<string, string> = { amount_desc: 'Descending', amount_asc: 'Ascending', name_asc: 'Name (A-Z)' };

function fmtDate(ymd?: string) {
  if (!ymd || ymd.length < 8) return '';
  return `${ymd.slice(6, 8)}-${ymd.slice(4, 6)}-${ymd.slice(0, 4)}`;
}
const inputDate = (ymd?: string) => ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : '';const planDate = (value: string) => value ? value.split('-').join('') : '';

export default function StructuredQueryPanel() {
  const { range, companies } = useApp();
  const firmChoices = useFirmOptions('All firms (combined)');
  const scopeFirm = useFirm();
  const singleFirm = scopeFirm !== '__combined__' ? scopeFirm : (companies[0]?.key || '');
  const { data: registries } = useAsync(() => aiCommandCentreRepo.planRegistries(singleFirm), [singleFirm]);

  const [question, setQuestion] = useState('');
  const [plan, setPlan] = useState<QueryPlan | null>(null);
  const [interpreting, setInterpreting] = useState(false);
  const [interpretError, setInterpretError] = useState<string | null>(null);

  const [preview, setPreview] = useState<PlanPreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [showHistory, setShowHistory] = useState(false);
  const { data: history, reload: reloadHistory } = useAsync(() => aiCommandCentreRepo.history(30, singleFirm), [showHistory, singleFirm]);

  const interpret = async (q: string) => {
    if (!q.trim()) return;
    setInterpreting(true); setInterpretError(null); setPreview(null); setPreviewError(null);
    try {
      const p = await aiCommandCentreRepo.interpret(q, scopeFirm, range ? { from: range.from, to: range.to } : null);
      setPlan(p);
    } catch (e: any) { setInterpretError(e.message || 'Could not interpret that question'); }
    finally { setInterpreting(false); }
  };

  const runPreview = async () => {
    if (!plan) return;
    setPreviewing(true); setPreviewError(null);
    try { setPreview(await aiCommandCentreRepo.planPreview(plan)); }
    catch (e: any) { setPreviewError(e.message || 'Could not preview this query'); }
    finally { setPreviewing(false); }
  };

  const exportExcel = async () => {
    if (!plan) return;
    setExporting(true); setExportError(null);
    try {
      const { blob, filename } = await aiCommandCentreRepo.planReport(plan, plan);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
      reloadHistory();
    } catch (e: any) { setExportError(e.message || 'Could not generate that report'); }
    finally { setExporting(false); }
  };

  const rerun = async (entry: QueryHistoryEntry) => {
    setQuestion(entry.question);
    setPlan(entry.final_plan);
    setPreview(null); setPreviewError(null);
    setPreviewing(true);
    try { setPreview(await aiCommandCentreRepo.rerunHistory(entry.id)); }
    catch (e: any) { setPreviewError(e.message || 'Could not rerun this query'); }
    finally { setPreviewing(false); }
  };

  const updatePlan = (patch: Partial<QueryPlan>) => { setPlan((p) => (p ? { ...p, ...patch } : p)); setPreview(null); };

  return (
    <div className="card space-y-3 p-4">
      <div>
        <div className="text-sm font-semibold">Structured Report Builder</div>
        <p className="text-xs text-[var(--text-4)]">Type a question in your own words. It's converted into a typed, editable plan you review BEFORE anything runs — never a black box, never a guessed answer for an ambiguous request.</p>
      </div>
      <div className="flex gap-2">
        <input className="input flex-1" placeholder='e.g. "highest sales in Jaipur district retailer wise with products sold"' value={question}
          onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') interpret(question); }} />
        <button className="btn-primary text-sm" disabled={interpreting || !question.trim()} onClick={() => interpret(question)}>{interpreting ? 'Interpreting…' : 'Interpret'}</button>
      </div>
      {interpreting && <Loading label="Interpreting your question into a report plan…" />}
      {interpretError && <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{interpretError}</div>}

      {plan && (
        <div className="enter space-y-2 rounded-lg border border-[var(--border)] p-3">
          <div className="text-xs font-semibold text-[var(--text-3)]">Interpretation — review and edit before running</div>

          {plan.needsClarification && (
            <div className="rounded-lg border p-2 text-xs" style={{ borderColor: 'var(--warn-line)', background: 'var(--warn-bg)', color: 'var(--warn)' }}>
              <p className="font-semibold">This question is ambiguous — please clarify before running:</p>
              <ul className="mt-1 list-disc pl-4">
                {plan.ambiguousTerms.map((a, i) => <li key={i}><strong>&quot;{a.term}&quot;</strong> — {a.reason}</li>)}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[var(--text-4)]">Measure</span>
              <select className="input w-full text-xs" value={plan.measure.id} onChange={(e) => {
                const m = registries?.measures.find((x) => x.id === e.target.value);
                if (m) updatePlan({ measure: m });
              }}>
                {(registries?.measures || [plan.measure]).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-4)]">Group by</span>
              <select className="input w-full text-xs" value={plan.dimensions[0]?.id || ''} onChange={(e) => {
                const d = registries?.dimensions.find((x) => x.id === e.target.value);
                if (d) updatePlan({ dimensions: [d, ...plan.dimensions.slice(1)] });
              }}>
                {(registries?.dimensions || plan.dimensions).map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-4)]">Firm</span>
              <select className="input w-full text-xs" value={plan.firm} onChange={(e) => updatePlan({ firm: e.target.value })}>
                {firmChoices.map((company) => <option key={company.key} value={company.key}>{company.name}</option>)}
              </select>
            </label>            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between gap-2"><span className="text-[var(--text-4)]">Date range</span><button type="button" className="text-[11px] text-[var(--accent-text)] underline" onClick={() => updatePlan({ dateRange: null })}>All time</button></div>
              <div className="grid grid-cols-2 gap-2"><input aria-label="From date" type="date" className="input w-full text-xs" value={inputDate(plan.dateRange?.from)} onChange={(e) => updatePlan({ dateRange: e.target.value ? { from: planDate(e.target.value), to: plan.dateRange?.to || planDate(e.target.value) } : null })}/><input aria-label="To date" type="date" className="input w-full text-xs" value={inputDate(plan.dateRange?.to)} onChange={(e) => updatePlan({ dateRange: e.target.value ? { from: plan.dateRange?.from || planDate(e.target.value), to: planDate(e.target.value) } : null })}/></div>
            </div>
            <label className="space-y-1">
              <span className="text-[var(--text-4)]">Sort</span>
              <select className="input w-full text-xs" value={plan.sort} onChange={(e) => updatePlan({ sort: e.target.value as QueryPlan['sort'] })}>
                {Object.entries(SORT_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-4)]">Row limit</span>
              <input type="number" min={1} className="input w-full text-xs" value={plan.limit || ''} placeholder="All matching rows"
                onChange={(e) => updatePlan({ limit: e.target.value ? Number(e.target.value) : null })} />
            </label>
          </div>

          <div className="grid gap-2 text-xs sm:grid-cols-[1fr_140px_auto]">
            <input className="input w-full text-xs" aria-label="Geography" placeholder="Optional city or district" value={plan.geography?.raw || ''} onChange={(e) => updatePlan({ geography: e.target.value.trim() ? { raw: e.target.value, level: plan.geography?.level || 'city' } : null })}/>
            <select className="input w-full text-xs" aria-label="Geography level" disabled={!plan.geography} value={plan.geography?.level || 'city'} onChange={(e) => plan.geography && updatePlan({ geography: { ...plan.geography, level: e.target.value as 'city' | 'district' } })}><option value="city">City</option><option value="district">District</option></select>
            {plan.geography && <button type="button" className="btn-ghost text-xs" onClick={() => updatePlan({ geography: null })}>Clear area</button>}
          </div>
          {plan.filters.length > 0 && (
            <div className="text-xs text-[var(--text-3)]">Filters: {plan.filters.map((f, i) => (
              <span key={i} className="chip ml-1 bg-[var(--surface-3)] text-[11px]">{f.label || f.field}: {f.values.join(', ')}</span>
            ))}</div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button className="btn-outline text-xs" disabled={previewing || plan.needsClarification} title={plan.needsClarification ? 'Resolve the ambiguity above first' : undefined} onClick={runPreview}>
              {previewing ? 'Loading preview…' : 'Preview'}
            </button>
            <button className="btn-outline text-xs" disabled={exporting || plan.needsClarification} title={plan.needsClarification ? 'Resolve the ambiguity above first' : undefined} onClick={exportExcel}>
              {exporting ? 'Building…' : '⬇ Generate Excel'}
            </button>
          </div>
          {previewing && <Loading label="Running your report plan against your real data…" />}
          {previewError && <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{previewError}</div>}
          {exportError && <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{exportError}</div>}

          {preview && preview.ok && (
            <div className="enter space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-3)] p-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                <span>Source: {preview.dataSource}</span><span>·</span><span>{preview.freshness}</span>
                {preview.scopeNarrowed && <span className="chip bg-[var(--info-bg)] text-[var(--info)]">Scoped to your own visible data</span>}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span>Rows matching: <strong>{preview.rowCount?.toLocaleString('en-IN')}</strong></span>
                <span>Total: <strong>{inr(preview.total || 0)}</strong></span>
                {preview.truncated && <span className="text-[var(--warn)]">Showing top {preview.previewRows?.length} — the full export can include more (subject to the row limit above)</span>}
              </div>
              <div className="overflow-x-auto rounded border border-[var(--border)]">
                <table className="w-full text-xs">
                  <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-3)] text-left uppercase tracking-wide text-[var(--text-3)]">
                    <th className="px-2 py-1">{plan.dimensions[0]?.label || 'Name'}</th><th className="px-2 py-1 text-right">Amount</th><th className="px-2 py-1 text-right">Qty</th>
                  </tr></thead>
                  <tbody>{(preview.previewRows || []).map((r, i) => (
                    <tr key={i} className="enter row-live border-b border-[var(--border)] last:border-0" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
                      <td className="px-2 py-1">{r.name}</td><td className="px-2 py-1 text-right tabular-nums">{inr(r.amount)}</td><td className="px-2 py-1 text-right tabular-nums">{r.qty ?? '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              {!!preview.previewRows?.length === false && <p className="py-3 text-center text-[var(--text-4)]">No matching data for this plan.</p>}
            </div>
          )}
          {preview && preview.ok === false && (
            <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">
              {preview.denied ? '🔒 ' : ''}{preview.error}
            </div>
          )}
        </div>
      )}

      <div className="pt-1">
        <button className="text-xs text-[var(--text-4)] underline hover:text-[var(--text-2)]" onClick={() => setShowHistory((s) => !s)}>
          {showHistory ? 'Hide' : 'Show'} report history
        </button>
        {showHistory && (
          <div className="mt-2 space-y-1.5">
            {(history?.rows || []).length === 0 && <p className="text-xs text-[var(--text-4)]">No reports generated yet.</p>}
            {(history?.rows || []).map((h, i) => (
              <div key={h.id} className="enter flex items-center justify-between gap-2 rounded border border-[var(--border)] p-2 text-xs" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{h.question}</div>
                  <div className="text-[11px] text-[var(--text-4)]">{h.firm === '__combined__' ? 'All Firms' : h.firm} · {new Date(h.created_at).toLocaleString('en-IN')} · <span style={{ color: h.status === 'success' ? 'var(--ok)' : h.status === 'denied' ? 'var(--bad)' : 'var(--text-4)' }}>{h.status}</span>{h.row_count != null ? ` · ${h.row_count} rows` : ''}</div>
                </div>
                <button className="btn-ghost shrink-0 text-[11px]" onClick={() => rerun(h)}>Rerun ↻</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
