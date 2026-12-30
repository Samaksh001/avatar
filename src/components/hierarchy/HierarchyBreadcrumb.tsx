import React from 'react';

export function HierarchyBreadcrumb({ path, onJump }: { path: string; onJump?: (crumb: string, index: number) => void }) {
  const parts = path.split(' / ').filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs text-[var(--text-3)]">
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="text-[var(--text-4)]">/</span>}
          <button className={`hover:underline ${i === parts.length - 1 ? 'font-medium text-[var(--text)]' : ''}`} onClick={() => onJump?.(p, i)}>
            {p}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
}
