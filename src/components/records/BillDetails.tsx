import React from 'react';
import type { BillBreakup, VoucherDetail } from '../../types';
import { inrDrCr, inrExact } from '../../utils/format';

const two = (n: number, max = 2) => Math.abs(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: max });
const money = (n: number) => `${n < 0 ? '−' : ''}${two(n)}`;
const signed = money;
const pct = (n: number) => `${Number(n.toFixed(2))}%`;
const disc = (n: number) => (n ? `${Number.isInteger(n) ? n : (n < 0 ? '−' : '') + two(n, 4)} %` : '');
const figure = (n: number) => (n ? `${n < 0 ? '−' : ''}${two(n, 4)}` : '');

function Row({ name, value, strong }: { name: React.ReactNode; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? 'text-[15px] font-bold text-[var(--text)]' : 'text-[13.5px] text-[var(--text-2)]'}`}>
      <span className="min-w-0 break-words">{name}</span><span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

const COLS = 'grid grid-cols-[1.25fr_1fr_.65fr_.95fr_1.35fr] gap-x-1.5 sm:grid-cols-[minmax(0,3fr)_1.1fr_1fr_.6fr_.9fr_1.3fr]';
function Lines({ bill }: { bill: BillBreakup }) {
  return (
    <>
      <div className={`${COLS} border-b border-[var(--border-soft)] bg-[var(--surface-2)] px-3 py-1.5 text-right text-[12px] font-semibold text-[var(--text-3)]`}>
        <span className="hidden text-left sm:block">Name of item</span><span>Quantity</span><span>Rate</span><span className="text-left">per</span><span>Disc %</span><span>Amount</span>
      </div>
      {bill.lines.map((l, i) => (
        <div key={i} className={`${COLS} items-baseline border-b border-[var(--border-soft)] px-3 py-2 text-right text-[13px] tabular-nums text-[var(--text)]`}>
          <div className="col-span-5 min-w-0 text-left sm:col-span-1">
            <div className="break-words text-[13.5px] font-semibold">{l.name}</div>
            {(l.hsn || l.gst > 0) && <div className="text-[12px] text-[var(--text-3)]">{[l.hsn && `HSN ${l.hsn}`, l.gst > 0 && `GST ${pct(l.gst)}`].filter(Boolean).join(' · ')}</div>}
          </div>
          <span>{figure(l.qty)}</span><span className="font-semibold">{figure(l.rate)}</span><span className="truncate text-left text-[var(--text-3)]">{l.per || l.unit}</span><span>{disc(l.disc)}</span><span className="font-semibold">{money(l.amount)}</span>
        </div>
      ))}
    </>
  );
}

function GstTable({ tax }: { tax: NonNullable<BillBreakup['tax']> }) {
  const cell = 'px-2 py-1.5 text-right tabular-nums';
  return (
    <div>
      <div className="mb-1 px-1 text-[13px] font-semibold text-[var(--text-2)]">GST</div>
      <div className="overflow-x-auto rounded-[var(--r-md)] border border-[var(--border-soft)]">
        <table className="w-full text-[12.5px] text-[var(--text-2)]">
          <thead><tr className="border-b border-[var(--border-soft)] text-[12px] text-[var(--text-3)]">
            <th className="px-2 py-1.5 text-left font-semibold">HSN</th><th className={`${cell} font-semibold`}>Taxable</th><th className={`${cell} font-semibold`}>Rate</th>
            {tax.inter ? <th className={`${cell} font-semibold`}>IGST</th> : <><th className={`${cell} font-semibold`}>CGST</th><th className={`${cell} font-semibold`}>SGST</th></>}
          </tr></thead>
          <tbody>
            {tax.rows.map((r, i) => (
              <tr key={i} className="border-b border-[var(--border-soft)]">
                <td className="px-2 py-1.5">{r.hsn}</td><td className={cell}>{money(r.taxable)}</td><td className={cell}>{pct(r.rate)}</td>
                {tax.inter ? <td className={cell}>{money(r.igst)}</td> : <><td className={cell}>{money(r.cgst)}</td><td className={cell}>{money(r.sgst)}</td></>}
              </tr>
            ))}
            <tr className="font-semibold text-[var(--text)]"><td className="px-2 py-1.5">Total</td><td className={cell}>{money(tax.taxable)}</td><td className={cell} colSpan={tax.inter ? 2 : 3}>GST {money(tax.total)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function BillDetails({ detail }: { detail: Pick<VoucherDetail, 'items' | 'ledgerEntries' | 'bill' | 'voucher'> }) {
  const bill = detail.bill;
  if (bill) {
    const facts = [['Price level', bill.priceLevel], ['Goods ledger', bill.goodsLedger], ['Our GSTIN', bill.sellerGstin], ['Party GSTIN', bill.buyerGstin], ['Place of supply', bill.placeOfSupply], ['Terms', bill.terms], ['Ref no.', detail.voucher.ref], ['Ack no.', bill.ackNo], ['IRN', bill.irn]].filter(([, x]) => x);
    return (
      <div className="space-y-3">
        <div className="overflow-hidden rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--surface)]">
          <Lines bill={bill} />
          <div className="space-y-1.5 px-3 py-2.5">
            <Row name="Items total" value={money(bill.itemsTotal)} />
            {bill.charges.map((c, i) => <Row key={i} name={c.name} value={signed(c.amount)} />)}
            {Math.abs(bill.gap) >= 0.01 && <Row name="Not explained by the lines above" value={signed(bill.gap)} />}
            <div className="border-t border-[var(--border-soft)] pt-1.5"><Row strong name={<>Total{bill.qty ? <span className="text-[13px] font-normal text-[var(--text-3)]"> · {figure(bill.qty.n)} {bill.qty.unit}</span> : null}</>} value={`₹${two(bill.total)}`} /></div>
            <div className="text-[12.5px] text-[var(--text-3)]">{bill.words}</div>
          </div>
        </div>
        {bill.tax && <GstTable tax={bill.tax} />}
        {facts.length > 0 && (
          <dl className="space-y-1 rounded-[var(--r-md)] bg-[var(--surface-3)] px-3 py-2 text-[12.5px]">
            {facts.map(([k, x]) => <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-[var(--text-3)]">{k}</dt><dd className="min-w-0 break-all text-[var(--text-2)]">{x}</dd></div>)}
          </dl>
        )}
      </div>
    );
  }
  const items = detail.items || [];
  const entries = detail.ledgerEntries || [];
  return (
    <div className="space-y-3">
      {items.length > 0 && (
        <div className="overflow-hidden rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--surface)]">
          {items.map((it, i) => (
            <div key={i} className="flex items-baseline justify-between gap-3 border-b border-[var(--border-soft)] px-3 py-2 last:border-0">
              <div className="min-w-0 flex-1"><div className="break-words text-[13.5px] text-[var(--text)]">{it.name}</div><div className="text-[12.5px] tabular-nums text-[var(--text-3)]">{two(it.qty)} {it.unit || ''}{it.rate ? ` × ${two(it.rate)}` : ''}</div></div>
              <div className="shrink-0 text-[13.5px] font-semibold tabular-nums text-[var(--text)]">{inrExact(Math.abs(Number(it.amount) || 0))}</div>
            </div>
          ))}
        </div>
      )}
      {entries.length > 0 && (
        <div className="space-y-1.5 rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--surface)] px-3 py-2.5">
          {entries.map((e, i) => <Row key={i} name={e.ledger} value={inrDrCr(e.amount)} />)}
        </div>
      )}
    </div>
  );
}
