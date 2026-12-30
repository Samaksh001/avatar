import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { useApp } from '../../app/store';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { TableSkeleton, ErrorState } from '../../components/common/States';

export default function StatusHistory() {
  const { firm } = useApp();
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useAsync(
    () => piRepo.statusHistory({ firm, page, limit: 100 }),
    [firm, page],
  );

  const rows = (data as any)?.rows || [];

  if (loading) return <TableSkeleton rows={8} cols={6} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-[var(--text)]">Product Status History</h2>
        <p className="text-sm text-[var(--text-3)]">Log of all classification and status changes.</p>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-[var(--border)]">
            <tr>
              <th className="label px-4 py-2.5 text-left">Product</th>
              <th className="label px-4 py-2.5 text-left">Change</th>
              <th className="label px-4 py-2.5 text-left">From</th>
              <th className="label px-4 py-2.5 text-left">To</th>
              <th className="label px-4 py-2.5 text-left">By</th>
              <th className="label px-4 py-2.5 text-right">At</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h: any, i: number) => (
              <tr key={h.id} className="enter row-live border-b border-[var(--border-soft)]" style={{ '--enter-i': Math.min(i, 12) } as React.CSSProperties}>
                <td className="px-4 py-2.5 text-xs text-[var(--text-2)] max-w-[280px] break-words">{h.item_key?.split('::').slice(1).join('::')}</td>
                <td className="px-4 py-2.5"><span className="chip bg-[var(--surface-3)] text-[var(--text-2)] text-xs">{h.change_type}</span></td>
                <td className="px-4 py-2.5 text-[var(--text-3)] text-xs">{h.old_value || '—'}</td>
                <td className="px-4 py-2.5 font-medium">{h.new_value || '—'}</td>
                <td className="px-4 py-2.5 text-[var(--text-3)]">{h.changed_by}</td>
                <td className="px-4 py-2.5 text-right text-xs text-[var(--text-3)]">{h.changed_at?.slice(0, 16).replace('T', ' ')}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="py-8 text-center text-[var(--text-3)]">No history yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end gap-1 text-sm">
        <button className="btn-outline px-2 py-1 text-xs" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>← Prev</button>
        <span className="px-3 py-1">Page {page}</span>
        <button className="btn-outline px-2 py-1 text-xs" onClick={() => setPage((p) => p + 1)} disabled={rows.length < 100}>Next →</button>
      </div>
    </div>
  );
}
