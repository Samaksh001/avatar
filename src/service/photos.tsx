import React, { useEffect, useRef, useState } from 'react';
import { fetchPhotos, removePhoto, photoBlob, Offline, type Photo } from './api';
import { dropPhoto, keepPhoto, onPhotoBox, sendPhotos, waitingPhotos, type BoxPhoto } from './photoBox';
import { Button, Note, Segmented, Sheet, dayTime, toast } from './kit';

type Kind = 'bill' | 'warranty' | 'product';
const KINDS: { key: Kind; label: string }[] = [{ key: 'bill', label: 'Bill' }, { key: 'warranty', label: 'Warranty card' }, { key: 'product', label: 'Product' }];
const WORD: Record<string, string> = { bill: 'Bill', warranty: 'Warranty card', product: 'Product', whatsapp: 'From WhatsApp', other: 'Photo' };
const MAX_SIDE = 1600;

async function shrink(file: File): Promise<Blob> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
      const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = canvas.getContext('2d');
      if (!g) throw new Error('no canvas');
      g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
      if (!blob) throw new Error('no blob');
      return blob;
    } finally { URL.revokeObjectURL(url); }
  } catch {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
    throw new Error('This photo cannot be read here. Take it with the camera instead.');
  }
}

function usePictures(photos: Photo[]) {
  const [urls, setUrls] = useState<Record<number, string>>({});
  const made = useRef<Record<number, string>>({});
  useEffect(() => {
    let live = true;
    for (const p of photos) {
      if (made.current[p.id] || !p.mimeType.startsWith('image/')) continue;
      made.current[p.id] = 'loading';
      photoBlob(p.id).then((b) => {
        const u = URL.createObjectURL(b);
        made.current[p.id] = u;
        if (live) setUrls((x) => ({ ...x, [p.id]: u })); else URL.revokeObjectURL(u);
      }).catch(() => { delete made.current[p.id]; });
    }
    return () => { live = false; };
  }, [photos]);
  useEffect(() => () => { for (const u of Object.values(made.current)) if (u !== 'loading') URL.revokeObjectURL(u); }, []);
  return urls;
}

export function ComplaintPhotos({ complaintId, canAdd, onCount, refreshKey }: { complaintId: number; canAdd: boolean; onCount?: (n: number) => void; refreshKey?: unknown }) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [max, setMax] = useState(6);
  const [added, setAdded] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [kind, setKind] = useState<Kind>('bill');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<(BoxPhoto & { preview: string })[]>([]);
  const [viewing, setViewing] = useState<Photo | null>(null);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const urls = usePictures(photos || []);

  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const load = async () => {
    try {
      const r = await fetchPhotos(complaintId);
      setPhotos(r.photos); setMax(r.max); setAdded(r.added); setLoadError('');
      onCount?.(r.photos.length);
    } catch (e) { setLoadError(e instanceof Offline ? 'No signal: the photos show when you are back online.' : (e as Error).message); }
  };
  useEffect(() => { void load(); }, [complaintId, refreshKey, online]); // eslint-disable-line react-hooks/exhaustive-deps
  // Photos of this job that wait on the phone. When one leaves the list it has reached the office, so the list there is read again.
  useEffect(() => {
    let live = true;
    let urls_: string[] = [];
    let before = 0;
    const show = async () => {
      const rows = await waitingPhotos(complaintId);
      if (!live) return;
      const old = urls_;
      const next = rows.map((p) => ({ ...p, preview: URL.createObjectURL(p.blob) }));
      urls_ = next.map((p) => p.preview);
      setPending(next);
      old.forEach((u) => URL.revokeObjectURL(u));
      if (rows.length < before) void load();
      before = rows.length;
    };
    void show();
    const off = onPhotoBox(() => { void show(); });
    return () => { live = false; off(); urls_.forEach((u) => URL.revokeObjectURL(u)); };
  }, [complaintId]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (again = false) => {
    setBusy(true); setError('');
    try {
      const sent = await sendPhotos({ again });
      if (sent) toast(sent === 1 ? 'Photo sent.' : `${sent} photos sent.`);
    } catch (e) { if (again && !(e instanceof Offline)) setError((e as Error).message); else if (again) setError('Still no signal. The photo is kept on this phone and goes by itself.'); }
    finally { setBusy(false); }
  };
  const picked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    let blob: Blob;
    try { setBusy(true); blob = await shrink(file); } catch (x) { setBusy(false); setError((x as Error).message); return; }
    setBusy(false);
    if (blob.size > 8 * 1024 * 1024) { setError('This photo is too big (over 8 MB). Take it again with the camera.'); return; }
    const kept = await keepPhoto(complaintId, blob, kind);
    if (!kept.safe) setError('This phone cannot keep photos. Stay on this page until it is sent.');
    void send();
  };
  const remove = async (p: Photo) => {
    setBusy(true); setError('');
    try { await removePhoto(p.id); setViewing(null); toast('Photo removed.'); await load(); }
    catch (e) { setError(e instanceof Offline ? 'No signal. The photo was not removed: try again when you have signal.' : (e as Error).message); }
    finally { setBusy(false); }
  };
  const open = async (p: Photo) => {
    if (p.mimeType.startsWith('image/')) { setViewing(p); return; }
    try { const u = URL.createObjectURL(await photoBlob(p.id)); window.open(u, '_blank', 'noopener'); window.setTimeout(() => URL.revokeObjectURL(u), 60_000); }
    catch (e) { setError((e as Error).message); }
  };

  const full = added + pending.length >= max;
  return (
    <div>
      {loadError && <Note tone="warn">{loadError}</Note>}
      {photos && photos.length === 0 && !pending.length && !loadError && <div className="text-[14px] text-[var(--text-3)]">No photos yet.{canAdd ? ' Add the bill, the warranty card and the product.' : ''}</div>}
      {photos && photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((p) => (
            <button key={p.id} type="button" onClick={() => void open(p)} className="s-press overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] text-left">
              <div className="grid aspect-square place-items-center bg-[var(--surface-3)]">
                {urls[p.id] ? <img src={urls[p.id]} alt={WORD[p.label] || 'Photo'} className="h-full w-full object-cover" />
                  : <span className="text-[12px] font-semibold text-[var(--text-4)]">{p.mimeType === 'application/pdf' ? 'PDF' : 'Loading…'}</span>}
              </div>
              <div className="break-words px-2 py-1.5 text-[12.5px] font-semibold text-[var(--text-2)]">{WORD[p.label] || 'Photo'}</div>
            </button>
          ))}
        </div>
      )}

      {pending.map((p) => (
        <div key={p.id} className="mt-3 rounded-[12px] border border-[var(--border)] p-2">
          <div className="flex items-center gap-3">
            <img src={p.preview} alt="" className="h-14 w-14 rounded-[8px] object-cover" />
            <div className="min-w-0 flex-1 text-[13.5px] font-semibold text-[var(--text-2)]">{WORD[p.kind] || 'Photo'}{p.error ? ', not accepted' : ', waiting to send'}<div className="text-[12.5px] font-normal text-[var(--text-3)]">{p.error || 'Kept on this phone. It goes when you have signal.'}</div></div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button small tone="quiet" disabled={busy} onClick={() => void dropPhoto(p.id)}>Remove</Button>
            <Button small disabled={busy} onClick={() => void send(true)}>{busy ? 'Sending…' : 'Send now'}</Button>
          </div>
        </div>
      ))}
      {error && <div className="mt-3"><Note tone="bad">{error}</Note></div>}

      {canAdd && !full && (
        <div className="mt-3 space-y-2">
          <div className="text-[13px] font-semibold text-[var(--text-3)]">What is the photo of?</div>
          <Segmented value={kind} options={KINDS} onChange={setKind} />
          {!online && <Note tone="info">No signal. Take the photo now: it is kept on this phone and sent when you are back online.</Note>}
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={busy} onClick={() => camera.current?.click()}>{busy ? 'Sending…' : 'Take photo'}</Button>
            <Button tone="quiet" disabled={busy} onClick={() => gallery.current?.click()}>From gallery</Button>
          </div>
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={picked} />
          <input ref={gallery} type="file" accept="image/*" className="hidden" onChange={picked} />
        </div>
      )}
      {canAdd && full && <div className="mt-3 text-[13px] text-[var(--text-3)]">{max} photos added, the most for one complaint. Remove one to add another.</div>}

      <Sheet open={!!viewing} onClose={() => setViewing(null)} title={viewing ? WORD[viewing.label] || 'Photo' : ''}
        footer={viewing?.canDelete ? <div className="pb-1"><Button tone="danger" disabled={busy} onClick={() => viewing && void remove(viewing)}>{busy ? 'Removing…' : 'Remove this photo'}</Button></div> : undefined}>
        {viewing && (
          <div>
            {urls[viewing.id] ? <img src={urls[viewing.id]} alt={WORD[viewing.label] || 'Photo'} className="w-full rounded-[12px]" /> : <div className="py-10 text-center text-[var(--text-3)]">Loading…</div>}
            <div className="mt-2 text-[13px] text-[var(--text-3)]">Added by {viewing.by}{viewing.at ? ` · ${dayTime(viewing.at)}` : ''}</div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
