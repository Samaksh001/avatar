import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { retailerRepo, type ShopAccountBill, type ShopAccountResponse } from '../../data/repositories/retailerRepo';
import { inrDrCr, inrFull as inr, ymdToDisplay } from '../../utils/format';
import { SendButtons } from '../export/SendButtons';
import { OpenBill, type OpenBillRef } from '../records/OpenBill';
import { accountExcel, accountFileName, accountPdf, accountText, days, isCredit, monthName, monthRows, overdueNow, side, type AccountPart } from './shopAccountFiles';
import { Narration } from '../records/Narration';

type View = 'ageing' | 'bills' | 'months';
const plain = (n: number) => Math.round(Math.abs(n)).toLocaleString('en-IN');
const card = 'overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] shadow-[var(--sh-1)]';

type OpenFn = (b: OpenBillRef) => void;
const billRef = (b: ShopAccountBill): OpenBillRef => ({ firm: b.firm, id: b.voucherId, title: b.bill });
const entryName = (e: { type: string; no: string }) => `${e.type} ${e.no}`.trim() || 'Entry';
const slabKey = (n: number) => (n < 30 ? 'd0' : n < 60 ? 'd30' : n < 90 ? 'd60' : 'd90');
const Arrow = ({ open }: { open?: boolean }) => <svg aria-hidden="true" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-[var(--text-4)] ${open ? 'rotate-90' : ''}`}><path d="M9 6l6 6-6 6" /></svg>;

function Line({ title, sub, value, note, narration, onClick }: { title: string; sub: string; value: React.ReactNode; note?: React.ReactNode; narration?: string; onClick?: () => void }) {
  return (
    <button type="button" disabled={!onClick} onClick={onClick} className="flex min-h-12 w-full items-center gap-2 border-t border-[var(--border-soft)] bg-[var(--surface-2)] px-4 py-2 text-left active:bg-[var(--surface-3)] disabled:active:bg-[var(--surface-2)]">
      <span className="min-w-0 flex-1"><span className="block break-words text-[13.5px] font-medium text-[var(--text)]">{title}</span><span className="block text-[12px] text-[var(--text-3)]">{sub}</span><Narration text={narration} /></span>
      <span className="shrink-0 text-right"><span className="block text-[13.5px] font-semibold tabular-nums text-[var(--text)]">{value}</span>{note && <span className="block text-[12px]">{note}</span>}</span>
      {onClick ? <Arrow /> : <span className="w-3.5 shrink-0" />}
    </button>
  );
}

export function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-full border border-[var(--border-soft)] bg-[var(--surface-2)] p-1">
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}
          className={`min-h-10 min-w-0 flex-1 whitespace-nowrap rounded-full px-2 text-[13px] font-semibold ${value === o.key ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-2)]'}`}>{o.label}</button>
      ))}
    </div>
  );
}

function Ageing({ d, onOpen }: { d: ShopAccountResponse; onOpen: OpenFn }) {
  const [by, setBy] = useState<'bill' | 'due'>('bill');
  const [at, setAt] = useState('');
  const a = by === 'bill' ? d.byBill : d.byDue;
  const rows = [
    ...(by === 'due' ? [{ key: 'notDue', label: 'Not due yet', value: a.notDue, tone: 'var(--ok)' }] : []),
    { key: 'd0', label: 'Under 30 days', value: a.d0, tone: 'var(--info)' },
    { key: 'd30', label: '30 to 60 days', value: a.d30, tone: 'var(--warn)' },
    { key: 'd60', label: '60 to 90 days', value: a.d60, tone: 'var(--warn)' },
    { key: 'd90', label: 'Over 90 days', value: a.d90, tone: 'var(--bad)' },
    { key: 'onAccount', label: 'On account', value: d.onAccount, tone: 'var(--text-4)' },
  ];
  const most = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const ageOf = (b: ShopAccountBill) => (by === 'bill' ? b.ageDays : b.overdueDays);
  const inSlab = (key: string) => d.bills.filter((b) => (by === 'due' && b.overdueDays <= 0 ? 'notDue' : slabKey(ageOf(b))) === key);
  const paid = d.entries.filter((e) => e.credit > 0).slice(-10).reverse();
  return (
    <div className="space-y-2.5">
      <Choice label="Method of ageing" value={by} onChange={setBy} options={[{ key: 'bill', label: 'By bill date' }, { key: 'due', label: 'By due date' }]} />
      <div className={card}>
        {rows.map((r) => {
          const bills = inSlab(r.key); const isAccount = r.key === 'onAccount'; const can = isAccount ? Math.abs(r.value) >= 0.5 : bills.length > 0; const open = can && at === r.key;
          return (
            <div key={r.key} className="border-b border-[var(--border-soft)]">
              <button type="button" aria-expanded={open} disabled={!can} onClick={() => setAt(open ? '' : r.key)} className="block w-full px-4 py-2.5 text-left active:bg-[var(--surface-3)] disabled:active:bg-transparent">
                <span className="flex items-center justify-between gap-3">
                  <span className="text-[14px] text-[var(--text-2)]">{r.label}{bills.length > 0 && <span className="text-[12px] text-[var(--text-4)]"> · {bills.length} bill{bills.length === 1 ? '' : 's'}</span>}</span>
                  <span className="flex items-center gap-1.5 text-[15px] font-semibold tabular-nums text-[var(--text)]">{inr(r.value)}{can ? <Arrow open={open} /> : <span className="w-3.5" />}</span>
                </span>
                <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]"><span className="block h-full rounded-full" style={{ width: `${(Math.abs(r.value) / most) * 100}%`, background: r.tone }} /></span>
              </button>
              {open && !isAccount && bills.map((b) => <Line key={`${b.bill}-${b.date}`} title={b.bill} narration={b.narration} sub={`Bill ${ymdToDisplay(b.date)} · due ${ymdToDisplay(b.dueDate)}`} value={inr(b.pending)} note={r.key === 'notDue' ? undefined : <span className="text-[var(--text-3)]">{days(ageOf(b))}</span>} onClick={b.voucherId ? () => onOpen(billRef(b)) : undefined} />)}
              {open && isAccount && (
                <>
                  <p className="border-t border-[var(--border-soft)] bg-[var(--surface-2)] px-4 py-2.5 text-[12.5px] text-[var(--text-3)]">The part of the balance not put against any bill in Tally.{paid.length > 0 && ' Latest payments and credits of this shop:'}</p>
                  {paid.map((e, i) => <Line key={i} title={entryName(e)} narration={e.narration} sub={ymdToDisplay(e.date)} value={<span className="text-[var(--bad)]">−{inr(e.credit)}</span>} note={e.balance == null ? undefined : <span className="font-medium tabular-nums text-[var(--text-2)]">({inrDrCr(e.balance, { money: inr })})</span>} onClick={e.voucherId ? () => onOpen({ firm: e.firm, id: e.voucherId, title: entryName(e) }) : undefined} />)}
                </>
              )}
            </div>
          );
        })}
        <div className="flex items-baseline justify-between px-4 py-3"><span className="text-[14px] font-semibold text-[var(--text)]">Total</span><span className="text-[17px] font-semibold tabular-nums text-[var(--text)]">{inr(d.total)}</span></div>
      </div>
      <p className="px-1 text-[12px] text-[var(--text-4)]">{by === 'bill' ? 'Days counted from the bill date.' : 'Days counted from the due date.'}</p>
    </div>
  );
}

function Totals({ d }: { d: ShopAccountResponse }) {
  return (
    <div className="space-y-1 border-t border-[var(--border)] px-4 py-3 text-[13.5px]">
      {([['Bills pending', d.pendingTotal], ['On account', d.onAccount]] as const).map(([k, v]) => <div key={k} className="flex justify-between text-[var(--text-3)]"><span>{k}</span><span className="tabular-nums">{inr(v)}</span></div>)}
      <div className="flex justify-between text-[15px] font-semibold text-[var(--text)]"><span>Balance</span><span className="tabular-nums">{inr(d.total)}{side(d.total)}</span></div>
    </div>
  );
}

function Bills({ d, wide, onOpen }: { d: ShopAccountResponse; wide: boolean; onOpen: OpenFn }) {
  const [newest, setNewest] = useState(false);
  const [all, setAll] = useState(false);
  const list = newest ? [...d.bills].reverse() : d.bills;
  const shown = all || wide ? list : list.slice(0, 15);
  const when = (b: ShopAccountBill) => (isCredit(b) ? <span className="text-[var(--ok)]">Credit, not set against a bill</span> : b.overdueDays > 0 ? <span className="font-semibold text-[var(--bad)]">{days(b.overdueDays)} overdue</span> : <span className="text-[var(--ok)]">Not due</span>);
  const parts = (b: ShopAccountBill) => b.parts.map((p, i) => (
    <button key={i} type="button" disabled={!p.voucherId} onClick={() => onOpen({ firm: p.firm, id: p.voucherId, title: entryName(p) })} className="flex min-h-10 items-center gap-1 text-left text-[12.5px] text-[var(--ok)]">{p.amount >= 0 ? `${inr(p.amount)} received` : `${inr(-p.amount)} added`} on {ymdToDisplay(p.date)}{p.voucherId ? <Arrow /> : null}</button>
  ));
  if (!d.bills.length) return <div className={card}><p className="px-4 py-5 text-center text-[13.5px] text-[var(--text-3)]">No bill is pending.</p><Totals d={d} /></div>;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-[13px] text-[var(--text-3)]">{d.bills.length} pending · <span className="font-semibold text-[var(--bad)]">{inr(overdueNow(d))} overdue</span>{d.onAccount < 0 && d.overdueTotal > 0 ? ' after money on account' : ''}</span>
        <button type="button" onClick={() => setNewest((v) => !v)} className="min-h-10 text-[13px] font-semibold text-[var(--accent-text)]">{newest ? 'Latest first' : 'Oldest first'}</button>
      </div>
      <div className={card}>
        {wide ? (
          <div className="overflow-x-auto"><table className="w-full text-[13.5px] tabular-nums">
            <thead><tr className="border-b border-[var(--border)] text-[12px] text-[var(--text-3)]">{['Date', 'Bill', 'Opening amount', 'Pending amount', 'Due on', 'Overdue'].map((h, i) => <th key={h} className={`px-4 py-2.5 font-semibold ${i === 2 || i === 3 || i === 5 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>{shown.map((b) => <tr key={`${b.bill}-${b.date}`} onClick={() => { if (b.voucherId) onOpen(billRef(b)); }} className={`border-b border-[var(--border-soft)] align-top ${b.voucherId ? 'cursor-pointer hover:bg-[var(--surface-2)]' : ''}`}><td className="px-4 py-2">{ymdToDisplay(b.date)}</td><td className="px-4 py-2 font-medium">{b.voucherId ? <button type="button" className="font-semibold text-[var(--accent-text)]">{b.bill}</button> : b.bill}<span className="block font-normal"><Narration text={b.narration} /></span><div onClick={(e) => e.stopPropagation()}>{parts(b)}</div></td><td className="px-4 py-2 text-right text-[var(--text-3)]">{inr(b.opening)}</td><td className="px-4 py-2 text-right font-semibold">{inr(b.pending)}</td><td className="px-4 py-2">{isCredit(b) ? '-' : ymdToDisplay(b.dueDate)}</td><td className="px-4 py-2 text-right">{when(b)}</td></tr>)}</tbody>
          </table></div>
        ) : shown.map((b) => (
          <div key={`${b.bill}-${b.date}`} className="border-b border-[var(--border-soft)]">
          <button type="button" disabled={!b.voucherId} onClick={() => onOpen(billRef(b))} className="flex w-full items-start gap-3 px-4 py-3 text-left active:bg-[var(--surface-3)] disabled:active:bg-transparent">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold text-[var(--text)]">{b.bill}</div>
              <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">Bill {ymdToDisplay(b.date)}</div>
              {!isCredit(b) && <div className="text-[12.5px] text-[var(--text-3)]">Due {ymdToDisplay(b.dueDate)}</div>}
              <Narration text={b.narration} />
            </div>
            <div className="shrink-0 text-right">
              <div className="text-[15px] font-semibold tabular-nums text-[var(--text)]">{inr(b.pending)}</div>
              {Math.abs(b.opening - b.pending) >= 1 && <div className="mt-0.5 text-[12px] tabular-nums text-[var(--text-4)]">of {inr(b.opening)}</div>}
              <div className="mt-0.5 text-[12.5px]">{when(b)}</div>
            </div>
            <span className="mt-1">{b.voucherId ? <Arrow /> : null}</span>
          </button>
          {b.parts.length > 0 && <div className="px-4 pb-1.5">{parts(b)}</div>}
          </div>
        ))}
        {!wide && list.length > 15 && <button type="button" onClick={() => setAll((v) => !v)} className="min-h-12 w-full text-[13.5px] font-semibold text-[var(--accent-text)]">{all ? 'Show fewer' : `Show all ${list.length} bills`}</button>}
        <Totals d={d} />
      </div>
      {!!d.unknownBills && d.onAccount >= 1 && <p className="mt-1.5 px-1 text-[12px] text-[var(--text-4)]">On account can include what is left of a bill older than the books in the app.</p>}
    </div>
  );
}

function Months({ d, onOpen }: { d: ShopAccountResponse; onOpen: OpenFn }) {
  const [at, setAt] = useState('');
  const m = d.months;
  const rows = monthRows(d);
  const most = Math.max(1, ...rows.map((r) => Math.max(r.debit, r.credit)));
  const cell = 'py-2.5 pl-1 pr-3 text-right tabular-nums';
  return (
    <div className={card}>
      <div className="px-4 pt-3" role="img" aria-label={`Debit and credit by month, April ${m.year}`}>
        <div className="flex h-24 items-end gap-1.5">
          {rows.map((r) => (
            <div key={r.month} className="flex h-full min-w-0 flex-1 items-end justify-center gap-0.5" title={`${monthName(r.month)}: debit ${inr(r.debit)}, credit ${inr(r.credit)}`}>
              <div className="w-2/5 max-w-5 rounded-t-[3px] bg-[var(--accent)]" style={{ height: `${(r.debit / most) * 100}%` }} />
              <div className="w-2/5 max-w-5 rounded-t-[3px] bg-[var(--ok)]" style={{ height: `${(r.credit / most) * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1.5 border-t border-[var(--border)] pt-1">{rows.map((r) => <span key={r.month} className="min-w-0 flex-1 text-center text-[10.5px] text-[var(--text-4)]">{monthName(r.month, true)}</span>)}</div>
        <div className="flex gap-4 py-2 text-[12px] text-[var(--text-3)]"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />Debit (bills)</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-[var(--ok)]" />Credit (received)</span></div>
      </div>
      <table className="w-full border-t border-[var(--border)] text-[13px]">
        <thead><tr className="border-b border-[var(--border)] text-[12px] text-[var(--text-3)]"><th className="py-2 pl-4 text-left font-semibold">{m.year}</th><th className={`${cell} font-semibold`}>Debit</th><th className={`${cell} font-semibold`}>Credit</th><th className={`${cell} font-semibold`}>Closing</th></tr></thead>
        <tbody>
          <tr className="border-b border-[var(--border-soft)] text-[var(--text-3)]"><td className="py-2.5 pl-4" colSpan={3}>Opening balance</td><td className={cell}>{plain(m.opening)}{side(m.opening)}</td></tr>
          {rows.map((r) => {
            const can = !!(r.debit || r.credit); const open = can && at === r.month; const name = monthName(r.month, true);
            return (
              <React.Fragment key={r.month}>
                <tr onClick={() => { if (can) setAt(open ? '' : r.month); }} className={`border-b border-[var(--border-soft)] ${can ? 'cursor-pointer active:bg-[var(--surface-3)]' : ''}`}>
                  <td className="pl-4 font-medium text-[var(--text)]">{can ? <button type="button" aria-expanded={open} aria-label={`${monthName(r.month)} entries`} className="flex min-h-11 items-center gap-1 font-medium">{name}<Arrow open={open} /></button> : <span className="flex min-h-11 items-center">{name}</span>}</td>
                  <td className={cell}>{r.debit ? plain(r.debit) : ''}</td><td className={cell}>{r.credit ? plain(r.credit) : ''}</td><td className={`${cell} font-medium`}>{r.closing == null ? '' : `${plain(r.closing)}${side(r.closing)}`}</td>
                </tr>
                {open && <tr><td colSpan={4} className="p-0">{d.entries.filter((e) => e.date.startsWith(r.month)).map((e, i) => <Line key={i} title={entryName(e)} narration={e.narration} sub={ymdToDisplay(e.date)} value={<span className={e.debit ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>{e.debit ? '' : '−'}{inr(e.debit || e.credit)}</span>} note={e.balance == null ? undefined : <span className="font-medium tabular-nums text-[var(--text-2)]">({inrDrCr(e.balance, { money: inr })})</span>} onClick={e.voucherId ? () => onOpen({ firm: e.firm, id: e.voucherId, title: entryName(e) }) : undefined} />)}</td></tr>}
              </React.Fragment>
            );
          })}
          <tr className="font-semibold text-[var(--text)]"><td className="py-3 pl-4">Total</td><td className={cell}>{plain(m.debit)}</td><td className={cell}>{plain(m.credit)}</td><td className={cell}>{plain(m.closing)}{side(m.closing)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

export function ShopAccount({ id, wide = false }: { id: string; wide?: boolean }) {
  const [view, setView] = useState<View>('ageing');
  const [bill, setBill] = useState<OpenBillRef | null>(null);
  const res = useAsync(() => retailerRepo.account(id), [id]);
  const d = res.data;
  if (res.loading && !d) return <div role="status" className="h-48 animate-pulse rounded-[var(--r-lg)] bg-[var(--surface-3)]"><span className="sr-only">Loading the account</span></div>;
  if (!d || !d.ok) {
    return (
      <div className={`${card} px-4 py-5 text-center`}>
        <p className="text-[13.5px] text-[var(--text-2)]">{d?.error || res.error || 'The account could not be shown.'}</p>
        <button type="button" onClick={res.reload} className="mt-1 min-h-11 px-3 text-[13.5px] font-semibold text-[var(--accent-text)]">Try again</button>
      </div>
    );
  }
  const asOf = <p className="px-1 text-[12px] text-[var(--text-4)]">From the synced Tally books. Days are counted to {ymdToDisplay(d.asOf)}.</p>;
  const WORD: Record<AccountPart, string> = { ageing: 'ageing', bills: 'bills pending', months: 'month by month account' };
  const sendFor = (part: AccountPart) => <SendButtons pdf={() => accountPdf(d, part)} fileName={`${accountFileName(d, part)}.pdf`} shareText={`${d.ledgerName} · ${WORD[part]} as on ${ymdToDisplay(d.asOf)}`} text={() => accountText(d, part)} excel={wide ? () => accountExcel(d, part) : undefined} />;
  const sheet = <OpenBill bill={bill} wide={wide} onClose={() => setBill(null)} />;
  if (wide) {
    return (
      <div className="space-y-4">
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <section className="space-y-2"><h3 className="text-sm font-semibold">Ageing</h3><Ageing d={d} onOpen={setBill} />{sendFor('ageing')}</section>
          <section className="space-y-2"><h3 className="text-sm font-semibold">Month by month</h3><Months d={d} onOpen={setBill} />{sendFor('months')}</section>
        </div>
        <section className="space-y-2"><h3 className="text-sm font-semibold">Bill to bill</h3><Bills d={d} wide onOpen={setBill} /><div className="max-w-md">{sendFor('bills')}</div></section>
        {asOf}
        {sheet}
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <Choice label="Account view" value={view} onChange={setView} options={[{ key: 'ageing', label: 'Ageing' }, { key: 'bills', label: 'Bill to bill' }, { key: 'months', label: 'Monthly' }]} />
      {view === 'ageing' ? <Ageing d={d} onOpen={setBill} /> : view === 'bills' ? <Bills d={d} wide={false} onOpen={setBill} /> : <Months d={d} onOpen={setBill} />}
      {asOf}
      {sendFor(view === 'bills' ? 'bills' : view === 'months' ? 'months' : 'ageing')}
      {sheet}
    </div>
  );
}
