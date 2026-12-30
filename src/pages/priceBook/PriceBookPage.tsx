import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import './priceBook.css';
import { get, post } from './api';
import type { PbBook, PbDuplicate } from './model';
import { totalCost } from './model';
import Grid, { type GridAsk } from './Grid';
import ListsDrawer from './ListsDrawer';
import ImportTab from './ImportTab';
import MarginsTab from './MarginsTab';
import PurchaseTab from './PurchaseTab';
import LinksTab from './LinksTab';
import HistoryTab from './HistoryTab';
import { Btn, Dialog, Empty, Seg, Spinner, Toasts, toast } from './ui';

type Tab = 'book' | 'margins' | 'purchase' | 'links' | 'import' | 'history';

export default function PriceBookPage() {
  const [book, setBook] = useState<PbBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('book');
  const [lists, setLists] = useState(false);
  const [newCol, setNewCol] = useState(false);
  const [params] = useSearchParams();
  const linkQ = params.get('q') || '';
  const [ask, setAsk] = useState<GridAsk | null>(() => (linkQ ? { q: linkQ, n: 1 } : null));
  useEffect(() => { if (linkQ) { setTab('book'); setAsk({ q: linkQ, n: Date.now() }); } }, [linkQ]);
  useEffect(() => { if (tab !== 'book') setAsk(null); }, [tab]);

  const reload = useCallback(async () => {
    try { setBook(await get<PbBook>('')); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const [starting, setStarting] = useState(false);
  const start = async (path: string) => {
    setStarting(true);
    try {
      const r = await post<{ ids: number[] }>(path, {});
      await reload();
      toast(path === '/products' ? 'Added a row. Double-click its name to type over it.' : `${r.ids.length} Tally items added. Fill in their RLP on the grid.`);
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setStarting(false); }
  };

  const facts = useMemo(() => {
    if (!book) return null;
    const linked = book.products.filter((p) => p.links.length).length;
    const dealer = book.lists.find((l) => l.base === 'rlp' && l.use_product_discount);
    const marks: number[] = []; let below = 0;
    for (const p of book.products) {
      const v = dealer ? p.prices[dealer.id]?.price : null; const tc = totalCost(p);
      if (v != null && tc) { marks.push((v / tc - 1) * 100); if (v < tc) below++; }
    }
    marks.sort((a, b) => a - b);
    const median = marks.length ? marks[Math.floor(marks.length / 2)] : null;
    return { count: book.products.length, sheets: book.sheets.length, linked, median, below, dealer: dealer?.name };
  }, [book]);
  const names = useMemo(() => new Map((book?.products || []).map((p) => [p.id, `${p.code} ${p.name}`.trim()])), [book]);

  return (
    <div className="pb" style={{ display: 'grid', gap: 16 }}>
      <Toasts />
      <header className="pb-hero">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div className="pb-eyebrow">Products & Supply</div>
            <h1>Price Book</h1>
            <p className="pb-hero-sub">Your own price list. Edit it like Excel, keep a list for every kind of buyer, and see the margin your bills really make.</p>
          </div>
          {facts && facts.count > 0 && (
            <div className="pb-facts" style={{ marginTop: 4 }}>
              <div className="pb-fact"><b>{facts.count.toLocaleString('en-IN')}</b><span>products, {facts.sheets} sheets</span></div>
              <div className="pb-fact"><b>{facts.median == null ? '—' : `${facts.median.toFixed(1)}%`}</b><span>typical {facts.dealer} markup</span></div>
              {facts.below > 0 ? (
                <button type="button" className="pb-fact" title="Show only these products"
                  style={{ background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => { setTab('book'); setAsk({ show: 'below', n: Date.now() }); }}>
                  <b style={{ color: 'var(--bad)' }}>{facts.below}</b><span style={{ textDecoration: 'underline' }}>{facts.dealer} below cost</span>
                </button>
              ) : (
                <div className="pb-fact"><b>{facts.below}</b><span>{facts.dealer} below cost</span></div>
              )}
              <div className="pb-fact"><b>{Math.round((facts.linked / facts.count) * 100)}%</b><span>linked to Tally</span></div>
            </div>
          )}
        </div>
        <nav className="pb-tabs">
          {([['book', 'Price lists'], ['margins', 'Margins'], ['purchase', 'Purchase check'], ['links', 'Tally links'], ['import', 'Import & export'], ['history', 'History']] as [Tab, string][]).map(([k, label]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </nav>
      </header>

      {error && !book ? <Empty title="The price book did not open" sub={error} action={<Btn onClick={() => void reload()}>Try again</Btn>} /> : !book ? <Spinner label="Opening the price book…" /> : (
        <>
          {tab === 'book' && !!book.duplicates?.length && (
            <DuplicatesCard dups={book.duplicates} onFind={(code) => setAsk({ q: code, n: Date.now() })} />
          )}
          {tab === 'book' && (book.products.length
            ? <Grid book={book} setBook={setBook} reload={reload} onOpenLists={() => setLists(true)} onNewColumn={() => setNewCol(true)} ask={ask} />
            : <div className="pb-card"><Empty title="The price book is empty" sub="Bring in your Excel price sheet, start from the items already in Tally, or type the first product yourself." action={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}><Btn tone="primary" disabled={starting} onClick={() => setTab('import')}>Import your Excel</Btn><Btn disabled={starting} onClick={() => void start('/products/from-tally')}>{starting ? 'Working…' : 'Start from my Tally items'}</Btn><Btn disabled={starting} onClick={() => void start('/products')}>Add the first product</Btn></div>} /></div>)}
          {tab === 'margins' && <MarginsTab book={book} onLinks={() => setTab('links')} onBookChanged={() => void reload()} />}
          {tab === 'purchase' && <PurchaseTab onLinks={() => setTab('links')} book={book} onBookChanged={() => void reload()} />}
          {tab === 'links' && <LinksTab book={book} reload={reload} />}
          {tab === 'import' && <ImportTab book={book} reload={reload} />}
          {tab === 'history' && <HistoryTab reload={reload} names={names} />}
        </>
      )}

      {lists && book && <ListsDrawer book={book} onClose={() => setLists(false)} reload={reload} />}
      {newCol && <NewColumnDialog onClose={() => setNewCol(false)} onDone={async () => { setNewCol(false); await reload(); }} />}
    </div>
  );
}

const rupee = (n: number | null) => (n == null ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
function DuplicatesCard({ dups, onFind }: { dups: PbDuplicate[]; onFind: (code: string) => void }) {
  return (
    <details className="pb-card" style={{ padding: '12px 16px' }}>
      <summary style={{ cursor: 'pointer' }}>
        <b style={{ color: 'var(--warn, #8a5c07)' }}>{dups.length} {dups.length === 1 ? 'product is' : 'products are'} written twice</b>
        {' '}in the price sheet (same sheet, code and name). The row linked to Tally counts, else the one with an RLP, else the first; the phone price list shows only that one. Remove the other row when you have checked it.
      </summary>
      <div style={{ overflowX: 'auto', marginTop: 10 }}>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead><tr style={{ textAlign: 'left' }}><th>Sheet</th><th>Code</th><th>Product</th><th>Rows (RLP / landing)</th><th /></tr></thead>
          <tbody>{dups.map((d) => (
            <tr key={`${d.sheet}|${d.code}|${d.name}`} style={{ borderTop: '1px solid var(--border, #ddd)' }}>
              <td>{d.sheet}</td><td>{d.code}</td><td>{d.name}</td>
              <td>{d.rows.map((r) => (
                <div key={r.id}>{r.id === d.keepId ? 'Counts' : 'Check'}: RLP {rupee(r.rlp)} / landing {rupee(r.landing)}{r.linked ? ' · linked to Tally' : ''}</div>
              ))}</td>
              <td><Btn small onClick={() => onFind(d.code)}>Show in list</Btn></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

function NewColumnDialog({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<'text' | 'number'>('text');
  const save = async () => {
    try { await post('/columns', { label, kind }); toast(`Added the column ${label}.`); await onDone(); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  return (
    <Dialog title="A column of your own" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" disabled={!label.trim()} onClick={() => void save()}>Add column</Btn></>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <div><label className="pb-label">Name</label><input className="pb-input" style={{ width: '100%' }} autoFocus value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && label.trim()) void save(); }} placeholder="Competitor price, MOQ, Remarks…" /></div>
        <div><label className="pb-label">It holds</label><Seg value={kind} onChange={setKind} options={[{ key: 'text', label: 'Text' }, { key: 'number', label: 'Numbers' }]} /></div>
      </div>
    </Dialog>
  );
}
