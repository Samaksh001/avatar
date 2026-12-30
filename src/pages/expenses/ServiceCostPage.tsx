import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFirm } from '../../app/firmScope';
import { useCompany, ownBrand, ownOr } from '../../app/company';
import { call, post, inr, pc, num, dmy, toYmd, type Row } from './api';
import { Drawer } from '../priceBook/ui';
import { PriceTab, SoldTab } from './ProductPrices';
import { downloadServiceCostExcel, downloadDetailExcel } from './serviceCostExcel';
import { Hero, Fact, PeriodBar, usePeriod, Card, Headline, LoadingBooks, Note, Foot, Bar, useMore, MonthBars, Btn, Empty, Spinner, Pill, lakh, day, monthShort, firm3Of, firmName, type Firm3, type Tone } from './look';


type Tab = 'answer' | 'price' | 'sold' | 'items' | 'who' | 'centres' | 'back' | 'tally';
const TABS: Tab[] = ['answer', 'price', 'sold', 'items', 'who', 'centres', 'back', 'tally'];
const grid2: React.CSSProperties = { display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' };

const rateTone = (r: number | null | undefined, bar: number): Tone | undefined => (r == null || !bar ? undefined : r >= bar * 2 ? 'bad' : r >= bar * 1.4 ? 'warn' : undefined);
const toneVar = (t?: Tone) => (t === 'bad' ? 'var(--bad)' : t === 'warn' ? 'var(--warn)' : undefined);
function Rate({ r, bar }: { r: Row; bar: number }) {
  if (r.older) return <span className="dim" style={{ fontSize: 'var(--t-tiny)' }} title="More came back than were sold in these dates and the year before: sold earlier or billed under another name">sold earlier</span>;
  if (r.replPer100 == null) return <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>few sold</span>;
  return <b style={{ color: toneVar(rateTone(r.replPer100, bar)) }}>{r.replPer100}</b>;
}

function Tree({ rows, bar, onItem, depth = 0, maxCost }: { rows: Row[]; bar: number; onItem: (item: string) => void; depth?: number; maxCost: number }) {
  const [open, setOpen] = useState<string | null>(null);
  return (<>{rows.map((r) => (
    <React.Fragment key={r.where != null ? `${r.where}|${r.key}` : r.key}>
      <tr style={{ cursor: 'pointer', background: depth ? 'var(--surface-2)' : undefined }} onClick={() => (r.children ? setOpen(open === r.key ? null : r.key) : onItem(r.key))}>
        <td style={{ paddingLeft: 12 + depth * 16 }}>
          <span className="dim">{r.children ? (open === r.key ? '▾ ' : '▸ ') : '› '}</span><span style={{ fontWeight: depth ? 500 : 700 }}>{r.key}</span>{r.where && <div className="dim" style={{ fontSize: 'var(--t-tiny)', paddingLeft: 14 }}>{r.where}</div>}
          {r.salesFell && <> <Pill tone="mute" title="Sells far less than last year: most pieces coming back were sold last year">sales fell</Pill></>}
        </td>
        <td className="num">{num(r.soldQ)}</td><td className="num">{num(r.replQ)}</td><td className="num"><Rate r={r} bar={bar} /></td>
        <td className="num">{lakh(r.cost)}</td><td style={{ width: 110 }}><Bar pct={(r.cost / maxCost) * 100} tone={rateTone(r.replPer100, bar)} /></td>
      </tr>
      {open === r.key && r.children && <Tree rows={r.children.flatMap((x: Row) => (x.key === '—' && x.children ? x.children : [x]))} bar={bar} onItem={onItem} depth={depth + 1} maxCost={maxCost} />}
    </React.Fragment>
  ))}</>);
}

type What = { item?: string; shop?: string; label: string };
const small: React.CSSProperties = { fontSize: 'var(--t-tiny)' };

const ASK_NOTE = 'Office: please close this job in the service app, or write what is holding it up.';
function AskCentre({ centre, from, to, company, onClose }: { centre: string; from: string; to: string; company: Firm3; onClose: () => void }) {
  const [jobs, setJobs] = useState<Row[] | null>(null); const [err, setErr] = useState('');
  const [note, setNote] = useState(ASK_NOTE); const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Row | null>(null); const [copied, setCopied] = useState(false);
  useEffect(() => {
    call(`/service-cost/lists?from=${toYmd(from)}&to=${toYmd(to)}&company=${encodeURIComponent(company)}`)
      .then((r) => setJobs((r.jobs || []).filter((j: Row) => j.kind === 'Repair' && j.outcome === 'Pending' && (j.centre || '(no centre)') === centre)))
      .catch((e) => setErr(e.message));
  }, [centre, from, to, company]);
  const refs = (jobs || []).filter((j) => j.ref).map((j) => j.ref);
  const noteAll = async () => {
    setBusy(true); setErr('');
    try { setDone(await post('/service-cost/ask-close', { refs, note })); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const copy = async () => {
    const text = [`${centre}: jobs still open (${day(from)} – ${day(to)})`, ...(jobs || []).map((j) => `${dmy(j.date)} · ${j.ref || 'no number'} · ${j.product || 'product not known'} · ${[j.customer || j.shop, j.town].filter(Boolean).join(', ')}`)].join('\n');
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setErr('Copy did not work in this browser. Select the list and copy it.'); }
  };
  return (
    <Drawer title={`Ask ${centre} to close its open jobs`} sub={`${day(from)} – ${day(to)} · ${firmName(company)}`} onClose={onClose} width={640}
      footer={jobs && jobs.length > 0 ? <>
        <Btn onClick={() => void copy()}>{copied ? 'Copied ✓' : 'Copy the list'}</Btn>
        {!done && refs.length > 0 && <Btn tone="primary" disabled={busy || !note.trim()} onClick={() => void noteAll()}>{busy ? 'Saving…' : `Put this note on ${num(refs.length)} job${refs.length === 1 ? '' : 's'}`}</Btn>}
      </> : undefined}>
      {err && <div style={{ color: 'var(--bad)', marginBottom: 10 }}>{err}</div>}
      {!jobs ? (err ? null : <Spinner label="Finding the open jobs…" />) : jobs.length === 0 ? <Empty title="No open repair job at this centre in these dates" /> : (<>
        <p className="dim" style={{ ...small, marginTop: 0 }}>
          The note goes on each job in the service app. The centre sees it as the job's latest note. Nothing is sent by WhatsApp, SMS or call, and the job itself does not change.
        </p>
        {!done && (
          <label style={{ display: 'grid', gap: 4, marginBottom: 12 }}>
            <span style={small}>Note</span>
            <textarea className="pb-input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
          </label>
        )}
        {done && (
          <div className="pb-card" style={{ padding: '10px 14px', marginBottom: 12, borderLeft: '4px solid var(--ok)', ...small }}>
            <b>Noted on {num(done.noted)} job{done.noted === 1 ? '' : 's'}.</b>
            {done.already > 0 && <> {num(done.already)} already had this note.</>}
            {done.closed > 0 && <> {num(done.closed)} are already closed in the service app.</>}
            {(done.notFound || []).length > 0 && <> {num(done.notFound.length)} are only in the Excel register, not the app: copy the list and send it to the centre yourself.</>}
          </div>
        )}
        <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Date</th><th>Job no.</th><th>Product</th><th>Customer · town</th><th>Status</th></tr></thead>
          <tbody>{jobs.map((j, i) => <tr key={`${j.ref}|${i}`}><td>{dmy(j.date)}</td><td>{j.ref || <span className="dim">none</span>}{j.source === 'sheet' && <div className="dim" style={small}>Excel register</div>}</td><td>{j.product || '—'}</td><td>{[j.customer || j.shop, j.town].filter(Boolean).join(' · ') || '—'}</td><td className="dim">{j.status || 'open'}</td></tr>)}</tbody>
        </table></div>
      </>)}
    </Drawer>
  );
}
function Detail({ what, from, to, company, onClose }: { what: What; from: string; to: string; company: Firm3; onClose: () => void }) {
  const [trail, setTrail] = useState<What[]>([what]);
  useEffect(() => { setTrail([what]); }, [what]);
  const cur = trail[trail.length - 1];
  const [d, setD] = useState<Row | null>(null); const [err, setErr] = useState('');
  const [q, setQ] = useState(''); const [note, setNote] = useState<Row | null>(null);
  useEffect(() => {
    setD(null); setErr(''); setNote(null);
    const p = cur.item ? `item=${encodeURIComponent(cur.item)}` : `shop=${encodeURIComponent(cur.shop || '')}`;
    call(`/service-cost/detail?${p}&from=${toYmd(from)}&to=${toYmd(to)}&company=${encodeURIComponent(company)}`).then(setD).catch((e) => setErr(e.message));
  }, [cur, from, to, company]);
  const open = (w: What) => { setTrail([...trail, w]); setQ(''); };
  const back = trail.length > 1 ? trail[trail.length - 2] : null;
  const months = (d?.months || []).map((m: Row) => ({ month: m.month, value: m.replQ }));
  const hit = (txt: string) => !q.trim() || q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => txt.toLowerCase().includes(w));
  const rows: Row[] = (d?.rows || []).filter((r: Row) => hit(`${r.key} ${r.town || ''} ${r.company}`));
  const notes: Row[] = (d?.notes || []).filter((n: Row) => hit(`${n.note} ${n.shop} ${n.town || ''} ${n.items.join(' ')} ${dmy(n.date)} ${n.company}`));
  const since = d?.since ? dmy(d.since) : null;
  const firmOther = (r: Row) => (r.otherAs || []).join(', ');
  return (
    <Drawer title={cur.label} sub={`${day(from)} – ${day(to)} · ${firmName(company)}${ownOr(` · ${ownBrand()} only`)}`} onClose={onClose} width={760}>
      {back && !note && <button className="dim" style={{ marginBottom: 12, textDecoration: 'underline dotted' }} onClick={() => { setTrail(trail.slice(0, -1)); setQ(''); }}>‹ Back to {back.label}</button>}
      {note ? <NoteView n={note} onBack={() => setNote(null)} backLabel={cur.label} /> : err ? <Empty title="The notes did not open" sub={err} /> : !d ? <Spinner label="Reading the notes…" /> : (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input className="pb-input pb-search" style={{ flex: 1, minWidth: 0 }} autoFocus placeholder={cur.item ? 'Find a shop, town or note number' : 'Find an item or note number'} value={q} onChange={(e) => setQ(e.target.value)} />
            <Btn small onClick={() => downloadDetailExcel({ ...d, rows, notes }, cur.label, !!cur.item, toYmd(from), toYmd(to))} title="Download these shops and notes as Excel">Download Excel</Btn>
          </div>
          {d.shopBills && (
            <Card pad title="This shop's bills in our books" sub={since ? `The books we hold start on ${since}.` : undefined}>
              <div style={{ display: 'grid', gap: 4 }}>
                <div>{d.shopBills.bills ? <>{num(d.shopBills.bills)} bills, {dmy(d.shopBills.first)} – {dmy(d.shopBills.last)}</> : <b style={{ color: 'var(--warn)' }}>No bill to this ledger in any book we hold</b>}</div>
                {(d.shopBills.others || []).map((o: Row) => <div key={`${o.company}|${o.party}`} className="dim" style={small}>Same name, other ledger: {o.party} · {o.company} · {num(o.bills)} bills{o.bills ? `, ${dmy(o.first)} – ${dmy(o.last)}` : ''}</div>)}
              </div>
            </Card>
          )}
          <Card title="Pieces back, month by month" sub="Hover a bar for the month's pieces.">
            <MonthBars months={months} fmt={(v) => `${num(v)} pieces`} height={90} tone="bad" />
          </Card>
          <Card title={cur.item ? `Shops it came back from (${rows.length})` : `Items that came back (${rows.length})`} sub={cur.item ? 'Tap a shop for everything it sent back and its bills.' : 'Tap an item for every shop it came back from.'}>
            {rows.length === 0 ? <Empty title="Nothing matches" /> : (
              <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr>
                <th style={{ minWidth: 230 }}>{cur.item ? 'Shop' : 'Item'}</th><th className="num">Bought in these dates</th><th className="num">Bought before</th><th className="num">Other ledger</th><th className="num">Back</th><th className="num">Cost to us</th>
              </tr></thead>
                <tbody>{rows.map((r: Row) => {
                  const never = d.since != null && !r.soldQ && !r.beforeQ && !r.otherQ;
                  return (
                    <tr key={`${r.company}|${r.key}`} style={{ cursor: 'pointer' }} onClick={() => open(cur.item ? { shop: `${r.company}|${r.party}`, label: r.key } : { item: r.key, label: r.key })}>
                      <td>
                        {r.key} ›{cur.item && <span className="dim"> · {r.town ? `${r.town} · ` : ''}{r.company}</span>}
                        <div className="dim" style={small}>
                          {r.lastBought ? <>last bought {dmy(r.lastBought.date)}{r.lastBought.company !== r.company || r.lastBought.party !== (r.party || cur.shop?.slice(cur.shop.indexOf('|') + 1)) ? ` as ${r.lastBought.party} · ${r.lastBought.company}` : ''}</> : never ? <b style={{ color: 'var(--warn)' }} title={`No bill of this item to this shop in any book we hold (they start ${since}). It came from another shop, was billed under another item, or was bought before ${since}.`}>never billed to this shop in our books</b> : null}
                          {r.groupQ > 0 && <> · bought {num(r.groupQ)} other {d.group ? d.group.replace(/\s*avatar\s*$/i, '').toLowerCase() : 'items of its group'}</>}
                        </div>
                      </td>
                      <td className="num">{num(r.soldQ)}</td>
                      <td className="num">{r.beforeQ != null ? num(r.beforeQ) : '—'}</td>
                      <td className="num" title={firmOther(r) || undefined}>{r.otherQ ? num(r.otherQ) : r.otherQ === 0 ? '0' : '—'}</td>
                      <td className="num"><b>{num(r.replQ)}</b></td><td className="num">{inr(r.cost)}</td>
                    </tr>
                  );
                })}</tbody></table></div>
            )}
            <p className="dim" style={{ ...small, margin: 0, padding: '8px 16px 12px' }}>
              Bought counts this item's sale bills to this shop{ownOr(` (${ownBrand()} lines)`)}. Bought before = bills before these dates, as far back as the books go{since ? ` (${since})` : ''}. Other ledger = the same shop name under another code or at the other firm (hover the figure for which). A shop can send back more than it bought here when it bought the pieces before the books start, under another item name, or through another shop.
            </p>
          </Card>
          <Card title={`Replacement notes (${notes.length}${(d.notes || []).length >= 300 ? '+' : ''})`} sub="Tap a note to open it as it is in Tally. The note's value is the shop's bill price; cost to us is what the piece cost us.">
            {notes.length === 0 ? <Empty title="No note matches" /> : (
              <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Date</th><th>Note</th><th>{cur.item ? 'Shop' : 'Items'}</th><th className="num">Pieces</th><th className="num">On the note</th><th className="num">Cost to us</th></tr></thead>
                <tbody>{notes.map((n: Row) => (
                  <tr key={`${n.book}|${n.vid}|${n.note}`} style={{ cursor: n.vid != null ? 'pointer' : undefined }} onClick={() => n.vid != null && setNote(n)}>
                    <td className="num" style={{ textAlign: 'left' }}>{dmy(n.date)}</td><td>{n.note} ›<span className="dim"> {n.company}</span></td>
                    <td>{cur.item ? <>{n.shop}{n.town && <span className="dim"> · {n.town}</span>}</> : n.items.join(', ')}</td>
                    <td className="num">{num(n.qty)}</td><td className="num">{inr(n.value)}</td><td className="num">{inr(n.cost)}</td>
                  </tr>
                ))}</tbody></table></div>
            )}
          </Card>
        </div>
      )}
    </Drawer>
  );
}

function NoteView({ n, onBack, backLabel }: { n: Row; onBack: () => void; backLabel: string }) {
  const [v, setV] = useState<Row | null>(null); const [err, setErr] = useState('');
  useEffect(() => {
    call(`/voucher/${encodeURIComponent(n.book)}/${encodeURIComponent(String(n.vid))}`).then((b) => (b?.voucher ? setV(b) : setErr(b?.error || 'Voucher not found'))).catch((e) => setErr(e.message));
  }, [n]);
  const items: Row[] = v?.items || [];
  const total = items.reduce((s, i) => s + Math.abs(Number(i.amount) || 0), 0);
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <button className="dim" style={{ justifySelf: 'start', textDecoration: 'underline dotted' }} onClick={onBack}>‹ Back to {backLabel}</button>
      {err ? <Empty title="The note did not open" sub={err} /> : !v ? <Spinner label="Opening the note…" /> : (<>
        <Card title={`${v.voucher.type} ${v.voucher.no}`} sub={`${dmy(String(v.voucher.date).replace(/-/g, ''))} · ${v.voucher.party} · ${n.company}`}>
          {v.voucher.narration && <p style={{ margin: 0, padding: '8px 16px' }}>{v.voucher.narration}</p>}
          <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
            <tbody>{items.map((i, k) => <tr key={k}><td>{i.name}{i.group && <div className="dim" style={small}>{i.group}</div>}</td><td className="num">{num(Math.abs(Number(i.qty) || 0))} {i.unit || ''}</td><td className="num">{inr(i.rate)}</td><td className="num">{inr(Math.abs(Number(i.amount) || 0))}</td></tr>)}
              <tr><td><b>Total</b></td><td /><td /><td className="num"><b>{inr(total)}</b></td></tr></tbody></table></div>
          <p className="dim" style={{ ...small, margin: 0, padding: '8px 16px 12px' }}>Read from the synced Tally books ({n.book}); every line on the note{ownOr(`, ${ownBrand()} or not`)}.</p>
        </Card>
      </>)}
    </div>
  );
}

function Target({ value, onSaved }: { value: number | null; onSaved: () => void }) {
  const [edit, setEdit] = useState(false); const [v, setV] = useState(value == null ? '' : String(value)); const [err, setErr] = useState('');
  if (!edit) return <button style={{ textDecoration: 'underline dotted', color: 'var(--accent-text)' }} onClick={() => setEdit(true)}>{value == null ? 'Set a target' : 'change'}</button>;
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      <input className="pb-input" style={{ width: 70 }} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="e.g. 2" />%
      <Btn small tone="primary" onClick={() => post('/service-cost/target', { target: v.trim() === '' ? null : Number(v) }).then(() => { setEdit(false); onSaved(); }).catch((e) => setErr(e.message))}>Save</Btn>
      <Btn small tone="ghost" onClick={() => setEdit(false)}>Cancel</Btn>
      {err && <span style={{ color: 'var(--bad)', fontSize: 'var(--t-tiny)' }}>{err}</span>}
    </span>
  );
}

function Tile({ word, value, line, tone = 'info', onClick }: { word: string; value: React.ReactNode; line: React.ReactNode; tone?: Tone; onClick?: () => void }) {
  const c = tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : tone === 'ok' ? 'var(--ok)' : tone === 'mute' ? 'var(--text-3)' : 'var(--accent)';
  return (
    <button className="pb-card" onClick={onClick} disabled={!onClick} style={{ textAlign: 'left', padding: '14px 16px', borderLeft: `4px solid ${c}`, cursor: onClick ? 'pointer' : 'default' }}>
      <div style={{ fontSize: 'var(--t-tiny)', color: c, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase' }}>{word}</div>
      <div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>{value}</div>
      <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{line}</div>
    </button>
  );
}

export default function ServiceCostPage() {
  const topFirm = useFirm();
  const fee = useCompany((s) => s.profile.service);
  const p = usePeriod('fy');
  const [company, setCompany] = useState<Firm3>(() => firm3Of(topFirm));
  useEffect(() => { setCompany(firm3Of(topFirm)); }, [topFirm]);
  const [tab, setTab] = useState<Tab>(() => { try { const t = new URLSearchParams(window.location.search).get('tab') as Tab; return TABS.includes(t) ? t : 'answer'; } catch { return 'answer'; } });
  const [d, setD] = useState<Row | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [tick, setTick] = useState(0);
  const [detail, setDetail] = useState<{ item?: string; shop?: string; label: string } | null>(null);
  const [askFor, setAskFor] = useState<string | null>(null);
  const [showNums, setShowNums] = useState(false);
  const [find, setFind] = useState(''); const [findItem, setFindItem] = useState('');
  const [xl, setXl] = useState<'' | 'busy' | string>('');
  const download = async () => {
    if (!d) return;
    setXl('busy');
    try { await downloadServiceCostExcel(d, company, firmName(company)); setXl(''); } catch (e: any) { setXl(`The Excel did not save: ${e.message}`); }
  };
  useEffect(() => {
    if (!p.from || !p.to) return;
    setBusy(true); setErr('');
    call(`/service-cost?from=${toYmd(p.from)}&to=${toYmd(p.to)}&company=${encodeURIComponent(company)}`).then(setD).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  }, [p.from, p.to, company, tick]);

  const a = d?.answer;
  const bar = d?.products?.total?.replPer100 ?? d?.total?.replPer100 ?? 0;
  const before = Number(d?.period?.before ?? 12);
  const act: Row[] = d?.act || [];
  const target = a?.target ?? null;
  const tone: Tone = a?.pct == null ? 'mute' : target != null ? (a.pct > target ? 'bad' : a.pct > target * 0.85 ? 'warn' : 'ok') : a.last?.pct != null && a.pct > a.last.pct ? 'warn' : 'ok';
  const runTotal = (d?.running?.items || []).filter((x: Row) => !x.check).reduce((s: number, x: Row) => s + x.amount, 0);
  const centrePaid: Row | undefined = (d?.running?.items || []).find((x: Row) => x.check);
  const fees = (d?.service?.feeRates || []).slice(0, 2).sort((x: Row, y: Row) => x.fee - y.fee).map((f: Row) => `₹${f.fee}`).join(' / ');
  const inst: Row = d?.installation || {};
  const maxCost = Math.max(1, ...(d?.groups || []).map((g: Row) => g.cost || 0));

  const months = useMemo(() => {
    if (!d?.trend) return [];
    const out = d.trend.map((m: Row) => ({ month: m.month, value: m.cost, last: m.last?.cost ?? null, partial: !!m.part, tone: (m.last?.pct != null && m.pct > m.last.pct * 1.15 ? 'warn' : undefined) as Tone | undefined }));
    const f = a?.forecast;
    if (f && out.length) {
      const fromIso = p.from; const toIso = p.to;
      const done = (Date.parse(toIso) - Date.parse(fromIso)) / 864e5 + 1;
      const perDay = done > 0 ? a.value / done : 0;
      let m = out[out.length - 1].month;
      while (m < f.to.slice(0, 6)) {
        const y = Number(m.slice(0, 4)); const mo = Number(m.slice(4, 6));
        m = mo === 12 ? `${y + 1}01` : `${y}${String(mo + 1).padStart(2, '0')}`;
        const days = new Date(Number(m.slice(0, 4)), Number(m.slice(4, 6)), 0).getDate();
        const ly = d.trend.find((t: Row) => t.last && t.month.slice(4) === m.slice(4));
        out.push({ month: m, value: Math.round(perDay * days), last: ly?.last?.cost ?? null, partial: false, forecast: true, tone: undefined } as any);
      }
    }
    return out;
  }, [d, a, p.from, p.to]);

  const leaves: Row[] = useMemo(() => {
    const out: Row[] = [];
    const walk = (rs: Row[], path: string[]) => rs.forEach((r) => (r.children ? walk(r.children, r.key === '—' ? path : [...path, r.key]) : out.push({ ...r, where: path.join(' › ') })));
    walk(d?.groups || [], []);
    return out;
  }, [d]);
  const itemsFound: Row[] | null = useMemo(() => {
    const words = findItem.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? leaves.filter((r) => words.every((w) => `${r.key} ${r.where}`.toLowerCase().includes(w))).sort((a, b) => b.cost - a.cost).slice(0, 150) : null;
  }, [leaves, findItem]);
  const shopsAll: Row[] = useMemo(() => (d?.shops || []).filter((s: Row) => !find || `${s.shop} ${s.town} ${s.salesman}`.toLowerCase().includes(find.toLowerCase())), [d, find]);
  const shops = useMore(shopsAll, 50);

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'answer', label: 'The answer' },
    ...(d?.products ? [{ key: 'price' as Tab, label: 'Price rise per product' }, { key: 'sold' as Tab, label: 'Sold vs replaced' }] : []),
    { key: 'items', label: 'Groups & items' },
    { key: 'who', label: 'Shops, towns, salesmen' },
    { key: 'centres', label: 'Service centres' },
    ...((d?.recovered?.notes?.length ?? 0) > 0 ? [{ key: 'back' as Tab, label: 'Got back' }] : []),
    { key: 'tally', label: 'Tally check & how counted' },
  ];

  return (
    <div className="pb" style={{ display: 'grid', gap: 16 }}>
      <Hero<Tab>
        title="Service & Replacement Cost"
        sub={`What ${ownOr(ownBrand() + ' ')}faults cost you at your own cost: the pieces given back at what they cost you, less what suppliers took back, plus the centre's fee for each repair visit.`}
        facts={a ? (<>
          <Fact value={lakh(a.value)} label="faults cost, these dates" tone={tone} />
          <Fact value={pc(a.pct, 1)} label={`of ${lakh(a.sales)} ${ownOr(ownBrand() + ' ')}sales before returns`} tone={tone} />
          {a.forecast && <Fact value={lakh(a.forecast.value)} label="by 31 March at this pace" />}
          <Fact value={bar || '—'} label={before > 0 ? 'pieces back per 100 sold, with the months before' : 'pieces back per 100 sold'}
            title={before > 0 ? `Pieces back a month against pieces sold a month over these dates and the ${before} months before (the pieces still under warranty). The Sold vs replaced tab also shows these dates alone.` : 'Pieces back ÷ pieces sold in these dates × 100. The books have no earlier months to count.'} />
        </>) : undefined}
        tabs={tabs} tab={tab} onTab={setTab}
      />

      <PeriodBar p={p} firm={company} setFirm={setCompany} busy={busy}>
        <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{day(p.from)} – {day(p.to)}</span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {xl && xl !== 'busy' && <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--bad)' }}>{xl}</span>}
          <Btn small disabled={!d || busy || xl === 'busy'} onClick={download} title="Every tab of this page, plus every replacement note line and every repair and installation job behind the totals, for these dates and this firm">{xl === 'busy' ? 'Making the Excel…' : 'Download Excel'}</Btn>
        </span>
      </PeriodBar>

      {err && !d ? <Empty title="The figures did not open" sub={err} action={<Btn onClick={() => setTick((t) => t + 1)}>Try again</Btn>} />
        : !d || !a ? <Spinner label={`Reading ${ownOr(ownBrand() + "'s ")}replacement notes and repair visits…`} />
          : (<>
            <LoadingBooks loading={d.loading} />
            {d.brandItems === 0 && !d.answer?.sales && !d.loading?.length && ownOr('own') && <Note tone="warn">No item in Tally counts as {ownBrand()}, so sales here are zero. The owner can tick the stock groups of the brand in Company settings, Brand &amp; items.</Note>}

            {tab === 'answer' && (<>
              <Headline
                eyebrow={<>{ownOr(`${ownBrand()} fault cost`, 'Fault cost')} · {firmName(company)} · {day(p.from)} – {day(p.to)}</>}
                value={pc(a.pct, 1)} tone={tone}
                sentence={<>Out of every <b>₹100</b> of {ownOr(ownBrand() + ' ')}sales, faults cost you <b style={{ color: tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : 'var(--ok)' }}>₹{a.pct == null ? '—' : a.pct.toFixed(2)}</b> — {lakh(a.value)} in all.
                  {a.last?.sales > 0 && a.last.pct != null && <> Same dates last year: {pc(a.last.pct, 1)} ({lakh(a.last.value)}), so this year is <b style={{ color: a.pct > a.last.pct ? 'var(--bad)' : 'var(--ok)' }}>{a.pct > a.last.pct ? 'worse' : 'better'}</b>.</>}
                  {' '}{target != null ? <>Your target is {target}% <Target value={target} onSaved={() => setTick((t) => t + 1)} />.</> : <Target value={target} onSaved={() => setTick((t) => t + 1)} />}</>}
                facts={(<>
                  {a.forecast && <Fact value={lakh(a.forecast.value)} label={`by 31 March at this pace (on ${lakh(a.forecast.sales)} sales)`} tone={tone} />}
                  {a.last?.sales > 0 && <Fact value={lakh(a.last.value)} label="same dates last year" />}
                  {target != null && <Fact value={`${target}%`} label="your target" />}
                </>)}
              />

              <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))' }}>
                <Tile word="Replacements" value={lakh(a.parts.replacements)} line={<>{num(d.total.replQ)} pieces at your cost · {lakh(a.parts.billValue)} on the notes</>} tone="bad" onClick={() => setTab('items')} />
                <Tile word="Repair visits" value={lakh(d.service.fees)} line={<>{num(d.service.pieces ?? d.service.jobs)} pieces on {num(d.service.jobs)} jobs{fees ? ` · ${fees} a piece` : ''}{centrePaid ? ` · Tally paid ${lakh(centrePaid.amount)}` : ''}</>} tone="warn" onClick={() => setTab('centres')} />
                <Tile word="Freight & staff" value={runTotal ? lakh(runTotal) : '—'} line={runTotal ? 'replacement freight and staff in Tally' : 'none booked in Tally for these dates'} tone="info" onClick={() => setTab('tally')} />
                <Tile word="Got back" value={a.parts.recovered > 0 ? `− ${lakh(a.parts.recovered)}` : '—'} line={a.parts.recovered > 0 ? `${num(d.recovered.pieces)} pieces returned to suppliers` : 'no supplier debit notes in these dates'} tone="ok" onClick={(d.recovered?.notes?.length ?? 0) > 0 ? () => setTab('back') : undefined} />
                <Tile word="Installations · not in the cost" value={inst.fees > 0 ? lakh(inst.fees) : '—'} line={inst.jobs > 0 ? `${num(inst.units)} pieces on ${num(inst.jobs)} visits; a new piece fitted, not a fault` : 'no installations in these dates'} tone="mute" onClick={inst.jobs > 0 ? () => setTab('centres') : undefined} />
              </div>

              <Card title="Month by month" sub={`Fault cost each month; the grey mark is the same month last year.${a.forecast ? ' Striped months are the pace to 31 March.' : ''} Hover a bar for the figures.`}
                right={<Btn small tone="ghost" onClick={() => setShowNums(!showNums)}>{showNums ? 'Hide the numbers' : 'Show the numbers'}</Btn>}>
                <MonthBars months={months} fmt={lakh} />
                {showNums && (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Month</th><th className="num">{ownOr(`${ownBrand()} sales before returns`, 'Sales before returns')}</th><th className="num">Replacements</th><th className="num">Got back</th><th className="num">Visits</th><th className="num">Freight & staff</th><th className="num">Fault cost</th><th className="num">% of sales</th><th className="num">Last year</th></tr></thead>
                    <tbody>{d.trend.map((m: Row) => <tr key={m.month}><td>{monthShort(m.month)}{m.part ? <span className="dim"> (not over)</span> : null}</td><td className="num">{lakh(m.sales)}</td><td className="num">{lakh(m.repl)}</td><td className="num">{m.back ? <>−{lakh(m.back)}</> : '—'}</td><td className="num">{lakh(m.fees)}</td><td className="num">{lakh(m.running)}</td><td className="num"><b>{lakh(m.cost)}</b></td><td className="num" style={{ color: m.last?.pct != null && m.pct > m.last.pct ? 'var(--bad)' : undefined }}>{pc(m.pct, 1)}</td><td className="num dim">{lakh(m.last?.cost)} · {pc(m.last?.pct, 1)}</td></tr>)}</tbody></table></div>
                )}
              </Card>

              <Card title="Worth acting on" sub={`${ownOr(`${ownBrand()} items coming back far more than ${ownBrand()}'s own`, 'Items coming back far more than the usual')} ${bar || '—'} per 100, with enough sold to trust it, costliest first. Tap one for its notes and shops.`}>
                {act.length === 0 ? <Empty title="No item stands out in these dates" sub={`Every item with enough sales comes back near ${ownOr(`${ownBrand()}'s own`, 'the usual')} rate.`} /> : (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Item</th><th className="num">Back</th><th className="num">Sold</th><th className="num">per 100</th><th className="num">Its group</th><th className="num">Cost to you</th></tr></thead>
                    <tbody>{act.map((x) => (
                      <tr key={x.item} style={{ cursor: 'pointer' }} onClick={() => setDetail({ item: x.item, label: x.item })}>
                        <td><b>{x.item}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.path.join(' › ')}{x.salesFell ? ' · sales fell: most are last year\'s pieces' : ''}</div></td>
                        <td className="num">{num(x.replQ)}</td><td className="num">{num(x.soldQ)} <span className="dim">+{num(x.prevQ)} before</span></td>
                        <td className="num"><b style={{ color: toneVar(rateTone(x.replPer100, bar)) }}>{x.replPer100}</b></td><td className="num dim">{x.groupPer100 ?? '—'}</td><td className="num">{lakh(x.cost)}</td>
                      </tr>))}</tbody></table></div>
                )}
              </Card>
            </>)}

            {tab === 'price' && d.products && <PriceTab p={d.products} eyebrow={<>Price rise per product · {firmName(company)} · {day(p.from)} – {day(p.to)}</>} onItem={(item) => setDetail({ item, label: item })} />}

            {tab === 'sold' && d.products && <SoldTab p={d.products} trend={d.trend || []} bar={bar} before={before} eyebrow={<>Sold vs replaced · {firmName(company)} · {day(p.from)} – {day(p.to)}</>} onItem={(item) => setDetail({ item, label: item })} />}

            {tab === 'items' && (
              <Card title="By group and item" sub={`${lakh(a.parts.replacements)} at your cost. Tap a group to open it, an item for its notes. per 100 = pieces back per 100 sold (${ownOr(ownBrand() + ' ')}overall ${bar || '—'}).`} right={<input className="pb-input pb-search" style={{ width: 'min(240px, 100%)' }} placeholder="Find an item, code or group" value={findItem} onChange={(e) => setFindItem(e.target.value)} />}>
                {itemsFound && itemsFound.length === 0 ? <Empty title="No item matches" sub={`Only ${ownOr(ownBrand() + ' ')}items that came back in these dates are listed.`} /> : (
                <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Group / item</th><th className="num">Sold</th><th className="num">Back</th><th className="num">per 100</th><th className="num">Cost to you</th><th /></tr></thead>
                  <tbody><Tree rows={itemsFound || d.groups} bar={bar} onItem={(item) => setDetail({ item, label: item })} maxCost={maxCost} /></tbody></table></div>
                )}
              </Card>
            )}

            {tab === 'who' && (<>
              <Card title="Shops" sub="Who claims the most. Tap a shop for its notes." right={<input className="pb-input pb-search" style={{ width: 'min(220px, 100%)' }} placeholder="Find a shop, town, salesman" value={find} onChange={(e) => { setFind(e.target.value); shops.reset(); }} />}>
                {shopsAll.length === 0 ? <Empty title="No shop matches" /> : (<>
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Shop</th><th className="num">Bought</th><th className="num">Back</th><th className="num">per 100</th><th className="num">Cost to you</th></tr></thead>
                    <tbody>{shops.shown.map((s: Row) => (
                      <tr key={s.key} style={{ cursor: 'pointer' }} onClick={() => setDetail({ shop: s.key, label: s.shop })}>
                        <td><b>{s.shop}</b>{s.high && <> <Pill tone="bad" title={`Claims at twice ${ownOr(`${ownBrand()}'s own`, 'the usual')} rate or more`}>claims a lot</Pill></>}<div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{[s.town, s.salesman, s.company].filter(Boolean).join(' · ')}</div></td>
                        <td className="num">{num(s.soldQ)}</td><td className="num">{num(s.replQ)}</td><td className="num"><Rate r={s} bar={bar} /></td><td className="num">{lakh(s.cost)}</td>
                      </tr>))}</tbody></table></div>
                  {shops.more}
                </>)}
              </Card>
              <div style={grid2}>
                {([['Towns', 'Town', d.towns], ['Salesmen', 'Salesman', d.salesmen]] as [string, string, Row[]][]).map(([title, label, rows]) => (
                  <Card key={label} title={title} sub={`Pieces back per 100 sold in each ${label.toLowerCase()}'s shops.`}>
                    <div style={{ overflowX: 'auto', maxHeight: 520 }}><table className="pb-table"><thead><tr><th>{label}</th><th className="num">Shops</th><th className="num">Back</th><th className="num">per 100</th><th className="num">Cost</th></tr></thead>
                      <tbody>{rows.map((r) => <tr key={r.key}><td>{r.key}</td><td className="num">{num(r.shops)}</td><td className="num">{num(r.replQ)}</td><td className="num"><Rate r={r} bar={bar} /></td><td className="num">{lakh(r.cost)}</td></tr>)}</tbody></table></div>
                  </Card>
                ))}
              </div>
            </>)}

            {tab === 'centres' && (<>
              <Card title="Service centres" sub={`${num(d.service.jobs)} repair jobs for ${num(d.service.pieces ?? d.service.jobs)} pieces${fees ? ` at ${fees} a piece` : ''}, ${lakh(d.service.fees)} in all. Installations are in their own columns and not in the repair fees. Days = the middle number of days from complaint to done.`}>
                {d.centres.length === 0 ? <Empty title="No repair visits in these dates" /> : (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Centre</th><th className="num">Repair jobs</th><th className="num">Pieces</th><th className="num">Repair fees</th><th className="num">₹ a piece</th><th className="num">Repaired</th><th className="num">Swapped</th><th className="num">Pending</th><th className="num" title="Fixed outside, no warranty, done with no detail written: the rest of the repair jobs">Other</th><th className="num">Days</th><th className="num">Installs</th><th className="num">Install fees</th><th /></tr></thead>
                    <tbody>{d.centres.map((c: Row) => <tr key={c.centre}><td><b>{c.centre}</b></td><td className="num">{num(c.jobs)}</td><td className="num">{num(c.pieces ?? c.jobs)}</td><td className="num">{inr(c.fees)}</td><td className="num">{inr(c.perPiece ?? c.perJob)}</td><td className="num">{num(c.repaired)}</td><td className="num">{num(c.swapped)}</td><td className="num" style={{ color: c.pending > c.jobs / 2 ? 'var(--warn)' : undefined, fontWeight: c.pending > c.jobs / 2 ? 700 : undefined }}>{num(c.pending)}</td><td className="num dim" title={(c.otherWhat || []).map((x: Row) => `${x.what}: ${num(x.n)}`).join('\n') || undefined}>{c.other != null ? num(c.other) : '—'}</td><td className="num">{c.medianDays ?? '—'}</td><td className="num dim">{c.installPieces ? `${num(c.installPieces)} pcs` : '—'}</td><td className="num dim">{c.installFees ? inr(c.installFees) : '—'}</td><td>{(c.pendingJobs ?? c.pending) > 0 && c.centre !== '(no centre)' && <Btn small title="See the open jobs and put a note on them in the service app" onClick={() => setAskFor(c.centre)}>Ask to close ({num(c.pendingJobs ?? c.pending)})</Btn>}</td></tr>)}</tbody></table></div>
                )}
                {d.centres.some((c: Row) => c.pending > c.jobs / 2 && c.jobs >= 5) && <Foot>Amber = more than half the centre's jobs still open. Press “Ask to close” to put a note on each open job in the service app, or the visit fee is not yet earned.</Foot>}
              </Card>
              <Card title="What the centres did, by product" sub="The centres mostly write “Work initiated” or nothing, so the fault itself is not recorded yet. Ask them to write what was wrong (driver, LED, body, wiring) when they close a job.">
                {d.reasons.length === 0 ? <Empty title="No repair visits in these dates" /> : (
                  <div style={{ ...grid2, padding: 16 }}>{d.reasons.map((r: Row) => (
                    <div key={r.family}><div style={{ fontWeight: 700 }}>{r.family} <span className="dim" style={{ fontWeight: 400 }}>· {num(r.jobs)} visits{r.pieces > r.jobs ? `, ${num(r.pieces)} pieces` : ''}</span></div>
                      {r.what.map((w: Row) => <div key={w.what} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 'var(--t-tiny)', padding: '2px 0', borderBottom: '1px solid var(--border-soft)' }}><span>{w.what}</span><span className="pb-num">{num(w.n)}</span></div>)}</div>
                  ))}</div>
                )}
              </Card>
              <Card title="Installations" sub={`Kept apart: an installation is a new piece fitted, not a fault, so it is never in the service cost.${inst.last?.jobs > 0 ? ` Same dates last year: ${num(inst.last.units)} pieces, ${lakh(inst.last.fees)}.` : ''}`}>
                <div style={{ padding: '12px 16px' }}><b>{lakh(inst.fees || 0)}</b> <span className="dim">for {num(inst.units || 0)} pieces on {num(inst.jobs || 0)} visits{fees ? `, ${fees} a piece` : ''}.</span></div>
                {(inst.byFamily || []).length > 0 && (
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Product</th><th className="num">Visits</th><th className="num">Pieces</th><th className="num">Fees</th></tr></thead>
                    <tbody>{inst.byFamily.map((x: Row) => <tr key={x.key}><td><b>{x.key}</b></td><td className="num">{num(x.jobs)}</td><td className="num">{num(x.units)}</td><td className="num">{inr(x.fees)}</td></tr>)}</tbody></table></div>
                )}
              </Card>
            </>)}

            {tab === 'back' && (
              <Card title="Got back from suppliers" sub={`${lakh(d.recovered.value)} for ${num(d.recovered.pieces)} ${ownOr(ownBrand() + ' ')}pieces returned on debit notes (shortage, extra-piece, rate and GST notes left out).`}>
                <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Date</th><th>Debit note</th><th>Supplier · items</th><th className="num">Pieces</th><th className="num">Value</th></tr></thead>
                  <tbody>{d.recovered.notes.map((n: Row) => <tr key={`${n.company}|${n.note}|${n.date}`}><td style={{ whiteSpace: 'nowrap' }}>{dmy(n.date)}</td><td>{n.note} <span className="dim">{n.company}</span></td><td>{n.party}<div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{n.items.join(', ')}{n.narration ? ` — ${n.narration}` : ''}</div></td><td className="num">{num(n.pieces)}</td><td className="num">{inr(n.value)}</td></tr>)}</tbody></table></div>
              </Card>
            )}

            {tab === 'tally' && (<>
              {d.running && d.running.items.length > 0 && (
                <Card title="From Tally's expenses" sub={`${lakh(runTotal)} counted. The centre payments are a check only: they are the visit fees paid out.`}>
                  <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Head</th><th className="num">These dates</th><th className="num">Last year</th></tr></thead>
                    <tbody>{d.running.items.map((x: Row) => <tr key={x.key}><td><b>{x.label}</b>{x.check && <> <Pill tone="mute">check, not added</Pill></>}<div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.ledgers.join(' · ')}{x.check ? ` — the job list has ${lakh(d.service.fees)}` : ''}</div></td><td className="num">{inr(x.amount)}</td><td className="num dim">{inr(x.last)}</td></tr>)}</tbody></table></div>
                </Card>
              )}
              <Card title="How these are counted">
                <div style={{ display: 'grid', gap: 8, padding: '12px 16px 16px', fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>
                  {ownOr('own') ? <div><b>{ownBrand()} only</b>: items in {ownBrand()}'s own stock groups or the Price Book. Other brands are not on this page.</div> : <div><b>All goods</b>: no own brand is set, so every item counts here.</div>}
                  <div><b>Cost to you</b> = each piece given back at what it cost you: the Price Book's cost before GST ({num(d.costs.fromBook)} pieces), else the last price paid to an outside supplier on or before that day ({num(d.costs.fromPurchase)} pieces). {d.costs.estimatedPieces > 0 && <>{num(d.costs.estimatedPieces)} pieces have no cost on record and are counted at the average, {d.costs.ratioPct}% of their note value.</>} The note's own value (the shop's bill price) is shown apart.</div>
                  <div><b>Repair visits</b> = each piece at the centre's fee {fees ? ` (${fees})` : ''}: ₹{fee.feeTown} a piece in the centre's own town, ₹{fee.feeOutside} a piece out of town. A job for 2 geysers is 2 pieces and 2 fees; the count is read from the product and from the complaint number ("AJM/24.12.25/4 Geysers Repair" = 4). A fee written on a complaint in the service app is that whole job's. A cancelled visit costs nothing. Service is one list for all firms: a job counts for the firm that sells most {ownBrand()} in the centre's town{d.service.shared > 0 ? `; ${num(d.service.shared)} jobs with no centre are split by each firm's share of ${ownBrand()} sales` : ''}. Installations are kept apart and are not a fault.</div>
                  <div><b>Freight and staff</b> = Tally's Indirect Expenses booked to the Replacement freight and Replacement staff heads (the Expense Ratio page's mapping).</div>
                  <div><b>Got back</b> = {ownOr(ownBrand() + ' ')}pieces returned to an outside supplier on a debit note (not shortages, extra pieces, rate or GST notes).</div>
                  <div><b>per 100</b> = {before > 0
                    ? <>pieces back per month against pieces sold per month over these dates and the {before} months before ({dmy(d.period.baseFrom)} onward, the pieces still under warranty). It reads the same for a month or a year.</>
                    : <>pieces back ÷ pieces sold in these dates × 100 (the books have no earlier months to count).</>}
                    {' '}Spare parts sold (capacitors, motors, elements) are not counted as pieces sold. The Replacement ratio report counts the same pieces, these dates alone. "few sold" = under 20 pieces; "sold earlier" = more came back than were sold.</div>
                  <div><b>At this pace</b> = the cost so far spread over the days since 1 April, carried to 31 March. Shown only when the dates start on 1 April.</div>
                  {d.corrections.notes > 0 && <div>{d.corrections.notes} "replacement" notes ({num(d.corrections.units)} pieces, {inr(d.corrections.value)}) only undo a wrong bill and are left out.</div>}
                </div>
              </Card>
            </>)}
          </>)}

      {detail && <Detail what={detail} from={p.from} to={p.to} company={company} onClose={() => setDetail(null)} />}
      {askFor && <AskCentre centre={askFor} from={p.from} to={p.to} company={company} onClose={() => setAskFor(null)} />}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/replacement-ratio">Replacement ratio</Link>
        <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/service-centres">Service centre desk</Link>
        <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/replacement-management">Replacement desk</Link>
        <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/customer-operations">Service &amp; replacements (combined)</Link>
      </div>
    </div>
  );
}
