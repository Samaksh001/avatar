import React, { useMemo, useState } from 'react';
import { priceListName } from '../../app/company';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { MoneyCell, PctCell, ReviewStatusBadge, PricingKpi, VersionPicker, useVersionSelector } from './PricingComponents';
import type { ApprovalRow, ReviewDecision, ExcelNotInTallyRow, TallyNotInExcelRow, MatchCandidate } from '../../types/pricing';

const STATUS_FILTERS: ReviewDecision[] = ['Needs Review', 'Suggested', 'Approved', 'Rejected', 'Ignored', 'Locked'];

function MapToTallyPicker({ row, firm, onDone }: { row: ExcelNotInTallyRow; firm: string; onDone: () => void }) {
  const [search, setSearch] = useState(row.importedName);
  const [candidates, setCandidates] = useState<MatchCandidate[]>([]);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const runSearch = async (q: string) => {
    setSearch(q);
    if (q.trim().length < 2) { setCandidates([]); return; }
    const rows = await pricingRepo.matchCandidates({ firm, search: q });
    setCandidates(rows);
  };
  const pick = async (c: MatchCandidate) => {
    setSaving(true);
    try {
      await pricingRepo.saveManualMatch({ rowId: row.rowId, firm, productCode: row.productCode || undefined, importedName: row.importedName, matchedItemKey: c.itemKey, matchedTallyName: c.tallyName, updatedBy: 'admin' });
      onDone();
    } finally { setSaving(false); setOpen(false); }
  };
  return (
    <div className="relative">
      <button className="btn-outline px-2 py-1 text-[11px]" onClick={() => { setOpen((o) => !o); if (!candidates.length) runSearch(search); }}>{saving ? 'Saving…' : 'Map to Tally item'}</button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-72 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-pop">
          <input className="input w-full text-xs" autoFocus value={search} onChange={(e) => runSearch(e.target.value)} placeholder="Search real Tally products…" />
          <div className="mt-1 max-h-48 overflow-y-auto">
            {candidates.slice(0, 20).map((c) => (
              <button key={c.itemKey} className="block w-full break-words rounded px-2 py-1 text-left text-xs hover:bg-[var(--surface-2)]" onClick={() => pick(c)}>{c.tallyName}</button>
            ))}
            {candidates.length === 0 && <div className="px-2 py-1 text-xs text-[var(--text-4)]">Type to search…</div>}
          </div>
        </div>
      )}
    </div>
  );
}

const PRICE_LIST_CATEGORIES = ['LED', 'Wire & Pipe', 'Accessories', 'Appliances'] as const;
function guessCategory(row: TallyNotInExcelRow): (typeof PRICE_LIST_CATEGORIES)[number] {
  const text = `${row.group} ${row.category} ${row.tallyName}`.toLowerCase();
  if (/\b(wire|cable|pipe|conduit|flexible)\b/.test(text)) return 'Wire & Pipe';
  if (/\b(led|bulb|batten|panel|light|lamp|tube|flood|downlight|spot)\b/.test(text)) return 'LED';
  if (/\b(fan|heater|iron|geyser|kettle|mixer|cooler|induction|appliance)\b/.test(text)) return 'Appliances';
  return 'Accessories';
}

function AddToPriceList({ row, firm, onDone }: { row: TallyNotInExcelRow; firm: string; onDone: (message: string) => void }) {
  const [category, setCategory] = useState(guessCategory(row));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true); setError(null);
    try {
      const lists = await pricingRepo.priceLists(firm);
      const list = lists.find((l) => l.category === category);
      if (!list) throw new Error(`No ${category} price list`);
      const candidates = await pricingRepo.matchCandidates({ firm, search: row.tallyName });
      const match = candidates.find((c) => c.tallyName === row.tallyName && c.firm === row.firm) || candidates.find((c) => c.tallyName === row.tallyName);
      const added = await pricingRepo.addRow(list.id, { importedName: row.tallyName });
      if (!added.ok || !added.rowId) throw new Error(added.error || 'Could not add the row');
      if (match) {
        await pricingRepo.saveManualMatch({ rowId: added.rowId, firm, importedName: row.tallyName, matchedItemKey: match.itemKey, matchedTallyName: match.tallyName, updatedBy: 'admin' });
      }
      onDone(`${row.tallyName} added to the ${category} list${match ? '' : ' (link it to its Tally item there)'} — set its price in Category Price Lists.`);
    } catch (e: any) { setError(e?.message || 'Could not add it'); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center justify-end gap-1">
      <select className="input px-1.5 py-0.5 text-[11px]" value={category} onChange={(e) => setCategory(e.target.value as typeof category)} aria-label="Price list">
        {PRICE_LIST_CATEGORIES.map((c) => <option key={c} value={c}>{priceListName(c)}</option>)}
      </select>
      <button className="btn-outline px-2 py-1 text-[11px]" disabled={busy} onClick={add}>{busy ? 'Adding…' : 'Add to price list'}</button>
      {error && <span className="text-[11px] text-[var(--bad)]">{error}</span>}
    </div>
  );
}

function CoverageGapsSection({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => pricingRepo.coverageGaps(firm), [firm]);
  const [side, setSide] = useState<'excel' | 'tally'>('excel');
  const [added, setAdded] = useState<string | null>(null);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--text-4)]">Cross-checks all 4 category price lists against real, currently-stocked Tally items — catches typo&apos;d/discontinued products sitting unmatched in the workbook, and real products nobody has ever priced here (a silent margin-risk blind spot).</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <PricingKpi label="Excel rows with no Tally match" value={String(data.cards.excelNotInTallyCount)} tone={data.cards.excelNotInTallyCount > 0 ? 'yellow' : 'green'} />
        <PricingKpi label="Stocked Tally items missing from Excel" value={String(data.cards.tallyNotInExcelCount)} tone={data.cards.tallyNotInExcelCount > 0 ? 'red' : 'green'} />
      </div>
      <div className="flex gap-1.5">
        <button onClick={() => setSide('excel')} className={`chip cursor-pointer text-xs ${side === 'excel' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>Excel not in Tally ({data.excelNotInTally.length})</button>
        <button onClick={() => setSide('tally')} className={`chip cursor-pointer text-xs ${side === 'tally' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>Tally not in Excel ({data.tallyNotInExcel.length})</button>
      </div>
      {side === 'excel' && (
        data.excelNotInTally.length === 0
          ? <div className="rounded bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">Every imported row is matched to a real Tally product.</div>
          : (
            <div className="card overflow-hidden p-0">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-3 py-2">Imported Name</th><th className="px-2 py-2">Code</th><th className="px-2 py-2">Category</th><th className="px-2 py-2"></th>
                </tr></thead>
                <tbody>{data.excelNotInTally.map((r: ExcelNotInTallyRow) => (
                  <tr key={r.rowId} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-3 py-1.5">{r.importedName}</td><td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{r.productCode || '—'}</td>
                    <td className="px-2 py-1.5 text-xs">{r.category}</td>
                    <td className="px-2 py-1.5 text-right"><MapToTallyPicker row={r} firm={firm} onDone={reload} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )
      )}
      {side === 'tally' && (
        data.tallyNotInExcel.length === 0
          ? <div className="rounded bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">Every currently-stocked product has a price-list row.</div>
          : (
            <div className="card overflow-hidden p-0">
              <div className="px-3 py-2 text-xs text-[var(--text-4)]">Sorted by stock value — showing top {Math.min(300, data.tallyNotInExcel.length)} of {data.tallyNotInExcel.length}</div>
              {added && <div className="mx-3 mb-2 rounded bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{added}</div>}
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-[var(--surface)]"><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                    <th className="px-3 py-2">Tally Product</th><th className="px-2 py-2">Group</th><th className="px-2 py-2 text-right">Closing Qty</th><th className="px-2 py-2 text-right">Rate</th><th className="px-2 py-2">Firm</th><th className="px-2 py-2"></th>
                  </tr></thead>
                  <tbody>{data.tallyNotInExcel.slice(0, 300).map((r: TallyNotInExcelRow) => (
                    <tr key={`${r.firm}:${r.tallyName}`} className="border-b border-[var(--border)] last:border-0">
                      <td className="px-3 py-1.5">{r.tallyName}</td><td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{r.group}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.closingQty}</td><td className="px-2 py-1.5 text-right tabular-nums">{r.rate}</td>
                      <td className="px-2 py-1.5 text-xs">{r.firm}</td>
                      <td className="px-2 py-1.5"><AddToPriceList row={r} firm={firm} onDone={(message) => { setAdded(message); reload(); }} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )
      )}
    </div>
  );
}

export default function ManualReviewTab() {
  const { firm } = useApp();
  const { versions, versionId, setVersionId } = useVersionSelector(firm);
  const [status, setStatus] = useState<ReviewDecision | null>(null);
  const [showGaps, setShowGaps] = useState(false);
  const { data, loading, error, reload } = useAsync(
    () => (versionId ? pricingRepo.approvalQueue({ firm, versionId, status: status || undefined }) : Promise.resolve(null)), [firm, versionId, status],
  );
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const rows = data?.rows || [];
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows) c[r.status] = (c[r.status] || 0) + 1;
    return c;
  }, [rows]);

  const decide = async (r: ApprovalRow, decision: ReviewDecision) => {
    if (!versionId) return;
    setBusyId(r.id); setActionError(null);
    try {
      const res = await pricingRepo.decide({ versionId, rowId: r.id, decision, note: notes[r.id] || undefined, decidedBy: 'admin' });
      if (!res.ok) throw new Error(res.error || 'Could not save decision');
      reload();
    } catch (e: any) { setActionError(e.message || String(e)); } finally { setBusyId(null); }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data?.version) return <EmptyState title="No price list version yet" message="Import a price list on the Import Price List tab first." />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VersionPicker versions={versions} value={versionId} onChange={setVersionId} />
      </div>

      <div className="card p-0">
        <button className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold" onClick={() => setShowGaps((s) => !s)}>
          <span>Coverage Gaps — Excel vs Tally</span>
          <span className="text-[var(--text-4)]">{showGaps ? '▲ Hide' : '▼ Show'}</span>
        </button>
        {showGaps && <div className="border-t border-[var(--border)] p-4"><CoverageGapsSection firm={firm} /></div>}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => setStatus(null)} className={`chip cursor-pointer text-xs ${status === null ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>All ({rows.length})</button>
        {STATUS_FILTERS.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`chip cursor-pointer text-xs ${status === s ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>
            {s} ({counts[s] || 0})
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <PricingKpi label="Needs Review" value={String(counts['Needs Review'] || 0)} tone="yellow" />
        <PricingKpi label="Suggested" value={String(counts['Suggested'] || 0)} tone="blue" />
        <PricingKpi label="Approved" value={String(counts['Approved'] || 0)} tone="green" />
        <PricingKpi label="Rejected" value={String(counts['Rejected'] || 0)} tone="red" />
      </div>

      {actionError && <p className="text-sm text-red-600">{actionError}</p>}

      <DataTable<ApprovalRow>
        exportName="pricing-manual-review"
        exportPeriod={asOnLabel()}
        rowKey={(r) => String(r.id)}
        rows={rows}
        initialSort={[{ id: 'riskScore', desc: true }]}
        columns={[
          { key: 'importedName', header: 'Product', render: (r) => <p className="font-medium max-w-[280px] break-words">{r.importedName}</p> },
          { key: 'currentPrice', header: 'Current', align: 'right', render: (r) => <MoneyCell value={r.currentPrice} /> },
          { key: 'suggestedPrice', header: 'Suggested', align: 'right', render: (r) => <MoneyCell value={r.suggestedPrice} /> },
          { key: 'currentMargin', header: 'Margin', align: 'right', render: (r) => <PctCell value={r.currentMargin} /> },
          { key: 'riskScore', header: 'Risk', align: 'right', render: (r) => <span className={`font-bold ${r.riskScore >= 50 ? 'text-red-600' : r.riskScore >= 25 ? 'text-amber-600' : 'text-[var(--text-3)]'}`}>{r.riskScore}</span> },
          { key: 'reason', header: 'Reason', render: (r) => <span className="text-xs text-[var(--text-3)] max-w-[240px] inline-block">{r.reason || '—'}</span> },
          { key: 'status', header: 'Status', render: (r) => <ReviewStatusBadge status={r.status} /> },
          {
            key: '_actions', header: 'Decision', sortable: false,
            render: (r) => (
              <div className="flex flex-col gap-1 min-w-[220px]">
                <input className="input text-xs px-1.5 py-0.5" placeholder="Optional note…" value={notes[r.id] ?? r.adminNote ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
                <div className="flex flex-wrap gap-1">
                  {(['Approved', 'Rejected', 'Ignored', 'Needs Review', 'Locked'] as ReviewDecision[]).map((d) => (
                    <button key={d} disabled={busyId === r.id} onClick={() => decide(r, d)}
                      className={`chip cursor-pointer text-[10px] ${r.status === d ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]'}`}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
