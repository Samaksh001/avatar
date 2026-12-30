import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BottomSheet, EmptyState, FilterChips, InlineError, MCard, Pill, SearchBar, SectionTitle, Skeleton, Stepper } from '../mobile/ui';
import { inr } from '../utils/format';
import { api, type CatItem, type Catalogue, type Learn, type LearnFamily, type Promo } from './api';
import { useCart } from './cart';
import { ProductGrid, loadCatalogue, photosFirst } from './kit';
import { CounterBar } from './counter';
import { useLang } from './lang';
import { ownBrand } from '../app/company';
import { canOrder, LangToggle, LetterTile, loadLearn, PhotoViewer, PriceText, rememberPrices, SafeImg, Thumb, useLazyPrices, useLoad, type SignedOutFn } from './shared';
import { rankItems } from './search';
import { findClosest, type Found } from './find';
import { FoundNote } from './foundNote';

type View = 'avatar' | 'usual';
const groupSlug = (c: string) => `cat:${c || 'Other'}`;
const groupFamily = (c: string): LearnFamily => ({ slug: groupSlug(c), division: '', name: c || 'Other items', line: '', body: '', uses: [], keywords: [], image: null, gallery: [] });
const DIVISION_ORDER = ['lighting', 'switches', 'fans-appliances', 'wires-pipes'];

function ItemRow({ item, price, onPhoto }: { item: CatItem; price: number | undefined; onPhoto: (src: string, alt: string) => void }) {
  const cart = useCart();
  const qty = cart.qtyOf(item.n);
  const ok = canOrder(item);
  return (
    <div className="flex items-center gap-3 border-b border-[var(--border)] px-3 py-2.5 last:border-b-0">
      <Thumb item={item} onOpen={(src) => onPhoto(src, item.n)} />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold leading-snug">{item.n}{item.o ? <span className="ml-1.5 align-middle"><Pill tone="purple">{ownBrand()}</Pill></span> : null}</div>
        <div className="mt-0.5 text-[12.5px]"><PriceText price={price} unit={item.u} />{!ok && <span className="text-[var(--text-4)]"> · coming soon</span>}</div>
      </div>
      {qty > 0
        ? <Stepper max={100000} value={qty} onChange={(n) => cart.set({ name: item.n, unit: item.u, rate: price || 0 }, n)} />
        : <button type="button" onClick={() => cart.set({ name: item.n, unit: item.u, rate: price || 0 }, 1)}
            className="shrink-0 rounded-[var(--r-md)] bg-[var(--accent)] px-3.5 py-2 text-[13px] font-bold text-white active:opacity-80">Add</button>}
    </div>
  );
}

function ItemList({ items, onPhoto, limit = 60 }: { items: CatItem[]; onPhoto: (src: string, alt: string) => void; limit?: number }) {
  void onPhoto;
  if (!items.length) return null;
  return (
    <>
      <ProductGrid items={items} limit={limit} />
      {items.length > limit && <p className="pt-1 text-center text-[12px] text-[var(--text-4)]">Showing {limit} of {items.length} · search to narrow</p>}
    </>
  );
}

export function PromoStrip({ promos, onOpen }: { promos: Promo[]; onOpen: (p: Promo) => void }) {
  if (!promos.length) return null;
  return (
    <div className="-mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-1">
      {promos.map((p) => (
        <button key={p.id} type="button" onClick={() => onOpen(p)}
          className="flex w-[78%] max-w-[340px] shrink-0 snap-start items-center gap-3 overflow-hidden rounded-[var(--r-xl)] border border-[var(--border)] bg-[var(--surface)] p-3 text-left active:bg-[var(--surface-3)]">
          <SafeImg src={p.image} alt="" className="h-20 w-20 shrink-0 rounded-[var(--r-lg)] bg-white object-contain" />
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--accent-text)]">{p.kind === 'offer' ? 'Offer' : p.kind === 'news' ? 'New' : 'Featured'}</div>
            <div className="text-[15px] font-bold leading-snug">{p.title}</div>
            {p.body && <div className="mt-0.5 line-clamp-2 text-[12.5px] text-[var(--text-3)]">{p.body}</div>}
          </div>
        </button>
      ))}
    </div>
  );
}

function FamilySheet({ fam, items, learn, onClose, onPhoto }: { fam: LearnFamily | null; items: CatItem[]; learn: Learn | null; onClose: () => void; onPhoto: (src: string, alt: string) => void }) {
  const nav = useNavigate();
  const cart = useCart();
  const [openQ, setOpenQ] = useState<number | null>(null);
  const { hindi, t } = useLang();
  const [find, setFind] = useState('');
  useEffect(() => { setFind(''); }, [fam?.slug]);
  const findWords = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shownItems = findWords.length ? rankItems(items.filter((i) => findWords.every((w) => `${i.n} ${i.g || ''}`.toLowerCase().includes(w))), findWords) : items;
  const qa = useMemo(() => (fam && learn ? learn.answers.filter((a) => a.fams?.includes(fam.slug)).slice(0, 8) : []), [fam, learn]);
  useEffect(() => { setOpenQ(null); }, [fam?.slug]);
  const lines = useMemo(() => {
    const m = new Map<string, CatItem[]>();
    for (const i of shownItems) { const k = i.g || 'Other items'; m.set(k, [...(m.get(k) || []), i]); }
    return [...m.entries()].sort((a, b) => (a[0] === 'Other items' ? 1 : b[0] === 'Other items' ? -1 : b[1].length - a[1].length));
  }, [shownItems]);
  const pics = fam ? [fam.image, ...fam.gallery].filter(Boolean) as string[] : [];
  return (
    <BottomSheet open={!!fam} onClose={onClose} title={fam?.name || ''}
      footer={cart.lines.length ? <button type="button" onClick={() => { onClose(); nav('/r/orders'); }} className="w-full rounded-[var(--r-lg)] bg-[var(--accent)] px-4 py-3 text-[14px] font-bold text-white">{t('Go to cart ({n})', { n: cart.lines.length })}</button> : undefined}>
      {fam && (
        <div className="space-y-4">
          {pics.length > 0 && (
            <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1">
              {pics.map((src, i) => (
                <button key={src} type="button" onClick={() => onPhoto(src, fam.name)} className={`shrink-0 snap-start overflow-hidden rounded-[var(--r-lg)] bg-white ${i === 0 ? 'h-52 w-52' : 'h-52 w-32'}`}>
                  <SafeImg src={src} alt={`${fam.name} ${i + 1}`} className="h-full w-full object-contain" fallback={<LetterTile name={fam.name} className="text-[40px]" />} />
                </button>
              ))}
            </div>
          )}
          <SearchBar value={find} onChange={setFind} placeholder={`Search in ${fam.name}: watt, size, colour…`} />
          {findWords.length > 0 && !shownItems.length && <EmptyState title={`Nothing in ${fam.name} matches "${find}"`} sub="Try fewer words." />}
          {(fam.line || fam.body) && <div>
            {fam.line && <div className="text-[16px] font-bold leading-snug">{fam.line}</div>}
            {fam.body && <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-2)]">{fam.body}</p>}
            {fam.uses.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{fam.uses.map((u) => <span key={u} className="rounded-full bg-[var(--surface-3)] px-2.5 py-1 text-[12px] text-[var(--text-2)]">{u}</span>)}</div>}
          </div>}
          { }
          {shownItems.length ? (
            <div className="space-y-4">
              {lines.length > 1 && (
                <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1">
                  {lines.map(([line, list]) => (
                    <button key={line} type="button" onClick={() => document.getElementById(`line-${fam.slug}-${line}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--text-2)]">{line} · {list.length}</button>
                  ))}
                </div>
              )}
              {lines.map(([line, list]) => (
                <div key={line} id={`line-${fam.slug}-${line}`} className="scroll-mt-2">
                  <SectionTitle>{line} · {list.length} item{list.length === 1 ? '' : 's'}</SectionTitle>
                  <ItemList items={photosFirst(list)} onPhoto={onPhoto} limit={80} />
                </div>
              ))}
            </div>
          ) : !findWords.length ? <EmptyState title={t('Not in your price list yet')} sub={t('Ask Avatar to add it for you.')} /> : null}
          {qa.length > 0 && (
            <div>
              <SectionTitle action={<LangToggle />}>{t('How to choose and use')}</SectionTitle>
              <MCard>{qa.map((a, i) => (
                <button key={a.q} type="button" onClick={() => setOpenQ(openQ === i ? null : i)} className="block w-full border-b border-[var(--border)] px-3 py-2.5 text-left last:border-b-0">
                  <div className="text-[13.5px] font-semibold">{a.q}</div>
                  {openQ === i && <div className="mt-1 text-[13px] leading-relaxed text-[var(--text-2)]">{hindi && a.hi ? a.hi : a.a}</div>}
                </button>
              ))}</MCard>
            </div>
          )}
          <button type="button" onClick={() => { onClose(); nav(`/r/ask?q=${encodeURIComponent(`Tell me about Avatar ${fam.name}: which one should I keep in my shop?`)}`); }}
            className="w-full rounded-[var(--r-lg)] border border-[var(--accent)] px-4 py-3 text-[14px] font-bold text-[var(--accent-text)]">Ask anything about {fam.name}</button>
        </div>
      )}
    </BottomSheet>
  );
}

const USUAL = '__usual__';
export function ProductsScreen({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const cat = useLoad<Catalogue>(() => loadCatalogue(), [], onSignedOut);
  const learnL = useLoad<Learn>(() => loadLearn(), [], onSignedOut);
  const { t, hindi } = useLang();
  const divisionName = (d: { slug: string; name: string }) => { const k = `division:${d.slug}`; const name = t(k); return hindi && name !== k ? name : d.name; };
  const catName = (f: LearnFamily) => (f.slug === groupSlug('') ? t(f.name) : f.name);
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || '');
  const [find, setFind] = useState('');
  const [line, setLine] = useState('');
  const learn = learnL.data;
  const items = useMemo(() => (cat.data?.items || []).filter((i) => i.s), [cat.data]);
  useEffect(() => { if (cat.data?.usual?.length) rememberPrices(Object.fromEntries(cat.data.usual.map((u) => [u.n, u.p]))); }, [cat.data]);

  const byFamily = useMemo(() => {
    const m = new Map<string, CatItem[]>();
    for (const i of items) { const k = i.f || groupSlug(i.c); m.set(k, [...(m.get(k) || []), i]); }
    return m;
  }, [items]);
  const extraGroups = useMemo(() => [...new Set(items.filter((i) => !i.f).map((i) => i.c || 'Other'))].map(groupFamily)
    .sort((a, b) => (byFamily.get(b.slug)?.length || 0) - (byFamily.get(a.slug)?.length || 0)), [items, byFamily]);
  const usual = useMemo(() => { const by = new Map(items.map((i) => [i.n, i])); return (cat.data?.usual || []).map((u) => by.get(u.n)).filter(Boolean) as CatItem[]; }, [items, cat.data]);
  const divisions = useMemo(() => [...(learn?.divisions || []).filter((d) => (learn?.families || []).some((f) => f.division === d.slug && byFamily.has(f.slug))),
    ...(extraGroups.length ? [{ slug: 'more', name: 'More', short: 'More', tagline: '' }] : [])], [learn, byFamily, extraGroups]);
  const famIn = (division: string) => (division === 'more' ? extraGroups : (learn?.families || []).filter((f) => f.division === division && byFamily.has(f.slug))
    .sort((a, b) => byFamily.get(b.slug)!.length - byFamily.get(a.slug)!.length));
  const allFams = useMemo(() => [...(learn?.families || []).filter((f) => byFamily.has(f.slug)), ...extraGroups], [learn, byFamily, extraGroups]);

  const asked = sp.get('fam') || '';
  const askedFam = allFams.find((f) => f.slug === asked);
  const [division, setDivision] = useState('');
  const [fam, setFam] = useState('');
  useEffect(() => {
    if (askedFam) { setDivision(askedFam.division || 'more'); setFam(askedFam.slug); return; }
    if (!division && divisions.length) { setDivision(usual.length ? USUAL : divisions[0].slug); }
  }, [asked, askedFam, divisions.length, usual.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const rail = division === USUAL ? [] : famIn(division);
  const current = division === USUAL ? null : rail.find((f) => f.slug === fam) || rail[0] || null;
  useEffect(() => { setFind(''); setLine(''); }, [current?.slug, division]);

  const typed = q.toLowerCase().split(/\s+/).filter(Boolean);
  const dropSet = new Set(cat.data?.otherBrandWords || []);
  const words = typed.filter((w) => !dropSet.has(w));
  const found = useMemo<Found>(() => {
    const as = (list: CatItem[]): Found => ({ hits: list, note: '', says: '' });
    if (!typed.length) return as([]);
    if (!words.length) return as(items);
    const famName = new Map((learn?.families || []).map((f) => [f.slug, `${f.name} ${f.keywords.join(' ')}`.toLowerCase()]));
    const exact = rankItems(items.filter((i) => { const t = `${i.n} ${i.c} ${i.f ? famName.get(i.f) || '' : ''}`.toLowerCase(); return words.every((w) => t.includes(w)); }), words);
    return exact.length ? as(exact) : findClosest(items, q, cat.data?.otherBrandWords || []);
  }, [items, q, learn]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = found.hits;
  const logged = useRef('');
  useEffect(() => {
    const query = q.trim();
    if (query.length < 3 || !cat.data) return;
    const t = window.setTimeout(() => { if (logged.current === query) return; logged.current = query; api.logSearch(query, hits.length, 'products').catch(() => {}); }, 1500);
    return () => window.clearTimeout(t);
  }, [q, hits.length, cat.data]);

  const list = division === USUAL ? usual : current ? byFamily.get(current.slug) || [] : [];
  const lines = useMemo(() => [...new Set(list.map((i) => i.g).filter(Boolean) as string[])], [list]);
  const findWords = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rankItems(list.filter((i) => (!line || i.g === line) && (!findWords.length || findWords.every((w) => `${i.n} ${i.g || ''}`.toLowerCase().includes(w)))), findWords);
  const pick = (slug: string) => { setFam(slug); if (asked) { sp.delete('fam'); setSp(sp, { replace: true }); } document.getElementById('m-scroll')?.scrollTo({ top: 0, behavior: 'smooth' }); };

  if (cat.loading && !cat.data) return <Skeleton rows={8} />;
  if (cat.error) return <InlineError error={cat.error} onRetry={cat.reload} />;

  return (
    <div className="-mx-3 -mt-3">
      <div className="sticky top-0 z-20 space-y-2.5 bg-[var(--bg)] px-3 pb-2.5 pt-3">
        <SearchBar value={q} onChange={setQ} placeholder={t('Search Avatar: name, code, watt…')} />
        {!words.length && (
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[...(usual.length ? [{ slug: USUAL, name: t('You usually buy') }] : []), ...divisions].map((d) => (
              <button key={d.slug} type="button" onClick={() => { setDivision(d.slug); setFam(''); if (asked) { sp.delete('fam'); setSp(sp, { replace: true }); } }}
                className={`shrink-0 rounded-full px-3.5 py-2 text-[13px] font-bold transition-colors ${division === d.slug ? 'bg-[var(--accent)] text-white shadow-[0_6px_14px_-8px_var(--accent)]' : 'bg-[var(--surface)] text-[var(--text-2)] shadow-[inset_0_0_0_1px_var(--border)]'}`}>
                {d.slug === USUAL ? '★ ' : ''}{divisionName(d)}
              </button>
            ))}
          </div>
        )}
      </div>

      {words.length > 0 ? (
        <div className="px-3 pb-6">
          <div className="mb-2 text-[12.5px] text-[var(--text-3)]">{t(hits.length === 1 ? '{n} product' : '{n} products', { n: hits.length })}</div>
          <FoundNote found={found} />
          {hits.length ? <ProductGrid items={hits} limit={80} /> : (
            <EmptyState title={t('Nothing matches "{q}"', { q })} sub={t('Try fewer words, a code or the wattage. We have noted what you looked for.')} action={
              <button type="button" onClick={() => nav(`/r/ask?q=${encodeURIComponent(hindi ? `${q} chahiye` : `I am looking for ${q}`)}`)} className="rounded-[var(--r-md)] bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-white">{t('Ask Avatar')}</button>} />
          )}
        </div>
      ) : (
        <div className="flex items-start">
          {division !== USUAL && (
            <aside className="sticky top-[118px] max-h-[calc(100vh-250px)] w-[86px] shrink-0 overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {rail.map((f) => {
                const on = current?.slug === f.slug;
                return (
                  <button key={f.slug} type="button" onClick={() => pick(f.slug)} aria-current={on}
                    className={`relative flex w-full flex-col items-center gap-1 px-1.5 py-2.5 text-center ${on ? 'bg-[var(--accent-soft)]' : ''}`}>
                    {on && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[var(--accent)]" />}
                    <span className={`grid h-[52px] w-[52px] place-items-center overflow-hidden rounded-2xl bg-white ${on ? 'shadow-[0_0_0_2px_var(--accent)]' : 'shadow-[inset_0_0_0_1px_var(--border)]'}`}>
                      <SafeImg src={f.image} alt="" loading="lazy" className="h-full w-full object-contain p-1" fallback={<LetterTile name={f.name} className="text-[15px]" />} />
                    </span>
                    <span className={`break-words text-[10.5px] leading-tight ${on ? 'font-bold text-[var(--accent-text)]' : 'font-medium text-[var(--text-3)]'}`}>{catName(f)}</span>
                  </button>
                );
              })}
            </aside>
          )}
          <section className="min-w-0 flex-1 px-3 pb-6 pt-1">
            <div className="mb-2.5 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <h2 className="r-h break-words text-[19px] leading-tight">{division === USUAL ? t('You usually buy') : current ? catName(current) : ''}</h2>
                <div className="text-[12px] text-[var(--text-3)]">{t(shown.length === 1 ? '{n} item' : '{n} items', { n: shown.length })}{division !== USUAL && current?.line ? ` · ${current.line}` : ''}</div>
              </div>
            </div>
            {list.length > 8 && (
              <div className="relative mb-2.5">
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={division === USUAL ? t('Search in your usual') : t('Search in {n}', { n: current ? catName(current) : '' })}
                  className="h-10 w-full rounded-full bg-[var(--surface)] px-4 text-[13.5px] shadow-[inset_0_0_0_1px_var(--border)] outline-none focus:shadow-[inset_0_0_0_2px_var(--accent)]" />
              </div>
            )}
            {lines.length > 1 && (
              <div className="-mr-3 mb-3 flex gap-1.5 overflow-x-auto pr-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {['', ...lines].map((l) => (
                  <button key={l || 'all'} type="button" onClick={() => setLine(l)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold ${line === l ? 'bg-[var(--ink-card)] text-white' : 'bg-[var(--surface)] text-[var(--text-2)] shadow-[inset_0_0_0_1px_var(--border)]'}`}>{l || t('All')}</button>
                ))}
              </div>
            )}
            {shown.length ? <ProductGrid items={shown} limit={120} /> : <EmptyState title={t(findWords.length ? 'Nothing matches' : 'Nothing here yet')} sub={t(findWords.length ? 'Try fewer words.' : 'Ask Avatar to add it to your price list.')} />}
          </section>
        </div>
      )}
    </div>
  );
}
