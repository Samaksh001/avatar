import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { useCompany } from '../../app/company';
import { reportRepo, type ProductSalesGroup } from '../../data/repositories/reportRepo';
import type { FirmSelection } from '../../types';
import { inrFull, ymdToDisplay } from '../../utils/format';
import { PeriodBar } from '../../mobile/PeriodBar';
import { customPeriod, parseYmd, presetPeriod, rangeSoFar, type Period } from '../../mobile/period';
import { useCompanyKey } from '../../mobile/owner';
import { SendButtons, fileSafe } from '../export/SendButtons';
import { OpenBill, type OpenBillRef } from '../records/OpenBill';
import { Narration } from '../records/Narration';
import { inr, monthLabel, num, salesExcel, salesPdf, salesText, type SalesShown } from './productSalesFiles';

type View = 'months' | 'shops' | 'towns' | 'salesmen' | 'bills';
const VIEWS: { key: View; label: string }[] = [{ key: 'months', label: 'Month' }, { key: 'shops', label: 'Party' }, { key: 'towns', label: 'City' }, { key: 'salesmen', label: 'Salesman' }, { key: 'bills', label: 'Bills' }];
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const PAGE = 20;
const BILLS = 200;
type Only = { shop?: string; shopFirm?: string; town?: string; salesman?: string };

export function ProductSales({ firm, item, onShop, wide = false }: { firm: FirmSelection; item: string; onShop?: (name: string, firm: string) => void; wide?: boolean }) {
  const keyFor = useCompanyKey();
  const [only, setOnly] = useState<Only>({});
  const [bill, setBill] = useState<OpenBillRef | null>(null);
  const [period, setPeriod] = useState<Period>(() => presetPeriod('thisFY'));
  const [view, setView] = useState<View>('months');
  const [shown, setShown] = useState(PAGE);
  const range = rangeSoFar(period);
  const askFirm = (only.shopFirm ? keyFor(only.shopFirm) : firm) as FirmSelection;
  const res = useAsync(() => reportRepo.productSales({ firm: askFirm, item, range, shop: only.shop, town: only.town, salesman: only.salesman, bills: BILLS }),
    [askFirm, item, range.from, range.to, only.shop, only.town, only.salesman]);
  const d = res.data;
  const pick = (v: View) => { setView(v); setShown(PAGE); };
  const openMonth = (key: string) => {
    const first = parseYmd(`${key}01`); const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    setPeriod(customPeriod(`${key}01`, `${key}${String(last).padStart(2, '0')}`)); pick(only.shop ? 'bills' : 'shops');
  };
  const openRow = (r: ProductSalesGroup) => {
    if (view === 'months') { openMonth(r.key); return; }
    if (view === 'shops') { setOnly((o) => ({ ...o, shop: r.name, shopFirm: r.firm })); pick('bills'); return; }
    setOnly((o) => ({ ...o, [view === 'towns' ? 'town' : 'salesman']: r.name })); pick(only.shop ? 'bills' : 'shops');
  };
  const chips = (['town', 'salesman', 'shop'] as const).filter((k) => only[k]);
  const drop = (k: 'shop' | 'town' | 'salesman') => {
    setOnly((o) => ({ ...o, [k]: undefined, ...(k === 'shop' ? { shopFirm: undefined } : {}) }));
    pick(k === 'shop' ? 'shops' : k === 'town' ? 'towns' : 'salesmen');
  };
  const dates = `${ymdToDisplay(range.from)} to ${ymdToDisplay(range.to)}`;
  const shownNow = (): SalesShown => ({ d: d!, when: dates, what: chips.map((k) => only[k]).join(' · '), firmName: useCompany.getState().profile.app.name });
  const hint = view === 'bills' ? ` Tap a bill to open it.${d && d.bills.length >= BILLS ? ` The latest ${BILLS} bills.` : ''}`
    : ` Tap a ${view === 'months' ? 'month' : view === 'shops' ? 'party' : view === 'towns' ? 'city' : 'salesman'} to see its ${view === 'shops' || only.shop ? 'bills' : 'parties'}.`;
  const unit = d?.unit ? ` ${d.unit}` : '';
  const rows: ProductSalesGroup[] = !d || view === 'bills' ? [] : view === 'months' ? [...d.months].reverse() : d[view];
  const most = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const total = view === 'bills' ? d?.bills.length || 0 : rows.length;
  const line = 'block w-full border-b border-[var(--border-soft)] px-4 py-3 text-left last:border-0';

  return (
    <section className="space-y-3">
      <h3 className="text-[14px] font-semibold text-[var(--text-2)]">Sales of this product</h3>
      <PeriodBar value={period} onChange={(p) => { setPeriod(p); setShown(PAGE); }} />
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((k) => <button key={k} type="button" aria-label={`Remove ${only[k]}`} onClick={() => drop(k)} className="flex min-h-10 max-w-full items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 text-[13px] font-semibold text-[var(--accent-text)]"><span className="break-words">{only[k]}</span><span aria-hidden="true">✕</span></button>)}
          {only.shop && onShop && <button type="button" onClick={() => onShop(only.shop!, only.shopFirm || '')} className="min-h-10 px-1 text-[13px] font-semibold text-[var(--accent-text)]">Open this party ›</button>}
        </div>
      )}
      {res.loading ? <div role="status" className="h-40 animate-pulse rounded-[var(--r-lg)] bg-[var(--surface-3)]"><span className="sr-only">Loading sales</span></div>
        : res.error || !d ? (
          <div className="rounded-[var(--r-lg)] border border-[var(--border-soft)] px-4 py-5 text-center"><p className="text-[13.5px] text-[var(--text-2)]">{res.error || 'Sales could not be shown.'}</p><button type="button" onClick={res.reload} className="min-h-11 px-3 text-[13.5px] font-semibold text-[var(--accent-text)]">Try again</button></div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {([['Sold', `${num(d.total.qty)}${unit}`], ['Sales', inr(d.total.value)], ['Parties', num(d.total.shops)], ['Bills', num(d.total.bills)]] as const).map(([k, v]) => (
                <div key={k} className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-3.5 py-2.5"><div className="text-[12px] text-[var(--text-3)]">{k}</div><div className="text-[18px] font-semibold tabular-nums text-[var(--text)]">{v}</div></div>
              ))}
            </div>
            <div role="tablist" aria-label="Show sales by" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {VIEWS.map((v) => (
                <button key={v.key} type="button" role="tab" aria-selected={view === v.key} onClick={() => pick(v.key)}
                  className={`min-h-11 shrink-0 rounded-full border px-3.5 text-[13.5px] font-semibold ${view === v.key ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>{v.label}</button>
              ))}
            </div>
            {!total ? <p className="px-1 py-3 text-[13.5px] text-[var(--text-3)]">No sales of this product in these dates.</p> : (
              <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
                {view === 'bills' ? d.bills.slice(0, shown).map((b) => (
                  <button key={`${b.firm}-${b.voucherId}`} type="button" onClick={() => setBill({ firm: b.firm, id: b.voucherId, title: b.no })} className={`${line} active:bg-[var(--surface-3)]`}>
                    <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words text-[14.5px] font-semibold text-[var(--text)]">{b.party}</span><span className="shrink-0 text-[14.5px] font-semibold tabular-nums">{inr(b.value)}</span></div>
                    <div className="mt-0.5 flex justify-between gap-3 text-[12.5px] text-[var(--text-3)]"><span className="break-words">{ymdToDisplay(b.date)} · {b.no}{b.isReturn ? ' · return' : ''}</span><span className="shrink-0 tabular-nums">{num(b.qty)}{unit}{b.qty ? ` at ${inrFull(Math.round((b.value / b.qty) * 100) / 100)}` : ''}</span></div>
                    <Narration text={b.narration} />
                  </button>
                )) : rows.slice(0, shown).map((r) => {
                  const name = view === 'months' ? monthLabel(r.key) : r.name;
                  const more = view === 'months' ? `${count(r.shops, 'party', 'parties')} · ${count(r.bills, 'bill')}` : view === 'shops' ? `${r.town || ''}${r.last ? ` · last ${ymdToDisplay(r.last)}` : ''}` : `${count(r.shops, 'party', 'parties')} · ${count(r.bills, 'bill')}`;
                  const body = (
                    <>
                      <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words text-[14.5px] font-semibold text-[var(--text)]">{name}</span><span className="shrink-0 text-[14.5px] font-semibold tabular-nums text-[var(--text)]">{inr(r.value)}</span></span>
                      <span className="mt-0.5 flex justify-between gap-3 text-[12.5px] text-[var(--text-3)]"><span className="break-words">{more}</span><span className="shrink-0 tabular-nums">{num(r.qty)}{unit}</span></span>
                      <span aria-hidden="true" className="mt-1.5 block h-1 overflow-hidden rounded-full bg-[var(--surface-3)]"><span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${(Math.max(0, r.value) / most) * 100}%` }} /></span>
                    </>
                  );
                  return <button key={r.key} type="button" onClick={() => openRow(r)} className={`${line} active:bg-[var(--surface-3)]`}>{body}</button>;
                })}
                {total > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="min-h-12 w-full border-t border-[var(--border-soft)] text-[13.5px] font-semibold text-[var(--accent-text)]">Show {Math.min(PAGE, total - shown)} more of {total.toLocaleString('en-IN')}</button>}
              </div>
            )}
            <p className="px-1 text-[12px] text-[var(--text-4)]">Before GST, less returns.{total ? hint : ''}{d.lastSold ? ` Last sold ${ymdToDisplay(d.lastSold)}.` : ''}</p>
            {total > 0 && <SendButtons pdf={() => salesPdf(shownNow())} fileName={`Sales ${fileSafe(item)} ${ymdToDisplay(range.to)}.pdf`} shareText={`${item} · sales ${dates}`} text={() => salesText(shownNow())} excel={wide ? () => salesExcel(shownNow()) : undefined} />}
          </>
        )}
      <OpenBill bill={bill} wide={wide} onClose={() => setBill(null)} />
    </section>
  );
}
