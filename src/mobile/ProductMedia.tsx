import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getToken } from '../data/repositories/iamRepo';
import { pickMedia, type ItemMedia, type MediaList } from '../../server/lib/itemPicture.mjs';
import { useCloseOnBack } from './ui';

type Kind = 'photos' | 'look' | 'detail' | 'model';

const FRESH_MS = 10 * 60_000;
const KEPT_KEY = 'avatar-product-media-1';
const KEPT_AT_KEY = `${KEPT_KEY}-at`;
let kept: { at: number; list: MediaList } | null = (() => {
  try {
    const list = JSON.parse(localStorage.getItem(KEPT_KEY) || 'null');
    return list?.codes && list?.products ? { at: 0, list } : null;
  } catch { return null; }
})();
let savedAt = (() => { try { return Number(localStorage.getItem(KEPT_AT_KEY)) || 0; } catch { return 0; } })();
let asking: Promise<MediaList | null> | null = null;
function loadList(): Promise<MediaList | null> {
  if (kept && Date.now() - kept.at < FRESH_MS) return Promise.resolve(kept.list);
  asking ??= (async () => {
    try {
      const token = getToken();
      const res = await fetch('/api/price-book/media', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const j = res.ok ? await res.json() : null;
      if (j?.codes && j?.products) {
        savedAt = Date.now();
        kept = { at: savedAt, list: j };
        try { localStorage.setItem(KEPT_KEY, JSON.stringify(j)); localStorage.setItem(KEPT_AT_KEY, String(savedAt)); } catch {  }
      }
    } catch {  }
    asking = null;
    return kept?.list || null;
  })();
  return asking;
}

const codeOf = (text?: string | null) => (/^\s*0*(\d{5})\b/.exec(String(text || '')) || [])[1] || '';

function shownNote(m: ItemMedia): string {
  const film = !!(m.look || m.detail);
  const what = film && m.model ? 'Film and 3D show' : film ? 'Film shows' : '3D view shows';
  if (m.size) return `${what} ${/^the /.test(m.size) ? m.size : `the ${m.size} size`}${film && m.light ? `, in ${m.light} light` : ''}.`;
  return film && m.light ? `Film shows ${m.light} light.` : '';
}

const PlayIcon = () => <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z" /></svg>;
const CubeIcon = () => <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4 7.5l8 4.5 8-4.5M12 12v9" /></svg>;
const smallOf = (src: string) => src.replace(/\.webp$/, '-s.webp');
const WORD: Record<Kind, string> = { photos: 'Photos', look: 'Film', detail: 'Details film', model: '3D view' };

export function shareLines(m: ItemMedia | null): string {
  if (!m?.web) return '';
  const has = [...(m.webHas || []), 'photos'];
  const kinds = has.length > 1 ? `${has.slice(0, -1).join(', ')} and ${has[has.length - 1]}` : has[0];
  const size = m.size ? `\n(The page shows ${/^the /.test(m.size) ? m.size : `the ${m.size} size`}.)` : '';
  return `\n\nSee the ${kinds}:\n${m.web}${size}`;
}
const SHARE_WAIT_MS = 4000;
const KEPT_OK_MS = 24 * 60 * 60_000;
export async function shareLinesNow(code: string | null | undefined, name: string, onWait?: (waiting: boolean) => void): Promise<string> {
  const key = codeOf(code);
  if (!key) return '';
  const list = loadList();
  const age = Date.now() - savedAt;
  if (!kept || age < 0 || age > KEPT_OK_MS) {
    onWait?.(true);
    await Promise.race([list, new Promise((done) => { window.setTimeout(done, SHARE_WAIT_MS); })]);
    onWait?.(false);
  }
  return shareLines(pickMedia(kept?.list, key, name));
}
export function useMediaReady() { useEffect(() => { void loadList(); }, []); }
export function useProductMedia(code: string | null | undefined, name: string): ItemMedia | null {
  const key = codeOf(code);
  const [media, setMedia] = useState<ItemMedia | null>(null);
  useEffect(() => {
    let live = true;
    setMedia(key ? pickMedia(kept?.list, key, name) : null);
    if (key) void loadList().then((l) => { if (live) setMedia(pickMedia(l, key, name)); });
    return () => { live = false; };
  }, [key, name]);
  return media;
}

export function ProductMedia({ code, name }: { code?: string | null; name: string }) {
  const media = useProductMedia(code, name);
  const [open, setOpen] = useState<Kind | null>(null);
  const [first, setFirst] = useState(0);
  useEffect(() => { setOpen(null); }, [code, name]);
  if (!media) return null;
  const kinds = (['photos', 'look', 'detail', 'model'] as Kind[]).filter((k) => media[k]);
  const note = shownNote(media);
  return (
    <div className="mt-2.5">
      {!!media.photos?.length && (
        <div className="mb-2.5 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="More photos">
          {media.photos.map((src, i) => (
            <button key={src} type="button" aria-label={`Photo ${i + 1} of ${media.photos!.length}`} onClick={() => { setFirst(i); setOpen('photos'); }}
              className="h-20 w-20 shrink-0 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-white active:opacity-80">
              <img src={smallOf(src)} alt="" loading="lazy" className="h-full w-full object-contain" onError={(e) => { e.currentTarget.parentElement!.style.display = 'none'; }} />
            </button>
          ))}
        </div>
      )}
      {!!media.photos?.length && media.mayDiffer && <div className="mb-2.5 text-center text-[12px] text-[var(--text-4)]">Photos of this product. Size or colour may differ.</div>}
      <div className="flex flex-wrap justify-center gap-2">
      {kinds.filter((k) => k !== 'photos').map((k) => (
        <button key={k} type="button" onClick={() => setOpen(k)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 text-[13.5px] font-semibold text-[var(--accent-text)] active:opacity-80">
          {k === 'model' ? <CubeIcon /> : <PlayIcon />}{WORD[k]}
        </button>
      ))}
      </div>
      {note && <div className="mt-2 text-center text-[12.5px] text-[var(--text-3)]">{note}</div>}
      {open && <MediaScreen first={first} media={media} kinds={kinds} kind={open} name={name} onKind={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

function PhotoPages({ photos, first, name }: { photos: string[]; first: number; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(first);
  useEffect(() => { const b = box.current; if (b) b.scrollLeft = first * b.clientWidth; }, [first]);
  return (
    <>
      <div ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto">
        {photos.map((src, i) => (
          <div key={src} className="h-full w-full shrink-0 snap-center">
            { }
            <img src={Math.abs(i - at) <= 1 ? src : smallOf(src)} alt={`${name}, photo ${i + 1}`} className="h-full w-full object-contain" />
          </div>
        ))}
      </div>
      <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[13px] font-semibold text-white">{Math.min(at + 1, photos.length)} of {photos.length}</span>
    </>
  );
}

function MediaScreen({ first, media, kinds, kind, name, onKind, onClose }: { first: number; media: ItemMedia; kinds: Kind[]; kind: Kind; name: string; onKind: (k: Kind) => void; onClose: () => void }) {
  const [failed, setFailed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useCloseOnBack(true, onClose);
  useEffect(() => setFailed(false), [kind]);
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
  const note = shownNote(media);
  const film = kind === 'model' || kind === 'photos' ? undefined : media[kind];
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${name}: ${WORD[kind]}`} className="fixed inset-0 z-[80] flex flex-col bg-black" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex items-center justify-between gap-3 px-4 py-2 text-white">
        <span className="min-w-0 break-words text-[14px] font-semibold">{name}
          {note && kind !== 'photos' && (media.size || kind !== 'model') && <span className="block text-[12.5px] font-normal text-white/75">{note}</span>}
        </span>
        <button ref={closeRef} type="button" onClick={onClose} className="min-h-11 shrink-0 rounded-full bg-white/15 px-4 text-[14px] font-bold">Close</button>
      </div>
      <div className="relative min-h-0 flex-1">
        {failed ? (
          <div className="grid h-full place-items-center px-8 text-center text-[14px] text-white/80" role="status">Could not play this. Check the internet and try again.</div>
        ) : kind === 'photos' ? (
          <PhotoPages photos={media.photos || []} first={first} name={name} />
        ) : film ? (
          <video key={film.src} src={film.src} poster={film.poster || undefined} controls autoPlay playsInline controlsList="nodownload" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-contain" />
        ) : (
          <iframe key={media.model} title={`${name} in 3D`} src={`/pf/viewer/index.html?m=${encodeURIComponent(media.model || '')}`} className="absolute inset-0 h-full w-full border-0" />
        )}
      </div>
      {kinds.length > 1 && (
        <div className="flex justify-center gap-2 px-4 py-3">
          {kinds.map((k) => (
            <button key={k} type="button" aria-pressed={k === kind} onClick={() => onKind(k)}
              className={`min-h-11 rounded-full px-4 text-[13.5px] font-semibold ${k === kind ? 'bg-white text-black' : 'bg-white/15 text-white'}`}>{WORD[k]}</button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
