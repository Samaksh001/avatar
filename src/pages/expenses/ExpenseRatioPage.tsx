import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { call, post, rupees, inr, pc, dmy, toYmd, toIso, TONE, BAND_LABEL, fileToBase64, type Row } from './api';
import { Months, Movers, Ledgers } from './TallyParts';
import { HeadsTree, Staff, SalesBoard, ForecastDesk } from './Deep';
import { Hero, Fact, PeriodBar, usePeriod, Card, Headline, Foot, Note, MonthBars, Btn, Spinner, bandTone, firmName, TabGuard } from './look';
import { useFirmButtons, ownBrand } from '../../app/company';
import { useTopBarFirm3, useTopBarPeriod } from './topBar';


type Tab = 'todo' | 'company' | 'salesmen' | 'staff' | 'forecast' | 'ledgers' | 'sheet';

function Finding({ g, onHead }: { g: Row; onHead?: (head: string) => void }) {
  return (
    <div className="card flex gap-3 p-3 text-sm" style={{ borderLeft: `4px solid ${TONE[g.tone] || 'var(--border)'}` }}>
      <div className="leading-relaxed">{g.text}{g.head && onHead && <> <button type="button" className="pb-btn pb-btn-quiet pb-btn-sm" style={{ marginLeft: 4 }} onClick={() => onHead(g.head)}>See this head</button></>}</div>
    </div>
  );
}

function Stat({ label, value, sub, color }: { label: string; value: React.ReactNode; sub?: React.ReactNode; color?: string }) {
  return <div className="card p-3"><div className="text-xs" style={{ color: 'var(--text-3)' }}>{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: color || 'var(--text)' }}>{value}</div>{sub && <div className="text-xs" style={{ color: 'var(--text-3)' }}>{sub}</div>}</div>;
}

function Band({ b }: { b?: string }) {
  return <span className="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold" style={{ color: TONE[b || 'unknown'], border: `1px solid ${TONE[b || 'unknown']}` }}>{BAND_LABEL[b || 'unknown'] || b}</span>;
}

function Company({ a }: { a: Row }) {
  const [open, setOpen] = useState<string | null>(null);
  const c = a.company;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={`Expenses, ${dmy(a.from)} to ${dmy(a.asOn)}`} value={pc(c.pct)} sub={`${rupees(c.expense)} on ${rupees(c.sales)} sales`} color={TONE[c.band]} />
        <Stat label="Same dates last year" value={pc(c.prevPct)} sub={c.prevExpense != null ? `${rupees(c.prevExpense)} on ${rupees(c.prevSales)}` : 'Nothing to compare yet'} />
        <Stat label={`Sales for ${a.settings.target}%`} value={rupees(c.salesForTarget)} sub={c.salesGapForTarget > 0 ? `${rupees(c.salesGapForTarget)} more than now` : `already there — ${rupees(c.roomUnderTarget)} of room`} />
        <Stat label={`Never over ${a.settings.ceiling}%`} value={rupees(c.salesForCeiling)} sub="the least sales these costs can stand" />
      </div>
      {a.firms?.length > 0 && <div className="card p-3 text-sm">
        <div className="mb-2 font-semibold">Each firm</div>
        <div className="grid gap-2 md:grid-cols-2">{a.firms.map((f: Row) => f.noSheet ? <div key={f.firm} className="rounded bg-[var(--surface-2)] p-2"><b>{firmName(f.firm)}</b> — <span style={{ color: 'var(--text-3)' }}>no expense sheet yet. This sheet is {firmName(c.sheetFirm)}'s own; {firmName(f.firm)} sold about {rupees(f.sales)} in the same dates. Load {firmName(f.firm)}'s sheet on Sheet &amp; heads.</span></div> : <div key={f.firm} className="rounded bg-[var(--surface-2)] p-2"><b>{firmName(f.firm)}</b> — {pc(f.pct)} <span style={{ color: 'var(--text-3)' }}>· {rupees(f.expense)} on about {rupees(f.sales)} ({f.salesShare}% of Tally sales). Its own heads {rupees(f.ownHeads)}, its share of the combined ones {rupees(f.sharedHeads)}.</span></div>)}</div>
      </div>}
      <div className="card overflow-hidden">
        <div className="border-b border-[var(--border)] p-3 text-xs" style={{ color: 'var(--text-3)' }}>Every head as a share of sales. Tap a group to see its heads. A head with no figure is left out, never counted as zero.</div>
        <table className="w-full text-sm"><thead><tr className="text-left text-xs" style={{ color: 'var(--text-3)' }}><th className="p-2">Group</th><th className="p-2 text-right">This year</th><th className="p-2 text-right">%</th><th className="p-2 text-right">Last year</th><th className="p-2 text-right">%</th></tr></thead>
          <tbody>{a.groups.map((g: Row) => (
            <React.Fragment key={g.group}>
              <tr className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--surface-2)]" onClick={() => setOpen(open === g.group ? null : g.group)}>
                <td className="p-2 font-semibold">{open === g.group ? '▾' : '▸'} {g.group}</td><td className="p-2 text-right tabular-nums">{inr(g.amount)}</td><td className="p-2 text-right tabular-nums">{pc(g.pct)}</td><td className="p-2 text-right tabular-nums">{inr(g.prevAmount)}</td><td className="p-2 text-right tabular-nums">{pc(g.prevPct)}</td>
              </tr>
              {open === g.group && a.heads.filter((h: Row) => h.group === g.group).map((h: Row) => (
                <tr key={h.head} className="bg-[var(--surface-2)] text-[13px]">
                  <td className="p-2 pl-6">{h.label}{Object.keys(h.firms || {}).filter((f) => f !== 'combined').length > 0 && <span className="ml-1 text-[11px]" style={{ color: 'var(--text-3)' }}>({Object.entries(h.firms).map(([f, v]) => `${firmName(f)} ${inr(v)}`).join(', ')})</span>}</td>
                  <td className="p-2 text-right tabular-nums">{h.unknown ? <span style={{ color: 'var(--warn)' }}>not known</span> : inr(h.amount)}</td>
                  <td className="p-2 text-right tabular-nums" style={{ color: h.changePts >= 0.1 ? TONE.bad : h.changePts <= -0.05 ? TONE.good : undefined }}>{pc(h.pct, 3)}</td>
                  <td className="p-2 text-right tabular-nums">{h.prevUnknown ? <span style={{ color: 'var(--warn)' }}>not known</span> : inr(h.prevAmount)}</td>
                  <td className="p-2 text-right tabular-nums">{pc(h.prevPct, 3)}</td>
                </tr>
              ))}
            </React.Fragment>
          ))}
          <tr className="border-t-2 border-[var(--border)] font-semibold"><td className="p-2">Total</td><td className="p-2 text-right tabular-nums">{inr(c.expense)}</td><td className="p-2 text-right tabular-nums">{pc(c.pct)}</td><td className="p-2 text-right tabular-nums">{inr(c.prevExpense)}</td><td className="p-2 text-right tabular-nums">{pc(c.prevPct)}</td></tr>
          </tbody></table>
      </div>
    </div>
  );
}

function SalesmanDetail({ x, s }: { x: Row; s: Row }) {
  return (
    <div className="grid gap-3 bg-[var(--surface-2)] p-3 text-[13px] md:grid-cols-3">
      <div><div className="mb-1 font-semibold">Cost and need</div>
        {x.costEntered ? <ul className="space-y-0.5">
          <li>Salary {inr(x.salary)} · tour {inr(x.tour)} · travel {inr(x.travel)}{x.other ? ` · other ${inr(x.other)}` : ''}</li>
          <li>Own cost {pc(x.ownPct)} of his sales; with the office's share {pc(x.loadedPct)}</li>
          <li>Sales for {s.target}%: <b>{rupees(x.salesNeeded)}</b>{x.salesGap > 0 ? ` (${rupees(x.salesGap)} more)` : ' — already there'}</li>
          <li>Least sales to stay under {s.ceiling}%: {rupees(x.salesNeededCeiling)}</li>
          <li>{s.incrementPct}% raise = {inr(x.raise)} a period: needs sales of {rupees(x.salesForRaise)}{x.earnedRaise ? ' — he already has it' : ''}</li>
          {x.raiseFromAvatar != null && <li>Paid for by {rupees(x.raiseFromAvatar)} more {ownBrand()}{x.raiseFromOthers != null ? `, or ${rupees(x.raiseFromOthers)} of other brands` : ''}</li>}
        </ul> : <div style={{ color: 'var(--text-3)' }}>No salary, tour or travel tied to him yet (Tally ledgers tab).</div>}
      </div>
      <div><div className="mb-1 font-semibold">By brand (margin at purchase rate)</div>
        {(x.byBrand || []).slice(0, 12).map((b: Row) => <div key={b.key} className="flex justify-between gap-2"><span style={{ fontWeight: b.avatar ? 600 : 400 }}>{b.key}</span><span className="tabular-nums">{rupees(b.sales)} · {b.marginPct == null ? 'no cost' : pc(b.marginPct, 1)}</span></div>)}
      </div>
      <div><div className="mb-1 font-semibold">By town</div>
        {(x.byTown || []).slice(0, 12).map((t: Row) => <div key={t.key} className="flex justify-between gap-2"><span>{t.key} <span style={{ color: 'var(--text-3)' }}>({t.shops} shops)</span></span><span className="tabular-nums">{rupees(t.sales)}</span></div>)}
        {x.byFirm && <div className="mt-2" style={{ color: 'var(--text-3)' }}>{Object.entries(x.byFirm).map(([f, v]) => `${firmName(f)} ${rupees(v)}`).join(' · ')}</div>}
      </div>
    </div>
  );
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = (k: string) => `${MONTH[Number(k.slice(4, 6)) - 1]} ${k.slice(2, 4)}`;
const Light = ({ b }: { b?: string }) => <span aria-label={BAND_LABEL[b || 'unknown']} title={BAND_LABEL[b || 'unknown']} className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: TONE[b || 'unknown'] }} />;

function Answer({ a, go, onHead }: { a: Row; go: (t: Tab) => void; onHead?: (head: string) => void }) {
  const [nums, setNums] = useState(false);
  const f = a.forecast; const s = a.settings;
  const main = f?.last3Rate || f?.ytdRate;
  // Same sum as the Forecast tab: catch up for the whole year, unless that cut is more than the month's whole expense.
  const reach = !!main && main.catchUpCutPerMonth != null && main.catchUpCutPerMonth < main.expensePerMonthAhead;
  const more = reach ? main.catchUpSalesPerMonth : main?.moreSalesPerMonth;
  const cut = reach ? main.catchUpCutPerMonth : main?.cutPerMonth;
  const big = !main ? `Expenses so far are ${pc(a.company.pct)} of sales.` : main.underTarget
    ? `This year will end at ${pc(main.pct, 1)} — inside your ${s.target}%.`
    : `On track to ${pc(main.pct, 1)} — above your ${s.target}%. ${reach ? `To land on ${s.target}% by 31 March` : `${s.target}% for the whole year cannot be reached any more. To run at ${s.target}% from here on`}: sell ${rupees(more)} more a month, or cut ${rupees(cut)} a month.`;
  const range = (ks: string[]) => (ks?.length ? `${mon(ks[0])}–${mon(ks[ks.length - 1])}` : '');
  const bars = (f?.months || []).map((m: Row) => ({ month: m.month, value: m.actual != null ? m.actual : (m.projectedLast3Rate || 0), forecast: m.actual == null, partial: !!m.partial }));
  const tone = bandTone(main?.band || a.company.band);
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Headline
        eyebrow={main ? 'Expenses ÷ sales, where the year ends on 31 March' : 'Expenses ÷ sales so far'}
        value={pc(main ? main.pct : a.company.pct, 1)} tone={tone}
        sentence={<>{big}{f && <span style={{ display: 'block', marginTop: 6, fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>
          So far ({dmy(a.from)} to {dmy(a.asOn)}): {pc(a.company.pct)}. To 31 March {f.last3Rate && f.last3Months?.length > 0 && <>at the last {f.last3Months.length === 1 ? 'full month' : `${f.last3Months.length} months`}' pace ({range(f.last3Months)}): <b>{pc(f.last3Rate.pct)}</b>; </>}at the pace since 1 April: <b>{pc(f.ytdRate?.pct)}</b>.
          {main?.underTarget && main.roomPerMonth > 0 && <> There is room for about {rupees(main.roomPerMonth)} more cost a month.</>}
          {main && !main.underTarget && main.salesPerMonthAhead > 0 && <> A month now sells about {rupees(main.salesPerMonthAhead)} and costs {rupees(main.expensePerMonthAhead)}.</>}
        </span>}</>}
        facts={<>
          <Fact value={pc(a.company.pct)} label="so far" tone={bandTone(a.company.band)} />
          <Fact value={`${s.target}%`} label={`target · never over ${s.ceiling}%`} tone="mute" />
          {main && !main.underTarget && <Fact value={rupees(cut)} label="to cut a month" tone="bad" />}
          {main && !main.underTarget && <Fact value={rupees(more)} label="or sell more a month" tone="warn" />}
          {main?.underTarget && main.roomPerMonth > 0 && <Fact value={rupees(main.roomPerMonth)} label="room a month" tone="ok" />}
        </>}
      />
      {a.guidance?.length > 0 && <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))' }}>{a.guidance.slice(0, 6).map((g: Row, i: number) => <Finding key={i} g={g} onHead={onHead} />)}</div>}
      {f && <Card title="Sales by month" sub="Solid = sold · faded = this month so far · striped = expected to 31 March at the last 3 months' pace."
        right={<Btn small onClick={() => setNums(!nums)}>{nums ? 'Hide the numbers' : 'Show the numbers'}</Btn>}>
        <MonthBars months={bars} fmt={(n) => rupees(n)} />
        {f.notes?.length > 0 && <Foot>{f.notes.join(' ')}</Foot>}
        {nums && <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Month</th><th className="num">Actual sales</th><th className="num">Expected (3-month pace)</th><th className="num">Expected (year pace)</th><th className="num">{f.months.some((m: Row) => m.expenseActual != null) ? 'Expense' : 'Expense (even)'}</th><th className="num">Expense ÷ sales</th></tr></thead>
          <tbody>{f.months.map((m: Row) => { const sales = m.actual != null && !m.partial ? m.actual : m.projectedLast3Rate; const r = sales > 0 && m.expense != null ? (m.expense / sales) * 100 : null; return (
            <tr key={m.month}><td>{mon(m.month)}{m.partial ? ' (so far)' : m.actual == null ? ' (expected)' : ''}</td><td className="num">{inr(m.actual)}</td><td className="num dim">{inr(m.projectedLast3Rate)}</td><td className="num dim">{inr(m.projectedYtdRate)}</td><td className="num">{inr(m.expense)}</td><td className="num" style={{ fontWeight: 600, color: r == null ? undefined : r > s.ceiling ? 'var(--bad)' : r > s.target ? 'var(--warn)' : 'var(--ok)' }}>{r == null ? '—' : pc(r, 1)}</td></tr>); })}
            {[['3-month pace', f.last3Rate], ['Year pace', f.ytdRate]].filter(([, x]) => x).map(([l, x]: any) => <tr key={l} style={{ fontWeight: 700 }}><td>Year at {l}</td><td className="num" colSpan={4}>{rupees(x.sales)} sales · {rupees(x.expense)} expense</td><td className="num" style={{ color: TONE[x.band] }}>{pc(x.pct)}</td></tr>)}
          </tbody></table></div>}
      </Card>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><Btn small onClick={() => go('salesmen')}>Each salesman</Btn><Btn small onClick={() => go('company')}>Every expense head</Btn><Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/service-cost">Service &amp; replacement cost</Link></div>
    </div>
  );
}

function sentence(x: Row, f: Row | undefined, s: Row, fc?: Row) {
  const perMonth = f?.perMonthLast3 ?? f?.perMonthSoFar;
  const parts = [`Sells about ${rupees(perMonth)} a month (${ownBrand()} ${pc(x.avatarShare, 0)}).`];
  const yearPct = f?.yearPctLast3 ?? f?.yearPct;
  parts.push(`His cost with the office's share is ${pc(x.loadedPct, 1)}${yearPct != null ? `, heading for ${pc(yearPct, 1)} by March` : ''}.`);
  if (fc?.roomPct != null && fc.roomPct < 0.5) parts.push(`The office's other costs already take ${pc(fc.overheadPct, 1)} of sales, so no salesman fits under ${s.target}% until those come down.`);
  else if (f?.perMonthForBand != null && perMonth != null && f.perMonthForBand > perMonth) parts.push(`To run under ${s.target}% he needs about ${rupees(f.perMonthForBand)} a month.`);
  else if (f?.perMonthForRaise != null) parts.push(`He is inside; for a ${s.incrementPct}% raise he needs about ${rupees(f.perMonthForRaise)} a month.`);
  return parts.join(' ');
}
function ManCard({ x, f, s, fc, onOpen }: { x: Row; f?: Row; s: Row; fc?: Row; onOpen: () => void }) {
  const b = f?.yearBand && f.yearBand !== 'no-cost' ? f.yearBand : x.band;
  return (
    <button className="card flex w-full items-start gap-3 p-3 text-left text-sm hover:bg-[var(--surface-2)]" onClick={onOpen}>
      <Light b={b} /><div className="min-w-0"><div className="font-semibold">{x.name} <span className="text-xs font-normal" style={{ color: 'var(--text-3)' }}>{rupees(x.sales)} so far · {x.shops} shops</span></div><div className="leading-relaxed" style={{ color: 'var(--text-2)' }}>{sentence(x, f, s, fc)}</div></div>
    </button>
  );
}

function Salesmen({ a }: { a: Row }) {
  const [nums, setNums] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const s = a.settings;
  const fc = new Map<string, Row>((a.forecast?.salesmen || []).map((x: Row) => [x.name, x]));
  const shown = (x: Row) => x.costEntered && x.sales > 0;
  const card = (x: Row) => <div key={x.name}><ManCard x={x} f={fc.get(x.name)} s={s} fc={a.forecast} onOpen={() => setOpen(open === x.name ? null : x.name)} />{open === x.name && <div className="card mt-1 overflow-hidden p-0"><SalesmanDetail x={x} s={s} /></div>}</div>;
  const byName = new Map<string, Row>(a.salesmen.map((x: Row) => [x.name, x]));
  const inTeam = new Set<string>(a.salesmen.filter((x: Row) => x.team).map((x: Row) => x.name));
  const hidden = a.salesmen.filter((x: Row) => !shown(x)).length;
  return (
    <div className="space-y-4">
      <div className="card p-3 text-sm">A salesman's own cost may be <b>{pc(a.team.roomPct)}</b> of what he sells — the rest of the {s.target}% goes to the office ({pc(a.team.overheadPct)}). Green: inside. Amber: above {s.target}%. Red: over {s.ceiling}%. Sales are net of credit notes. Tap a card for brands and towns.</div>
      {a.seniors?.length > 0 && <div className="space-y-2"><div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-3)' }}>Senior salesmen</div>
        <div className="grid gap-2 md:grid-cols-2">{a.seniors.map((x: Row) => (
          <div key={x.name} className="card flex items-start gap-3 p-3 text-sm">
            <Light b={x.costEntered ? (x.ownPct != null && x.ownPct + a.team.overheadPct <= s.target ? 'good' : 'watch') : 'unknown'} />
            <div><div className="font-semibold">{x.name} <span className="text-xs font-normal" style={{ color: 'var(--text-3)' }}>looks after {x.members.join(' + ')}</span></div>
              <div className="leading-relaxed" style={{ color: 'var(--text-2)' }}>Their sales {rupees(x.sales)}, {ownBrand()} {rupees(x.avatarSales)} ({pc(x.avatarShare, 0)}) — about {rupees(x.avatarPerMonth)} of {ownBrand()} a month.
                {x.costEntered ? ` His cost ${rupees(x.cost)} is ${pc(x.ownPct)} of their sales, ${pc(x.avatarCostPct, 1)} of their ${ownBrand()}.` : ' No salary entered for him yet.'}
                {x.avatarTarget > 0 && ` ${ownBrand()} target ${rupees(x.avatarTarget)} a month: ${pc(x.avatarTargetPct, 0)} reached.`}
                {x.found.length < x.members.length && <span style={{ color: 'var(--warn)' }}> Not found in the books: {x.members.filter((m: string) => !x.found.some((n: string) => n.toLowerCase() === m.toLowerCase())).join(', ')}.</span>}</div></div>
          </div>
        ))}</div></div>}
      {(a.teams || []).map((t: Row) => (
        <div key={t.name} className="space-y-2">
          <div className="card flex items-start gap-3 p-3 text-sm" style={{ background: 'var(--surface-2)' }}>
            <Light b={t.band} /><div><div className="text-base font-semibold">{t.name} team <span className="text-xs font-normal" style={{ color: 'var(--text-3)' }}>{t.members.length} salesmen · {t.shops} shops</span></div>
              <div style={{ color: 'var(--text-2)' }}>Sales {rupees(t.sales)} ({ownBrand()} {pc(t.avatarShare, 0)}). {t.cost != null ? `Team cost ${rupees(t.cost)}, ${pc(t.loadedPct, 1)} with the office's share.` : 'No salaries entered yet.'}{t.own?.cost ? ` That includes ${rupees(t.own.cost)} paid to the team itself.` : ''}{t.own?.sales ? ` ${rupees(t.own.sales)} of the sales is the team's own shops (${t.own.shops}).` : ''}{t.costMissing.length > 0 && ` No salary yet for ${t.costMissing.join(', ')}.`}</div></div>
          </div>
          <div className="grid gap-2 pl-3 md:grid-cols-2">{[t.name, ...t.members].map((n: string) => byName.get(n)).filter((x): x is Row => !!x && shown(x) && !x.isTeam).map((x: Row) => card(x))}</div>
        </div>
      ))}
      <div className="space-y-2"><div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-3)' }}>Salesmen</div>
        <div className="grid gap-2 md:grid-cols-2">{a.salesmen.filter((x: Row) => shown(x) && !inTeam.has(x.name)).map((x: Row) => card(x))}</div></div>
      <button className="btn-outline text-xs" onClick={() => setNums(!nums)}>{nums ? 'Hide the numbers' : `Show the numbers (every row${hidden ? `, ${hidden} with no cost or no sales` : ''})`}</button>
      {nums && <SalesmenTable a={a} />}
    </div>
  );
}

function SalesmenTable({ a }: { a: Row }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const t = a.team; const s = a.settings;
  const rows = all ? a.salesmen : a.salesmen.filter((x: Row) => x.costEntered || x.sales >= 500000);
  return (
    <div className="space-y-3">
      <div className="card p-3 text-sm">
        The sales team costs {rupees(t.sheet.total)} ({pc(t.sheet.pct)} of sales). Everything else is {pc(t.overheadPct)}, so to keep the whole at {s.target}% a salesman's own cost may be <b>{pc(t.roomPct)}</b> of what he sells (at most {pc(t.ceilingRoomPct)} for {s.ceiling}%).
        {t.notGiven > 0 && <span style={{ color: 'var(--text-3)' }}> {rupees(t.notGiven)} of the sheet's sales-team cost is not yet entered against a salesman.</span>}
      </div>
      {!a.factsShown && <div className="card p-3 text-xs" style={{ color: 'var(--text-3)' }}>Sales come from the Tally books of all firms (old and new books together), each salesman by his Tally group under Sundry Debtors. Bills between our own companies are left out.</div>}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm"><thead><tr className="text-left text-xs" style={{ color: 'var(--text-3)' }}><th className="p-2">Salesman</th><th className="p-2 text-right">Sales</th><th className="p-2 text-right">{ownBrand()}</th><th className="p-2 text-right">Margin</th><th className="p-2 text-right">His cost</th><th className="p-2 text-right">With office</th><th className="p-2">Where</th><th className="p-2 text-right">Needs</th></tr></thead>
          <tbody>{rows.map((x: Row) => (
            <React.Fragment key={x.name}>
              <tr className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--surface-2)]" onClick={() => setOpen(open === x.name ? null : x.name)}>
                <td className="p-2 font-semibold">{open === x.name ? '▾' : '▸'} {x.name}{(x.team && !x.isTeam) || x.senior ? <span className="ml-1 text-[11px] font-normal" style={{ color: 'var(--text-3)' }}>{[x.team && !x.isTeam ? `in ${x.team}` : '', x.senior ? `under ${x.senior}` : ''].filter(Boolean).join(' · ')}</span> : null}</td>
                <td className="p-2 text-right tabular-nums">{rupees(x.sales)}</td>
                <td className="p-2 text-right tabular-nums">{pc(x.avatarShare, 0)}</td>
                <td className="p-2 text-right tabular-nums">{pc(x.marginPct, 1)}</td>
                <td className="p-2 text-right tabular-nums">{x.costEntered ? rupees(x.cost) : <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                <td className="p-2 text-right tabular-nums" style={{ color: TONE[x.band] }}>{pc(x.loadedPct)}</td>
                <td className="p-2"><Band b={x.costEntered ? x.band : 'no-cost'} /></td>
                <td className="p-2 text-right tabular-nums">{x.salesGap > 0 ? `+${rupees(x.salesGap)}` : x.costEntered ? 'OK' : ''}</td>
              </tr>
              {open === x.name && <tr><td colSpan={8} className="p-0"><SalesmanDetail x={x} s={s} /></td></tr>}
            </React.Fragment>
          ))}</tbody></table>
        {!all && a.salesmen.length > rows.length && <button className="btn-outline m-2 text-xs" onClick={() => setAll(true)}>Show all {a.salesmen.length} (small ones too)</button>}
      </div>
    </div>
  );
}

const teamText = (st: Row) => (st.teams || []).map((t: Row) => `${t.name}: ${t.members.join(', ')}`).join('\n');
const seniorText = (st: Row) => (st.seniors || []).map((t: Row) => `${t.name}: ${t.members.join(', ')}${t.avatarTarget != null ? ` | ${t.avatarTarget}` : ''}`).join('\n');
const parseLines = (text: string, target: boolean) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const [head, tail = ''] = l.split('|'); const [name, rest = ''] = head.split(':');
  const out: Row = { name: name.trim(), members: rest.split(',').map((m) => m.trim()).filter(Boolean) };
  if (target) out.avatarTarget = tail.trim() === '' ? null : Number(tail.replace(/[^\d.]/g, ''));
  return out;
});
function Structure({ run, busy }: { run: (fn: () => Promise<any>, ok: string) => Promise<void>; busy: boolean }) {
  const [teams, setTeams] = useState(''); const [seniors, setSeniors] = useState('');
  useEffect(() => { call('/expense-ratio/structure').then((r) => { setTeams(teamText(r.structure)); setSeniors(seniorText(r.structure)); }).catch(() => {}); }, []);
  return (
    <div className="card space-y-2 p-3 text-sm">
      <div className="font-semibold">Teams and senior salesmen</div>
      <div className="text-xs" style={{ color: 'var(--text-3)' }}>Names as in Tally's groups under Sundry Debtors, one per line. A team's shops in a member's group count to that member; its other shops and team salary stay on the team. A senior is measured on the salesmen he looks after; the number after | is his {ownBrand()} target a month (optional).</div>
      <label className="block text-xs">Teams — <i>Team: member, member</i><textarea className="input mt-1 h-20 w-full font-mono text-xs" value={teams} onChange={(e) => setTeams(e.target.value)} /></label>
      <label className="block text-xs">Senior salesmen — <i>Senior: salesman, salesman | target</i><textarea className="input mt-1 h-16 w-full font-mono text-xs" value={seniors} onChange={(e) => setSeniors(e.target.value)} /></label>
      <button className="btn-primary text-xs" disabled={busy} onClick={() => run(() => post('/expense-ratio/structure', { teams: parseLines(teams, false), seniors: parseLines(seniors, true) }), 'Teams and seniors saved.')}>Save</button>
    </div>
  );
}

function SheetTab({ data, a, reload, onDeleted }: { data: Row; a: Row | null; reload: () => void; onDeleted: (id: number) => void }) {
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [costs, setCosts] = useState<Row>({});
  const firms = useFirmButtons().filter((f) => f.key !== 'all');
  const [line, setLine] = useState({ head: 'dispatch_staff', firm: 'combined', amount: '' });
  const [sheetFirm, setSheetFirm] = useState('combined');
  const [gone, setGone] = useState<Row | null>(null);
  const [st, setSt] = useState<Row>({ ...data.settings });
  const s = a?.statement;
  useEffect(() => { setCosts(Object.fromEntries((s?.salesmen || []).map((r: Row) => [r.salesman, r]))); }, [s?.id, s?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn: () => Promise<any>, ok: string) => { setBusy(true); setErr(''); setMsg(''); try { const r = await fn(); setMsg(typeof r === 'string' ? r : ok); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const upload = (file?: File | null) => file && run(async () => { const r = await post('/expense-ratio/import', { base64: await fileToBase64(file), filename: file.name, firm: sheetFirm }); return r.imported.map((x: Row) => `As on ${dmy(x.asOn)}: ${x.heads} heads${x.unknown.length ? ` (not known: ${x.unknown.join(', ')})` : ''}`).join(' · '); }, '');
  const names = a ? a.salesmen.map((x: Row) => x.name) : [];
  return (
    <div className="space-y-3">
      <div className="card space-y-2 p-3 text-sm">
        <div className="font-semibold">Load the expense sheet</div>
        <div className="text-xs" style={{ color: 'var(--text-3)' }}>The "EXPENSES RATIO" workbook: head, amount, %, sales, one block per "AS ON" date. Loading it again replaces that firm's heads of the same date; salaries already entered stay.</div>
        {firms.length > 0 && <label className="text-xs">This sheet is for{' '}<select className="input" value={sheetFirm} onChange={(e) => setSheetFirm(e.target.value)}><option value="combined">All firms together</option>{firms.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select></label>}
        <input type="file" accept=".xlsx" disabled={busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
        {(data.statements || []).length > 0 && <div className="space-y-1 text-xs"><div style={{ color: 'var(--text-3)' }}>Sheets loaded</div>
          {data.statements.map((x: Row) => <div key={x.id}>As on {dmy(x.as_on)}, {x.heads} heads{x.source_file ? ` (${x.source_file})` : ''} <button type="button" className="ml-1 underline" disabled={busy} onClick={() => { if (window.confirm(`Delete the sheet as on ${dmy(x.as_on)}, with its ${x.heads} heads and salesman costs?`)) void run(async () => { const r = await post(`/expense-ratio/statement/${x.id}/delete`, {}); setGone(r.deleted); onDeleted(x.id); }, `Sheet as on ${dmy(x.as_on)} deleted.`); }}>delete</button></div>)}
        </div>}
        {gone && <button type="button" className="btn-outline text-xs" disabled={busy} onClick={() => run(async () => { await post('/expense-ratio/statement/restore', { deleted: gone }); setGone(null); }, 'The sheet is back.')}>Undo: put the sheet as on {dmy(gone.as_on)} back</button>}
      </div>
      {s && <div className="card space-y-2 p-3 text-sm">
        <div className="font-semibold">{firms.length ? 'A head for one firm' : 'Change a head'} (as on {dmy(s.as_on)})</div>
        {firms.length > 0 && <div className="text-xs" style={{ color: 'var(--text-3)' }}>The sheet's heads are for all firms together. Put a head against one firm (its own dispatch staff, for example) and it counts for that firm only; the rest is shared by sales.</div>}
        <div className="flex flex-wrap items-end gap-2">
          <select className="input" value={line.head} onChange={(e) => setLine({ ...line, head: e.target.value })}>{data.heads.map((h: Row) => <option key={h.key} value={h.key}>{h.label}</option>)}</select>
          {firms.length > 0 && <select className="input" value={line.firm} onChange={(e) => setLine({ ...line, firm: e.target.value })}><option value="combined">All firms</option>{firms.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select>}
          <input className="input w-36" type="number" min={0} placeholder="₹ amount" value={line.amount} onChange={(e) => setLine({ ...line, amount: e.target.value })} />
          <button className="btn-primary text-xs" disabled={busy || line.amount === ''} onClick={() => run(() => post('/expense-ratio/line', { statementId: s.id, ...line, amount: Number(line.amount) }), 'Saved.')}>Save</button>
          <button className="btn-outline text-xs" disabled={busy} onClick={() => run(() => post('/expense-ratio/line', { statementId: s.id, head: line.head, firm: line.firm, unknown: true }), 'Marked not known.')}>Not known</button>
        </div>
        {(s.lines || []).filter((l: Row) => l.firm !== 'combined').map((l: Row) => <div key={`${l.head}${l.firm}`} className="text-xs">{l.label} — {firmName(l.firm)}: {inr(l.amount)} <button className="ml-1 underline" onClick={() => run(() => post('/expense-ratio/line', { statementId: s.id, head: l.head, firm: l.firm, remove: true }), 'Removed.')}>remove</button></div>)}
      </div>}
      {s && <div className="card overflow-x-auto p-3 text-sm">
        <div className="font-semibold">Each salesman's cost, {dmy(s.period_from)} to {dmy(s.as_on)}</div>
        <div className="mb-2 text-xs" style={{ color: 'var(--text-3)' }}>Salary, tour and travel paid to him in these dates. A blank row is left out.</div>
        <table className="text-sm"><thead><tr className="text-left text-xs" style={{ color: 'var(--text-3)' }}><th className="p-1">Salesman</th><th className="p-1">Salary</th><th className="p-1">Tour</th><th className="p-1">Travel</th><th className="p-1">Other</th></tr></thead>
          <tbody>{[...new Set([...names, ...Object.keys(costs)])].map((n) => (
            <tr key={n}><td className="p-1 pr-3">{n}</td>{(['salary', 'tour', 'travel', 'other'] as const).map((k) => <td key={k} className="p-1"><input className="input w-28" type="number" min={0} value={costs[n]?.[k] ?? ''} onChange={(e) => setCosts({ ...costs, [n]: { ...(costs[n] || { salesman: n }), salesman: n, [k]: e.target.value === '' ? null : Number(e.target.value) } })} /></td>)}</tr>
          ))}</tbody></table>
        <button className="btn-primary mt-2 text-xs" disabled={busy} onClick={() => run(() => post('/expense-ratio/salesmen', { statementId: s.id, rows: Object.values(costs) }), 'Salesman costs saved.')}>Save salesman costs</button>
      </div>}
      <Structure run={run} busy={busy} />
      <div className="card flex flex-wrap items-end gap-3 p-3 text-sm">
        <div className="w-full font-semibold">Your band</div>
        {([['floor', 'Good below (%)'], ['target', 'Target (%)'], ['ceiling', 'Never over (%)'], ['incrementPct', 'Raise to test (%)']] as const).map(([k, label]) => <label key={k} className="text-xs"><div className="mb-1" style={{ color: 'var(--text-3)' }}>{label}</div><input className="input w-24" type="number" step={0.1} value={st[k]} onChange={(e) => setSt({ ...st, [k]: Number(e.target.value) })} /></label>)}
        <button className="btn-primary text-xs" disabled={busy} onClick={() => run(() => post('/expense-ratio/settings', st), 'Band saved.')}>Save</button>
      </div>
      {msg && <div className="card p-3 text-sm" style={{ color: TONE.good }}>{msg}</div>}
      {err && <div className="card p-3 text-sm text-red-700">{err}</div>}
    </div>
  );
}

type Source = { kind: 'tally'; firm: string; from: string; to: string } | { kind: 'sheet'; id: number };
const TAB_KEYS: Tab[] = ['todo', 'company', 'salesmen', 'staff', 'forecast', 'ledgers', 'sheet'];

export default function ExpenseRatioPage() {
  // The open tab lives in the address, so a refresh or Back returns to it.
  const [query, setQuery] = useSearchParams();
  const tab = (TAB_KEYS.includes(query.get('tab') as Tab) ? query.get('tab') : 'todo') as Tab;
  const setTab = (t: Tab) => setQuery((q) => { const n = new URLSearchParams(q); if (t === 'todo') n.delete('tab'); else n.set('tab', t); return n; }, { replace: true });
  const [data, setData] = useState<Row | null>(null);
  const [kind, setKind] = useState<'tally' | number>('tally');
  const [company, setCompany] = useTopBarFirm3();
  const p = useTopBarPeriod(usePeriod('fy'));
  const src: Source = kind === 'tally' ? { kind: 'tally', firm: company === 'all' ? '' : company, from: p.period === 'fy' ? '' : p.from, to: p.period === 'fy' ? '' : p.to } : { kind: 'sheet', id: kind };
  const [a, setA] = useState<Row | null>(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const seq = React.useRef(0);
  const load = async () => {
    const mine = ++seq.current; const live = () => mine === seq.current;
    setErr(''); setBusy(true);
    try {
      const d = await call('/expense-ratio'); if (!live()) return; setData(d);
      let next: Row;
      if (src.kind === 'tally') {
        const qs = new URLSearchParams(); if (src.firm) qs.set('firm', src.firm); if (src.from) qs.set('from', toYmd(src.from)); if (src.to) qs.set('to', toYmd(src.to));
        next = await call(`/expense-ratio/tally?${qs}`);
      } else next = await call(`/expense-ratio/analysis?id=${src.id}`);
      if (live()) setA(next);
    } catch (e: any) { if (live()) setErr(e.message); } finally { if (live()) setBusy(false); }
  };
  const wanted = src.kind === 'tally' ? firmName(src.firm) : null;
  const showing = a?.source === 'tally' ? firmName(a.firm === 'both' ? null : a.firm) : null;
  const stale = busy && !!a;
  useEffect(() => { void load(); }, [JSON.stringify(src)]); // eslint-disable-line react-hooks/exhaustive-deps
  const tally = src.kind === 'tally';
  const shown = (tab === 'ledgers' || tab === 'staff') && !tally ? 'todo' : tab;
  const tabs: { key: Tab; label: string }[] = [{ key: 'todo', label: 'This year' }, { key: 'salesmen', label: 'Salesmen' }, { key: 'company', label: 'Expense heads' }, ...(tally ? [{ key: 'staff' as Tab, label: 'Office & dispatch staff' }] : []), { key: 'forecast', label: 'Forecast' }, ...(tally ? [{ key: 'ledgers' as Tab, label: 'Tally ledgers' }] : []), { key: 'sheet', label: 'Sheet & settings' }];
  const [oldCards, setOldCards] = useState(false); const [oldHeads, setOldHeads] = useState(false);
  const [focusHead, setFocusHead] = useState<string | null>(null);
  const openHead = (h: string) => { setFocusHead(h); setTab('company'); };
  const f = a?.forecast; const main = f?.last3Rate || f?.ytdRate;
  const target = data?.settings.target ?? 3.5; const ceiling = data?.settings.ceiling ?? 4;
  return (
    <div className="pb pb-x" style={{ display: 'grid', gap: 16 }}>
      <Hero<Tab>
        title="Expense Ratio"
        sub={<>Every expense as a share of sales, and each salesman's own cost against what he sells. {tally ? `From Tally's Indirect Expenses · ${showing || wanted}` :a?.company?.sheetFirm ? `${firmName(a.company.sheetFirm)}'s sheet` : 'All firms'} · target {target}%, never over {ceiling}%.</>}
        facts={a && !a.empty && a.company ? (<>
          <Fact value={pc(a.company.pct)} label="expenses ÷ sales so far" tone={bandTone(a.company.band)} />
          {main && <Fact value={pc(main.pct, 1)} label="by 31 March at this pace" tone={bandTone(main.band)} />}
          {a.company.prevPct != null && <Fact value={pc(a.company.prevPct)} label="same dates last year" tone="mute" />}
          <Fact value={rupees(a.company.expense)} label={`on ${rupees(a.company.sales)} sales`} />
        </>) : undefined}
        tabs={tabs} tab={shown} onTab={setTab}
      />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <select className="pb-input" aria-label="Where the figures come from" value={kind === 'tally' ? 'tally' : String(kind)} onChange={(e) => setKind(e.target.value === 'tally' ? 'tally' : Number(e.target.value))}>
          <option value="tally">From Tally (Indirect Expenses)</option>
          {(data?.statements || []).map((s: Row) => <option key={s.id} value={s.id}>Sheet as on {dmy(s.as_on)}</option>)}
        </select>
        {tally && <PeriodBar p={p} firm={company} setFirm={setCompany} busy={busy}>
          {a?.from && <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{dmy(a.from)} – {dmy(a.asOn)}</span>}
        </PeriodBar>}
        {!tally && busy && <span className="pb-spin" />}
      </div>
      {err && <Note tone="bad">{err}</Note>}
      {busy && !a && <Spinner label={`Reading ${wanted || 'the sheet'}'s books (this year and last year)…`} />}
      {stale && <div className="pb-note" style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span className="pb-spin" /><span>Loading {wanted || 'the sheet'}… the figures below are still {showing || 'the last pick'}'s until it comes in.</span></div>}
      {(a?.loading?.length ?? a?.facts?.loading?.length ?? 0) > 0 && <Note tone="warn">Still opening {(a!.loading || a!.facts.loading).join(', ')}. Its bills come in a minute — reload then.</Note>}
      <div style={stale ? { opacity: 0.45, pointerEvents: 'none', transition: 'opacity .2s' } : { transition: 'opacity .2s' }} aria-busy={stale}>
      <TabGuard name={`${shown}|${kind}|${company}|${a?.asOn}`}>
      {a && !a.empty && shown === 'todo' && <Answer a={a} go={setTab} onHead={openHead} />}
      { }
      {a && !a.empty && shown === 'company' && <div style={{ display: 'grid', gap: 16 }}>
        <HeadsTree a={a} focus={focusHead} />
        {tally && <Months a={a} heads={data?.heads || []} />}
        <div><Btn small onClick={() => setOldHeads(!oldHeads)}>{oldHeads ? 'Hide' : 'Show'} the same heads another way: biggest movers, each firm's share, the plain table</Btn></div>
        {oldHeads && <><Movers a={a} /><Company a={a} /></>}
      </div>}
      {a && !a.empty && shown === 'salesmen' && <div style={{ display: 'grid', gap: 16 }}>
        <SalesBoard a={a} />
        <div><Btn small onClick={() => setOldCards(!oldCards)}>{oldCards ? 'Hide the old card view' : 'Show the old card view (one sentence a salesman)'}</Btn></div>
        {oldCards && <Salesmen a={a} />}
      </div>}
      {a && !a.empty && tally && shown === 'staff' && <Staff a={a} go={(t) => setTab(t as Tab)} />}
      {a && !a.empty && shown === 'forecast' && <ForecastDesk a={a} />}
      {a && tally && shown === 'ledgers' && <Ledgers a={a} heads={data?.heads || []} reload={load} />}
      {data && shown === 'sheet' && <SheetTab data={data} a={!tally && a?.source !== 'tally' && a?.statement?.id === kind ? a : null} reload={load} onDeleted={(id) => { if (kind === id) setKind('tally'); }} />}
      </TabGuard>
      </div>
    </div>
  );
}
