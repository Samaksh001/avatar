import React, { useEffect, useMemo, useState } from 'react';
import { call, post, inr, pc, num, dmy, type Row } from './api';
import { Card, Btn, Seg, Spinner, firmName, useDraft, DraftNote, useOneFirm, type Firm3 } from './look';
import { exportGridXlsx } from '../../utils/gridXlsx';
import { purchaseSheets, sheetMonth } from './purchaseSheet';
import { PURCHASE_STATUS, changeFill, fillBody, rupees, sameBiltyBills, startFill, type PurchaseFill, type PurchaseHints } from '../../app/purchaseFreight';

export function PurchaseForm({ row, rows, hints, onSaved, onCancel }: { row: Row; rows: Row[]; hints?: PurchaseHints | null; onSaved: () => void; onCancel: () => void }) {
  const others = useMemo(() => sameBiltyBills(row, rows), [row, rows]);
  const [draft, setDraft, dropDraft, draftState, discard] = useDraft<{ f: PurchaseFill; shared: string[] }>(`purchase|${row.firm}|${row.key}`,
    () => ({ f: startFill(row, hints), shared: others.filter((r) => r.sharedWith === row.key).map((r) => r.key) }), row.at || '');
  const f = draft.f;
  // A bill that has since been filled in by itself is no longer on this bilty.
  const shared = draft.shared.filter((k) => others.some((r) => r.key === k));
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const set = (p: Partial<PurchaseFill>) => setDraft((cur) => ({ ...cur, f: changeFill(cur.f, p, hints) }));
  const started = !!(row.transporter || row.payer || row.nag || row.lr);
  const worth = [row, ...others.filter((r) => shared.includes(r.key))].reduce((t, r) => t + (Number(r.value) || 0), 0);
  const save = async (clear = false) => {
    setBusy(true); setMsg('');
    const body = clear ? { receivedDate: '', purNo: '', transporter: '', lr: '', vehicle: '', nag: '', payer: '', freight: '', note: '', shared: [] } : fillBody(f, shared);
    try { await post('/transport-expenses/save', { kind: 'purchase', key: row.key, firm: row.firm, baseAt: row.at || '', ...body }); dropDraft(); onSaved(); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  };
  const field = (k: keyof PurchaseFill, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label style={{ display: 'grid', gap: 4, fontSize: 'var(--t-sm)' }}><span className="dim">{label}</span>
      <input className="pb-input" value={f[k]} onChange={(e) => set({ [k]: e.target.value })} {...props} /></label>
  );
  const listId = `pur-tr-${row.key}`;
  return (
    <div style={{ display: 'grid', gap: 12, padding: '6px 2px' }} onClick={(e) => e.stopPropagation()}>
      <DraftNote state={draftState} onDiscard={discard} />
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
        {field('receivedDate', 'Date goods came', { type: 'date' })}
        {field('purNo', 'Pur. No.')}
        {field('nag', 'Nag', { inputMode: 'numeric' })}
        {field('lr', 'GR No')}
        {field('transporter', 'Transporter', { list: listId })}
        <datalist id={listId}>{(hints?.transporters || []).map((n) => <option key={n} value={n} />)}</datalist>
        {f.payer !== 'party' && field('freight', 'Freight ₹ on the bilty', { inputMode: 'decimal' })}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>Status</span>
        <Seg<string> value={f.payer} onChange={(v) => set({ payer: v })} options={PURCHASE_STATUS} />
        {f.payer === 'we' && <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>{rupees(f.freight) > 0 ? (worth > 0 ? `${pc((rupees(f.freight) / worth) * 100)} of the bill` : '') : 'Type the freight from the bilty; until then this bill stays in Waiting.'}</span>}
      </div>
      {others.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>Other bills of {row.party} on the same bilty (nag and freight are counted once)</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxHeight: 150, overflowY: 'auto' }}>
            {others.slice(0, 40).map((r) => (
              <label key={r.key} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 'var(--t-sm)' }}>
                <input type="checkbox" checked={shared.includes(r.key)} onChange={(e) => { const on = e.target.checked; setDraft((cur) => ({ ...cur, shared: on ? [...cur.shared, r.key] : cur.shared.filter((k) => k !== r.key) })); }} />
                {r.ref || r.no} · {dmy(r.date)}{r.value != null ? ` · ${inr(r.value)}` : ''}
              </label>
            ))}
          </div>
        </div>
      )}
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'minmax(120px, 200px) minmax(0, 1fr)' }}>{field('vehicle', 'Vehicle no')}{field('note', 'Note')}</div>
      {msg && <div style={{ color: 'var(--bad)', fontSize: 'var(--t-sm)' }}>{msg}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Btn tone="primary" onClick={() => save(false)} disabled={busy || !(f.transporter.trim() || f.nag || f.lr.trim() || f.freight || f.payer)}>{busy ? 'Saving…' : 'Save'}</Btn>
        {started && <Btn tone="ghost" onClick={() => save(true)} disabled={busy}>Clear (back to waiting)</Btn>}
        <Btn tone="ghost" onClick={() => { dropDraft(); onCancel(); }} disabled={busy}>Cancel</Btn>
      </div>
    </div>
  );
}

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };
const step = (m: string, n: number) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(4, 6)) - 1 + n, 1); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };

export function PurchaseRegister({ company, onSaved }: { company: Firm3; onSaved: () => void }) {
  const [co, setCo, firms] = useOneFirm(company);
  const [month, setMonth] = useState(thisMonth);
  const [show, setShow] = useState<'all' | 'waiting'>('all');
  const [find, setFind] = useState('');
  const [d, setD] = useState<Row | null>(null); const [err, setErr] = useState(''); const [tick, setTick] = useState(0); const [open, setOpen] = useState('');
  useEffect(() => {
    if (!co) return undefined;
    let live = true; setErr('');
    call(`/transport-expenses/purchase-register?company=${encodeURIComponent(co)}&month=${month}`).then((r) => { if (live) setD(r); }).catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [co, month, tick]);
  const ready = d && d.month === month && d.company === co ? d : null;
  const all: Row[] = ready?.rows || [];
  const q = find.trim().toLowerCase();
  const rows = all.filter((r) => (show === 'waiting' ? r.waiting : !r.older) && (!q || [r.party, r.ref, r.no, r.transporter, r.lr, r.purNo].some((x) => String(x || '').toLowerCase().includes(q))));
  const t: Row = ready?.totals || {};
  const tap = (r: Row) => { const main = r.sharedWith && all.some((x) => x.key === r.sharedWith) ? r.sharedWith : r.key; setOpen(open === main ? '' : main); };
  const next = step(month, 1);
  return (
    <Card title={`Purchase freight sheet · ${sheetMonth(month)}`}
      sub={ready ? `${num(t.bills)} bills · ${num(t.nag)} nag · ${inr(t.freight)} freight we pay. Bills come in from Tally by themselves once they are regular; tap one to fill it in.` : 'Bills come in from Tally by themselves once they are regular.'}
      right={<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {firms.length > 0 && <Seg<Firm3> value={co} onChange={setCo} options={firms} />}
        <Btn small onClick={() => setMonth(step(month, -1))}>‹ {sheetMonth(step(month, -1))}</Btn>
        <Btn small onClick={() => setMonth(next)} disabled={next > thisMonth()}>{sheetMonth(next)} ›</Btn>
        <Seg<'all' | 'waiting'> value={show} onChange={setShow} options={[{ key: 'all', label: 'This month' }, { key: 'waiting', label: `Waiting ${t.pending || 0}` }]} />
        <input className="pb-input pb-search" style={{ width: 'min(200px, 100%)' }} placeholder="Find supplier, bill, GR" value={find} onChange={(e) => setFind(e.target.value)} />
        <Btn small tone="primary" onClick={() => ready && exportGridXlsx(`Purchase freight sheet ${sheetMonth(month)} ${firmName(co)}`, purchaseSheets(ready))} disabled={!ready || !t.bills}>Download month's Excel</Btn>
      </div>}>
      {err ? <div style={{ color: 'var(--bad)' }}>{err}</div> : !ready ? <Spinner label="Reading the bills…" /> : rows.length === 0 ? (
        <div className="dim" style={{ padding: '10px 2px' }}>{show === 'waiting' ? 'Nothing is waiting.' : q ? 'No bill matches.' : 'No purchase bills in this month yet.'}</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr><th>Date</th><th>Particulars</th><th>Vch No.</th><th className="num">Amount</th><th className="num">Pur. No.</th><th className="num">S.No</th><th className="num">Nag</th><th>GR No</th><th>Transporter</th><th className="num">Freight</th><th>Status</th><th className="num">%</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <React.Fragment key={r.firm + r.key}>
                  <tr onClick={() => tap(r)} style={{ cursor: 'pointer' }} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') tap(r); }}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dmy(r.day)}</td><td>{r.party}</td><td>{r.ref || r.no}</td><td className="num">{r.value == null ? '—' : inr(r.value)}</td>
                    <td className="num">{r.purNo}</td><td className="num">{r.sNo ?? ''}</td><td className="num">{r.sharedWith ? '' : r.nag || ''}</td>
                    <td>{r.sharedWith ? <span className="dim">same bilty</span> : r.lr}</td><td>{r.transporter}</td><td className="num">{r.freight ? inr(r.freight) : ''}</td>
                    <td>{r.waiting ? <span style={{ color: 'var(--warn)', fontWeight: 600 }}>{r.payer === 'we' ? 'Freight to type' : 'Fill in'}</span> : r.statusLabel}</td><td className="num">{r.pct == null ? '' : pc(r.pct)}</td>
                  </tr>
                  {open === r.key && (
                    <tr><td colSpan={12} style={{ background: 'var(--surface-2, transparent)' }}>
                      <PurchaseForm row={r} rows={all} hints={ready.hints} onCancel={() => setOpen('')} onSaved={() => { setOpen(''); setTick((x) => x + 1); onSaved(); }} />
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
