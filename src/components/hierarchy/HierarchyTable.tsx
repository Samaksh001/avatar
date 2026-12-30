import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { hierarchyRepo } from '../../data/repositories';
import { Loading, ErrorState } from '../common/States';
import { HierarchyRow } from './HierarchyRow';
import type { HierarchyType, HierarchyGroupNode, HierarchyLeafNode } from '../../types/hierarchy';
import type { DateRange, FirmSelection } from '../../types';
import { inr } from '../../pages/retailer360/Retailer360Page';

export interface HierarchyTableProps {
  firm: FirmSelection;
  type: HierarchyType;
  fact: string; 
  range: DateRange | null;
  showQty?: boolean;
  onSelectGroup?: (node: HierarchyGroupNode, path: string) => void;
  onSelectLeaf?: (node: HierarchyLeafNode, path: string) => void;
  selected?: Set<string>;
  startGroup?: string;
}

export function HierarchyTable({ firm, type, fact, range, showQty, onSelectGroup, onSelectLeaf, selected, startGroup }: HierarchyTableProps) {
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => (startGroup ? hierarchyRepo.children(firm, type, startGroup, fact, range) : hierarchyRepo.roots(firm, type, fact, range)),
    [firm, type, fact, range, startGroup],
  );
  const rootRows = (data?.groups || []).filter((g) => !search.trim() || g.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="space-y-2">
      <input className="input w-64 text-sm" placeholder={`Search ${type === 'stockGroup' ? 'stock groups' : 'salesman / ledger groups'}…`} value={search} onChange={(e) => setSearch(e.target.value)} />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="card overflow-hidden p-0">
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[var(--surface)]">
                <tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-2 py-2">Group</th>
                  <th className="px-2 py-2 text-right">Amount</th>
                  {showQty && <th className="px-2 py-2 text-right">Qty</th>}
                  <th className="px-2 py-2 text-right">Vouchers</th>
                </tr>
              </thead>
              <tbody>
                {rootRows.map((g) => (
                  <HierarchyRow key={g.name} node={g} depth={0} firm={firm} type={type} fact={fact} range={range} showQty={showQty} onSelectGroup={onSelectGroup} onSelectLeaf={onSelectLeaf} selected={selected} />
                ))}
                {(data.leaves || []).filter((l) => !search.trim() || l.name.toLowerCase().includes(search.trim().toLowerCase())).map((l) => (
                  <tr key={l.name} className={`border-b border-[var(--border)] last:border-0 ${selected?.has(l.name) ? 'bg-[var(--accent-soft)]' : ''}`}>
                    <td className="px-2 py-1.5"><button className="break-words text-left text-[var(--text-2)] hover:underline" onClick={() => onSelectLeaf?.(l, l.name)}>{l.name}</button></td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{inr(l.amount)}</td>
                    {showQty && <td className="px-2 py-1.5 text-right tabular-nums text-xs">{l.qty || '—'}</td>}
                    <td className="px-2 py-1.5 text-right text-xs text-[var(--text-4)]">{l.voucherCount || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rootRows.length === 0 && (data.leaves || []).length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No matching groups.</div>}
        </div>
      )}
    </div>
  );
}
