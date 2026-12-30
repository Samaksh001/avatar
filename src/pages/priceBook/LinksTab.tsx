import React, { useEffect, useMemo, useState } from 'react';
import { get, post } from './api';
import { fmt, type PbBook } from './model';
import { useCompany } from '../../app/company';
import { Btn, Drawer, Empty, Pill, Seg, Spinner, toast } from './ui';

interface Report {
  books: { name: string; core: string; used: boolean; from: string; to: string }[];
  counts: { products: number; linkedProducts: number; unlinked: number; links: number; toCheck: number; notInBook: number };
  unlinked: { id: number; sheet: string; section: string; code: string; name: string }[];
  toCheck: { firm: string; tallyName: string; pack: number; method: string; productId: number; productName: string; sheet: string; value: number; billedRate: number | null; bookDealerEx: number | null }[];
  notInBook: { firm: string; tallyName: string; value: number; qty: number; group: string; code: string; avatar: boolean }[];
}
type View = 'check' | 'unlinked' | 'missing' | 'books';
const lakh = (n: number) => (Math.abs(n) >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : `₹${Math.round(n).toLocaleString('en-IN')}`);
const packText = (p: number) => (p === 1 ? 'same unit' : p > 1 ? `1 Tally unit = ${+p.toFixed(2)} of the book’s` : `1 of the book’s = ${Math.round(1 / p)} Tally units`);

export default function LinksTab({ book, reload }: { book: PbBook; reload: () => Promise<void> }) {
  const [rep, setRep] = useState<Report | null>(null);
  const [view, setView] = useState<View>('check');
  const own = useCompany((s) => s.profile.brand);
  const brand = own.mode === 'match' ? own.name : 'Our own brand';
  const [onlyAvatar, setOnlyAvatar] = useState(own.mode !== 'none');
  const [picking, setPicking] = useState<{ mode: 'tally'; productId: number; label: string } | { mode: 'product'; firm: string; tallyName: string } | null>(null);
  const load = async () => { try { setRep(await get<Report>('/links')); } catch (e) { toast((e as Error).message, 'bad'); } };
  useEffect(() => { void load(); }, []);

  const refreshSoon = () => { void Promise.all([load(), reload()]); };
  const dropRow = (firm: string, tallyName: string) => setRep((r) => (r ? { ...r, toCheck: r.toCheck.filter((t) => !(t.firm === firm && t.tallyName === tallyName)), counts: { ...r.counts, toCheck: Math.max(0, r.counts.toCheck - 1) } } : r));
  const confirm = async (x: Report['toCheck'][number], pack: number) => {
    dropRow(x.firm, x.tallyName);
    try { await post('/links', { firm: x.firm, tallyName: x.tallyName, productId: x.productId, pack, method: 'confirmed', confirmed: 1 }); toast(`Confirmed: ${x.tallyName}`); refreshSoon(); } catch (e) { toast(`Not saved: ${(e as Error).message}`, 'bad'); refreshSoon(); }
  };
  const unlink = async (firm: string, tallyName: string) => {
    dropRow(firm, tallyName);
    try { await post('/links', { firm, tallyName, productId: null }); toast(`Unlinked: ${tallyName}`); refreshSoon(); } catch (e) { toast(`Not saved: ${(e as Error).message}`, 'bad'); refreshSoon(); }
  };
  const relink = async () => {
    try { const r = await post<{ found: number }>('/links/auto'); toast(`${r.found} Tally items linked by code. Links you confirmed were kept.`); await Promise.all([load(), reload()]); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  const addToBook = async (x: Report['notInBook'][number]) => {
    try {
      const sheet = book.sheets.find((s) => /led/i.test(s) && /\b75\d{3}\b/.test(x.code)) || book.sheets[0] || 'General';
      const res = await post<{ ids: number[] }>('/products', { rows: [{ sheet, section: 'Added from Tally', code: x.code, name: x.tallyName.replace(/^\s*[A-Z]{0,5}-?\d{4,6}\s*/i, '').trim() || x.tallyName }] });
      await post('/links', { firm: x.firm, tallyName: x.tallyName, productId: res.ids[0], pack: 1, method: 'manual', confirmed: 1 });
      toast(`Added to ${sheet}. Fill in its cost and RLP on the grid.`);
      await Promise.all([load(), reload()]);
    } catch (e) { toast((e as Error).message, 'bad'); }
  };

  if (!rep) return <Spinner label="Reading Tally items…" />;
  const c = rep.counts;
  const missing = onlyAvatar ? rep.notInBook.filter((x) => x.avatar) : rep.notInBook;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="pb-card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'center' }}>
          <div className="pb-facts" style={{ marginTop: 0, flex: 1 }}>
            <div className="pb-fact"><b>{c.linkedProducts} / {c.products}</b><span>products linked to Tally</span></div>
            <div className="pb-fact"><b>{c.links}</b><span>Tally items linked</span></div>
            <div className="pb-fact"><b style={{ color: c.toCheck ? 'var(--warn)' : undefined }}>{c.toCheck}</b><span>to confirm</span></div>
          </div>
          <Btn onClick={() => void relink()} title="Link every Tally item whose code matches a product">Link by code again</Btn>
        </div>
      </section>

      <Seg<View> value={view} onChange={setView} options={[
        { key: 'check', label: `Confirm (${c.toCheck})` },
        { key: 'unlinked', label: `Products with no Tally item (${c.unlinked})` },
        { key: 'missing', label: 'Sold, but not in the book' },
        { key: 'books', label: 'Company books' },
      ]} />

      {view === 'check' && (
        <section className="pb-card">
          <div className="pb-card-h"><div><h3>Confirm these links</h3><p>Matched by code, but the name or the pack size was a judgement. The pack size decides the cost of a Tally unit: a 500 m coil against a 100 m price is 5 times the cost.</p></div></div>
          {rep.toCheck.length ? (
            <div style={{ maxHeight: 560, overflow: 'auto' }}>
              <table className="pb-table">
                <thead><tr><th>Tally item</th><th>Book product</th><th>Evidence</th><th>Pack</th><th /></tr></thead>
                <tbody>{rep.toCheck.map((x) => <CheckRow key={`${x.firm}|${x.tallyName}`} x={x} onConfirm={confirm} onUnlink={unlink} />)}</tbody>
              </table>
            </div>
          ) : <Empty title="Nothing to confirm" sub="Every link is either exact by code or confirmed." />}
        </section>
      )}

      {view === 'unlinked' && (
        <section className="pb-card">
          <div className="pb-card-h"><div><h3>Products with no Tally item</h3><p>No code match in either firm. Without a link, their sales cannot be costed.</p></div></div>
          <div style={{ maxHeight: 560, overflow: 'auto' }}>
            <table className="pb-table"><thead><tr><th>Code</th><th>Product</th><th>Sheet · range</th><th /></tr></thead>
              <tbody>{rep.unlinked.map((p) => (
                <tr key={p.id}><td><b>{p.code || '—'}</b></td><td>{p.name}</td><td className="dim">{p.sheet} · {p.section}</td>
                  <td><Btn small onClick={() => setPicking({ mode: 'tally', productId: p.id, label: `${p.code} ${p.name}` })}>Link a Tally item</Btn></td></tr>
              ))}</tbody></table>
          </div>
        </section>
      )}

      {view === 'missing' && (
        <section className="pb-card">
          <div className="pb-card-h">
            <div><h3>Sold in the last year, not in the book</h3><p>Biggest first. Add an item to the book, or link it to the product it really is.</p></div>
            <Seg value={onlyAvatar ? 's' : 'a'} onChange={(v) => setOnlyAvatar(v === 's')} options={[{ key: 's', label: brand }, { key: 'a', label: 'All brands' }]} />
          </div>
          <div style={{ maxHeight: 560, overflow: 'auto' }}>
            <table className="pb-table"><thead><tr><th>Tally item</th><th>Group</th><th className="num">Sales, 12 months</th><th /></tr></thead>
              <tbody>{missing.map((x) => (
                <tr key={`${x.firm}|${x.tallyName}`}><td><b>{x.tallyName}</b> <span className="dim">· {x.firm}</span></td><td className="dim">{x.group}</td><td className="num">{lakh(x.value)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}><Btn small onClick={() => setPicking({ mode: 'product', firm: x.firm, tallyName: x.tallyName })}>Link to a product</Btn> <Btn small tone="ghost" onClick={() => void addToBook(x)}>Add to the book</Btn></td></tr>
              ))}</tbody></table>
            {!missing.length && <Empty title="Nothing missing" />}
          </div>
        </section>
      )}

      {view === 'books' && <BooksCard rep={rep} onSaved={() => void Promise.all([load(), relink()])} />}

      {picking?.mode === 'tally' && <TallyPicker label={picking.label} onClose={() => setPicking(null)} onPick={async (it) => {
        const productId = picking.productId; const label = picking.label;
        setPicking(null);
        setRep((r) => (r ? { ...r, unlinked: r.unlinked.filter((u) => u.id !== productId), counts: { ...r.counts, unlinked: Math.max(0, r.counts.unlinked - 1) } } : r));
        try { await post('/links', { firm: it.firm, tallyName: it.tallyName, productId, pack: 1, method: 'manual', confirmed: 1 }); toast(`Linked ${label} to ${it.tallyName} (${it.firm})`); refreshSoon(); } catch (e) { toast(`Not saved: ${(e as Error).message}`, 'bad'); refreshSoon(); }
      }} />}
      {picking?.mode === 'product' && <ProductPicker book={book} tallyName={picking.tallyName} onClose={() => setPicking(null)} onPick={async (productIds) => {
        const { firm, tallyName } = picking;
        setPicking(null);
        setRep((r) => (r ? { ...r, notInBook: r.notInBook.filter((n) => !(n.firm === firm && n.tallyName === tallyName)) } : r));
        try { await post('/links', { firm, tallyName, productIds, pack: 1, method: 'manual', confirmed: 1 }); toast(productIds.length > 1 ? `Linked ${tallyName} to ${productIds.length} products.` : `Linked ${tallyName}.`); refreshSoon(); } catch (e) { toast(`Not saved: ${(e as Error).message}`, 'bad'); refreshSoon(); }
      }} />}
    </div>
  );
}

function CheckRow({ x, onConfirm, onUnlink }: { x: Report['toCheck'][number]; onConfirm: (x: Report['toCheck'][number], pack: number) => void; onUnlink: (firm: string, tallyName: string) => void }) {
  const [pack, setPack] = useState(String(x.pack < 1 ? `1/${Math.round(1 / x.pack)}` : x.pack));
  const value = (() => { const m = /^1\/(\d+(\.\d+)?)$/.exec(pack.trim()); if (m) return 1 / Number(m[1]); const n = Number(pack); return n > 0 ? n : NaN; })();
  const implied = x.billedRate && x.bookDealerEx ? x.billedRate / x.bookDealerEx : null;
  return (
    <tr>
      <td><b>{x.tallyName}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.firm} · {lakh(x.value)} sold in a year</div></td>
      <td>{x.productName}<div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.sheet}</div></td>
      <td className="dim" style={{ fontSize: 'var(--t-tiny)' }}>
        {x.billedRate != null ? <>Billed {fmt(x.billedRate)} a Tally unit<br />Book dealer {fmt(x.bookDealerEx)} (before GST){implied ? <> · ×{implied.toFixed(2)}</> : null}</> : 'Not sold in the last year'}
        <div>{x.method.includes('name') && <Pill tone="info">picked by name</Pill>} {x.method.includes('pack') && <Pill tone="warn">pack size</Pill>}</div>
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>
        <input className="pb-input pb-num" style={{ width: 72, textAlign: 'right' }} value={pack} onChange={(e) => setPack(e.target.value)} title="How many of the book's units one Tally unit is. 1/90 = a metre of a 90 m coil." />
        <div className="dim" style={{ fontSize: 'var(--t-tiny)', marginTop: 2 }}>{Number.isFinite(value) ? packText(value) : 'a number, or 1/90'}</div>
      </td>
      <td style={{ whiteSpace: 'nowrap' }}><Btn small tone="primary" disabled={!Number.isFinite(value)} onClick={() => onConfirm(x, value)}>Confirm</Btn> <Btn small tone="ghost" onClick={() => onUnlink(x.firm, x.tallyName)}>Not this</Btn></td>
    </tr>
  );
}

function TallyPicker({ label, onClose, onPick }: { label: string; onClose: () => void; onPick: (it: { firm: string; tallyName: string }) => void }) {
  const [q, setQ] = useState(label.replace(/^\s*\S+\s+/, '').split(' ').slice(0, 2).join(' '));
  const [rows, setRows] = useState<{ firm: string; tallyName: string; group: string }[]>([]);
  useEffect(() => {
    const t = setTimeout(() => { if (q.trim().length >= 2) get<{ rows: typeof rows }>(`/tally-items?q=${encodeURIComponent(q)}`).then((r) => setRows(r.rows)).catch(() => setRows([])); else setRows([]); }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Drawer title="Link a Tally item" sub={label} onClose={onClose}>
      <input className="pb-input" style={{ width: '100%' }} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words from the Tally name" />
      <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
        {rows.map((r) => <button key={`${r.firm}|${r.tallyName}`} className="pb-btn" style={{ height: 'auto', padding: '8px 10px', justifyContent: 'space-between', textAlign: 'left' }} onClick={() => onPick(r)}><span>{r.tallyName}</span><span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.firm}</span></button>)}
        {q.trim().length >= 2 && !rows.length && <Empty title="No Tally item has those words" />}
      </div>
    </Drawer>
  );
}

function ProductPicker({ book, tallyName, onClose, onPick }: { book: PbBook; tallyName: string; onClose: () => void; onPick: (ids: number[]) => void }) {
  const [q, setQ] = useState(() => { const m = /^\s*(\d{4,6})/.exec(tallyName); return m ? m[1] : tallyName.split(' ').slice(0, 2).join(' '); });
  const [picked, setPicked] = useState<number[]>([]);
  const rows = useMemo(() => { const t = q.trim().toLowerCase().split(/\s+/).filter(Boolean); return t.length ? book.products.filter((p) => t.every((w) => `${p.code} ${p.name} ${p.section}`.toLowerCase().includes(w))).slice(0, 60) : []; }, [q, book.products]);
  const toggle = (id: number) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const allOn = rows.length > 0 && rows.every((p) => picked.includes(p.id));
  return (
    <Drawer title="Link to a product" sub={tallyName} onClose={onClose}>
      <input className="pb-input" style={{ width: '100%' }} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" />
      {rows.length > 1 && (
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--t-sm)' }}>
          <span className="dim">Tick every row this Tally item stands for</span>
          <button type="button" style={{ fontWeight: 700, color: 'var(--accent-text)' }} onClick={() => setPicked(allOn ? picked.filter((id) => !rows.some((p) => p.id === id)) : [...new Set([...picked, ...rows.map((p) => p.id)])])}>{allOn ? 'Clear all' : `Select all ${rows.length}`}</button>
        </div>
      )}
      <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
        {rows.map((p) => {
          const on = picked.includes(p.id);
          return (
            <label key={p.id} className="pb-btn" style={{ height: 'auto', padding: '8px 10px', justifyContent: 'space-between', textAlign: 'left', cursor: 'pointer', gap: 10, borderColor: on ? 'var(--accent)' : undefined, background: on ? 'var(--accent-soft)' : undefined }}>
              <input type="checkbox" checked={on} onChange={() => toggle(p.id)} style={{ flex: 'none' }} />
              <span style={{ flex: 1 }}><b>{p.code}</b> {p.name}{on && picked[0] === p.id && picked.length > 1 ? <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}> · main</span> : null}</span>
              <span className="dim" style={{ fontSize: 'var(--t-tiny)', whiteSpace: 'nowrap' }}>{p.sheet} · RLP {fmt(p.rlp)}</span>
            </label>
          );
        })}
      </div>
      <div style={{ position: 'sticky', bottom: 0, marginTop: 12, paddingTop: 10, background: 'var(--surface)', display: 'grid', gap: 4 }}>
        <Btn tone="primary" disabled={!picked.length} onClick={() => onPick(picked)}>{picked.length > 1 ? `Link to these ${picked.length}` : picked.length ? 'Link' : 'Tick a product'}</Btn>
        {picked.length > 1 && <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>Margins use the first one ticked.</div>}
      </div>
    </Drawer>
  );
}

function BooksCard({ rep, onSaved }: { rep: Report; onSaved: () => void }) {
  const [used, setUsed] = useState(() => new Set(rep.books.filter((b) => b.used).map((b) => b.name)));
  const save = async () => { try { await post('/books', { companies: [...used] }); toast('Saved. Re-linking by code…'); onSaved(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const d = (s: string) => (s ? `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}` : '?');
  return (
    <section className="pb-card">
      <div className="pb-card-h"><div><h3>Company books read for links and margins</h3><p>Normally every company except the Testing copies. A company’s old and new books are both read; a bill in both counts once.</p></div><Btn tone="primary" onClick={() => void save()}>Save</Btn></div>
      <table className="pb-table"><tbody>{rep.books.map((b) => (
        <tr key={b.name}><td style={{ width: 34 }}><input type="checkbox" checked={used.has(b.name)} onChange={() => { const n = new Set(used); if (n.has(b.name)) n.delete(b.name); else n.add(b.name); setUsed(n); }} /></td>
          <td><b>{b.name}</b></td><td className="dim">bills {d(b.from)} – {d(b.to)}</td><td>{/testing/i.test(b.name) && <Pill tone="mute">Testing copy</Pill>}</td></tr>
      ))}</tbody></table>
    </section>
  );
}
