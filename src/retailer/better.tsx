import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BigButton, EmptyState, Field, InlineError, MCard, MInput, MTextarea, Notice, SectionTitle, Skeleton, StatusText, type Tone } from '../mobile/ui';
import { inr, displayDate, inrExact } from '../utils/format';
import { indiaDateLabel } from '../utils/indiaDate';
import { api, SignedOut, type BetterKind, type BetterReport } from './api';
import { useLang, useT } from './lang';

const STAGE_TONE: Record<string, Tone> = {
  'Not sent yet': 'ink', Sent: 'amber', 'Being checked': 'blue', 'Send us the product': 'purple', 'Product received': 'blue',
  'Price matched': 'green', Accepted: 'green', 'Not accepted': 'red',
};
const MB = 1024 * 1024;
type Pick = { kind: 'bill' | 'photo' | 'video'; file: File; url: string; done?: boolean };

function chooseFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.style.display = 'none';
    input.onchange = () => { const f = input.files?.[0] || null; input.remove(); resolve(f); };
    document.body.appendChild(input);
    input.click();
  });
}

export function BetterScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const t = useT();
  const [rows, setRows] = useState<BetterReport[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tick, setTick] = useState(0);
  const [kind, setKind] = useState<BetterKind | null>(null);
  const fail = (e: any, set: (m: string) => void) => { if (e instanceof SignedOut) onSignedOut(); else set(t(e?.message || 'Something went wrong.')); };

  useEffect(() => {
    let alive = true;
    api.better().then((r) => { if (alive) { setRows(r.rows); setLoadError(''); } }).catch((e) => alive && fail(e, setLoadError));
    return () => { alive = false; };
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useMemo(() => (rows || []).filter((r) => !['Approved', 'Rejected'].includes(r.status)), [rows]);
  const done = useMemo(() => (rows || []).filter((r) => ['Approved', 'Rejected'].includes(r.status)), [rows]);

  return (
    <div className="space-y-4 pb-6">
      {!kind ? (
        <MCard className="space-y-3 p-4">
          <div className="text-[15px] font-bold text-[var(--text)]">{t('Seen something cheaper or better at another company?')}</div>
          <div className="text-[13px] text-[var(--text-3)]">{t('Show us. We check every report, and if it holds up we match the price for you or tell you what we will change.')}</div>
          <div className="grid grid-cols-2 gap-2">
            <KindTile title={t('Cheaper price')} sub={t('Send the bill with the rate')} onClick={() => setKind('price')} />
            <KindTile title={t('Better quality')} sub={t('Send photos or a video')} onClick={() => setKind('quality')} />
          </div>
        </MCard>
      ) : (
        <NewReport kind={kind} onCancel={() => setKind(null)} onSent={() => { setKind(null); setTick((n) => n + 1); }} onSignedOut={onSignedOut} />
      )}

      {loadError ? <InlineError error={loadError} onRetry={() => setTick((n) => n + 1)} /> : rows == null ? <Skeleton rows={3} /> : (
        <>
          <div>
            <SectionTitle>{t('Your reports')}</SectionTitle>
            {open.length === 0 ? <EmptyState title={t('No open reports')} sub={t('Reports you send show here with each step until they are settled.')} />
              : <div className="space-y-3">{open.map((r) => <ReportCard key={r.id} r={r} onChanged={() => setTick((n) => n + 1)} onSignedOut={onSignedOut} />)}</div>}
          </div>
          {done.length > 0 && (
            <div>
              <SectionTitle>{t('Settled')}</SectionTitle>
              <div className="space-y-3">{done.slice(0, 30).map((r) => <ReportCard key={r.id} r={r} onChanged={() => setTick((n) => n + 1)} onSignedOut={onSignedOut} />)}</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KindTile({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="r-press rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left active:bg-[var(--surface-3)]">
      <div className="text-[14px] font-bold text-[var(--accent-text)]">{title}</div>
      <div className="mt-0.5 text-[12px] leading-snug text-[var(--text-4)]">{sub}</div>
    </button>
  );
}

function NewReport({ kind, onCancel, onSent, onSignedOut }: { kind: BetterKind; onCancel: () => void; onSent: () => void; onSignedOut: () => void }) {
  const { t, line } = useLang();
  const [brand, setBrand] = useState('');
  const [product, setProduct] = useState('');
  const [ourItem, setOurItem] = useState('');
  const [rate, setRate] = useState('');
  const [where, setWhere] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<Pick[]>([]);
  const [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const draft = useRef<number | null>(null);

  useEffect(() => {
    api.catalogue().then((c) => setNames([...new Set([...c.usual.map((u) => u.n), ...c.items.filter((i) => i.s).map((i) => i.n), ...c.items.map((i) => i.n)])].slice(0, 1500))).catch(() => {});
  }, []);
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (k: Pick['kind']) => files.filter((f) => f.kind === k).length;
  async function add(k: Pick['kind']) {
    setError('');
    const file = await chooseFile(k === 'video' ? 'video/*' : 'image/*');
    if (!file) return;
    const max = k === 'video' ? 40 * MB : 12 * MB;
    if (file.size > max) { setError(t(k === 'video' ? 'The video is too big (up to 40 MB). Record a shorter one, about 30 seconds.' : 'The photo is too big (up to 12 MB).')); return; }
    const pick: Pick = { kind: k, file, url: URL.createObjectURL(file) };
    setFiles((list) => (k === 'bill' ? [...list.filter((f) => f.kind !== 'bill'), pick] : [...list, pick]));
  }
  const remove = (p: Pick) => { URL.revokeObjectURL(p.url); setFiles((list) => list.filter((f) => f !== p)); };

  async function send() {
    setError('');
    if (!product.trim()) { setError(t("Write the competitor's product.")); return; }
    if (kind === 'price' && !(Number(rate) > 0)) { setError(t("Write the competitor's rate from the bill.")); return; }
    if (kind === 'price' && !count('bill')) { setError(t("Add a photo of the competitor's bill with the rate on it.")); return; }
    if (kind === 'quality' && !count('photo') && !count('video')) { setError(t('Add at least one photo or video of the product.')); return; }
    try {
      if (draft.current == null) {
        setBusy(t('Starting…'));
        const started = await api.startBetter({ kind, competitorBrand: brand.trim(), competitorProduct: product.trim(), ourItem, competitorRate: kind === 'price' ? Number(rate) : (Number(rate) || null), whereSeen: where.trim(), note: note.trim() });
        draft.current = started.id;
      }
      const todo = files.filter((f) => !f.done);
      for (const [i, f] of todo.entries()) {
        setBusy(t(f.kind === 'video' ? 'Sending video {i} of {n}…' : 'Sending photo {i} of {n}…', { i: i + 1, n: todo.length }));
        await api.addBetterFile(draft.current, f.kind, f.file);
        f.done = true;
      }
      setBusy(t('Sending…'));
      await api.sendBetter(draft.current);
      onSent();
    } catch (e: any) {
      if (e instanceof SignedOut) onSignedOut(); else setError(`${line(e?.message || 'Could not send.')} ${t('Tap Send again to carry on.')}`);
    } finally { setBusy(''); }
  }

  return (
    <MCard className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <div className="text-[15px] font-bold text-[var(--text)]">{t(kind === 'price' ? 'Cheaper price' : 'Better quality')}</div>
        <button type="button" onClick={onCancel} className="text-[13px] font-semibold text-[var(--text-3)]">{t('Cancel')}</button>
      </div>
      <Field label={t("Competitor's brand")}><MInput value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={t('e.g. Brand name on the box')} /></Field>
      <Field label={t('Their product')}><MInput value={product} onChange={(e) => setProduct(e.target.value)} placeholder={t('e.g. 20W LED batten, 4 ft')} /></Field>
      <Field label={t('Our product it beats')} hint={t('If you know it. Pick from the list or type it in your words.')}>
        <MInput list="better-ours" value={ourItem} onChange={(e) => setOurItem(e.target.value)} placeholder={t('e.g. 9W bulb, or pick from our list')} />
        <datalist id="better-ours">{names.map((n) => <option key={n} value={n} />)}</datalist>
      </Field>
      <Field label={t(kind === 'price' ? 'Their rate (per piece, on the bill)' : 'Their rate')} hint={kind === 'price' ? undefined : t('If you know it')}>
        <MInput inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="₹" />
      </Field>
      <Field label={t('Where you saw it')} hint={t('Shop or town')}><MInput value={where} onChange={(e) => setWhere(e.target.value)} /></Field>
      <Field label={t(kind === 'price' ? 'Anything else' : 'What is better about it')}>
        <MTextarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t(kind === 'price' ? 'e.g. they give this rate on 50 pieces' : 'e.g. brighter, thicker body, 3 years warranty')} />
      </Field>

      {kind === 'price' && (
        <FileRow title={t('Bill photo')} hint={t('The whole bill, rate readable. Send the photo as it is, not a screenshot.')} files={files.filter((f) => f.kind === 'bill')} onAdd={() => void add('bill')} canAdd addLabel={t(count('bill') ? 'Change' : '+ Bill')} onRemove={remove} />
      )}
      <FileRow title={`${t('Product photos')} (${count('photo')}/5)`} hint={kind === 'price' ? t('If you can') : undefined} files={files.filter((f) => f.kind === 'photo')} onAdd={() => void add('photo')} canAdd={count('photo') < 5} addLabel={t('+ Photo')} onRemove={remove} />
      {kind === 'quality' && (
        <FileRow title={`${t('Video')} (${count('video')}/2)`} hint={t('Short, about 30 seconds: show it working')} files={files.filter((f) => f.kind === 'video')} onAdd={() => void add('video')} canAdd={count('video') < 2} addLabel={t('+ Video')} onRemove={remove} />
      )}

      {error && <Notice tone="red" role="alert">{line(error)}</Notice>}
      <BigButton onClick={() => void send()} disabled={!!busy}>{busy || t('Send to Avatar')}</BigButton>
    </MCard>
  );
}

function FileRow({ title, hint, files, onAdd, canAdd, addLabel, onRemove }: { title: string; hint?: string; files: Pick[]; onAdd: () => void; canAdd: boolean; addLabel: string; onRemove: (p: Pick) => void }) {
  const t = useT();
  return (
    <div>
      <div className="mb-1.5 text-[13px] font-medium text-[var(--text-2)]">{title}{hint && <span className="block text-[12px] font-normal text-[var(--text-4)]">{hint}</span>}</div>
      <div className="flex flex-wrap gap-2">
        {files.map((p, i) => (
          <div key={p.url} className="relative">
            {p.kind === 'video'
              ? <video src={p.url} className="h-20 w-20 rounded-[var(--r-md)] bg-black object-cover" muted playsInline />
              : <img src={p.url} alt={`${title} ${i + 1}`} className="h-20 w-20 rounded-[var(--r-md)] object-cover" />}
            {p.done && <span className="absolute bottom-1 left-1 rounded bg-[var(--ok)] px-1.5 text-[12px] font-bold text-white">{t('sent')}</span>}
            {!p.done && (
              <button type="button" aria-label={t('Remove {n}', { n: `${title} ${i + 1}` })} onClick={() => onRemove(p)}
                className="absolute -right-2 -top-2 flex h-11 w-11 items-start justify-end p-0.5">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--surface)] text-[15px] font-bold leading-none text-[var(--bad)] shadow-pop" aria-hidden>×</span>
              </button>
            )}
          </div>
        ))}
        {canAdd && (
          <button type="button" onClick={onAdd} className="grid h-20 w-20 place-items-center rounded-[var(--r-md)] border border-dashed border-[var(--border)] text-[12px] font-semibold text-[var(--accent-text)]">{addLabel}</button>
        )}
      </div>
    </div>
  );
}

function ReportCard({ r, onChanged, onSignedOut }: { r: BetterReport; onChanged: () => void; onSignedOut: () => void }) {
  const { t, line } = useLang();
  const [sentNote, setSentNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); onChanged(); } catch (e: any) { if (e instanceof SignedOut) onSignedOut(); else setError(t(e?.message || 'Something went wrong.')); } finally { setBusy(false); }
  };
  const photos = r.media.filter((m) => m.kind === 'photo').length, videos = r.media.filter((m) => m.kind === 'video').length;
  return (
    <MCard className="space-y-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[14px] font-bold leading-snug text-[var(--text)]">{[r.competitorBrand, r.competitorProduct].filter(Boolean).join(' · ')}</div>
          <div className="text-[12px] text-[var(--text-4)]">{r.reference} · {t(r.kind === 'price' ? 'Cheaper price' : 'Better quality')} · {indiaDateLabel(r.created)}</div>
        </div>
        <StatusText tone={STAGE_TONE[r.stage] || 'ink'}>{t(r.stage)}</StatusText>
      </div>
      {(r.competitorRate || r.ourRate) && (
        <div className="flex gap-4 text-[13px]">
          {r.competitorRate ? <span>{t('Their rate')} <b className="r-num">{inrExact(r.competitorRate)}</b></span> : null}
          {r.ourRate ? <span className="text-[var(--text-3)]">{t('Your rate with us')} <b className="r-num">{inrExact(r.ourRate)}</b></span> : null}
        </div>
      )}
      {r.ourItem && <div className="text-[12.5px] text-[var(--text-3)]">{t('Our product')}: {r.ourItem}</div>}
      <div className="text-[12px] text-[var(--text-4)]">{[r.media.some((m) => m.kind === 'bill') && t('Bill photo'), photos && t(photos > 1 ? '{n} photos' : '{n} photo', { n: photos }), videos && t(videos > 1 ? '{n} videos' : '{n} video', { n: videos })].filter(Boolean).join(' · ') || t('No pictures yet')}</div>

      {r.status === 'Approved' && r.kind === 'price' && r.matchedRate && (
        <Notice tone="green"><b>{r.ourItem}</b>: {t('your rate is now {a} until {d}. Orders from the app get it on their own.', { a: inrExact(r.matchedRate), d: displayDate(String(r.matchedUntil).replace(/-/g, '')) })}</Notice>
      )}
      {r.status === 'Approved' && r.outcome && <Notice tone="green">{r.outcome}</Notice>}
      {r.message && r.status !== 'Approved' && <Notice tone={r.status === 'Rejected' ? 'red' : 'blue'}>{r.message}</Notice>}

      {r.status === 'Product asked' && (
        r.productSentAt
          ? <div className="text-[13px] text-[var(--text-3)]">{t('You said it is sent on {d}. We will tell you when it arrives.', { d: indiaDateLabel(r.productSentAt) })}</div>
          : (
            <div className="space-y-2">
              <MInput value={sentNote} onChange={(e) => setSentNote(e.target.value)} placeholder={t('How you sent it (salesman, transport, bill no.)')} />
              <BigButton disabled={busy} onClick={() => void act(() => api.betterProductSent(r.id, sentNote.trim()))}>{t("I've sent the product")}</BigButton>
            </div>
          )
      )}

      {r.steps.length > 1 && (
        <ol className="space-y-1 border-l-2 border-[var(--border)] pl-3 text-[12px] text-[var(--text-3)]">
          {r.steps.map((s, i) => <li key={i}><b className="text-[var(--text-2)]">{t(s.stage)}</b> · {indiaDateLabel(s.at)}</li>)}
        </ol>
      )}
      {['Draft', 'Sent'].includes(r.status) && (
        <button type="button" disabled={busy} onClick={() => void act(() => api.withdrawBetter(r.id))} className="text-[12.5px] font-semibold text-[var(--text-3)] underline">
          {t(r.status === 'Draft' ? 'Remove (not sent)' : 'Take it back')}
        </button>
      )}
      {error && <Notice tone="red" role="alert">{line(error)}</Notice>}
    </MCard>
  );
}
