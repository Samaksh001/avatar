import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { retailerRepo, BulkFormulaField, BulkFormulaOperation, BulkFormulaPreviewRow, BulkFormulaBatch, FormulaImportRow, FormulaHistoryRow, FormulaSnapshotRow } from '../../data/repositories/retailerRepo';
import { retailerPrestigeRepo } from '../../data/repositories/retailerPrestigeRepo';
import type { RetailerRow } from '../../types/retailer';
import { IconRefresh, IconAlert } from '../../components/ui/Icons';
import { CreditRuleCard } from './CreditRuleCard';
import { FormulaRawEditor } from '../formulas/FormulaRawEditor';


const FIELD_OPTIONS: { value: BulkFormulaField; label: string }[] = [
  { value: 'risk', label: 'Risk score' },
  { value: 'opportunity', label: 'Opportunity score' },
  { value: 'credit', label: 'Credit limit' },
  { value: 'prestige', label: 'Prestige score' },
];
const OPERATION_OPTIONS: { value: BulkFormulaOperation; label: string; needsAmount: boolean }[] = [
  { value: 'set', label: 'Set to fixed value', needsAmount: true },
  { value: 'increase_amount', label: 'Increase by amount', needsAmount: true },
  { value: 'decrease_amount', label: 'Decrease by amount', needsAmount: true },
  { value: 'increase_percent', label: 'Increase by %', needsAmount: true },
  { value: 'decrease_percent', label: 'Decrease by %', needsAmount: true },
  { value: 'clear', label: 'Clear override (return to calculated)', needsAmount: false },
];

function fieldValue(row: RetailerRow, field: BulkFormulaField, prestigeByRow: Map<string, number | null>): number | null {
  if (field === 'risk') return row.riskScore ?? null;
  if (field === 'opportunity') return row.opportunityScore ?? null;
  if (field === 'credit') return row.creditLimit ?? null;
  return prestigeByRow.get(row.id) ?? null;
}
function isOverridden(row: RetailerRow, field: BulkFormulaField): boolean {
  if (field === 'risk') return !!row.riskScoreManual;
  if (field === 'opportunity') return !!row.opportunityScoreManual;
  if (field === 'credit') return !!row.creditLimitManual;
  return false; 
}

export default function BulkFormulaEditorPage() {
  const { companies, firm: appFirm } = useApp();
  const [firm, setFirm] = useState(appFirm && appFirm !== '__combined__' ? appFirm : (companies[0]?.key || ''));
  const [rows, setRows] = useState<RetailerRow[]>([]);
  const [prestigeByRow, setPrestigeByRow] = useState<Map<string, number | null>>(new Map());
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('retailer') || '');
  const [salesman, setSalesman] = useState('');
  const [salesmen, setSalesmen] = useState<string[]>([]);
  const [field, setField] = useState<BulkFormulaField>('risk');
  const [overrideFilter, setOverrideFilter] = useState<'all' | 'overridden' | 'not-overridden'>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [operation, setOperation] = useState<BulkFormulaOperation>('set');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<BulkFormulaPreviewRow[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyResult, setApplyResult] = useState<string | null>(null);
  const [batches, setBatches] = useState<BulkFormulaBatch[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importValidation, setImportValidation] = useState<{ label: string; rows: FormulaImportRow[]; validCount: number; changeCount: number; errorCount: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [importApplying, setImportApplying] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLedger, setHistoryLedger] = useState('');
  const [historyDateFrom, setHistoryDateFrom] = useState('');
  const [historyDateTo, setHistoryDateTo] = useState('');
  const [historyRows, setHistoryRows] = useState<FormulaHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const loadHistory = () => {
    setHistoryLoading(true);
    retailerRepo.formulaHistory({
      firm: firm || undefined, field, ledgerName: historyLedger || undefined,
      dateFrom: historyDateFrom || undefined, dateTo: historyDateTo || undefined, limit: 200,
    }).then((r) => setHistoryRows(r.rows || [])).finally(() => setHistoryLoading(false));
  };
  const [snapshotRows, setSnapshotRows] = useState<FormulaSnapshotRow[]>([]);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [recalcMsg, setRecalcMsg] = useState<string | null>(null);
  const [asOfDate, setAsOfDate] = useState('');
  const [asOfResult, setAsOfResult] = useState<{ snapshot: FormulaSnapshotRow | null; legacyNote?: string } | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(() => window.location.hash === '#advanced');
  useEffect(() => { if (advancedOpen && window.location.hash === '#advanced') document.getElementById('advanced')?.scrollIntoView(); }, []); // eslint-disable-line
  const loadSnapshots = () => {
    setSnapshotLoading(true);
    retailerRepo.formulaSnapshots({
      firm: firm || undefined, field, ledgerName: historyLedger || undefined,
      dateFrom: historyDateFrom || undefined, dateTo: historyDateTo || undefined, limit: 200,
    }).then((r) => setSnapshotRows(r.rows || [])).finally(() => setSnapshotLoading(false));
  };
  const recalculateAndSnapshot = () => {
    setRecalculating(true); setRecalcMsg(null);
    retailerRepo.recalculateFormulas(firm || undefined, 'Manual recalculate from Bulk Formula Editor')
      .then((r) => { setRecalcMsg(r.ok ? `Recalculated and snapshotted ${r.retailerCount} retailer(s).` : `Failed: ${r.error}`); if (r.ok) { loadSnapshots(); loadHistory(); } })
      .catch((e) => setRecalcMsg(`Failed: ${String(e.message || e)}`))
      .finally(() => setRecalculating(false));
  };
  const lookupAsOf = () => {
    if (!historyLedger || !asOfDate) { setAsOfResult(null); return; }
    retailerRepo.formulaSnapshotAsOf({ firm, ledgerName: historyLedger, field, asOf: new Date(asOfDate).toISOString() })
      .then((r) => setAsOfResult({ snapshot: r.snapshot, legacyNote: r.legacyNote }));
  };

  const load = () => {
    if (!firm) return;
    setLoading(true);
    Promise.all([
      retailerRepo.list({ firm, search: search || undefined, salesman: salesman || undefined, limit: 500 }),
      retailerPrestigeRepo.assignments(firm).catch(() => ({ rows: [] as any[] })),
    ]).then(([listRes, prestigeRes]) => {
      setRows(listRes.rows);
      setSalesmen(listRes.salesmen || []);
      const map = new Map<string, number | null>();
      for (const a of prestigeRes.rows || []) map.set(a.retailer_id, a.score);
      setPrestigeByRow(map);
    }).finally(() => setLoading(false));
  };
  useEffect(load, [firm]); // eslint-disable-line
  const reload = () => load();

  // The list of earlier changes is only for logins that may see it; the others get no refused call.
  const permissions = useAuth((s) => s.permissions) as Record<string, boolean> | null;
  const maySeeBatches = !!permissions?.viewFormulaCalculationDetails || !!permissions?.manageCreditControl;
  const loadBatches = () => { if (maySeeBatches) retailerRepo.listBulkFormulaBatches(20, firm).then((r) => setBatches(r.batches || [])).catch(() => setBatches([])); };
  useEffect(loadBatches, [maySeeBatches]); // eslint-disable-line

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (overrideFilter === 'overridden' && !isOverridden(r, field)) return false;
      if (overrideFilter === 'not-overridden' && isOverridden(r, field)) return false;
      return true;
    });
  }, [rows, overrideFilter, field]);

  const toggleRow = (id: string) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectAllFiltered = () => {
    const allIds = filteredRows.map((r) => r.id);
    const allChecked = allIds.every((id) => selected.has(id));
    setSelected((prev) => { const n = new Set(prev); allIds.forEach((id) => (allChecked ? n.delete(id) : n.add(id))); return n; });
  };

  const opMeta = OPERATION_OPTIONS.find((o) => o.value === operation)!;

  const runPreview = () => {
    setPreview(null); setPreviewError(null); setApplyResult(null);
    const ids = Array.from(selected);
    if (ids.length === 0) { setPreviewError('Select at least one retailer.'); return; }
    retailerRepo.previewBulkFormula(ids, field, operation, opMeta.needsAmount ? Number(amount) : undefined)
      .then((r) => { if (r.ok) setPreview(r.preview || []); else setPreviewError(r.error || 'Preview failed.'); })
      .catch((e) => setPreviewError(String(e.message || e)));
  };

  const apply = () => {
    setApplying(true); setApplyResult(null);
    const ids = Array.from(selected);
    retailerRepo.applyBulkFormula(ids, field, operation, opMeta.needsAmount ? Number(amount) : undefined, reason || undefined)
      .then((r) => {
        if (r.ok) {
          setApplyResult(`Applied to ${r.count} retailer(s). Batch ${r.batchId} — use Rollback below if this needs undoing.`);
          setPreview(null); setSelected(new Set()); reload(); loadBatches();
        } else { setApplyResult(`Failed: ${r.error}`); }
      })
      .catch((e) => setApplyResult(`Failed: ${String(e.message || e)}`))
      .finally(() => setApplying(false));
  };

  const rollback = (batchId: string) => {
    retailerRepo.rollbackBulkFormulaBatch(batchId).then((r) => {
      setApplyResult(r.ok ? `Rolled back ${r.count} entr${r.count === 1 ? 'y' : 'ies'} from batch ${batchId}.` : `Rollback failed: ${r.error}`);
      reload(); loadBatches();
    });
  };

  const downloadExport = (format: 'csv' | 'xlsx') => retailerRepo.downloadFormulaExport(field, format, firm || undefined).catch((e) => setImportError(String(e.message || e)));
  const downloadTemplate = () => retailerRepo.downloadFormulaImportTemplate(field).catch((e) => setImportError(String(e.message || e)));

  const onFileChosen = (file: File | null) => {
    setImportValidation(null); setImportError(null); setImportResult(null);
    if (!file) return;
    setValidating(true);
    retailerRepo.validateFormulaImport(field, file)
      .then((r) => setImportValidation({ label: r.label, rows: r.rows, validCount: r.validCount, changeCount: r.changeCount, errorCount: r.errorCount }))
      .catch((e) => setImportError(String(e.message || e)))
      .finally(() => setValidating(false));
  };

  const applyImport = () => {
    if (!importValidation) return;
    setImportApplying(true); setImportResult(null);
    retailerRepo.applyFormulaImport(field, importValidation.rows.map((r) => ({ firm: r.firm, ledgerName: r.ledgerName, overrideValueRaw: r.overrideValueRaw, reason: r.reason })))
      .then((r) => {
        if (r.ok) {
          setImportResult(`Imported ${r.count} row(s). Batch ${r.batchId} — use Rollback below if this needs undoing.`);
          setImportValidation(null);
          if (fileInputRef.current) fileInputRef.current.value = '';
          reload(); loadBatches();
        } else { setImportResult(`Failed: ${r.error}`); }
      })
      .catch((e) => setImportResult(`Failed: ${String(e.message || e)}`))
      .finally(() => setImportApplying(false));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-[var(--text)]">Credit Limit Formula</h1>
        <p className="text-xs text-[var(--text-4)]">The rule · shops by hand · raw formulas under Advanced (Bulk Formula Editor)</p>
      </div>

      {permissions?.manageCreditControl && <CreditRuleCard firm={firm} companies={companies} />}

      <h2 className="pt-1 text-sm font-bold text-[var(--text)]">Change shops by hand</h2>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label">Firm</label>
          <select className="input mt-1" value={firm} onChange={(e) => setFirm(e.target.value)}>
            {companies.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Salesman</label>
          <select className="input mt-1" value={salesman} onChange={(e) => setSalesman(e.target.value)}>
            <option value="">All</option>
            {salesmen.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[10rem]">
          <label className="label">Search</label>
          <input className="input mt-1 w-full" placeholder="Name, mobile, GSTIN…" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && reload()} />
        </div>
        <div>
          <label className="label">Formula system</label>
          <select className="input mt-1" value={field} onChange={(e) => { setField(e.target.value as BulkFormulaField); setPreview(null); }}>
            {FIELD_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Override state</label>
          <select className="input mt-1" value={overrideFilter} onChange={(e) => setOverrideFilter(e.target.value as any)}>
            <option value="all">All</option>
            <option value="overridden">Overridden only</option>
            <option value="not-overridden">Not overridden</option>
          </select>
        </div>
        <button className="btn-outline text-sm" onClick={reload}><IconRefresh width={14} height={14} /> Refresh</button>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] p-3">
          <div className="text-sm text-[var(--text-3)]">{loading ? 'Loading…' : `${filteredRows.length} retailer(s) · ${selected.size} selected`}</div>
          <button className="btn-ghost text-xs" onClick={selectAllFiltered}>Select/clear all filtered</button>
        </div>
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-[var(--surface)] text-xs text-[var(--text-4)]">
              <tr>
                <th className="w-8 p-2"></th>
                <th className="p-2 text-left">Retailer</th>
                <th className="p-2 text-left">Salesman</th>
                <th className="p-2 text-right">Risk</th>
                <th className="p-2 text-right">Opportunity</th>
                <th className="p-2 text-right">Credit limit</th>
                <th className="p-2 text-right">Prestige</th>
                <th className="p-2 text-center">Overridden ({FIELD_OPTIONS.find((f) => f.value === field)?.label})</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => (
                <tr key={r.id} className={`border-t border-[var(--border)] ${selected.has(r.id) ? 'bg-[var(--accent-soft)]' : ''}`}>
                  <td className="p-2"><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleRow(r.id)} /></td>
                  <td className="p-2">{r.ledgerName}</td>
                  <td className="p-2 text-[var(--text-3)]">{r.salesman}</td>
                  <td className="p-2 text-right">{r.riskScore}{r.riskScoreManual ? ' *' : ''}</td>
                  <td className="p-2 text-right">{r.opportunityScore}{r.opportunityScoreManual ? ' *' : ''}</td>
                  <td className="p-2 text-right">{r.creditLimit ?? '—'}{r.creditLimitManual ? ' *' : ''}</td>
                  <td className="p-2 text-right">{prestigeByRow.get(r.id) ?? '—'}</td>
                  <td className="p-2 text-center">{isOverridden(r, field) ? 'Yes' : 'No'}</td>
                </tr>
              ))}
              {filteredRows.length === 0 && !loading && <tr><td colSpan={8} className="p-6 text-center text-[var(--text-4)]">No retailers match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold">Bulk action</h2>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Action</label>
            <select className="input mt-1" value={operation} onChange={(e) => { setOperation(e.target.value as BulkFormulaOperation); setPreview(null); }}>
              {OPERATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {opMeta.needsAmount && (
            <div>
              <label className="label">{operation.includes('percent') ? 'Percent' : 'Value'}</label>
              <input className="input mt-1 w-32" type="number" value={amount} onChange={(e) => { setAmount(e.target.value); setPreview(null); }} />
            </div>
          )}
          <div className="flex-1 min-w-[12rem]">
            <label className="label">Reason (optional, saved as the override note)</label>
            <input className="input mt-1 w-full" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <button className="btn-outline text-sm" onClick={runPreview} disabled={selected.size === 0}>Preview</button>
        </div>
        {previewError && <p className="flex items-center gap-1 text-sm text-red-500"><IconAlert width={14} height={14} /> {previewError}</p>}
        {preview && (
          <div>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border)]">
              <table className="w-full text-sm">
                <thead className="bg-[var(--surface)] text-xs text-[var(--text-4)]"><tr><th className="p-2 text-left">Retailer</th><th className="p-2 text-right">Current</th><th className="p-2 text-right">New</th></tr></thead>
                <tbody>
                  {preview.map((p, i) => (
                    <tr key={i} className="border-t border-[var(--border)]">
                      <td className="p-2">{p.ledgerName}</td>
                      <td className="p-2 text-right">{p.current ?? '—'}</td>
                      <td className="p-2 text-right font-semibold">{p.next ?? '(cleared)'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button className="btn-primary text-sm" onClick={apply} disabled={applying}>{applying ? 'Applying…' : `Apply to ${preview.length} retailer(s)`}</button>
            </div>
          </div>
        )}
        {applyResult && <p className="text-sm text-[var(--text-2)]">{applyResult}</p>}
      </div>

      <div className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold">Import / Export — {FIELD_OPTIONS.find((f) => f.value === field)?.label}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-outline text-sm" onClick={() => downloadExport('csv')}>Download CSV</button>
          <button className="btn-outline text-sm" onClick={() => downloadExport('xlsx')}>Download Excel</button>
          <button className="btn-outline text-sm" onClick={downloadTemplate}>Download template</button>
          <span className="mx-1 text-[var(--text-4)]">|</span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx"
            className="text-sm"
            onChange={(e) => onFileChosen(e.target.files?.[0] || null)}
          />
          {validating && <span className="text-xs text-[var(--text-4)]">Validating…</span>}
        </div>
        {importError && <p className="flex items-center gap-1 text-sm text-red-500"><IconAlert width={14} height={14} /> {importError}</p>}
        {importValidation && (
          <div>
            <div className="mb-2 text-sm">
              <span className="font-medium">{importValidation.changeCount}</span> to change, {importValidation.validCount - importValidation.changeCount} the same as now, <span className={importValidation.errorCount > 0 ? 'font-medium text-red-500' : ''}>{importValidation.errorCount}</span> with errors — {importValidation.errorCount > 0 ? 'fix the file and re-upload before applying.' : importValidation.changeCount ? 'ready to apply.' : 'nothing to apply.'}
            </div>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border)]">
              <table className="w-full text-sm">
                <thead className="bg-[var(--surface)] text-xs text-[var(--text-4)]">
                  <tr><th className="p-2 text-left">Row</th><th className="p-2 text-left">Retailer</th><th className="p-2 text-right">Value</th><th className="p-2 text-left">Errors</th></tr>
                </thead>
                <tbody>
                  {importValidation.rows.filter((r) => !r.unchanged).map((r) => (
                    <tr key={r.rowNumber} className={`border-t border-[var(--border)] ${!r.valid ? 'bg-red-50 dark:bg-red-950/20' : ''}`}>
                      <td className="p-2">{r.rowNumber}</td>
                      <td className="p-2">{r.firm} — {r.ledgerName}</td>
                      <td className="p-2 text-right">{r.clear ? '(clear override)' : r.value ?? r.overrideValueRaw}</td>
                      <td className="p-2 text-red-500">{r.errors.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3">
              <button className="btn-primary text-sm" onClick={applyImport} disabled={importApplying || importValidation.errorCount > 0 || importValidation.changeCount === 0}>
                {importApplying ? 'Applying…' : `Apply import (${importValidation.changeCount} row(s))`}
              </button>
            </div>
          </div>
        )}
        {importResult && <p className="text-sm text-[var(--text-2)]">{importResult}</p>}
      </div>

      <div className="card p-4">
        <h2 className="mb-2 text-sm font-semibold">Recent bulk batches</h2>
        <div className="space-y-1 text-sm">
          {batches.length === 0 && <p className="text-[var(--text-4)]">No bulk edits yet.</p>}
          {batches.map((b) => (
            <div key={b.batchId} className="flex items-center justify-between rounded-lg border border-[var(--border)] p-2">
              <div>
                <span className="font-medium">{b.field}</span> · {b.operation} · {b.itemCount} retailer(s) · {b.author} · {new Date(b.createdAt).toLocaleString()}
                {b.rolledBackCount > 0 && <span className="ml-2 text-xs text-[var(--text-4)]">({b.rolledBackCount} rolled back)</span>}
              </div>
              <button className="btn-ghost text-xs" onClick={() => rollback(b.batchId)} disabled={b.rolledBackCount >= b.itemCount}>Rollback</button>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Formula History</h2>
          <button className="btn-ghost text-xs" onClick={() => { setHistoryOpen((o) => !o); if (!historyOpen) { loadHistory(); loadSnapshots(); } }}>{historyOpen ? 'Hide' : 'Show'}</button>
        </div>
        {historyOpen && (
          <div className="mt-2">
            <p className="mb-2 text-xs text-[var(--text-4)]">
              Every override change for {FIELD_OPTIONS.find((f) => f.value === field)?.label} — who changed it, from what to what, and why.
              This traces admin-driven changes (individual, bulk, and import); it does not reconstruct the calculated value from historical raw ledger data (not captured anywhere in this app).
            </p>
            <div className="mb-2 flex flex-wrap items-end gap-2 text-xs">
              <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">Retailer (ledger name)</span><input className="input py-1 text-xs" value={historyLedger} onChange={(e) => setHistoryLedger(e.target.value)} placeholder="optional filter" /></label>
              <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">From</span><input type="date" className="input py-1 text-xs" value={historyDateFrom} onChange={(e) => setHistoryDateFrom(e.target.value)} /></label>
              <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">To</span><input type="date" className="input py-1 text-xs" value={historyDateTo} onChange={(e) => setHistoryDateTo(e.target.value)} /></label>
              <button className="btn-outline px-2 py-1 text-xs" onClick={loadHistory} disabled={historyLoading}>{historyLoading ? 'Loading…' : 'Refresh'}</button>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => retailerRepo.downloadFormulaHistory('csv', { firm: firm || undefined, field, ledgerName: historyLedger || undefined, dateFrom: historyDateFrom || undefined, dateTo: historyDateTo || undefined })}>Export CSV</button>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => retailerRepo.downloadFormulaHistory('xlsx', { firm: firm || undefined, field, ledgerName: historyLedger || undefined, dateFrom: historyDateFrom || undefined, dateTo: historyDateTo || undefined })}>Export Excel</button>
            </div>
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--surface)]"><tr className="border-b border-[var(--border)]">
                  <th className="py-1 pr-2">Date</th><th className="py-1 pr-2">Retailer</th><th className="py-1 pr-2">Op</th>
                  <th className="py-1 pr-2">Before</th><th className="py-1 pr-2">After</th><th className="py-1 pr-2">Author</th><th className="py-1 pr-2">Reason</th><th className="py-1">Rolled back</th>
                </tr></thead>
                <tbody>
                  {historyRows.map((r) => (
                    <tr key={r.id} className="border-b border-[var(--border)]">
                      <td className="py-1 pr-2 whitespace-nowrap">{new Date(r.created_at).toLocaleString()}</td>
                      <td className="py-1 pr-2">{r.ledger_name} <span className="text-[var(--text-4)]">· {r.firm}</span></td>
                      <td className="py-1 pr-2">{r.operation}</td>
                      <td className="py-1 pr-2">{r.previous_value ?? '—'}</td>
                      <td className="py-1 pr-2">{r.new_value ?? '—'}</td>
                      <td className="py-1 pr-2">{r.author}</td>
                      <td className="py-1 pr-2">{r.note || '—'}</td>
                      <td className="py-1">{r.rolled_back_at ? 'Yes' : ''}</td>
                    </tr>
                  ))}
                  {!historyRows.length && !historyLoading && <tr><td colSpan={8} className="py-3 text-center text-[var(--text-4)]">No history for this filter yet.</td></tr>}
                </tbody>
              </table>
            </div>

            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[var(--text-2)]">Calculation Snapshots</h4>
                <div className="flex items-center gap-2">
                  <button className="btn-outline px-2 py-1 text-xs" onClick={loadSnapshots} disabled={snapshotLoading}>{snapshotLoading ? 'Loading…' : 'Refresh'}</button>
                  <button className="btn-primary px-2 py-1 text-xs" onClick={recalculateAndSnapshot} disabled={recalculating || !firm}>{recalculating ? 'Recalculating…' : 'Recalculate & snapshot'}</button>
                </div>
              </div>
              <p className="mb-2 text-xs text-[var(--text-4)]">
                What the calculated value actually WAS, with the exact weights and input facts used, at each meaningful event (weight change, override applied/rolled back, import, or manual recalculate).
                Not recorded on ordinary page views — only when something that could change the answer actually happened.
                {recalcMsg && <span className="ml-2 font-medium text-[var(--text-2)]">{recalcMsg}</span>}
              </p>
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[var(--surface)]"><tr className="border-b border-[var(--border)]">
                    <th className="py-1 pr-2">Date</th><th className="py-1 pr-2">Retailer</th><th className="py-1 pr-2">Field</th>
                    <th className="py-1 pr-2">Computed</th><th className="py-1 pr-2">Override</th><th className="py-1 pr-2">Effective</th>
                    <th className="py-1 pr-2">Version</th><th className="py-1 pr-2">Trigger</th><th className="py-1 pr-2">Author</th><th className="py-1">Reason</th>
                  </tr></thead>
                  <tbody>
                    {snapshotRows.map((s) => (
                      <tr key={s.id} className="border-b border-[var(--border)]">
                        <td className="py-1 pr-2 whitespace-nowrap">{new Date(s.calculated_at).toLocaleString()}</td>
                        <td className="py-1 pr-2">{s.ledger_name} <span className="text-[var(--text-4)]">· {s.firm}</span></td>
                        <td className="py-1 pr-2">{s.field}</td>
                        <td className="py-1 pr-2">{s.computed_value ?? '—'}</td>
                        <td className="py-1 pr-2">{s.override_value ?? '—'}</td>
                        <td className="py-1 pr-2 font-medium">{s.effective_value ?? '—'}</td>
                        <td className="py-1 pr-2 whitespace-nowrap">{s.formula_version}</td>
                        <td className="py-1 pr-2">{s.trigger_type}</td>
                        <td className="py-1 pr-2">{s.author}</td>
                        <td className="py-1">{s.reason || '—'}</td>
                      </tr>
                    ))}
                    {!snapshotRows.length && !snapshotLoading && <tr><td colSpan={10} className="py-3 text-center text-[var(--text-4)]">No calculation snapshots for this filter yet.</td></tr>}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 rounded border border-[var(--border)] p-2">
                <h4 className="mb-1 text-xs font-semibold text-[var(--text-2)]">Point-in-time lookup — &ldquo;what was the value on this date?&rdquo;</h4>
                <p className="mb-2 text-xs text-[var(--text-4)]">Uses the Retailer (ledger name) filter above. Pick a date to find the most recent snapshot as of that moment.</p>
                <div className="flex flex-wrap items-end gap-2 text-xs">
                  <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">As of date</span><input type="date" className="input py-1 text-xs" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} /></label>
                  <button className="btn-outline px-2 py-1 text-xs" onClick={lookupAsOf} disabled={!historyLedger || !asOfDate}>Look up</button>
                  {!historyLedger && <span className="text-[var(--text-4)]">Enter a retailer ledger name above first.</span>}
                </div>
                {asOfResult && (
                  <div className="mt-2 text-xs">
                    {asOfResult.snapshot ? (
                      <table className="w-full text-left">
                        <tbody>
                          <tr><td className="py-0.5 pr-2 text-[var(--text-3)]">Calculated at</td><td className="py-0.5">{new Date(asOfResult.snapshot.calculated_at).toLocaleString()}</td></tr>
                          <tr><td className="py-0.5 pr-2 text-[var(--text-3)]">Computed / Override / Effective</td><td className="py-0.5">{asOfResult.snapshot.computed_value ?? '—'} / {asOfResult.snapshot.override_value ?? '—'} / <span className="font-medium">{asOfResult.snapshot.effective_value ?? '—'}</span></td></tr>
                          <tr><td className="py-0.5 pr-2 text-[var(--text-3)]">Formula version</td><td className="py-0.5">{asOfResult.snapshot.formula_version}</td></tr>
                          <tr><td className="py-0.5 pr-2 text-[var(--text-3)]">Trigger</td><td className="py-0.5">{asOfResult.snapshot.trigger_type} by {asOfResult.snapshot.author}</td></tr>
                          <tr><td className="py-0.5 pr-2 text-[var(--text-3)]">Reason</td><td className="py-0.5">{asOfResult.snapshot.reason || '—'}</td></tr>
                        </tbody>
                      </table>
                    ) : (
                      <p className="text-amber-600">{asOfResult.legacyNote || 'No snapshot found as of that date.'}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      { }
      <details id="advanced" className="card p-0" open={advancedOpen} onToggle={(e) => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--text)]">Advanced: raw formulas (risk, opportunity, credit, prestige) with history and rollback</summary>
        {advancedOpen && <div className="border-t border-[var(--border)] p-4"><FormulaRawEditor embedded firm={firm} /></div>}
      </details>
    </div>
  );
}
