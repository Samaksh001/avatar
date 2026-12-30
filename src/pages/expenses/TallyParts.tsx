import React, { useMemo, useState } from 'react';
import { post, rupees, inr, pc, TONE, type Row } from './api';
import { firmName } from './look';


const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = (k: string) => `${MONTH[Number(k.slice(4, 6)) - 1]} ${k.slice(2, 4)}`;
const toneOf = (p: number | null, s: Row) => (p == null ? 'unknown' : p <= s.floor ? 'great' : p <= s.target ? 'good' : p <= s.ceiling ? 'watch' : 'over');

export function Months({ a, heads }: { a: Row; heads: Row[] }) {
  const [nums, setNums] = useState(false);
  const s = a.settings; const label = (k: string) => heads.find((h) => h.key === k)?.label || k;
  const prevBy = new Map((a.prevMonths || []).map((m: Row) => [m.month.slice(4, 6), m]));
  const months: Row[] = a.months || [];
  const max = Math.max(s.ceiling + 1, ...months.map((m) => m.pct || 0), ...[...prevBy.values()].map((m: any) => m.pct || 0));
  const worst = months.filter((m) => m.pct != null && m.sales > 0).sort((x, y) => y.pct - x.pct)[0];
  const top = useMemo(() => {
    const t = new Map<string, number>(); for (const m of months) for (const [k, v] of Object.entries(m.heads || {})) t.set(k, (t.get(k) || 0) + Number(v));
    return [...t].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k]) => k);
  }, [months]);
  if (!months.length) return null;
  return (
    <div className="card p-3">
      <div className="mb-1 font-semibold">Each month's expenses as a share of its sales</div>
      {worst && <div className="mb-2 text-sm" style={{ color: 'var(--text-2)' }}>The highest month was <b>{mon(worst.month)}</b> at {pc(worst.pct)} ({rupees(worst.expense)} on {rupees(worst.sales)}). A short month or salaries paid in one go make a month look high; the year's line is what counts.</div>}
      <div className="flex h-36 items-end gap-1">{months.map((m) => {
        const p = prevBy.get(m.month.slice(4, 6)) as Row | undefined;
        return <div key={m.month} className="flex h-full min-w-0 flex-1 items-end gap-px" title={`${mon(m.month)}: ${pc(m.pct)}${p ? ` · last year ${pc(p.pct)}` : ''}`}>
          <div className="flex-1 rounded-t" style={{ height: `${((p?.pct || 0) / max) * 100}%`, background: 'var(--text-3)', opacity: 0.35 }} />
          <div className="flex-1 rounded-t" style={{ height: `${((m.pct || 0) / max) * 100}%`, background: TONE[toneOf(m.pct, s)] }} />
        </div>;
      })}</div>
      <div className="mt-1 flex gap-1">{months.map((m) => <div key={m.month} className="min-w-0 flex-1 truncate text-center text-[10px]" style={{ color: 'var(--text-3)' }}>{mon(m.month).slice(0, 3)}</div>)}</div>
      <div className="mt-1 flex flex-wrap gap-3 text-[11px]" style={{ color: 'var(--text-3)' }}><span><span className="mr-1 inline-block h-2 w-3" style={{ background: 'var(--text-3)', opacity: 0.35 }} />Same month last year</span><span>Colour = this year: green inside {s.target}%, amber up to {s.ceiling}%, red over.</span></div>
      <button className="btn-outline mt-2 text-xs" onClick={() => setNums(!nums)}>{nums ? 'Hide the numbers' : 'Show the numbers'}</button>
      {nums && <div className="mt-2 overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="text-left text-xs" style={{ color: 'var(--text-3)' }}>
        <th className="p-1.5">Month</th><th className="p-1.5 text-right">Sales</th><th className="p-1.5 text-right">Expense</th><th className="p-1.5 text-right">%</th><th className="p-1.5 text-right">Last year %</th>
        {top.map((k) => <th key={k} className="p-1.5 text-right">{label(k)}</th>)}</tr></thead>
        <tbody>{months.map((m) => { const p = prevBy.get(m.month.slice(4, 6)) as Row | undefined; return <tr key={m.month} className="border-t border-[var(--border)]">
          <td className="p-1.5">{mon(m.month)}</td><td className="p-1.5 text-right tabular-nums">{inr(m.sales)}</td><td className="p-1.5 text-right tabular-nums">{inr(m.expense)}</td>
          <td className="p-1.5 text-right tabular-nums" style={{ color: TONE[toneOf(m.pct, s)] }}>{pc(m.pct)}</td><td className="p-1.5 text-right tabular-nums">{pc(p?.pct)}</td>
          {top.map((k) => <td key={k} className="p-1.5 text-right tabular-nums">{inr(m.heads?.[k] ?? null)}</td>)}</tr>; })}</tbody></table></div>}
    </div>
  );
}

export function Movers({ a }: { a: Row }) {
  const up: Row[] = (a.growers || []).slice(0, 5); const down: Row[] = (a.fallers || []).slice(0, 3);
  if (!up.length && !down.length) return null;
  const line = (h: Row) => <li key={h.head} className="flex justify-between gap-2"><span>{h.label}</span><span className="tabular-nums">{pc(h.prevPct)} → <b>{pc(h.pct)}</b> <span style={{ color: 'var(--text-3)' }}>({rupees(h.prevAmount)} → {rupees(h.amount)})</span></span></li>;
  return (
    <div className="card grid gap-3 p-3 text-sm md:grid-cols-2">
      <div><div className="mb-1 font-semibold" style={{ color: TONE.bad }}>Grew faster than sales</div><ul className="space-y-1">{up.map(line)}</ul></div>
      <div><div className="mb-1 font-semibold" style={{ color: TONE.good }}>Fell as a share of sales</div><ul className="space-y-1">{down.map(line)}</ul></div>
    </div>
  );
}

export function Ledgers({ a, heads, reload }: { a: Row; heads: Row[]; reload: () => void }) {
  const [q, setQ] = useState(''); const [only, setOnly] = useState<'all' | 'salesman' | 'edited' | 'nosalesman'>('all');
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const label = (k: string) => heads.find((h) => h.key === k)?.label || k;
  const isMan = (k: string) => !!heads.find((h) => h.key === k)?.salesman;
  const rows: Row[] = (a.ledgers || []).filter((l: Row) => {
    if (q && !`${l.ledger} ${l.group} ${l.salesman || ''} ${label(l.head)}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (only === 'salesman') return !!l.salesman; if (only === 'edited') return l.edited; if (only === 'nosalesman') return isMan(l.head) && !l.salesman;
    return true;
  });
  const save = async (l: Row, body: Row) => {
    setBusy(true); setMsg('');
    try { await post('/expense-ratio/ledger', { key: l.key, ...body }); setMsg(`Saved: ${l.ledger}`); reload(); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  };
  const byHead = new Map<string, Row[]>(); for (const l of rows) { if (!byHead.has(l.head)) byHead.set(l.head, []); byHead.get(l.head)!.push(l); }
  const loose = (a.ledgers || []).filter((l: Row) => isMan(l.head) && !l.salesman);
  return (
    <div className="space-y-3">
      <div className="card p-3 text-sm">
        <div className="font-semibold">Every Indirect Expenses ledger in Tally</div>
        <div className="mt-1" style={{ color: 'var(--text-2)' }}>Each ledger counts to one head. The head comes from its Tally group and name; change any of them here. A salary, tour or travel ledger that names a salesman counts to him.</div>
        {loose.length > 0 && <div className="mt-2" style={{ color: TONE.warn }}>{loose.length} salesman ledger{loose.length > 1 ? 's are' : ' is'} not tied to a salesman ({rupees(loose.reduce((s: number, l: Row) => s + (l.amount || 0), 0))}). <button className="underline" onClick={() => setOnly('nosalesman')}>Show them</button></div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input" placeholder="Find a ledger" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={only} onChange={(e) => setOnly(e.target.value as any)}><option value="all">All ledgers</option><option value="salesman">Tied to a salesman</option><option value="nosalesman">Salesman head, no salesman</option><option value="edited">Changed by you</option></select>
        {msg && <span className="text-xs" style={{ color: 'var(--text-3)' }}>{msg}</span>}
      </div>
      <datalist id="exp-salesmen">{(a.names || []).map((n: string) => <option key={n} value={n} />)}</datalist>
      {[...byHead].sort((x, y) => y[1].reduce((s, l) => s + (l.amount || 0), 0) - x[1].reduce((s, l) => s + (l.amount || 0), 0)).map(([h, ls]) => (
        <details key={h} className="card overflow-hidden" open={!!q || only !== 'all'}>
          <summary className="flex cursor-pointer justify-between gap-2 p-3 text-sm font-semibold"><span>{label(h)} <span className="font-normal" style={{ color: 'var(--text-3)' }}>· {ls.length} ledger{ls.length > 1 ? 's' : ''}</span></span><span className="tabular-nums">{inr(ls.reduce((s, l) => s + (l.amount || 0), 0))}</span></summary>
          <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="text-left text-xs" style={{ color: 'var(--text-3)' }}><th className="p-1.5">Ledger</th><th className="p-1.5">Firm</th><th className="p-1.5 text-right">This year</th><th className="p-1.5 text-right">Last year</th><th className="p-1.5">Head</th><th className="p-1.5">Salesman</th><th /></tr></thead>
            <tbody>{ls.map((l) => (
              <tr key={l.key} className="border-t border-[var(--border)]">
                <td className="p-1.5">{l.ledger}<div className="text-[11px]" style={{ color: 'var(--text-3)' }}>{l.group || 'straight under Indirect Expenses'}</div></td>
                <td className="p-1.5">{firmName(l.firm)}</td>
                <td className="p-1.5 text-right tabular-nums">{inr(l.amount)}</td><td className="p-1.5 text-right tabular-nums">{inr(l.prevAmount)}</td>
                <td className="p-1.5"><select className="input text-xs" disabled={busy} value={l.head} onChange={(e) => void save(l, { head: e.target.value, ...(isMan(e.target.value) ? {} : { salesman: null }) })}>{heads.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></td>
                <td className="p-1.5">{isMan(l.head) ? <input className="input w-40 text-xs" list="exp-salesmen" defaultValue={l.salesman || ''} disabled={busy} placeholder="not tied"
                  onBlur={(e) => { const v = e.target.value.trim(); if (v !== (l.salesman || '')) void save(l, { head: l.head, salesman: v }); }} /> : <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                <td className="p-1.5">{l.edited && <button className="text-xs underline" disabled={busy} onClick={() => void save(l, { reset: true })}>back to {label(l.defaultHead)}</button>}</td>
              </tr>))}</tbody></table></div>
        </details>
      ))}
      <TallyCheck a={a} />
    </div>
  );
}

function TallyCheck({ a }: { a: Row }) {
  const sc = a.sheetCheck;
  return (
    <details className="card p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Check against Tally and the sheet</summary>
      <div className="mt-2 grid gap-3 md:grid-cols-2">{Object.entries(a.groupSummary || {}).map(([firm, gs]: any) => gs.length > 0 && (
        <div key={firm}><div className="mb-1 font-semibold">{firmName(firm)}: Group Summary of Indirect Expenses</div>
          <table className="w-full text-[13px]"><thead><tr className="text-left text-xs" style={{ color: 'var(--text-3)' }}><th className="p-1">Group</th><th className="p-1 text-right">Debit</th><th className="p-1 text-right">Credit</th></tr></thead>
            <tbody>{gs.map((g: Row) => <tr key={g.group} className="border-t border-[var(--border)]"><td className="p-1">{g.group}</td><td className="p-1 text-right tabular-nums">{inr(g.dr)}</td><td className="p-1 text-right tabular-nums">{g.cr ? inr(g.cr) : ''}</td></tr>)}
              <tr className="border-t-2 border-[var(--border)] font-semibold"><td className="p-1">Net</td><td className="p-1 text-right tabular-nums" colSpan={2}>{inr(gs.reduce((s: number, g: Row) => s + g.net, 0))}</td></tr></tbody></table>
        </div>))}</div>
      <div className="mt-1 text-[11px]" style={{ color: 'var(--text-3)' }}>Same dates as the page. Each book is read up to the day the next book starts; Testing copies are never read. Open Tally → Group Summary → Indirect Expenses for the same dates to compare.</div>
      {sc && <div className="mt-3"><div className="mb-1 font-semibold">Your sheet ({firmName(sc.firm)}, to {sc.asOn?.slice(6, 8)}-{sc.asOn?.slice(4, 6)}-{sc.asOn?.slice(0, 4)}) beside Tally for the same dates</div>
        <table className="w-full text-[13px]"><thead><tr className="text-left text-xs" style={{ color: 'var(--text-3)' }}><th className="p-1">Head</th><th className="p-1 text-right">Sheet</th><th className="p-1 text-right">Tally</th><th className="p-1 text-right">Difference</th></tr></thead>
          <tbody>{sc.rows.map((r: Row) => <tr key={r.head} className="border-t border-[var(--border)]"><td className="p-1">{r.label}</td><td className="p-1 text-right tabular-nums">{inr(r.sheet)}</td><td className="p-1 text-right tabular-nums">{inr(r.tally)}</td><td className="p-1 text-right tabular-nums" style={{ color: r.diff ? TONE.warn : undefined }}>{r.diff == null ? '' : r.diff === 0 ? '✓' : inr(r.diff)}</td></tr>)}
            <tr className="border-t-2 border-[var(--border)] font-semibold"><td className="p-1">Total</td><td className="p-1 text-right tabular-nums">{inr(sc.sheetTotal)}</td><td className="p-1 text-right tabular-nums">{inr(sc.tallyTotal)}</td><td /></tr></tbody></table></div>}
    </details>
  );
}
