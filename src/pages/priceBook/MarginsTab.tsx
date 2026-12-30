import React, { useEffect, useMemo, useState } from 'react';
import { get, post } from './api';
import type { PbBook } from './model';
import { Btn, Empty, Pill, Seg, Spinner, toast } from './ui';
import RaiseMargin from './RaiseMargin';
import { FirmSeg } from '../expenses/look';
import { useTopBarFirm3 } from '../expenses/topBar';
import { useCompany } from '../../app/company';

const useBrandName = () => useCompany((s) => (s.profile.brand.mode === 'match' ? s.profile.brand.name : '')) || 'Price book';

interface Agg { key: string; label?: string; own?: boolean; sales: number; coveredSales: number; uncoveredSales: number; unitMismatchSales: number; cost: number; profit: number; qty: number; lines: number; marginPct: number | null; markupPct: number | null; belowListPct: number | null; sheetMarginPct?: number | null; billVsSheetPct?: number | null; underListPct?: number | null; billCostPct?: number | null; baseCost?: number; freight?: number; credit?: number; billMarginPct?: number | null; saleRate?: number | null; costRate?: number | null; billRate?: number | null; listRate?: number | null; sheet?: string; section?: string; firm?: string; tallyName?: string; reason?: string; source?: string }
interface Inward { firm: string; label: string; purchases: number; freight: number; freightPct: number | null; freightLedgers: { ledger: string; amount: number; inRunningCosts: boolean }[]; mixedLedgers: { ledger: string; amount: number }[]; credits: number; creditByBrand: { brand: string; amount: number; bought: number; pct: number | null }[] }
interface Drill { by: string; key: string; months: Agg[]; bills: { item: string; date: string; supplier: string; firm: string; qty: number; rate: number | null; amount: number }[] }
interface RunningCosts { firms: Record<string, { pct: number | null }> }
interface Margins {
  inward?: Inward[]; inwardPeriod?: { from: string; to: string }; drill?: Drill | null; loading?: string[];
  period: { from: string; to: string }; books: string[]; dealerList: { id: number; name: string } | null;
  total: Agg & { coveragePct: number | null };
  bySource: Agg[]; byFirm: Agg[]; bySheet: Agg[]; bySection: Agg[]; byProduct: Agg[]; bySalesman: Agg[]; byParty: Agg[]; byMonth: Agg[];
  excluded: Agg[]; uncovered: Agg[]; lossMakers: Agg[]; odd: Agg[];
  brand?: string | null; otherBrands?: Agg | null;
  schemes?: { total: number; byBrand: { brand: string; amount: number }[]; bySupplier: { supplier: string; ledger: string; amount: number; vouchers: number }[]; note: string } | null;
}
type Period = 'month' | 'last' | 'fy' | 'q' | 'custom';
type By = 'bySheet' | 'bySection' | 'byProduct' | 'bySalesman' | 'byMonth' | 'byParty';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function range(p: Period, custom: { from: string; to: string }) {
  const now = new Date();
  if (p === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
  if (p === 'last') return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
  if (p === 'q') return { from: iso(new Date(now.getTime() - 90 * 864e5)), to: iso(now) };
  if (p === 'fy') { const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1; return { from: `${y}-04-01`, to: iso(now) }; }
  return custom;
}
const lakh = (n: number | null | undefined) => {
  if (n == null) return '—';
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(2)} cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
};
const pctTone = (m: number | null) => (m == null ? 'var(--text-3)' : m < 0 ? 'var(--bad)' : m < 8 ? 'var(--warn)' : 'var(--ok)');
const day = (ymd: string) => new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function MarginsTab({ book, onLinks, onBookChanged }: { book: PbBook; onLinks: () => void; onBookChanged?: () => void }) {
  const [period, setPeriod] = useState<Period>('fy');
  const [custom, setCustom] = useState(() => range('q', { from: '', to: '' }));
  const [firm, setFirm] = useTopBarFirm3();
  const brand = useBrandName();
  const [data, setData] = useState<Margins | null>(null);
  const [busy, setBusy] = useState(false);
  const [by, setBy] = useState<By>('bySheet');
  const [q, setQ] = useState('');
  const [panel, setPanel] = useState<'loss' | 'odd' | 'left' | 'own' | null>(null);
  const [others, setOthers] = useState<Margins | null>(null);
  const [othersBusy, setOthersBusy] = useState(false);
  const [brandOpen, setBrandOpen] = useState<string | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const r = range(period, custom);
  const qs = `?from=${r.from}&to=${r.to}&firm=${encodeURIComponent(firm)}${data?.dealerList ? `&listId=${data.dealerList.id}` : ''}`;

  useEffect(() => {
    let live = true;
    setBusy(true); setOthers(null);
    get<Margins>(`/margins${qs}`).then((d) => { if (live) setData(d); }).catch((e) => toast((e as Error).message, 'bad')).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [r.from, r.to, firm]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rc, setRc] = useState<RunningCosts | null>(null);
  useEffect(() => {
    let live = true; setRc(null);
    get<RunningCosts>(`/running-costs?from=${r.from}&to=${r.to}`).then((d) => { if (live) setRc(d); }).catch(() => {});
    return () => { live = false; };
  }, [r.from, r.to]);
  const rcPct = rc?.firms?.[firm]?.pct ?? null;
  const [drill, setDrill] = useState<{ by: By; key: string; label: string } | null>(null);
  useEffect(() => { setDrill(null); }, [r.from, r.to, firm, by]);

  const loadOthers = async () => {
    setOthersBusy(true);
    try { setOthers(await get<Margins>(`/margins${qs}&traded=1`)); } catch (e) { toast((e as Error).message, 'bad'); } finally { setOthersBusy(false); }
  };

  const rows = useMemo(() => {
    const list = (data?.[by] || []) as Agg[];
    const t = q.trim().toLowerCase();
    return t ? list.filter((x) => `${x.label || x.key}`.toLowerCase().includes(t)) : list;
  }, [data, by, q]);
  const maxSales = Math.max(1, ...rows.map((x) => Math.abs(x.coveredSales)));

  const t = data?.total;
  const firms = data?.byFirm || [];
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <Seg<Period> value={period} onChange={setPeriod} options={[{ key: 'month', label: 'This month' }, { key: 'last', label: 'Last month' }, { key: 'q', label: 'Last 90 days' }, { key: 'fy', label: 'This year (from April)' }, { key: 'custom', label: 'Dates' }]} />
        {period === 'custom' && (
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <input type="date" className="pb-input" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <span style={{ color: 'var(--text-3)' }}>to</span>
            <input type="date" className="pb-input" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </span>
        )}
        <FirmSeg value={firm} onChange={setFirm} />
        {busy && <span className="pb-spin" />}
      </div>

      <TallyMargins firm={firm} />

      {!data ? <Spinner label="Working margins out from the bills…" /> : !t || !t.lines ? (
        <Empty title={`No ${brand} sales in these dates`} sub="Pick a longer period. If your own brand has another name, set it in Settings > Company." />
      ) : (
        <>
          {(data as any).loading?.length > 0 && <div className="pb-card" style={{ padding: '10px 14px', background: 'var(--warn-bg)', color: 'var(--warn)', fontSize: 'var(--t-sm)' }}><b>Older books still loading</b> ({(data as any).loading.join(', ')}): their bills are not in these figures yet. They load in the evening after a restart; open this again then for the full year.</div>}
          <section className="pb-card" style={{ padding: 20, backgroundImage: 'var(--sig-soft)', display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'flex-end' }}>
              <div>
                <div className="pb-eyebrow">{brand} margin · {day(data.period.from)} – {day(data.period.to)} · every figure on this tab is without GST</div>
                <div style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 56, lineHeight: 1, letterSpacing: '-0.03em', color: pctTone(t.marginPct), marginTop: 6 }} className="pb-num">{t.marginPct == null ? '—' : `${t.marginPct.toFixed(1)}%`}</div>
                {t.marginPct != null && <div style={{ marginTop: 8, fontSize: 'var(--t-md)', color: 'var(--text-2)' }}>Out of every <b>₹100</b> of {brand} sales, you keep <b style={{ color: pctTone(t.marginPct) }}>₹{t.marginPct.toFixed(2)}</b>.</div>}
              </div>
              <div className="pb-facts" style={{ marginTop: 0 }}>
                <div className="pb-fact"><b>{lakh(t.sales)}</b><span>{brand} sold (after returns)</span></div>
                <div className="pb-fact"><b>{lakh(t.coveredSales)}</b><span>of that has a cost in the book ({t.coveragePct?.toFixed(0)}%)</span></div>
                <div className="pb-fact"><b style={{ color: pctTone(t.marginPct) }}>{lakh(t.profit)}</b><span>profit on the costed part</span></div>
                {rcPct != null && t.marginPct != null && <div className="pb-fact"><b style={{ color: pctTone(t.marginPct - rcPct) }}>{(t.marginPct - rcPct).toFixed(1)}%</b><span>left after running costs ({rcPct.toFixed(2)}% of sales, as on the Expense page)</span></div>}
                {firm === 'all' && firms.map((f) => <div key={f.key} className="pb-fact"><b style={{ color: pctTone(f.marginPct) }}>{f.marginPct?.toFixed(1)}%</b><span>{f.label}</span></div>)}
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="pb-btn pb-btn-sm" onClick={() => setHowOpen((v) => !v)}>{howOpen ? 'Hide' : 'How this is worked out'}</button>
              {(data.excluded.length > 0 || data.lossMakers.length > 0 || data.odd.length > 0 || t.uncoveredSales > 0) && (
                <button type="button" className="pb-btn pb-btn-sm" onClick={() => setCheckOpen((v) => !v)}>{checkOpen ? 'Hide' : `${[data.lossMakers.length > 0, data.odd.length > 0, t.uncoveredSales > 0].filter(Boolean).length} things to check`}</button>
              )}
            </div>
            {howOpen && (
              <div style={{ display: 'grid', gap: 10, fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>
                <div className="pb-facts" style={{ marginTop: 0 }}>
                  <div className="pb-fact"><b>{lakh(t.cost)}</b><span>cost, from the supplier bills{t.billCostPct != null ? ` (${t.billCostPct.toFixed(0)}% of sales; the rest at the sheet's cost)` : ''}</span></div>
                  {t.sheetMarginPct != null && <div className="pb-fact"><b>{t.sheetMarginPct.toFixed(1)}%</b><span>what your sheet expects (its cost vs the {data.dealerList?.name} list)</span></div>}
                  {t.billVsSheetPct != null && <div className="pb-fact"><b>{t.billVsSheetPct > 0 ? '+' : ''}{t.billVsSheetPct.toFixed(1)}%</b><span>supplier bills vs the sheet's cost ({t.billVsSheetPct < 0 ? 'bought cheaper than the sheet says' : 'bought dearer than the sheet says'})</span></div>}
                  {t.billMarginPct != null && <div className="pb-fact"><b>{t.billMarginPct.toFixed(1)}%</b><span>margin on the supplier's bill rate alone</span></div>}
                  {!!t.freight && <div className="pb-fact"><b style={{ color: 'var(--bad)' }}>+{lakh(t.freight)}</b><span>freight on purchases added to the cost</span></div>}
                  {!!t.credit && <div className="pb-fact"><b style={{ color: 'var(--ok)' }}>−{lakh(t.credit)}</b><span>company credit notes and schemes taken off the cost</span></div>}
                  <div className="pb-fact"><b>{t.markupPct == null ? '—' : `${t.markupPct.toFixed(1)}%`}</b><span>markup on cost (your sheet's "MARGIN")</span></div>
                  {t.belowListPct != null && <div className="pb-fact"><b>{t.belowListPct.toFixed(1)}%</b><span>billed under the {data.dealerList?.name} list</span></div>}
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--t-tiny)', color: 'var(--text-3)', marginBottom: 6 }}>
                    <span>Worked out on <b style={{ color: 'var(--text)' }}>{t.coveragePct?.toFixed(1)}%</b> of {brand} sales; the rest has no supplier bill and no cost in the book</span>
                  </div>
                  <div className="pb-bar" style={{ height: 8 }}><i style={{ width: `${Math.min(100, t.coveragePct || 0)}%` }} /></div>
                </div>
                {(data.inward || []).map((f) => (
                  <div key={f.firm} style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>
                    <b style={{ color: 'var(--text-2)' }}>{f.label}:</b> freight on purchases {lakh(f.freight)} on {lakh(f.purchases)} bought from suppliers ({f.freightPct?.toFixed(2) ?? '—'}%), from {f.freightLedgers.slice(0, 4).map((x) => `${x.ledger} ${lakh(x.amount)}`).join(', ') || 'no ledger'}.
                    {f.mixedLedgers.length > 0 && <> Left out as they mix inward and outward freight: {f.mixedLedgers.map((x) => `${x.ledger} ${lakh(x.amount)}`).join(', ')}.</>}
                    {f.credits > 0 && <> Company credit notes {lakh(f.credits)} ({f.creditByBrand.slice(0, 4).map((x) => `${x.brand} ${x.pct?.toFixed(1) ?? '—'}%`).join(', ')} of what we bought of that brand).</>}
                  </div>
                ))}
                {data.inwardPeriod && <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Freight and credit-note rates are taken over {day(data.inwardPeriod.from)} – {day(data.inwardPeriod.to)} (12 months), so a credit note booked in one month does not swing that month's margin.</div>}
                <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Margin = profit ÷ sales. Sales are bills before GST, returns taken off, bills between our own companies left out. Cost is the supplier's bill rate on or before each sale, plus the firm's freight on purchases as a % of its purchases, less the company's credit notes as a % of what we bought of that brand.</div>
              </div>
            )}
            {checkOpen && (
              <div style={{ display: 'grid', gap: 6 }}>
                {data.lossMakers.length > 0 && <button type="button" className="pb-btn" style={{ justifyContent: 'space-between', height: 'auto', padding: '8px 12px' }} onClick={() => setPanel('loss')}><span><b>{data.lossMakers.length} products</b> were sold for less than they cost</span><span className="dim">see them</span></button>}
                {data.odd.length > 0 && <button type="button" className="pb-btn" style={{ justifyContent: 'space-between', height: 'auto', padding: '8px 12px' }} onClick={() => setPanel('odd')}><span><b>{data.odd.length} margins</b> look wrong, usually a box in Tally against a piece in the book</span><span className="dim">see them</span></button>}
                {t.uncoveredSales > 0 && <button type="button" className="pb-btn" style={{ justifyContent: 'space-between', height: 'auto', padding: '8px 12px' }} onClick={() => setPanel('left')}><span><b>{lakh(t.uncoveredSales)}</b> of sales could not be costed</span><span className="dim">see why</span></button>}
                {data.excluded.length > 0 && <button type="button" className="pb-btn" style={{ justifyContent: 'space-between', height: 'auto', padding: '8px 12px' }} onClick={() => setPanel('own')}><span><b>{lakh(data.excluded.reduce((n, x) => n + x.sales, 0))}</b> of bills between our own companies are left out</span><span className="dim">see them</span></button>}
              </div>
            )}
          </section>

          {panel && <Panel data={data} which={panel} onClose={() => setPanel(null)} onLinks={onLinks} />}

          <RaiseMargin from={r.from} to={r.to} firm={firm} onChanged={() => onBookChanged?.()} />

          <section className="pb-card">
            <button type="button" onClick={() => setTableOpen((v) => !v)} aria-expanded={tableOpen} className="pb-card-h" style={{ width: '100%', textAlign: 'left' }}>
              <div><h3>Margin by range, product, salesman, shop or month</h3><p>{tableOpen ? 'The full breakdown.' : 'Open to see where the margin is made and where it is thin.'}</p></div>
              <span className="pb-btn pb-btn-sm">{tableOpen ? 'Hide' : 'Open'}</span>
            </button>
            {tableOpen && <>
            <div className="pb-card-h">
              <Seg<By> value={by} onChange={(v) => { setBy(v); setQ(''); }} options={[{ key: 'bySheet', label: 'By sheet' }, { key: 'bySection', label: 'By range' }, { key: 'byProduct', label: 'By product' }, { key: 'bySalesman', label: 'By salesman' }, { key: 'byParty', label: 'By retailer' }, { key: 'byMonth', label: 'By month' }]} />
              <input className="pb-input" placeholder="Find" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
            </div>
            <div style={{ maxHeight: 520, overflow: 'auto' }}>
              <table className="pb-table">
                <thead><tr><th>{by === 'byMonth' ? 'Month' : by === 'bySalesman' ? 'Salesman' : by === 'byParty' ? 'Retailer' : by === 'byProduct' ? 'Product' : by === 'bySection' ? 'Range' : 'Sheet'}</th><th className="num">Sales</th><th style={{ width: 120 }} /><th className="num">Profit</th><th className="num">Margin</th><th className="num">Markup</th><th className="num" title="The margin your price sheet expects: its cost against the dealer list">Sheet expects</th><th className="num" title="Supplier bills against the sheet's cost: minus = bought cheaper than the sheet says">Bought vs sheet</th><th className="num" title="How far our bills came in under the dealer list">Under list</th></tr></thead>
                <tbody>
                  {rows.slice(0, 400).map((x) => (
                    <tr key={x.key} style={by !== 'byMonth' ? { cursor: 'pointer', background: drill?.key === String(x.key) ? 'var(--surface-2)' : undefined } : undefined} onClick={by !== 'byMonth' ? () => setDrill(drill?.key === String(x.key) ? null : { by, key: String(x.key), label: x.label || String(x.key) }) : undefined} title={by !== 'byMonth' ? 'Month by month: what it sold at, what it cost' : undefined}>
                      <td><b style={by !== 'byMonth' ? { color: 'var(--accent)' } : undefined}>{x.label || x.key}{by !== 'byMonth' ? ' ›' : ''}</b>{x.sheet && by !== 'bySheet' && <span className="dim"> · {x.sheet}</span>}</td>
                      <td className="num">{lakh(x.coveredSales)}</td>
                      <td><div className="pb-bar"><i style={{ width: `${(Math.abs(x.coveredSales) / maxSales) * 100}%` }} /></div></td>
                      <td className="num" style={{ color: x.profit < 0 ? 'var(--bad)' : undefined }}>{lakh(x.profit)}</td>
                      <td className="num" style={{ color: pctTone(x.marginPct), fontWeight: 700 }}>{x.marginPct == null ? '—' : `${x.marginPct.toFixed(1)}%`}</td>
                      <td className="num dim">{x.markupPct == null ? '—' : `${x.markupPct.toFixed(1)}%`}</td>
                      <td className="num dim">{x.sheetMarginPct == null ? '—' : `${x.sheetMarginPct.toFixed(1)}%`}</td>
                      <td className="num" style={{ color: x.billVsSheetPct == null ? undefined : Math.abs(x.billVsSheetPct) >= 3 ? (x.billVsSheetPct > 0 ? 'var(--bad)' : 'var(--good, var(--text-2))') : 'var(--text-3)' }}>{x.billVsSheetPct == null ? '—' : `${x.billVsSheetPct > 0 ? '+' : ''}${x.billVsSheetPct.toFixed(1)}%`}</td>
                      <td className="num dim">{x.belowListPct == null ? '—' : `${x.belowListPct.toFixed(1)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <Empty title="Nothing here" />}
            </div>
            {drill && <History qs={qs} drill={drill} onClose={() => setDrill(null)} />}
            <div style={{ padding: '10px 16px', fontSize: 'var(--t-tiny)', color: 'var(--text-3)', borderTop: '1px solid var(--border-soft)' }}>
              Margin = profit ÷ sales. Markup = profit ÷ cost (what your sheet calls “MARGIN 25”). Sales are our bill amounts before GST, returns taken off. Cost is what the supplier actually billed us for that item before GST, at the rate of the purchase bill on or before each sale, since purchase prices change through the year. Bills between our own companies never set a cost. Only when an item has no supplier bill is the price sheet’s cost used (purchase price, plus freight where the sheet adds it, plus LED’s fixed cost, less any scheme % built into the landing). The sheet is the yardstick: “Sheet expects” is its cost against the dealer list, “Bought vs sheet” shows whether the bills match the sheet’s purchase price, and “Under list” shows how far our bills ran below the list. Those last two explain any gap between the margin and what the sheet expects. Also in the cost: freight on purchases (the firm’s purchase-freight ledgers as a % of what it bought) and the companies’ credit notes and schemes (as a % of what we bought of that brand). Running costs (salaries, rent, outward transport and the rest) are not in the cost; the “left after running costs” figure takes off the Expense page’s ratio for the same dates. Not taken off at all: GST (it is on both sides), service and replacements. Tap any row for its history month by month: what it sold at, what the supplier billed, the margin. Books read: {data.books.join(', ')}.
            </div>
            </>}
          </section>

          <section className="pb-card">
            <div className="pb-card-h">
              <div><h3>Other brands</h3><p>Every brand that is not our own, costed at what we paid outside suppliers (never a bill between our own companies).</p></div>
              {!others && <Btn small disabled={othersBusy} onClick={() => void loadOthers()}>{othersBusy ? 'Working…' : 'Show'}</Btn>}
            </div>
            {others && !brandOpen && (() => {
              const tr = others.otherBrands;
              const brands = others.bySheet.filter((x) => x.key.startsWith('Traded · ') && !x.own);
              const sch = others.schemes;
              const nameOf = (label?: string) => (label || '').replace(/^Traded · /, '');
              const pct = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(1) + '%');
              return (
                <div style={{ padding: 16, display: 'grid', gap: 12 }}>
                  <div className="pb-eyebrow">Other brands · {day(others.period.from)} – {day(others.period.to)}</div>
                  {(others.loading?.length ?? 0) > 0 && <div style={{ padding: '8px 12px', background: 'var(--warn-bg)', color: 'var(--warn)', fontSize: 'var(--t-sm)', borderRadius: 8 }}><b>Older books still loading</b> ({others.loading!.join(', ')}): these figures will move until they finish. Open this again in a few minutes.</div>}
                  <div className="pb-facts" style={{ marginTop: 0 }}>
                    <div className="pb-fact"><b style={{ color: pctTone(tr?.marginPct ?? null) }}>{pct(tr?.marginPct)}</b><span>other brands’ margin, with freight and credit notes</span></div>
                    {tr?.billMarginPct != null && <div className="pb-fact"><b>{pct(tr.billMarginPct)}</b><span>on the supplier's bill rate alone</span></div>}
                    {!!tr?.credit && <div className="pb-fact"><b style={{ color: 'var(--ok)' }}>{lakh(tr.credit)}</b><span>company credit notes taken off their cost</span></div>}
                    {!!tr?.freight && <div className="pb-fact"><b style={{ color: 'var(--bad)' }}>{lakh(tr.freight)}</b><span>freight on purchases added</span></div>}
                    <div className="pb-fact"><b>{lakh(tr?.coveredSales)}</b><span>their sales</span></div>
                    <div className="pb-fact"><b>{pct(others.total.marginPct)}</b><span>everything together (bills)</span></div>
                  </div>
                  <table className="pb-table">
                    <thead><tr><th>Brand <span className="dim" style={{ fontWeight: 400 }}>· click one for its page</span></th><th className="num">Sales</th><th className="num">Margin on bills</th><th className="num">Credit notes</th><th className="num">Freight</th><th className="num">Profit</th><th className="num">Margin</th></tr></thead>
                    <tbody>{brands.slice(0, 40).map((x) => {
                      return (
                        <tr key={x.key} style={{ cursor: 'pointer' }} onClick={() => setBrandOpen(nameOf(x.label))}>
                          <td><b style={{ color: 'var(--accent)' }}>{nameOf(x.label)} ›</b></td>
                          <td className="num">{lakh(x.coveredSales)}</td>
                          <td className="num dim">{pct(x.billMarginPct)}</td>
                          <td className="num" style={{ color: x.credit ? 'var(--ok)' : undefined }}>{x.credit ? lakh(x.credit) : '—'}</td>
                          <td className="num dim">{x.freight ? lakh(x.freight) : '—'}</td>
                          <td className="num">{lakh(x.profit)}</td>
                          <td className="num" style={{ color: pctTone(x.marginPct), fontWeight: 700 }}>{pct(x.marginPct)}</td>
                        </tr>
                      );
                    })}</tbody>
                    <tfoot><tr>
                      <td><b>All other brands</b></td><td className="num"><b>{lakh(tr?.coveredSales)}</b></td><td className="num"><b>{pct(tr?.billMarginPct)}</b></td>
                      <td className="num"><b>{tr?.credit ? lakh(tr.credit) : '—'}</b></td><td className="num"><b>{tr?.freight ? lakh(tr.freight) : '—'}</b></td>
                      <td className="num"><b>{lakh(tr?.profit)}</b></td><td className="num"><b>{pct(tr?.marginPct)}</b></td>
                    </tr></tfoot>
                  </table>
                  {sch && sch.total > 0 && (
                    <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>
                      Credit notes are taken off each brand’s cost, as a % of what we bought of that brand. They are journals that debit a company’s ledger against a “Credit Note of …” ledger ({sch.bySupplier.slice(0, 6).map((x) => x.supplier + ' ' + lakh(x.amount)).join(' · ')}), split across brands by what we bought from that company. Goods sent back, freight, invoice differences and TDS are left out. Amounts are taken as booked (no GST in them).
                    </div>
                  )}
                </div>
              );
            })()}
            {others && brandOpen && <BrandPage brand={brandOpen} qs={qs} onBack={() => setBrandOpen(null)} />}
          </section>
        </>
      )}
    </div>
  );
}

function Panel({ data, which, onClose, onLinks }: { data: Margins; which: 'loss' | 'odd' | 'left' | 'own'; onClose: () => void; onLinks: () => void }) {
  const [names, setNames] = useState('');
  const title = { loss: 'Sold at a loss', odd: 'Margins that look wrong', left: 'Left out of the margin', own: 'Bills between our own companies' }[which];
  const sub = {
    loss: 'Billed below what the supplier billed us in these dates.',
    odd: 'Usually a pack or unit that differs between Tally and the book (a box against a piece). Fix the pack size on Tally links.',
    left: 'Sales the margin could not cost. Fix them and the margin covers more.',
    own: 'Our own companies trading with each other. Left out of every figure here.',
  }[which];
  const list = which === 'loss' ? data.lossMakers : which === 'odd' ? data.odd : which === 'left' ? data.uncovered : data.excluded;
  const saveNames = async () => {
    try { await post('/inter-company', { parties: names.split('\n').map((s) => s.trim()).filter(Boolean) }); toast('Saved. Reload the margins to apply.'); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  return (
    <section className="pb-card">
      <div className="pb-card-h">
        <div><h3>{title}</h3><p>{sub}</p></div>
        <div style={{ display: 'flex', gap: 8 }}>{(which === 'odd' || which === 'left') && <Btn small onClick={onLinks}>Open Tally links</Btn>}<Btn small onClick={onClose}>Close</Btn></div>
      </div>
      <div style={{ maxHeight: 380, overflow: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>{which === 'own' ? 'Party' : 'Item'}</th><th className="num">Sales</th>{which !== 'own' && which !== 'left' && <><th className="num">Profit</th><th className="num">Margin</th></>}{which === 'left' && <th>Why</th>}</tr></thead>
          <tbody>{list.map((x) => (
            <tr key={x.key}>
              <td><b>{x.tallyName || x.label || x.key}</b>{x.firm && <span className="dim"> · {x.firm}</span>}</td>
              <td className="num">{lakh(x.sales)}</td>
              {which !== 'own' && which !== 'left' && <><td className="num" style={{ color: x.profit < 0 ? 'var(--bad)' : undefined }}>{lakh(x.profit)}</td><td className="num" style={{ fontWeight: 700, color: pctTone(x.marginPct) }}>{x.marginPct?.toFixed(1)}%</td></>}
              {which === 'left' && <td className="dim">{x.reason?.startsWith('units differ') ? <Pill tone="warn">units differ</Pill> : null} {x.reason}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {which === 'own' && (
        <div style={{ padding: 16, borderTop: '1px solid var(--border-soft)', display: 'grid', gap: 8 }}>
          <label className="pb-label">Any other party that is really one of our own companies (one per line)</label>
          <textarea className="pb-input" style={{ height: 70, padding: 8 }} value={names} onChange={(e) => setNames(e.target.value)} placeholder="e.g. the name of your branch, as written in Tally" />
          <div><Btn small onClick={() => void saveNames()}>Save</Btn></div>
        </div>
      )}
    </section>
  );
}


function BrandPage({ brand, qs, onBack }: { brand: string; qs: string; onBack: () => void }) {
  const [d, setD] = useState<Margins | null>(null);
  const [by, setBy] = useState<By>('bySection');
  const [q, setQ] = useState('');
  useEffect(() => {
    let live = true; setD(null);
    get<Margins>('/margins' + qs + '&traded=1&brand=' + encodeURIComponent(brand)).then((x) => { if (live) setD(x); }).catch((e) => toast((e as Error).message, 'bad'));
    return () => { live = false; };
  }, [brand, qs]);
  const rows = useMemo(() => {
    const list = ((d?.[by] || []) as Agg[]);
    const t = q.trim().toLowerCase();
    return t ? list.filter((x) => (x.label || x.key).toLowerCase().includes(t)) : list;
  }, [d, by, q]);
  const max = Math.max(1, ...rows.map((x) => Math.abs(x.coveredSales)));
  const t = d?.total;
  const pct = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(1) + '%');
  return (
    <div style={{ padding: 16, display: 'grid', gap: 14 }}>
      <div><Btn small onClick={onBack}>‹ All brands</Btn></div>
      {!d || !t ? <Spinner label={'Working out ' + brand + '…'} /> : (<>
        {(d.loading?.length ?? 0) > 0 && <div style={{ padding: '8px 12px', background: 'var(--warn-bg)', color: 'var(--warn)', fontSize: 'var(--t-sm)', borderRadius: 8 }}><b>Older books still loading</b> ({d.loading!.join(', ')}): this margin will move until they finish. Open it again in a few minutes.</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'flex-end' }}>
          <div>
            <div className="pb-eyebrow">{brand} margin · {day(d.period.from)} – {day(d.period.to)}</div>
            <div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 48, lineHeight: 1, color: pctTone(t.marginPct), marginTop: 6 }}>{pct(t.marginPct)}</div>
            {t.marginPct != null && <div style={{ marginTop: 6, color: 'var(--text-2)' }}>Out of every <b>₹100</b> of {brand} sales, you keep <b>₹{t.marginPct.toFixed(2)}</b>, after freight and the company's credit notes{t.billMarginPct != null ? <> (₹{t.billMarginPct.toFixed(2)} on the supplier's bill rate alone)</> : null}. Same figure as this brand's row in the list.</div>}
          </div>
          <div className="pb-facts" style={{ marginTop: 0 }}>
            <div className="pb-fact"><b>{lakh(t.coveredSales)}</b><span>sold</span></div>
            <div className="pb-fact"><b style={{ color: pctTone(t.marginPct) }}>{lakh(t.profit)}</b><span>profit</span></div>
            {!!t.credit && <div className="pb-fact"><b style={{ color: 'var(--ok)' }}>{lakh(t.credit)}</b><span>credit notes taken off cost</span></div>}
            {!!t.freight && <div className="pb-fact"><b style={{ color: 'var(--bad)' }}>{lakh(t.freight)}</b><span>freight added</span></div>}
            {(d.byFirm || []).map((f) => <div key={f.key} className="pb-fact"><b style={{ color: pctTone(f.marginPct) }}>{pct(f.marginPct)}</b><span>{f.label}</span></div>)}
          </div>
        </div>
        {(d.lossMakers.length > 0 || d.odd.length > 0) && <div style={{ fontSize: 'var(--t-sm)', color: 'var(--warn)' }}>{d.lossMakers.length} product{d.lossMakers.length === 1 ? '' : 's'} sold below cost{d.odd.length ? ' · ' + d.odd.length + ' look like a unit mismatch (box against piece)' : ''}. See "By product".</div>}
        <div className="pb-card-h" style={{ padding: 0 }}>
          <Seg<By> value={by} onChange={(v) => { setBy(v); setQ(''); }} options={[{ key: 'bySection', label: 'By range' }, { key: 'byProduct', label: 'By product' }, { key: 'bySalesman', label: 'By salesman' }, { key: 'byParty', label: 'By retailer' }, { key: 'byMonth', label: 'By month' }]} />
          <input className="pb-input" placeholder="Find" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
        </div>
        <div style={{ maxHeight: 560, overflow: 'auto' }}>
          <table className="pb-table">
            <thead><tr><th>{by === 'byMonth' ? 'Month' : by === 'bySalesman' ? 'Salesman' : by === 'byParty' ? 'Retailer' : by === 'byProduct' ? 'Product' : 'Range'}</th><th className="num">Sales</th><th style={{ width: 120 }} /><th className="num">Profit</th><th className="num">Margin</th><th className="num">Markup</th></tr></thead>
            <tbody>{rows.slice(0, 400).map((x) => (
              <tr key={x.key}>
                <td><b>{x.label || x.key}</b></td>
                <td className="num">{lakh(x.coveredSales)}</td>
                <td><div className="pb-bar"><i style={{ width: (Math.abs(x.coveredSales) / max) * 100 + '%' }} /></div></td>
                <td className="num" style={{ color: x.profit < 0 ? 'var(--bad)' : undefined }}>{lakh(x.profit)}</td>
                <td className="num" style={{ color: pctTone(x.marginPct), fontWeight: 700 }}>{pct(x.marginPct)}</td>
                <td className="num dim">{pct(x.markupPct)}</td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <Empty title="Nothing here" />}
        </div>
        <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Each sale is costed at what {brand} cost us from outside suppliers on that date (never a bill between our own companies). Sales and costs are before GST.</div>
      </>)}
    </div>
  );
}

interface TallyFirm { key: string; label: string; book: string; from: string; to: string; sales: number; directIncomes: number; purchases: number; directExpenses: number; openingStock: number; closingStock: number; costOfGoods: number; gross: number; indirectExpenses: number; indirectIncomes: number; net: number; grossPct: number | null; netPct: number | null; expensePct: number | null; interFirmSales: number; unplaced?: { ledgers: number; amount: number; names: string[] } }
function TallyMargins({ firm }: { firm: string }) {
  const [d, setD] = useState<{ firms: TallyFirm[]; loading?: string[] } | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true; setErr('');
    get<{ firms: TallyFirm[]; loading?: string[] }>(`/tally-margins?firm=${encodeURIComponent(firm)}`).then((x) => { if (live) setD(x); }).catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [firm]);
  if (err) return <div className="pb-card" style={{ padding: '10px 14px', fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>Tally gross / net margin could not be read: {err}</div>;
  if (!d) return <div className="pb-card" style={{ padding: 16 }}><Spinner /></div>;
  if (!d.firms.length) return <div className="pb-card" style={{ padding: '10px 14px', fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>Tally gross / net margin: {d.loading?.length ? 'the Tally books are still loading, open this again in a few minutes.' : 'no current Tally book with a stock summary yet.'}</div>;
  const tone = (m: number | null) => (m == null ? 'var(--text-3)' : m < 0 ? 'var(--bad)' : 'var(--text)');
  const pc = (m: number | null) => (m == null ? '—' : `${m.toFixed(1)}%`);
  const line = (label: string, v: number, strong = false, sign = '') => (
    <tr><td style={{ fontWeight: strong ? 700 : 400 }}>{label}</td><td className="num" style={{ fontWeight: strong ? 700 : 400 }}>{sign}{lakh(Math.abs(v))}{v < 0 && !sign ? ' (minus)' : ''}</td></tr>
  );
  return (
    <section className="pb-card" style={{ padding: 20, display: 'grid', gap: 14 }}>
      <div>
        <div className="pb-eyebrow">Whole business · from the Tally books</div>
        <div style={{ fontSize: 'var(--t-sm)', color: 'var(--text-2)', marginTop: 4 }}>Gross and net margin on all sales, every brand, the way Tally's Profit &amp; Loss works them out.</div>
      </div>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        {d.firms.map((f) => (
          <div key={f.key} style={{ border: '1px solid var(--border-soft, var(--border))', borderRadius: 12, padding: 16, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
              <b>{f.label}</b>
              <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{day(f.from)} – {day(f.to)}</span>
            </div>
            <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
              <div><div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 34, lineHeight: 1, color: tone(f.grossPct) }}>{pc(f.grossPct)}</div><div className="dim" style={{ fontSize: 'var(--t-sm)', marginTop: 4 }}>gross margin · {lakh(f.gross)}</div></div>
              <div><div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 34, lineHeight: 1, color: tone(f.netPct) }}>{pc(f.netPct)}</div><div className="dim" style={{ fontSize: 'var(--t-sm)', marginTop: 4 }}>net margin · {lakh(f.net)}</div></div>
            </div>
            <div className="dim" style={{ fontSize: 'var(--t-sm)' }}>On {lakh(f.sales)} of sales. Running costs (indirect expenses) take {pc(f.expensePct)} of sales.{f.interFirmSales > 0 ? ` ${lakh(f.interFirmSales)} of the sales are to the other firm, kept in as Tally does.` : ''}</div>
            {f.unplaced && f.unplaced.ledgers > 0 && (
              <div style={{ fontSize: 'var(--t-sm)', color: 'var(--warn, var(--bad))' }}>
                Not counted: {f.unplaced.ledgers} {f.unplaced.ledgers === 1 ? 'ledger' : 'ledgers'} ({lakh(f.unplaced.amount)}) whose group is not in the books' group list, so the margin may be off: {f.unplaced.names.join(', ')}{f.unplaced.ledgers > f.unplaced.names.length ? ' …' : ''}. Ask the accountant to set their group in Tally.
              </div>
            )}
            <div><button type="button" className="pb-btn pb-btn-sm" onClick={() => setOpen(open === f.key ? null : f.key)}>{open === f.key ? 'Hide' : 'Show the P&L'}</button></div>
            {open === f.key && (
              <table className="pb-table" style={{ fontSize: 'var(--t-sm)' }}>
                <tbody>
                  {line('Sales (Sales Accounts, returns taken off)', f.sales)}
                  {f.directIncomes !== 0 && line('+ Direct incomes', f.directIncomes)}
                  {line('Opening stock', f.openingStock, false, '+ ')}
                  {line('Purchases (Purchase Accounts)', f.purchases, false, '+ ')}
                  {line('Direct expenses', f.directExpenses, false, '+ ')}
                  {line('Closing stock', f.closingStock, false, '− ')}
                  {line('= Cost of goods sold', f.costOfGoods, true)}
                  {line('Gross profit', f.gross, true)}
                  {line('Indirect expenses', f.indirectExpenses, false, '− ')}
                  {line('Indirect incomes', f.indirectIncomes, false, f.indirectIncomes < 0 ? '− ' : '+ ')}
                  {line('Net profit', f.net, true)}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>
      <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>
        From the ledgers under Tally's groups (Sales, Purchase, Direct and Indirect Expenses and Incomes) and the stock summary's values. Stock is known only at the start of each book and today, so the dates are each firm's current book, not the dates picked above. Before closing entries such as depreciation or year-end stock adjustments. The margin below is different: our own brand only, at the supplier's bill rate or the price-book cost.
      </div>
    </section>
  );
}

function History({ qs, drill, onClose }: { qs: string; drill: { by: By; key: string; label: string }; onClose: () => void }) {
  const [d, setD] = useState<Drill | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true; setD(null); setErr('');
    get<Margins>(`/margins${qs}&drillBy=${drill.by}&drillKey=${encodeURIComponent(drill.key)}`)
      .then((m) => { if (live) setD(m.drill || null); }).catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [qs, drill.by, drill.key]);
  const product = drill.by === 'byProduct';
  const rate = (n: number | null | undefined) => (n == null ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  const pc = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(1)}%`);
  const month = (ym: string) => new Date(`${ym}-01`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  return (
    <div style={{ borderTop: '1px solid var(--border-soft)', padding: 16, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
        <div><b>{drill.label}</b> <span className="dim">· month by month</span></div>
        <button type="button" className="pb-btn pb-btn-sm" onClick={onClose}>Close</button>
      </div>
      {err ? <div style={{ color: 'var(--bad)' }}>{err}</div> : !d ? <Spinner label="Reading the bills…" /> : (
        <>
          <div style={{ overflow: 'auto' }}>
            <table className="pb-table">
              <thead><tr><th>Month</th><th className="num">Sales</th>{product && <><th className="num" title="In the price sheet’s unit: metres sold of a 90 m coil count as part of a coil">Qty (sheet unit)</th><th className="num">Sold at, without GST</th><th className="num" title="The dealer list less this item’s own GST rate">List without GST</th><th className="num">Bought at, without GST</th><th className="num">Cost with freight, credits</th></>}<th className="num">Margin on bills</th><th className="num">Margin</th><th className="num">Sheet expects</th><th className="num">Bought vs sheet</th><th className="num">Under list</th></tr></thead>
              <tbody>
                {d.months.map((m) => (
                  <tr key={m.key}>
                    <td>{month(m.key)}</td>
                    <td className="num">{lakh(m.coveredSales)}</td>
                    {product && <><td className="num dim">{m.qty.toLocaleString('en-IN')}</td><td className="num">{rate(m.saleRate)}</td><td className="num dim">{rate(m.listRate)}</td><td className="num">{rate(m.billRate)}</td><td className="num dim">{rate(m.costRate)}</td></>}
                    <td className="num dim">{pc(m.billMarginPct)}</td>
                    <td className="num" style={{ color: pctTone(m.marginPct), fontWeight: 700 }}>{pc(m.marginPct)}</td>
                    <td className="num dim">{pc(m.sheetMarginPct)}</td>
                    <td className="num dim">{m.billVsSheetPct == null ? '—' : `${m.billVsSheetPct > 0 ? '+' : ''}${m.billVsSheetPct.toFixed(1)}%`}</td>
                    <td className="num dim">{pc(m.belowListPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!d.months.length && <Empty title="No costed sales in these dates" />}
          </div>
          {product && d.bills.length > 0 && (
            <div style={{ overflow: 'auto', maxHeight: 320 }}>
              <div className="dim" style={{ fontSize: 'var(--t-sm)', marginBottom: 6 }}>Supplier bills for it, newest first (before GST, per Tally unit). Each sale is costed at the bill on or before its date.</div>
              <table className="pb-table">
                <thead><tr><th>Date</th><th>Supplier</th><th>Firm</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
                <tbody>{d.bills.map((b, i) => (
                  <tr key={i}><td>{day(b.date)}</td><td>{b.supplier}</td><td className="dim">{b.firm}</td><td className="num">{b.qty.toLocaleString('en-IN')}</td><td className="num"><b>{rate(b.rate)}</b></td><td className="num dim">{lakh(b.amount)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
