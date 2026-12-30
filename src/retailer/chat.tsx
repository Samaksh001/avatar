import React, { useEffect, useRef, useState } from 'react';
import { BigButton, EmptyState, Field, InlineError, ListRow, MCard, MTextarea, Notice, SectionTitle, Skeleton, StatusText, type Tone } from '../mobile/ui';
import { api, SignedOut, type AdRequest, type ShopMessage } from './api';
import { useLang, useT } from './lang';
import { useHasOwnBrand } from '../app/company';

const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
};

export function ChatScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const t = useT();
  const [rows, setRows] = useState<ShopMessage[] | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const fail = (e: any) => { if (e instanceof SignedOut) onSignedOut(); else setError(e?.message || 'Something went wrong.'); };
  const load = () => api.messages().then((r) => { setRows(r.rows); setError(''); }).catch(fail);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15_000);
    return () => window.clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [rows?.length]);
  async function send() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try { const r = await api.sendMessage(body); setRows((list) => [...(list || []), r.message]); setText(''); }
    catch (e) { fail(e); }
    finally { setBusy(false); }
  }
  return (
    <div className="flex min-h-[calc(100vh-180px)] flex-col">
      <div className="mb-3 text-[13px] text-[var(--text-3)]">{t('Write to the Avatar team and your salesman. You get a notification when they answer.')}</div>
      {error && <InlineError error={error} onRetry={() => void load()} />}
      <div className="flex-1 space-y-2 pb-3">
        {rows == null && !error && <Skeleton rows={3} />}
        {rows?.length === 0 && <EmptyState title={t('No messages yet')} sub={t('Ask about an order, a rate, a scheme, anything.')} />}
        {rows?.map((m) => {
          const mine = m.side === 'shop';
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[82%] rounded-[18px] px-3.5 py-2.5 text-[14.5px] leading-snug shadow-[var(--sh-1)] ${mine ? 'rounded-br-[6px] bg-[var(--accent)] text-white' : 'rounded-bl-[6px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'}`}>
                {!mine && <div className="mb-0.5 text-[11.5px] font-bold text-[var(--accent-text)]">{m.author}</div>}
                <div className="whitespace-pre-wrap break-words">{m.body}</div>
                <div className={`mt-1 text-right text-[10.5px] ${mine ? 'text-white/75' : 'text-[var(--text-4)]'}`}>{when(m.at)}</div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] flex items-end gap-2 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--sh-2)]">
        <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Message')} aria-label={t('Message')}
          className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent px-3 py-2 text-[15px] outline-none" />
        <button type="button" onClick={() => void send()} disabled={busy || !text.trim()} className="h-10 rounded-full bg-[var(--accent)] px-4 text-[14px] font-bold text-white disabled:opacity-40">{busy ? '…' : t('Send')}</button>
      </div>
    </div>
  );
}

const AD_TONE: Record<string, Tone> = { Requested: 'amber', Approved: 'blue', Hold: 'amber', Issued: 'purple', Completed: 'green', Rejected: 'red' };
const AD_WORD: Record<string, string> = { Requested: 'Asked', Approved: 'Approved', Hold: 'On hold', Issued: 'On its way', Completed: 'Delivered', Rejected: 'Not this time' };

export function AdsScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const ownBrand = useHasOwnBrand();
  const { t, line } = useLang();
  const [rows, setRows] = useState<AdRequest[] | null>(null);
  const [types, setTypes] = useState<string[]>([]);
  const [loadError, setLoadError] = useState('');
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const fail = (e: any, set: (m: string) => void) => { if (e instanceof SignedOut) onSignedOut(); else set(e?.message || 'Something went wrong.'); };
  const load = () => api.adRequests().then((r) => { setRows(r.rows); setTypes(r.types); setLoadError(''); }).catch((e) => fail(e, setLoadError));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function send() {
    if (!pick) { setError('Pick what you need.'); return; }
    setBusy(true); setError(''); setSent('');
    try { await api.askForAd(pick, note.trim()); setSent(t('Asked for a {x}. Avatar will let you know here and by notification.', { x: t(pick) })); setPick(''); setNote(''); void load(); }
    catch (e) { fail(e, setError); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-4">
      <MCard className="space-y-3 p-4">
        <div className="text-[15px] font-bold">{t(ownBrand ? 'What would help your shop sell more Avatar?' : 'What would help your shop sell more?')}</div>
        <div className="flex flex-wrap gap-2">
          {types.map((x) => (
            <button key={x} type="button" onClick={() => setPick(x)}
              className={`rounded-full border px-4 py-2 text-[14px] font-semibold ${pick === x ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>{t(x)}</button>
          ))}
        </div>
        <Field label={t('Anything to add')} hint={t('Size, where it goes, how many')}>
          <MTextarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. 6 ft board above the counter')} />
        </Field>
        {error && <Notice tone="red" role="alert">{line(error)}</Notice>}
        {sent && <Notice tone="green">{sent}</Notice>}
        <BigButton onClick={() => void send()} disabled={busy}>{t(busy ? 'Sending…' : 'Ask Avatar')}</BigButton>
      </MCard>
      {loadError ? <InlineError error={loadError} onRetry={() => void load()} /> : rows == null ? <Skeleton rows={2} /> : (
        <div>
          <SectionTitle>{t('What you asked for')}</SectionTitle>
          {rows.length === 0 ? <EmptyState title={t('Nothing asked yet')} sub={t('Boards, display material and more: ask above.')} /> : (
            <MCard>{rows.map((r) => (
              <ListRow key={r.id} title={t(r.itemType)}
                subtitle={<span>{new Date(r.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}{r.note ? ` · ${r.note}` : ''}{r.answer ? <span className="block text-[var(--text-3)]">Avatar: {r.answer}</span> : null}</span>}
                rightSub={<StatusText tone={AD_TONE[r.status] || 'ink'}>{t(AD_WORD[r.status] || r.status)}</StatusText>} />
            ))}</MCard>
          )}
        </div>
      )}
    </div>
  );
}
