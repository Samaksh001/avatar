import React from 'react';
import { inrExact } from '../../utils/format';

export interface KindTotal { kind: string; count: number; amount: number }

/** One total for each kind of voucher. Sales, receipts and payments are different money, so they are never added together. */
export function KindTotals({ rows }: { rows?: KindTotal[] }) {
  if (!rows?.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {rows.map((k) => (
        <div key={k.kind} className="rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <div className="text-xs text-[var(--text-3)]">{k.kind} · {k.count.toLocaleString('en-IN')}</div>
          <div className="text-sm font-semibold tabular-nums text-[var(--text)]">{inrExact(k.amount)}</div>
        </div>
      ))}
    </div>
  );
}
