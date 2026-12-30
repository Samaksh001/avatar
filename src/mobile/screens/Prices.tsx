import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getToken } from '../../data/repositories/iamRepo';
import { useCompany } from '../../app/company';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { useAuth } from '../../app/useAuth';
import { can } from '../../lib/permissions';
import { useApp } from '../../app/store';
import { godownAsOf, godownParts } from '../godownText';
import { capturePhoto } from '../photo';
import { openWhatsApp, shareProduct } from '../share';
import { buildIndex, search } from '../productSearch';
import { ProductMedia, shareLinesNow, useMediaReady } from '../ProductMedia';
import { BigButton, BottomSheet, EmptyState, FilterChips, InlineError, Notice, SearchBar, Skeleton } from '../ui';
import { IconBox, IconChevron, IconGrid } from '../../components/ui/Icons';
import { sheetLabel, sheetNames } from '../../utils/sheetLabel';

const IconRows = (props: React.SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden {...props}><path d="M9 6h11M9 12h11M9 18h11" /><rect x="3.5" y="4.5" width="3" height="3" rx=".6" /><rect x="3.5" y="10.5" width="3" height="3" rx=".6" /><rect x="3.5" y="16.5" width="3" height="3" rx=".6" /></svg>
);

interface Product { id: number; code: string; name: string; sheet: string; section: string; unit: string; rlp: number | null; gst: number | null; gstAssumed?: boolean; photo: string | null; ownPhoto: boolean; orderRate?: number | null }
interface Catalogue { version: string; sheets: string[]; rows: Product[]; withPhoto: number }

const CACHE = 'avatar.prices.v1';
const PAGE = 60;
const label = sheetLabel;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

function readCache(): Catalogue | null { try { const s = localStorage.getItem(CACHE); return s ? JSON.parse(s) : null; } catch { return null; } }
function writeCache(c: Catalogue) { try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch {  } }

async function api<T>(path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/price-book${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json', ...cloudCsrfHeader() }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.ok === false) throw new Error(j.error || `Could not load (${res.status})`);
  return j as T;
}

function Thumb({ p, size }: { p: Product; size: 'row' | 'card' | 'sheet' }) {
  const [broken, setBroken] = useState(false);
  const box = size === 'row' ? 'h-14 w-14 rounded-[12px]' : size === 'card' ? 'aspect-square w-full rounded-[14px]' : 'aspect-[4/3] w-full rounded-[18px]';
  if (!p.photo || broken) {
    const initials = p.name.replace(/[^A-Za-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 1).slice(0, 2).map((w) => w[0]).join('') || '·';
    return (
      <div className={`${box} grid shrink-0 place-items-center bg-[var(--surface-3)] font-[family-name:var(--f-display)] font-bold text-[var(--text-4)] ${size === 'row' ? 'text-[15px]' : 'text-[28px]'}`} aria-hidden>{initials}</div>
    );
  }
  return (
    <div className={`${box} shrink-0 overflow-hidden bg-white`}>
      <img src={p.photo} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-full w-full object-contain" />
    </div>
  );
}

type StockLine = { name: string; qty: number; firm: string; godowns?: Record<string, number>; godownsAt?: string | null };
const codeKey = (code?: string | null) => String(code || '').trim().replace(/^0+(?=\d{4})/, '');
type StockByCode = Record<string, StockLine[]>;
const stockTotal = (lines?: StockLine[]) => (lines || []).reduce((a, l) => a + (l.qty || 0), 0);
const qtyText = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
function sumParts(lines: StockLine[]) {
  const m = new Map<string, number>();
  for (const l of lines) for (const p of godownParts(l.godowns, l.firm)) m.set(p.label, (m.get(p.label) || 0) + p.qty);
  return [...m].map(([label, qty]) => ({ label, qty })).sort((a, b) => b.qty - a.qty);
}
function GodownChips({ parts }: { parts: { label: string; qty: number }[] }) {
  if (!parts.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {parts.map((p) => (
        <span key={p.label} className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${p.qty > 0 ? 'bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] text-[var(--ok)]' : 'bg-[var(--surface-2)] text-[var(--text-4)]'}`}>{p.label} {qtyText(p.qty)}</span>
      ))}
    </div>
  );
}
function StockTag({ lines }: { lines?: StockLine[] }) {
  if (!lines?.length) return null;
  const total = stockTotal(lines);
  return (
    <div>
      <div className={`text-[12.5px] font-bold tabular-nums ${total > 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}`}>{total > 0 ? `${qtyText(total)} in stock` : 'Out of stock'}</div>
      {total > 0 && <GodownChips parts={sumParts(lines)} />}
    </div>
  );
}

function Price({ p, big = false }: { p: Product; big?: boolean }) {
  if (p.rlp == null) return <span className="text-[13px] text-[var(--text-4)]">No RLP yet</span>;
  return <span className={`font-[family-name:var(--f-display)] font-bold tabular-nums text-[var(--text)] ${big ? 'text-[30px]' : 'text-[16px]'}`}>{rupees(p.rlp)}</span>;
}
export default function Prices() {
  const { permissions } = useAuth();
  const canEdit = can(permissions, 'managePricing');
  const [data, setData] = useState<Catalogue | null>(() => readCache());
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [q, setQ] = useState('');
  const query = useDeferredValue(q);
  const [sheet, setSheet] = useState('all');
  const [view, setView] = useState<'list' | 'grid'>(() => { try { return localStorage.getItem(`${CACHE}.view`) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } });
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<Product | null>(null);
  const { firm } = useApp();
  const [stock, setStock] = useState<StockByCode>({});
  useEffect(() => {
    if (!firm) return;
    let alive = true;
    fetch(`/api/stock/by-code?firm=${encodeURIComponent(firm)}`, { headers: { ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) } })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.codes) setStock(j.codes); }).catch(() => {  });
    return () => { alive = false; };
  }, [firm]);

  const load = () => api<Catalogue>('/catalogue')
    .then((c) => { setData(c); writeCache(c); setError(''); setStale(false); })
    .catch((e) => { if (readCache()) setStale(true); else setError((e as Error).message); });
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(`${CACHE}.view`, view); } catch {  } }, [view]);
  useEffect(() => { setShown(PAGE); window.scrollTo({ top: 0 }); }, [query, sheet]);

  const index = useMemo(() => buildIndex(data?.rows || []), [data]);
  const result = useMemo(() => {
    const { hits, close } = search(index, query, 2000);
    const rows = hits.map((h) => h.item).filter((p) => sheet === 'all' || (sheet === 'nophoto' ? !p.photo : p.sheet === sheet));
    return { rows, close };
  }, [index, query, sheet]);

  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) setShown((n) => n + PAGE); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [result.rows.length, shown]);

  const updatePhoto = (id: number, photo: string | null, ownPhoto: boolean) => {
    setData((d) => {
      if (!d) return d;
      const next = { ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, photo, ownPhoto } : r)) };
      writeCache(next);
      return next;
    });
    setOpen((o) => (o && o.id === id ? { ...o, photo, ownPhoto } : o));
  };

  if (!data) return error ? <InlineError error={error} onRetry={() => { setError(''); void load(); }} /> : <Skeleton rows={8} />;

  const counts = new Map<string, number>();
  for (const r of data.rows) counts.set(r.sheet, (counts.get(r.sheet) || 0) + 1);
  const noPhoto = data.rows.length - data.withPhoto;
  const names = sheetNames(data.rows, data.sheets);
  const chips = [
    { key: 'all', label: `All ${data.rows.length.toLocaleString('en-IN')}` },
    ...data.sheets.map((s) => ({ key: s, label: `${names.get(s) || label(s)} ${counts.get(s) || 0}` })),
    ...(canEdit && noPhoto > 0 ? [{ key: 'nophoto', label: `No photo ${noPhoto}` }] : []),
  ];
  const rows = result.rows.slice(0, shown);

  return (
    <div className="space-y-3 pb-6">
      <div className="sticky top-0 z-20 -mx-3 -mt-3 space-y-2 bg-[var(--bg)] px-3 pb-2 pt-3">
        <SearchBar value={q} onChange={setQ} placeholder="Name, code or size — “15w round”"
          trailing={(
            <button onClick={() => setView(view === 'list' ? 'grid' : 'list')} aria-label={view === 'list' ? 'Show as photos' : 'Show as a list'}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--text-3)] active:bg-[var(--surface-3)]">
              {view === 'list' ? <IconGrid width={18} height={18} /> : <IconRows width={18} height={18} />}
            </button>
          )} />
        <FilterChips options={chips} value={sheet} onChange={setSheet} />
      </div>

      {stale && <Notice tone="amber" role="status">No connection — showing the prices saved on this phone.</Notice>}
      <div className="flex items-baseline justify-between px-1 text-[12.5px] text-[var(--text-4)]">
        <span>{query ? `${result.rows.length.toLocaleString('en-IN')} ${result.close ? 'close matches' : 'found'}` : 'RLP'}</span>
        {!query && <span>{data.withPhoto.toLocaleString('en-IN')} with photos</span>}
      </div>
      { }
      <Link to="/m/stock" className="flex min-h-[56px] items-center gap-3 rounded-[var(--r-lg)] border border-[var(--accent-line)] bg-[var(--surface)] px-3.5 shadow-[var(--sh-1)] active:bg-[var(--surface-3)]">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"><IconBox width={18} height={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-[var(--text)]">Other brands</span>
          <span className="block truncate text-[12px] text-[var(--text-3)]">Stock and Tally prices of every brand</span>
        </span>
        <IconChevron width={16} height={16} className="shrink-0 text-[var(--text-4)]" />
      </Link>

      {!result.rows.length ? (
        <EmptyState icon="search" title="No product found" sub={query ? `Nothing like “${query}”. Try the item code or fewer words.` : 'Nothing in this list yet.'} />
      ) : view === 'list' ? (
        <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
          {rows.map((p) => (
            <button key={p.id} onClick={() => setOpen(p)} className="flex w-full items-center gap-3 border-b border-[var(--border-soft)] px-3 py-2.5 text-left last:border-0 active:bg-[var(--surface-2)]">
              <Thumb p={p} size="row" />
              <div className="min-w-0 flex-1">
                <div className="break-words text-[14.5px] font-semibold leading-snug text-[var(--text)]">{p.name}</div>
                <div className="mt-0.5 break-words text-[12.5px] text-[var(--text-4)]">{[p.code, p.section ? label(p.section) : names.get(p.sheet)].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="shrink-0 text-right">
                <Price p={p} />
                {p.unit && <div className="text-[11.5px] text-[var(--text-4)]">per {p.unit.toLowerCase()}</div>}
                <StockTag lines={stock[codeKey(p.code)]} />
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {rows.map((p) => (
            <button key={p.id} onClick={() => setOpen(p)} className="flex flex-col gap-2 rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] p-2 text-left active:bg-[var(--surface-2)]">
              <Thumb p={p} size="card" />
              <div className="min-h-[2.6em] break-words px-0.5 text-[13px] font-semibold leading-snug text-[var(--text)]">{p.name}</div>
              <div className="flex items-baseline justify-between gap-1 px-0.5"><Price p={p} /><span className="truncate text-[11px] text-[var(--text-4)]">{p.code}</span></div>
              <div className="px-0.5"><StockTag lines={stock[codeKey(p.code)]} /></div>
            </button>
          ))}
        </div>
      )}
      {shown < result.rows.length && <div ref={more} className="h-10" />}

      <ProductSheet p={open} sheetName={open ? names.get(open.sheet) || label(open.sheet) : ''} canEdit={canEdit} onClose={() => setOpen(null)} onPhoto={updatePhoto} stock={open ? stock[codeKey(open.code)] : undefined} />
    </div>
  );
}

function ProductSheet({ p, sheetName, canEdit, onClose, onPhoto, stock }: { p: Product | null; sheetName: string; canEdit: boolean; onClose: () => void; onPhoto: (id: number, photo: string | null, own: boolean) => void; stock?: StockLine[] }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [linking, setLinking] = useState('');
  useMediaReady();
  useEffect(() => { setMsg(''); setBusy(''); }, [p?.id]);
  if (!p) return null;
  const words = async (from: string) => `${p.name}${p.code ? ` (${p.code})` : ''}\nRLP: ${p.rlp != null ? rupees(p.rlp) : 'ask us'}${p.unit ? ` per ${p.unit.toLowerCase()}` : ''}\n— ${useCompany.getState().profile.app.name}${await shareLinesNow(p.code, p.name, (w) => setLinking(w ? from : ''))}`;
  const send = async (from: 'WhatsApp' | 'Share', go: (text: string) => unknown) => {
    if (busy) return;
    setBusy('share'); setMsg('');
    try { await go(await words(from)); } finally { setBusy(''); }
  };

  const take = async (camera: boolean) => {
    setMsg('');
    try {
      const shot = await capturePhoto({ camera });
      if (!shot) return;
      setBusy('photo');
      const r = await api<{ photo: string }>(`/photo/${p.id}`, { dataUrl: shot.dataUrl });
      onPhoto(p.id, r.photo, true);
      setMsg('Photo saved. Everyone sees it now.');
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };
  const remove = async () => {
    setBusy('remove'); setMsg('');
    try {
      const r = await api<{ photo: string | null }>(`/photo/${p.id}/remove`, {});
      onPhoto(p.id, r.photo, false);
      setMsg(r.photo ? 'Our photo is off; the website picture shows again.' : 'Photo removed.');
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  };

  return (
    <BottomSheet open onClose={onClose} title={p.code ? `Item ${p.code}` : 'Product'}
      footer={(
        <div className="grid grid-cols-2 gap-2">
          <BigButton onClick={() => { void send('WhatsApp', (text) => openWhatsApp(null, text)); }}>{linking === 'WhatsApp' ? 'Getting the link…' : 'WhatsApp'}</BigButton>
          <BigButton tone="ghost" onClick={() => { void send('Share', (text) => shareProduct(p.name, text, p.photo).then((o) => setMsg(o === 'copied' ? 'Copied.' : '')).catch(() => setMsg('Could not share from this phone.'))); }}>{linking === 'Share' ? 'Getting the link…' : 'Share'}</BigButton>
        </div>
      )}>
      <div className="space-y-4">
        <div>
          <Thumb p={p} size="sheet" />
          { }
          {p.photo && !p.ownPhoto && <div className="mt-1.5 text-center text-[12px] text-[var(--text-4)]">Picture of the range — the exact item may differ in size or colour.</div>}
          <ProductMedia code={p.code} name={p.name} />
        </div>
        <div>
          <div className="font-[family-name:var(--f-display)] text-[20px] font-semibold leading-tight text-[var(--text)]">{p.name}</div>
          <div className="mt-1 text-[13px] text-[var(--text-3)]">{[sheetName, p.section && label(p.section) !== sheetName ? label(p.section) : null].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="flex items-end justify-between rounded-[var(--r-lg)] bg-[var(--accent-soft-2)] px-4 py-3">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-text)]">RLP{p.unit ? ` per ${p.unit.toLowerCase()}` : ''}</div>
            <Price p={p} big />
          </div>
        </div>
        { }
        {stock && stock.length > 0 && (
          <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)]">
            <div className="flex items-baseline justify-between bg-[var(--surface-2)] px-3 py-2 text-[12.5px] font-semibold text-[var(--text-3)]"><span>In stock</span><span className="tabular-nums">{qtyText(stockTotal(stock))}</span></div>
            {stock.map((l) => (
              <div key={`${l.firm}:${l.name}`} className="flex items-baseline justify-between gap-3 border-t border-[var(--border-soft)] px-3 py-2 text-[13px]">
                <span className="min-w-0"><span className="block break-words text-[var(--text)]">{l.name}</span><span className="block break-words text-[11.5px] text-[var(--text-4)]">{l.firm}</span>{l.godowns && <><GodownChips parts={godownParts(l.godowns, l.firm)} /><span className="block text-[11px] text-[var(--text-4)]">{godownAsOf(l.godownsAt)}</span></>}</span>
                <span className={`shrink-0 font-semibold tabular-nums ${l.qty > 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}`}>{qtyText(l.qty)}</span>
              </div>
            ))}
          </div>
        )}
        {canEdit && (
          <div className="space-y-2">
            <div className="text-[12.5px] text-[var(--text-4)]">{p.ownPhoto ? 'Our own photo is showing.' : p.photo ? 'This is the website picture for this item’s series.' : 'No photo yet.'}</div>
            <div className="grid grid-cols-2 gap-2">
              <BigButton tone="ghost" disabled={!!busy} onClick={() => void take(true)}>{busy === 'photo' ? 'Saving…' : p.ownPhoto ? 'Take a new photo' : 'Take a photo'}</BigButton>
              <BigButton tone="ghost" disabled={!!busy} onClick={() => void take(false)}>From gallery</BigButton>
            </div>
            {p.ownPhoto && <button className="min-h-11 w-full text-[13.5px] font-semibold text-[var(--text-3)]" disabled={!!busy} onClick={() => void remove()}>{busy === 'remove' ? 'Removing…' : 'Remove our photo'}</button>}
          </div>
        )}
        {msg && <div className="text-[13px] text-[var(--text-3)]" role="status">{msg}</div>}
      </div>
    </BottomSheet>
  );
}
