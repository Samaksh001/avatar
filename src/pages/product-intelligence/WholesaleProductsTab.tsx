import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { inr } from '../../utils/format';
import ProductMaster from './ProductMaster';

type DirectGroup = { name: string; itemCount: number };
type SubGroup = { name: string; itemCount: number; directGroups: DirectGroup[] };
type BrandGroup = { brand: string; itemCount: number; salesValue: number; subGroups: SubGroup[] };

export default function WholesaleProductsTab() {
  const { firm } = useApp();
  const [selectedBrand, setSelectedBrand] = useState('');
  const [selectedSub, setSelectedSub] = useState('');
  const [selectedDirect, setSelectedDirect] = useState('');
  const [autoClassifyBusy, setAutoClassifyBusy] = useState(false);
  const [autoClassifyMsg, setAutoClassifyMsg] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const { data: brands, loading, error } = useAsync(
    () => piRepo.brandGroups(firm),
    [firm, tick],
  );

  const runAutoClassify = async () => {
    setAutoClassifyBusy(true);
    setAutoClassifyMsg(null);
    try {
      const r = await piRepo.seedBrandRules();
      setAutoClassifyMsg(`Done — ${r.brands} brands · ${r.rulesCreated} new rules · ${r.classified} products classified.`);
      setTick((t) => t + 1);
    } catch (e: any) {
      setAutoClassifyMsg(`Error: ${e.message}`);
    } finally {
      setAutoClassifyBusy(false);
    }
  };

  if (loading) return <Loading label="Loading wholesale brands…" />;
  if (error) return <ErrorState error={String(error)} />;

  const brandList: BrandGroup[] = brands || [];
  const activeBrand = brandList.find((b) => b.brand === selectedBrand);
  const activeSub = activeBrand?.subGroups.find((s) => s.name === selectedSub);

  const setBrand = (v: string) => { setSelectedBrand(v); setSelectedSub(''); setSelectedDirect(''); };
  const setSub = (v: string) => { setSelectedSub(v); setSelectedDirect(''); };

  return (
    <div className="space-y-4">
      { }
      <div className="flex items-center gap-3 rounded-[var(--r-md)] bg-[var(--info-bg)] border border-[var(--info-line)] p-3">
        <span className="text-sm text-[var(--info)] flex-1">
          Creates one classification rule per brand from live Tally data, then classifies all unclassified products automatically.
        </span>
        <button onClick={runAutoClassify} disabled={autoClassifyBusy} className="btn btn-sm btn-primary shrink-0">
          {autoClassifyBusy ? 'Running…' : 'Re-run brand rules'}
        </button>
      </div>
      {autoClassifyMsg && <p className="text-sm text-[var(--ok)]">{autoClassifyMsg}</p>}

      { }
      <div className="flex flex-wrap gap-3 items-end">
        { }
        <div className="flex flex-col gap-1 min-w-[180px]">
          <label className="label text-xs">Brand</label>
          <select className="input text-sm" value={selectedBrand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All Wholesale</option>
            {brandList.map((b) => (
              <option key={b.brand} value={b.brand}>
                {b.brand} ({b.itemCount})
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
            disabled={!activeBrand}
          >
            <option value="">{activeBrand ? `All ${selectedBrand}` : '— select brand first —'}</option>
            {(activeBrand?.subGroups || []).map((s) => (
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

        {(selectedBrand || selectedSub || selectedDirect) && (
          <button className="btn-outline text-sm self-end" onClick={() => { setBrand(''); setSelectedSub(''); setSelectedDirect(''); }}>
            Clear
          </button>
        )}
      </div>

      { }
      {(selectedBrand || selectedSub || selectedDirect) && (
        <div className="flex items-center gap-1.5 text-xs text-[var(--text-2)]">
          <span>Wholesale</span>
          {selectedBrand && <><span className="text-[var(--text-4)]">/</span><span className="font-medium text-[var(--text-2)]">{selectedBrand}</span></>}
          {selectedSub && <><span className="text-[var(--text-4)]">/</span><span className="font-medium text-[var(--text-2)]">{selectedSub}</span></>}
          {selectedDirect && <><span className="text-[var(--text-4)]">/</span><span className="font-medium text-[var(--text-2)]">{selectedDirect}</span></>}
        </div>
      )}

      { }
      {!selectedBrand && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {brandList.map((b, i) => (
            <button
              key={b.brand}
              onClick={() => setBrand(b.brand)}
              className="card lift enter text-left cursor-pointer"
              style={{ '--enter-i': Math.min(i, 12) } as React.CSSProperties}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold text-[var(--text)] text-sm leading-tight">{b.brand}</span>
                <span className="shrink-0 chip bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-xs">
                  {b.itemCount} SKUs
                </span>
              </div>
              {b.salesValue > 0 && (
                <div className="mt-1.5 text-xs text-[var(--text-2)]">
                  Sales: <span className="font-medium text-[var(--text-2)]">{inr(b.salesValue)}</span>
                </div>
              )}
              {b.subGroups.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {b.subGroups.slice(0, 3).map((sg) => (
                    <span key={sg.name} className="text-[10px] bg-[var(--surface-3)] text-[var(--text-4)] px-1.5 py-0.5 rounded-[var(--r-sm)]">
                      {sg.name}
                    </span>
                  ))}
                  {b.subGroups.length > 3 && (
                    <span className="text-[10px] text-[var(--text-4)]">+{b.subGroups.length - 3} more</span>
                  )}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      { }
      <ProductMaster
        key={`${selectedBrand}|${selectedSub}|${selectedDirect}`}
        filterClassification="Wholesale"
        rootStockGroupFilter={selectedBrand || undefined}
        parentStockGroupFilter={selectedSub || undefined}
        stockGroupFilter={selectedDirect || undefined}
      />
    </div>
  );
}
