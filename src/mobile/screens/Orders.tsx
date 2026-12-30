import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import type { OrderAsk, OrderItemRow, OrderRow, OrdersListResponse, OrderHold } from '../../types/orderManagement';
import { FilterChips, MCard, ListRow, BottomSheet, BigButton, MInput, MTextarea, Skeleton, EmptyState, Pill, StatusText, Tone, InlineError, Notice, SearchBar } from '../ui';
import { rateLabel } from '../pickCart';
import { creditAfterWords } from '../../lib/creditAfter';
import { retailerIdFor } from '../retailerId';
import { useProductSearch } from '../useSearch';
import { inr, ymdToDisplay, isoToTimeAgo, inrExact } from '../../utils/format';
import { shareFile, shareOrCopy } from '../share';
import { useRegisterRefresh } from '../usePullToRefresh';
import { hapticConfirm } from '../haptics';
import { readPack, writePack } from '../offline/db';
import { OrderState, STATUS_TONE } from '../orderState';
import { useOutbox } from '../offline/outbox';
import { useBillWatch } from '../offline/fullSync';
import { ORDER_DATE_PRESETS, orderDateBounds, inOrderDates, type OrderDatePreset } from '../../app/orderDateRange';
import { dispatchWord, transportWords } from '../../utils/dispatchWords';
import { isOpenOrder } from '../../utils/openOrders';
import { twinGap } from '../../../server/lib/orderWorklist.mjs';
import { lineNoteParts, officeNotes } from '../../utils/orderNotes';

type F = 'all' | 'Submitted' | 'Approved' | 'Payment Hold' | 'Draft';
const FILTERS: { key: F; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'Submitted', label: 'Submitted' }, { key: 'Approved', label: 'Approved' }, { key: 'Payment Hold', label: 'Held' }, { key: 'Draft', label: 'Draft' },
];

export default function Orders({ approvals = false }: { approvals?: boolean }) {
  const { firm } = useApp();
  const { user, permissions } = useAuth();
  const nav = useNavigate();
  const canPost = user?.role === 'Admin' || user?.role === 'Salesman' || user?.role === 'Senior Salesman' || !!permissions?.createOrders;
  const online = useOutbox((s) => s.online);
  const [filter, setFilter] = useState<F>(approvals ? 'Submitted' : 'all');
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(async () => {
    if (approvals) return orderManagementRepo.list({ firm, status: 'Submitted' });
    if (!online) {
      if (!user?.id) throw new Error('Sign in to browse cached orders offline.');
      const pack = await readPack<OrdersListResponse>(user.id, firm, 'myOrders');
      if (pack) { setCachedAt(pack.cachedAt); return pack.data; }
      return orderManagementRepo.list({ firm }); 
    }
    setCachedAt(null);
    const fresh = await orderManagementRepo.list({ firm });
    if (user?.id) writePack({ ownerUserId: user.id, firm, kind: 'myOrders', role: user.role, data: fresh }).catch(() => {  });
    return fresh;
  }, [firm, approvals, online, user?.id]);
  useBillWatch(online && !approvals ? (data?.rows as any[] | undefined) : null, firm, reload);
  const [datePreset, setDatePreset] = useState<OrderDatePreset>('today');
  const dateBounds = orderDateBounds(datePreset);
  const byStatus = (data?.rows || []).filter((row) => approvals || filter === 'all' || row.status === filter);
  const rows = byStatus.filter((row) => inOrderDates(row.order_date, dateBounds));
  const olderOpen = datePreset === 'all' ? 0 : byStatus.filter((row) => !inOrderDates(row.order_date, dateBounds) && isOpenOrder(row)).length; 
  const [sel, setSel] = useState<OrderRow | null>(null);
  const [sp, setSp] = useSearchParams();
  const askedOrder = sp.get('order');
  useEffect(() => {
    if (!askedOrder || !data) return;
    const hit = (data.rows || []).find((row) => String(row.order_number) === askedOrder);
    if (hit) { setFilter('all'); setDatePreset('all'); setSel(hit); }
    const p = new URLSearchParams(sp); p.delete('order'); setSp(p, { replace: true });
  }, [askedOrder, data]); // eslint-disable-line react-hooks/exhaustive-deps

  useRegisterRefresh(reload);
  const outItems = useOutbox((s) => s.items);
  const waitingHere = approvals ? [] : outItems.filter((i) => (i.entityType === 'order' || i.entityType === 'order_draft_text') && i.status !== 'synced' && i.status !== 'conflict'  && (!i.ownerUserId || !user?.id || i.ownerUserId === user.id));
  const [done, setDone] = useState('');

  return (
    <div className="space-y-3">
      { }
      {!approvals && canPost && <BigButton onClick={() => nav('/m/order')}>Post an order</BigButton>}
      {done && <div role="status" className="rounded-[var(--r-md)] bg-[var(--surface-3)] px-3 py-2 text-[13px] font-semibold" onClick={() => setDone('')}>{done}</div>}
      {waitingHere.length > 0 && (
        <MCard>
          <div className="px-3 pt-2 text-[12px] font-bold text-[var(--warn)]">On this phone, not sent yet ({waitingHere.length})</div>
          {waitingHere.map((i) => (
            <ListRow key={i.key} title={String(i.label || 'Order').replace(/^Order · /, '')}
              subtitle={<span>{isoToTimeAgo(i.createdAt)} · {i.status === 'unauthorized' ? 'Sign in again to send it' : i.status === 'failed' || i.status === 'conflict' ? `Not sent: ${i.error || 'tap to see'}` : i.status === 'syncing' ? 'Sending…' : online ? 'Sending soon' : 'Sends when the internet is back'}</span>}
              right="" rightSub={<StatusText tone={i.status === 'failed' || i.status === 'unauthorized' || i.status === 'conflict' ? 'red' : 'amber'}>{i.status === 'syncing' ? 'Sending' : 'Waiting'}</StatusText>}
              onClick={() => nav('/m/outbox')} />
          ))}
        </MCard>
      )}
      {!approvals && <FilterChips options={FILTERS} value={filter} onChange={setFilter} />}
      <FilterChips options={ORDER_DATE_PRESETS} value={datePreset} onChange={setDatePreset} />
      {olderOpen > 0 && (
        <button className="w-full rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-left text-[12px] font-semibold text-[var(--warn)]" onClick={() => setDatePreset('all')}>
          {olderOpen} older open order{olderOpen === 1 ? '' : 's'} not shown — tap to see all dates
        </button>
      )}
      {cachedAt && data && (
        <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">
          Offline — showing orders cached {isoToTimeAgo(cachedAt)}. Will refresh automatically once you're back online.
        </div>
      )}
      {loading ? <Skeleton rows={6} /> : error ? <InlineError error={error} onRetry={reload} /> : rows.length === 0 ? <EmptyState title={datePreset !== 'all' && byStatus.length ? 'No orders on these dates' : approvals ? 'Nothing waiting for approval' : filter === 'all' ? 'No orders yet' : 'No orders with this status'} sub={approvals ? 'New orders from the team will show up here.' : undefined} /> : (
        <>
          <MCard>
            {rows.slice(0, 100).map((o) => (
              <ListRow key={o.id} title={o.retailer_ledger_name} subtitle={<span>{o.order_number} · {ymdToDisplay(o.order_date)}{o.salesmanLabel || o.salesman ? ` · ${o.salesmanLabel || o.salesman}` : ''}{/retailer|order page/i.test(o.created_by || '') ? ' · from the shop app' : ''}{o.hold && !['Rejected', 'Cancelled'].includes(o.status) ? <b className="text-[var(--bad)]"> · {o.hold.kind === 'shop' ? 'shop on hold' : 'on hold'}</b> : null}</span>}
                right={inr(o.total_amount)} rightSub={!o.dispatch && shortProgress((o as any).progress) ? <StatusText tone={progressTone((o as any).progress) || STATUS_TONE[o.status] || 'ink'}>{shortProgress((o as any).progress)}</StatusText> : <OrderState o={o} />} onClick={() => setSel(o)} />
            ))}
          </MCard>
          {rows.length > 100 && <div className="pb-2 text-center text-[12px] text-[var(--text-4)]">Showing most recent 100 of {rows.length} — narrow with a status filter to see more</div>}
        </>
      )}
      <OrderSheet order={sel} onClose={() => setSel(null)} onChanged={(text?: string) => { setSel(null); if (text) setDone(text); reload(); }} />
    </div>
  );
}

const ITEM_EDITABLE = ['Draft', 'Submitted', 'Payment Hold', 'Shortage Pending'];
const AFTER_APPROVAL = ['Approved', 'Partially Approved'];
const linesEditable = (o: OrderRow) => String((o as any).tally_export_status || '') !== 'Exported'
  && (ITEM_EDITABLE.includes(o.status) || AFTER_APPROVAL.includes(o.status));
const qtyLockedAfterApproval = (o: OrderRow) => AFTER_APPROVAL.includes(o.status) && !['Queued', 'Failed'].includes(String((o as any).tally_export_status || ''));

function DispatchBox({ d }: { d?: OrderRow['dispatch'] }) {
  if (!d) return null;
  const tw = transportWords(d);
  return (
    <div className="rounded-[var(--r-md)] border border-[var(--border-soft)] p-3 text-[13.5px]">
      <div className="font-semibold text-[var(--text)]">{d.statusLine}</div>
      {tw && <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">{tw}</div>}
      {d.items.some((it) => it.sentQty > 0 || it.shortQty > 0) && (
        <div className="mt-2 space-y-1">
          {d.items.map((it) => (
            <div key={it.name} className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="min-w-0 break-words text-[var(--text-2)]">{it.name}</span>
              <span className="shrink-0 tabular-nums">{it.sentQty} of {it.orderedQty}{it.unit ? ` ${it.unit}` : ''} sent{it.shortQty ? <b className="text-[var(--bad)]"> · {it.shortQty} short</b> : null}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const QUICK_HOLD = ['High outstanding', 'Overdue bills', 'Over credit limit', 'Cheque bounced', 'Promise not kept'];
const QUICK_REJECT = ['Duplicate order', 'Shop cancelled', 'Wrong shop', 'Rates not agreed', 'Not in stock'];

type Ask = { title: string; label: string; quick?: string[]; confirm: string; tone?: 'danger' | 'primary'; shopBox?: boolean; run: (reason: string, shopMessage?: string) => void };
function ReasonSheet({ ask, onClose, busy }: { ask: Ask | null; onClose: () => void; busy: boolean }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [forShop, setForShop] = useState('');
  useEffect(() => { setText(''); setErr(''); setForShop(''); }, [ask?.title]);
  if (!ask) return null;
  const go = () => { const v = text.trim(); if (!v) { setErr('Write a reason first. It is kept on the order.'); return; } ask.run(v, forShop.trim()); };
  return (
    <BottomSheet open={!!ask} onClose={onClose} title={ask.title} footer={<BigButton tone={ask.tone || 'primary'} onClick={go} disabled={busy}>{busy ? 'Working…' : ask.confirm}</BigButton>}>
      <div className="space-y-2">
        {ask.quick && <div className="flex flex-wrap gap-1.5">{ask.quick.map((q) => (
          <button key={q} type="button" onClick={() => { setText(q); setErr(''); }} className={`min-h-9 rounded-full border px-3 text-[13px] ${text === q ? 'border-[var(--accent)] font-semibold text-[var(--accent-text)]' : 'border-[var(--border)]'}`}>{q}</button>
        ))}</div>}
        <label className="block text-[12px] text-[var(--text-4)]">{ask.label}
          <MTextarea rows={3} maxLength={300} value={text} onChange={(e) => { setText(e.target.value); if (err) setErr(''); }} aria-label={ask.label} />
        </label>
        {ask.shopBox && <label className="block text-[12px] text-[var(--text-4)]">Message for the shop (optional, the shop reads this in its app)
          <MTextarea rows={2} maxLength={300} value={forShop} onChange={(e) => setForShop(e.target.value)} />
        </label>}
        {err && <div role="alert" className="text-[12px] font-semibold text-[var(--bad)]">{err}</div>}
      </div>
    </BottomSheet>
  );
}

function ShopMoney({ shop, hold, after, onAgain }: { shop: any; hold: OrderHold | null; after: ReturnType<typeof creditAfterWords>; onAgain: () => void }) {
  if (!shop && !hold) return null;
  if (shop?.status === 'Not Ready') return (
    <div role="status" className="space-y-1.5 rounded-[var(--r-md)] border border-[var(--warn)] bg-[var(--warn-bg)] p-2.5 text-[13px] text-[var(--warn)]">
      <div><b>Payment check not ready.</b> {shop.message}</div>
      <div className="text-[12px]">Approve waits for it, or the owner goes ahead with a reason.</div>
      <button type="button" className="min-h-10 rounded-[var(--r-md)] bg-[var(--surface)] px-3 text-[13px] font-bold text-[var(--accent-text)]" onClick={onAgain}>Check again</button>
      {shop.lastOrders?.length > 0 && <div className="text-[12px] text-[var(--text-3)]">Last orders: {shop.lastOrders.map((o: any) => `${o.number} ${inr(o.total)} (${o.status})`).join(' · ')}</div>}
    </div>
  );
  return (
    <div className="space-y-1.5 rounded-[var(--r-md)] border border-[var(--border)] p-2.5 text-[13px]">
      {shop && <div className="grid grid-cols-3 gap-2">
        <div><div className="text-[11px] text-[var(--text-4)]">Owes now</div><div className="font-bold">{inr(shop.owes)}</div></div>
        <div><div className="text-[11px] text-[var(--text-4)]">Credit limit</div><div className={`font-bold ${shop.over ? 'text-[var(--bad)]' : ''}`}>{shop.limit != null ? inr(shop.limit) : '—'}</div>{shop.usedPct != null && <div className="text-[11px] text-[var(--text-4)]">{shop.usedPct}% used</div>}</div>
        <div><div className="text-[11px] text-[var(--text-4)]">Overdue</div><div className={`font-bold ${Number(shop.overdue) > 0 ? 'text-[var(--warn)]' : ''}`}>{shop.overdue == null ? '—' : inr(shop.overdue)}</div></div>
      </div>}
      {shop && <div className={`text-[12px] font-semibold ${shop.over ? 'text-[var(--warn)]' : 'text-[var(--ok)]'}`}>{shop.basis === 'limit' ? (shop.over ? `Over its limit by ${inr(shop.overBy)}` : 'Within its credit limit now') : shop.over ? 'Owes more than the Credit Control hold line' : 'Payment: OK'}</div>}
      {after && <div className={`text-[12px] font-semibold ${after.over ? 'text-[var(--bad)]' : 'text-[var(--text-2)]'}`}>{after.text}.{after.more && <span className="block font-normal text-[var(--text-4)]">{after.more}</span>}</div>}
      {shop?.lastOrders?.length > 0 && <div className="text-[12px] text-[var(--text-3)]">Last orders: {shop.lastOrders.map((o: any) => `${o.number} ${inr(o.total)} (${o.status})`).join(' · ')}</div>}
    </div>
  );
}

function OrderSheet({ order, onClose, onChanged }: { order: OrderRow | null; onClose: () => void; onChanged: (text?: string) => void }) {
  const { user, permissions } = useAuth();
  const { companies } = useApp();
  const nav = useNavigate();
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfNote, setPdfNote] = useState('');
  const isApprover = user?.role === 'Accountant' || user?.role === 'Admin';
  const detail = useAsync(() => order ? (isApprover ? orderManagementRepo.detailWithShop(order.id, order.firm) : orderManagementRepo.detail(order.id, order.firm)) : Promise.resolve(null as any), [order?.id, order?.firm, isApprover]);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [msg, setMsg] = useState('');
  const [goAhead, setGoAhead] = useState<null | ((reason: string) => Promise<any>)>(null);
  const [question, setQuestion] = useState<null | { ask: OrderAsk; answer: (yes: boolean) => void }>(null);
  const [noteText, setNoteText] = useState('');
  const [editing, setEditing] = useState<OrderItemRow | null>(null);
  const [edited, setEdited] = useState<{ total: number; qty: number } | null>(null);
  const [savedNote, setSavedNote] = useState('');
  React.useEffect(() => { setEdited(null); setSavedNote(''); setEditing(null); setMsg(''); setGoAhead(null); setAsk(null); }, [order?.id]);
  if (!order) return null;
  const activeOrder = order;
  const canApprove = isApprover && order.status === 'Submitted';
  const ownWaiting = !isApprover && order.status === 'Submitted' && !!user?.name
    && [order.created_by, order.salesman, order.salesmanLabel].some((n) => String(n || '').trim().toLowerCase() === String(user.name).trim().toLowerCase());
  const canEdit = ((user?.role === 'Admin' || user?.role === 'Accountant' || !!permissions?.approveOrders) && linesEditable(order)) || ownWaiting;
  const items: OrderItemRow[] = detail.data?.items || [];
  const hold: OrderHold | null = detail.data?.hold || order.hold || null;
  const shop = detail.data?.shop || null;
  const fresh: OrderRow = detail.data?.order?.id === order.id ? detail.data.order : order;
  const total = edited ? edited.total : Number(fresh.total_amount) || 0;
  const totalQty = edited ? edited.qty : fresh.total_qty;
  const seen = fresh !== order && detail.data?.linesKey ? { lines: detail.data.linesKey } : { total, qty: Number(totalQty) || 0 };
  function afterEdit(r: any, note: string) {
    const after = items.map((it) => (r?.item && it.id === r.item.id ? { ...it, ...r.item } : it));
    setEdited({ total: Number(r?.totalAmount ?? total), qty: after.reduce((a, it) => a + (Number(it.ordered_qty) || 0), 0) });
    setSavedNote(note);
    setEditing(null);
    detail.reload();
  }

  async function run(fn: (overrideReason?: string) => Promise<any>, done: string | ((r: any) => string), overrideReason?: string) {
    hapticConfirm();
    setBusy(true); setMsg(''); setGoAhead(null);
    try {
      const r = await fn(overrideReason);
      if (r?.ok === false) {
        if (r.cancelled) return;
        setMsg(r.error || 'That did not go through.');
        if (r.changed) { setEdited(null); detail.reload(); return; }
        if ((r.onHold || r.notReady) && r.canOverride) setGoAhead(() => (why: string) => run(fn, done, why));
        return;
      }
      setAsk(null);
      onChanged(typeof done === 'function' ? done(r) : done);
    }
    catch (e: any) { setMsg(e.message || 'Failed'); } finally { setBusy(false); }
  }
  const askFirst = (a: OrderAsk) => new Promise<boolean>((resolve) => {
    setQuestion({ ask: a, answer: (yes) => { setQuestion(null); resolve(yes); } });
  });
  const no = order.order_number;
  const approve = () => run((overrideReason) => orderManagementRepo.approve(order.id, order.firm, undefined, { overrideReason, ask: askFirst, seen }), (r) => r?.tallyMessage || `${no} approved.`);
  const holdIt = () => setAsk({ title: `Hold ${no}?`, label: 'Why? The salesman and the shop see this.', quick: QUICK_HOLD, confirm: 'Put on payment hold', run: (why) => void run(() => orderManagementRepo.hold(order.id, order.firm, why), `${no} is on payment hold. The salesman and the shop are told.`) });
  const rejectIt = () => setAsk({ title: `Reject ${no}?`, label: 'Why? The salesman sees this.', quick: QUICK_REJECT, confirm: 'Reject this order', tone: 'danger', shopBox: true, run: (why, shop) => void run(() => orderManagementRepo.reject(order.id, order.firm, why, shop), `${no} rejected. The office can reopen it from the PC if this was a mistake.`) });
  const cancelIt = () => setAsk({ title: `Cancel ${no}?`, label: 'Why is it cancelled?', quick: ['Shop cancelled', 'Made by mistake', 'Duplicate order'], confirm: 'Cancel my order', tone: 'danger', shopBox: true, run: (why, shop) => void run(() => orderManagementRepo.cancel(order.id, order.firm, why, shop), `${no} cancelled.`) });
  const goAheadAsk = () => goAhead && setAsk({ title: `Go ahead with ${no} ${hold ? 'while on hold' : 'without the payment check'}?`, label: 'Why is it all right? (kept on the order)', quick: ['Payment received, not in Tally yet', 'Cheque in hand', 'Owner spoke to the shop'], confirm: 'Go ahead', run: (why) => void goAhead(why) });
  async function addNote() {
    const t = noteText.trim(); if (!t) return;
    setBusy(true);
    try { const r: any = await orderManagementRepo.addNote(order!.id, order!.firm, t); if (r?.ok === false) setMsg(r.error || 'Note not saved'); else { setNoteText(''); setSavedNote('Note added to the order.'); detail.reload(); } }
    catch (e: any) { setMsg(e?.message || 'Note not saved'); } finally { setBusy(false); }
  }

  async function shareOrder() {
    try {
      const outcome = await shareOrCopy(`Order ${activeOrder.order_number}`, [
        `Order ${activeOrder.order_number}`,
        activeOrder.retailer_ledger_name,
        `Status: ${activeOrder.status}`,
        `Value: ${inr(activeOrder.total_amount)}`,
      ].join('\n'));
      if (outcome !== 'cancelled') setMsg(outcome === 'copied' ? 'Order status copied.' : 'Order status shared.');
    } catch (cause: any) { setMsg(cause?.message || 'Could not share order status'); }
  }

  async function sendPdf() {
    setPdfBusy(true); setPdfNote('');
    try {
      const items: OrderItemRow[] = detail.data?.items || [];
      const { orderPdf, salesmanWords, salesmanNoteOf, ORDER_OPEN_STATUSES } = await import('../statementPdf');
      const firmName = companies.find((c) => c.key === activeOrder.firm)?.name || activeOrder.firm;
      const open = ORDER_OPEN_STATUSES.has(String(activeOrder.status));
      const bytes = await orderPdf({
        firmName, orderNo: activeOrder.order_number, orderDate: ymdToDisplay(activeOrder.order_date), retailer: activeOrder.retailer_ledger_name,
        salesman: activeOrder.salesman, status: activeOrder.status, total: Number(activeOrder.total_amount) || 0,
        salesmanNote: salesmanNoteOf(detail.data?.statusHistory),
        lines: items.map((it) => ({ name: it.display_product_name || it.stock_item_name, qty: Number(it.ordered_qty) || 0, unit: it.unit, rate: Number(it.rate) || 0, amount: Number(it.amount) || 0, wrote: open ? salesmanWords((it as any).note) : null })),
      });
      const safe = activeOrder.retailer_ledger_name.replace(/[^\p{L}\p{M}\p{N} ._&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Retailer';
      const outcome = await shareFile(bytes, `Order ${String(activeOrder.order_number).replace(/[\\/:*?"<>|]+/g, '-')} ${safe}.pdf`, 'application/pdf', `${activeOrder.retailer_ledger_name} · order ${activeOrder.order_number} · ${inr(activeOrder.total_amount)}`);
      if (outcome === 'downloaded') setPdfNote('The PDF is saved on this phone. Open WhatsApp, pick the contact and attach it.');
      else if (outcome === 'linked') setPdfNote('WhatsApp opened with a link to the PDF. Pick the contact and send.');
      else if (outcome === 'unsupported') setPdfNote('This phone could not share the PDF. Check the internet and try again.');
    } catch (cause: any) { setPdfNote(cause?.message || 'Could not make the PDF.'); }
    finally { setPdfBusy(false); }
  }

  return (
    <BottomSheet open={!!order} onClose={onClose} title={order.retailer_ledger_name}
      footer={canApprove ? (
        <div className="grid grid-cols-3 gap-2">
          <BigButton tone="ghost" onClick={holdIt} disabled={busy}>Hold</BigButton>
          <BigButton tone="danger" onClick={rejectIt} disabled={busy}>Reject</BigButton>
          <BigButton onClick={() => void approve()} disabled={busy}>{busy ? 'Working…' : 'Approve'}</BigButton>
        </div>
      ) : undefined}>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-[var(--text-4)]">{order.order_number}{order.salesmanLabel || order.salesman ? ` · ${order.salesmanLabel || order.salesman}` : ''}</span>
          {dispatchWord(detail.data?.dispatch ?? order.dispatch) ? <Pill tone={dispatchWord(detail.data?.dispatch ?? order.dispatch)!.tone}>{dispatchWord(detail.data?.dispatch ?? order.dispatch)!.text}</Pill> : <Pill tone={STATUS_TONE[order.status] || 'ink'}>{order.status}</Pill>}
        </div>
        <OrderProgress progress={(order as any).progress} />
        <DispatchBox d={detail.data?.dispatch ?? order.dispatch} />
        {detail.data?.twin && ['Submitted', 'Payment Hold', 'Shortage Pending'].includes(order.status) && (
          <div role="status" className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-2.5 text-[13px] text-[var(--warn)]">
            <b>Same products and quantities as {detail.data.twin.orderNumber}</b> ({twinGap(detail.data.twin.minutesApart)} apart). {isApprover ? 'If it was sent twice, reject one.' : 'If you sent it twice, cancel one.'}
          </div>
        )}
        { }
        {hold && !['Rejected', 'Cancelled'].includes(order.status) && (
          <div role="status" className="space-y-1.5 rounded-[var(--r-md)] border border-[var(--bad)] bg-[var(--bad-bg)] p-2.5 text-[13px] text-[var(--bad)]">
            <div><b>{hold.kind === 'shop' ? 'Shop on payment hold' : 'On payment hold'}:</b> {hold.reason}</div>
            {hold.amount > 0 && <div>Collect {inr(hold.amount)} (owed when held) before this order can go.</div>}
            <div className="text-[12px] opacity-90">Approve, dispatch and packing wait until the office releases the hold.</div>
            {!isApprover && <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" className="min-h-10 rounded-[var(--r-md)] bg-[var(--surface)] px-3 text-[13px] font-bold text-[var(--accent-text)]" onClick={() => nav(`/m/credit?new=promise&retailer=${encodeURIComponent(order.retailer_ledger_name)}&amount=${Math.round(hold.amount || 0)}`)}>Take a payment promise</button>
              <button type="button" className="min-h-10 rounded-[var(--r-md)] bg-[var(--surface)] px-3 text-[13px] font-bold text-[var(--text-2)]" onClick={() => nav(`/m/retailer/${encodeURIComponent(retailerIdFor(order.firm, order.retailer_ledger_name))}`)}>Open the shop</button>
            </div>}
          </div>
        )}
        {isApprover && <ShopMoney shop={shop} hold={hold} after={['Submitted', 'Payment Hold', 'Shortage Pending'].includes(order.status) || (detail.data?.paymentCheck?.thisOrder || 0) > 0 ? creditAfterWords(detail.data?.paymentCheck) : null} onAgain={detail.reload} />}
        { }
        {officeNotes(detail.data?.statusHistory).map((n) => (
          <div key={n.id} className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-2.5 text-[13.5px] text-[var(--text)]">
            <div className="whitespace-pre-wrap break-words">{n.text}</div>
            <div className="mt-0.5 text-[12px] text-[var(--text-3)]">{n.by ? `${n.by} · ` : ''}{isoToTimeAgo(n.at)}</div>
          </div>
        ))}
        <div className="flex items-center justify-between rounded-[var(--r-md)] bg-[var(--surface-3)] p-3">
          <span className="text-[12px] text-[var(--text-4)]">{totalQty} qty</span>
          <span className="text-[18px] font-bold">{inr(total)}</span>
        </div>
        {canEdit && items.length > 0 && <div className="px-1 text-[12px] text-[var(--text-4)]">{ownWaiting ? 'Tap a line to change its product or qty (until the office approves it).' : 'Tap a line to change its product, qty or rate.'}</div>}
        {savedNote && <div className="rounded-[var(--r-md)] bg-[var(--good-bg,var(--surface-3))] p-2.5 text-[12px] font-semibold text-[var(--good,var(--text-2))]">{savedNote}</div>}
        {detail.loading && !detail.data ? <Skeleton rows={3} /> : (
          <MCard>
            {items.map((it: OrderItemRow) => (
              <ListRow key={it.id} title={it.display_product_name || it.stock_item_name}
                subtitle={<span>{it.ordered_qty} {it.unit || ''} × {rateLabel(Number(it.rate) || 0)}
                  {isApprover && it.available_stock != null ? <span className={Number(it.fits_qty ?? it.available_stock) < Number(it.ordered_qty) ? 'font-semibold text-[var(--bad)]' : ''}> · {it.promised_stock ? `${it.free_stock} free (${it.available_stock} in stock, ${it.promised_stock} for other orders)` : `${it.available_stock} in stock`}</span> : null}
                  {it.approved_qty != null && Number(it.approved_qty) !== Number(it.ordered_qty) && !['Submitted', 'Draft'].includes(order.status) ? <span className="block font-semibold">Approved {Number(it.approved_qty) || 0} of {it.ordered_qty}</span> : null}
                  {String(it.stock_item_name).startsWith('To match: ') ? <span className="block font-semibold text-[var(--bad)]">{canEdit ? 'No product yet — tap to pick it' : 'No product yet — the office picks it'}</span> : null}{lineNoteParts(it.note).said ? <span className="block text-[var(--text-4)]">{lineNoteParts(it.note).said}</span> : null}
                  {lineNoteParts(it.note).check ? <span className="mt-0.5 block font-semibold text-[var(--bad)]">{lineNoteParts(it.note).check}</span> : null}</span>}
                right={inr(it.amount)} rightSub={canEdit ? 'Change' : it.item_status} onClick={canEdit ? () => { setSavedNote(''); setEditing(it); } : undefined} />
            ))}
          </MCard>
        )}
        {order.payment_hold_reason && !hold && <div className="rounded-[var(--r-md)] bg-[var(--bad-bg)] p-2.5 text-[12px] text-[var(--bad)]">Hold: {order.payment_hold_reason}</div>}
        {msg && <div role="alert" className="rounded-[var(--r-md)] bg-[var(--bad-bg)] p-2.5 text-[13px] text-[var(--bad)]">{msg}{goAhead && <button type="button" className="ml-2 font-bold underline" onClick={goAheadAsk}>Go ahead anyway</button>}</div>}
        {ownWaiting && (
          <div className="space-y-2 rounded-[var(--r-md)] border border-[var(--border)] p-2.5">
            <label className="block text-[12px] text-[var(--text-4)]">Add a note for the office
              <MTextarea rows={2} maxLength={480} value={noteText} onChange={(e) => setNoteText(e.target.value)} aria-label="Note for the office" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <BigButton tone="ghost" onClick={() => void addNote()} disabled={busy || !noteText.trim()}>Add note</BigButton>
              <BigButton tone="danger" onClick={cancelIt} disabled={busy}>Cancel order</BigButton>
            </div>
          </div>
        )}
        <BigButton onClick={() => void sendPdf()} disabled={pdfBusy || detail.loading || !detail.data}>{pdfBusy ? 'Making the PDF…' : 'Send order as PDF'}</BigButton>
        {pdfNote && <div className="text-[12px] text-[var(--text-3)]">{pdfNote}</div>}
        <BigButton tone="ghost" onClick={shareOrder}>Share order status</BigButton>
      </div>

      <ReasonSheet ask={ask} onClose={() => setAsk(null)} busy={busy} />
      <BottomSheet open={!!question} onClose={() => question?.answer(false)} title={question?.ask.title || ''}
        footer={<div className="grid grid-cols-2 gap-2"><BigButton tone="ghost" onClick={() => question?.answer(false)}>Go back</BigButton><BigButton onClick={() => question?.answer(true)}>{question?.ask.yes || 'Go ahead'}</BigButton></div>}>
        <div className="space-y-1 text-[13px]"><p>{question?.ask.body}</p>{(question?.ask.lines || []).map((l, i) => <div key={i}>• {l}</div>)}</div>
      </BottomSheet>
      <LineEditSheet order={order} item={editing} onClose={() => setEditing(null)} onSaved={afterEdit} rateLocked={ownWaiting} />
    </BottomSheet>
  );
}

function LineEditSheet({ order, item, onClose, onSaved, rateLocked = false }: { order: OrderRow; item: OrderItemRow | null; onClose: () => void; onSaved: (r: any, note: string) => void; rateLocked?: boolean }) {
  const [mode, setMode] = useState<'edit' | 'product'>('edit');
  const [qty, setQty] = useState('');
  const [rate, setRate] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const approvedAlready = qtyLockedAfterApproval(order);
  const askCount = (it: OrderItemRow) => !!it.billed_unit && !(Number(it.rate) > 0) && !rateLocked && !approvedAlready;
  React.useEffect(() => {
    if (!item) return;
    const unmatched = String(item.stock_item_name).startsWith('To match: ');
    setMode(unmatched ? 'product' : 'edit');
    setQty(askCount(item) ? '' : String(Number(item.ordered_qty) || ''));
    setRate(String(Number(item.rate) || 0));
    setQ(unmatched ? String(item.stock_item_name).slice('To match: '.length) : '');
    setErr('');
  }, [item?.id]);
  const { rows, loading, error } = useProductSearch(order.firm, q, !!item && mode === 'product');
  if (!item) return null;
  const line = item;
  const unitNow = askCount(line) ? line.billed_unit : line.unit;
  const nQty = Number(qty);
  const nRate = Number(rate);
  const amount = nQty > 0 && nRate >= 0 ? nQty * nRate : 0;

  async function save(patch: { quantity?: number; rate?: number; stockItemName?: string }, note: (r: any) => string) {
    hapticConfirm();
    setBusy(true); setErr('');
    try {
      const r: any = await orderManagementRepo.editItem(order.id, order.firm, line.id, patch);
      if (r?.ok === false) setErr(r.error || 'Could not save');
      else onSaved(r, note(r));
    } catch (e: any) { setErr(e?.message || 'Could not save'); }
    finally { setBusy(false); }
  }

  const pickProduct = (name: string) => save({ stockItemName: name }, (r) => `Changed to ${r?.item?.stock_item_name || name}${Number(r?.item?.rate) > 0 ? ` at ${inrExact(r?.item?.rate ?? 0)}` : r?.unitDiffers ? `, billed per ${r.item?.billed_unit}: set how many ${r.item?.billed_unit} and the rate on the line` : ', no rate yet: set it on the line'}.${r?.remembered ? ' Remembered: next time these words pick this product.' : ''}`);
  const saveQtyRate = () => {
    if (!(nQty > 0)) { setErr('Quantity must be more than 0'); return; }
    if (!(nRate >= 0) || rate.trim() === '') { setErr('Enter a rate'); return; }
    void save(approvedAlready ? { rate: nRate } : rateLocked ? { quantity: nQty } : { quantity: nQty, rate: nRate }, () => `Saved: ${nQty} × ${inrExact(nRate)} = ${inr(nQty * nRate)}.`);
  };

  return (
    <BottomSheet open={!!item} onClose={onClose} title={mode === 'product' ? 'Pick the right product' : 'Change this line'}
      footer={mode === 'edit' ? <BigButton onClick={saveQtyRate} disabled={busy}>{busy ? 'Saving…' : 'Save'}</BigButton> : undefined}>
      {mode === 'edit' ? (
        <div className="space-y-3">
          <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3">
            <div className="text-[11px] text-[var(--text-4)]">Product</div>
            <div className="text-[14px] font-semibold">{line.display_product_name || line.stock_item_name}</div>
            <button onClick={() => { setQ(''); setMode('product'); }} className="mt-2 flex min-h-11 items-center rounded-[var(--r-md)] border border-[var(--accent-line)] px-3 text-[13px] font-bold text-[var(--accent-text)]">Change product</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[12px] text-[var(--text-4)]">Qty{unitNow ? ` (${unitNow})` : ''}
              <MInput inputMode="decimal" value={qty} disabled={approvedAlready} onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, ''))} aria-label="Qty" />
            </label>
            <label className="block text-[12px] text-[var(--text-4)]">Rate ₹
              <MInput inputMode="decimal" value={rate} disabled={rateLocked} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ''))} aria-label="Rate" />
            </label>
          </div>
          {askCount(line) && <div className="text-[12px] font-semibold text-[var(--bad)]">He wrote {line.ordered_qty} {line.unit}, but this is billed per {line.billed_unit}. Set how many {line.billed_unit} and the rate for one.</div>}
          {approvedAlready && <div className="text-[12px] text-[var(--text-4)]">This order is approved: the qty stays as approved. Rate and product can still change.</div>}
          <div className="flex items-center justify-between text-[13px]"><span className="text-[var(--text-4)]">Line amount</span><span className="font-bold">{inr(amount)}</span></div>
          {err && <div className="text-[12px] text-[var(--bad)]">{err}</div>}
        </div>
      ) : (
        <div className="space-y-3">
          {String(line.stock_item_name).startsWith('To match: ') ? null : <button onClick={() => setMode('edit')} className="text-[13px] font-semibold text-[var(--accent-text)]">← Back</button>}
          <div className="text-[12px] text-[var(--text-3)]">The rate is set for this shop by itself. What the salesman typed is remembered for the product you pick.</div>
          <SearchBar value={q} onChange={setQ} placeholder="Search product…" />
          <MCard>
            {loading ? <div className="p-4 text-center text-[12px] text-[var(--text-4)]">Searching…</div>
              : error ? <InlineError error={error} />
              : rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.trim().length < 2 ? 'Type to search stock' : 'No stock matches'} /></div>
              : rows.slice(0, 30).map((row, i) => (
                <ListRow key={i} title={row.name} subtitle={row.group} right={`${row.closingQty} in stock`} tone={row.closingQty > 0 ? 'green' : 'red'} onClick={() => { if (!busy) void pickProduct(row.name); }} />
              ))}
          </MCard>
          {err && <div className="text-[12px] text-[var(--bad)]">{err}</div>}
        </div>
      )}
    </BottomSheet>
  );
}

type Progress = { step: number; key: string; label: string; sure?: string; voucher?: string; transporter?: string; lr?: string; vehicle?: string; bill?: { no: string; date: string; amount: number; more: number } } | null | undefined;
const PROGRESS_TONE: Record<string, Tone> = { approved: 'blue', sending: 'blue', in_tally: 'blue', billed: 'amber', packed: 'amber', not_sent: 'red', sent: 'green', delivered: 'green' };
function progressTone(p: Progress): Tone | undefined { return p ? PROGRESS_TONE[p.key] : undefined; }
function shortProgress(p: Progress): string {
  if (!p || p.key === 'approved') return '';
  const short: Record<string, string> = { sending: 'Sending to Tally', in_tally: 'In Tally', billed: 'Bill made', packed: 'Packed', not_sent: 'Not sent', sent: 'Sent', delivered: 'Delivered' };
  return short[p.key] || p.label;
}
const STEPS = ['Approved', 'In Tally', 'Bill made', 'Packed', 'Sent', 'Delivered'];
function OrderProgress({ progress: p }: { progress: Progress }) {
  if (!p) return null;
  return (
    <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3 text-[13px]">
      <div className="mb-2 flex flex-wrap gap-1">
        {STEPS.map((name, i) => (
          <span key={name} className={`rounded-full px-2 py-[2px] text-[11px] ${i + 1 <= p.step ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface-2)] text-[var(--text-4)]'}`}>{name}</span>
        ))}
      </div>
      <div className="font-semibold">{p.label}</div>
      {p.bill && <div className="text-[var(--text-3)]">{p.sure === 'likely' ? 'Probably bill ' : 'Bill '}{p.bill.no} · {ymdToDisplay(p.bill.date)} · {inr(p.bill.amount)}{p.bill.more ? ` (+${p.bill.more} more bill${p.bill.more > 1 ? 's' : ''})` : ''}</div>}
      {!p.bill && p.voucher && <div className="text-[var(--text-3)]">Tally order {p.voucher}</div>}
      {(p.transporter || p.lr || p.vehicle) && <div className="text-[var(--text-3)]">{[p.transporter, p.lr && `LR ${p.lr}`, p.vehicle].filter(Boolean).join(' · ')}</div>}
    </div>
  );
}
