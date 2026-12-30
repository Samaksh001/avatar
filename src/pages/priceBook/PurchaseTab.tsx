import React, { useEffect, useMemo, useState } from 'react';
import { get, post } from './api';
import { Btn, Dialog, Empty, Seg, Spinner, toast } from './ui';
import type { PbBook } from './model';
import { FirmSeg } from '../expenses/look';
import { useTopBarFirm3 } from '../expenses/topBar';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';

type Status = 'dearer' | 'cheaper' | 'match';
interface Line { firm: string; date: string; voucherNo: string; supplier: string; item: string; product: string; sheet: string; qty: number; paidRate: number; bookRate: number; status: Status; diffPct: number; gap: number; paid: number; productId?: number; pack?: number; bookCost?: number | null }
interface Check {
  period: { from: string; to: string }; tolerancePct: number; books?: string[]; loading?: string[];
  total: { lines: number; paid: number; book: number; dearer: number; cheaper: number; match: number; overpaid: number; saved: number; notInBookValue: number; ownLines: number; customerLines: number };
  lines: Line[]; notInBook: { name: string; group: string; value: number; lines: number }[];
  unitIssues: Omit<Line, 'status' | 'diffPct' | 'gap' | 'paid'>[];
}
type Period = 'month' | 'last' | 'q' | 'fy';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function range(p: Period) {
  const now = new Date();
  if (p === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
  if (p === 'last') return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
  if (p === 'q') return { from: iso(new Date(now.getTime() - 90 * 864e5)), to: iso(now) };
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { from: `${y}-04-01`, to: iso(now) };
}
const rs = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
const rate = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const day = (ymd: string) => new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const TONE: Record<Status, { fg: string; bg: string; line: string; word: string }> = {
  dearer: { fg: 'var(--bad)', bg: 'var(--bad-bg)', line: 'var(--bad)', word: 'Paid more' },
  cheaper: { fg: 'var(--ok)', bg: 'var(--ok-bg)', line: 'var(--ok)', word: 'Paid less' },
  match: { fg: 'var(--text-3)', bg: 'var(--surface-2)', line: 'var(--border)', word: 'Matches' },
};

export default function PurchaseTab({ onLinks, book, onBookChanged }: { onLinks: () => void; book?: PbBook; onBookChanged?: () => void }) {
  const [period, setPeriod] = useState<Period>('q');
  const [firm, setFirm] = useTopBarFirm3();
  const [show, setShow] = useState<'all' | Status>('dearer');
  const [q, setQ] = useState('');
  const [data, setData] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(80);
  const [useCost, setUseCost] = useState<Line | null>(null);
  const [tick, setTick] = useState(0);
  const r = range(period);

  useEffect(() => {
    let live = true; setBusy(true);
    get<Check>(`/purchase-check?from=${r.from}&to=${r.to}&firm=${encodeURIComponent(firm)}`)
      .then((d) => { if (live) setData(d); }).catch((e) => toast((e as Error).message, 'bad')).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [r.from, r.to, firm, tick]);
  const changed = () => { onBookChanged?.(); setTick((n) => n + 1); };

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.lines || []).filter((l) => (show === 'all' || l.status === show) && (!t || `${l.item} ${l.product} ${l.supplier} ${l.voucherNo}`.toLowerCase().includes(t)));
  }, [data, show, q]);
  useEffect(() => setMore(80), [show, q, data]);
  const t = data?.total;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <Seg<Period> value={period} onChange={setPeriod} options={[{ key: 'month', label: 'This month' }, { key: 'last', label: 'Last month' }, { key: 'q', label: 'Last 90 days' }, { key: 'fy', label: 'This year' }]} />
        <FirmSeg value={firm} onChange={setFirm} />
        {busy && <span style={{ color: 'var(--text-3)', fontSize: 'var(--t-tiny)' }}>Checking bills…</span>}
      </div>

      {!data ? <Spinner label="Checking purchase bills against your price book…" /> : (
        <>
          { }
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {(['dearer', 'cheaper', 'match'] as Status[]).map((s) => {
              const on = show === s;
              const money = s === 'dearer' ? t!.overpaid : s === 'cheaper' ? t!.saved : null;
              return (
                <button key={s} type="button" onClick={() => setShow(on ? 'all' : s)} className="pb-card"
                  style={{ textAlign: 'left', padding: '16px 18px', borderLeft: `4px solid ${TONE[s].line}`, background: on ? TONE[s].bg : undefined, cursor: 'pointer', outlineOffset: 2 }}>
                  <div style={{ fontSize: 'var(--t-tiny)', color: TONE[s].fg, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase' }}>{TONE[s].word}</div>
                  <div style={{ fontFamily: 'var(--f-display)', fontSize: 30, fontWeight: 700, color: s === 'match' ? 'var(--text)' : TONE[s].fg, fontVariantNumeric: 'tabular-nums', lineHeight: 1.15 }}>
                    {money != null ? rs(money) : t![s].toLocaleString('en-IN')}
                  </div>
                  <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>
                    {money != null ? `${t![s].toLocaleString('en-IN')} items ${s === "dearer" ? "above" : "below"} the book` : `items within ${data.tolerancePct}% of the book`}
                  </div>
                </button>
              );
            })}
          </div>
          {(data.loading || []).length > 0 && (
            <div className="pb-card" style={{ padding: '10px 14px', borderLeft: '4px solid var(--warn)', fontSize: 'var(--t-sm)' }}>
              Older books still loading: {data.loading!.join(', ')}. Their bills join in about a minute — press refresh then.
            </div>
          )}
          <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>
            {data.books?.length ? `Books read: ${data.books.join(' · ')}. ` : ''}{t!.lines.toLocaleString('en-IN')} items checked on their latest purchase bill against your Excel price book. Both sides are before GST: Tally's line amount ÷ quantity against your sheet's purchase price (in Tally's unit). Left out: bills between our own companies{t!.ownLines ? ` (${t!.ownLines.toLocaleString('en-IN')} lines)` : ''}, and goods customers sent back{t!.customerLines ? ` (${t!.customerLines.toLocaleString('en-IN')} lines)` : ''}.
          </div>

          <div className="pb-card">
            <div className="pb-card-h">
              <div>
                <h3>{show === 'all' ? 'Every checked line' : TONE[show].word}</h3>
                <p>{show === 'dearer' ? 'Biggest overpayment first' : show === 'cheaper' ? 'Biggest saving first' : 'Biggest gap first'}</p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Seg value={show} onChange={setShow} options={[{ key: 'all', label: 'All' }, { key: 'dearer', label: 'Paid more' }, { key: 'cheaper', label: 'Paid less' }, { key: 'match', label: 'Matches' }]} />
                <Btn small onClick={() => exportAll(data, r)}>Export to Excel</Btn>
                <input className="pb-input" placeholder="Item, supplier or bill no." value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
              </div>
            </div>
            {!rows.length ? <Empty title="Nothing here" sub={q ? 'No line matches that search.' : 'No purchase line in this group for the period.'} /> : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--t-sm)' }}>
                  <thead>
                    <tr style={{ color: 'var(--text-3)', fontSize: 'var(--t-tiny)', textAlign: 'left' }}>
                      {['Item', 'Supplier · bill', 'Qty', 'Paid, without GST', 'Book, without GST', 'Difference', ''].map((h, i) => (
                        <th key={h} style={{ padding: '10px 14px', fontWeight: 600, textAlign: i >= 2 ? 'right' : 'left', borderBottom: '1px solid var(--border-soft)' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, more).map((l, i) => (
                      <tr key={`${l.voucherNo}-${l.item}-${i}`} style={{ borderBottom: '1px solid var(--border-soft)', boxShadow: `inset 3px 0 0 ${TONE[l.status].line}` }}>
                        <td style={{ padding: '10px 14px', maxWidth: 360 }}>
                          <div style={{ fontWeight: 600, color: 'var(--text)' }}>{l.item}</div>
                          <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Book: {l.product} · {l.sheet}</div>
                        </td>
                        <td style={{ padding: '10px 14px' }}>
                          <div>{l.supplier}</div>
                          <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{[l.firm, l.voucherNo || 'no bill no.', day(l.date)].join(' · ')}</div>
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{l.qty.toLocaleString('en-IN')}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{rate(l.paidRate)}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--text-3)' }}>{rate(l.bookRate)}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 999, background: TONE[l.status].bg, color: TONE[l.status].fg, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                            {l.diffPct > 0 ? '+' : ''}{l.diffPct.toFixed(1)}%
                          </span>
                          {l.status !== 'match' && <div style={{ fontSize: 'var(--t-tiny)', color: TONE[l.status].fg, marginTop: 3 }}>{l.gap > 0 ? `${rs(l.gap)} more` : `${rs(l.gap)} less`}</div>}
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                          {l.status !== 'match' && l.productId && l.pack ? (
                            <Btn small title="Set the book's purchase price to this bill's rate" onClick={() => setUseCost(l)}>Use this as cost</Btn>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > more && <div style={{ padding: 12, textAlign: 'center' }}><button className="pb-btn" onClick={() => setMore((n) => n + 200)}>Show more ({(rows.length - more).toLocaleString('en-IN')} left)</button></div>}
              </div>
            )}
          </div>

          {(data.unitIssues.length > 0 || data.notInBook.length > 0) && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
              {data.unitIssues.length > 0 && (
                <details className="pb-card" style={{ padding: '12px 16px' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Units differ · {data.unitIssues.length} lines <span style={{ fontWeight: 400, color: 'var(--text-3)' }}>(set the pack size on <a onClick={onLinks} style={{ cursor: 'pointer', color: 'var(--accent-text)' }}>Tally links</a>)</span></summary>
                  {data.unitIssues.slice(0, 40).map((u, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '6px 0', borderTop: '1px solid var(--border-soft)', fontSize: 'var(--t-sm)' }}>
                      <span style={{ minWidth: 0 }}>{u.item}</span><span style={{ color: 'var(--text-3)', whiteSpace: 'nowrap' }}>paid {rate(u.paidRate)} · book {rate(u.bookRate)}</span>
                    </div>
                  ))}
                </details>
              )}
              {data.notInBook.length > 0 && (
                <details className="pb-card" style={{ padding: '12px 16px' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Not in your price book · {rs(t!.notInBookValue)} <span style={{ fontWeight: 400, color: 'var(--text-3)' }}>({data.notInBook.length} items, not checked)</span></summary>
                  {data.notInBook.slice(0, 40).map((n) => (
                    <div key={n.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '6px 0', borderTop: '1px solid var(--border-soft)', fontSize: 'var(--t-sm)' }}>
                      <span style={{ minWidth: 0 }}>{n.name}</span><span style={{ color: 'var(--text-3)', whiteSpace: 'nowrap' }}>{rs(n.value)}</span>
                    </div>
                  ))}
                </details>
              )}
            </div>
          )}
        </>
      )}
      {useCost && <UseAsCost line={useCost} book={book} onClose={() => setUseCost(null)} onDone={() => { setUseCost(null); changed(); }} />}
    </div>
  );
}

function UseAsCost({ line, book, onClose, onDone }: { line: Line; book?: PbBook; onClose: () => void; onDone: () => void }) {
  const [saving, setSaving] = useState(false);
  const p = book?.products.find((x) => x.id === line.productId);
  const pack = line.pack || 1;
  const next = Math.round((line.paidRate / pack) * 100) / 100;
  const old = p ? p.cost : line.bookCost ?? null;
  const moving = useMemo(() => {
    const lists = book?.lists || [];
    const ids = new Set(lists.filter((l) => l.base === 'cost').map((l) => l.id));
    for (let i = 0; i < 8; i++) for (const l of lists) if (l.base === 'list' && l.base_list_id && ids.has(l.base_list_id)) ids.add(l.id);
    return lists.filter((l) => ids.has(l.id)).map((l) => l.name);
  }, [book]);
  const save = async () => {
    setSaving(true);
    try {
      const res = await post<{ ok: boolean; batch: string | null; errors: { error: string }[] }>('/edits', {
        label: `Cost from purchase bill: ${line.product}`,
        edits: [{ productId: line.productId, field: 'cost', value: next }],
      });
      if (res.errors?.length) { toast(`Not saved: ${res.errors[0].error}`, 'bad'); setSaving(false); return; }
      const batch = res.batch;
      toast(`Purchase price of ${line.product} is now ${rate(next)}.`, 'ok', batch ? { label: 'Undo', run: () => { void post('/undo', { batch }).then(onDone).catch((e) => toast((e as Error).message, 'bad')); } } : undefined);
      onDone();
    } catch (e) { toast(`Not saved: ${(e as Error).message}`, 'bad'); setSaving(false); }
  };
  return (
    <Dialog title="Use this bill's rate as cost?" onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" disabled={saving || next === old} onClick={() => void save()}>{saving ? 'Saving…' : `Set cost to ${rate(next)}`}</Btn></>}>
      <div style={{ display: 'grid', gap: 10, fontSize: 'var(--t-sm)' }}>
        <div><b>{line.product}</b> <span style={{ color: 'var(--text-3)' }}>· {line.sheet}</span></div>
        <div style={{ fontFamily: 'var(--f-display)', fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
          {old != null && old > 0 ? rate(old) : 'No purchase price'} <span style={{ color: 'var(--text-3)' }}>→</span> {rate(next)}
        </div>
        <div style={{ color: 'var(--text-3)' }}>
          From {line.supplier}{line.voucherNo ? `, bill ${line.voucherNo}` : ''}, {day(line.date)}: paid {rate(line.paidRate)} per Tally unit{pack !== 1 ? `, which is ${pack.toLocaleString('en-IN')} book units` : ''}. Before GST.
        </div>
        <div style={{ color: 'var(--text-3)' }}>
          Landing cost and total cost stay as they are.{moving.length ? ` These lists are priced off the purchase cost and will move: ${moving.join(', ')}.` : ''} You can undo it from the message after saving, or under History.
        </div>
        {next === old && <div style={{ color: 'var(--text-3)' }}>The book already has this price.</div>}
      </div>
    </Dialog>
  );
}

const ddmmyyyy = (d: string) => `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}`;
function exportAll(d: Check, r: { from: string; to: string }) {
  const cols = [
    { key: 'item', header: 'Tally item' }, { key: 'product', header: 'Price book product' }, { key: 'sheet', header: 'Sheet' },
    { key: 'supplier', header: 'Supplier' }, { key: 'firm', header: 'Firm' }, { key: 'voucherNo', header: 'Bill no.' }, { key: 'dateText', header: 'Bill date' },
    { key: 'qty', header: 'Qty' }, { key: 'paidRate', header: 'Paid rate without GST' }, { key: 'bookRate', header: 'Book purchase rate without GST' },
    { key: 'diffPct', header: 'Difference %' }, { key: 'gap', header: 'Difference Rs on this bill' }, { key: 'paid', header: 'Bill line amount without GST' },
  ];
  const rows = (s: Status) => d.lines.filter((l) => l.status === s).map((l) => ({ ...l, dateText: ddmmyyyy(l.date) }));
  exportMultiSheetXlsx(`Purchase check ${r.from} to ${r.to}.xlsx`, [
    { name: 'Paid more', columns: cols, rows: rows('dearer') },
    { name: 'Paid less', columns: cols, rows: rows('cheaper') },
    { name: 'Matches', columns: cols, rows: rows('match') },
    { name: 'Units differ', columns: cols.filter((c) => !['diffPct', 'gap', 'paid'].includes(c.key)), rows: d.unitIssues.map((l) => ({ ...l, dateText: ddmmyyyy(l.date) })) },
    { name: 'Not in price book', columns: [{ key: 'name', header: 'Tally item' }, { key: 'group', header: 'Group' }, { key: 'lines', header: 'Bill lines' }, { key: 'value', header: 'Purchased Rs (before GST)' }], rows: d.notInBook },
  ]);
}
