import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt } from '../../utils/format';
import type { ProductRollupCandidateRow, ProductRollupMapRow } from '../../types/geoDistribution';

export default function ProductRollupTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => geoDistRepo.productRollupCandidates({ firm, from: range?.from, to: range?.to }), [firm, range]);
  const { data: mapped, reload: reloadMapped } = useAsync(() => geoDistRepo.productRollupMap(), []);

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.stockGroup.toLowerCase().includes(q) || r.sampleSkus.some((s) => s.toLowerCase().includes(q)));
  }, [data, search]);

  const [editing, setEditing] = useState<ProductRollupCandidateRow | null>(null);
  const reloadBoth = () => { reload(); reloadMapped(); };

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-violet-200 dark:border-violet-900 bg-violet-50/50 dark:bg-violet-950/20 px-3 py-2 text-xs text-violet-700 dark:text-violet-300">
        Tally stock groups with more than one SKU under them — every Avatar product line with real variety (wattage, size, colour-temperature…) shows up here.
        Map a group to one display name and its SKUs collapse into a single line across Geo Market / Geo Distribution product lists (e.g. "Aluminium Panel" instead of six wattage variants).
        Leave a group unmapped and its items keep showing individually — the safe default for genuinely distinct products (e.g. Outdoor Light's many designs). This never touches the core Sales Report, Retailer 360, or Pricing Workbook — those always show the exact SKU billed.
      </div>

      {mapped && mapped.length > 0 && (
        <div className="card p-4">
          <p className="label mb-2">Registered Roll-ups</p>
          <div className="flex flex-wrap gap-2">
            {mapped.map((m) => (
              <span key={m.id} className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 text-xs">
                {m.stock_group} → {m.rollup_name}
                <button className="ml-1 text-emerald-600 hover:text-red-600" onClick={async () => { await geoDistRepo.deleteProductRollupMap(m.id); reloadBoth(); }}>×</button>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} stock group{rows.length === 1 ? '' : 's'} with multiple SKUs</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search stock group / SKU…" /></div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left">
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Stock Group</th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Sample SKUs</th>
              <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">SKUs</th>
              <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Sales</th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Current Roll-up</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.stockGroup} className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]">
                <td className="px-3 py-2 font-medium max-w-[280px] break-words">{r.stockGroup}</td>
                <td className="px-3 py-2 text-xs text-[var(--text-3)] max-w-[320px] break-words">{r.sampleSkus.join(', ')}</td>
                <td className="px-3 py-2 text-right">{r.skuCount}</td>
                <td className="px-3 py-2 text-right">{inr(r.sales)}</td>
                <td className="px-3 py-2">
                  {r.currentRollupName
                    ? <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 text-xs">{r.currentRollupName}</span>
                    : <span className="text-[var(--text-4)] text-xs">not mapped — shows per-SKU</span>}
                </td>
                <td className="px-3 py-2 text-right">
                  <button className="btn-ghost text-xs" onClick={() => setEditing(r)}>{r.currentRollupName ? 'Rename' : 'Collapse…'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && <RollupEditor row={editing} onClose={() => setEditing(null)} onSaved={reloadBoth} />}
    </div>
  );
}

function RollupEditor({ row, onClose, onSaved }: { row: ProductRollupCandidateRow; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(row.currentRollupName || row.stockGroup);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!name.trim()) { setError('Display name is required.'); return; }
    setBusy(true); setError('');
    try {
      const res = await geoDistRepo.setProductRollupMap({ stockGroup: row.stockGroup, rollupName: name.trim() });
      if (!res.ok) { setError(res.error || 'Failed to save'); return; }
      onSaved(); onClose();
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-[26rem] rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 text-sm font-semibold">Collapse "{row.stockGroup}"</h3>
        <p className="mb-3 text-xs text-[var(--text-4)]">{row.skuCount} SKUs under this Tally stock group will display as one line. Sample: {row.sampleSkus.slice(0, 4).join(', ')}{row.sampleSkus.length > 4 ? '…' : ''}</p>
        <label className="block text-xs">Display name
          <input className="input mt-1 block w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aluminium Panel" autoFocus />
        </label>
        {error && <div className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</div>}
        <div className="mt-3 flex justify-end gap-2">
          <button className="btn-outline text-xs" onClick={onClose}>Cancel</button>
          <button className="btn-primary text-xs" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}
