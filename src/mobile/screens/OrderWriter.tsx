import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { orderDraftsRepo, type OrderDraft, type DraftLine, type DraftCandidate } from '../../data/repositories/orderDraftsRepo';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { submitWrite } from '../offline/outbox';
import { useRetailerSearch, useProductSearch, shopLine } from '../useSearch';
import { godownLine } from '../godownText';
import { hapticConfirm } from '../haptics';
import { useOutbox } from '../offline/outbox';
import { readCachedProducts } from '../offline/productCache';
import { offlineParse } from '../offline/offlineParse';
import type { AiParsedLine } from '../../types/aiOrderWriter';
import { MCard, ListRow, BottomSheet, BigButton, MTextarea, SearchBar, EmptyState, Pill, Tone, Skeleton, Stepper, FirmWriteNotice, InlineError } from '../ui';
import { inr, isoToTimeAgo, inrExact } from '../../utils/format';
import { isOpenOrder } from '../../utils/openOrders';


const CONF_TONE: Record<string, Tone> = { High: 'green', Medium: 'amber', Low: 'red', None: 'red' };
const SAMPLE = 'duke 7w 100 pc\n9w high beam 50\navatar 12w led 30 pc';
const writerDraftKey = (userId?: number) => `avatar-mobile-ai-writer-v1:${userId ?? 'anonymous'}`;
const writerDraftIdKey = (userId?: number) => `avatar-mobile-ai-writer-draft-id-v1:${userId ?? 'anonymous'}`;

type SpeechRecognitionCtor = new () => any;
function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function useVoiceInput(onResult: (text: string) => void) {
  const supported = !!getSpeechRecognitionCtor();
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recRef = useRef<any>(null);

  function start() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    setVoiceError('');
    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = Array.from(event.results as any).map((r: any) => r[0]?.transcript || '').join(' ').trim();
      if (transcript) onResult(transcript);
    };
    rec.onerror = (event: any) => {
      setListening(false);
      if (event.error === 'not-allowed' || event.error === 'permission-denied') setVoiceError('Microphone permission denied. Enable it in your browser/site settings and try again.');
      else if (event.error === 'no-speech') setVoiceError('No speech detected — try again.');
      else setVoiceError('Voice input failed. You can still type the order.');
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }
  function stop() { recRef.current?.stop(); setListening(false); }

  return { supported, listening, voiceError, start, stop };
}

function scorePercent(score: number): string {
  const pct = score <= 1 ? score * 100 : score;
  return `${Math.max(0, Math.min(100, Math.round(pct)))}% match`;
}

export default function OrderWriter() {
  const { firm } = useApp();
  const { user } = useAuth();
  const online = useOutbox((s) => s.online);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [retailer, setRetailer] = useState(sp.get('retailer') || '');
  const [pickOpen, setPickOpen] = useState(false);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [offlinePreviewLines, setOfflinePreviewLines] = useState<AiParsedLine[] | null>(null);
  const [manualAddOpen, setManualAddOpen] = useState(false);
  const [manualAddQuery, setManualAddQuery] = useState('');
  const [parsing, setParsing] = useState(false);
  const [editLineId, setEditLineId] = useState<number | null>(null);
  const [posting, setPosting] = useState(false);
  const [parseError, setParseError] = useState('');
  const [ackWarnings, setAckWarnings] = useState<string[] | null>(null);
  const [postResult, setPostResult] = useState<{ ok: boolean; msg: string; ref?: string } | null>(null);
  const requestId = useRef(0);
  const voice = useVoiceInput((transcript) => setText((value) => (value.trim() ? `${value.trim()}\n${transcript}` : transcript)));

  useEffect(() => {
    if (!user?.id || sp.get('retailer')) return;
    const savedDraftId = Number(localStorage.getItem(writerDraftIdKey(user.id)) || 0);
    if (savedDraftId) {
      orderDraftsRepo.get(savedDraftId).then((res) => {
        if (res.ok && res.draft && !['submitted', 'cancelled'].includes(res.draft.status)) {
          setDraft(res.draft); setText(res.draft.raw_input); setRetailer(res.draft.retailer_ledger_name || '');
        } else {
          localStorage.removeItem(writerDraftIdKey(user.id));
        }
      }).catch(() => {});
      return;
    }
    try {
      const raw = localStorage.getItem(writerDraftKey(user.id));
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved.firm || saved.firm === firm) { setRetailer(saved.retailer || ''); setText(saved.text || ''); }
    } catch {  }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user?.id || (!text && !retailer)) return;
    localStorage.setItem(writerDraftKey(user.id), JSON.stringify({ ownerUserId: user.id, firm, retailer, text, savedAt: new Date().toISOString() }));
  }, [user?.id, firm, retailer, text]);

  function persistDraftId(id: number | null) {
    if (!user?.id) return;
    if (id) localStorage.setItem(writerDraftIdKey(user.id), String(id));
    else localStorage.removeItem(writerDraftIdKey(user.id));
  }

  async function parse() {
    if (!text.trim() || !firm || firm === '__combined__') return;
    const id = ++requestId.current;
    setParsing(true); setParseError(''); setAckWarnings(null);
    if (!online) {
      try {
        const pack = user?.id ? await readCachedProducts(user.id, firm) : null;
        if (!pack) {
          if (id === requestId.current) { setOfflinePreviewLines([]); setParseError('No offline product catalog saved yet — open "Add product manually" once while online to cache it.'); }
          return;
        }
        if (id === requestId.current) setOfflinePreviewLines(offlineParse(text, pack.rows));
      } finally { if (id === requestId.current) setParsing(false); }
      return;
    }
    setOfflinePreviewLines(null);
    try {
      if (draft && !['submitted', 'cancelled'].includes(draft.status)) {
        orderDraftsRepo.discard(draft.id).catch(() => {});
      }
      const res = await orderDraftsRepo.create({ firm, retailerLedgerName: retailer || undefined, text, sourceChannel: 'mobile' });
      if (id !== requestId.current) return;
      if (!res.ok || !res.draft) { setDraft(null); persistDraftId(null); setParseError(res.error || 'Could not parse this order'); return; }
      setDraft(res.draft); persistDraftId(res.draft.id);
    } catch (error) {
      if (id === requestId.current) { setDraft(null); persistDraftId(null); setParseError((error as Error).message || 'Could not parse this order'); }
    } finally { if (id === requestId.current) setParsing(false); }
  }

  useEffect(() => {
    if (!text.trim() || text.trim().length < 3 || firm === '__combined__') return;
    const timer = window.setTimeout(() => { void parse(); }, 700);
    return () => window.clearTimeout(timer);
  }, [text, retailer, firm]); // eslint-disable-line react-hooks/exhaustive-deps

  async function refreshDraft() {
    if (!draft) return;
    setAckWarnings(null); setPostResult(null);
    const res = await orderDraftsRepo.get(draft.id);
    if (res.ok && res.draft) setDraft(res.draft);
  }

  async function chooseCandidate(lineId: number, c: DraftCandidate) {
    if (!draft) return;
    const res = await orderDraftsRepo.correctLine(draft.id, lineId, { chosenItemName: c.name, remember: true });
    if (res.ok) await refreshDraft();
    setEditLineId(null);
  }

  async function setLineQty(lineId: number, qty: number) {
    if (!draft) return;
    const res = await orderDraftsRepo.correctLine(draft.id, lineId, { quantity: qty });
    if (res.ok) await refreshDraft();
  }

  async function skipLine(lineId: number) {
    if (!draft) return;
    const res = await orderDraftsRepo.correctLine(draft.id, lineId, { remove: true });
    if (res.ok) await refreshDraft();
  }
  const checksOf = (l: { warnings?: string[]; validationErrors?: string[] }) => [...(l.validationErrors || []).filter((e) => /quantity/i.test(e)), ...(l.warnings || [])]
    .map((w) => <div key={w} className="mt-1 text-[12.5px] text-[var(--warn)]">{w}</div>);

  const activeLines = (draft?.lines || []).filter((l) => !l.removed);
  const readyLines = activeLines.filter((l) => l.matchedItem);
  const needsReviewLines = activeLines.filter((l) => !l.matchedItem && l.candidates.length > 0);
  const unmatchedLines = activeLines.filter((l) => !l.matchedItem && l.candidates.length === 0);

  const total = readyLines.reduce((a, l) => a + Number(l.normalizedQty || 0) * Number(l.resolvedPrice || 0), 0);
  const totalQty = readyLines.reduce((a, l) => a + Number(l.normalizedQty || 0), 0);
  const priceMissingCount = readyLines.filter((l) => !(Number(l.resolvedPrice) > 0)).length;
  const stockRiskCount = readyLines.filter((l) => l.availableStock != null && Number(l.normalizedQty || 0) > l.availableStock).length;

  const dupCheck = useAsync(
    () => retailer && firm && firm !== '__combined__' ? orderManagementRepo.list({ firm, retailer }) : Promise.resolve({ rows: [] }),
    [retailer, firm],
  );
  const openExistingOrders = (dupCheck.data?.rows || []).filter(isOpenOrder);

  const canPost = (online ? readyLines.length > 0 : !!text.trim()) && !!retailer && firm !== '__combined__';

  async function post(acknowledge = false) {
    if (!canPost) return;
    hapticConfirm();
    setPosting(true); setPostResult(null);
    let res: { queued: boolean; status: string; resultRef?: string; error?: string };
    if (online && draft) {
      const submitted = await orderDraftsRepo.submit(draft.id, acknowledge);
      if (submitted.ok) {
        res = { queued: false, status: 'synced', resultRef: submitted.orderNumber };
      } else if (submitted.requiresAcknowledgement) {
        setPosting(false); setAckWarnings(submitted.warnings || []);
        return;
      } else {
        res = { queued: false, status: 'failed', error: submitted.error || (submitted.blockingErrors || []).join('\n') || 'Could not post this order' };
      }
    } else {
      const written = await submitWrite({
        entityType: 'order_draft_text', firm, label: `Order · ${retailer} · ${text.trim().split('\n').length} line(s)`,
        payload: { firm, retailerLedgerName: retailer, salesman: user?.name || null, text, submit: true, quick: true },
      });
      res = { queued: written.queued, status: written.status, resultRef: written.resultRef, error: written.error };
    }
    setPosting(false); setAckWarnings(null);
    if (res.status === 'synced' || res.status === 'conflict') setPostResult({ ok: true, msg: 'Order posted for approval', ref: res.resultRef });
    else if (res.queued) setPostResult({ ok: true, msg: 'Saved offline — it will be matched and posted automatically once back online' });
    else setPostResult({ ok: false, msg: res.error || 'Could not post this order' });
    if (res.status === 'synced' || res.status === 'conflict' || res.queued) {
      setText(''); setDraft(null); setOfflinePreviewLines(null); setRetailer('');
      persistDraftId(null);
      if (user?.id) localStorage.removeItem(writerDraftKey(user.id));
    }
  }

  function addManualLine(name: string) {
    setText((value) => (value.trim() ? `${value.trim()}\n1 ${name}` : `1 ${name}`));
    setManualAddOpen(false);
  }

  if (postResult?.ok) {
    return (
      <div className="space-y-4 pt-6 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[var(--ok-bg)]"><svg viewBox="0 0 24 24" width={32} height={32} fill="none" stroke="#059669" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg></div>
        <div className="text-[17px] font-bold">{postResult.msg}</div>
        {postResult.ref && <div className="text-[13px] text-[var(--text-4)]">Order {postResult.ref}</div>}
        <div className="space-y-2 pt-2">
          <BigButton onClick={() => setPostResult(null)}>Post another</BigButton>
          <BigButton tone="ghost" onClick={() => nav('/m/orders')}>View orders</BigButton>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-32">
      <FirmWriteNotice firm={firm} />
      <button onClick={() => setPickOpen(true)} className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3 text-left shadow-[var(--sh-1)] active:bg-[var(--surface-3)]">
        <div className="min-w-0">
          <div className="text-[13px] text-[var(--text-3)]">Retailer</div>
          <div className={`break-words text-[16px] font-semibold ${retailer ? 'text-[var(--text)]' : 'text-[var(--text-4)]'}`}>{retailer || 'Choose who the order is for'}</div>
        </div>
        <span className="shrink-0 text-[14px] font-semibold text-[var(--accent-text)]">{retailer ? 'Change' : 'Choose'}</span>
      </button>

      <div>
        <div className="mb-1.5 flex items-center justify-between px-1">
          <div className="text-[14px] font-semibold text-[var(--text-2)]">Type or paste the order</div>
          <button onClick={() => setText(SAMPLE)} className="-my-3 flex min-h-11 items-center text-[13px] font-semibold text-[var(--accent-text)]">Try a sample</button>
        </div>
        <div className="relative">
          <MTextarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setDraft(null); setOfflinePreviewLines(null); }} placeholder={'e.g.\nbhai duke 7w ke 100 pc aur 9w high beam ke 50 bhej dena'} />
          {voice.supported && (
            <button
              type="button"
              onClick={() => (voice.listening ? voice.stop() : voice.start())}
              aria-label={voice.listening ? 'Stop voice input' : 'Speak the order'}
              title={voice.listening ? 'Stop voice input' : 'Speak the order'}
              className={`absolute bottom-2 right-2 grid h-11 w-11 place-items-center rounded-full transition-colors ${voice.listening ? 'animate-pulse bg-red-500 text-white' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}
            >
              <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={1.8}><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/></svg>
            </button>
          )}
        </div>
        {voice.listening && <div className="mt-1.5 text-[12px] font-semibold text-[var(--bad)]">● Listening… tap the mic to stop</div>}
        {voice.voiceError && <div className="mt-1.5 text-[12px] text-[var(--warn)]">{voice.voiceError}</div>}
      </div>
      { }
      <div className="-mt-1 flex items-center justify-between gap-2 px-1 text-[13px]">
        <span className={parsing ? 'text-[var(--accent-text)]' : 'text-[var(--text-3)]'}>{parsing ? 'Reading the order…' : text.trim() ? 'Reads by itself when you stop typing' : 'Hindi, English or both is fine'}</span>
        <button onClick={() => void parse()} disabled={parsing || !text.trim() || firm === '__combined__'} className="-my-2 flex min-h-11 shrink-0 items-center font-semibold text-[var(--accent-text)] disabled:text-[var(--text-4)]">Read now</button>
      </div>

      {parsing && <Skeleton rows={3} />}
      {parseError && <div className="rounded-[var(--r-md)] bg-[var(--bad-bg)] p-3 text-[12px] text-[var(--bad)]">{parseError}</div>}
      {!parsing && !online && offlinePreviewLines && (
        <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">
          Offline — this is a rough local preview only (matched against the cached product list). The real match, price, and stock check happen once you're back online; posting now queues the order text to be processed then.
        </div>
      )}

      {online && draft && activeLines.length === 0 && <EmptyState icon="search" title="Nothing recognised" sub="Try clearer product names, or add products below" />}

      {online && draft?.note && <div className="px-1 text-[12.5px] text-[var(--text-3)]">Not a product, sent as a note: {draft.note}</div>}

      {online && readyLines.length > 0 && (
        <div>
          <div className="mb-1 flex items-center justify-between px-1"><div className="text-[13px] font-semibold text-[var(--text-3)]">Products</div><div className="text-[12px] text-[var(--text-4)]">{readyLines.length} matched</div></div>
          <MCard>
            {readyLines.map((l) => {
              const qty = l.normalizedQty && l.normalizedQty > 0 ? l.normalizedQty : 1;
              return (
                <div key={l.lineId} className="border-b border-[var(--border)] px-3 py-3 last:border-0">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] text-[var(--text-4)]">Raw line · "{l.originalText}"</div>
                      <div className="mt-0.5 break-words text-[14px] font-semibold">{l.matchedItem!.name}</div>
                      <div className="break-words text-[12px] text-[var(--text-4)]">{l.matchedItem!.group}{!(Number(l.resolvedPrice) > 0) ? ' · price missing' : ''}{l.priceLevel ? ` · ${l.priceLevel}` : ''}</div>
                    </div>
                    <Pill tone={CONF_TONE[l.confidence]}>{l.confidence}</Pill>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <Stepper value={qty} onChange={(nq) => void setLineQty(l.lineId, nq)} min={1} />
                    <div className="text-right">
                      <div className="text-[13px] font-bold">{inrExact(Number(l.resolvedPrice || 0))}</div>
                      <div className="text-[11.5px] text-[var(--text-4)]">× {qty} = {inr(qty * Number(l.resolvedPrice || 0))}</div>
                    </div>
                    <button onClick={() => setEditLineId(l.lineId)} className="flex min-h-11 items-center rounded-[var(--r-md)] border border-[var(--accent-line)] px-3 text-[12px] font-bold text-[var(--accent-text)]">Change</button>
                  </div>
                  {l.availableStock != null && qty > l.availableStock && <div className="mt-1 text-[12px] text-[var(--bad)]">Only {l.availableStock} in stock — this may create a shortage</div>}
                  {checksOf(l)}
                </div>
              );
            })}
          </MCard>
        </div>
      )}

      {online && needsReviewLines.length > 0 && (
        <div>
          <div className="mb-1 px-1 text-[13px] font-semibold text-[var(--text-3)]">Needs review — tap to confirm</div>
          <MCard>
            {needsReviewLines.map((l) => {
              const c = l.candidates[0];
              return (
                <div key={l.lineId} className="border-b border-[var(--border)] px-3 py-3 last:border-0">
                  <div className="text-[11.5px] text-[var(--text-4)]">Raw line · "{l.originalText}"</div>
                  <button onClick={() => setEditLineId(l.lineId)} className="mt-1 flex w-full items-center justify-between rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-left">
                    <div className="min-w-0"><div className="break-words text-[13px] font-semibold">{l.whichOne ? 'Which one?' : c.name}</div><div className="text-[12px] text-[var(--text-4)]">{l.whichOne ? `${l.whichOne} products fit · tap to pick` : `${scorePercent(c.score)} · tap to confirm or change`}</div></div>
                    <Pill tone="amber">{l.whichOne ? 'Pick' : 'Confirm'}</Pill>
                  </button>
                  {checksOf(l)}
                  <button onClick={() => void skipLine(l.lineId)} className="flex min-h-11 items-center text-[12.5px] font-semibold text-[var(--text-3)]">Skip this line</button>
                </div>
              );
            })}
          </MCard>
        </div>
      )}

      {online && unmatchedLines.length > 0 && (
        <div>
          <div className="mb-1 px-1 text-[13px] font-semibold text-[var(--text-3)]">Not recognised</div>
          <MCard>
            {unmatchedLines.map((l) => (
              <div key={l.lineId} className="flex min-h-[60px] items-center gap-3 border-b border-[var(--border-soft)] px-4 py-3 last:border-0">
                <div className="min-w-0 flex-1"><div className="break-words text-[15px] font-semibold">"{l.originalText}"</div><div className="text-[13px] text-[var(--text-3)]">No matching product found</div>{checksOf(l)}</div>
                <span className="flex shrink-0 items-center gap-2"><button onClick={() => void skipLine(l.lineId)} className="min-h-11 px-2 text-[12px] font-semibold text-[var(--text-3)]">Skip</button><button onClick={() => { setManualAddQuery(l.interpretedText || l.originalText); setManualAddOpen(true); }} className="rounded-[var(--r-md)] border border-[var(--accent-line)] px-3 py-1.5 text-[12px] font-bold text-[var(--accent-text)]">Add manually</button></span>
              </div>
            ))}
          </MCard>
        </div>
      )}

      <button onClick={() => { setManualAddQuery(''); setManualAddOpen(true); }} className="w-full rounded-[var(--r-md)] border-2 border-dashed border-[var(--accent-line)] py-3 text-[14px] font-bold text-[var(--accent-text)] active:bg-[var(--accent-soft-2)]">+ Add product manually</button>

      {openExistingOrders.length > 0 && (
        <div className="rounded-[var(--r-lg)] border border-[var(--info-line)] bg-[var(--info-bg)] p-3 text-[12px] text-blue-800">
          {retailer} already has {openExistingOrders.length} open order{openExistingOrders.length === 1 ? '' : 's'} ({openExistingOrders.map((o) => o.order_number).slice(0, 3).join(', ')}{openExistingOrders.length > 3 ? '…' : ''}). Confirm this isn't a repeat before posting.
        </div>
      )}
      {stockRiskCount > 0 && (
        <div className="rounded-[var(--r-lg)] border border-[var(--bad-line)] bg-[var(--bad-bg)] p-3 text-[12px] text-[var(--bad)]">{stockRiskCount} item{stockRiskCount === 1 ? '' : 's'} order{stockRiskCount === 1 ? 's' : ''} more than what's currently in stock — dispatch will flag it as a shortage.</div>
      )}
      {priceMissingCount > 0 && (
        <div className="rounded-[var(--r-lg)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-3 text-[12px] text-[var(--warn)]">{priceMissingCount} item{priceMissingCount === 1 ? '' : 's'} {priceMissingCount === 1 ? 'has' : 'have'} no price yet — the Avatar team will confirm it.</div>
      )}
      {postResult && !postResult.ok && !(readyLines.length > 0 || (!online && text.trim())) && <InlineError title="Can’t post yet" error={postResult.msg} />}

      {(readyLines.length > 0 || (!online && text.trim())) && (
        <>
        { }
        <div aria-hidden style={{ height: ackWarnings ? 300 : 170 }} />
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] p-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 68px)' }}>
          { }
          { }
          {postResult && !postResult.ok && <div role="alert" className="mb-2 max-h-36 overflow-y-auto"><InlineError title="Can’t post yet" error={postResult.msg} /></div>}
          {online && needsReviewLines.length + unmatchedLines.length > 0 && !ackWarnings && !(postResult && !postResult.ok) && (() => {
            const pending = needsReviewLines.length + unmatchedLines.length;
            return <div className="mb-2 text-[12px] font-semibold text-[var(--warn)]">{pending} line{pending === 1 ? '' : 's'} not added yet — confirm or add {pending === 1 ? 'it' : 'them'} above.</div>;
          })()}
          {ackWarnings && (
            <div role="alert" className="mb-2 max-h-36 overflow-y-auto rounded-[var(--r-lg)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-3 text-[12px] text-[var(--warn)]">
              <div className="mb-1 font-bold">Please confirm before posting:</div>
              <ul className="list-disc pl-4">{ackWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          <div className="mb-2 flex items-center justify-between text-[13px]"><span className="text-[var(--text-4)]">{online ? `${totalQty} qty · ${readyLines.length} items` : 'Will be matched once online'}</span><span className="text-[18px] font-bold">{online ? inr(total) : ''}</span></div>
          <BigButton onClick={() => void post(!!ackWarnings)} disabled={!canPost || posting}>
            {posting ? 'Posting…' : !retailer ? 'Select a retailer first' : firm === '__combined__' ? 'Select a firm first' : ackWarnings ? 'Post anyway' : 'Post order'}
          </BigButton>
        </div>
        </>
      )}

      <BottomSheet open={editLineId !== null} onClose={() => setEditLineId(null)} title="Pick the right product">
        {editLineId !== null && (() => {
          const line = activeLines.find((l) => l.lineId === editLineId);
          if (!line) return null;
          return (
            <div>
              <div className="mb-2 rounded-[var(--r-md)] bg-[var(--surface-3)] p-2.5 text-[12px]">You typed: <span className="font-semibold">"{line.originalText}"</span></div>
              <MCard>
                {line.candidates.length === 0 ? <div className="p-3"><EmptyState title="No candidates" sub="Close this and use Add product manually instead" /></div>
                  : line.candidates.map((c, ci) => (
                    <ListRow key={ci} title={c.name} subtitle={<span>{c.group}{c.brand ? ` · ${c.brand}` : ''} · {c.method}</span>}
                      right={scorePercent(c.score)} rightSub={`${c.closingQty} in stock`} tone={c.closingQty > 0 ? 'green' : 'red'} onClick={() => void chooseCandidate(line.lineId, c)} />
                  ))}
              </MCard>
            </div>
          );
        })()}
      </BottomSheet>

      <ManualAddSheet open={manualAddOpen} onClose={() => setManualAddOpen(false)} firm={firm} initialQuery={manualAddQuery} onAdd={addManualLine} />
      <RetailerPick open={pickOpen} onClose={() => setPickOpen(false)} firm={firm} onPick={(n) => { setRetailer(n); setPickOpen(false); }} />
    </div>
  );
}

function ManualAddSheet({ open, onClose, firm, initialQuery, onAdd }: { open: boolean; onClose: () => void; firm: string; initialQuery: string; onAdd: (name: string) => void }) {
  const [q, setQ] = useState(initialQuery);
  useEffect(() => { if (open) setQ(initialQuery); }, [open, initialQuery]);
  const { rows, loading, error, offline, cachedAt } = useProductSearch(firm, q, open);

  function pick(row: { name: string }) {
    onAdd(row.name);
    setQ('');
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Add product manually" search={<SearchBar value={q} onChange={setQ} placeholder="Search product (min 2 chars)…" autoFocus />}>
      {offline && cachedAt && (
        <div className="mb-3 rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">
          Offline — searching a product list cached {isoToTimeAgo(cachedAt)}. Stock counts may be out of date; will use live data once you're back online.
        </div>
      )}
      <MCard className="mt-3">
        {loading ? <div className="p-4 text-center text-[12px] text-[var(--text-4)]">Searching…</div>
          : error ? <InlineError error={error} />
          : rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.length < 2 ? 'Type to search stock' : 'No stock matches'} /></div>
          : rows.slice(0, 30).map((row, i) => (
            <ListRow key={i} title={row.name} subtitle={godownLine(row.godowns) ? `${row.group} · ${godownLine(row.godowns)}` : row.group} right={`${row.closingQty} in stock`} tone={row.closingQty > 0 ? 'green' : 'red'} onClick={() => pick(row)} />
          ))}
      </MCard>
    </BottomSheet>
  );
}

function RetailerPick({ open, onClose, firm, onPick }: { open: boolean; onClose: () => void; firm: string; onPick: (name: string) => void }) {
  const [q, setQ] = useState('');
  const { rows } = useRetailerSearch(firm, q, open);
  return (
    <BottomSheet open={open} onClose={onClose} title="Select retailer" search={<SearchBar value={q} onChange={setQ} placeholder="Search retailer…"  autoFocus />}>
      <MCard className="mt-3">{rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.trim() ? 'No retailers match' : 'Type to search'} /></div> : rows.map((r) => <ListRow key={r.id} title={r.ledgerName} subtitle={shopLine(r, r.state)} onClick={() => onPick(r.ledgerName)} />)}</MCard>
    </BottomSheet>
  );
}
