import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { hierarchyRepo } from '../../data/repositories';
import { IconChevron, IconClose } from '../ui/Icons';
import type { HierarchyType, HierarchyGroupNode } from '../../types/hierarchy';

function GroupTreeNode({ node, depth, type, selected, onToggle }: {
  node: HierarchyGroupNode; depth: number; type: HierarchyType;
  selected: Set<string>; onToggle: (name: string) => void;
}) {
  const { firm, range } = useApp();
  const [expanded, setExpanded] = useState(false);
  const { data } = useAsync(
    () => (expanded ? hierarchyRepo.children(firm, type, node.name, 'sales', range) : Promise.resolve(null)),
    [expanded, firm, type, node.name, range],
  );
  const isChecked = selected.has(node.name);
  return (
    <div>
      <div className="flex items-center gap-1.5 py-1 text-sm" style={{ paddingLeft: depth * 14 }}>
        {node.hasChildren ? (
          <button type="button" onClick={() => setExpanded((e) => !e)} className="shrink-0 text-[var(--text-4)] hover:text-[var(--text-2)]">
            <IconChevron className={expanded ? 'rotate-90' : ''} width={12} height={12} />
          </button>
        ) : <span className="w-3 shrink-0" />}
        <label className="flex flex-1 items-center gap-1.5 cursor-pointer break-words">
          <input type="checkbox" className="accent-[var(--accent)] shrink-0" checked={isChecked} onChange={() => onToggle(node.name)} />
          <span className="break-words">{node.name}</span>
        </label>
        {node.childrenCount > 0 && <span className="text-[10px] text-[var(--text-4)] shrink-0">{node.childrenCount}</span>}
      </div>
      {expanded && (data?.groups || []).map((g) => (
        <GroupTreeNode key={g.name} node={g} depth={depth + 1} type={type} selected={selected} onToggle={onToggle} />
      ))}
      {expanded && (data?.leaves || []).length > 0 && (
        <p className="text-[10px] text-[var(--text-4)]" style={{ paddingLeft: (depth + 1) * 14 + 18 }}>
          {data!.leaves.length} ledger{data!.leaves.length === 1 ? '' : 's'} directly here
        </p>
      )}
    </div>
  );
}

export function GroupTreePicker({ field, label, selected, onChange }: {
  field: 'ledgerGroupAny' | 'stockGroupAny'; label: string; selected: string[]; onChange: (vals: string[]) => void;
}) {
  const { firm, range } = useApp();
  const [open, setOpen] = useState(false);
  const type: HierarchyType = field === 'stockGroupAny' ? 'stockGroup' : 'ledgerGroup';
  const { data, loading } = useAsync(() => (open ? hierarchyRepo.roots(firm, type, 'sales', range) : Promise.resolve(null)), [open, firm, type, range]);
  const selSet = new Set(selected);
  const toggle = (name: string) => onChange(selSet.has(name) ? selected.filter((v) => v !== name) : [...selected, name]);

  return (
    <div className="rounded-lg border border-[var(--border)]">
      <button className="flex w-full items-center justify-between px-3 py-2 text-sm" onClick={() => setOpen((o) => !o)}>
        <span className="font-medium text-[var(--text-2)]">{label}</span>
        <span className="flex items-center gap-2">
          {selected.length > 0 && <span className="chip bg-[var(--accent-soft-2)] text-[var(--accent-text)]">{selected.length}</span>}
          <IconChevron className={open ? 'rotate-90' : ''} width={14} height={14} />
        </span>
      </button>
      {open && (
        <div className="border-t border-[var(--border)] p-2">
          <p className="px-1 pb-1.5 text-[11px] text-[var(--text-4)]">Picking a group includes everything below it too — no need to also pick its sub-groups.</p>
          {selected.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1">
              {selected.map((v) => (
                <span key={v} className="chip bg-[var(--accent-soft)] text-[var(--accent-text)]">
                  {v}<button onClick={() => toggle(v)}><IconClose width={11} height={11} /></button>
                </span>
              ))}
            </div>
          )}
          <div className="max-h-64 overflow-y-auto">
            {loading && <p className="px-1 py-3 text-xs text-[var(--text-4)]">Loading…</p>}
            {!loading && (data?.groups || []).map((g) => (
              <GroupTreeNode key={g.name} node={g} depth={0} type={type} selected={selSet} onToggle={toggle} />
            ))}
            {!loading && (data?.groups || []).length === 0 && <p className="px-1 py-3 text-xs text-[var(--text-4)]">No groups found.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
