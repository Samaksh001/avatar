import { ownBrand } from '../../app/company';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import ProductMaster from './ProductMaster';

type DirectGroup = { name: string; itemCount: number };
type SubGroup = { name: string; itemCount: number; directGroups: DirectGroup[] };
type Category = { name: string; itemCount: number; subGroups: SubGroup[] };

export default function AvatarProductsTab({ initialCat, initialSub }: { initialCat?: string; initialSub?: string } = {}) {
  const { firm } = useApp();
  const [selectedCat, setSelectedCat] = useState(initialCat || '');
  const [selectedSub, setSelectedSub] = useState(initialSub || '');
  const [selectedDirect, setSelectedDirect] = useState('');

  const { data: groups, loading, error } = useAsync(
    () => piRepo.avatarGroups(firm),
    [firm],
  );

  if (loading) return <Loading label={`Loading ${ownBrand()} groups…`} />;
  if (error) return <ErrorState error={String(error)} />;

  const cats: Category[] = groups || [];
  const activeCat = cats.find((c) => c.name === selectedCat);
  const activeSub = activeCat?.subGroups.find((s) => s.name === selectedSub);

  const setCat = (v: string) => { setSelectedCat(v); setSelectedSub(''); setSelectedDirect(''); };
  const setSub = (v: string) => { setSelectedSub(v); setSelectedDirect(''); };

  return (
    <div className="space-y-4">
      { }
      <div className="flex flex-wrap gap-3 items-end">
        { }
        <div className="flex flex-col gap-1 min-w-[180px]">
          <label className="label text-xs">Category</label>
          <select
            className="input text-sm"
            value={selectedCat}
            onChange={(e) => setCat(e.target.value)}
          >
            <option value="">All {ownBrand()}</option>
            {cats.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.itemCount})
              </option>
            ))}
          </select>
        </div>

        { }
        <div className="flex flex-col gap-1 min-w-[200px]">
          <label className="label text-xs">Sub-group</label>
          <select
            className="input text-sm"
            value={selectedSub}
            onChange={(e) => setSub(e.target.value)}
            disabled={!activeCat}
          >
            <option value="">{activeCat ? `All ${selectedCat}` : '— select category first —'}</option>
            {(activeCat?.subGroups || []).map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} ({s.itemCount})
              </option>
            ))}
          </select>
        </div>

        { }
        <div className="flex flex-col gap-1 min-w-[200px]">
          <label className="label text-xs">Group</label>
          <select
            className="input text-sm"
            value={selectedDirect}
            onChange={(e) => setSelectedDirect(e.target.value)}
            disabled={!activeSub}
          >
            <option value="">{activeSub ? `All ${selectedSub}` : '— select sub-group first —'}</option>
            {(activeSub?.directGroups || []).map((d) => (
              <option key={d.name} value={d.name}>
                {d.name} ({d.itemCount})
              </option>
            ))}
          </select>
        </div>

        {(selectedCat || selectedSub || selectedDirect) && (
          <button
            className="btn-outline text-sm self-end"
            onClick={() => { setSelectedCat(''); setSelectedSub(''); setSelectedDirect(''); }}
          >
            Clear
          </button>
        )}
      </div>

      { }
      {(selectedCat || selectedSub || selectedDirect) && (
        <div className="flex items-center gap-1.5 text-xs text-[var(--text-2)]">
          <span>{ownBrand()}</span>
          {selectedCat && <><span className="text-[var(--text-4)]">/</span><span className="font-medium text-[var(--text-2)]">{selectedCat}</span></>}
          {selectedSub && <><span className="text-[var(--text-4)]">/</span><span className="font-medium text-[var(--text-2)]">{selectedSub}</span></>}
          {selectedDirect && <><span className="text-[var(--text-4)]">/</span><span className="font-medium text-[var(--text-2)]">{selectedDirect}</span></>}
        </div>
      )}

      <ProductMaster
        key={`${selectedCat}|${selectedSub}|${selectedDirect}`}
        filterClassification="Avatar"
        salesmenFilter={selectedCat || undefined}
        parentStockGroupFilter={selectedSub || undefined}
        stockGroupFilter={selectedDirect || undefined}
      />
    </div>
  );
}
