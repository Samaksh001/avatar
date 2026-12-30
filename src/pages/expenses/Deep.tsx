import { ownBrand } from '../../app/company';
import React, { useEffect, useMemo, useState } from 'react';
import { type Row, rupees, pc } from './api';
import { Card, Fact, Foot, Note, Btn, Seg, Pill, MonthBars, Bar, monthShort, bandTone, toneColor, firmName, type Tone } from './look';


const sum = (xs: any[]) => xs.reduce((s: number, v) => s + (Number(v) || 0), 0);
const share = (a: number | null | undefined, b: number | null | undefined) => (a != null && b != null && b > 0 ? (a / b) * 100 : null);
const ymdMs = (y: string) => Date.UTC(Number(y.slice(0, 4)), Number(y.slice(4, 6)) - 1, Number(y.slice(6, 8)));
const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(4, 6)), 0)).getUTCDate();
const MONTH_DAYS = 365.25 / 12;
const per100 = (cost: number | null | undefined, sales: number | null | undefined) => { const p = share(cost, sales); return p == null ? '—' : `₹${p < 1 ? p.toFixed(2) : p.toFixed(1)}`; };

export function fyMonths(asOn: string) {
  const y = Number(asOn.slice(0, 4)); const m = Number(asOn.slice(4, 6)); const start = m >= 4 ? y : y - 1;
  return Array.from({ length: 12 }, (_, i) => { const mm = ((3 + i) % 12) + 1; return `${3 + i >= 12 ? start + 1 : start}${String(mm).padStart(2, '0')}`; });
}
export const monthsDone = (from: string, asOn: string) => Math.max(1, (ymdMs(asOn) - ymdMs(from)) / 864e5 + 1) / MONTH_DAYS;

export function pace(byMonth: Record<string, number>, from: string, asOn: string, total?: number) {
  const cur = asOn.slice(0, 6); const start = from.slice(0, 6);
  const split = sum(Object.entries(byMonth || {}).filter(([k]) => k >= start && k <= cur).map(([, v]) => v));
  const noSplit = !Object.keys(byMonth || {}).length && !!total;
  const soFar = noSplit ? Number(total) : split;
  const full = fyMonths(asOn).filter((k) => k < cur && k >= start).slice(-3);
  const perMonth = full.length && !noSplit ? sum(full.map((k) => byMonth?.[k] || 0)) / full.length : soFar / monthsDone(from, asOn);
  const left = (daysIn(cur) - Number(asOn.slice(6, 8))) / daysIn(cur) + fyMonths(asOn).filter((k) => k > cur).length;
  return { soFar, perMonth, left, byMarch: soFar + perMonth * left, basis: full.length && !noSplit ? `${full.length} full month${full.length > 1 ? 's' : ''}` : 'this period' };
}


const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
const OTHER = 'var(--s-other)';
type Slice = { key: string; label: string; value: number; color: string; note?: string };
export function slices(rows: { key: string; label: string; value: number; color?: string; note?: string }[], max = 7): Slice[] {
  const pos = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const top = pos.slice(0, max).map((r, i) => ({ ...r, color: r.color || SERIES[i % SERIES.length] }));
  const rest = pos.slice(max);
  return rest.length ? [...top, { key: '__other', label: `${rest.length} others`, value: sum(rest.map((r) => r.value)), color: OTHER }] : top;
}

export function Donut({ parts, size = 150, thick = 22, center, centerSub, fmt = rupees, title }: {
  parts: Slice[]; size?: number; thick?: number; center?: React.ReactNode; centerSub?: React.ReactNode; fmt?: (n: number) => string; title?: string;
}) {
  const [hi, setHi] = useState<string | null>(null);
  const total = sum(parts.map((p) => Math.max(0, p.value)));
  const r = (size - thick) / 2 - 2; const c = 2 * Math.PI * r; const gap = parts.length > 1 ? 2 : 0;
  let off = 0;
  const on = parts.find((p) => p.key === hi);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ position: 'relative', width: size, height: size, flex: '0 0 auto' }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${title ? `${title}: ` : ''}${parts.map((p) => `${p.label} ${pc(share(p.value, total), 0)}`).join(', ')}`}>
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={thick} />
            {total > 0 && parts.map((p) => {
              const len = (Math.max(0, p.value) / total) * c;
              const el = (
                <circle key={p.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={hi === p.key ? thick + 5 : thick}
                  strokeDasharray={`${Math.max(0.5, len - gap)} ${c}`} strokeDashoffset={-off} style={{ transition: 'stroke-width .12s', cursor: 'default', opacity: hi && hi !== p.key ? 0.45 : 1 }}
                  onMouseEnter={() => setHi(p.key)} onMouseLeave={() => setHi(null)}>
                  <title>{`${p.label}: ${fmt(p.value)} (${pc(share(p.value, total), 1)})`}</title>
                </circle>
              );
              off += len; return el;
            })}
          </g>
        </svg>
        <div style={{ position: 'absolute', inset: thick + 4, display: 'grid', placeItems: 'center', textAlign: 'center', pointerEvents: 'none' }}>
          <div>
            <div className="pb-num" style={{ fontWeight: 800, fontSize: on ? 'var(--t-base)' : 'var(--t-md)', lineHeight: 1.1 }}>{on ? pc(share(on.value, total), 0) : center}</div>
            {on && <div className="pb-num" style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-2)', marginTop: 1 }}>{fmt(on.value)}</div>}
            <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2, maxWidth: size - 2 * thick - 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{on ? on.label : centerSub}</div>
          </div>
        </div>
      </div>
      <div style={{ display: 'grid', gap: 3, minWidth: 0, flex: '1 1 250px', fontSize: 'var(--t-sm)' }}>
        {parts.map((p) => (
          <div key={p.key} onMouseEnter={() => setHi(p.key)} onMouseLeave={() => setHi(null)}
            style={{ display: 'grid', gridTemplateColumns: '10px 1fr auto auto', gap: 8, alignItems: 'center', padding: '2px 4px', borderRadius: 4, background: hi === p.key ? 'var(--surface-2)' : undefined }}>
            <i style={{ width: 10, height: 10, borderRadius: 2, background: p.color }} />
            <span style={{ minWidth: 0, lineHeight: 1.25, overflowWrap: 'break-word' }} title={p.note || p.label}>{p.label}</span>
            <span className="pb-num" style={{ color: 'var(--text-2)' }}>{fmt(p.value)}</span>
            <span className="pb-num" style={{ color: 'var(--text-3)', minWidth: 36, textAlign: 'right' }}>{pc(share(p.value, total), 0)}</span>
          </div>
        ))}
        {!parts.length && <span style={{ color: 'var(--text-3)' }}>Nothing to show.</span>}
      </div>
    </div>
  );
}

function Spark({ byMonth, months, color = 'var(--accent)' }: { byMonth: Record<string, number>; months: string[]; color?: string }) {
  const vals = months.map((m) => Math.max(0, Number(byMonth?.[m]) || 0));
  const max = Math.max(1, ...vals);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: 22 }} title={months.map((m, i) => `${monthShort(m)} ${rupees(vals[i])}`).join(' · ')}>
      {vals.map((v, i) => <i key={months[i]} title={`${monthShort(months[i])}: ${rupees(v)}`} style={{ width: 5, height: Math.max(1, Math.round((v / max) * 22)), background: v > 0 ? color : 'var(--border)', borderRadius: '2px 2px 0 0' }} />)}
    </span>
  );
}


const GROUP_COLOR: Record<string, string> = { 'Sales team': 'var(--s1)', 'Dispatch & delivery': 'var(--s2)', Office: 'var(--s3)', 'Service & replacement': 'var(--s4)', Marketing: 'var(--s5)', Finance: 'var(--s6)', Other: OTHER };
export const SALES_PEOPLE = new Set(['sales_staff', 'sales_tour', 'travelling', 'left_sales_staff']);
export const FIXED_PEOPLE = new Set(['dispatch_staff', 'account_staff', 'other_staff', 'repl_staff', 'labour']);
/** A ledger with no person's name in it, like "Tour Expenses" or "Staff Salary", is a shared cost. */
export function isShared(ledger: string) {
  return !String(ledger || '').replace(/\b(salary|salaries|sal|wages|a\/c|ac|account|exp|expenses?|staff|incentive|bonus|payable|tour|tours|travell?ing|travel|sales|salesm[ae]n|office|dispatch|driver|labour|labor|accounts?|godown|replacement|service|local|other|others|general|employees?|and|of|for|the|allowance|conveyance|advance|security|guard|helper)\b\.?/gi, ' ').replace(/[^\p{L}\p{M}]+/gu, '').trim();
}
export function personOf(ledger: string) {
  if (isShared(ledger)) return String(ledger || '');
  const s = String(ledger || '').replace(/\b(salary|salaries|sal|wages|a\/c|ac|exp|expenses?|staff|incentive|bonus|payable)\b\.?/gi, ' ').replace(/[()\-_:.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const t = s || String(ledger || '');
  return t === t.toUpperCase() ? t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : t;
}
const Chev = () => <span className="dx-chev" aria-hidden>▸</span>;
const th = (label: React.ReactNode, num = true, title?: string) => <th className={num ? 'num' : undefined} title={title}>{label}</th>;
const Change = ({ now, before }: { now?: number | null; before?: number | null }) => {
  if (now == null || before == null || !(before > 0)) return <span className="dim">—</span>;
  const g = (now / before - 1) * 100;
  return <span style={{ color: g > 5 ? 'var(--bad)' : g < -5 ? 'var(--ok)' : 'var(--text-2)' }}>{g > 0 ? '+' : ''}{g.toFixed(0)}%</span>;
};


function headNote(h: Row, ls: Row[], people: boolean): { text: string; color?: string } | null {
  if (h.unknown || h.pct == null) return null;
  const pts: number | null = h.changePts ?? (h.prevPct != null ? h.pct - h.prevPct : null);
  let text = `${pc(h.pct)} of sales`;
  if (h.prevPct != null && pts != null) text += Math.abs(pts) < 0.01 ? ', same as last year' : `, ${pts > 0 ? 'up' : 'down'} from ${pc(h.prevPct)} last year`;
  if (pts != null && pts > 0 && h.prevAmount != null && h.amount > h.prevAmount) {
    const rise = h.amount - h.prevAmount;
    const top = ls.map((l) => ({ l, up: (Number(l.amount) || 0) - (Number(l.prevAmount) || 0) })).sort((x, y) => y.up - x.up)[0];
    if (top && top.up > 0 && top.up >= rise * 0.4) text += `. Most of the rise: ${people ? personOf(top.l.ledger) : top.l.ledger} (+${rupees(top.up)})`;
  }
  const color = pts == null ? undefined : pts >= 0.1 ? 'var(--bad)' : pts >= 0.02 ? 'var(--warn)' : pts <= -0.02 ? 'var(--ok)' : undefined;
  return { text, color };
}

export function HeadsTree({ a, focus }: { a: Row; focus?: string | null }) {
  const sales: number = a.company?.sales || 0;
  const from: string = a.from; const asOn: string = a.asOn;
  const months = useMemo(() => fyMonths(asOn).filter((m) => m >= from.slice(0, 6) && m <= asOn.slice(0, 6)), [from, asOn]);
  const headMonths = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    for (const m of a.months || []) for (const [h, v] of Object.entries(m.heads || {})) (out[h] ||= {})[m.month] = Number(v) || 0;
    return out;
  }, [a.months]);
  const ledgersOf = useMemo(() => {
    const out = new Map<string, Row[]>();
    for (const l of a.ledgers || []) { if (!out.has(l.head)) out.set(l.head, []); out.get(l.head)!.push(l); }
    for (const list of out.values()) list.sort((x, y) => (y.amount || 0) - (x.amount || 0));
    return out;
  }, [a.ledgers]);
  const [open, setOpen] = useState<Set<string>>(() => new Set((a.groups || []).slice(0, 2).map((g: Row) => `g:${g.group}`)));
  const [q, setQ] = useState('');
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  useEffect(() => {
    const h = focus ? (a.heads || []).find((x: Row) => x.head === focus) : null;
    if (!h) return;
    setOpen((s) => new Set([...s, `g:${h.group}`, `h:${h.head}`]));
    const t = setTimeout(() => document.getElementById(`dx-head-${h.head}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
    return () => clearTimeout(t);
  }, [focus, a.heads]);
  const allKeys = [...(a.groups || []).map((g: Row) => `g:${g.group}`), ...(a.heads || []).map((h: Row) => `h:${h.head}`)];
  const query = q.trim().toLowerCase();
  const hits = (l: Row) => !query || `${l.ledger} ${personOf(l.ledger)} ${l.firm}`.toLowerCase().includes(query);
  const isOpen = (k: string) => !!query || open.has(k);
  const two = a.firm === 'both';
  const p = (byMonth: Record<string, number>) => pace(byMonth, from, asOn);

  const groupPie = slices((a.groups || []).map((g: Row) => ({ key: g.group, label: g.group, value: g.amount || 0, color: GROUP_COLOR[g.group] || OTHER })), 8);
  const kindOf = (h: string) => (SALES_PEOPLE.has(h) ? 'sales' : FIXED_PEOPLE.has(h) ? 'staff' : 'run');
  const kinds = { sales: 0, staff: 0, run: 0 } as Record<string, number>;
  for (const h of a.heads || []) if (h.amount != null) kinds[kindOf(h.head)] += h.amount;
  const kindPie: Slice[] = [
    { key: 'sales', label: 'Sales team (moves with sales)', value: kinds.sales, color: 'var(--s1)' },
    { key: 'staff', label: 'Office, dispatch & service staff (fixed)', value: kinds.staff, color: 'var(--s7)' },
    { key: 'run', label: 'Running costs (freight, rent, phone …)', value: kinds.run, color: 'var(--s4)' },
  ].filter((x) => x.value > 0);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dx-grid">
        <Card title="Where the money goes" sub={`${rupees(a.company?.expense)} of expenses on ${rupees(sales)} of sales.`} pad>
          <Donut parts={groupPie} center={pc(a.company?.pct)} centerSub="of sales" title="Expenses by group" />
        </Card>
        <Card title="Moves with sales, or fixed" sub="The sales team's cost should grow only with what they sell. Staff and running costs are paid whatever is sold." pad>
          <Donut parts={kindPie} center={rupees(sum(kindPie.map((x) => x.value)))} centerSub="so far" title="Direct and fixed costs" />
          <div className="dx-kv" style={{ marginTop: 12 }}>
            {kindPie.map((k) => <React.Fragment key={k.key}><span>{k.label.split(' (')[0]}: of every ₹100 sold</span><span>{per100(k.value, sales)}</span></React.Fragment>)}
          </div>
        </Card>
      </div>
      <Card title="Every head, and who or what is in it"
        sub={'Tap a group, then a head, to see each person or ledger. "A month now" is the average of the last 3 full months; "by 31 March" runs that pace to the year end.'}
        right={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input className="pb-input" placeholder="Find a person or ledger" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
          <Btn small onClick={() => setOpen(open.size ? new Set() : new Set(allKeys))}>{open.size ? 'Close all' : 'Open all'}</Btn>
        </div>}>
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table dx-tree">
            <thead><tr>{th('Head / person', false)}{th('So far')}{th('Of ₹100 sold', true, 'Rupees of this cost in every ₹100 of sales')}{th('Last year', true, 'Same dates last year')}{th('A month now')}{a.forecast && th('By 31 March')}{th('Months', false)}</tr></thead>
            <tbody>
              {(a.groups || []).map((g: Row) => {
                const hs = (a.heads || []).filter((h: Row) => h.group === g.group && (!query || (ledgersOf.get(h.head) || []).some(hits)));
                if (!hs.length) return null;
                const gm: Record<string, number> = {};
                for (const h of hs) for (const [m, v] of Object.entries(headMonths[h.head] || {})) gm[m] = (gm[m] || 0) + v;
                const gp = p(gm); const gk = `g:${g.group}`;
                return (
                  <React.Fragment key={g.group}>
                    <tr className={`dx-row${isOpen(gk) ? ' dx-open' : ''}`} onClick={() => toggle(gk)}>
                      <td><Chev /> <i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: GROUP_COLOR[g.group] || OTHER, marginRight: 6 }} /><b>{g.group}</b> <span className="dim">· {hs.length} head{hs.length > 1 ? 's' : ''}</span></td>
                      <td className="num"><b>{rupees(g.amount)}</b></td><td className="num">{per100(g.amount, sales)}</td>
                      <td className="num">{rupees(g.prevAmount)} <Change now={g.amount} before={g.prevAmount} /></td>
                      <td className="num">{rupees(gp.perMonth)}</td>{a.forecast && <td className="num">{rupees(gp.byMarch)}</td>}
                      <td><Spark byMonth={gm} months={months} color={GROUP_COLOR[g.group] || OTHER} /></td>
                    </tr>
                    {isOpen(gk) && hs.map((h: Row) => {
                      const ls = (ledgersOf.get(h.head) || []).filter(hits); const hk = `h:${h.head}`; const hp = p(headMonths[h.head] || {});
                      const people = SALES_PEOPLE.has(h.head) || FIXED_PEOPLE.has(h.head);
                      const note = headNote(h, ledgersOf.get(h.head) || [], people);
                      return (
                        <React.Fragment key={h.head}>
                          <tr id={`dx-head-${h.head}`} className={`dx-sub ${ls.length ? 'dx-row' : ''}${isOpen(hk) ? ' dx-open' : ''}`} onClick={() => ls.length && toggle(hk)} style={focus === h.head ? { boxShadow: 'inset 3px 0 0 var(--accent)' } : undefined}>
                            <td>{ls.length ? <Chev /> : <span className="dx-chev" />} {h.label} <span className="dim">· {ls.length} {people && !ls.some((l) => isShared(l.ledger)) ? (ls.length === 1 ? 'person' : 'people') : ls.length === 1 ? 'ledger' : 'ledgers'}</span>
                              {note && <div style={{ fontSize: 'var(--t-tiny)', paddingLeft: 18, marginTop: 2, lineHeight: 1.35, color: note.color || 'var(--text-3)' }}>{note.text}</div>}
                              {two && Object.keys(h.firms || {}).length > 1 && <div className="dim" style={{ fontSize: 'var(--t-tiny)', paddingLeft: 18, marginTop: 2, lineHeight: 1.35 }}>{Object.entries(h.firms).map(([f, v]) => `${firmName(f)} ${rupees(v)}`).join(' · ')}</div>}</td>
                            <td className="num">{h.unknown ? <span style={{ color: 'var(--warn)' }}>not known</span> : rupees(h.amount)}</td>
                            <td className="num">{per100(h.amount, sales)}</td>
                            <td className="num">{rupees(h.prevAmount)} <Change now={h.amount} before={h.prevAmount} /></td>
                            <td className="num">{rupees(hp.perMonth)}</td>{a.forecast && <td className="num">{rupees(hp.byMarch)}</td>}
                            <td><Spark byMonth={headMonths[h.head] || {}} months={months} color={GROUP_COLOR[g.group] || OTHER} /></td>
                          </tr>
                          {isOpen(hk) && ls.map((l: Row) => {
                            const lp = pace(l.months || {}, from, asOn, l.amount);
                            return (
                              <tr key={l.key} className="dx-sub2">
                                <td><span title={l.ledger}>{people ? personOf(l.ledger) : l.ledger}</span>
                                  <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}> · {isShared(l.ledger) ? '' : people ? `${l.ledger} · ` : ''}{firmName(l.firm)}{l.salesman && !people ? ` · ${l.salesman}` : ''}</span>
                                  <div style={{ maxWidth: 220, marginTop: 3 }}><Bar pct={share(l.amount, h.amount) || 0} tone="info" /></div></td>
                                <td className="num">{rupees(l.amount)} <span className="dim">{pc(share(l.amount, h.amount), 0)}</span></td>
                                <td className="num">{per100(l.amount, sales)}</td>
                                <td className="num">{rupees(l.prevAmount)} <Change now={l.amount} before={l.prevAmount} /></td>
                                <td className="num">{rupees(lp.perMonth)}</td>{a.forecast && <td className="num">{rupees(lp.byMarch)}</td>}
                                <td><Spark byMonth={l.months || {}} months={months} color="var(--text-3)" /></td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </React.Fragment>
                );
              })}
              <tr><td><b>Total</b></td><td className="num"><b>{rupees(a.company?.expense)}</b></td><td className="num"><b>{per100(a.company?.expense, sales)}</b></td><td className="num">{rupees(a.company?.prevExpense)} <Change now={a.company?.expense} before={a.company?.prevExpense} /></td><td />{a.forecast && <td className="num"><b>{rupees(a.forecast.last3Rate?.expense ?? a.forecast.ytdRate?.expense)}</b></td>}<td /></tr>
            </tbody>
          </table>
        </div>
        <Foot>From Tally's Indirect Expenses, ledger by ledger (the Tally ledgers tab moves a ledger to another head). "Of ₹100 sold" is the head's cost in every ₹100 of sales. Last year is the same dates a year back.{!(a.ledgers || []).length ? ' The sheet gives heads only, so there are no people or ledgers to open.' : ''}</Foot>
      </Card>
    </div>
  );
}


export function Staff({ a, go }: { a: Row; go: (t: string) => void }) {
  const sales: number = a.company?.sales || 0; const from: string = a.from; const asOn: string = a.asOn;
  const months = fyMonths(asOn).filter((m) => m >= from.slice(0, 6) && m <= asOn.slice(0, 6));
  const label = (h: string) => (a.heads || []).find((x: Row) => x.head === h)?.label || h;
  const rows = (a.ledgers || []).filter((l: Row) => FIXED_PEOPLE.has(l.head) && (l.amount || 0) !== 0).map((l: Row) => ({ ...l, who: personOf(l.ledger), p: pace(l.months || {}, from, asOn, l.amount) }))
    .sort((x: Row, y: Row) => (y.amount || 0) - (x.amount || 0));
  const total = sum(rows.map((r: Row) => r.amount));
  const roles = [...new Set(rows.map((r: Row) => r.head))] as string[];
  const rolePie = slices(roles.map((h, i) => ({ key: h, label: label(h), value: sum(rows.filter((r: Row) => r.head === h).map((r: Row) => r.amount)), color: SERIES[(i + 1) % SERIES.length] })), 7);
  const salesTeam = sum((a.heads || []).filter((h: Row) => SALES_PEOPLE.has(h.head)).map((h: Row) => h.amount));
  const [role, setRole] = useState<string>('all');
  const shown = rows.filter((r: Row) => role === 'all' || r.head === role);
  const top = Math.max(1, ...rows.map((r: Row) => r.amount || 0));
  if (!(a.ledgers || []).length) return <Note>The office and dispatch staff come from Tally's ledgers. Pick "From Tally" at the top to see them person by person.</Note>;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dx-grid">
        <Card title="Office, dispatch and service staff" sub="Paid whatever is sold, so each one is shown as a share of every ₹100 the firm sells." pad>
          <Donut parts={rolePie} center={rupees(total)} centerSub="so far" title="Fixed staff by role" />
        </Card>
        <Card title="Against the sales team" pad>
          <div className="dx-kv">
            <span>Fixed staff, so far</span><span>{rupees(total)}</span>
            <span>… of every ₹100 sold</span><span>{per100(total, sales)}</span>
            <span>Sales team (salary, tour, travel)</span><span>{rupees(salesTeam)}</span>
            <span>… of every ₹100 sold</span><span>{per100(salesTeam, sales)}</span>
            <span>Sales for each ₹1 of fixed staff</span><span>{total > 0 ? rupees(sales / total) : '—'}</span>
            {a.forecast && <><span>Fixed staff by 31 March at this pace</span><span>{rupees(sum(rows.map((r: Row) => r.p.byMarch)))}</span></>}
          </div>
          <div style={{ marginTop: 12 }}><Btn small onClick={() => go('salesmen')}>Each salesman's sales against his cost</Btn></div>
        </Card>
      </div>
      <Card title="Person by person" sub="Each person's pay so far, what it is a month now, and their share of every ₹100 sold."
        right={<Seg<string> value={role} onChange={setRole} options={[{ key: 'all', label: 'Everyone' }, ...roles.map((h) => ({ key: h, label: label(h) }))]} />}>
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table dx-tree">
            <thead><tr>{th('Person', false)}{th('Role', false)}{th('So far')}{th('A month now')}{a.forecast && th('By 31 March')}{th('Of ₹100 sold')}{th('Last year')}{th('Months', false)}</tr></thead>
            <tbody>{shown.map((r: Row) => (
              <tr key={r.key}>
                <td><b title={r.ledger}>{r.who}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{isShared(r.ledger) ? 'shared cost, not one person' : r.ledger} · {firmName(r.firm)}</div><div style={{ maxWidth: 200, marginTop: 3 }}><Bar pct={((r.amount || 0) / top) * 100} tone="info" /></div></td>
                <td className="dim">{label(r.head)}</td>
                <td className="num">{rupees(r.amount)}</td><td className="num">{rupees(r.p.perMonth)}</td>{a.forecast && <td className="num">{rupees(r.p.byMarch)}</td>}
                <td className="num">{per100(r.amount, sales)}</td><td className="num">{rupees(r.prevAmount)} <Change now={r.amount} before={r.prevAmount} /></td>
                <td><Spark byMonth={r.months || {}} months={months} color="var(--s7)" /></td>
              </tr>
            ))}</tbody>
          </table>
          {!shown.length && <Foot>No staff ledgers in these heads for these dates.</Foot>}
        </div>
        <Foot>A person is a Tally ledger in Dispatch staff, Accounts staff, Other staff, Replacement staff or Labour. One person on two ledgers shows twice; move a ledger to another head on the Tally ledgers tab.</Foot>
      </Card>
    </div>
  );
}


type Sort = 'sales' | 'cost' | 'margin' | 'earns';
const manTone = (b?: string | null): Tone => bandTone(b);

export function SalesBoard({ a }: { a: Row }) {
  const s = a.settings || {}; const from: string = a.from; const asOn: string = a.asOn;
  const fc = useMemo(() => new Map<string, Row>((a.forecast?.salesmen || []).map((x: Row) => [x.name, x])), [a.forecast]);
  const costMonths = useMemo(() => {
    const out = new Map<string, Record<string, number>>();
    for (const l of a.ledgers || []) { if (!l.salesman || !SALES_PEOPLE.has(l.head)) continue; const m = out.get(l.salesman) || {}; for (const [k, v] of Object.entries(l.months || {})) m[k] = (m[k] || 0) + (Number(v) || 0); out.set(l.salesman, m); }
    return out;
  }, [a.ledgers]);
  const shared: Row[] = (a.ledgers || []).filter((l: Row) => !l.salesman && (l.head === 'sales_staff' || l.head === 'sales_tour') && (l.amount || 0) && isShared(l.ledger));
  const noBills = useMemo(() => {
    const out = new Map<string, Row>();
    for (const l of a.ledgers || []) {
      if (l.salesman || !(l.head === 'sales_staff' || l.head === 'sales_tour') || !(l.amount || 0) || isShared(l.ledger)) continue;
      const who = personOf(l.ledger).replace(/\btour\b/i, '').trim();
      const key = `${l.firm}|${(who.split(' ')[0] || who).toLowerCase()}`;
      const o = out.get(key) || { key, who, firm: l.firm, salary: 0, tour: 0, months: new Set<string>(), ledgers: [] as string[] };
      if (l.head === 'sales_staff') { o.salary += l.amount; if (who.length > o.who.length) o.who = who; } else o.tour += l.amount;
      for (const [k, v] of Object.entries(l.months || {})) if (Number(v)) o.months.add(k);
      o.ledgers.push(l.ledger); out.set(key, o);
    }
    return [...out.values()].sort((x, y) => (y.salary + y.tour) - (x.salary + x.tour));
  }, [a.ledgers]);
  const [sort, setSort] = useState<Sort>('sales');
  const [group, setGroup] = useState<'team' | 'list'>('team');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const men: Row[] = (a.salesmen || []).filter((x: Row) => x.sales > 0 || x.costEntered).map((x: Row) => ({ ...x, earns: x.cost != null ? (x.profit || 0) - x.cost : null, f: fc.get(x.name) }));
  const key = (x: Row) => (sort === 'sales' ? x.sales : sort === 'cost' ? (x.ownPct ?? -1) : sort === 'margin' ? (x.marginPct ?? -99) : (x.earns ?? -1e12));
  const query = q.trim().toLowerCase();
  const list = men.filter((x) => (all || x.sales >= 1000 || x.costEntered) && (!query || `${x.name} ${x.team || ''}`.toLowerCase().includes(query))).sort((x, y) => key(y) - key(x));
  const hidden = men.length - men.filter((x) => x.sales >= 1000 || x.costEntered).length;
  const top = Math.max(1, ...men.map((x) => x.sales || 0));
  const teams: Row[] = a.teams || [];
  const inTeam = (x: Row) => teams.some((t) => t.name === x.team);
  const teamPie = slices([...teams.map((t) => ({ key: t.name, label: `${t.name} team`, value: t.sales || 0 })), ...men.filter((x) => !inTeam(x)).map((x) => ({ key: x.name, label: x.name, value: x.sales || 0 }))], 7);
  const sheet = a.team?.sheet || {};
  const costPie = slices([{ key: 'salary', label: 'Salary', value: sheet.salary || 0, color: 'var(--s1)' }, { key: 'tour', label: 'Tour', value: sheet.tour || 0, color: 'var(--s2)' }, { key: 'travel', label: 'Travel', value: sheet.travel || 0, color: 'var(--s3)' }]);
  const cols = 9;
  const row = (x: Row, sub = false) => (
    <React.Fragment key={x.name}>
      <tr className={`dx-row${sub ? ' dx-sub' : ''}${open === x.name ? ' dx-open' : ''}`} onClick={() => setOpen(open === x.name ? null : x.name)}>
        <td><Chev /> <b>{x.name}</b> <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.isTeam ? 'team\'s own shops · ' : ''}{x.shops} shops{x.senior ? ` · ${x.senior}'s` : ''}</span>
          <div style={{ maxWidth: 220, marginTop: 3 }}><Bar pct={((x.sales || 0) / top) * 100} tone="info" /></div></td>
        <td className="num">{rupees(x.sales)}</td>
        <td className="num">{rupees(x.f?.perMonthLast3 ?? x.f?.perMonthSoFar)}</td>
        <td className="num">{pc(x.avatarShare, 0)}</td>
        <td className="num">{x.marginPct == null ? <span className="dim">—</span> : pc(x.marginPct, 1)}</td>
        <td className="num">{x.costEntered ? rupees(x.cost) : <span className="dim">none tied</span>}</td>
        <td className="num">{x.ownPct == null ? <span className="dim">—</span> : <span style={{ color: toneColor(x.ownPct > 4 ? 'bad' : x.ownPct > 2 ? 'warn' : 'ok') }}>{pc(x.ownPct, 1)}</span>}</td>
        <td className="num">{x.earns == null ? <span className="dim">—</span> : <span style={{ color: x.earns < 0 ? 'var(--bad)' : undefined }}>{rupees(x.earns)}</span>}</td>
        <td className="num">{(x.f?.yearPctLast3 ?? x.f?.yearPct) != null ? <Pill tone={manTone(x.f?.yearBand)}>{pc(x.f?.yearPctLast3 ?? x.f?.yearPct, 1)}</Pill> : <span className="dim">—</span>}</td>
      </tr>
      {open === x.name && <tr className="dx-detail"><td colSpan={cols}><ManDetail x={x} a={a} costByMonth={costMonths.get(x.name) || {}} /></td></tr>}
    </React.Fragment>
  );
  const head = <thead><tr>{th('Salesman', false)}{th('Sales so far')}{th('A month now', true, 'Last 3 full months')}{th(`${ownBrand()}`)}{th('Margin', true, 'Sales less purchase cost, on lines with a purchase rate')}{th('His cost so far', true, 'Salary + tour + travel tied to him in Tally, added up since the first day of the period (not one month)')}{th('Cost ÷ sales', true, 'His own cost as a share of his own sales')}{th('Earns over his cost', true, 'Margin earned less his own cost')}{th('By 31 March', true, 'His cost with the office\'s share, as a share of his sales, at this pace')}</tr></thead>;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="dx-grid">
        <Card title="Who sells" sub={`${rupees(sum(men.map((x) => x.sales)))} of sales, net of credit notes.`} pad><Donut parts={teamPie} center={rupees(sum(men.map((x) => x.sales)))} centerSub="sales" title="Sales by team" /></Card>
        <Card title="What the sales team costs" sub={`${rupees(sheet.total)} so far, ${pc(sheet.pct)} of sales.`} pad>
          <Donut parts={costPie} center={pc(sheet.pct, 1)} centerSub="of sales" title="Sales team cost" />
          <div style={{ marginTop: 10, fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>
            {a.team?.roomPct != null && a.team.roomPct < 0.5
              ? <>The office's other costs already take <b>{pc(a.team.overheadPct, 1)}</b> of sales, more than the {s.target}% target, so compare salesmen with each other and on what they earn over their cost.</>
              : <>The office takes {pc(a.team?.overheadPct, 1)}; each salesman's own cost may be up to <b>{pc(a.team?.roomPct, 1)}</b> of his sales to stay at {s.target}%.</>}
          </div>
        </Card>
      </div>
      {(a.seniors || []).length > 0 && <Card title="Senior salesmen" sub="His own cost against the sales of the men he looks after.">
        <div style={{ overflowX: 'auto' }}><table className="pb-table">
          <thead><tr>{th('Senior', false)}{th('Looks after', false)}{th('Their sales')}{th(`${ownBrand()} a month`)}{th(`${ownBrand()} target`, false)}{th('Their cost so far', true, 'Salary, tour and travel tied to them in Tally, added up since the first day of the period')}{th('Of their sales')}</tr></thead>
          <tbody>{a.seniors.map((x: Row) => (
            <tr key={x.name}><td><b>{x.name}</b></td><td className="dim">{x.members.join(', ')}{x.found.length < x.members.length && <span style={{ color: 'var(--warn)' }}> (not all found in the books)</span>}</td>
              <td className="num">{rupees(x.sales)}</td><td className="num">{rupees(x.avatarPerMonth)}</td>
              <td>{x.avatarTarget > 0 ? <div style={{ minWidth: 120 }}><div className="pb-num" style={{ fontSize: 'var(--t-tiny)' }}>{pc(x.avatarTargetPct, 0)} of {rupees(x.avatarTarget)}</div><Bar pct={x.avatarTargetPct || 0} tone={(x.avatarTargetPct || 0) >= 100 ? 'ok' : 'warn'} /></div> : <span className="dim">not set</span>}</td>
              <td className="num">{x.costEntered ? rupees(x.cost) : <span className="dim">none tied</span>}</td><td className="num">{pc(x.ownPct, 2)}</td></tr>
          ))}</tbody></table></div>
      </Card>}
      <Card title="Each salesman" sub="Tap a row: his sales against his cost month by month, every brand's margin, his towns, and a what-if for his salary."
        right={<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <input className="pb-input" placeholder="Find a salesman" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 170 }} />
          <Seg<'team' | 'list'> value={group} onChange={setGroup} options={[{ key: 'team', label: 'By team' }, { key: 'list', label: 'One list' }]} />
          <Seg<Sort> value={sort} onChange={setSort} options={[{ key: 'sales', label: 'Sales' }, { key: 'earns', label: 'Earns' }, { key: 'margin', label: 'Margin' }, { key: 'cost', label: 'Cost %' }]} />
        </div>}>
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table dx-tree">
            {head}
            <tbody>
              {group === 'list' || query ? list.map((x) => row(x)) : <>
                {teams.map((t) => {
                  const ms = list.filter((x) => x.team === t.name);
                  if (!ms.length) return null;
                  return (
                    <React.Fragment key={`t:${t.name}`}>
                      <tr style={{ background: 'var(--surface-2)' }}>
                        <td><b>{t.name} team</b> <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{t.members.length} salesmen · {t.shops} shops{t.costMissing?.length ? ` · no cost tied for ${t.costMissing.join(', ')}` : ''}</span></td>
                        <td className="num"><b>{rupees(t.sales)}</b></td><td /><td className="num">{pc(t.avatarShare, 0)}</td><td />
                        <td className="num"><b>{rupees(t.cost)}</b></td><td className="num">{pc(t.ownPct, 1)}</td><td /><td className="num">{t.loadedPct != null ? <Pill tone={manTone(t.band)}>{pc(t.loadedPct, 1)} now</Pill> : null}</td>
                      </tr>
                      {ms.map((x) => row(x, true))}
                    </React.Fragment>
                  );
                })}
                {list.some((x) => !teams.some((t) => t.name === x.team)) && <tr style={{ background: 'var(--surface-2)' }}><td colSpan={cols}><b>Salesmen on their own</b></td></tr>}
                {list.filter((x) => !teams.some((t) => t.name === x.team)).map((x) => row(x, true))}
              </>}
            </tbody>
          </table>
        </div>
        {hidden > 0 && <div style={{ padding: '8px 16px' }}><Btn small onClick={() => setAll(!all)}>{all ? 'Hide the very small ones' : `Show ${hidden} more (under ₹1,000 of sales, no cost tied)`}</Btn></div>}
        <Foot>Margin is sales less the purchase rate, on lines that have one. His cost is the salary, tour and travel ledgers tied to him in Tally (Tally ledgers tab). "By 31 March" adds the office's share ({pc(a.team?.overheadPct, 1)}) to his own cost and runs his last 3 months to the year end; green inside {s.target}%, amber to {s.ceiling}%, red over.</Foot>
      </Card>
      {shared.length > 0 && <Note>{shared.map((l) => `${l.ledger} (${firmName(l.firm)}) ${rupees(l.amount)}`).join(', ')}: shared sales-team cost, not one person's. To count one against a salesman, tie it to him on the Tally ledgers tab.</Note>}
      {noBills.length > 0 && (
        <Card title="Sales staff with no bills in their name" sub={`Tally pays them as sales staff, so their ${rupees(sum(noBills.map((x) => x.salary + x.tour)))} is in the sales team's cost. No bill carries their name, so they have no sales row above. If they sell under another salesman's name, tie their ledgers to him on the Tally ledgers tab.`}>
          <div style={{ overflowX: 'auto' }}>
            <table className="pb-table">
              <thead><tr>{th('Salesman', false)}{th('Salary so far')}{th('Tour so far')}{th('Months paid')}{th('Firm', false)}</tr></thead>
              <tbody>
                {noBills.map((x) => (
                  <tr key={x.key}>
                    <td><b title={x.ledgers.join(', ')}>{x.who}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.ledgers.join(' · ')}</div></td>
                    <td className="num">{x.salary ? rupees(x.salary) : '—'}</td>
                    <td className="num">{x.tour ? rupees(x.tour) : '—'}</td>
                    <td className="num">{x.months.size ? `${x.months.size} · ${[...x.months].sort().map((m: string) => monthShort(m).split(' ')[0]).join(', ')}` : '—'}</td>
                    <td>{firmName(x.firm)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function ManDetail({ x, a, costByMonth }: { x: Row; a: Row; costByMonth: Record<string, number> }) {
  const from: string = a.from; const asOn: string = a.asOn;
  const fy = fyMonths(asOn); const cur = asOn.slice(0, 6);
  const salesByMonth: Record<string, number> = Object.fromEntries(Object.entries(x.byMonth || {}).map(([k, v]: [string, any]) => [k, Number(v?.sales ?? v) || 0]));
  const sp = pace(salesByMonth, from, asOn); const cp = pace(costByMonth, from, asOn);
  const shownMonths = fy.filter((m) => m >= from.slice(0, 6));
  const salesBars = shownMonths.map((m) => ({ month: m, value: m <= cur ? salesByMonth[m] || 0 : sp.perMonth, forecast: m > cur, partial: m === cur }));
  const costBars = shownMonths.map((m) => ({ month: m, value: m <= cur ? costByMonth[m] || 0 : cp.perMonth, forecast: m > cur, partial: m === cur }));
  const brands: Row[] = x.byBrand || [];
  const covered = sum(brands.map((b) => b.coveredSales));
  let next = 1;
  const brandPie = slices(brands.map((b) => ({ key: b.key, label: b.key, value: b.sales || 0 })), 7)
    .map((p) => (p.key === '__other' ? p : { ...p, color: brands.some((b) => b.avatar && b.key === p.key) ? SERIES[0] : SERIES[Math.min(7, next++)] }));
  const topProfit = Math.max(1, ...brands.map((b) => Math.abs(b.profit || 0)));
  const hasCostMonths = Object.keys(costByMonth).length > 0;
  const since = `${Number(from.slice(6, 8))} ${monthShort(from.slice(0, 6))}`;
  const md = Math.max(1, (Number(asOn.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(asOn.slice(4, 6)) - Number(from.slice(4, 6)) + 1);
  const costParts = ([['salary', x.salary], ['tour', x.tour], ['travel', x.travel], ['other', x.other]] as [string, number][])
    .filter(([, v]) => (Number(v) || 0) !== 0)
    .map(([k, v]) => `${k} ${rupees(v)} (about ${rupees(Math.round(v / md / 100) * 100)} a month)`).join(', ');
  return (
    <div style={{ padding: 16, display: 'grid', gap: 14 }}>
      <div className="pb-facts" style={{ marginTop: 0 }}>
        <Fact value={rupees(x.sales)} label={`sales since ${since} · ${rupees(sp.perMonth)} a month now`} />
        <Fact value={rupees(x.profit)} label={`margin earned · ${pc(x.marginPct, 1)}`} />
        <Fact value={x.costEntered ? rupees(x.cost) : '—'} label={x.costEntered ? `his cost since ${since}, ${md} month${md > 1 ? 's' : ''} · ${costParts || 'nothing booked'}` : 'no cost tied to him yet'} />
        <Fact value={x.earns == null ? '—' : rupees(x.earns)} label="earned over his cost" tone={x.earns == null ? null : x.earns < 0 ? 'bad' : 'ok'} />
        <Fact value={pc(x.ownPct, 2)} label={`his cost ÷ his sales · ${pc(x.loadedPct, 1)} with the office`} />
        {a.forecast && <Fact value={rupees(sp.byMarch)} label="sales by 31 March at this pace" />}
      </div>
      <div className="dx-grid">
        <Card title="His sales, month by month" sub="Hatched: the months ahead at his last 3 months' pace.">
          <MonthBars months={salesBars} height={110} />
        </Card>
        <Card title="His cost, month by month" sub={hasCostMonths ? 'Salary, tour and travel tied to him in Tally.' : (x.cost || 0) > 0 ? 'His salary, tour and travel are counted above, but these books give no month split for them yet.' : 'No salary, tour or travel ledger is tied to him yet (Tally ledgers tab).'}>
          {hasCostMonths ? <MonthBars months={costBars} height={110} tone="warn" fmt={(n) => rupees(n)} /> : <Foot>Nothing to draw.</Foot>}
        </Card>
      </div>
      {hasCostMonths && <Card title="Sales against cost, each month">
        <div style={{ overflowX: 'auto' }}><table className="pb-table">
          <thead><tr>{th('Month', false)}{th('Sales')}{th('His cost')}{th('Cost ÷ sales')}{th(`${ownBrand()}`)}</tr></thead>
          <tbody>{fy.filter((m) => m >= from.slice(0, 6) && m <= cur).map((m) => { const sa = salesByMonth[m] || 0; const co = costByMonth[m] || 0; const r = share(co, sa); return (
            <tr key={m}><td>{monthShort(m)}{m === cur ? <span className="dim"> (so far)</span> : null}</td><td className="num">{rupees(sa)}</td><td className="num">{rupees(co)}</td>
              <td className="num"><span style={{ color: r == null ? undefined : toneColor(r > 4 ? 'bad' : r > 2 ? 'warn' : 'ok') }}>{pc(r, 1)}</span></td><td className="num">{rupees(Number((x.byMonth || {})[m]?.avatarSales) || 0)}</td></tr>); })}</tbody>
        </table></div>
      </Card>}
      <div className="dx-grid">
        <Card title="What he sells" sub="Sales by brand." pad><Donut parts={brandPie} center={pc(x.avatarShare, 0)} centerSub={ownBrand()} title="Sales by brand" /></Card>
        <Card title="What each brand earns" sub={`Margin at the purchase rate${x.sales > 0 && covered < x.sales * 0.95 ? ` (purchase rate known for ${pc(share(covered, x.sales), 0)} of his sales)` : ''}.`}>
          <div style={{ overflowX: 'auto' }}><table className="pb-table">
            <thead><tr>{th('Brand', false)}{th('Sales')}{th('Margin')}{th('Earned', false)}</tr></thead>
            <tbody>{brands.slice(0, 12).map((b) => (
              <tr key={b.key}><td style={{ fontWeight: b.avatar ? 700 : 400 }}>{b.key}</td><td className="num">{rupees(b.sales)}</td>
                <td className="num">{b.marginPct == null ? <span className="dim">no rate</span> : pc(b.marginPct, 1)}</td>
                <td style={{ minWidth: 140 }}><div className="pb-num" style={{ fontSize: 'var(--t-tiny)' }}>{rupees(b.profit)}</div><Bar pct={(Math.abs(b.profit || 0) / topProfit) * 100} tone={(b.profit || 0) < 0 ? 'bad' : b.avatar ? 'info' : 'mute'} /></td></tr>
            ))}</tbody>
          </table></div>
          {brands.length > 12 && <Foot>{brands.length - 12} smaller brands not shown.</Foot>}
        </Card>
      </div>
      <Card title="His towns" sub={x.byFirm ? Object.entries(x.byFirm).map(([f, v]) => `${f} ${rupees(v)}`).join(' · ') : undefined}>
        <div style={{ overflowX: 'auto' }}><table className="pb-table">
          <thead><tr>{th('Town', false)}{th('Shops')}{th('Sales')}{th('Margin')}</tr></thead>
          <tbody>{(x.byTown || []).slice(0, 12).map((t: Row) => <tr key={t.key}><td>{t.key}</td><td className="num">{t.shops}</td><td className="num">{rupees(t.sales)}</td><td className="num">{pc(t.marginPct, 1)}</td></tr>)}</tbody>
        </table></div>
      </Card>
      <WhatIf x={x} a={a} perMonth={sp.perMonth} />
    </div>
  );
}


function Slider({ label, value, min, max, step, onChange, show }: { label: React.ReactNode; value: number; min: number; max: number; step: number; onChange: (n: number) => void; show: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 4, fontSize: 'var(--t-sm)' }}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={{ color: 'var(--text-2)' }}>{label}</span><b className="pb-num">{show}</b></span>
      <input type="range" className="dx-slider" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
const nice = (n: number) => { const p = 10 ** Math.max(3, Math.floor(Math.log10(Math.max(1, n)))); return Math.ceil(n / p) * p; };

export function WhatIf({ x, a, perMonth }: { x: Row; a: Row; perMonth: number }) {
  const s = a.settings || {};
  const md = monthsDone(a.from, a.asOn);
  const S = Math.max(0, perMonth || 0);
  const salary = (x.salary || 0) / md; const C = (x.cost || 0) / md;
  const ratio = S > 0 ? C / S : null;
  const mS = (x.avatarMarginPct ?? x.marginPct ?? 0) / 100; const mO = (x.otherMarginPct ?? x.marginPct ?? 0) / 100;
  const maxExtra = nice(Math.max(200000, S * 1.5));
  const [extra, setExtra] = useState(() => Math.round((S * 0.2) / 5000) * 5000);
  const [sam, setSam] = useState(() => Math.round(x.avatarShare ?? 30));
  const [raise, setRaise] = useState<number>(s.incrementPct ?? 10);
  if (!x.costEntered || !(S > 0)) return <Card title="What if he sells more?" pad><span className="dim">{!x.costEntered ? 'Tie his salary ledger to him on the Tally ledgers tab to play with his raise.' : 'No sales yet to work from.'}</span></Card>;
  const blended = (sam / 100) * mS + (1 - sam / 100) * mO;
  const S2 = S + extra; const extraMargin = extra * blended;
  const R = salary * raise / 100; const C2 = C + R; const ratio2 = S2 > 0 ? C2 / S2 : null;
  const fair = ratio != null ? extra * ratio : 0; 
  const needKeep = ratio ? R / ratio : null; const needPay = blended > 0 ? R / blended : null;
  const office = (a.team?.overheadPct ?? 0);
  let tone: Tone = 'ok'; let verdict: React.ReactNode;
  if (R <= 0) { tone = 'mute'; verdict = 'Pick a raise to see what it needs.'; }
  else if (R <= fair + 1) verdict = <>A {raise}% raise ({rupees(R)} a month) keeps his cost ratio at or under today's: {pc((ratio || 0) * 100, 2)} → {pc((ratio2 || 0) * 100, 2)}. It pays for itself and leaves {rupees(extraMargin - R)} a month of extra margin.</>;
  else if (R <= extraMargin) { tone = 'warn'; verdict = <>His cost ratio goes up ({pc((ratio || 0) * 100, 2)} → {pc((ratio2 || 0) * 100, 2)}), but the extra margin ({rupees(extraMargin)} a month) still pays the {rupees(R)} raise and leaves {rupees(extraMargin - R)}.</>; }
  else { tone = 'bad'; verdict = <>The raise costs more than {rupees(extra)} of extra sales earns ({rupees(extraMargin)} margin). He needs about {rupees(needPay)} more a month to pay for it, or {rupees(needKeep)} to keep his ratio.</>; }
  const steps = [0.1, 0.25, 0.5, 1].map((k) => { const e = S * k; return { k, e, margin: e * blended, keep: ratio != null ? e * ratio : null }; });
  return (
    <Card title="What if he sells more? (play with the numbers)" sub={`Today: about ${rupees(S)} of sales a month, salary ${rupees(salary)} a month, all his cost ${rupees(C)} a month (${pc((ratio || 0) * 100, 2)} of his sales).`} pad>
      <div className="dx-grid" style={{ alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 14 }}>
          <Slider label="More sales a month" value={extra} min={0} max={maxExtra} step={5000} onChange={setExtra} show={`+${rupees(extra)} (${pc(share(extra, S), 0)})`} />
          <Slider label={`… of which ${ownBrand()}`} value={sam} min={0} max={100} step={5} onChange={setSam} show={`${sam}%`} />
          <Slider label="Raise on his salary" value={raise} min={0} max={50} step={1} onChange={setRaise} show={`${raise}% = ${rupees(R)} a month`} />
          <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Margins used: {ownBrand()} {pc(mS * 100, 1)}, other brands {pc(mO * 100, 1)} (his own, at the purchase rate).</div>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          <div className={`pb-note${tone === 'bad' ? ' bad' : tone === 'warn' ? ' warn' : tone === 'ok' ? ' ok' : ''}`}>{verdict}</div>
          <div className="dx-kv">
            <span>Sales a month</span><span>{rupees(S)} → {rupees(S2)}</span>
            <span>Extra margin a month</span><span>{rupees(extraMargin)}</span>
            <span>Raise that keeps his ratio</span><span>{rupees(fair)} ({pc(share(fair, salary), 0)} of salary)</span>
            <span>Most the extra margin can pay</span><span>{rupees(extraMargin)} ({pc(share(extraMargin, salary), 0)})</span>
            <span>His cost ÷ sales</span><span>{pc((ratio || 0) * 100, 2)} → {pc((ratio2 || 0) * 100, 2)}</span>
            <span>With the office's share</span><span style={{ color: toneColor((ratio2 || 0) * 100 + office > (s.ceiling ?? 4) ? 'bad' : (ratio2 || 0) * 100 + office > (s.target ?? 3.5) ? 'warn' : 'ok') }}>{pc((ratio2 || 0) * 100 + office, 2)}</span>
            <span>For this raise he must sell</span><span>{rupees(needKeep)} more to keep his ratio · {rupees(needPay)} to pay for it</span>
          </div>
        </div>
      </div>
      <div style={{ overflowX: 'auto', marginTop: 14 }}><table className="pb-table">
        <thead><tr>{th('If he sells', false)}{th('More a month')}{th('Extra margin')}{th('Raise that keeps his ratio')}{th('As % of salary')}</tr></thead>
        <tbody>{steps.map((r) => <tr key={r.k}><td>+{Math.round(r.k * 100)}%</td><td className="num">{rupees(r.e)}</td><td className="num">{rupees(r.margin)}</td><td className="num">{rupees(r.keep)}</td><td className="num">{pc(share(r.keep, salary), 0)}</td></tr>)}</tbody>
      </table></div>
      <Foot>"Keeps his ratio": his whole cost stays the same share of his sales as today. "Pays for it": the extra sales earn at least the raise in margin. Months are averaged over {md.toFixed(1)} months of this period.</Foot>
    </Card>
  );
}


export function ForecastDesk({ a }: { a: Row }) {
  const f = a.forecast; const s = a.settings || {}; const c = a.company || {};
  const [basis, setBasis] = useState<'last3' | 'ytd'>('last3');
  const [ds, setDs] = useState(0); const [de, setDe] = useState(0); const [hire, setHire] = useState(0);
  const [showHeads, setShowHeads] = useState(false);
  const from: string = a.from; const asOn: string = a.asOn;
  const headMonths = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    for (const m of a.months || []) for (const [h, v] of Object.entries(m.heads || {})) (out[h] ||= {})[m.month] = Number(v) || 0;
    return out;
  }, [a.months]);
  if (!f) return <Note>The forecast to 31 March needs a year that starts on 1 April and runs up to today. Pick "This year (from April)" at the top.</Note>;
  const base = (basis === 'last3' ? f.last3Rate : null) || f.ytdRate;
  const aheadSales = Math.max(0, (base.sales || 0) - (c.sales || 0)); const aheadExp = Math.max(0, (base.expense || 0) - (c.expense || 0));
  const ml = f.monthsLeft || 0;
  const ySales = (c.sales || 0) + aheadSales * (1 + ds / 100);
  const yExp = (c.expense || 0) + aheadExp * (1 + de / 100) + hire * ml;
  const ratio = share(yExp, ySales);
  const t = (s.target ?? 3.5) / 100;
  const tone: Tone = ratio == null ? 'mute' : ratio <= (s.target ?? 3.5) ? 'ok' : ratio <= (s.ceiling ?? 4) ? 'warn' : 'bad';
  const moreSales = ml > 0 ? Math.max(0, yExp / t - ySales) / ml : null; const cut = ml > 0 ? Math.max(0, yExp - ySales * t) / ml : null;
  const cur = asOn.slice(0, 6);
  const proj = (m: Row): number => Number(basis === 'last3' ? m.projectedLast3Rate ?? m.projectedYtdRate : m.projectedYtdRate) || 0;
  const restOfMonth = 1 - Number(asOn.slice(6, 8)) / daysIn(cur);
  const salesBars = (f.months || []).map((m: Row) => {
    const done = m.actual || 0;
    const value = m.month < cur ? done : m.month === cur ? done + Math.max(0, proj(m) - done) * (1 + ds / 100) : proj(m) * (1 + ds / 100);
    return { month: m.month, value, forecast: m.month > cur, partial: m.month === cur };
  });
  const expBars = (f.months || []).map((m: Row) => {
    const done = m.expenseActual || 0;
    const value = m.month < cur ? m.expense || 0 : m.month === cur ? done + Math.max(0, (m.expense || 0) - done) * (1 + de / 100) + hire * restOfMonth : (m.expense || 0) * (1 + de / 100) + hire;
    return { month: m.month, value, forecast: m.month > cur, partial: m.month === cur };
  });
  const heads = (a.heads || []).filter((h: Row) => h.amount != null && h.amount !== 0).map((h: Row) => ({ ...h, p: pace(headMonths[h.head] || {}, from, asOn) })).sort((x: Row, y: Row) => (y.p.byMarch || 0) - (x.p.byMarch || 0));
  const men = (f.salesmen || []).filter((x: Row) => x.yearCost != null && (x.yearSalesLast3 ?? x.yearSales) > 0).sort((x: Row, y: Row) => (y.yearSalesLast3 ?? y.yearSales) - (x.yearSalesLast3 ?? x.yearSales));
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="pb-card" style={{ padding: 20, backgroundImage: 'var(--sig-soft)', display: 'grid', gap: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, alignItems: 'flex-end' }}>
          <div>
            <div className="pb-eyebrow">31 March {f.fyEnd?.slice(0, 4)}, if the rest of the year goes like this</div>
            <div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 'clamp(34px, 8vw, 56px)', lineHeight: 1, letterSpacing: '-0.03em', color: toneColor(tone), marginTop: 6 }}>{pc(ratio, 2)}</div>
            <div style={{ marginTop: 8, fontSize: 'var(--t-md)', color: 'var(--text-2)', maxWidth: 640 }}>
              {rupees(yExp)} of expenses on {rupees(ySales)} of sales for the year. Target {s.target}%, never over {s.ceiling}%.
              {ratio != null && ratio > (s.target ?? 3.5) && moreSales != null && cut != null && ml > 0 && cut >= (aheadExp * (1 + de / 100)) / ml + hire ? <> {s.target}% for the whole year cannot be reached any more: that would take {rupees(moreSales)} more sales a month, or a cut bigger than the whole month's expense. To run at {s.target}% from here on: sell about <b>{rupees(Math.max(0, ((aheadExp * (1 + de / 100)) / ml + hire) / t - (aheadSales * (1 + ds / 100)) / ml))}</b> more a month, or spend <b>{rupees(Math.max(0, (aheadExp * (1 + de / 100)) / ml + hire - ((aheadSales * (1 + ds / 100)) / ml) * t))}</b> less a month.</>
                : ratio != null && ratio > (s.target ?? 3.5) && moreSales != null ? <> To land on {s.target}%: sell about <b>{rupees(moreSales)}</b> more a month, or spend <b>{rupees(cut)}</b> less a month.</> : null}
            </div>
          </div>
          <div className="pb-facts" style={{ marginTop: 0 }}>
            <div className="pb-fact"><b className="pb-num">{pc(c.pct)}</b><span>so far</span></div>
            <div className="pb-fact"><b className="pb-num">{rupees(ml > 0 ? (aheadSales * (1 + ds / 100)) / ml : null)}</b><span>sales a month ahead</span></div>
            <div className="pb-fact"><b className="pb-num">{rupees(ml > 0 ? (aheadExp * (1 + de / 100)) / ml + hire : null)}</b><span>expenses a month ahead</span></div>
            <div className="pb-fact"><b className="pb-num">{ml.toFixed(1)}</b><span>months left</span></div>
          </div>
        </div>
        <div className="dx-grid">
          <div style={{ display: 'grid', gap: 6 }}><span style={{ fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>Pace to run forward</span><Seg<'last3' | 'ytd'> value={basis} onChange={setBasis} options={[{ key: 'last3', label: 'Last 3 months' }, { key: 'ytd', label: 'Whole year so far' }]} /></div>
          <Slider label="Sales in the months left" value={ds} min={-30} max={50} step={5} onChange={setDs} show={`${ds > 0 ? '+' : ''}${ds}%`} />
          <Slider label="Expenses in the months left" value={de} min={-30} max={30} step={5} onChange={setDe} show={`${de > 0 ? '+' : ''}${de}%`} />
          <Slider label="New cost a month (a hire, raises)" value={hire} min={0} max={300000} step={5000} onChange={setHire} show={rupees(hire)} />
        </div>
      </section>
      <div className="dx-grid">
        <Card title="Sales, month by month" sub="Hatched: forecast, with your changes."><MonthBars months={salesBars} height={120} /></Card>
        <Card title="Expenses, month by month" sub="Hatched: forecast, with your changes."><MonthBars months={expBars} height={120} tone="warn" fmt={(n) => rupees(n)} /></Card>
      </div>
      <div><Btn small onClick={() => setShowHeads(!showHeads)}>{showHeads ? 'Hide' : 'Show'} each head to 31 March</Btn></div>
      {showHeads && <Card title="Each head to 31 March" sub="At the head's own pace of the last 3 full months. The Expense heads tab has the same heads with the people in them.">
        <div style={{ overflowX: 'auto' }}><table className="pb-table">
          <thead><tr>{th('Head', false)}{th('So far')}{th('A month now')}{th('By 31 March')}{th('Of the year\'s sales')}</tr></thead>
          <tbody>{heads.map((h: Row) => <tr key={h.head}><td>{h.label} <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{h.group}</span></td><td className="num">{rupees(h.amount)}</td><td className="num">{rupees(h.p.perMonth)}</td><td className="num">{rupees(h.p.byMarch)}</td><td className="num">{pc(share(h.p.byMarch, ySales), 2)}</td></tr>)}</tbody>
        </table></div>
      </Card>}
      {men.length > 0 && <Card title="Each salesman to 31 March" sub="His last 3 months run to the year end; his cost for the year with the office's share.">
        <div style={{ overflowX: 'auto' }}><table className="pb-table">
          <thead><tr>{th('Salesman', false)}{th('A month now')}{th('Sales by 31 March')}{th('His cost for the year')}{th('Cost ÷ sales with office')}</tr></thead>
          <tbody>{men.map((x: Row) => <tr key={x.name}><td><b>{x.name}</b> <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.team || ''}</span></td><td className="num">{rupees(x.perMonthLast3 ?? x.perMonthSoFar)}</td><td className="num">{rupees(x.yearSalesLast3 ?? x.yearSales)}</td><td className="num">{rupees(x.yearCost)}</td><td className="num"><Pill tone={manTone(x.yearBand)}>{pc(x.yearPctLast3 ?? x.yearPct, 1)}</Pill></td></tr>)}</tbody>
        </table></div>
      </Card>}
      <Foot>{(f.notes || []).join(' ')} Nothing here is sent anywhere or guessed by an AI: it is the books' own months run forward, with your changes on top.</Foot>
    </div>
  );
}
