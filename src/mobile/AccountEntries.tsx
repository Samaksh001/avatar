import React, { useState } from 'react';
import { displayDate, inrDrCr, inrExact } from '../utils/format';
import { ListRow } from './ui';
import { ShowMore, useShowMore } from './owner';
import type { StatementLine } from './statementPdf';

export const entryLabel = (l: { voucherType?: string; voucherNo?: string }) => [l.voucherType, l.voucherNo].filter(Boolean).join(' ') || 'Entry';

export function EntryAmount({ debit, credit }: { debit: number; credit: number }) {
  return debit ? <span className="text-[var(--ok)]">{inrExact(debit)}</span> : <span className="text-[var(--bad)]">−{inrExact(credit)}</span>;
}
export const Remaining = ({ balance }: { balance: number }) => <span className="text-[13px] font-medium text-[var(--text-2)]">({inrDrCr(balance)})</span>;

export function BalanceBar({ label, balance, className = '' }: { label: string; balance: number; className?: string }) {
  return (
    <div className={`flex min-h-12 items-center justify-between gap-3 bg-[var(--surface-2)] px-4 py-2.5 ${className}`}>
      <span className="text-[14.5px] font-semibold text-[var(--text-2)]">{label}</span>
      <span className="text-[16px] font-bold tabular-nums text-[var(--text)]">{inrDrCr(balance)}</span>
    </div>
  );
}

export function AccountEntries<L extends StatementLine>({ lines, opening, onOpen }: { lines: L[]; opening: number; onOpen: (line: L) => void }) {
  const [oldest, setOldest] = useState(false);
  const list = React.useMemo(() => (oldest ? lines : [...lines].reverse()), [lines, oldest]);
  const page = useShowMore(list);
  const start = <BalanceBar label="Opening balance" balance={opening} className="border-b border-[var(--border-soft)] last:border-0" />;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-[13px] font-semibold text-[var(--text-2)]">{lines.length.toLocaleString('en-IN')} entr{lines.length === 1 ? 'y' : 'ies'}</span>
        <button type="button" onClick={() => setOldest((v) => !v)} className="min-h-10 text-[13px] font-semibold text-[var(--accent-text)]">{oldest ? 'Oldest first' : 'Latest first'}</button>
      </div>
      <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
        {oldest && start}
        {page.visible.map((l, i) => (
          <ListRow key={`${l.voucherId}-${i}`} title={entryLabel(l)} subtitle={displayDate(l.date)} note={l.narration}
            right={<EntryAmount debit={l.debit} credit={l.credit} />} rightSub={<Remaining balance={l.balance} />}
            onClick={l.voucherId ? () => onOpen(l) : undefined} />
        ))}
        {!oldest && page.more <= 0 && start}
      </div>
      <ShowMore more={page.more} onClick={page.showMore} />
    </div>
  );
}
