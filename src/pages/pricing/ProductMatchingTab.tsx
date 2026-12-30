import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { EmptyState } from '../../components/common/States';
import { SearchBox } from '../../components/filters/Filters';
import { MatchConfidenceBadge, MatchMethodLabel, PricingKpi, RiskBadge, SectionCard } from './PricingComponents';
import type { ImportWizard } from './useImportWizard';
import type { MatchCandidate } from '../../types/pricing';

type Filter = 'all' | 'unmatched' | 'multiple' | 'low';

export default function ProductMatchingTab({ wizard, onNavigate, onImported }: { wizard: ImportWizard; onNavigate?: (tab: string) => void; onImported?: (listId: number) => void }) {
  const { firm } = useApp();
  const { state, runMatching, setManualMatch, clearMatch, importIntoList } = wizard;
  const [excludeErrors, setExcludeErrors] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [candQuery, setCandQuery] = useState('');
  const [candResults, setCandResults] = useState<MatchCandidate[]>([]);
  const [candLoading, setCandLoading] = useState(false);
  const [rememberedAt, setRememberedAt] = useState<number | null>(null);

  const errorCount = (state.validation?.issues || []).filter((i) => i.severity === 'error').length;

  const rows = useMemo(() => state.matchedRows.map((r, i) => ({ ...r, _i: i })), [state.matchedRows]);
  const filtered = useMemo(() => {
    let out = rows;
    if (filter === 'unmatched') out = out.filter((r) => !r.matchedItemKey && r.matchMethod !== 'multiple_matches');
    else if (filter === 'multiple') out = out.filter((r) => r.matchMethod === 'multiple_matches');
    else if (filter === 'low') out = out.filter((r) => r.matchConfidence === 'Low' && r.matchMethod !== 'multiple_matches');
    if (search.trim()) {
      const q = search.toLowerCase();
      out = out.filter((r) => (r.importedName || '').toLowerCase().includes(q) || (r.productCode || '').toLowerCase().includes(q) || (r.matchedTallyName || '').toLowerCase().includes(q));
    }
    return out;
  }, [rows, filter, search]);

  const matchedCount = rows.filter((r) => r.matchedItemKey).length;
  const multipleCount = rows.filter((r) => r.matchMethod === 'multiple_matches').length;
  const lowConfCount = rows.filter((r) => r.matchConfidence === 'Low' && r.matchMethod !== 'multiple_matches').length;
  const unmatchedCount = rows.filter((r) => !r.matchedItemKey && r.matchMethod !== 'multiple_matches').length;

  const searchCandidates = async (q: string) => {
    setCandQuery(q); setCandLoading(true);
    try { setCandResults(await pricingRepo.matchCandidates({ firm, search: q })); } finally { setCandLoading(false); }
  };
  const startEdit = (i: number) => { setEditingIndex(i); setCandQuery(''); setCandResults(rows[i]?.candidates || []); };
  const pick = (i: number, c: MatchCandidate) => {
    setManualMatch(i, c); setEditingIndex(null);
    const row = rows[i];
    pricingRepo.saveManualMatch({
      firm, productCode: row?.productCode || undefined, importedName: row?.importedName || '',
      matchedItemKey: c.itemKey, matchedTallyName: c.tallyName, updatedBy: 'admin',
    }).then(() => setRememberedAt(Date.now())).catch(() => {});
  };

  if (state.mappedRows.length === 0) {
    return <EmptyState title="Nothing to match yet" message="Map and validate your columns on the Column Mapping tab first." />;
  }

  if (state.matchedRows.length === 0) {
    return (
      <SectionCard title="3. Run Product Matching">
        <p className="text-sm text-[var(--text-3)] mb-3">
          {state.mappedRows.length} rows are mapped and validated. Matching looks up each row against real Tally stock items
          (by code, name, alias, then fuzzy similarity) so cost and margin can be calculated from real purchase history.
        </p>
        {errorCount > 0 && (
          <label className="flex items-center gap-2 text-sm mb-3">
            <input type="checkbox" checked={excludeErrors} onChange={(e) => setExcludeErrors(e.target.checked)} />
            Exclude the {errorCount} row{errorCount === 1 ? '' : 's'} with validation errors from matching
          </label>
        )}
        {state.error && <p className="text-sm text-red-600 mb-3">{state.error}</p>}
        <button className="btn-primary" disabled={state.matching} onClick={() => runMatching(firm, !excludeErrors)}>
          {state.matching ? 'Matching against Tally…' : 'Run matching →'}
        </button>
      </SectionCard>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <PricingKpi label="Total Rows" value={String(rows.length)} tone="ink" />
        <PricingKpi label="Matched" value={String(matchedCount)} tone="green" />
        <PricingKpi label="Unmatched" value={String(unmatchedCount)} tone="gray" />
        <PricingKpi label="Multiple Matches" value={String(multipleCount)} tone="orange" formula="More than one Tally item matched with no code to disambiguate — pick the correct one manually." />
        <PricingKpi label="Low Confidence" value={String(lowConfCount)} tone="amber" />
      </div>

      {rememberedAt && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
          <RiskBadge tone="green" label="Remembered" />
          <span>This match is saved for future imports — the same product name/code will auto-match next time, even before fuzzy matching runs.</span>
        </div>
      )}

      <SectionCard title="Review Matches" action={
        <div className="flex items-center gap-2">
          {(['all', 'unmatched', 'multiple', 'low'] as Filter[]).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={`chip cursor-pointer text-xs capitalize ${filter === f ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>
              {f === 'low' ? 'Low confidence' : f === 'multiple' ? 'Multiple matches' : f}
            </button>
          ))}
          <div className="w-56"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
        </div>
      }>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--text-3)]">
                <th className="py-2 pr-3">Imported</th>
                <th className="py-2 pr-3">Matched Tally Item</th>
                <th className="py-2 pr-3">Confidence</th>
                <th className="py-2 pr-3">Method</th>
                <th className="py-2 pr-3">Classification</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <React.Fragment key={r._i}>
                  <tr className="border-b border-[var(--border)] last:border-0">
                    <td className="py-2 pr-3">
                      <p className="font-medium">{r.importedName}</p>
                      {r.productCode && <p className="text-xs text-[var(--text-4)]">{r.productCode}</p>}
                    </td>
                    <td className="py-2 pr-3">{r.matchedTallyName || <span className="text-[var(--text-4)]">— no match —</span>}</td>
                    <td className="py-2 pr-3"><MatchConfidenceBadge value={r.matchConfidence} /></td>
                    <td className="py-2 pr-3"><MatchMethodLabel value={r.matchMethod} /></td>
                    <td className="py-2 pr-3">{r.matchedClassification || '—'}</td>
                    <td className="py-2 text-right">
                      <button className="btn-ghost text-xs" onClick={() => (editingIndex === r._i ? setEditingIndex(null) : startEdit(r._i))}>
                        {editingIndex === r._i ? 'Cancel' : 'Change match'}
                      </button>
                      {r.matchedItemKey && <button className="btn-ghost text-xs" onClick={() => clearMatch(r._i)}>Clear</button>}
                    </td>
                  </tr>
                  {editingIndex === r._i && (
                    <tr className="bg-[var(--surface-2)]">
                      <td colSpan={6} className="px-3 py-3">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-72"><SearchBox value={candQuery} onChange={searchCandidates} placeholder="Search Tally stock items…" /></div>
                          {candLoading && <span className="text-xs text-[var(--text-4)]">Searching…</span>}
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                          {candResults.length === 0 && <span className="text-xs text-[var(--text-4)]">No candidates — try a different search.</span>}
                          {candResults.map((c) => (
                            <button key={`${c.firm}::${c.itemKey}`} onClick={() => pick(r._i, c)}
                              className="chip cursor-pointer text-xs border border-[var(--border)] hover:bg-[var(--accent-soft)]">
                              {c.tallyName} <span className="text-[var(--text-4)]">({c.firm}{c.classification ? `, ${c.classification}` : ''})</span>
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
              {filtered.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-[var(--text-4)]">No rows match this filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title={`4. Import into the ${state.category || '…'} Price List`}>
        {state.importResult ? (
          <div className="flex flex-col items-start gap-3">
            <RiskBadge tone="green" label={`${state.importResult.category}: ${state.importResult.updatedCount} updated, ${state.importResult.insertedCount} added — ${state.importResult.totalRows} products total`} />
            <p className="text-xs text-[var(--text-3)]">
              Products with a selling-price change of 15% or more are flagged for the Manual Review Queue automatically — nothing here needs a separate approval step.
            </p>
            <div className="flex gap-2">
              <button className="btn-primary" onClick={() => onImported?.(state.importResult!.listId)}>Open the {state.importResult.category} Price List →</button>
              <button className="btn-outline" onClick={() => { wizard.reset(); onNavigate?.('import'); }}>Import another file</button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-3)]">
              This updates the <span className="font-medium">{state.category || '(no category picked)'}</span> price list in place — no draft or
              approval step. Matched products get their cost/price columns refreshed, new products are added, and anything already in the list
              but missing from this file is left untouched.
            </p>
            {state.error && <p className="text-sm text-red-600">{state.error}</p>}
            <button className="btn-primary" disabled={state.creating || !state.category} onClick={() => importIntoList(firm)}>
              {state.creating ? 'Importing…' : `Import into ${state.category || 'Price List'}`}
            </button>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
