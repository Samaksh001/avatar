import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useCompany } from '../../app/company';
import { rankStockSearch } from '../../../server/lib/stockSearch.mjs';

type Item = { n: string; b: string; c: string; u: string };
type Usual = { n: string; q: number };
type Catalogue = { ok: true; shop: string; company: string; items: Item[]; usual: Usual[]; brands: string[] };
type Cart = Record<string, number>;

const PAGE = 60;
const MY_ITEMS = '__mine__';
const ALL = '__all__';

const tokenFromPath = () => decodeURIComponent(window.location.pathname.replace(/^\/o\//, '').split('/')[0] || '');
const cartKey = (token: string) => `avatar-order-cart:${token.slice(-24)}`;
const readCart = (token: string): Cart => {
  try { const raw = window.localStorage.getItem(cartKey(token)); const parsed = raw ? JSON.parse(raw) : {}; return parsed && typeof parsed === 'object' ? parsed : {}; }
  catch { return {}; }
};
const writeCart = (token: string, cart: Cart) => {
  try { if (Object.keys(cart).length) window.localStorage.setItem(cartKey(token), JSON.stringify(cart)); else window.localStorage.removeItem(cartKey(token)); }
  catch {  }
};
const newRequestId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
const qtyText = (q: number) => (Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100));

async function call<T>(path: string, token: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-avatar-order-link': token, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok === false) {
    const error = new Error(data?.error || 'Something went wrong. Please try again.') as Error & { expired?: boolean };
    error.expired = !!data?.expired || res.status === 401;
    throw error;
  }
  return data as T;
}

function Stepper({ qty, unit, onChange }: { qty: number; unit: string; onChange: (q: number) => void }) {
  const [text, setText] = useState(qtyText(qty));
  useEffect(() => { setText(qtyText(qty)); }, [qty]);
  const commit = (value: string) => { const n = Number(value); onChange(Number.isFinite(n) && n > 0 ? Math.min(n, 100000) : 0); };
  return (
    <div className="flex items-center gap-1" aria-label={`Quantity in ${unit}`}>
      <button type="button" className="grid h-9 w-9 place-items-center rounded-full border border-[var(--border)] text-lg font-semibold text-[var(--text)]" onClick={() => onChange(Math.max(0, qty - 1))} aria-label="One less">−</button>
      <input inputMode="decimal" className="h-9 w-14 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-center text-sm font-semibold tabular-nums text-[var(--text)]"
        value={text} onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      <button type="button" className="grid h-9 w-9 place-items-center rounded-full bg-[var(--accent)] text-lg font-semibold text-white" onClick={() => onChange(qty + 1)} aria-label="One more">+</button>
    </div>
  );
}

function ItemRow({ item, qty, hint, addQty = 1, onChange }: { item: Item; qty: number; hint?: string; addQty?: number; onChange: (q: number) => void }) {
  return (
    <li className="flex items-center gap-3 border-b border-[var(--border-soft)] px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-medium leading-snug text-[var(--text)]">{item.n}</p>
        <p className="mt-0.5 break-words text-xs text-[var(--text-4)]">{hint ? `${hint} · ` : ''}{item.c} · {item.u}</p>
      </div>
      {qty > 0
        ? <Stepper qty={qty} unit={item.u} onChange={onChange} />
        : <button type="button" className="h-9 shrink-0 rounded-full border border-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent)]" onClick={() => onChange(addQty)}>Add</button>}
    </li>
  );
}

export function OrderLinkPage() {
  const token = useMemo(tokenFromPath, []);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [loadError, setLoadError] = useState<{ text: string; expired: boolean } | null>(null);
  const [cart, setCart] = useState<Cart>(() => readCart(token));
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [shelf, setShelf] = useState<string>(ALL);
  const [shown, setShown] = useState(PAGE);
  const [reviewing, setReviewing] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const requestId = useRef<string>(newRequestId());

  useEffect(() => {
    document.title = `Order · ${useCompany.getState().profile.app.name}`;
    if (!token) { setLoadError({ text: 'This order link is not complete. Open it again from WhatsApp.', expired: false }); return; }
    call<Catalogue>('/api/public/order-link/catalogue', token)
      .then((data) => { setCatalogue(data); if (data.usual.length) setShelf(MY_ITEMS); })
      .catch((error: Error & { expired?: boolean }) => setLoadError({ text: error.message, expired: !!error.expired }));
  }, [token]);
  useEffect(() => { writeCart(token, cart); }, [token, cart]);
  useEffect(() => { const t = window.setTimeout(() => setDebounced(query), 150); return () => window.clearTimeout(t); }, [query]);
  useEffect(() => { setShown(PAGE); }, [debounced, shelf]);

  const byName = useMemo(() => new Map((catalogue?.items || []).map((i) => [i.n, i])), [catalogue]);
  const lastQty = useMemo(() => new Map((catalogue?.usual || []).map((u) => [u.n, u.q])), [catalogue]);
  const list = useMemo<Item[]>(() => {
    if (!catalogue) return [];
    if (debounced.trim()) {
      const rows = catalogue.items.map((i) => ({ name: i.n, group: `${i.b} ${i.c}`, item: i }));
      return rankStockSearch(rows, debounced, { limit: 200 }).map((r) => r.item);
    }
    if (shelf === MY_ITEMS) return catalogue.usual.map((u) => byName.get(u.n)).filter(Boolean) as Item[];
    if (shelf === ALL) return catalogue.items;
    return catalogue.items.filter((i) => i.b === shelf);
  }, [catalogue, debounced, shelf, byName]);

  const setQty = (name: string, qty: number) => setCart((cur) => {
    const next = { ...cur };
    if (qty > 0) next[name] = Math.round(qty * 100) / 100; else delete next[name];
    return next;
  });
  const lines = Object.entries(cart).filter(([name, q]) => q > 0 && byName.has(name));
  const unknownInCart = Object.keys(cart).filter((name) => catalogue && !byName.has(name));

  async function send() {
    setSending(true); setSendError(null);
    try {
      const res = await call<{ orderNumber: string }>('/api/public/order-link/place', token, {
        requestId: requestId.current, note, items: lines.map(([name, qty]) => ({ name, qty })),
      });
      setSent(res.orderNumber); setCart({}); setNote(''); setReviewing(false);
      requestId.current = newRequestId();
    } catch (error) {
      setSendError((error as Error).message);
    } finally { setSending(false); }
  }

  if (loadError) {
    return (
      <main className="mx-auto grid min-h-screen max-w-lg place-items-center bg-[var(--bg)] px-6 text-center">
        <div>
          <p className="text-lg font-semibold text-[var(--text)]">{loadError.expired ? 'This link has expired' : 'This page could not open'}</p>
          <p className="mt-2 text-sm text-[var(--text-3)]">{loadError.text}</p>
        </div>
      </main>
    );
  }
  if (!catalogue) {
    return <main className="mx-auto grid min-h-screen max-w-lg place-items-center bg-[var(--bg)] text-sm text-[var(--text-3)]">Loading your product list…</main>;
  }
  if (sent) {
    return (
      <main className="mx-auto grid min-h-screen max-w-lg place-items-center bg-[var(--bg)] px-6 text-center">
        <div>
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[var(--ok-bg)] text-2xl text-[var(--ok)]">✓</div>
          <p className="mt-4 text-xl font-semibold text-[var(--text)]">Order sent</p>
          <p className="mt-1 text-sm text-[var(--text-3)]">Order {sent} for {catalogue.shop}</p>
          <p className="mt-3 text-sm text-[var(--text-3)]">Avatar will check it and confirm on WhatsApp.</p>
          <button type="button" className="btn-outline mt-6 px-5 py-2 text-sm" onClick={() => setSent(null)}>Place another order</button>
        </div>
      </main>
    );
  }

  const shelves = [
    ...(catalogue.usual.length ? [{ key: MY_ITEMS, label: 'My items' }] : []),
    { key: ALL, label: 'All' },
    ...catalogue.brands.slice(0, 24).map((b) => ({ key: b, label: b })),
  ];

  return (
    <main className="mx-auto min-h-screen max-w-lg bg-[var(--bg)] pb-28">
      <header className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="px-4 pb-2 pt-3">
          <p className="text-[11px] font-semibold text-[var(--accent)]">{catalogue.company}</p>
          <h1 className="break-words text-base font-semibold text-[var(--text)]">Order for {catalogue.shop}</h1>
        </div>
        <div className="px-4 pb-2">
          <input type="search" className="input w-full text-[15px]" placeholder="Search items, codes or brands" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search items" />
        </div>
        {!debounced.trim() && (
          <nav className="flex gap-2 overflow-x-auto px-4 pb-3" aria-label="Browse">
            {shelves.map((s) => (
              <button key={s.key} type="button" onClick={() => setShelf(s.key)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${shelf === s.key ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] text-[var(--text-3)]'}`}>
                {s.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      {list.length === 0
        ? <p className="px-6 py-10 text-center text-sm text-[var(--text-3)]">{debounced.trim() ? `Nothing matches "${debounced.trim()}". Try a shorter word or the item code.` : 'No items here.'}</p>
        : (
          <ul className="bg-[var(--surface)]">
            {list.slice(0, shown).map((item) => (
              <ItemRow key={item.n} item={item} qty={cart[item.n] || 0}
                hint={lastQty.has(item.n) ? `Last time ${qtyText(lastQty.get(item.n) || 0)}` : undefined}
                addQty={lastQty.get(item.n) || 1}
                onChange={(q) => setQty(item.n, q)} />
            ))}
          </ul>
        )}
      {list.length > shown && (
        <div className="p-4 text-center">
          <button type="button" className="btn-outline px-5 py-2 text-sm" onClick={() => setShown((n) => n + PAGE)}>Show more ({list.length - shown} left)</button>
        </div>
      )}

      {lines.length > 0 && !reviewing && (
        <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <button type="button" className="btn-primary flex w-full items-center justify-between px-4 py-3 text-[15px]" onClick={() => setReviewing(true)}>
            <span>{lines.length} item{lines.length === 1 ? '' : 's'}</span><span>Review order →</span>
          </button>
        </div>
      )}

      {reviewing && (
        <div className="fixed inset-0 z-30 flex justify-center bg-black/30" role="dialog" aria-modal="true" aria-label="Review order">
          <div className="flex h-full w-full max-w-lg flex-col bg-[var(--bg)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <h2 className="text-base font-semibold text-[var(--text)]">Your order · {lines.length} item{lines.length === 1 ? '' : 's'}</h2>
              <button type="button" className="text-sm font-semibold text-[var(--accent)]" onClick={() => setReviewing(false)}>Add more</button>
            </div>
            <ul className="flex-1 overflow-y-auto bg-[var(--surface)]">
              {lines.map(([name, qty]) => {
                const item = byName.get(name)!;
                return <ItemRow key={name} item={item} qty={qty} onChange={(q) => setQty(name, q)} />;
              })}
            </ul>
            <div className="space-y-3 border-t border-[var(--border)] bg-[var(--surface)] p-4">
              {unknownInCart.length > 0 && <p className="text-xs text-[var(--text-3)]">{unknownInCart.length} item{unknownInCart.length === 1 ? ' is' : 's are'} no longer on the list and will not be sent.</p>}
              <textarea className="input w-full text-sm" rows={2} maxLength={500} placeholder="Note for Avatar (optional), e.g. send by Tuesday" value={note} onChange={(e) => setNote(e.target.value)} />
              <p className="text-xs text-[var(--text-4)]">Avatar will check prices and stock and confirm on WhatsApp.</p>
              {sendError && <p className="rounded-lg bg-[var(--bad-bg)] p-2 text-sm text-[var(--bad)]">{sendError}</p>}
              <button type="button" className="btn-primary w-full py-3 text-[15px]" disabled={sending || !lines.length} onClick={() => void send()}>{sending ? 'Sending…' : 'Send order'}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
