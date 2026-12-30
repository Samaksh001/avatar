import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { inr } from '../../utils/format';
import ProductMaster from './ProductMaster';

type BrandGroup = {
  brand: string;
  itemCount: number;
  salesValue: number;
  subGroups: { name: string; itemCount: number }[];
};

export default function BrandBrowser() {
  const { firm } = useApp();
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [selectedSubGroup, setSelectedSubGroup] = useState<string | null>(null);

  const { data: brands, loading, error } = useAsync(
    () => piRepo.brandGroups(firm),
    [firm],
  );

  if (loading) return <Loading label="Loading brand groups…" />;
  if (error) return <ErrorState error={String(error)} />;
  if (!brands || brands.length === 0) return <p className="text-[var(--text-2)] text-sm">No wholesale brand data found.</p>;

  if (selectedBrand) {
    const brand = brands.find((b) => b.brand === selectedBrand);
    return (
      <div className="space-y-3">
        { }
        <div className="flex items-center gap-2 text-sm">
          <button
            onClick={() => { setSelectedBrand(null); setSelectedSubGroup(null); }}
            className="text-[var(--accent-text)] hover:underline"
          >
            All brands
          </button>
          <span className="text-[var(--text-4)]">/</span>
          <span className="font-medium text-[var(--text)]">{selectedBrand}</span>
          {selectedSubGroup && (
            <>
              <span className="text-[var(--text-4)]">/</span>
              <button
                onClick={() => setSelectedSubGroup(null)}
                className="text-[var(--accent-text)] hover:underline"
              >
                {selectedSubGroup}
              </button>
            </>
          )}
        </div>

        { }
        {!selectedSubGroup && brand && brand.subGroups.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {brand.subGroups.map((sg) => (
              <button
                key={sg.name}
                onClick={() => setSelectedSubGroup(sg.name)}
                className="chip border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-3)] cursor-pointer"
              >
                {sg.name}
                <span className="ml-1 text-[var(--text-4)] text-xs">({sg.itemCount})</span>
              </button>
            ))}
          </div>
        )}

        <ProductMaster
          rootStockGroupFilter={selectedBrand}
          parentStockGroupFilter={selectedSubGroup || undefined}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--text-2)]">
        {brands.length} wholesale brands — click a brand to browse its products
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {brands.map((b, i) => (
          <button
            key={b.brand}
            onClick={() => setSelectedBrand(b.brand)}
            className="card lift enter text-left cursor-pointer"
            style={{ '--enter-i': Math.min(i, 12) } as React.CSSProperties}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text)] text-sm leading-tight">
                {b.brand}
              </span>
              <span className="shrink-0 chip bg-[var(--surface-3)] text-[var(--text-2)] text-xs">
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
                {b.subGroups.slice(0, 4).map((sg) => (
                  <span key={sg.name} className="text-[10px] bg-[var(--surface-3)] text-[var(--text-4)] px-1.5 py-0.5 rounded-[var(--r-sm)]">
                    {sg.name}
                  </span>
                ))}
                {b.subGroups.length > 4 && (
                  <span className="text-[10px] text-[var(--text-4)]">+{b.subGroups.length - 4} more</span>
                )}
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
