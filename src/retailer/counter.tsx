import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api, type CatItem } from './api';
import { rankItems } from './search';
import { findClosest, type Found } from './find';
import { FoundNote } from './foundNote';
import { ProductRow, useCatalog } from './kit';
import { useLazyPrices } from './shared';
import { useT } from './lang';
import { useElectrical, useHasOwnBrand } from '../app/company';

const RECENT_KEY = 'avatar.r.recent';
const readRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } };
const pushRecent = (q: string) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([q, ...readRecent().filter((x) => x !== q)].slice(0, 8))); } catch {  } };
const QUESTION = /\?|\b(kya|kaise|kaun|kitna|kitne|kab|kyu|kyon|which|what|how|why|when|best|sahi|chahiye|batao|bataiye|suggest|compare|difference)\b/i;
const OTHER_STARTERS = ['Kitna baaki hai?', 'Mera order kahan hai?', 'Naye products dikhao'];
export const STARTERS = ['Kitna baaki hai?', 'Mera order kahan hai?', '12x14 kamre ke liye pankha', 'Pichli baar panel kitne ka liya', 'Geyser ke liye kaunsa wire', 'Naye Avatar products'];
/** A firm with no brand of its own is not asked about "own brand" goods. */
export const askWords = (q: string, ownBrand: boolean) => (ownBrand ? q : q.replace(/^Naye Avatar products( dikhao)?$/, 'Naye products dikhao'));

export function searchItems(items: CatItem[], text: string, famText: (i: CatItem) => string, limit = 8, dropWords: string[] = []) {
  const typed = text.toLowerCase().split(/\s+/).filter((w) => w.length > 0);
  if (!typed.length) return [];
  const drop = new Set(dropWords);
  const words = typed.filter((w) => !drop.has(w));
  if (!words.length) return items.filter((i) => i.s).slice(0, limit);
  const hits = items.filter((i) => { const t = `${i.n} ${i.b} ${i.c} ${i.g || ''} ${famText(i)}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  return rankItems(hits.filter((i) => i.s), words).slice(0, limit);
}

export function CounterBar({ compact }: { compact?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('Search a product or ask anything')}
        className={`r-press flex w-full items-center gap-2.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-left text-[var(--text-3)] shadow-[0_1px_0_rgba(0,0,0,0.03)] ${compact ? 'h-10 text-[13.5px]' : 'h-12 text-[15px]'}`}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <span className="flex-1 break-words">{t('Search a product, or ask anything…')}</span>
        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-text)]">AI</span>
      </button>
      {open && <CounterOverlay onClose={() => setOpen(false)} />}
    </>
  );
}

function CounterOverlay({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { cat, learn, famBySlug } = useCatalog();
  const electrical = useElectrical(), ownBrand = useHasOwnBrand();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const recent = useMemo(readRecent, []);
  useEffect(() => { input.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const famText = (i: CatItem) => { const f = i.f ? famBySlug.get(i.f) : null; return f ? `${f.name} ${f.keywords.join(' ')}` : ''; };
  const found = useMemo<Found>(() => {
    if (!cat) return { hits: [], note: '', says: '' };
    const exact = searchItems(cat.items, q, famText, 8, cat.otherBrandWords);
    return exact.length ? { hits: exact, note: '', says: '' } : findClosest(cat.items, q, cat.otherBrandWords, 8);
  }, [cat, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = found.hits;
  const prices = useLazyPrices(hits.map((h) => h.n));
  const answers = useMemo(() => {
    if (!learn || q.trim().length < 3) return [];
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    return learn.answers.map((a) => ({ a, s: words.reduce((n, w) => n + (a.q.toLowerCase().includes(w) ? 3 : `${a.k} ${a.a}`.toLowerCase().includes(w) ? 1 : 0), 0) }))
      .filter((x) => x.s >= Math.max(2, words.length)).sort((x, y) => y.s - x.s).slice(0, 2).map((x) => x.a);
  }, [learn, q]);
  const logged = useRef('');
  useEffect(() => {
    const typed = q.trim();
    if (typed.length < 3) return;
    const id = window.setTimeout(() => { if (logged.current !== typed) { logged.current = typed; api.logSearch(typed, hits.length, 'counter').catch(() => {}); } }, 1500);
    return () => window.clearTimeout(id);
  }, [q, hits.length]);
  const ask = (text: string) => { if (!text.trim()) return; pushRecent(text.trim()); onClose(); nav(`/r/ask?q=${encodeURIComponent(text.trim())}`); };
  const looksLikeQuestion = QUESTION.test(q) || (q.trim().split(/\s+/).length >= 4 && hits.length === 0);
  const askRow = q.trim() && (
    <button type="button" onClick={() => ask(q)} className="r-press flex w-full items-center gap-3 rounded-[var(--r-lg)] bg-[var(--accent)] px-4 py-3 text-left text-white">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/20 text-[15px] font-bold">AI</span>
      <span className="min-w-0 flex-1"><span className="block text-[12px] opacity-80">{t('Ask Avatar')}</span><span className="block break-words text-[15px] font-semibold">{q}</span></span>
      <span aria-hidden>→</span>
    </button>
  );

  return createPortal(
    <div className="r-app fixed inset-0 z-[70] flex flex-col bg-[var(--bg)] text-[var(--text)]" role="dialog" aria-modal="true" aria-label={t('Search or ask')}>
      <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 pb-2 pt-[max(10px,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label={t('Back')} className="grid h-10 w-10 place-items-center rounded-full text-[20px] active:bg-[var(--surface-3)]">←</button>
        <form className="flex-1" onSubmit={(e) => { e.preventDefault(); if (looksLikeQuestion || !hits.length) ask(q); else pushRecent(q.trim()); }}>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" placeholder={t("Panel 15w, fan, 'kitna baaki hai'…")}
            className="h-11 w-full rounded-full bg-[var(--surface-3)] px-4 text-[16px] outline-none" />
        </form>
        {q && <button type="button" onClick={() => setQ('')} className="px-2 text-[13px] font-semibold text-[var(--text-3)]">{t('Clear')}</button>}
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {!q.trim() ? (
          <>
            {recent.length > 0 && (
              <div>
                <div className="r-eyebrow mb-2">{t('Recent')}</div>
                <div className="flex flex-wrap gap-2">{recent.map((r) => <button key={r} type="button" onClick={() => setQ(r)} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[13px]">{STARTERS.includes(r) ? t(r) : r}</button>)}</div>
              </div>
            )}
            <div>
              <div className="r-eyebrow mb-2">{t('Try asking')}</div>
              <div className="flex flex-wrap gap-2">{(electrical ? STARTERS : OTHER_STARTERS).map((s) => askWords(s, ownBrand)).map((s) => <button key={s} type="button" onClick={() => ask(s)} className="rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-[13px] font-semibold text-[var(--accent-text)]">{t(s)}</button>)}</div>
            </div>
            <p className="text-[12.5px] text-[var(--text-4)]">{t('Tip: tap the mic on your keyboard and speak in Hindi.')}</p>
          </>
        ) : (
          <>
            {looksLikeQuestion && askRow}
            {hits.length > 0 && (
              <div>
                <div className="r-eyebrow mb-2">{t('Products · your price')}</div>
                <FoundNote found={found} />
                <div className="r-card divide-y divide-[var(--border-soft)] overflow-hidden">{hits.map((h) => <ProductRow key={h.n} item={h} price={prices[h.n]} />)}</div>
              </div>
            )}
            {answers.map((a) => (
              <div key={a.q} className="r-card p-3.5">
                <div className="r-eyebrow mb-1">{t('Answer')}</div>
                <div className="text-[14px] font-semibold">{a.q}</div>
                <div className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-2)]">{a.a}</div>
              </div>
            ))}
            {!looksLikeQuestion && askRow}
            {!hits.length && !answers.length && <p className="text-center text-[13px] text-[var(--text-3)]">{t('No product by that name. Ask Avatar, it will find it.')}</p>}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
