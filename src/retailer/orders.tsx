import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BigButton, BottomSheet, EmptyState, Field, FilterChips, InlineError, ListRow, MCard, MTextarea, Notice, SectionTitle, Skeleton, Spinner, Stepper, StatusText, type Tone } from '../mobile/ui';
import { inr, displayDate } from '../utils/format';
import { api, SignedOut, type Order, type ShortLine, type OrderHoldNote } from './api';

function HoldNote({ hold }: { hold: OrderHoldNote }) {
  const { t, reason } = useLang();
  return (
    <div role="status" className="mt-3 rounded-[var(--r-md)] bg-[var(--bad-bg)] px-3 py-2 text-[13px] text-[var(--bad)]">
      <b>{hold.amount > 0 ? t('On payment hold — please pay {a}', { a: inr(hold.amount) }) : t('On payment hold')}</b>
      <span className="block text-[12px]">{reason(hold.reason)}{t('. ')}{t(hold.kind === 'shop' ? 'Your orders will be sent once the payment is in. Call us if you have paid.' : 'This order will be sent once the payment is in. Call us if you have paid.')}</span>
    </div>
  );
}
import { useCart } from './cart';
import { OrderTimeline } from './kit';
import { UpdatesFeed } from './updates';
import { fmtRate, gstOf, itemsWord, money, PriceText, useLazyPrices, useLoad, waNumber, type SignedOutFn } from './shared';
import { Fill, useLang, useT } from './lang';
import { progressWords } from './progressWords';
import { waitingIds, watchWaitingOrders } from '../mobile/offline/billWatch';

function useBillWatch(rows: Order[] | undefined, reload: () => void) {
  const watch = (rows || []).map((o) => ({ id: o.id, status: o.status, progress: o.hold ? null : o.progress || null, date: o.date }));
  const ids = waitingIds(watch);
  const key = ids.map((id) => `${id}:${watch.find((w) => w.id === id)?.progress?.key}`).join(',');
  React.useEffect(() => {
    if (!key) return undefined;
    return watchWaitingOrders({ rows: watch, ask: async (list) => (await api.orderProgress(list)).rows, onMoved: reload });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

const STAGE_TONE: Record<string, Tone> = { 'Under review': 'amber', Confirmed: 'blue', Dispatched: 'purple', Delivered: 'green', Cancelled: 'red', Draft: 'ink' };
type Tab = 'cart' | 'orders' | 'short' | 'updates';

function Cart({ onPlaced, onSignedOut }: { onPlaced: (n: string, whatsApp?: string) => void; onSignedOut: SignedOutFn }) {
  const cart = useCart();
  const nav = useNavigate();
  const { t, line } = useLang();
  const me = useLoad(() => api.me(), [], onSignedOut);
  const officeWa = waNumber(me.data?.account.orderWhatsApp);
  const [sureClear, setSureClear] = useState(false);
  const prices = useLazyPrices(cart.lines.map((l) => l.name), true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'app' | 'wa'>('');
  const [error, setError] = useState('');
  const rate = (name: string, fallback?: number) => prices[name] ?? fallback ?? 0;
  const items = cart.lines.reduce((s, l) => s + l.qty * rate(l.name, l.rate), 0);
  const gst = cart.lines.reduce((s, l) => s + l.qty * rate(l.name, l.rate) * (gstOf(l.name) || 0) / 100, 0);
  const gstMissing = cart.lines.some((l) => rate(l.name, l.rate) > 0 && gstOf(l.name) == null);
  const total = items + gst;
  const [doubt, setDoubt] = useState<{ says: string; wa: boolean } | null>(null);
  React.useEffect(() => { setDoubt(null); }, [cart.lines]);
  async function place(viaWhatsApp = false, sure = false) {
    if (busy) return;
    setBusy(viaWhatsApp ? 'wa' : 'app'); setError('');
    const lines = cart.lines.map((l) => ({ name: l.name, qty: l.qty, unit: l.unit }));
    try {
      const r = await api.placeOrder(cart.requestId, lines.map((l) => ({ name: l.name, qty: l.qty })), note, sure);
      let wa = '';
      if (viaWhatsApp && officeWa) {
        const text = [`Order ${r.orderNumber}`, ...lines.map((l, i) => `${i + 1}. ${l.name} x ${l.qty}${l.unit ? ` ${l.unit}` : ''}`), note ? `Note: ${note}` : ''].filter(Boolean).join('\n');
        wa = `https://wa.me/${officeWa}?text=${encodeURIComponent(text)}`;
      }
      setDoubt(null); cart.clear(); cart.newRequest(); setNote('');
      onPlaced(r.orderNumber, wa);
    } catch (e: any) {
      if (e instanceof SignedOut) onSignedOut();
      else if (e?.data?.needConfirm) setDoubt({ says: e.message, wa: viaWhatsApp });
      else {
        if (e?.data?.earlierOrder) cart.newRequest();
        setError(/failed to fetch|load failed|networkerror/i.test(e?.message || '') ? 'No answer from Avatar. Check the internet and press Send again. It will not be sent twice.' : e?.message || 'Could not send the order. Try again.');
      }
    } finally { setBusy(''); }
  }
  if (!cart.lines.length) {
    return <EmptyState title={t('Your cart is empty')} sub={t('Find products and see your price in Products, then add them here.')} action={<button type="button" onClick={() => nav('/r/products')} className="min-h-11 rounded-[var(--r-md)] bg-[var(--accent)] px-4 text-[13px] font-bold text-white active:bg-[var(--accent-hover)]">{t('Browse products')}</button>} />;
  }
  const byUnit = new Map<string, number>();
  for (const l of cart.lines) { const u = l.unit.replace(/\.$/, '') || 'pcs'; byUnit.set(u, (byUnit.get(u) || 0) + l.qty); }
  const pieces = [...byUnit].map(([u, n]) => (/^pcs?$/i.test(u) ? t('{n} pcs', { n }) : `${n} ${u}`)).join(' + ');
  return (
    <div className="space-y-3">
      <MCard>{cart.lines.map((l) => {
        const r = rate(l.name, l.rate);
        return (
          <div key={l.name} className="flex items-center gap-2 border-b border-[var(--border)] py-2 pl-3 pr-1 last:border-b-0">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold leading-snug">{l.name}</div>
              <div className="text-[13px] text-[var(--text-3)]"><PriceText price={prices[l.name] ?? (l.rate || undefined)} unit={l.unit} inSum />{r > 0 ? ` × ${l.qty} = ${money(r * l.qty)}` : ''}</div>
            </div>
            <Stepper max={100000} value={l.qty} onChange={(n) => cart.set({ name: l.name, unit: l.unit, rate: l.rate }, n)} />
            { }
            <button type="button" aria-label={t('Remove {n}', { n: l.name })} onClick={() => cart.set({ name: l.name, unit: l.unit, rate: l.rate }, 0)}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[15px] font-bold leading-none text-[var(--text-4)] active:bg-[var(--surface-3)]">×</button>
          </div>
        );
      })}</MCard>
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[13px] text-[var(--text-3)]">{line(itemsWord(cart.lines.length))} · {pieces}</span>
        <button type="button" onClick={() => { if (sureClear) { cart.clear(); setSureClear(false); } else { setSureClear(true); window.setTimeout(() => setSureClear(false), 4000); } }}
          className={`min-h-11 rounded-full px-3 text-[13px] font-semibold ${sureClear ? 'bg-[var(--bad-bg)] text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>{t(sureClear ? 'Tap again to empty the cart' : 'Clear cart')}</button>
      </div>
      <button type="button" onClick={() => nav('/r/products')} className="flex min-h-11 w-full items-center justify-center rounded-[var(--r-md)] border border-dashed border-[var(--border)] text-[13px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">{t('+ Add more products')}</button>
      <Field label={t('Note for Avatar (optional)')}><MTextarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Delivery time, transport, anything else')} /></Field>
      <p className="px-1 text-[12px] text-[var(--text-3)]">{t('Prices are your rates today. Avatar reviews every order and confirms the final quantities and amount on the bill.')}</p>
      { }
      <div className="sticky bottom-0 z-20 -mx-3 space-y-2 border-t border-[var(--border)] bg-[var(--bg)] px-3 pb-2 pt-3">
        {error && <Notice tone="red" role="alert">{line(error)}</Notice>}
        <div className="space-y-0.5 px-1">
          <div className="flex items-baseline justify-between text-[13px] text-[var(--text-2)]"><span>{t('Items at your rates')}</span><span className="r-num">{money(items)}</span></div>
          <div className="flex items-baseline justify-between text-[13px] text-[var(--text-2)]"><span>{t('GST')}</span><span className="r-num">{gstMissing ? `${gst > 0 ? `${money(gst)} + ` : ''}${t('rest on the bill')}` : money(gst)}</span></div>
          <div className="flex items-baseline justify-between text-[15px] font-bold"><span>{t(gstMissing ? 'Total so far' : 'Total with GST')}</span><span className="r-num">{money(total)}</span></div>
        </div>
        {doubt && <Notice tone="amber" role="alert">{line(doubt.says)}</Notice>}
        {doubt
          ? <BigButton onClick={() => void place(doubt.wa, true)} disabled={!!busy} busy={!!busy}>{busy ? t('Sending order…') : t('It is right, send it')}</BigButton>
          : <BigButton onClick={() => void place()} disabled={!!busy} busy={busy === 'app'}>{busy === 'app' ? t('Sending order…') : t('Send order · {a}', { a: money(total) })}</BigButton>}
        {officeWa && !doubt && (
          <button type="button" onClick={() => void place(true)} disabled={!!busy} aria-busy={busy === 'wa' || undefined}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--r-md)] text-[13px] font-semibold text-[var(--text-2)] active:bg-[var(--surface-3)] disabled:opacity-40">
            {busy === 'wa' && <Spinner size={14} />}{t(busy === 'wa' ? 'Sending order…' : 'Send order and share on WhatsApp')}</button>
        )}
      </div>
    </div>
  );
}

function OrderSent({ number, onDone }: { number: string; onDone: () => void }) {
  const t = useT();
  React.useEffect(() => { const t = window.setTimeout(onDone, 3200); return () => window.clearTimeout(t); }, [onDone]);
  return (
    <div role="status" onClick={onDone} className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_42%,var(--band-2,#3f2a6b)_0%,#17121f_72%)] px-8 text-center text-white">
      <div className="relative">
        {Array.from({ length: 12 }).map((_, i) => <span key={i} className="r-ray" style={{ ['--a' as any]: `${i * 30}deg`, animationDelay: `${120 + (i % 3) * 60}ms` }} />)}
        <div className="r-burst grid h-28 w-28 place-items-center rounded-full bg-white text-[54px] font-black text-[var(--accent)] shadow-[0_0_80px_20px_color-mix(in_srgb,var(--accent)_50%,transparent)]">✓</div>
      </div>
      <div className="r-h mt-10 text-[28px]">{t('Order sent!')}</div>
      <div className="mt-1 text-[15px] text-white/75"><Fill text={t('Order {n} is with Avatar.')} n={<b className="r-num text-white">{number}</b>} /><br />{t("You'll see it confirmed here.")}</div>
      <div className="mt-8 rounded-full bg-white/10 px-5 py-2 text-[13px] font-semibold text-white/80">{t('Track it →')}</div>
    </div>
  );
}

function stageWord(o: Order): string {
  if (o.dispatch?.status === 'Delivery Issue') return 'Held up';
  if (o.dispatch && o.dispatch.sentQty > 0 && o.dispatch.leftQty > 0 && o.stage !== 'Delivered') return 'Part sent';
  return o.stage === 'Dispatched' ? 'On the way' : o.stage;
}

function PartNote({ part }: { part: { got: number; asked: number } }) {
  const { t } = useLang();
  return <div className="mt-2 text-[12.5px] font-semibold text-[var(--warn)]">{t('Only part confirmed: {n} of {all} pieces', { n: part.got, all: part.asked })}</div>;
}

export function OrdersScreen({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const cart = useCart();
  const [sp, setSp] = useSearchParams();
  const asked = sp.get('tab') as Tab | null;
  const tab: Tab = asked && ['cart', 'orders', 'updates', 'short'].includes(asked) ? asked : cart.lines.length ? 'cart' : 'orders';
  const orders = useLoad(() => api.orders(), [], onSignedOut);
  const short = useLoad(() => api.shortages(), [], onSignedOut);
  const [open, setOpen] = useState<Order | null>(null);
  useBillWatch(orders.data?.rows, orders.reload);
  React.useEffect(() => { setOpen((cur) => (cur ? (orders.data?.rows || []).find((o) => o.id === cur.id) || cur : cur)); }, [orders.data]);
  const { t, line, reason } = useLang();
  const [placed, setPlaced] = useState<string | null>(null);
  const [placedWa, setPlacedWa] = useState('');
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const shortByBill = useMemo(() => {
    const m = new Map<string, ShortLine[]>();
    for (const l of short.data?.rows || []) m.set(l.bill, [...(m.get(l.bill) || []), l]);
    return [...m.entries()];
  }, [short.data]);
  const pending = (short.data?.rows || []).filter((l) => l.status !== 'Recovered').length;

  function reorder(o: Order) {
    for (const it of o.items) if (it.ordered > 0) cart.set({ name: it.name, unit: it.unit, rate: it.rate }, it.ordered);
    setOpen(null); setSp({ tab: 'cart' });
  }

  return (
    <div className="space-y-3">
      {placed && <Notice tone="green" role="status"><Fill text={t('Order {n} sent. Avatar will review and confirm it; follow it below.')} n={<b>{placed}</b>} />{placedWa && <a href={placedWa} target="_blank" rel="noreferrer" className="mt-2 flex min-h-11 items-center justify-center rounded-full bg-[#25D366] px-4 text-[14px] font-bold text-white">{t('Share it on WhatsApp →')}</a>}</Notice>}
      <FilterChips<Tab> fit value={tab} onChange={(v) => setSp({ tab: v })} options={[
        { key: 'cart', label: `${t('Cart')}${cart.lines.length ? ` (${cart.lines.length})` : ''}` },
        { key: 'orders', label: t('Orders') },
        { key: 'updates', label: t('Updates') },
        { key: 'short', label: `${t('Still owed')}${pending ? ` (${pending})` : ''}` },
      ]} />
      {tab === 'updates' && <UpdatesFeed onSignedOut={onSignedOut} />}
      {tab === 'cart' && <Cart onSignedOut={onSignedOut} onPlaced={(n, wa) => { setPlaced(n); setPlacedWa(wa || ''); setCelebrate(n); setSp({ tab: 'orders' }); orders.reload(); }} />}
      {celebrate && <OrderSent number={celebrate} onDone={() => setCelebrate(null)} />}
      {tab === 'orders' && (
        orders.loading && !orders.data ? <Skeleton rows={6} /> : orders.error ? <InlineError error={orders.error} onRetry={orders.reload} /> :
          !orders.data?.rows.length ? <EmptyState title={t('No orders yet')} sub={t('Orders you send show here until they are delivered.')} /> : (
            <div className="space-y-2.5">{orders.data.rows.map((o) => (
              <button key={o.id} type="button" onClick={() => setOpen(o)} className="r-card r-press block w-full p-4 text-left">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <span><span className="block text-[15px] font-bold">{o.number}</span><span className="block text-[12px] text-[var(--text-3)]">{displayDate(o.date)} · {line(itemsWord(o.items.length))}</span></span>
                  <span className="r-num text-right text-[17px] font-extrabold">{money(o.total)}{o.plusGst && <span className="block text-[11.5px] font-normal text-[var(--text-3)]">+ GST</span>}</span>
                </div>
                { }
                {o.placedBy && <div className="-mt-2 mb-2.5 text-[12.5px] font-semibold text-[var(--accent-text)]">{line(o.placedBy)}</div>}
                <OrderTimeline stage={o.stage} />
                {o.partConfirmed && <PartNote part={o.partConfirmed} />}
                {o.hold && <HoldNote hold={o.hold} />}
                {o.dispatch?.statusLine && <div className="mt-2 text-[12.5px] font-semibold text-[var(--text-2)]">{line(o.dispatch.statusLine)}{o.dispatch.toCome ? <span className="block font-normal text-[var(--text-3)]">{t('Still to come')}: {o.dispatch.toCome}</span> : null}</div>}
                {o.stage === 'Cancelled' && <div className="mt-2.5 rounded-[var(--r-md)] bg-[var(--bad-bg)] px-3 py-2 text-[12.5px] leading-snug text-[var(--bad)]">{o.reason ? <><b>{t('Why it was cancelled')}:</b> {reason(o.reason)}</> : t('Avatar cancelled this order. Tap to ask why.')}</div>}
                {!o.hold && !o.dispatch?.statusLine && o.progress?.key && progressWords(o.progress, t) && <div className="mt-2 text-[12.5px] text-[var(--text-2)]">{progressWords(o.progress, t)}</div>}
              </button>
            ))}</div>
          )
      )}
      {tab === 'short' && (
        short.loading && !short.data ? <Skeleton rows={6} /> : short.error ? <InlineError error={short.error} onRetry={short.reload} /> :
          !shortByBill.length ? <EmptyState title={t('Nothing is owed to you')} sub={t('When a bill goes out with fewer items than you ordered, the missing items show here.')} /> : (
            <div className="space-y-3">{shortByBill.map(([bill, lines]) => (
              <div key={bill}>
                <SectionTitle>{bill} · {displayDate(lines[0].date)}</SectionTitle>
                <MCard>{lines.map((l, i) => (
                  <ListRow key={i} title={l.item} subtitle={<span>{t('{n} ordered', { n: l.ordered })} · {t('{n} sent', { n: l.sent })} · <b>{t('{n} short', { n: l.short })}</b></span>} right={inr(l.value)} rightSub={<StatusText tone={l.status === 'Recovered' ? 'green' : 'amber'}>{t(l.status === 'Shortage Pending' ? 'Pending' : l.status)}</StatusText>} />
                ))}</MCard>
              </div>
            ))}</div>
          )
      )}
      <BottomSheet open={!!open} onClose={() => setOpen(null)} title={open ? `${open.number} · ${t(stageWord(open))}` : ''}
        footer={open ? <BigButton tone="ghost" onClick={() => reorder(open)}>{t('Order these again')}</BigButton> : undefined}>
        {open && <div className="space-y-3">
          <div className="text-[13px] text-[var(--text-3)]">{displayDate(open.date)} · {open.hold ? t('On payment hold') : line(open.dispatch?.statusLine || open.status)} · {open.placedBy ? line(open.placedBy) : t('You placed this order')}</div>
          {open.stage === 'Cancelled' && (
            <Notice tone="red">
              <b>{t('Why it was cancelled')}:</b> {open.reason ? reason(open.reason) : t('Please ask the office why.')}
              <Link to="/r/chat" className="mt-1 block font-bold underline">{t('Ask Avatar about it')} →</Link>
            </Notice>
          )}
          {open.partConfirmed && <PartNote part={open.partConfirmed} />}
          {open.hold && <HoldNote hold={open.hold} />}
          {open.dispatch && (open.dispatch.transporterName || open.dispatch.lrNumber || open.dispatch.toCome || open.dispatch.status === 'Delivery Issue') && (
            <div className="rounded-[14px] bg-[var(--surface-3)] px-3 py-2.5 text-[13px] leading-snug">
              {[open.dispatch.transporterName, open.dispatch.lrNumber ? `LR ${open.dispatch.lrNumber}` : '', open.dispatch.vehicleNumber, open.dispatch.expectedDeliveryDate ? t('expected {d}', { d: displayDate(open.dispatch.expectedDeliveryDate.replace(/-/g, '')) }) : ''].filter(Boolean).join(' · ')}
              {open.dispatch.toCome && <span className="block font-semibold">{t('Still to come')}: {open.dispatch.toCome}</span>}
              {open.dispatch.status === 'Delivery Issue' && <span className="block text-[var(--bad)]">{line(open.dispatch.statusLine)}{t('. ')}<Link to="/r/chat" className="font-bold underline">{t('Ask Avatar about it')} →</Link></span>}
            </div>
          )}
          {!open.hold && open.progress?.key && progressWords(open.progress, t) && <div className="r-card p-3 text-[13.5px] font-semibold">{progressWords(open.progress, t)}{open.progress.billDate ? <span className="block text-[12px] font-normal text-[var(--text-3)]">{t('Bill date')} {displayDate(open.progress.billDate)}</span> : null}</div>}
          <MCard>{open.items.map((it, i) => (
            <ListRow key={i} title={it.name} subtitle={`${t('{n} ordered', { n: it.ordered })}${it.confirmed != null && it.confirmed !== it.ordered ? ` · ${t('{n} confirmed', { n: it.confirmed })}` : ''} ${it.unit}${it.sent != null && (open.dispatch?.sentQty || 0) > 0 ? ` · ${t('{n} sent', { n: it.sent })}` : ''}${it.short && (open.dispatch?.sentQty || 0) > 0 ? ` · ${t('{n} still to come', { n: it.short })}` : ''}`} right={it.amount ? money(it.amount) : '—'} rightSub={it.rate ? t('{a} each', { a: fmtRate(it.rate) }) : undefined} />
          ))}</MCard>
          <div className="flex justify-between px-1 text-[14px] font-bold"><span>{t('Total')}</span><span>{money(open.total)}{open.plusGst ? ' + GST' : ''}</span></div>
        </div>}
      </BottomSheet>
    </div>
  );
}
