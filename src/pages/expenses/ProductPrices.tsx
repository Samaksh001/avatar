import { ownBrand } from '../../app/company';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { inr, num, pc, type Row } from './api';
import { Card, Headline, Foot, Bar, Pill, MonthBars, Empty, lakh, monthShort, type Tone } from './look';


const toneVar = (t?: Tone) => (t === 'bad' ? 'var(--bad)' : t === 'warn' ? 'var(--warn)' : undefined);
const buyTone = (p: number | null | undefined): Tone | undefined => (p == null ? undefined : p >= 5 ? 'bad' : p >= 2.5 ? 'warn' : undefined);
const rateTone = (r: number | null | undefined, bar: number): Tone | undefined => (r == null || !bar ? undefined : r >= bar * 2 ? 'bad' : r >= bar * 1.4 ? 'warn' : undefined);
const tiny: React.CSSProperties = { fontSize: 'var(--t-tiny)' };

function Per100({ r, field, bar }: { r: Row; field: 'replPer100' | 'visitPer100'; bar?: number }) {
  if (r.spare) return <span className="dim" style={tiny}>spare</span>;
  if (r.older) return <span className="dim" style={tiny} title="More came back than were sold in these dates and the year before: sold earlier or billed under another name">sold earlier</span>;
  const v = r[field];
  if (v == null) return r.baseQ < 20 ? <span className="dim" style={tiny}>few sold</span> : <span className="dim">—</span>;
  return <b style={{ color: bar ? toneVar(rateTone(v, bar)) : undefined }}>{v}</b>;
}

function Raise({ r }: { r: Row }) {
  if (r.spare) return <span className="dim" style={tiny} title="A spare given on a note is a cost of its product, not a product of its own">in its product</span>;
  if (r.raiseBy == null) return <span className="dim" style={tiny}>{r.older ? 'sold earlier' : 'few sold'}</span>;
  if (r.raiseBy <= 0) return <span style={{ color: 'var(--ok)' }}>nothing</span>;
  const q = r.item || r.key;
  return (
    <Link to={`/price-book?q=${encodeURIComponent(q)}`} onClick={(e) => e.stopPropagation()} title={`Open ${q} in Price Book`} style={{ color: toneVar(buyTone(r.pctOfBuy)), fontWeight: 700, textDecoration: 'underline' }}>
      ₹{num(r.raiseBy)}
    </Link>
  );
}

export function PriceTab({ p, eyebrow, onItem }: { p: Row; eyebrow: React.ReactNode; onItem: (item: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const t = p.total || {};
  const rows: Row[] = p.rows || [];
  const fam = rows.filter((r) => r.family);
  const rest = rows.filter((r) => !r.family);
  const tone = buyTone(t.pctOfBuy) || 'ok';
  const top = fam.filter((r) => r.raiseBy > 0 && r.pctOfBuy != null).sort((a, b) => b.pctOfBuy - a.pctOfBuy)[0];
  const head = (<tr><th>Product</th><th className="num">Sold</th><th className="num" title="Repair visits per 100 pieces sold">Repaired /100</th><th className="num" title="Pieces replaced per 100 sold">Replaced /100</th><th className="num" title="What one piece cost you, before GST">Buy price</th><th className="num" title="Replaced pieces at your cost, less what suppliers took back, plus visit fees -- per piece sold">Faults a piece</th><th className="num">Raise by</th><th className="num">of buy price</th></tr>);
  const line = (r: Row, depth: number, onClick: () => void, label: React.ReactNode) => (
    <tr key={`${depth}|${r.key || r.item}`} style={{ cursor: 'pointer', background: depth ? 'var(--surface-2)' : undefined }} onClick={onClick}>
      <td style={{ paddingLeft: 12 + depth * 16 }}>{label}</td>
      <td className="num">{num(r.soldQ)}{depth === 0 && r.prevQ > 0 && <div className="dim" style={tiny} title={`What breaks now was mostly sold earlier, so faults are counted against the pieces sold in these dates AND the months before (up to 12, as far as the books go): ${num(r.soldQ + r.prevQ)} pieces (${num(r.soldQ)} + ${num(r.prevQ)}), month for month.`}>+{num(r.prevQ)} sold the months before, counted too</div>}</td>
      <td className="num"><Per100 r={r} field="visitPer100" /></td>
      <td className="num"><Per100 r={r} field="replPer100" /></td>
      <td className="num">{r.avgBuy == null ? <span className="dim">—</span> : inr(r.avgBuy)}{r.avgSell != null && <div className="dim" style={tiny}>sells {inr(r.avgSell)}</div>}</td>
      <td className="num">{r.perPiece == null ? <span className="dim">—</span> : `₹${r.perPiece.toFixed(r.perPiece < 10 ? 1 : 0)}`}<div className="dim" style={tiny}>{lakh(r.faultCost)} in all</div></td>
      <td className="num"><Raise r={r} /></td>
      <td className="num">{r.pctOfBuy == null ? <span className="dim">—</span> : <span style={{ color: toneVar(buyTone(r.pctOfBuy)) }}>{pc(r.pctOfBuy, 1)}</span>}{r.pctOfMargin != null && <div className="dim" style={tiny}>{pc(r.pctOfMargin, 0)} of margin</div>}</td>
    </tr>
  );
  const table = (list: Row[]) => (
    <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead>{head}</thead><tbody>
      {list.map((r) => (
        <React.Fragment key={r.key}>
          {line(r, 0, () => setOpen(open === r.key ? null : r.key), <><span className="dim">{open === r.key ? '▾ ' : '▸ '}</span><b>{r.key}</b></>)}
          {open === r.key && r.items.map((i: Row) => line(i, 1, () => onItem(i.item), <><span className="dim">› </span>{i.item}{i.spare && <> <Pill tone="mute">spare</Pill></>}</>))}
        </React.Fragment>
      ))}
    </tbody></table></div>
  );
  return (<>
    <Headline
      eyebrow={eyebrow}
      value={t.raiseBy == null ? '—' : `₹${num(t.raiseBy)} a piece`} tone={tone}
      sentence={<>Across {ownBrand()}, faults cost you about <b>{t.perPiece == null ? '—' : `₹${t.perPiece.toFixed(0)}`}</b> on every piece sold{t.pctOfBuy != null && <> — <b style={{ color: toneVar(tone) }}>{pc(t.pctOfBuy, 1)}</b> of what a piece costs you</>}.
        {' '}Raise each product by its own figure below and its faults pay for themselves.
        {top && <> <b>{top.key}</b> needs the most: ₹{num(top.raiseBy)} a piece ({pc(top.pctOfBuy, 1)} of its buy price).</>}</>}
      facts={<>
        <span className="dim" style={tiny}>{num(t.soldQ)} pieces sold · {num(t.visits)} repair visits · {num(t.replQ)} pieces replaced</span>
      </>}
    />
    <Card title="How much to raise each product" sub="Tap a product for its items; tap an item for its notes. Faults a piece = the replaced pieces at your cost, less what suppliers took back, plus the centres' visit fees, for every piece sold (the pieces of these dates and the year before, still under warranty). Before GST.">
      {fam.length === 0 ? <Empty title="No appliance sold or replaced in these dates" /> : table(fam)}
      <Foot>Red = faults eat 5% or more of the buy price; amber = 2.5% or more. An item's share of its product's visit fees goes by its pieces sold, since the centres write only the product, not the model.</Foot>
    </Card>
    {rest.length > 0 && (
      <Card title={`Other ${ownBrand()} items`} sub="LED, switches and the rest have no repair visits; these carry only their replaced pieces.">
        {table(rest)}
      </Card>
    )}
    {p.checkBuy?.length > 0 && (
      <Card title="Buy prices to check" sub="These items' buy price is a quarter above what they sell for, or under 40% of it, which is more likely a wrong Price Book link or pack size than a real cost. Their replaced pieces are valued at this price, so fix it in the Price Book and their figures above change.">
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr><th>Item</th><th>Product</th><th style={{ textAlign: 'right' }}>Buy price</th><th style={{ textAlign: 'right' }}>Sells</th><th style={{ textAlign: 'right' }}>Sold</th><th style={{ textAlign: 'right' }}>Replaced</th></tr></thead>
            <tbody>
              {p.checkBuy.map((c: Row) => (
                <tr key={c.item} onClick={() => onItem(c.item)} style={{ cursor: 'pointer' }}>
                  <td>{c.item} ›</td><td>{c.product}</td>
                  <td style={{ textAlign: 'right' }}>{inr(c.avgBuy)}</td><td style={{ textAlign: 'right' }}>{inr(c.avgSell)}</td>
                  <td style={{ textAlign: 'right' }}>{num(c.soldQ)}</td><td style={{ textAlign: 'right' }}>{num(c.replQ)}{c.cost > 0 ? ` (${inr(c.cost)})` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    )}
    <Card title="Not in any product">
      <div style={{ display: 'grid', gap: 6, padding: '12px 16px 16px', fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>
        {p.loose?.jobs > 0 && <div><b>{num(p.loose.jobs)} repair visits ({inr(p.loose.fees)})</b> name no product the books sell, so no product carries them; they are in the total above.</div>}
        {p.running?.value > 0 && <div><b>Replacement freight and staff ({lakh(p.running.value)})</b> from Tally are not in any product. Spread on every piece sold they add about <b>₹{p.running.perPiece == null ? '—' : p.running.perPiece.toFixed(0)}</b> a piece more.</div>}
        <div>Buy price = the Price Book's cost before GST, else the last price paid to an outside supplier, for {num(t.buyPieces)} of the {num(t.soldQ)} pieces sold; "sells" = the average bill price before GST.</div>
      </div>
    </Card>
  </>);
}

export function SoldTab({ p, trend, bar, before = 12, eyebrow, onItem }: { p: Row; trend: Row[]; bar: number; before?: number; eyebrow: React.ReactNode; onItem: (item: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const t = p.total || {};
  const rows: Row[] = (p.rows || []).slice().sort((a: Row, b: Row) => b.replQ - a.replQ || b.soldQ - a.soldQ);
  const soldM = trend.map((m) => ({ month: m.month, value: m.soldQ || 0, last: m.last?.soldQ ?? null, partial: !!m.part }));
  const replM = trend.map((m) => ({ month: m.month, value: m.replQ || 0, last: m.last?.replQ ?? null, partial: !!m.part }));
  const maxRepl = Math.max(1, ...rows.map((r) => r.replQ || 0));
  return (<>
    <Headline
      eyebrow={eyebrow}
      value={t.replPer100 != null ? `${t.replPer100} per 100` : '—'} tone={undefined}
      sentence={<><b>{num(t.soldQ)}</b> {ownBrand()} pieces sold, <b>{num(t.replQ)}</b> replaced and <b>{num(t.visits)}</b> repair visits.
        {' '}{before > 0
          ? <>Counting the <b>{num(t.prevQ)}</b> pieces sold in the {before} months before (still under warranty), about <b>{t.replPer100 ?? '—'}</b> of every 100 come back for a new piece and <b>{t.visitPer100 ?? '—'}</b> need a repair visit, month for month. In these dates alone it is <b>{t.periodPer100 ?? '—'}</b> back per 100 sold.</>
          : <>For every 100 sold, about <b>{t.replPer100 ?? '—'}</b> come back for a new piece and <b>{t.visitPer100 ?? '—'}</b> need a repair visit. The books have no earlier months, so these dates alone are counted.</>}</>}
    />
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
      <Card title="Pieces sold, month by month" sub="The grey mark is the same month last year. Hover a bar for the figures.">
        <MonthBars months={soldM} fmt={(v) => `${num(v)} pieces`} height={110} />
      </Card>
      <Card title="Pieces replaced, month by month" sub="The grey mark is the same month last year. Hover a bar for the figures.">
        <MonthBars months={replM} fmt={(v) => `${num(v)} pieces`} height={110} tone="bad" />
      </Card>
    </div>
    <Card title="Sold vs replaced, by product" sub={`Tap a product for its months and items; tap an item for its notes. per 100 = ${before > 0 ? `pieces per month against pieces sold per month over these dates and the ${before} months before` : 'pieces back per 100 sold in these dates'} (${ownBrand()} overall ${bar || '—'}).`}>
      {rows.length === 0 ? <Empty title="Nothing sold or replaced in these dates" /> : (
        <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Product</th><th className="num">Sold</th><th className="num">Replaced</th><th className="num">per 100</th><th className="num">Repair visits</th><th className="num">per 100</th><th className="num">Cost to you</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <React.Fragment key={r.key}>
              <tr style={{ cursor: 'pointer' }} onClick={() => setOpen(open === r.key ? null : r.key)}>
                <td><span className="dim">{open === r.key ? '▾ ' : '▸ '}</span><b>{r.key}</b>{!r.family && <span className="dim" style={tiny}> · Tally group</span>}</td>
                <td className="num">{num(r.soldQ)}</td><td className="num">{num(r.replQ)}</td><td className="num"><Per100 r={r} field="replPer100" bar={bar} /></td>
                <td className="num">{r.family ? num(r.visits) : <span className="dim">—</span>}</td><td className="num">{r.family ? <Per100 r={r} field="visitPer100" /> : <span className="dim">—</span>}</td>
                <td className="num">{lakh(r.faultCost)}</td><td style={{ width: 100 }}><Bar pct={(r.replQ / maxRepl) * 100} tone={rateTone(r.replPer100, bar)} /></td>
              </tr>
              {open === r.key && (<>
                <tr><td colSpan={8} style={{ background: 'var(--surface-2)' }}>
                  <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', padding: '8px 4px' }}>
                    <div><div className="dim" style={tiny}>Sold each month</div><MonthBars months={r.months.map((m: Row) => ({ month: m.month, value: m.soldQ }))} fmt={(v) => `${num(v)} sold`} height={60} /></div>
                    <div><div className="dim" style={tiny}>Replaced each month</div><MonthBars months={r.months.map((m: Row) => ({ month: m.month, value: m.replQ }))} fmt={(v) => `${num(v)} replaced`} height={60} tone="bad" /></div>
                    {r.family && r.visits > 0 && <div><div className="dim" style={tiny}>Repair visits each month</div><MonthBars months={r.months.map((m: Row) => ({ month: m.month, value: m.visits }))} fmt={(v) => `${num(v)} visits`} height={60} tone="warn" /></div>}
                  </div>
                </td></tr>
                {r.items.map((i: Row) => (
                  <tr key={i.item} style={{ cursor: 'pointer', background: 'var(--surface-2)' }} onClick={() => onItem(i.item)}>
                    <td style={{ paddingLeft: 28 }}><span className="dim">› </span>{i.item}{i.spare && <> <Pill tone="mute">spare</Pill></>}</td>
                    <td className="num">{i.spare ? <span className="dim">{num(i.spareQ)} spares</span> : num(i.soldQ)}</td><td className="num">{num(i.replQ)}</td><td className="num"><Per100 r={i} field="replPer100" bar={bar} /></td>
                    <td className="num dim" title="Its share of the product's visits, by pieces sold">{r.family && !i.spare ? num(i.visits) : '—'}</td><td className="num" /><td className="num">{lakh(i.faultCost)}</td><td />
                  </tr>
                ))}
              </>)}
            </React.Fragment>
          ))}</tbody></table></div>
      )}
      <Foot>Months: {trend.length ? `${monthShort(trend[0].month)} – ${monthShort(trend[trend.length - 1].month)}` : '—'}. Cost to you = replaced pieces at your cost, less what suppliers took back, plus visit fees. Spares sold are not counted as pieces sold.</Foot>
    </Card>
  </>);
}
