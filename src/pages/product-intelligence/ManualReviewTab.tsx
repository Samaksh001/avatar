import { CSV_BOM, csvCell } from '../../utils/csvCell';
import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { useApp } from '../../app/store';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { ErrorState, CardSkeleton } from '../../components/common/States';
import { inr, ymdToDisplay } from '../../utils/format';
import { ProductDetailDrawer } from './ProductDetailDrawer';
import { classText } from './PIComponents';
import { exportXlsx } from '../../utils/xlsxExport';
import { downloadLabel } from '../../utils/downloadName';
import type { PIWeeklyProduct } from '../../types/productIntelligence';

const DECISIONS = [
  { id: 'Approve Push',  label: 'Approve Push',  color: 'bg-emerald-600 hover:bg-emerald-700 text-white' },
  { id: 'Hold',          label: 'Hold',           color: 'bg-amber-500 hover:bg-amber-600 text-white' },
  { id: 'Do Not Push',  label: 'Do Not Push',    color: 'bg-red-600 hover:bg-red-700 text-white' },
  { id: 'Keep Range',   label: 'Keep Range',     color: 'bg-sky-600 hover:bg-sky-700 text-white' },
  { id: 'Clear Slowly', label: 'Clear Slowly',   color: 'bg-orange-500 hover:bg-orange-600 text-white' },
  { id: 'Reclassify',   label: 'Reclassify',     color: 'bg-purple-600 hover:bg-purple-700 text-white' },
  { id: 'Ignore',        label: 'Ignore',          color: 'bg-slate-400 hover:bg-slate-500 text-white' },
];
const DECISION_COLOR: Record<string, string> = {
  'Approve Push': 'text-emerald-700 bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-950/50',
  'Hold':         'text-amber-700 bg-amber-100 dark:text-amber-300 dark:bg-amber-950/50',
  'Do Not Push':  'text-red-700 bg-red-100 dark:text-red-300 dark:bg-red-950/50',
  'Keep Range':   'text-sky-700 bg-sky-100 dark:text-sky-300 dark:bg-sky-950/50',
  'Clear Slowly': 'text-orange-700 bg-orange-100 dark:text-orange-300 dark:bg-orange-950/50',
  'Reclassify':   'text-purple-700 bg-purple-100 dark:text-purple-300 dark:bg-purple-950/50',
  'Ignore':       'text-slate-600 bg-slate-100 dark:text-slate-400 dark:bg-slate-800',
};

export default function ManualReviewTab({ initialReasonTag }: { initialReasonTag?: string } = {}) {
  const { firm, range } = useApp();
  const from = range?.from;
  const to = range?.to;
  const [tick, setTick] = useState(0);
  const [openProduct, setOpenProduct] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [reasonFilter, setReasonFilter] = useState<string>(initialReasonTag || '');
  const [showDecided, setShowDecided] = useState(false);

  const { data, loading, error, reload } = useAsync(
    () => piRepo.weeklyActions(firm, from, to),
    [firm, from, to, tick],
  );

  if (loading) return <CardSkeleton count={4} height={220} />;
  if (error || !data) return <ErrorState error={error || 'Failed'} onRetry={reload} />;

  const allReviewProducts = data.products.filter((p) => p.weeklyAction === 'Manual Review Needed');
  const decidedProducts = data.products.filter((p) => p.autoAction === 'Manual Review Needed' && p.weeklyAction !== 'Manual Review Needed');
  const reviewProducts = reasonFilter ? allReviewProducts.filter((p) => p.reviewReasonTag === reasonFilter) : allReviewProducts;
  const reasonLabel = reasonFilter ? (allReviewProducts.find((p) => p.reviewReasonTag === reasonFilter)?.weeklyReason || reasonFilter) : '';

  const save = async (p: PIWeeklyProduct, decision: string) => {
    setSavingKey(p.key);
    try {
      await piRepo.setManualReview(p.key, {
        firm,
        decision,
        notes: notesMap[p.key] || '',
        problem: p.autoReason ?? p.weeklyReason,
        suggestedAction: p.autoAction ?? p.weeklyAction,
      });
      setTick((t) => t + 1);
    } catch (e: any) { alert(e.message); }
    finally { setSavingKey(null); }
  };

  const exportCSV = () => {
    const cols = ['Product Code','Product Name','Current Classification','Current Status','Problem Detected','Suggested Action','Manual Decision','Notes','Reviewed By','Reviewed Date'];
    const rows = reviewProducts.map((p) => [
      p.productCode, p.tallyName, classText(p.classification), p.statuses.join('; '),
      p.weeklyReason || '', p.weeklyAction,
      p.manualDecision || 'Pending', notesMap[p.key] || p.manualNotes || '',
      p.reviewedBy || '', p.reviewedAt || '',
    ]);
    const blob = new Blob([CSV_BOM + [cols, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = downloadLabel({ what: 'Products manual review', ext: 'csv' }).fileName; a.click();
  };
  const exportExcel = () => {
    const cols = ['Product Code','Product Name','Current Classification','Current Status','Problem Detected','Suggested Action','Manual Decision','Notes','Reviewed By','Reviewed Date'];
    const dl = downloadLabel({ what: 'Products manual review', ext: 'xlsx' });
    exportXlsx(dl.fileName, cols.map((header, i) => ({ key: String(i), header })), reviewProducts.map((p) => Object.fromEntries([
      p.productCode, p.tallyName, classText(p.classification), p.statuses.join('; '), p.weeklyReason || '', p.weeklyAction,
      p.manualDecision || 'Pending', notesMap[p.key] || p.manualNotes || '', p.reviewedBy || '', p.reviewedAt || '',
    ].map((v, i) => [String(i), v]))), 'Sheet1', dl.title);
  };

  const card = (p: PIWeeklyProduct, i: number) => (
            <div key={p.key} className="card enter p-4 space-y-3" style={{ '--enter-i': Math.min(i, 12) } as React.CSSProperties}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button className="font-semibold text-[var(--text)] text-left hover:text-[var(--accent-text)] break-words"
                      onClick={() => setOpenProduct(p.key)}>
                      {p.displayName || p.tallyName}
                    </button>
                    {p.productCode && <span className="chip text-[10px] bg-[var(--surface-3)] text-[var(--text-3)]">{p.productCode}</span>}
                  </div>
                  <p className="text-xs text-[var(--text-3)] mt-0.5">{p.category} {p.parentStockGroup ?`/ ${p.parentStockGroup}` : ''}</p>
                </div>
                {p.manualDecision && (
                  <span className={`chip text-xs shrink-0 ${DECISION_COLOR[p.manualDecision] || ''}`}>
                    {p.manualDecision}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <span className="text-[var(--text-3)]">Classification:</span>
                <span className="chip bg-[var(--surface-3)] text-[var(--text-2)]">{classText(p.classification)}</span>
                <span className="text-[var(--text-3)] ml-2">Status:</span>
                {p.statuses.length === 0
                  ? <span className="text-[var(--text-3)]">none set</span>
                  : p.statuses.map((s) => <span key={s} className="chip bg-[var(--surface-3)] text-[var(--text-2)]">{s}</span>)}
              </div>

              <div className="grid grid-cols-3 gap-3 text-sm">
                <div className="rounded-lg border border-[var(--border)] p-2.5">
                  <p className="label mb-0.5">Stock Value</p>
                  <p className="font-bold">{inr(p.stockValue)}</p>
                </div>
                <div className="rounded-lg border border-[var(--border)] p-2.5">
                  <p className="label mb-0.5">Sales (Period)</p>
                  <p className="font-bold">{inr(p.salesValue)}</p>
                </div>
                <div className="rounded-lg border border-[var(--border)] p-2.5">
                  <p className="label mb-0.5">Last Sale</p>
                  <p className="font-bold">{ymdToDisplay(p.lastSaleDate) || '—'}</p>
                </div>
              </div>

              <div className="rounded-[var(--r-md)] bg-[var(--warn-bg)] border border-[var(--warn-line)] px-3 py-2 text-xs text-[var(--warn)]">
                <span className="font-semibold">Problem detected:</span> {p.autoReason ?? p.weeklyReason}
              </div>
              {p.autoAction && p.weeklyAction !== p.autoAction && (
                <p className="text-xs font-medium text-[var(--text-2)]">Now on the weekly list as <b>{p.weeklyAction}</b>. {p.weeklyReason}</p>
              )}

              {(p.reviewedBy || p.reviewedAt) && (
                <p className="text-xs text-[var(--text-3)]">Last reviewed by <span className="font-medium text-[var(--text-2)]">{p.reviewedBy || '—'}</span> on {p.reviewedAt ? ymdToDisplay(p.reviewedAt.slice(0,10).replace(/-/g,'')) : '—'}</p>
              )}

              <div>
                <textarea
                  className="input w-full text-xs" rows={1} placeholder="Decision notes (optional)…"
                  value={notesMap[p.key] || p.manualNotes || ''}
                  onChange={(e) => setNotesMap((m) => ({ ...m, [p.key]: e.target.value }))}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {DECISIONS.map((d) => (
                  <button key={d.id}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-opacity ${d.color} ${savingKey === p.key ? 'opacity-50 pointer-events-none' : ''} ${p.manualDecision === d.id ? 'ring-2 ring-offset-1 ring-current' : ''}`}
                    onClick={() => save(p, d.id)}>
                    {savingKey === p.key ? '…' : d.label}
                  </button>
                ))}
              </div>
            </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-base font-semibold text-[var(--text)]">Manual Review Queue</h2>
          <p className="text-sm text-[var(--text-3)]">
            Products needing a manual push/hold decision this week ({reviewProducts.length} item{reviewProducts.length === 1 ? '' : 's'}
            {reasonFilter ? <> — filtered to <span className="font-medium text-[var(--text-2)]">{reasonLabel}</span></> : null})
          </p>
        </div>
        <div className="flex items-center gap-2">
          {reasonFilter && <button className="btn-ghost text-xs" onClick={() => setReasonFilter('')}>Clear reason filter</button>}
          <button className="btn-outline text-sm" onClick={exportCSV}>Export CSV</button>
          <button className="btn-outline text-sm" onClick={exportExcel}>Excel</button>
        </div>
      </div>

      {reviewProducts.length === 0 ? (
        <div className="card p-12 text-center text-[var(--text-3)]">
          <p className="text-2xl mb-2">✓</p>
          <p className="font-medium">No products in manual review queue.</p>
          <p className="text-sm mt-1">All products have been classified and scored automatically.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {reviewProducts.map(card)}
        </div>
      )}

      {decidedProducts.length > 0 && (
        <div className="space-y-3">
          <button className="btn-ghost text-sm" onClick={() => setShowDecided((v) => !v)}>
            {showDecided ? 'Hide' : 'Show'} {decidedProducts.length} decided product{decidedProducts.length === 1 ? '' : 's'} (now on the weekly list as you decided)
          </button>
          {showDecided && decidedProducts.map(card)}
        </div>
      )}

      {openProduct && (
        <ProductDetailDrawer
          productKey={openProduct}
          firm={firm}
          onClose={() => setOpenProduct(null)}
          onSaved={() => setTick((t) => t + 1)}
        />
      )}
    </div>
  );
}
