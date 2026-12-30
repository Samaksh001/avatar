import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { hierarchyRepo } from '../../data/repositories';
import type { HierarchyType, HierarchyGroupNode, HierarchyLeafNode } from '../../types/hierarchy';
import type { DateRange, FirmSelection } from '../../types';
import { inr } from '../../pages/retailer360/Retailer360Page';

export interface HierarchyRowProps {
  node: HierarchyGroupNode;
  depth: number;
  firm: FirmSelection;
  type: HierarchyType;
  fact: string;
  range: DateRange | null;
  showQty?: boolean;
  onSelectGroup?: (node: HierarchyGroupNode, path: string) => void;
  onSelectLeaf?: (node: HierarchyLeafNode, path: string) => void;
  selected?: Set<string>;
}

export function HierarchyRow({ node, depth, firm, type, fact, range, showQty, onSelectGroup, onSelectLeaf, selected }: HierarchyRowProps) {
  const [expanded, setExpanded] = useState(false);
  const { data, loading } = useAsync(
    () => (expanded ? hierarchyRepo.children(firm, type, node.name, fact, range) : Promise.resolve(null)),
    [expanded, firm, type, node.name, fact, range],
  );
  const isSelected = selected?.has(node.name);
  return (
    <>
      <tr className={`border-b border-[var(--border)] last:border-0 ${isSelected ? 'bg-[var(--accent-soft)]' : ''}`}>
        <td className="px-2 py-1.5">
          <div className="flex items-center gap-1.5" style={{ paddingLeft: depth * 18 }}>
            {node.hasChildren ? (
              <button className="w-4 shrink-0 text-[var(--text-4)] hover:text-[var(--text-2)]" onClick={() => setExpanded((e) => !e)} aria-label={expanded ? 'Collapse' : 'Expand'}>
                {expanded ? '▼' : '▶'}
              </button>
            ) : <span className="inline-block w-4 shrink-0" />}
            <button className="break-words text-left hover:underline" onClick={() => onSelectGroup?.(node, node.name)} title={`${node.descendantCount} sub-group(s) below`}>
              {node.name}
            </button>
            {node.childrenCount > 0 && <span className="chip shrink-0 border border-[var(--border)] px-1.5 py-0 text-[10px] text-[var(--text-4)]">{node.childrenCount}</span>}
          </div>
        </td>
        <td className="px-2 py-1.5 text-right tabular-nums">{inr(node.amount)}</td>
        {showQty && <td className="px-2 py-1.5 text-right tabular-nums text-xs">{node.qty || '—'}</td>}
        <td className="px-2 py-1.5 text-right text-xs text-[var(--text-4)]">{node.voucherCount || '—'}</td>
      </tr>
      {expanded && loading && (
        <tr><td colSpan={showQty ? 4 : 3} className="px-2 py-1.5 text-xs text-[var(--text-4)]" style={{ paddingLeft: (depth + 1) * 18 }}>Loading…</td></tr>
      )}
      {expanded && data?.groups.map((g) => (
        <HierarchyRow key={g.name} node={g} depth={depth + 1} firm={firm} type={type} fact={fact} range={range} showQty={showQty} onSelectGroup={onSelectGroup} onSelectLeaf={onSelectLeaf} selected={selected} />
      ))}
      {expanded && data?.leaves.map((l) => (
        <tr key={l.name} className={`border-b border-[var(--border)] last:border-0 ${selected?.has(l.name) ? 'bg-[var(--accent-soft)]' : ''}`}>
          <td className="px-2 py-1.5">
            <div className="flex items-center gap-1.5" style={{ paddingLeft: (depth + 1) * 18 }}>
              <span className="inline-block w-4 shrink-0" />
              <button className="break-words text-left text-[var(--text-2)] hover:underline" onClick={() => onSelectLeaf?.(l, l.name)}>{l.name}</button>
            </div>
          </td>
          <td className="px-2 py-1.5 text-right tabular-nums">{inr(l.amount)}</td>
          {showQty && <td className="px-2 py-1.5 text-right tabular-nums text-xs">{l.qty || '—'}</td>}
          <td className="px-2 py-1.5 text-right text-xs text-[var(--text-4)]">{l.voucherCount || '—'}</td>
        </tr>
      ))}
      {expanded && data && data.groups.length === 0 && data.leaves.length === 0 && (
        <tr><td colSpan={showQty ? 4 : 3} className="px-2 py-1.5 text-xs text-[var(--text-4)]" style={{ paddingLeft: (depth + 1) * 18 }}>No data in this group for the selected period.</td></tr>
      )}
    </>
  );
}
