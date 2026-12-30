import { CSV_BOM, csvCell } from '../../utils/csvCell';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAllFirmsScope } from '../../app/firmScope';
import { useCompany } from '../../app/company';
import { getAdapter } from '../../config/dataSource';
import { Hero, Fact, PeriodBar, usePeriod, Card, Headline, LoadingBooks, Foot, Bar, useMore, MonthBars, Btn, Seg, Empty, Spinner, Pill, lakh, n0, day, monthShort, firm3Of, fyStartIso, type Firm3, type Tone } from '../expenses/look';

type Tab = 'answer' | 'items' | 'groups';
type Row = Record<string, any>;
const ymd = (iso: string) => iso.replace(/-/g, '');
const per100 = (v: number | null | undefined) => (v == null ? '—' : v > 0 && v < 0.01 ? 'under 0.01' : v.toFixed(v >= 10 ? 0 : v > 0 && v < 0.1 ? 2 : 1));
const toneOf = (v: number | null | undefined): Tone => (v == null ? 'mute' : v >= 5 ? 'bad' : v >= 2 ? 'warn' : 'ok');
const toneVar = (v: number | null | undefined) => { const t = toneOf(v); return t === 'mute' ? 'var(--text-3)' : `var(--${t})`; };
const nextMonth = (m: string) => { const y = Number(m.slice(0, 4)); const mo = Number(m.slice(4, 6)); return mo === 12 ? `${y + 1}01` : `${y}${String(mo + 1).padStart(2, '0')}`; };
const daysIn = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(4, 6)), 0).getDate();

function toCsv(rows: Row[]) {
  const head = ['Item', 'Group', 'Sold', 'Replaced', 'Per 100 sold', 'Replacement notes', 'Shops', 'Last replaced', 'Replaced value (bill price)'];
  return [head, ...rows.map((r) => [r.name, r.group, r.sold, r.replaced, r.ratioPct ?? '', r.replacementBills, r.parties, r.lastReplaced || '', r.replacedValue])].map((l) => l.map(csvCell).join(',')).join('\n');
}

export default function ReplacementRatioPage() {
  const { firm: topFirm } = useApp();
  const p = usePeriod('fy');
  const [company, setCompany] = useState<Firm3>(() => firm3Of(topFirm));
  const allFirms = useAllFirmsScope();
  const fullName = useCompany((s) => (company === 'all' ? allFirms : s.firms.find((f) => f.key === company)?.name || company));
  const own = useCompany((s) => (s.profile.brand.mode === 'match' ? s.profile.brand.name : '')) || 'Own brand';
  useEffect(() => { setCompany(firm3Of(topFirm)); }, [topFirm]);
  const [brand, setBrand] = useState<'all' | 'avatar'>('all');
  const [tab, setTab] = useState<Tab>('answer');
  const [d, setD] = useState<Row | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [tick, setTick] = useState(0);
  const [show, setShow] = useState<'replaced' | 'all'>('replaced');
  const [minSold, setMinSold] = useState(10);
  const [group, setGroup] = useState('');
  const [find, setFind] = useState('');
  const [showNums, setShowNums] = useState(false);

  useEffect(() => {
    if (!p.from || !p.to) return;
    setBusy(true); setErr('');
    getAdapter().get<any>('/replacement-ratio', { firm: fullName, from: ymd(p.from), to: ymd(p.to), brand })
      .then(setD).catch((e: any) => setErr(e?.message || 'Request failed')).finally(() => setBusy(false));
  }, [p.from, p.to, fullName, brand, tick]);

  const total: Row | undefined = d?.total;
  const last: Row | null = d?.last?.total || null;
  const tone: Tone = total?.ratioPct == null ? 'mute'
    : last?.ratioPct != null && total.ratioPct > last.ratioPct * 1.15 && toneOf(total.ratioPct) === 'ok' ? 'warn' : toneOf(total.ratioPct);

  const forecast = useMemo(() => {
    if (!total || p.period !== 'fy') return null;
    const end = `${Number(fyStartIso().slice(0, 4)) + 1}-03-31`;
    const done = (Date.parse(p.to) - Date.parse(p.from)) / 864e5 + 1;
    const left = (Date.parse(end) - Date.parse(p.to)) / 864e5;
    if (done <= 0 || left <= 0) return null;
    const k = (done + left) / done;
    return { end, replaced: Math.round(total.replaced * k), value: Math.round(total.replacedValue * k), perDay: total.replaced / done };
  }, [total, p.period, p.from, p.to]);

  const months = useMemo(() => {
    const rows: Row[] = d?.byMonth || [];
    const lastBy = new Map<string, Row>((d?.last?.byMonth || []).map((m: Row) => [m.month.slice(4), m]));
    const toD = ymd(p.to); const nowM = toD.slice(0, 6);
    const out: any[] = rows.map((m) => ({ month: m.month, value: m.replaced, last: lastBy.get(m.month.slice(4))?.replaced ?? null, partial: m.month === nowM && toD < `${nowM}${daysIn(nowM)}`, tone: (m.ratioPct != null && m.ratioPct >= 5 ? 'bad' : undefined) as Tone | undefined }));
    if (forecast && out.length) {
      let m = out[out.length - 1].month;
      const endM = forecast.end.replace(/-/g, '').slice(0, 6);
      while (m < endM) { m = nextMonth(m); out.push({ month: m, value: Math.round(forecast.perDay * daysIn(m)), last: lastBy.get(m.slice(4))?.replaced ?? null, partial: false, forecast: true }); }
    }
    return out;
  }, [d, forecast, p.to]);

  const allRows: Row[] = d?.rows || [];
  const rows = useMemo(() => allRows.filter((r) =>
    (show === 'all' || r.replaced > 0) && (r.sold >= minSold || (show === 'replaced' && r.sold === 0 && minSold === 0)) && (!group || r.group === group)
    && (!find || `${r.name} ${r.group} ${r.subGroup}`.toLowerCase().includes(find.toLowerCase()))), [allRows, show, minSold, group, find]);
  const more = useMore(rows, 60);
  const act = useMemo(() => allRows.filter((r) => r.sold >= 20 && (r.ratioPct ?? 0) >= 2).sort((a, b) => b.replaced - a.replaced).slice(0, 12), [allRows]);
  const groups: Row[] = d?.groups || [];
  const maxG = Math.max(1, ...groups.map((g) => g.replaced || 0));

  const download = () => {
    const blob = new Blob([CSV_BOM + toCsv(rows)], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `replacement-ratio-${ymd(p.from)}-${ymd(p.to)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const openGroup = (g: string) => { setGroup(g); setFind(''); more.reset(); setTab('items'); };

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'answer', label: 'The answer' },
    { key: 'items', label: 'Items', count: total?.products || undefined },
    { key: 'groups', label: 'Groups', count: groups.length || undefined },
  ];

  return (
    <div className="pb" style={{ display: 'grid', gap: 16 }}>
      <Hero<Tab>
        title="Replacement Ratio"
        sub="How many of the pieces you sell come back on a replacement note, item by item, across every book of the firm."
        facts={total ? (<>
          <Fact value={per100(total.ratioPct)} label="back per 100 sold" tone={tone} />
          <Fact value={n0(total.replaced)} label={`pieces back of ${n0(total.sold)} sold`} />
          {last && <Fact value={per100(last.ratioPct)} label="last year, same dates" tone="mute" />}
          {forecast && <Fact value={n0(forecast.replaced)} label="back by 31 March at this pace" />}
        </>) : undefined}
        tabs={tabs} tab={tab} onTab={setTab}
      />

      <PeriodBar p={p} firm={company} setFirm={setCompany} busy={busy}>
        <Seg<'all' | 'avatar'> value={brand} onChange={setBrand} options={[{ key: 'all', label: 'All products' }, { key: 'avatar', label: `${own} only` }]} />
        <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{day(p.from)} – {day(p.to)}</span>
      </PeriodBar>

      {err && !d ? <Empty title="The figures did not open" sub={err} action={<Btn onClick={() => setTick((t) => t + 1)}>Try again</Btn>} />
        : !d || !total ? <Spinner label="Reading the replacement notes and sales bills…" />
          : (<>
            <LoadingBooks loading={d.loading} />

            {tab === 'answer' && (<>
              <Headline
                eyebrow={brand === 'avatar' ? `${own} pieces back per 100 sold` : 'Pieces back per 100 sold'}
                value={per100(total.ratioPct)} tone={tone}
                sentence={total.sold > 0
                  ? <>Out of every 100 pieces sold, <b>{per100(total.ratioPct)}</b> came back on a replacement note: {n0(total.replaced)} of {n0(total.sold)} pieces, across {n0(total.products)} items{last?.ratioPct != null ? <>, against <b>{per100(last.ratioPct)}</b> on the same dates last year</> : null}.</>
                  : <>No sales bills in these dates.</>}
                facts={<>
                  <Fact value={lakh(total.replacedValue)} label="on the notes (bill price)" title="At the price written on the replacement notes. What the pieces cost you is on Service cost." />
                  {last && <Fact value={n0(last.replaced)} label="pieces back last year" tone="mute" />}
                  {forecast && <Fact value={lakh(forecast.value)} label="on the notes by 31 March" />}
                </>}
              />

              <Card title="Month by month" sub={<>Pieces back each month{d.last ? ' · grey line = the same month last year' : ''}{forecast ? ' · striped = the months left to 31 March at this pace' : ''}. Red bars had 5 or more back per 100 sold.</>}
                right={<Btn small onClick={() => setShowNums((v) => !v)}>{showNums ? 'Hide the numbers' : 'Show the numbers'}</Btn>}>
                {months.length ? <MonthBars months={months} fmt={(n) => `${n0(n)} pieces`} /> : <Foot>No replacement notes in these dates.</Foot>}
                {showNums && (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Month</th><th className="num">Sold</th><th className="num">Back</th><th className="num">per 100</th><th className="num">Last year per 100</th><th className="num">On the notes</th></tr></thead>
                    <tbody>{(d.byMonth || []).map((m: Row) => { const l = (d.last?.byMonth || []).find((x: Row) => x.month.slice(4) === m.month.slice(4)); return (
                      <tr key={m.month}><td>{monthShort(m.month)}</td><td className="num">{n0(m.sold)}</td><td className="num">{n0(m.replaced)}</td><td className="num" style={{ color: toneVar(m.ratioPct), fontWeight: 600 }}>{per100(m.ratioPct)}</td><td className="num dim">{per100(l?.ratioPct)}</td><td className="num">{lakh(m.replacedValue)}</td></tr>); })}</tbody></table></div>
                )}
              </Card>

              <Card title="Worth acting on" sub="Items sold 20 or more times with 2 or more back per 100, most pieces back first. Talk to the supplier, or check the batch.">
                {act.length ? (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Item</th><th>Group</th><th className="num">Sold</th><th className="num">Back</th><th className="num">per 100</th><th className="num">Shops</th><th>Last back</th></tr></thead>
                    <tbody>{act.map((r) => (
                      <tr key={r.name}><td><b>{r.name}</b></td><td className="dim">{r.group || '—'}</td><td className="num">{n0(r.sold)}</td><td className="num">{n0(r.replaced)}</td><td className="num"><Pill tone={toneOf(r.ratioPct)}>{per100(r.ratioPct)}</Pill></td><td className="num">{r.parties}</td><td className="dim">{day(r.lastReplaced)}</td></tr>))}</tbody></table></div>
                ) : <Foot>No item sold 20 or more times has 2 or more back per 100.</Foot>}
              </Card>

              {groups.length > 0 && (
                <Card title="Groups with the most pieces back" sub="Tap a group to see its items." pad>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(190px, 100%), 1fr))', gap: 10 }}>
                    {groups.slice(0, 12).map((g) => (
                      <button key={g.group} className="pb-card" style={{ padding: 12, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 4, font: 'inherit', color: 'inherit' }} onClick={() => openGroup(g.group)}>
                        <span style={{ fontWeight: 600, fontSize: 'var(--t-sm)' }}>{g.group || '(no group)'}</span>
                        <span className="pb-num" style={{ fontSize: 22, fontWeight: 800, color: toneVar(g.ratioPct) }}>{per100(g.ratioPct)}<span style={{ fontSize: 'var(--t-tiny)', fontWeight: 500, color: 'var(--text-3)' }}> per 100</span></span>
                        <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{n0(g.replaced)} back of {n0(g.sold)} sold · {g.replacedProducts} items</span>
                      </button>
                    ))}
                  </div>
                </Card>
              )}
            </>)}

            {tab === 'items' && (
              <Card title="Every item" sub="Pieces sold on sales bills and pieces back on replacement notes, over the same dates and books."
                right={<span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input className="pb-input pb-search" style={{ width: 'min(220px, 100%)' }} placeholder="Find an item or group" value={find} onChange={(e) => { setFind(e.target.value); more.reset(); }} />
                  <Btn small onClick={download}>Download CSV</Btn>
                </span>}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: '10px 16px' }}>
                  <Seg<'replaced' | 'all'> value={show} onChange={(v) => { setShow(v); more.reset(); }} options={[{ key: 'replaced', label: 'Replaced only' }, { key: 'all', label: 'All products' }]} />
                  <Seg<string> value={String(minSold)} onChange={(v) => { setMinSold(Number(v)); more.reset(); }} options={[0, 10, 50, 100, 500].map((n) => ({ key: String(n), label: n === 0 ? 'Any sold' : `${n}+ sold` }))} />
                  {group && <Btn small tone="ghost" onClick={() => setGroup('')}>Group: {group} ✕</Btn>}
                  <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{n0(rows.length)} items</span>
                </div>
                {rows.length ? (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Item</th><th>Group</th><th className="num">Sold</th><th className="num">Back</th><th className="num">per 100</th><th style={{ minWidth: 90 }}></th><th className="num">Notes</th><th className="num">Shops</th><th>Last back</th></tr></thead>
                    <tbody>{more.shown.map((r) => (
                      <tr key={r.name}><td><b>{r.name}</b></td><td className="dim">{r.group || '—'}{r.subGroup && r.subGroup !== r.group ? ` · ${r.subGroup}` : ''}</td><td className="num">{n0(r.sold)}</td><td className="num">{n0(r.replaced)}</td>
                        <td className="num" style={{ color: toneVar(r.ratioPct), fontWeight: 600 }}>{r.sold > 0 ? per100(r.ratioPct) : 'no sales'}</td>
                        <td><Bar pct={Math.min(100, (r.ratioPct ?? 0) * 10)} tone={toneOf(r.ratioPct)} /></td>
                        <td className="num">{r.replacementBills || '—'}</td><td className="num">{r.parties || '—'}</td><td className="dim">{day(r.lastReplaced)}</td></tr>))}</tbody></table>{more.more}</div>
                ) : <Foot>No item matches.</Foot>}
              </Card>
            )}

            {tab === 'groups' && (
              <Card title="By group" sub="Each stock group's pieces back per 100 sold. Tap a group for its items.">
                {groups.length ? (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Group</th><th className="num">Items replaced</th><th className="num">Sold</th><th className="num">Back</th><th style={{ minWidth: 100 }}></th><th className="num">per 100</th><th className="num">On the notes</th></tr></thead>
                    <tbody>{groups.map((g) => (
                      <tr key={g.group} style={{ cursor: 'pointer' }} onClick={() => openGroup(g.group)}><td><b>{g.group || '(no group)'}</b></td><td className="num">{g.replacedProducts} of {g.products}</td><td className="num">{n0(g.sold)}</td><td className="num">{n0(g.replaced)}</td>
                        <td><Bar pct={(g.replaced / maxG) * 100} tone={toneOf(g.ratioPct)} /></td>
                        <td className="num" style={{ color: toneVar(g.ratioPct), fontWeight: 600 }}>{per100(g.ratioPct)}</td><td className="num">{lakh(g.replacedValue)}</td></tr>))}</tbody></table></div>
                ) : <Foot>No replacement notes in these dates.</Foot>}
              </Card>
            )}

            <Card title="How these are counted" pad>
              <div style={{ display: 'grid', gap: 6, fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>
                <div><b>Back</b> = the pieces on replacement notes ({(d.replacementTypes || []).join(', ') || 'none in these dates'}). Only the piece coming in counts: some companies' stock journal also writes the piece going out, and that line is left out.{d.undone?.notes > 0 ? ` ${n0(d.undone.notes)} "replacement" note${d.undone.notes === 1 ? '' : 's'} (${n0(d.undone.pieces)} pieces) only undo${d.undone.notes === 1 ? 'es' : ''} a wrong bill and ${d.undone.notes === 1 ? 'is' : 'are'} not counted.` : ''}</div>
                <div><b>Sold</b> = the pieces on real sales bills over the same dates.{d.sparesSold > 0 ? ` ${n0(d.sparesSold)} ${own} spare parts sold (capacitors, motors, elements) are not pieces of a product: they have their own lines under Items and are not in the totals.` : ''} An item replaced but not sold in these dates shows "no sales".</div>
                <div><b>per 100</b> = back ÷ sold × 100, these dates alone. 5 or more is red, 2 or more is amber. {brand === 'avatar' ? `Only ${own} items are counted.` : `Every brand is counted; pick "${own} only" for your own items.`} Service cost counts the same pieces back and sold, but its headline also counts the pieces sold in the months before (still under warranty), month for month, so the two can differ; its Sold vs replaced tab shows the "these dates alone" figure too.</div>
                {(d.ownCompany?.sold > 0 || d.ownCompany?.replaced > 0) && <div><b>Left out</b>: bills between our own companies are not sales to a customer: {n0(d.ownCompany.sold)} pieces sold and {n0(d.ownCompany.replaced)} back on them are not counted above. They stay in the books and the transaction reports.</div>}
                <div><b>Books read</b>: {(d.books || []).join(', ') || '—'}.{d.last ? ` Last year = ${day(d.last.from)} – ${day(d.last.to)}.` : ''}{forecast ? " The forecast keeps this year's pace per day to 31 March." : ''}</div>
                <div>Rupees here are at the price on the note. What the pieces really cost you, less what the supplier took back, is on <Link to="/service-cost">Service cost</Link>.</div>
              </div>
            </Card>
          </>)}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/service-cost">Service &amp; replacement cost</Link>
        <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/replacement-management">Replacement desk</Link>
        <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/service-centres">Service centre desk</Link>
      </div>
    </div>
  );
}
