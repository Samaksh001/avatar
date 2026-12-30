import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { creditAfterWords } from '../../lib/creditAfter';
import { orderDraftsRepo, type TypedOrderPreview } from '../../data/repositories/orderDraftsRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { retailerIdFor } from '../retailerId';
import type { RetailerRow } from '../../types/retailer';
import { SIGNED_OUT_NOTE, dropRefused, submitWrite, useOutbox } from '../offline/outbox';
import { forgetShop } from '../offline/shopCache';
import { useRetailerSearch, shopLine } from '../useSearch';
import { hapticConfirm } from '../haptics';
import { hideKeyboard } from '../keyboard';
import { BigButton, BottomSheet, EmptyState, Field, FirmWriteNotice, InlineError, ListRow, MCard, MInput, MTextarea, SearchBar } from '../ui';
import { inr, todayIndiaYmd } from '../../utils/format';
import { checkPromise } from '../../utils/promiseCheck';
import { indiaIsoDate } from '../../utils/indiaDate';
import { useVoiceInput } from './OrderWriter';
import PickProducts, { usePickCart } from './PickProducts';
import { cartTotals, pickCartKey, rateLabel, savedCartAt, toOrderItems, type PickRate } from '../pickCart';

type OrderMode = 'type' | 'pick';
const modeKey = (userId?: number) => `avatar-mobile-order-mode-v1:${userId ?? 'anonymous'}`;
const lastPickKey = (userId: number | undefined, firm: string) => `avatar-mobile-pick-last-v1:${userId ?? 'anonymous'}:${firm}`;
const typedKey = (userId: number, firm: string, retailer: string) => `avatar-mobile-typed-v1:${userId}:${firm}:${retailer}`;
const lastTypedKey = (userId: number, firm: string) => `avatar-mobile-typed-last-v1:${userId}:${firm}`;
const readRow = (key: string): RetailerRow | null => { try { const row = JSON.parse(readLocal(key) || 'null'); return row?.ledgerName ? row : null; } catch { return null; } };
const readLocal = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const writeLocal = (key: string, value: string | null) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch {  } };
const readTyped = (key: string): { text: string; note: string; savedAt: string | null } | null => {
  try {
    const d = JSON.parse(readLocal(key) || 'null');
    if (!d || (typeof d.text !== 'string' && typeof d.note !== 'string')) return null;
    return { text: String(d.text || ''), note: String(d.note || ''), savedAt: typeof d.savedAt === 'string' ? d.savedAt : null };
  } catch { return null; }
};
const NOTE_MAX = 500;

const inDays = (n: number) => indiaIsoDate(Date.now() + n * 86_400_000);
const lastBillText = (days: number | null | undefined) => (days == null ? 'No bill yet' : days <= 0 ? 'Billed today' : days === 1 ? 'Last bill yesterday' : `Last bill ${days} days ago`);
const minutesSince = (iso: string | null) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null; };
function agoText(iso: string | null): string {
  const m = minutesSince(iso);
  if (m == null) return 'earlier';
  if (m < 2) return 'just now';
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

export default function QuickOrder() {
  const { firm } = useApp();
  const { user } = useAuth();
  const online = useOutbox((s) => s.online);
  const outboxItems = useOutbox((s) => s.items);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [retailer, setRetailer] = useState<RetailerRow | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [noteCut, setNoteCut] = useState(false);
  const [typedAt, setTypedAt] = useState<string | null>(null);
  const [promiseOn, setPromiseOn] = useState(false);
  const [promiseAmount, setPromiseAmount] = useState('');
  const [promiseDate, setPromiseDate] = useState(inDays(7));
  const [moneyOpen, setMoneyOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ forText: string; loading: boolean; data?: TypedOrderPreview; error?: string } | null>(null);
  const [done, setDone] = useState<{ key?: string; ref?: string; queued?: boolean; picked?: boolean; promise?: boolean; promiseMissed?: boolean; shop?: string } | null>(null);
  const voice = useVoiceInput((t) => setText((v) => (v.trim() ? `${v.trim()}\n${t}` : t)));
  const [mode, setModeState] = useState<OrderMode>(() => (readLocal(modeKey(user?.id)) === 'pick' ? 'pick' : 'type'));
  const setMode = (m: OrderMode) => { setModeState(m); writeLocal(modeKey(user?.id), m); };
  useEffect(() => { setModeState(readLocal(modeKey(user?.id)) === 'pick' ? 'pick' : 'type'); }, [user?.id]);
  const cart = usePickCart(user?.id, firm, retailer?.ledgerName || null);
  const [rates, setRates] = useState<Record<string, PickRate>>({});
  const picked = cartTotals(cart.lines, rates);
  const firmOk = !!firm && firm !== '__combined__';

  const preset = sp.get('retailer');
  const presetRow = useAsync(async () => {
    if (!preset || !firm || firm === '__combined__') return null;
    const res = await retailerRepo.list({ firm, search: preset, limit: 5 } as any).catch(() => null);
    const mine = (res?.rows || []).find((r: RetailerRow) => r.ledgerName === preset);
    if (mine) return mine;
    const one = await retailerRepo.detail(retailerIdFor(firm, preset), firm).catch(() => null) as any;
    if (one?.ok && one.retailer) return (one.outsideList ? { id: one.retailer.id, ledgerName: one.retailer.ledgerName, state: one.retailer.state, firm, notMine: true } : one.retailer) as RetailerRow;
    if (one?.error) setError(one.error);
    return null;
  }, [preset, firm]);
  useEffect(() => { if (presetRow.data && !retailer) setRetailer(presetRow.data); }, [presetRow.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (preset || retailer || !user?.id || !firmOk) return;
    const pickRow = readRow(lastPickKey(user.id, firm));
    const typedRow = readRow(lastTypedKey(user.id, firm));
    const typed = typedRow ? readTyped(typedKey(user.id, firm, typedRow.ledgerName)) : null;
    const noShop = readTyped(typedKey(user.id, firm, ''));
    const at = (iso: string | null | undefined) => Date.parse(iso || '') || 0;
    const pickAt = pickRow ? at(savedCartAt(readLocal(pickCartKey(user.id, firm, pickRow.ledgerName)))) : 0;
    if (typedRow && typed && (!pickRow || (typed.text.trim() && at(typed.savedAt) > pickAt)) && at(typed.savedAt) >= at(noShop?.savedAt)) { setRetailer(typedRow); setModeState('type'); return; }
    if (pickRow) { setRetailer(pickRow); setModeState('pick'); }
  }, [user?.id, firm]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!user?.id || !firmOk || !retailer) return;
    const key = lastPickKey(user.id, firm);
    if (cart.lines.length) writeLocal(key, JSON.stringify(retailer));
    else { try { if (JSON.parse(readLocal(key) || 'null')?.ledgerName === retailer.ledgerName) writeLocal(key, null); } catch { writeLocal(key, null); } }
  }, [user?.id, firm, retailer, cart.lines.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setRates({}); }, [retailer?.ledgerName]);

  const tKey = user?.id && firmOk ? typedKey(user.id, firm, retailer?.ledgerName || '') : null;
  const prevTKey = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevTKey.current;
    prevTKey.current = tKey;
    if (!tKey) return;
    const saved = readTyped(tKey);
    if (saved && (saved.text.trim() || saved.note.trim())) { setText(saved.text); setNote(saved.note); setTypedAt(saved.savedAt); return; }
    if (prev && prev.endsWith(':')) {
      writeLocal(prev, null);
      if (text.trim() || note.trim()) writeLocal(tKey, JSON.stringify({ text, note, savedAt: new Date().toISOString() }));
      return;
    }
    if (prev) { setText(''); setNote(''); }
    setTypedAt(null);
  }, [tKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tKey || tKey !== prevTKey.current) return;
    if (text.trim() || note.trim()) writeLocal(tKey, JSON.stringify({ text, note, savedAt: new Date().toISOString() }));
    else writeLocal(tKey, null);
  }, [text, note]); // eslint-disable-line react-hooks/exhaustive-deps
  const typedNow = !!(text.trim() || note.trim());
  useEffect(() => {
    if (!user?.id || !firmOk || !retailer || !tKey) return;
    const key = lastTypedKey(user.id, firm);
    const saved = readTyped(tKey);
    if (saved && (saved.text.trim() || saved.note.trim())) writeLocal(key, JSON.stringify(retailer));
    else if (readRow(key)?.ledgerName === retailer.ledgerName) writeLocal(key, null);
  }, [tKey, typedNow]); // eslint-disable-line react-hooks/exhaustive-deps

  const notMine = !!(retailer as { notMine?: boolean } | null)?.notMine;
  const due = Number(retailer?.outstanding || 0);
  const limit = retailer?.creditLimit != null ? Number(retailer.creditLimit) : null;
  const over = limit != null && limit >= 0 && due > limit;
  const overBy = over ? due - (limit || 0) : 0;
  useEffect(() => { setPromiseOn(false); setPromiseAmount(''); setPromiseDate(inDays(7)); setMoneyOpen(false); }, [retailer?.ledgerName]);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).length;
  const promiseCheck = checkPromise({ date: promiseDate, amount: promiseAmount, balance: due, overReason: 'Includes the new order' });
  const promiseOk = !promiseOn || (Number(promiseAmount) > 0 && !!promiseDate && !promiseCheck.error);
  const hasOrder = mode === 'pick' ? picked.lines > 0 : lines > 0;
  const canPost = !!retailer && hasOrder && firm !== '__combined__' && promiseOk && !posting;
  const compact = mode === 'pick' && !moneyOpen;
  const cartAt = retailer && user?.id && firmOk && cart.lines.length ? savedCartAt(readLocal(pickCartKey(user.id, firm, retailer.ledgerName))) : null;
  const cartOld = (minutesSince(cartAt) ?? 0) >= 30;
  const previewNow = preview && preview.forText === text ? preview : null;
  // Something the office would have to check: it is shown before the order goes, never after.
  const toLookAt = (d?: TypedOrderPreview | null) => !!d && !!(d.unsure || d.notes?.length || (d.typed || 0) > (d.lines?.length || 0) + (d.notes?.length || 0));
  const seenDoubts = mode === 'type' && toLookAt(previewNow?.data);
  const pickedAsk = useDebouncedValue(mode === 'pick' ? String(picked.amount) : '', 500);
  const ahead = useAsync(() => (mode === 'pick' && online && retailer && firmOk && !notMine && Number(pickedAsk) > 0 ? orderManagementRepo.creditAhead(firm, retailer.ledgerName, Number(pickedAsk)).catch(() => null) : Promise.resolve(null)), [mode, online, firm, retailer?.ledgerName, pickedAsk]);
  const afterThis = creditAfterWords(mode === 'pick' ? (picked.lines ? ahead.data?.check : null) : previewNow?.data?.credit);

  /** What the office will read. Null when it could not be read here. */
  async function checkTyped() {
    if (!retailer || !lines || !firmOk) return null;
    const forText = text;
    setPreview({ forText, loading: true });
    try {
      const data = await orderDraftsRepo.preview({ firm, retailerLedgerName: retailer.ledgerName, text: forText });
      setPreview(data?.ok ? { forText, loading: false, data } : { forText, loading: false, error: data?.error || 'Could not read it. You can still post it.' });
      return data?.ok ? data : null;
    } catch (e: any) { setPreview({ forText, loading: false, error: e?.message || 'Could not read it. You can still post it.' }); return null; }
  }

  // The refused copy waits in the Offline Queue until the corrected order of the same shop is posted in its place.
  const refusedRef = useRef<{ shop: string; write: Awaited<ReturnType<typeof submitWrite>> } | null>(null);
  function dropOldRefusal() {
    if (refusedRef.current && refusedRef.current.shop === retailer?.ledgerName) dropRefused(refusedRef.current.write);
    refusedRef.current = null;
  }
  useEffect(() => { if (refusedRef.current) setError(''); }, [text, cart.lines, mode, retailer?.ledgerName]); // eslint-disable-line react-hooks/exhaustive-deps

  const readRef = useRef<HTMLDivElement>(null);
  async function post() {
    if (!retailer || !canPost) return;
    hapticConfirm();
    setPosting(true); setError('');
    try {
      if (mode === 'type' && online && firmOk && !previewNow?.data && !previewNow?.error && toLookAt(await checkTyped())) {
        window.setTimeout(() => readRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
        return;
      }
      const w = mode === 'pick'
        ? await submitWrite({
          entityType: 'order', firm, label: `Order · ${retailer.ledgerName} · ${picked.lines} product(s)`,
          payload: { firm, retailerLedgerName: retailer.ledgerName, salesman: user?.name || null, orderDate: todayIndiaYmd(), items: toOrderItems(cart.lines, rates), submit: true, note: note.trim() || null, priceForRetailer: true },
        })
        : await submitWrite({
          entityType: 'order_draft_text', firm, label: `Order · ${retailer.ledgerName} · ${lines} line(s)`,
          payload: { firm, retailerLedgerName: retailer.ledgerName, salesman: user?.name || null, text, note: note.trim() || null, submit: true, quick: true },
        });
      if (!(w.queued || w.status === 'synced' || w.status === 'conflict')) {
        dropOldRefusal();
        refusedRef.current = { shop: retailer.ledgerName, write: w };
        setError(w.error || 'The order did not save. Try again.'); return;
      }
      dropOldRefusal();
      const ref = w.resultRef;
      forgetShop(retailerIdFor(retailer.firm || firm, retailer.ledgerName)); forgetShop(retailerIdFor(firm, retailer.ledgerName));
      if (mode === 'pick') { cart.clear(); writeLocal(lastPickKey(user?.id, firm), null); }
      let promised = false;
      if (promiseOn) {
        const p = await submitWrite({
          entityType: 'collection_promise', firm, label: `Promise · ${retailer.ledgerName}`,
          payload: { firm, retailerLedgerName: retailer.ledgerName, salesman: user?.name || null, relatedOrder: ref || null, relatedOrderKey: ref ? null : w.key || null, outstandingAmount: due, promiseAmount: Number(promiseAmount), promiseDate, promiseNote: ref ? `Taken with order ${ref}${over ? ', over the credit limit' : ''}` : `Taken with an order${over ? ' over the credit limit' : ''}`,
            recordedOn: indiaIsoDate(), confirmOver: promiseCheck.over === true || notMine, overReason: promiseCheck.over || notMine ? `Includes the new order${ref ? ` ${ref}` : ''}` : '' },
        });
        promised = p.status === 'synced' || p.status === 'conflict' || p.queued;
      }
      setDone({ key: w.key, ref, queued: w.queued, picked: mode === 'pick', promise: promised, promiseMissed: promiseOn && !promised, shop: retailer.ledgerName });
      setText(''); setNote(''); setNoteCut(false); setTypedAt(null); setPreview(null); setPromiseAmount(''); setPromiseOn(false);
      if (tKey) writeLocal(tKey, null);
    } catch (e: any) { setError(e?.message || 'The order did not go. Try again.'); }
    finally { setPosting(false); }
  }

  if (done) {
    const item = done.key ? outboxItems.find((i) => i.key === done.key) : undefined;
    const status = item?.status || (done.queued ? 'pending' : 'synced');
    const ref = item?.resultRef || done.ref;
    const sent = status === 'synced' || status === 'conflict';
    const signedOut = !sent && item?.error === SIGNED_OUT_NOTE;
    const refused = status === 'failed' || status === 'unauthorized';
    const title = sent ? 'Order sent to the office'
      : refused ? 'Saved on the phone, not sent yet'
      : signedOut ? 'Saved on the phone — sign in again to send it'
      : online ? 'Saved on the phone — sending now'
      : 'Saved — it goes when you are back online';
    const body = sent
      ? `${ref ? `Order ${ref}. ` : ''}${done.picked ? 'The office checks the rates and approves it.' : 'The office checks the products and approves it.'}`
      : refused ? `${item?.error || 'The office did not take it.'} It stays in the Outbox; you can try it again from there.`
      : signedOut ? 'Your login ran out. It stays on this phone and sends by itself once you sign in again.'
      : online ? 'This changes to the order number as soon as the office has it. You can leave this screen; it carries on sending.'
      : 'It is in the Outbox and sends by itself when the internet is back or the app is opened.';
    return (
      <div className="space-y-4 pt-8 text-center">
        <div className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${refused ? 'bg-[var(--bad-bg)]' : sent ? 'bg-[var(--ok-bg)]' : 'bg-[var(--warn-bg)]'}`}>
          {sent
            ? <svg viewBox="0 0 24 24" width={32} height={32} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="text-[var(--ok)]"><path d="M20 6L9 17l-5-5" /></svg>
            : <svg viewBox="0 0 24 24" width={30} height={30} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={refused ? 'text-[var(--bad)]' : 'text-[var(--warn)]'}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>}
        </div>
        <div className="font-[family-name:var(--f-display)] text-[19px] font-semibold" aria-live="polite">{title}</div>
        {done.shop && <div className="text-[14px] font-semibold text-[var(--text-2)]">{done.shop}</div>}
        <div className="text-[14px] text-[var(--text-3)]">{body}{done.promise ? ' The payment promise went with it.' : ''}{done.promiseMissed ? ' The payment promise did not save -- add it from Collect.' : ''}</div>
        <div className="space-y-2 pt-2">
          <BigButton onClick={() => { setDone(null); setRetailer(null); }}>Take another order</BigButton>
          {(refused || signedOut || !sent) && <BigButton tone="ghost" onClick={() => nav('/m/outbox')}>Open the Outbox</BigButton>}
          <BigButton tone="ghost" onClick={() => nav('/m/orders')}>My orders</BigButton>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-6">
      <FirmWriteNotice firm={firm} />
      <button onClick={() => setPickOpen(true)} className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3 text-left shadow-[var(--sh-1)] active:bg-[var(--surface-3)]">
        <div className="min-w-0">
          <div className="text-[13px] text-[var(--text-3)]">Retailer</div>
          <div className={`break-words text-[16px] font-semibold ${retailer ? 'text-[var(--text)]' : 'text-[var(--text-4)]'}`}>{retailer?.ledgerName || (presetRow.loading && preset ? 'Loading…' : 'Choose who the order is for')}</div>
        </div>
        <span className="shrink-0 text-[14px] font-semibold text-[var(--accent-text)]">{retailer ? 'Change' : 'Choose'}</span>
      </button>

      {notMine && <div className="rounded-[var(--r-lg)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-4 py-3 text-[13px] text-[var(--warn)]">Not in your list of shops. You can still take its order.</div>}
      {retailer && (compact ? (
        <button type="button" onClick={() => setMoneyOpen(true)} aria-label={notMine ? 'Show the payment promise' : 'Show what the shop owes and the payment promise'}
          className={`flex w-full items-center justify-between gap-2 rounded-[var(--r-lg)] border px-4 py-2 text-left ${over ? 'border-[var(--bad-line)] bg-[var(--bad-bg)]' : 'border-[var(--border-soft)] bg-[var(--surface)]'}`}>
          <span className={`text-[13.5px] ${over ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-2)]'}`}>
            {notMine ? (promiseOn ? 'Payment promise added' : 'Payment promise') : <>Owes {inr(due)}{limit == null ? '' : ` of ${inr(limit)} limit`}{over ? ' · over' : ''}{promiseOn ? ' · promise added' : ''}</>}
          </span>
          <span className="shrink-0 text-[13px] font-semibold text-[var(--accent-text)]">{promiseOn ? 'Show' : notMine ? 'Add' : 'Promise'}</span>
        </button>
      ) : (<>
        {!notMine && <section className={`rounded-[var(--r-lg)] border px-4 py-3 ${over ? 'border-[var(--bad-line)] bg-[var(--bad-bg)]' : 'border-[var(--border-soft)] bg-[var(--surface)]'}`}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] text-[var(--text-3)]">Owes now</span>
            <span className={`font-[family-name:var(--f-display)] text-[19px] font-semibold tabular-nums ${over ? 'text-[var(--bad)]' : 'text-[var(--text)]'}`}>{inr(due)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] text-[var(--text-3)]">Credit limit</span>
            <span className="text-[15px] font-semibold tabular-nums text-[var(--text-2)]">{limit == null ? 'Not set' : inr(limit)}</span>
          </div>
          {limit != null && limit > 0 && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-3)]" aria-hidden>
              <div className={`h-full rounded-full ${over ? 'bg-[var(--bad)]' : due > limit * 0.8 ? 'bg-[var(--warn)]' : 'bg-[var(--ok)]'}`} style={{ width: `${Math.min(100, Math.round((due / limit) * 100))}%` }} />
            </div>
          )}
          {over && <div className="mt-2 text-[13px] text-[var(--bad)]">Over the limit by {inr(overBy)}. The office may hold the order for payment; a promise helps it through.</div>}
        </section>}

        <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[14.5px] font-semibold text-[var(--text)]">Payment promise</div>
              <div className="text-[12.5px] text-[var(--text-3)]">{promiseOn ? 'Goes to the office with the order.' : 'Optional. Add one if they said when they will pay.'}</div>
            </div>
            <button type="button" onClick={() => setPromiseOn((v) => !v)}
              className={`min-h-11 shrink-0 rounded-full border px-4 text-[14px] font-semibold ${promiseOn ? 'border-[var(--border)] text-[var(--text-2)]' : 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-text)]'}`}>
              {promiseOn ? 'Remove' : 'Add'}
            </button>
          </div>
          {promiseOn && (
            <div className="mt-3 space-y-2.5">
              <Field label="Amount ₹"><MInput type="text" inputMode="decimal" value={promiseAmount} placeholder="How much" onChange={(e) => setPromiseAmount(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} /></Field>
              {due > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setPromiseAmount(String(Math.round(due)))} className="min-h-10 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-medium text-[var(--text-2)] active:bg-[var(--surface-3)]">All due · {inr(due)}</button>
                  {over && overBy < due && <button type="button" onClick={() => setPromiseAmount(String(Math.round(overBy)))} className="min-h-10 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-medium text-[var(--text-2)] active:bg-[var(--surface-3)]">Over the limit · {inr(overBy)}</button>}
                </div>
              )}
              <Field label="By date"><MInput type="date" value={promiseDate} min={inDays(0)} onChange={(e) => setPromiseDate(e.target.value)} /></Field>
              {promiseCheck.error && promiseAmount && <div className="text-[12.5px] text-[var(--bad)]">{promiseCheck.error}</div>}
              {promiseCheck.over && !promiseCheck.error && <div className="text-[12.5px] text-[var(--text-3)]">More than the {inr(due)} owed: noted as including this new order.</div>}
              <div className="flex flex-wrap gap-2">
                {[3, 7, 15, 30].map((d) => (
                  <button type="button" key={d} onClick={() => setPromiseDate(inDays(d))} className={`min-h-10 rounded-full border px-3 text-[13px] font-medium ${promiseDate === inDays(d) ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>In {d} days</button>
                ))}
              </div>
            </div>
          )}
          {mode === 'pick' && <button type="button" onClick={() => setMoneyOpen(false)} className="mt-2 min-h-10 w-full text-center text-[13px] font-semibold text-[var(--accent-text)]">Fold this away</button>}
        </section>
      </>))}

      <div>
        <div className="mb-1.5 px-1 text-[14px] font-semibold text-[var(--text-2)]">The order</div>
        <div role="group" aria-label="How to write the order" className="mb-2.5 grid grid-cols-2 gap-1 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface-3)] p-1">
          {([['type', 'Type it'], ['pick', 'Pick products']] as const).map(([m, label]) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
              className={`min-h-11 rounded-[calc(var(--r-md)-4px)] text-[14.5px] font-semibold ${mode === m ? 'bg-[var(--surface)] text-[var(--text)] shadow-[var(--sh-1)]' : 'text-[var(--text-3)]'}`}>
              {label}{m === 'pick' && picked.lines > 0 ? ` · ${picked.lines}` : ''}
            </button>
          ))}
        </div>
        {mode === 'type' && picked.lines > 0 && (
          <div className="mb-2.5 flex items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--warn-line,var(--border))] bg-[var(--warn-bg)] px-3 py-2 text-[13px] text-[var(--warn)]">
            <span>{picked.lines} product{picked.lines === 1 ? '' : 's'} picked for this shop{cartAt ? ` ${agoText(cartAt)}` : ''}, not posted yet.</span>
            <button type="button" onClick={() => setMode('pick')} className="min-h-10 shrink-0 font-semibold text-[var(--accent-text)]">Open them</button>
          </div>
        )}
        {mode === 'pick' && retailer && cartOld && (
          <div className="mb-2.5 rounded-[var(--r-md)] border border-[var(--warn-line,var(--border))] bg-[var(--warn-bg)] px-3 py-2 text-[13px] text-[var(--warn)]">
            Saved {agoText(cartAt)} and not posted yet. Post it below, or take the lines out if the shop no longer wants them.
          </div>
        )}
        {mode === 'pick' && !retailer ? (
          <div className="rounded-[var(--r-lg)] border border-dashed border-[var(--border)] px-4 py-5 text-center text-[13.5px] text-[var(--text-3)]">Choose the retailer first, then pick the products. Each retailer's picked order stays saved on this phone until you post it.</div>
        ) : mode === 'pick' ? (
          <PickProducts userId={user?.id} role={user?.role || ''} firm={firm} online={online} retailer={retailer?.ledgerName || null}
            lines={cart.lines} setLines={cart.setLines} onRates={setRates} />
        ) : (<>
        {typedAt && text.trim() && (minutesSince(typedAt) ?? 0) >= 2 && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--surface-2)] px-3 py-2 text-[13px] text-[var(--text-3)]">
            <span>Typed {agoText(typedAt)}, not posted yet.</span>
            <button type="button" onClick={() => { setText(''); setNote(''); setTypedAt(null); }} className="min-h-10 shrink-0 font-semibold text-[var(--accent-text)]">Clear it</button>
          </div>
        )}
        <div className="relative">
          <MTextarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Type it the way the retailer said it, one item a line:\nduke 7w 100 pc\n9w high beam 50'} />
          {voice.supported && (
            <button type="button" onClick={() => (voice.listening ? voice.stop() : voice.start())} aria-label={voice.listening ? 'Stop voice input' : 'Speak the order'}
              className={`absolute bottom-2 right-2 grid h-12 w-12 place-items-center rounded-full ${voice.listening ? 'animate-pulse bg-[var(--bad)] text-white' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>
              <svg viewBox="0 0 24 24" width={19} height={19} fill="none" stroke="currentColor" strokeWidth={1.8}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8" /></svg>
            </button>
          )}
        </div>
        <div className="mt-1.5 px-1 text-[13px] text-[var(--text-3)]">{voice.listening ? 'Listening… tap the mic to stop.' : lines ? `${lines} line${lines === 1 ? '' : 's'}. The office matches the products. Kept on this phone until you post it.` : 'Hindi, English or both is fine.'}</div>
        {voice.voiceError && <div className="mt-1 px-1 text-[12.5px] text-[var(--warn)]">{voice.voiceError}</div>}
        { }
        {retailer && lines > 0 && online && (
          <button type="button" onClick={() => void checkTyped()} disabled={!!previewNow?.loading}
            className="mt-2 min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)] disabled:opacity-60">
            {previewNow?.loading ? 'Reading it…' : previewNow?.data ? 'Read it again' : 'Check what the office will read'}
          </button>
        )}
        {previewNow?.error && <div className="mt-2 px-1 text-[13px] text-[var(--warn)]">{previewNow.error}</div>}
        {previewNow?.data?.lines && (
          <div ref={readRef}><MCard className="mt-2">
            {previewNow.data.lines.map((l, i) => (
              <div key={i} className="border-b border-[var(--border-soft)] px-3 py-2 last:border-b-0">
                <div className="text-[12.5px] text-[var(--text-4)]">“{l.said}”</div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className={`min-w-0 text-[14px] ${l.product ? 'font-semibold text-[var(--text)]' : 'italic text-[var(--text-3)]'}`}>{l.product || 'The office picks the product'}</div>
                  <div className="shrink-0 text-right text-[13px] tabular-nums text-[var(--text-2)]">{l.qty} {l.unit}{l.rate > 0 ? ` × ${rateLabel(l.rate)}` : ''}{l.amount > 0 ? <div className="font-semibold">{inr(l.amount)}</div> : null}</div>
                </div>
                {(l.info || []).map((f, j) => <div key={`i${j}`} className="text-[12.5px] text-[var(--text-3)]">{f}</div>)}
                {l.flags.map((f, j) => <div key={j} className="text-[12.5px] text-[var(--warn)]">{f}</div>)}
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-2 bg-[var(--surface-2)] px-3 py-2 text-[14px]">
              <span className="text-[var(--text-3)]">{previewNow.data.unsure ? `${previewNow.data.unsure} line${previewNow.data.unsure === 1 ? '' : 's'} for the office to check` : (previewNow.data.typed || 0) > previewNow.data.lines.length + (previewNow.data.notes?.length || 0) ? `${previewNow.data.lines.length} of ${previewNow.data.typed} lines read` : 'All lines read'}</span>
              <span className="font-semibold tabular-nums">{inr(previewNow.data.total || 0)}</span>
            </div>
            {!!previewNow.data.notes?.length && <div className="border-t border-[var(--border-soft)] px-3 py-2 text-[12.5px] text-[var(--text-3)]">Not a product, sent as a note: {previewNow.data.notes.map((n) => `“${n}”`).join(', ')}</div>}
            {afterThis && <div className={`border-t border-[var(--border-soft)] px-3 py-2 text-[13px] font-semibold ${afterThis.over ? 'text-[var(--bad)]' : 'text-[var(--text-2)]'}`}>{afterThis.text}.{afterThis.more && <span className="block font-normal text-[var(--text-4)]">{afterThis.more}</span>}</div>}
          </MCard></div>
        )}
        </>)}
        {mode === 'pick' && afterThis && <div className={`mt-2 px-1 text-[13px] font-semibold ${afterThis.over ? 'text-[var(--bad)]' : 'text-[var(--text-2)]'}`}>{afterThis.text}.{afterThis.more && <span className="block font-normal text-[var(--text-4)]">{afterThis.more}</span>}</div>}
      </div>

      <div>
        <div className="mb-1.5 flex items-baseline justify-between px-1">
          <span className="text-[14px] font-semibold text-[var(--text-2)]">Note for the office <span className="font-normal text-[var(--text-4)]">(optional)</span></span>
          {note.length > NOTE_MAX - 100 && <span className={`text-[12.5px] tabular-nums ${note.length >= NOTE_MAX ? 'text-[var(--warn)]' : 'text-[var(--text-4)]'}`}>{note.length}/{NOTE_MAX}</span>}
        </div>
        <MInput value={note} placeholder="Scheme, discount, delivery…"
          onChange={(e) => { const v = e.target.value; setNoteCut(v.length > NOTE_MAX); setNote(v.slice(0, NOTE_MAX)); }} />
        { }
        {noteCut && <div className="mt-1 px-1 text-[12.5px] text-[var(--warn)]">A note can be {NOTE_MAX} letters at most; the rest was left out.</div>}
      </div>

      { }
      <div className="sticky bottom-0 z-20 -mx-3 border-t border-[var(--border-soft)] bg-[var(--bg)] px-3 pb-2 pt-2 [@media(max-height:460px)_and_(min-width:600px)]:static">
        {error && <div className="mb-2" role="alert"><InlineError title="Not sent" error={error} /></div>}
        {seenDoubts && !error && <div className="mb-2 px-1 text-[13px] font-semibold text-[var(--warn)]" role="status">Look at the marked lines above. Change them, or post and the office checks them.</div>}
        <BigButton onClick={() => { hideKeyboard(); void post(); }} disabled={!canPost}>
          {posting ? 'Saving…' : !retailer ? 'Choose the retailer first' : !hasOrder ? (mode === 'pick' ? 'Add products first' : 'Type the order first') : !promiseOk ? 'Fill the promise, or remove it' : mode === 'pick' && picked.amount > 0 ? `Post order · ${inr(picked.amount)}` : seenDoubts ? 'Post anyway' : 'Post order'}
        </BigButton>
      </div>

      {user?.role === 'Admin' && <button onClick={() => nav('/m/order/detailed')} className="min-h-11 w-full text-center text-[13.5px] font-semibold text-[var(--accent-text)]">Match the products myself</button>}
      <RetailerPicker open={pickOpen} onClose={() => setPickOpen(false)} firm={firm} onPick={(r) => { setRetailer(r); setPickOpen(false); }} />
    </div>
  );
}

function RetailerPicker({ open, onClose, firm, onPick }: { open: boolean; onClose: () => void; firm: string; onPick: (r: RetailerRow) => void }) {
  const [q, setQ] = useState('');
  const { rows } = useRetailerSearch(firm, q, open);
  return (
    <BottomSheet open={open} onClose={onClose} title="Choose the retailer" search={<SearchBar value={q} onChange={setQ} placeholder="Search retailer…"  autoFocus />}>
      <MCard className="mt-3">
        {rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.trim() ? 'No retailer found' : 'Type to search'} /></div>
          : rows.map((r: any) => (
            <ListRow key={r.id} title={r.ledgerName} subtitle={shopLine(r, lastBillText(r.inactiveDays))}
              right={r.outstanding > 0 ? inr(r.outstanding) : undefined}
              rightSub={r.outstanding > 0 ? 'owes' : undefined}
              onClick={() => onPick(r)} />
          ))}
      </MCard>
    </BottomSheet>
  );
}
