import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BottomSheet } from '../mobile/ui';
import { api, SignedOut, type CatItem, type Catalogue, type Learn, type LearnFamily } from './api';
import { useCart } from './cart';
import { ErrorCard, loadLearn, PhotoViewer, rememberPrices, useLazyPrices, fmtRate, SafeImg } from './shared';
import { useLang, useT } from './lang';
import { ownBrand, useCompany } from '../app/company';

/** The company's own website, or nothing when it has none. */
const site = () => useCompany.getState().profile.company.website.replace(/\/+$/, '');

interface CatalogCtx {
  cat: Catalogue | null;
  learn: Learn | null;
  byName: Map<string, CatItem>;
  famBySlug: Map<string, LearnFamily>;
  openProduct: (name: string) => void;
  photo: (src: string, alt: string) => void;
  loadError: string;
  loadBusy: boolean;
  retryLoad: () => void;
}
const Ctx = createContext<CatalogCtx | null>(null);
export const useCatalog = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('CatalogProvider missing');
  return c;
};
let catalogPromise: Promise<Catalogue> | null = null;
export function loadCatalogue(force = false) {
  if (!catalogPromise || force) catalogPromise = api.catalogue().catch((e) => { catalogPromise = null; throw e; });
  return catalogPromise;
}
export function CatalogProvider({ children }: { children: React.ReactNode }) {
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [learn, setLearn] = useState<Learn | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ src: string; alt: string } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadBusy, setLoadBusy] = useState(false);
  const retryLoad = useCallback(() => {
    setLoadBusy(true);
    const errs: string[] = [];
    const keep = (e: unknown) => { if (!(e instanceof SignedOut)) errs.push(e instanceof Error ? e.message : 'Could not load.'); };
    void Promise.all([
      loadCatalogue().then((c) => { setCat(c); if (c.usual?.length) rememberPrices(Object.fromEntries(c.usual.map((u) => [u.n, u.p]))); }).catch(keep),
      loadLearn().then(setLearn).catch(keep),
    ]).then(() => { setLoadError(errs[0] || ''); setLoadBusy(false); });
  }, []);
  useEffect(() => { retryLoad(); }, [retryLoad]);
  const byName = useMemo(() => new Map((cat?.items || []).map((i) => [i.n, i])), [cat]);
  const famBySlug = useMemo(() => new Map((learn?.families || []).map((f) => [f.slug, f])), [learn]);
  const value = useMemo<CatalogCtx>(() => ({ cat, learn, byName, famBySlug, openProduct: setOpen, photo: (src, alt) => setViewer({ src, alt }), loadError, loadBusy, retryLoad }), [cat, learn, byName, famBySlug, loadError, loadBusy, retryLoad]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <ProductSheet name={open} onClose={() => setOpen(null)} />
      <PhotoViewer src={viewer?.src || null} alt={viewer?.alt || ''} onClose={() => setViewer(null)} />
    </Ctx.Provider>
  );
}

export function CatalogError() {
  const { loadError, loadBusy, retryLoad } = useCatalog();
  const t = useT();
  if (!loadError) return null;
  return <ErrorCard title={t('Could not load the product list')} detail={loadError} onRetry={retryLoad} busy={loadBusy} />;
}

export const itemPicture = (i: CatItem | undefined, _fam?: LearnFamily) => i?.p || null;
export const photosFirst = (items: CatItem[]) => [...items.filter((i) => i.p), ...items.filter((i) => !i.p)];
export const isStudio = (src: string | null) => /^\/rp\/\d/.test(src || '');

export function Price({ value, unit, big }: { value: number | undefined; unit?: string; big?: boolean }) {
  const t = useT();
  if (value == null) return <span className="text-[12px] text-[var(--text-4)]">{t('Price…')}</span>;
  if (!(value > 0)) return <span className="text-[12px] text-[var(--text-3)]">{t('Rate on bill')}</span>;
  return (
    <span className="whitespace-nowrap">
      <span className={`r-price ${big ? 'text-[26px]' : 'text-[16px]'}`}>{fmtRate(value)}</span>
      <span className={`ml-0.5 text-[var(--text-4)] ${big ? 'text-[13px]' : 'text-[11px]'}`}>{unit ? `/${unit.replace(/\.$/, '')}` : ''} + GST</span>
    </span>
  );
}

const MOST = 100000; 
function QtyBox({ qty, onQty, className }: { qty: number; onQty: (n: number) => void; className: string }) {
  const t = useT();
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(qty);
  return (
    <input value={shown} inputMode="numeric" aria-label={t('Quantity')} onFocus={(e) => e.target.select()}
      style={{ width: `${Math.max(3, shown.length + 1.5)}ch` }}
      onChange={(e) => { const raw = e.target.value.replace(/\D/g, ''); const n = Math.min(MOST, Number(raw)); setText(raw ? String(n) : ''); if (raw && n > 0) onQty(n); }}
      onBlur={() => { if (text !== null && text !== '' && Number(text) === 0) onQty(0); setText(null); }}
      className={className} />
  );
}

export function QtyControl({ item, price, size = 'md', full }: { item: CatItem; price: number | undefined; size?: 'md' | 'lg'; full?: boolean }) {
  const t = useT();
  const cart = useCart();
  const qty = cart.qtyOf(item.n);
  const [pop, setPop] = useState(0);
  const set = (n: number) => { cart.set({ name: item.n, unit: item.u, rate: price || 0 }, Math.max(0, n)); setPop((p) => p + 1); };
  const h = size === 'lg' ? 'h-12 text-[16px]' : 'h-10 text-[14px]';
  if (!qty) {
    return <button type="button" onClick={(e) => { e.stopPropagation(); set(1); }} className={`r-press ${h} ${full ? 'w-full' : ''} rounded-full bg-[var(--accent)] px-4 font-bold text-white shadow-[0_4px_12px_-4px_var(--accent)]`} aria-label={t('Add {n}', { n: item.n })}>{t('Add')}</button>;
  }
  return (
    <div key={pop} className={`r-pop ${h} ${full ? 'w-full justify-between' : ''} flex items-center overflow-hidden rounded-full bg-[var(--accent)] font-bold text-white`} onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => set(qty - 1)} className="h-full min-w-10 px-3" aria-label={t('One less')}>−</button>
      <QtyBox qty={qty} onQty={(n) => cart.set({ name: item.n, unit: item.u, rate: price || 0 }, n)} className="r-num h-full min-w-10 bg-transparent text-center text-white outline-none" />
      <button type="button" onClick={() => set(qty + 1)} className="h-full min-w-10 px-3" aria-label={t('One more')}>+</button>
    </div>
  );
}

function CardAdd({ item, price }: { item: CatItem; price: number | undefined }) {
  const t = useT();
  const cart = useCart();
  const qty = cart.qtyOf(item.n);
  const [pop, setPop] = useState(0);
  const set = (n: number) => { cart.set({ name: item.n, unit: item.u, rate: price || 0 }, Math.max(0, n)); setPop((p) => p + 1); };
  if (!qty) {
    return (
      <button type="button" aria-label={t('Add {n}', { n: item.n })} onClick={(e) => { e.stopPropagation(); set(1); }}
        className="r-press absolute bottom-2 right-2 z-10 grid h-10 min-w-10 place-items-center rounded-full border border-[var(--accent)] bg-white px-3 text-[13px] font-extrabold text-[var(--accent)] shadow-[0_6px_14px_-6px_rgba(0,0,0,.35)]">{t('ADD')}</button>
    );
  }
  return (
    <div key={pop} onClick={(e) => e.stopPropagation()} className="r-pop absolute bottom-2 right-2 z-10 flex h-10 items-center overflow-hidden rounded-full bg-[var(--accent)] text-[14px] font-extrabold text-white shadow-[0_6px_16px_-6px_var(--accent)]">
      <button type="button" onClick={() => set(qty - 1)} className="h-full min-w-10 px-2.5" aria-label={t('One less')}>−</button>
      <QtyBox qty={qty} onQty={(n) => cart.set({ name: item.n, unit: item.u, rate: price || 0 }, n)} className="r-num min-w-9 bg-transparent text-center text-white outline-none" />
      <button type="button" onClick={() => set(qty + 1)} className="h-full min-w-10 px-2.5" aria-label={t('One more')}>+</button>
    </div>
  );
}

const CCT: { re: RegExp; label: string; halo: string; dot: string }[] = [
  { re: /\b(2[5-9]\d\d|3[0-4]\d\d)\s*k\b|\b(2\.?7|3)\s*k\b|warm\s*white|\bww\b|yellow\s*light/i, label: 'Warm', halo: 'rgba(255,190,100,.42)', dot: '#f2a531' },
  { re: /\b(3[5-9]\d\d|4[0-5]\d\d)\s*k\b|\b4\s*k\b|neutral|natural\s*white|\bnw\b/i, label: 'Neutral', halo: 'rgba(255,236,200,.5)', dot: '#f3dfb4' },
  { re: /\b([5-7]\d\d\d)\s*k\b|\b(5|5\.7|6|6\.5)\s*k\b|cool\s*(day)?\s*light|cool\s*white|day\s*light|\bcw\b|\bcdl\b/i, label: 'Cool', halo: 'rgba(150,195,255,.42)', dot: '#7fb3ff' },
];
const COLOURS: { re: RegExp; label: string; halo: string; dot: string }[] = [
  { re: /\brgb\b|multi\s*colou?r|colou?r\s*changing/i, label: 'RGB', halo: 'conic-gradient(from 0deg, rgba(255,90,90,.32), rgba(90,200,120,.32), rgba(90,140,255,.32), rgba(255,90,90,.32))', dot: 'linear-gradient(90deg,#ff5a5a,#5ac878,#5a8cff)' },
  { re: /\bred\b/i, label: 'Red', halo: 'rgba(255,90,90,.34)', dot: '#ff5a5a' },
  { re: /\bgreen\b/i, label: 'Green', halo: 'rgba(80,200,120,.34)', dot: '#45c06f' },
  { re: /\bblue\b/i, label: 'Blue', halo: 'rgba(90,140,255,.34)', dot: '#5a8cff' },
  { re: /\bpink\b/i, label: 'Pink', halo: 'rgba(255,120,190,.32)', dot: '#ff78be' },
  { re: /\b(golden|amber)\b/i, label: 'Golden', halo: 'rgba(255,190,80,.38)', dot: '#ffb84d' },
];
export function variantLook(name: string) {
  const watt = Number((name.match(/(\d+(?:\.\d+)?)\s*w(?:att)?\b/i) || [])[1]) || null;
  const scale = watt ? 0.58 + 0.42 * Math.min(1, Math.max(0, Math.log(watt / 2) / Math.log(60))) : 1;
  const tone = COLOURS.find((c) => c.re.test(name)) || CCT.find((c) => c.re.test(name)) || null;
  return { watt, scale, tone };
}

export function NoPhoto({ item, big }: { item: CatItem; big?: boolean }) {
  const code = codeOf(item.n);
  const word = shortName(item.n).split(/\s+/).find((w) => /[a-z]{3,}/i.test(w)) || 'Avatar';
  return (
    <div className="relative z-[1] flex h-full w-full flex-col items-center justify-center gap-1 text-center">
      <svg viewBox="0 0 24 24" width={big ? 46 : 30} height={big ? 46 : 30} fill="none" stroke="currentColor" strokeWidth="1.6" className="text-[var(--accent)] opacity-70" aria-hidden>
        <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3Z" />
      </svg>
      <span className={`r-h leading-none text-[var(--text-2)] ${big ? 'text-[20px]' : 'text-[13px]'}`}>{word}</span>
      {code && <span className="r-num text-[10.5px] font-semibold text-[var(--text-4)]">#{code}</span>}
    </div>
  );
}

export function ProductCard({ item, price, wide }: { item: CatItem; price: number | undefined; wide?: boolean; tone?: number }) {
  const { openProduct, famBySlug } = useCatalog();
  const t = useT();
  const cart = useCart();
  const lit = cart.qtyOf(item.n) > 0;
  const pic = itemPicture(item, item.f ? famBySlug.get(item.f) : undefined);
  const look = variantLook(item.n);
  return (
    <div role="button" tabIndex={0} onClick={() => openProduct(item.n)} onKeyDown={(e) => { if (e.key === 'Enter') openProduct(item.n); }}
      className={`r-press flex flex-col text-left ${wide ? 'w-[150px]' : ''} ${lit ? 'r-lit' : ''}`}>
      <div className="r-bulb relative aspect-square overflow-hidden rounded-[18px]" style={look.tone ? ({ ['--halo' as any]: look.tone.halo } as React.CSSProperties) : undefined}>
        <SafeImg src={pic} alt="" loading="lazy" className={isStudio(pic) ? 'h-full w-full object-cover' : 'r-img h-full w-full p-3 mix-blend-multiply transition-transform'} style={isStudio(pic) ? { transform: `scale(${1 + (look.scale - 0.58) * 0.4})` } : { transform: `scale(${look.scale})` }} fallback={<NoPhoto item={item} />} />
        <div className="absolute left-2 top-2 z-10 flex flex-wrap gap-1">
          {look.watt && <span className="r-num rounded-full bg-[var(--ink-card)] px-2 py-0.5 text-[10.5px] font-bold text-white ring-1 ring-white/40">{look.watt}W</span>}
          {look.tone && <span className="flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-2)] shadow-[0_1px_2px_rgba(0,0,0,.12)]"><i className="h-2 w-2 rounded-full" style={{ background: look.tone.dot }} />{t(look.tone.label)}</span>}
          {item.a === 0 && <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-[var(--text-3)]">{t('Soon')}</span>}
        </div>
        <CardAdd item={item} price={price} />
      </div>
      <div className="px-0.5 pt-2">
        <div className="break-words min-h-[34px] text-[13px] font-semibold leading-[1.3] text-[var(--text)]">{shortName(item.n)}</div>
        <div className="mt-1"><Price value={price} unit={item.u} /></div>
      </div>
    </div>
  );
}
export function ProductGrid({ items, limit = 40 }: { items: CatItem[]; limit?: number }) {
  const shown = photosFirst(items).slice(0, limit);
  const prices = useLazyPrices(shown.map((i) => i.n));
  return <div className="grid grid-cols-2 gap-x-3 gap-y-4">{shown.map((i, k) => <ProductCard key={i.n} item={i} price={prices[i.n]} />)}</div>;
}
export function ProductStrip({ items, clean }: { items: CatItem[]; clean?: boolean }) {
  const { famBySlug } = useCatalog();
  const prices = useLazyPrices(items.map((i) => i.n));
  const shown = clean ? items.filter((i) => itemPicture(i, i.f ? famBySlug.get(i.f) : undefined) && (prices[i.n] === undefined || prices[i.n] >= 10)) : items;
  if (!shown.length) return null;
  return <div className="r-scroll-x">{shown.map((i) => <ProductCard key={i.n} item={i} price={prices[i.n]} wide />)}</div>;
}
export function ProductRow({ item, price, sub }: { item: CatItem; price: number | undefined; sub?: React.ReactNode }) {
  const { openProduct, famBySlug } = useCatalog();
  const pic = itemPicture(item, item.f ? famBySlug.get(item.f) : undefined);
  return (
    <div role="button" tabIndex={0} onClick={() => openProduct(item.n)} className="flex items-center gap-3 px-3 py-2.5 active:bg-[var(--surface-3)]">
      <div className="r-bulb grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[12px]"><SafeImg src={pic} alt="" loading="lazy" className={isStudio(pic) ? 'h-full w-full object-cover' : 'r-img h-full w-full p-1 mix-blend-multiply'} fallback={<NoPhoto item={item} />} /></div>
      <div className="min-w-0 flex-1">
        <div className="break-words text-[13.5px] font-semibold leading-snug">{shortName(item.n)}</div>
        <div className="mt-0.5 text-[12px] text-[var(--text-3)]">{sub ?? <Price value={price} unit={item.u} />}</div>
      </div>
      <QtyControl item={item} price={price} />
    </div>
  );
}
export const tidy = (s: string) => (/[a-z]/.test(s) ? s : s.split(/(\s+)/).map((w) => (/\d/.test(w) || w.length <= 2 ? w.toUpperCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(''));
export const shortName = (n: string) => tidy(String(n).replace(/^\s*\d{5}\s+/, '').replace(/\s+avatar\s*$/i, '').trim() || n);
export const codeOf = (n: string) => (String(n).match(/^\s*(\d{5})\b/) || [])[1] || '';

export async function shareWithCustomer({ title, text, url }: { title: string; text: string; url?: string }) {
  const body = [text, url].filter(Boolean).join('\n');
  try {
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string; url?: string }) => Promise<void> };
    if (nav.share) { await nav.share({ title, text, url }); return; }
  } catch {  }
  window.open(`https://wa.me/?text=${encodeURIComponent(body)}`, '_blank');
}
export function ShareButton({ title, text, url, label }: { title: string; text: string; url?: string; label?: string }) {
  const t = useT();
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); void shareWithCustomer({ title, text, url }); }}
      className="r-press flex h-11 items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-[14px] font-semibold text-[var(--text)]">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="#25D366" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3Z" /></svg>
      {label || t('Share with customer')}
    </button>
  );
}

function ProductSheet({ name, onClose }: { name: string | null; onClose: () => void }) {
  const { byName, famBySlug, learn, openProduct, photo } = useCatalog();
  const { t, hindi } = useLang();
  const nav = useNavigate();
  const cart = useCart();
  const item = name ? byName.get(name) : undefined;
  const fam = item?.f ? famBySlug.get(item.f) : undefined;
  const siblings = useMemo(() => {
    if (!item) return [] as CatItem[];
    const all = [...byName.values()].filter((i) => i.n !== item.n && ((item.g && i.g === item.g) || (!item.g && item.f && i.f === item.f)));
    return all.slice(0, 10);
  }, [item, byName]);
  const prices = useLazyPrices(item ? [item.n, ...siblings.map((s) => s.n)] : []);
  const qa = useMemo(() => (fam && learn ? learn.answers.filter((a) => a.fams?.includes(fam.slug)).slice(0, 4) : []), [fam, learn]);
  const [openQ, setOpenQ] = useState<number | null>(null);
  useEffect(() => setOpenQ(null), [name]);
  const pic = itemPicture(item, fam);
  const gallery = [pic].filter(Boolean) as string[];
  return (
    <BottomSheet open={!!item} onClose={onClose} title={item ? (item.o ? ownBrand() : item.b) : ''}
      footer={item ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><Price value={prices[item.n]} unit={item.u} big /></div>
          <QtyControl item={item} price={prices[item.n]} size="lg" />
          {cart.lines.length > 0 && <button type="button" onClick={() => { onClose(); nav('/r/orders?tab=cart'); }} className="r-press h-12 rounded-full bg-[var(--ink-card)] px-4 text-[14px] font-bold text-white">{t('Cart')} {cart.lines.length}</button>}
        </div>
      ) : undefined}>
      {item && (
        <div className="space-y-4 pb-2">
          <div className="r-scroll-x">
            {(gallery.length ? gallery : ['']).map((src, i) => (
              <button key={i} type="button" onClick={() => src && photo(src, item.n)} className={`overflow-hidden rounded-[var(--r-xl)] bg-white ${i === 0 ? 'h-60 w-[78%]' : 'h-60 w-[46%]'}`}>
                <SafeImg src={src} alt={`${item.n} ${i + 1}`} className="r-img h-full w-full p-3" fallback={<div className="r-bulb h-full"><NoPhoto item={item} big /></div>} />
              </button>
            ))}
          </div>
          <div>
            <div className="r-h text-[21px] leading-tight">{shortName(item.n)}</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-[12px]">
              {codeOf(item.n) && <span className="rounded-full bg-[var(--surface-3)] px-2.5 py-1 font-semibold text-[var(--text-2)]">{t('Code {n}', { n: codeOf(item.n) })}</span>}
              {fam && <span className="rounded-full bg-[var(--surface-3)] px-2.5 py-1 text-[var(--text-2)]">{fam.name}</span>}
              {item.g && <span className="rounded-full bg-[var(--surface-3)] px-2.5 py-1 text-[var(--text-2)]">{item.g}</span>}
              {item.a === 0 && <span className="rounded-full bg-[var(--warn-bg)] px-2.5 py-1 font-semibold text-[var(--warn)]">{t('Coming soon')}</span>}
            </div>
          </div>
          {fam && <p className="text-[14px] leading-relaxed text-[var(--text-2)]">{fam.line} {fam.body}</p>}
          <div className="grid grid-cols-2 gap-2">
            <ShareButton title={shortName(item.n)} text={`${item.o ? `${ownBrand()} ` : ''}${shortName(item.n)}${fam ? ` — ${fam.line}` : ''}`} url={site() ? (item.w ? `${site()}/look/${item.w}/` : site()) : undefined} />
            <button type="button" onClick={() => { onClose(); nav(`/r/ask?q=${encodeURIComponent(`${shortName(item.n)}: is ke baare mein batao, kahan use hota hai?`)}`); }}
              className="r-press h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-[14px] font-semibold">{t('Ask about it')}</button>
          </div>
          {siblings.length > 0 && (
            <div>
              <div className="r-eyebrow mb-2">{item.g ? t('More in {n}', { n: item.g }) : t('More like this')}</div>
              <div className="r-card divide-y divide-[var(--border-soft)] overflow-hidden">
                {siblings.map((s) => (
                  <div key={s.n} role="button" tabIndex={0} onClick={() => openProduct(s.n)} className="flex items-center gap-3 px-3 py-2 active:bg-[var(--surface-3)]">
                    <div className="min-w-0 flex-1 text-[13px] font-medium leading-snug">{shortName(s.n)}</div>
                    <Price value={prices[s.n]} unit={s.u} />
                    <QtyControl item={s} price={prices[s.n]} />
                  </div>
                ))}
              </div>
            </div>
          )}
          {qa.length > 0 && (
            <div>
              <div className="r-eyebrow mb-2">{t('Customers ask')}</div>
              <div className="r-card divide-y divide-[var(--border-soft)] overflow-hidden">
                {qa.map((a, i) => (
                  <button key={a.q} type="button" onClick={() => setOpenQ(openQ === i ? null : i)} className="block w-full px-3 py-2.5 text-left">
                    <div className="text-[13.5px] font-semibold">{a.q}</div>
                    {openQ === i && <div className="mt-1 text-[13px] leading-relaxed text-[var(--text-2)]">{hindi && a.hi ? a.hi : <>{a.a}<div className="mt-1 text-[var(--text-3)]">{a.hi}</div></>}</div>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}

const STAGES = ['Under review', 'Confirmed', 'Dispatched', 'Delivered'] as const;
export function OrderTimeline({ stage }: { stage: string }) {
  const { t, hindi } = useLang();
  if (stage === 'Cancelled') return <div className="text-[12.5px] font-semibold text-[var(--bad)]">{t('Cancelled')}</div>;
  const at = Math.max(0, STAGES.indexOf(stage as (typeof STAGES)[number]));
  const label = [hindi ? 'मिल गया' : 'Received', t('Confirmed'), t('On the way'), t('Delivered')];
  return (
    <div className="flex items-center gap-1" aria-label={`${t('Order')}: ${t(stage)}`}>
      {label.map((l, i) => (
        <React.Fragment key={l}>
          <div className="flex flex-col items-center gap-1">
            <span className={`grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold ${i <= at ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface-3)] text-[var(--text-4)]'}`}>{i < at ? '✓' : i + 1}</span>
            <span className={`text-[10.5px] ${i === at ? 'font-bold text-[var(--text)]' : 'text-[var(--text-4)]'}`}>{l}</span>
          </div>
          {i < label.length - 1 && <span className={`mb-4 h-[2px] flex-1 rounded ${i < at ? 'bg-[var(--accent)]' : 'bg-[var(--surface-3)]'}`} />}
        </React.Fragment>
      ))}
    </div>
  );
}

export function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="mb-2 mt-1 flex items-end justify-between">
      <h2 className="r-h text-[18px]">{title}</h2>
      {action && <button type="button" onClick={onAction} className="text-[13px] font-semibold text-[var(--accent-text)]">{action}</button>}
    </div>
  );
}

export function useOpenFamily() {
  const nav = useNavigate();
  return useCallback((slug: string) => nav(`/r/products?fam=${slug}`), [nav]);
}
