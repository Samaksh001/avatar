import React, { useEffect, useState } from 'react';
import type { BookRef } from '../../data/repositories/accountsRepo';
import { inrDrCr, inrFull, ymdToShort } from '../../utils/format';
import { DataTable, type SimpleCol } from '../../components/tables/DataTable';


export const rs = (n: number | null | undefined) => (n === null || n === undefined || Math.abs(n) < 0.005 ? '—' : inrFull(n));
export const drcr = (n: number | null | undefined) => (n === null || n === undefined ? '—' : inrDrCr(n, { money: inrFull, zero: '—' }));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (ym: string) => (ym && ym.length >= 6 ? `${MONTHS[Number(ym.slice(4, 6)) - 1] || ym.slice(4, 6)} ${ym.slice(0, 4)}` : ym);
export const periodText = (p?: { from: string; to: string } | null) => {
  if (!p || (!p.from && !p.to)) return 'All dates';
  const from = p.from && p.from !== '00000000' ? ymdToShort(p.from) : 'the start';
  const to = p.to && p.to !== '99999999' ? ymdToShort(p.to) : 'the last sync';
  return `${from} to ${to}`;
};

export function useBook(firm: string) {
  const [book, setBook] = useState('');
  useEffect(() => { setBook(''); }, [firm]);
  return [book, setBook] as const;
}

export function BookPicker({ books, value, onChange }: { books?: BookRef[]; value: string; onChange: (key: string) => void }) {
  if (!books?.length) return null;
  if (books.length === 1) return <span className="text-xs text-[var(--text-3)]">Book: <b className="text-[var(--text)]">{books[0].firm}</b></span>;
  return (
    <label className="flex min-w-0 max-w-full items-center gap-2 text-xs text-[var(--text-3)]">
      Book
      <select className="input min-w-0 max-w-full truncate" value={value} onChange={(e) => onChange(e.target.value)} title="Each Tally company is worked out on its own, as in Tally.">
        {books.map((b) => (
          <option key={b.key} value={b.key}>{b.firm}{b.from ? ` (${ymdToShort(b.from)} to ${ymdToShort(b.to)})` : ''}</option>
        ))}
      </select>
    </label>
  );
}

/** Every company in its own row, shown when all firms are chosen. Click a company to open its book below. */
export function AllFirms<T extends { key: string; firm: string }>({ rows, open, onOpen, columns, totalRow, name, period, note }: {
  rows?: T[]; open: string; onOpen: (key: string) => void; columns: SimpleCol<T>[]; totalRow?: Partial<Record<string, React.ReactNode>>; name: string; period: string; note: React.ReactNode;
}) {
  if (!rows || rows.length < 2) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">All firms</h3>
      <DataTable<T> exportName={name} exportFirm="All firms" exportPeriod={period} rows={rows} rowKey={(r) => r.key} onRowClick={(r) => onOpen(r.key)} totalRow={totalRow}
        columns={[{ key: 'firm', header: 'Company', render: (r) => <span className={r.key === open ? 'font-semibold' : 'text-[var(--accent-text)]'}>{r.firm}{r.key === open ? ' (open below)' : ''}</span> }, ...columns]} />
      <p className="text-xs text-[var(--text-3)]">{note}</p>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-[var(--border)]" role="tablist">
      {options.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={o.id === value} onClick={() => onChange(o.id)}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-sm font-semibold transition-colors ${o.id === value ? 'border-[var(--accent)] text-[var(--text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text)]'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'good' | 'bad' }) {
  const color = tone === 'good' ? 'var(--success, #15803d)' : tone === 'bad' ? 'var(--danger, #b91c1c)' : 'var(--text)';
  return (
    <div className="card p-3">
      <div className="text-xs text-[var(--text-3)]">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums" style={{ color }}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-[var(--text-3)]">{sub}</div>}
    </div>
  );
}

export function Note({ children }: { children: React.ReactNode }) {
  return <div className="card p-3 text-xs leading-5 text-[var(--text-3)]">{children}</div>;
}

export function OutsideBookNote({ period, bookFrom, bookTo }: { period?: { from: string; to: string }; bookFrom?: string; bookTo?: string }) {
  if (!period || !bookFrom || !bookTo) return null;
  const from = period.from && period.from !== '00000000' ? period.from : '';
  const to = period.to && period.to !== '99999999' ? period.to : '';
  if ((!from || from <= bookTo) && (!to || to >= bookFrom)) return null;
  return <Note>This book has vouchers from {ymdToShort(bookFrom)} to {ymdToShort(bookTo)}, outside the period chosen at the top. Pick another book or change the period.</Note>;
}
