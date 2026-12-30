import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt } from '../../utils/format';
import { ScoreCell } from '../geo-market/GeoComponents';
import type { WholesaleToAvatarRow, UnmappedWholesaleCategory } from '../../types/geoDistribution';

export default function WholesaleToAvatarTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [showMapper, setShowMapper] = useState(false);
  const { data, loading, error, reload } = useAsync(() => geoDistRepo.wholesaleToAvatar({ firm, from: range?.from, to: range?.to }), [firm, range]);

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.retailer.toLowerCase().includes(q) || r.wholesaleCategory.toLowerCase().includes(q) || r.city.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const unmapped = data?.unmappedCategories || [];

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-violet-200 dark:border-violet-900 bg-violet-50/50 dark:bg-violet-950/20 px-3 py-2 text-xs text-violet-700 dark:text-violet-300">
        Retailers buying a <b>wholesale</b> category but no Avatar equivalent — conversion targets for the future Wholesale Comparison Engine. {data?.mappingNote}
      </div>
      <button onClick={() => setShowMapper((s) => !s)} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${unmapped.length > 0 ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300' : 'border-[var(--border)] text-[var(--text-2)]'}`}>
        {showMapper ? '▾' : '▸'} Register Avatar equivalents for unmapped wholesale categories
        {unmapped.length > 0 && <span className="chip bg-amber-200 text-amber-800 dark:bg-amber-800/40 dark:text-amber-200 text-[10px]">{unmapped.length} unmapped</span>}
      </button>
      {showMapper && (
        <CategoryMappingManager
          unmapped={unmapped}
          avatarOptions={data?.avatarCategoryOptions || []}
          onChanged={reload}
        />
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} conversion opportunit{rows.length === 1 ? 'y' : 'ies'}</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search retailer / category…" /></div>
      </div>
      <DataTable<WholesaleToAvatarRow>
        exportFilter={searched(search)}
        exportName="wholesale-to-avatar"
        compareLabel="Wholesale to Avatar Conversion"
        rowKey={(r, i) => `${r.retailer}::${r.wholesaleCategory}::${i}`}
        rows={rows}
        initialSort={[{ id: 'opportunityScore', desc: true }]}
        columns={[
          { key: 'retailer', header: 'Retailer', render: (r) => <div><div className="font-medium max-w-[280px] break-words">{r.retailer}</div><div className="text-[11px] text-[var(--text-4)]">{[r.city, r.district].filter(Boolean).join(', ')}</div></div> },
          { key: 'salesman', header: 'Salesman', render: (r) => <span className="text-xs text-[var(--text-3)] max-w-[110px] break-words inline-block">{r.salesman || '—'}</span> },
          { key: 'wholesaleCategory', header: 'Wholesale Category', render: (r) => <span className="font-medium">{r.wholesaleCategory}</span> },
          { key: 'wholesaleSales', header: 'WS Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.wholesaleSales)}</span> },
          { key: 'wholesaleQty', header: 'WS Qty', align: 'right', render: (r) => numFmt(r.wholesaleQty, 0) },
          { key: 'equivalentAvatarCategory', header: 'Avatar Equivalent', render: (r) => <span className={`text-xs ${r.equivalentAvatarCategory.startsWith('(') ? 'text-[var(--text-4)]' : 'text-emerald-700 dark:text-emerald-300'}`}>{r.equivalentAvatarCategory}</span> },
          { key: 'currentAvatarSales', header: 'Cur. Avatar', align: 'right', render: (r) => inr(r.currentAvatarSales) },
          { key: 'opportunityScore', header: 'Score', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} /> },
          { key: 'suggestedAction', header: 'Suggested Action', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[240px] inline-block">{r.suggestedAction}</span> },
        ]}
      />
    </div>
  );
}

function CategoryMappingManager({ unmapped, avatarOptions, onChanged }: {
  unmapped: UnmappedWholesaleCategory[]; avatarOptions: string[]; onChanged: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: mapped, reload: reloadMapped } = useAsync(() => geoDistRepo.wholesaleCategoryMap(), []);

  const toggle = (cat: string) => setSelected((s) => { const n = new Set(s); n.has(cat) ? n.delete(cat) : n.add(cat); return n; });
  const allSelected = unmapped.length > 0 && unmapped.every((u) => selected.has(u.category));

  const registerBulk = async () => {
    if (!target || selected.size === 0) return;
    setBusy(true);
    try {
      await geoDistRepo.bulkSetWholesaleCategoryMap([...selected].map((c) => ({ wholesaleCategory: c, avatarCategory: target })));
      setSelected(new Set()); setTarget('');
      reloadMapped(); onChanged();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  const removeMapping = async (id: number) => { await geoDistRepo.deleteWholesaleCategoryMap(id); reloadMapped(); onChanged(); };

  return (
    <div className="card space-y-4 p-4">
      <div>
        <p className="label mb-1">Unmapped Wholesale Categories</p>
        <p className="mb-3 text-xs text-[var(--text-4)]">
          No Avatar equivalent on file for these — neither a manual mapping nor a shared-keyword match (the automatic match only
          catches categories that happen to share their first significant word, e.g. both starting "Cable…"). Select any number,
          pick the real Avatar category they should convert to, and register them all in one go.
        </p>
        {unmapped.length === 0 ? (
          <p className="text-sm text-[var(--text-4)]">Every wholesale category currently has a Avatar equivalent. Nothing to register.</p>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <button className="btn-ghost text-xs" onClick={() => setSelected(allSelected ? new Set() : new Set(unmapped.map((u) => u.category)))}>
                {allSelected ? 'Clear selection' : `Select all (${unmapped.length})`}
              </button>
              <select className="input min-w-[220px] text-sm" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Assign Avatar category…</option>
                {avatarOptions.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              <button className="btn-primary text-sm" disabled={busy || !target || selected.size === 0} onClick={registerBulk}>
                {busy ? 'Registering…' : `Register for ${selected.size} selected`}
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left">
                    <th className="w-8 px-3 py-2"></th>
                    <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Wholesale Category</th>
                    <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Sales</th>
                    <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Retailers</th>
                  </tr>
                </thead>
                <tbody>
                  {unmapped.map((u) => (
                    <tr key={u.category} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]" onClick={() => toggle(u.category)}>
                      <td className="px-3 py-1.5"><input type="checkbox" checked={selected.has(u.category)} onChange={() => toggle(u.category)} onClick={(e) => e.stopPropagation()} /></td>
                      <td className="px-3 py-1.5 font-medium">{u.category}</td>
                      <td className="px-3 py-1.5 text-right">{inr(u.sales)}</td>
                      <td className="px-3 py-1.5 text-right">{u.retailerCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      {mapped && mapped.length > 0 && (
        <div>
          <p className="label mb-2">Registered Mappings</p>
          <div className="flex flex-wrap gap-2">
            {mapped.map((m) => (
              <span key={m.id} className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 text-xs">
                {m.wholesale_category} → {m.avatar_category}
                <button className="ml-1 text-emerald-600 hover:text-red-600" onClick={() => removeMapping(m.id)}>×</button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
