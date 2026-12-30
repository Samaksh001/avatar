import React, { useState } from 'react';
import { useAsync } from '../app/useAsync';
import { reportRepo } from '../data/repositories/reportRepo';
import { BottomSheet, EmptyState, InlineError, ListRow, MCard, SearchBar, Skeleton } from './ui';
import { inr } from '../utils/format';

export function BrandSheet({ open, onClose, firm, range, current, onPick }: {
  open: boolean; onClose: () => void; firm: string; range: { from: string; to: string }; current: string | null; onPick: (brand: string) => void;
}) {
  const brands = useAsync(async () => {
    if (!open) return null;
    const rep = await reportRepo.grouped({ firm, range, fact: 'sales', groupBy: 'rootStockGroup', compareWith: 'none' });
    return (rep.rows || []).filter((r) => r.amount > 0 && r.name && r.name !== '(Ungrouped)').sort((a, b) => b.amount - a.amount);
  }, [open, firm, range.from, range.to]);
  const [q, setQ] = useState('');
  const rows = (brands.data || []).filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <BottomSheet open={open} onClose={onClose} title="Pick a brand">
      <div className="space-y-3">
        <SearchBar value={q} onChange={setQ} placeholder="Search brands" />
        {brands.loading ? <Skeleton rows={6} /> : brands.error ? <InlineError error={brands.error} onRetry={brands.reload} /> : rows.length === 0 ? <EmptyState title="No brand sold in this period" sub="Step the period back, or pick a longer one." /> : (
          <MCard>
            {rows.map((r) => (
              <ListRow key={r.name} title={r.name} tone={current === r.name ? 'purple' : 'ink'} right={inr(r.amount)} rightSub={current === r.name ? 'Chosen' : undefined} onClick={() => onPick(r.name)} />
            ))}
          </MCard>
        )}
      </div>
    </BottomSheet>
  );
}
