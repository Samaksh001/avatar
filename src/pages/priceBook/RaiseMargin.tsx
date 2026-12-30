import React, { useEffect, useState } from 'react';
import { get, post } from './api';
import { Btn, Pill, Seg, Spinner, toast } from './ui';
import TaskButton from './TaskButton';

type Row = Record<string, any>;
interface Lever {
  key: 'discounts' | 'thin' | 'belowPlan' | 'costUp' | 'mix' | 'free'; title: string; gain: number; yearly: number; how: string; cost?: boolean;
  rows?: Row[]; bySalesman?: Row[]; byParty?: Row[];
}
interface Levers { period: { from: string; to: string; days: number }; target: number; dealerList: string; levers: Lever[] }
const lakh = (n: number) => (Math.abs(n) >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : `₹${Math.round(n).toLocaleString('en-IN')}`);
const rs2 = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const TOP = 8;

export default function RaiseMargin({ from, to, firm, onChanged }: { from: string; to: string; firm: string; onChanged: () => void }) {
  const [data, setData] = useState<Levers | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [editTarget, setEditTarget] = useState(false);
  const load = () => get<Levers>(`/levers?from=${from}&to=${to}&firm=${encodeURIComponent(firm)}`).then((d) => { setData(d); setTarget(String(d.target)); }).catch((e) => toast((e as Error).message, 'bad'));
  useEffect(() => { setData(null); void load(); }, [from, to, firm]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveTarget = async () => {
    try { await post('/target-margin', { target: Number(target) }); toast(`Target margin ${target}%.`); setEditTarget(false); setData(null); await load(); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  const setRlp = async (row: Row) => {
    try {
      const r = await post<{ batch: string | null }>('/edits', { label: `Raised the RLP of ${row.label}`, edits: [{ productId: row.productId, field: 'rlp', value: row.newRlp }] });
      toast(`RLP of ${row.label} is now ${rs2(row.newRlp)}.`, 'ok', r.batch ? { label: 'Undo', run: () => { void post('/undo', { batch: r.batch }).then(() => { onChanged(); void load(); }).catch((e) => toast((e as Error).message, 'bad')); } } : undefined);
      onChanged(); void load();
    } catch (e) { toast((e as Error).message, 'bad'); }
  };

  const gains = (data?.levers || []).filter((l) => !l.cost);
  const warnings = (data?.levers || []).filter((l) => l.cost);
  const total = gains.reduce((n, l) => n + l.yearly, 0);
  const card = (l: Lever, n: number | null) => {
    const on = open === l.key;
    return (
      <div key={l.key} className="pb-card" style={{ boxShadow: 'none', overflow: 'hidden', borderColor: on ? 'var(--accent-line, var(--accent))' : undefined }}>
        <button onClick={() => setOpen(on ? null : l.key)} aria-expanded={on} style={{ width: '100%', textAlign: 'left', padding: '12px 14px', display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ width: 28, height: 28, borderRadius: 9, display: 'grid', placeItems: 'center', background: l.cost ? 'var(--warn-bg)' : 'var(--ok-bg)', color: l.cost ? 'var(--warn)' : 'var(--ok)', fontWeight: 800, flex: 'none' }}>{n ?? '!'}</span>
          <b style={{ flex: 1, minWidth: 0 }}>{l.title}</b>
          <span style={{ textAlign: 'right', flex: 'none' }}>
            <b className="pb-num" style={{ fontFamily: 'var(--f-display)', fontSize: 'var(--t-lg)', color: l.cost ? 'var(--warn)' : 'var(--ok)' }}>{l.cost ? '' : '+'}{lakh(l.yearly)}</b>
            <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}> {l.cost ? 'a year, at cost' : 'a year'}</span>
          </span>
          <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} style={{ flex: 'none', color: 'var(--text-3)', transform: on ? 'rotate(90deg)' : undefined, transition: 'transform .15s' }} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        {on && (
          <div style={{ padding: '0 14px 14px', display: 'grid', gap: 10 }}>
            <div style={{ fontSize: 'var(--t-sm)', color: 'var(--text-2)', background: 'var(--surface-2)', borderRadius: 10, padding: '10px 12px' }}>
              <b>What to do: </b>{l.how}
              <div className="dim" style={{ fontSize: 'var(--t-tiny)', marginTop: 4 }}>{lakh(l.gain)} in the dates above; {lakh(l.yearly)} over a year.</div>
            </div>
            <LeverRows lever={l} onSetRlp={(r) => void setRlp(r)} />
          </div>
        )}
      </div>
    );
  };
  return (
    <section className="pb-card">
      <div className="pb-card-h">
        <div>
          <h3>How to raise the margin</h3>
          {total > 0
            ? <p>About <b style={{ color: 'var(--ok)', fontSize: 'var(--t-md)' }}>{lakh(total)}</b> more profit a year if every idea below were done. Open one to see what to do.</p>
            : <p>Ideas from the bills of these dates. Open one to see what to do.</p>}
        </div>
        <div style={{ fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>
          {editTarget ? (
            <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Aim for <input className="pb-input pb-num" style={{ width: 56 }} value={target} onChange={(e) => setTarget(e.target.value)} />% <Btn small onClick={() => void saveTarget()}>Use</Btn></span>
          ) : <button type="button" onClick={() => setEditTarget(true)}>Aiming for <b>{data?.target ?? target}%</b> margin · change</button>}
        </div>
      </div>
      {!data ? <Spinner label="Looking for money left on the table…" /> : !data.levers.length ? <div className="pb-empty"><div className="pb-empty-t">Nothing obvious in these dates</div></div> : (
        <div style={{ padding: 16, display: 'grid', gap: 8 }}>
          {gains.map((l, i) => card(l, i + 1))}
          {warnings.length > 0 && <div className="pb-label" style={{ marginTop: 8 }}>Worth knowing</div>}
          {warnings.map((l) => card(l, null))}
        </div>
      )}
    </section>
  );
}

function LeverRows({ lever, onSetRlp }: { lever: Lever; onSetRlp: (row: Row) => void }) {
  const [all, setAll] = useState(false);
  const [part, setPart] = useState<'bySalesman' | 'byParty' | 'rows'>('bySalesman');
  const cut = (rows: Row[] | undefined) => (all ? rows || [] : (rows || []).slice(0, TOP));
  const more = (rows: Row[] | undefined) => ((rows || []).length > TOP
    ? <button type="button" className="pb-btn pb-btn-sm" style={{ justifySelf: 'start' }} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${(rows || []).length}`}</button>
    : null);
  const tbl = (head: React.ReactNode, body: React.ReactNode, rows: Row[] | undefined) => (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ maxHeight: all ? 420 : undefined, overflow: 'auto' }}><table className="pb-table"><thead>{head}</thead><tbody>{body}</tbody></table></div>
      {more(rows)}
    </div>
  );
  if (lever.key === 'discounts') {
    const rows = lever[part] as Row[] | undefined;
    return (
      <div style={{ display: 'grid', gap: 8 }}>
        <Seg value={part} onChange={(v) => { setPart(v); setAll(false); }} options={[{ key: 'bySalesman', label: 'Which salesmen' }, { key: 'byParty', label: 'Which shops' }, { key: 'rows', label: 'Which products' }]} />
        {tbl(<tr><th>{part === 'bySalesman' ? 'Salesman' : part === 'byParty' ? 'Shop' : 'Product'}</th><th className="num">Given away under the list (without GST)</th><th className="num">Bills</th></tr>,
          cut(rows).map((r) => <tr key={r.key}><td>{r.label}</td><td className="num">{lakh(r.amount)}</td><td className="num dim">{r.lines}</td></tr>), rows)}
      </div>
    );
  }
  if (lever.key === 'thin' || lever.key === 'belowPlan') return tbl(
    <tr><th>Product</th>{lever.key === 'thin' ? <th className="num">Margin now</th> : <th className="num">Dealer price / planned, with GST</th>}<th className="num">RLP now, with GST</th><th className="num">RLP to set, with GST</th><th className="num">A year</th><th /></tr>,
    cut(lever.rows).map((r) => (
      <tr key={r.productId}>
        <td><b>{r.label}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.sheet}{r.section ? ` · ${r.section}` : ''}</div></td>
        {lever.key === 'thin' ? <td className="num" style={{ color: r.marginPct < 0 ? 'var(--bad)' : 'var(--warn)', fontWeight: 700 }}>{r.marginPct}%</td> : <td className="num">{rs2(r.dealer)} / {rs2(r.planned)}</td>}
        <td className="num">{rs2(r.rlp)}</td><td className="num">{r.newRlp != null ? <b>{rs2(r.newRlp)}</b> : <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.action}</span>}</td><td className="num">{lakh(r.yearly)}</td>
        <td>{r.newRlp != null && <Btn small onClick={() => onSetRlp(r)}>Set RLP</Btn>}</td>
      </tr>
    )), lever.rows);
  if (lever.key === 'costUp') return tbl(
    <tr><th>Product</th><th className="num">Cost in the book, without GST</th><th className="num">Bought at now, without GST</th><th className="num">Up</th><th className="num">A year</th></tr>,
    cut(lever.rows).map((r) => <tr key={r.productId}><td><b>{r.label}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.sheet}</div></td><td className="num">{rs2(r.bookCost)}</td><td className="num">{rs2(r.boughtAt)}</td><td className="num"><Pill tone="warn">+{r.upPct}%</Pill></td><td className="num">{lakh(r.yearly)}</td></tr>), lever.rows);
  if (lever.key === 'mix') return tbl(
    <tr><th>Range</th><th className="num">Margin</th><th className="num">Shops buying it</th><th className="num">Shops that could</th><th className="num">A year</th><th /></tr>,
    cut(lever.rows).map((r) => <tr key={`${r.sheet}${r.section}`}><td><b>{r.section || r.sheet}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.sheet}</div></td><td className="num" style={{ color: 'var(--ok)', fontWeight: 700 }}>{r.marginPct}%</td><td className="num">{r.buyers}</td><td className="num">{r.notYet}</td><td className="num">{lakh(r.yearly)}</td><td><TaskButton title={`Push ${r.section || r.sheet} to new shops`} notes={`${r.section ? `${r.section} (${r.sheet})` : r.sheet} makes ${r.marginPct}% margin. ${r.buyers} shops buy it; ${r.notYet} more could. Take it to the shops that do not buy it yet.`} /></td></tr>), lever.rows);
  return tbl(<tr><th>Product</th><th className="num">At cost</th><th className="num">Lines</th></tr>, cut(lever.rows).map((r) => <tr key={r.key}><td>{r.label}</td><td className="num">{lakh(r.amount)}</td><td className="num dim">{r.lines}</td></tr>), lever.rows);
}
