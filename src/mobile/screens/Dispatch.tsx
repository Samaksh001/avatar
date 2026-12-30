import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { dispatchRepo, shortageRepo } from '../../data/repositories/dispatchShortageRepo';
import type { DispatchSaveBody } from '../../data/repositories/dispatchShortageRepo';
import type { DispatchOrderRow, DispatchOrderDetail, DispatchItem, ShortageRow, ShortagesResponse } from '../../types/dispatchShortage';
import { MCard, ListRow, BottomSheet, BigButton, Field, MInput, Skeleton, EmptyState, Pill, StatusText, Tone, InlineError, FilterChips, Notice, SelectPill } from '../ui';
import { inr, sumMoney, ymdToDisplay, isoToTimeAgo } from '../../utils/format';
import { indiaDateLabel, indiaIsoDate } from '../../utils/indiaDate';
import { useNotInDispatch } from '../../utils/notInDispatch';
import { shareFile, shareOrCopy } from '../share';
import { useRegisterRefresh } from '../usePullToRefresh';
import { hapticConfirm } from '../haptics';
import { ORDER_DATE_PRESETS, orderDateBounds, inOrderDates, type OrderDatePreset } from '../../app/orderDateRange';
import { BILLED_FILTERS, billedFrom, billedTone, billedWord, isReady, isToBill, stockWord, type BilledFilter } from '../../utils/shortageBilled';
import { readPack, writePack } from '../offline/db';
import { useOutbox, submitWrite } from '../offline/outbox';
import { CityField, FreightFields, TransporterField, useRates, type Payer } from './transportFields';
import { useDispatchRows, replaceRow, leftWords, OtherCompanyHint } from './dispatchShared';

const S_TONE: Record<string, Tone> = {
  'Packing Pending': 'amber', Packed: 'blue', 'Partially Dispatched': 'amber', Dispatched: 'blue', 'In Transport': 'blue', Delivered: 'green', 'Delivery Issue': 'red', Returned: 'ink',
};
const S_WORD: Record<string, string> = {
  'Packing Pending': 'To pack', Packed: 'Packed', 'Partially Dispatched': 'Part sent', Dispatched: 'Sent', 'In Transport': 'On the road', Delivered: 'Delivered', 'Delivery Issue': 'Problem', Returned: 'Returned', Cancelled: 'Cancelled',
};
const squash = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export default function Dispatch({ variant = 'dispatch' }: { variant?: 'dispatch' | 'packing' | 'transport' }) {
  const { firm, companies } = useApp();
  const { user } = useAuth();
  const [filter, setFilter] = useState<string>('all');
  const [params] = useSearchParams();
  const asked = params.get('q') || '';
  const [q, setQ] = useState(asked);
  const list = useDispatchRows(firm);
  const [sel, setSel] = useState<DispatchOrderRow | null>(null);
  const [toast, setToast] = useState<{ row: DispatchOrderRow; text: string } | null>(null);
  const [toastBusy, setToastBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(null), 12_000); return () => window.clearTimeout(t); }, [toast]);
  const openedFor = useRef('');
  useEffect(() => {
    const want = asked.trim().toLowerCase();
    if (!want || openedFor.current === want || !list.rows) return;
    const hits = list.rows.filter((r) => [r.orderNumber, r.orderVoucherNo].some((n) => String(n || '').trim().toLowerCase() === want));
    openedFor.current = want;
    if (hits.length === 1) setSel(hits[0]);
  }, [asked, list.rows]);

  useRegisterRefresh(list.reload);

  const cutoff = Date.now() - 10 * 864e5;
  const done = (r: DispatchOrderRow) => ['Delivered', 'Closed', 'Returned', 'Cancelled'].includes(r.status) || (['Dispatched', 'In Transport'].includes(r.status) && !(r.pendingQty > 0));
  const doneAt = (r: DispatchOrderRow) => { const t = Date.parse(r.deliveredAt || r.lastSentAt || r.dispatchedAt || ''); return Number.isFinite(t) ? t : Date.parse(`${String(r.orderDate || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')}T12:00:00`); };
  let rows = (list.rows || []).filter((r) => !(done(r) && doneAt(r) < cutoff));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) rows = rows.filter((r) => {
    const t = [r.retailer, r.orderVoucherNo, r.orderNumber, r.salesman, r.transporterName, r.lrNumber, r.biltyNumber, r.vehicleNumber].join(' ').toLowerCase();
    const flat = squash(t);
    return words.every((w) => t.includes(w) || (!!squash(w) && flat.includes(squash(w))));
  });
  if (variant === 'packing') rows = rows.filter((r) => r.status === 'Packing Pending');
  else if (variant === 'transport') rows = rows.filter((r) => ['Packed', 'Partially Dispatched', 'Dispatched', 'In Transport', 'Delivery Issue'].includes(r.status));
  else if (filter === 'part') rows = rows.filter((r) => r.dispatchedQty > 0 && r.pendingQty > 0 && r.status !== 'Delivered');
  else if (filter !== 'all') rows = rows.filter((r) => r.status === filter);
  rows = [...rows].sort((a, b) => Number(b.status === 'Delivery Issue') - Number(a.status === 'Delivery Issue') || Number(!!b.late) - Number(!!a.late));
  const whyNot = useNotInDispatch(firm, q, !!list.rows && rows.length === 0);
  const combined = firm === '__combined__';
  const firmName = (key: string) => companies.find((c) => c.key === key)?.name || key;

  const onSaved = (fresh: DispatchOrderRow | null | undefined, toastText?: string) => {
    if (fresh) list.setRows((cur) => replaceRow(cur, fresh));
    setSel(null);
    if (toastText && fresh) { setToastMsg(''); setToast({ row: fresh, text: toastText }); }
    void list.refresh();
  };
  async function undo() {
    if (!toast) return;
    setToastBusy(true); setToastMsg('');
    try {
      const r = await dispatchRepo.undo(toast.row.orderNumber, toast.row.firm, toast.row.updatedAt, toast.row.retailer);
      if (r.row) list.setRows((cur) => replaceRow(cur, r.row));
      setToast(null);
      void list.refresh();
    } catch (e: any) { setToastMsg(e?.message || 'That did not undo.'); }
    finally { setToastBusy(false); }
  }

  return (
    <div className="space-y-3">
      <OtherCompanyHint />
      <MInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search shop, order no., LR, truck no.…" aria-label="Search orders" />
      {variant === 'dispatch' && <FilterChips value={filter} onChange={setFilter} options={[
        { key: 'all', label: 'All' }, { key: 'Packing Pending', label: 'To pack' }, { key: 'Packed', label: 'Packed' }, { key: 'part', label: 'Part sent' }, { key: 'In Transport', label: 'On the road' }, { key: 'Delivery Issue', label: 'Problems' },
      ]} />}
      <div className="flex items-center justify-between px-1 text-[13px] text-[var(--text-3)]">
        <span>{list.loading && !list.rows ? 'Loading…' : `${rows.length} order${rows.length === 1 ? '' : 's'}${variant === 'packing' ? ' to pack' : variant === 'transport' ? ' packed, on the road or with a problem' : ''}`}</span>
        {list.checkedAt > 0 && <span className="text-[12px] text-[var(--text-4)]">checked {isoToTimeAgo(new Date(list.checkedAt).toISOString())}</span>}
      </div>
      {toast && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13.5px] shadow-[var(--sh-2)]">
          <span>{toast.text}{toastMsg ? <span className="block text-[12px] text-[var(--bad)]">{toastMsg}</span> : null}</span>
          {user && <button type="button" onClick={() => void undo()} disabled={toastBusy} className="min-h-11 shrink-0 px-2 font-semibold text-[var(--accent-text)]">{toastBusy ? 'Undoing…' : 'Undo'}</button>}
        </div>
      )}
      {list.loading && !list.rows ? <Skeleton rows={6} /> : list.error && !list.rows ? <InlineError error={list.error} onRetry={list.reload} /> : rows.length === 0 ? (
        <EmptyState sub={whyNot || undefined} title={whyNot ? 'Not in dispatch' : words.length ? `No orders match "${q.trim()}"` : variant === 'packing' ? 'Nothing pending packing' : variant === 'transport' ? 'Nothing ready or in transit' : filter === 'all' ? 'No dispatch orders' : 'No orders match this filter'} />
      ) : (
        <>
          <MCard>
            {rows.slice(0, 100).map((o) => {
              const left = leftWords(o);
              const sub = o.status === 'Delivery Issue' ? (o.issueReason || 'Problem reported')
                : o.dispatchedQty > 0 && o.pendingQty > 0 ? `${left} still to send`
                : o.status === 'Packing Pending' || o.status === 'Packed' ? (o.shortQty ? `${o.shortText} short` : left ? `${left} to send` : undefined)
                : o.late ? 'Late' : undefined;
              return (
                <ListRow key={`${o.firm}::${o.orderNumber}`} title={o.retailer}
                  subtitle={<span>{o.orderVoucherNo} · {o.itemCount} item{o.itemCount === 1 ? '' : 's'}{combined ? ` · ${firmName(o.firm)}` : ''}{o.shortQty ? ' · some items short' : ''}{o.paymentHold ? <b className="text-[var(--bad)]"> · on payment hold</b> : null}</span>}
                  right={<StatusText tone={o.late ? 'red' : S_TONE[o.status] || 'ink'}>{S_WORD[o.status] || o.status}{o.late ? ' · late' : ''}</StatusText>} rightSub={sub} onClick={() => setSel(o)} />
              );
            })}
          </MCard>
          {rows.length > 100 && <div className="pb-2 text-center text-[12px] text-[var(--text-4)]">Showing most recent 100 of {rows.length} — narrow with a status filter to see more</div>}
        </>
      )}
      <DispatchSheet key={sel ? `${sel.firm}::${sel.orderNumber}` : 'none'} order={sel} firm={firm} onClose={() => setSel(null)} onSaved={onSaved} />
    </div>
  );
}

type Step = 'main' | 'transport' | 'problem' | 'short' | 'part';
type PartLine = { key: string; now: string; short: string };
const qtyText = (n: number) => String(Math.round(n * 1000) / 1000);
function lineProblem(it: DispatchItem, p: PartLine, mode: 'part' | 'short'): string {
  const left = it.leftQty || 0, unit = it.unit ? ` ${it.unit}` : '';
  const now = mode === 'part' ? Number(p.now) || 0 : 0, short = Number(p.short) || 0;
  if (now + short <= left + 0.0001) return '';
  if (!now) return `Only ${qtyText(left)}${unit} left, so short can't be ${qtyText(short)}.`;
  if (!short) return `Only ${qtyText(left)}${unit} left to send.`;
  return `${qtyText(now)} now and ${qtyText(short)} short is more than the ${qtyText(left)}${unit} left.`;
}
type Vehicle = { transporterName: string; station: string; nag: string; freightAmount: string; freightPayer: Payer; vehicleNumber: string; lrNumber: string; biltyNumber: string; expectedDeliveryDate: string; city: string };
const vehicleOf = (o: DispatchOrderRow | null): Vehicle => ({
  transporterName: o?.transporterName || '', station: o?.station || '', nag: o?.nag != null ? String(o.nag) : '', freightAmount: o?.freightAmount != null ? String(o.freightAmount) : '',
  freightPayer: (o?.freightPayer || '') as Payer, vehicleNumber: o?.vehicleNumber || '', lrNumber: o?.lrNumber || '', biltyNumber: o?.biltyNumber || '', expectedDeliveryDate: o?.expectedDeliveryDate || '',
  city: o?.city || '',
});

function DispatchSheet({ order, firm, onClose, onSaved }: { order: DispatchOrderRow | null; firm: string; onClose: () => void; onSaved: (fresh: DispatchOrderRow | null | undefined, toast?: string) => void }) {
  const { user, permissions } = useAuth();
  const rates = useRates(order?.firm || firm, order?.retailer || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [detail, setDetail] = useState<DispatchOrderDetail | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [vehicle, setVehicle] = useState<Vehicle>(() => vehicleOf(order));
  const loaded = useRef(vehicle);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [step, setStep] = useState<Step>('main');
  const [problem, setProblem] = useState('');
  const [part, setPart] = useState<PartLine[]>([]);
  const [partReady, setPartReady] = useState(false);
  const [shortNote, setShortNote] = useState('');

  useEffect(() => {
    if (!order) return;
    let live = true;
    setLoadErr('');
    dispatchRepo.orderDetail(order.firm || firm, order.orderNumber, order.retailer)
      .then((d) => {
        if (!live) return;
        setDetail(d);
        // What was typed here stays; a box nobody touched here shows what is saved now.
        const fresh = vehicleOf({ ...order, ...d }), was = loaded.current;
        loaded.current = fresh;
        setVehicle((cur) => Object.fromEntries(Object.entries(fresh).map(([k, v]) => [k, cur[k as keyof Vehicle] === was[k as keyof Vehicle] ? v : cur[k as keyof Vehicle]])) as Vehicle);
      })
      .catch((e) => { if (live) setLoadErr(e?.message || 'Could not read the order.'); });
    return () => { live = false; };
  }, [order, firm, reloadTick]);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  if (!order) return null;
  const o: DispatchOrderRow = detail ? { ...order, ...detail } : order;
  const items: DispatchItem[] = detail?.items || [];
  const canManage = user?.role === 'Admin' || !!permissions?.manageDispatch;
  const orderFirm = o.firm || firm;
  const s = o.status;
  const hasTransport = !!(o.transporterName || o.vehicleNumber || o.lrNumber || o.biltyNumber);
  const partSent = o.dispatchedQty > 0 && o.pendingQty > 0;
  const totalOnly = detail?.itemsKnown === false;

  async function save(body: DispatchSaveBody, done: string, toast?: string) {
    hapticConfirm();
    setBusy(true); setMsg('');
    const payload: DispatchSaveBody = { ...body, baseUpdatedAt: detail?.updatedAt ?? o.updatedAt ?? '', party: o.retailer };
    const queue = async () => {
      const r = await submitWrite({ entityType: 'dispatch_save', firm: orderFirm, label: `${o.orderVoucherNo} · ${done}`, payload: { firm: orderFirm, orderNumber: o.orderNumber, ...payload } });
      if (r.status === 'failed' && !r.queued) { setMsg(r.error || 'That did not save. Try again.'); return false; }
      if (r.status === 'synced' || r.status === 'conflict') { onSaved(r.result?.row, toast); return true; }
      setMsg('No network. Saved on this phone; it goes by itself when the network is back (Menu › Offline queue).');
      return true;
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { await queue(); return null; }
      const r = await dispatchRepo.save(o.orderNumber, orderFirm, payload);
      if (photo && r.row) {
        try { const p = await dispatchRepo.uploadBiltyPhoto(o.orderNumber, orderFirm, photo, o.retailer); onSaved(p.row || r.row, toast); return r.row; }
        catch (e: any) { setMsg(`Saved, but the bilty photo did not go: ${e?.message || 'try again'}.`); setPhoto(null); setReloadTick((t) => t + 1); return r.row; }
      }
      onSaved(r.row, toast);
      return r.row;
    } catch (e: any) {
      if (e?.conflict) { setMsg(e.message); setStep('main'); setReloadTick((t) => t + 1); return null; }
      if (e instanceof TypeError || /failed to fetch|network/i.test(String(e?.message || ''))) { await queue(); return null; }
      setMsg(e?.message || 'That did not save. Try again.');
      return null;
    } finally { setBusy(false); }
  }
  async function undoLast() {
    setBusy(true); setMsg('');
    try { const r = await dispatchRepo.undo(o.orderNumber, orderFirm, o.updatedAt, o.retailer); onSaved(r.row); }
    catch (e: any) { setMsg(e?.message || 'That did not undo.'); if (e?.conflict) setReloadTick((t) => t + 1); }
    finally { setBusy(false); }
  }
  const setStatus = (status: string, done: string, toast?: string) => save({ status }, done, toast);
  const transportBody = () => ({
    transporter_name: vehicle.transporterName, vehicle_number: vehicle.vehicleNumber, lr_number: vehicle.lrNumber, bilty_number: vehicle.biltyNumber,
    expected_delivery_date: vehicle.expectedDeliveryDate, freight_station: vehicle.station, nag: vehicle.nag, freight_amount: vehicle.freightAmount, freight_payer: vehicle.freightPayer,
    city: vehicle.city,
    ...(hasTransport ? {} : { transport_date: indiaIsoDate() }),
  });
  const sending = partReady || !['Partially Dispatched', 'In Transport', 'Dispatched', 'Delivered'].includes(s);
  const saveTransport = () => {
    const partItems = partReady ? part.map((p) => {
      const it = items.find((x) => x.key === p.key)!;
      return { key: p.key, sentQty: (it.sentQty || 0) + (Number(p.now) || 0), nowQty: Number(p.now) || 0, shortQty: Number(p.short) || 0 };
    }) : undefined;
    return save({
      transport: transportBody(),
      ...(sending ? { status: 'In Transport', ...(partItems ? { items: partItems } : { sendAll: true }) } : {}),
    }, sending ? 'on the road' : 'transport details', sending ? `${o.orderVoucherNo} is on the road.` : undefined);
  };
  const reportProblem = () => save({ status: 'Delivery Issue', issueReason: problem.trim() }, 'problem reported');
  const saveShort = () => save({
    items: part.filter((p) => p.short !== '').map((p) => ({ key: p.key, shortQty: Number(p.short) || 0, shortNote: shortNote.trim() })),
  }, 'items short', `${o.orderVoucherNo}: short items noted. The salesman and the office are told.`);
  const startPart = (mode: 'part' | 'short') => {
    setPart(items.map((it) => {
      const left = it.leftQty || 0, short = Math.min(left, it.shortQty || 0);
      const rest = mode === 'part' && partSent;
      return { key: it.key || it.name, now: mode === 'part' && !totalOnly ? qtyText(rest ? left : left - short) : '', short: rest || !short ? '' : qtyText(short) };
    }));
    setShortNote(''); setPartReady(false); setMsg(''); setStep(mode);
  };
  const overTotal = totalOnly && part.reduce((a, p) => a + (step === 'part' ? Number(p.now) || 0 : 0) + (Number(p.short) || 0), 0) > (o.pendingQty || 0) + 0.0001;
  const partProblems = step === 'part' || step === 'short'
    ? items.filter((it) => { const p = part.find((x) => x.key === (it.key || it.name)); return !!p && !!lineProblem(it, p, step); }).length : 0;
  const addPhoto = (file: File | null) => {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhoto(file); setPhotoUrl(file ? URL.createObjectURL(file) : '');
  };
  async function openSavedPhoto() {
    if (!o.biltyPhoto) return;
    try { const url = await dispatchRepo.biltyPhotoBlobUrl(o.biltyPhoto); window.open(url, '_blank'); }
    catch (e: any) { setMsg(e?.message || 'The photo could not be opened.'); }
  }
  async function shareDispatch() {
    try {
      const outcome = await shareOrCopy(`Dispatch ${o.orderVoucherNo}`, [
        `Dispatch ${o.orderVoucherNo}`,
        o.retailer,
        `Status: ${o.statusLine || o.status}`,
        o.transporterName ? `Transporter: ${o.transporterName}` : null,
        o.lrNumber ? `LR: ${o.lrNumber}` : null,
        o.vehicleNumber ? `Vehicle: ${o.vehicleNumber}` : null,
      ].filter(Boolean).join('\n'));
      if (outcome !== 'cancelled') setMsg(outcome === 'copied' ? 'Status copied. Paste it in WhatsApp.' : 'Status shared.');
    } catch (cause: any) { setMsg(cause?.message || 'Could not share the status'); }
  }

  type Act = { label: string; act: () => void; tone?: 'primary' | 'ghost' | 'danger' };
  const acts: Act[] = [];
  if (s === 'Packing Pending') {
    acts.push({ label: 'Mark packed', act: () => void setStatus('Packed', 'packed', `${o.orderVoucherNo} packed.`) });
    acts.push({ label: 'Some items short', act: () => startPart('short'), tone: 'ghost' });
  } else if (s === 'Packed') {
    acts.push({ label: 'Add transport details', act: () => { setPartReady(false); setStep('transport'); } });
    acts.push({ label: 'Send only part of it', act: () => startPart('part'), tone: 'ghost' });
    acts.push({ label: 'Some items short', act: () => startPart('short'), tone: 'ghost' });
    acts.push({ label: 'Move back to packing', act: () => void setStatus('Packing Pending', 'back to packing'), tone: 'ghost' });
  } else if (['Partially Dispatched', 'In Transport', 'Dispatched'].includes(s)) {
    if (partSent) acts.push({ label: 'Send the rest', act: () => startPart('part') });
    acts.push({ label: 'Mark delivered', act: () => void setStatus('Delivered', 'delivered', `${o.orderVoucherNo} delivered.`), tone: partSent ? 'ghost' : 'primary' });
    acts.push({ label: 'Change transport details', act: () => { setPartReady(false); setStep('transport'); }, tone: 'ghost' });
  } else if (s === 'Delivery Issue') {
    if (hasTransport || o.dispatchedQty > 0) {
      acts.push({ label: 'Sorted: mark delivered', act: () => void setStatus('Delivered', 'delivered', `${o.orderVoucherNo} delivered.`) });
      acts.push({ label: 'Put back on the road', act: () => void setStatus('In Transport', 'back on the road'), tone: 'ghost' });
    } else {
      acts.push({ label: 'Add transport details', act: () => { setPartReady(false); setStep('transport'); } });
    }
  } else if (s === 'Delivered') {
    acts.push({ label: 'Not delivered? Move back to on the road', act: () => void setStatus('In Transport', 'back on the road'), tone: 'ghost' });
  }
  if (o.canUndo) acts.push({ label: 'Undo last change', act: () => void undoLast(), tone: 'ghost' });
  const canReport = !['Delivered', 'Delivery Issue', 'Returned', 'Packing Pending'].includes(s);
  const transportReady = !!(vehicle.transporterName.trim() || vehicle.vehicleNumber.trim() || vehicle.lrNumber.trim() || vehicle.biltyNumber.trim() || vehicle.freightPayer === 'own');
  const today = indiaIsoDate();
  const message = msg ? <div role="status" className="rounded-[var(--r-md)] bg-[var(--surface-3)] px-3 py-2 text-center text-[13px] text-[var(--text-2)]">{msg}</div> : null;

  return (
    <BottomSheet open={!!order} onClose={onClose} title={o.retailer}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 text-[13.5px]">
          <span className="text-[var(--text-3)]">{o.orderVoucherNo}</span>
          <StatusText tone={o.late ? 'red' : S_TONE[s] || 'ink'}>{S_WORD[s] || s}</StatusText>
        </div>
        {o.statusLine && <div className="-mt-2 text-[13.5px] font-medium text-[var(--text-2)]">{o.statusLine}{o.late && o.expectedDeliveryDate ? ` · late, expected ${indiaDateLabel(o.expectedDeliveryDate)}` : ''}</div>}
        {o.paymentHold && (
          <div role="status" className="rounded-[var(--r-md)] border border-[var(--bad)] bg-[var(--bad-bg)] p-2.5 text-[13px] text-[var(--bad)]">
            <b>{o.paymentHold.kind === 'shop' ? 'Shop on payment hold' : 'Order on payment hold'}:</b> {o.paymentHold.reason}
            {o.paymentHold.amount ? ` · owed ₹${Math.round(o.paymentHold.amount).toLocaleString('en-IN')}` : ''}
            <div className="text-[12px]">Do not pack or send it until the office releases the hold.</div>
          </div>
        )}
        <div className="grid grid-cols-3 overflow-hidden rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--border-soft)] text-center" style={{ gap: 1 }}>
          {[
            { label: 'Ordered', value: o.orderedText || String(o.totalOrderedQty || 0) },
            { label: 'Sent', value: o.sentText || String(o.dispatchedQty || 0) },
            { label: 'Left to send', value: leftWords(o) || '0', warn: (o.pendingQty || 0) > 0 },
          ].map((c) => (
            <div key={c.label} className="bg-[var(--surface)] px-2 py-2.5">
              <div className={`font-[family-name:var(--f-display)] text-[16px] font-semibold tabular-nums ${c.warn ? 'text-[var(--warn)]' : 'text-[var(--text)]'}`}>{c.value}</div>
              <div className="text-[12px] text-[var(--text-3)]">{c.label}</div>
            </div>
          ))}
        </div>

        { }
        {loadErr ? <Notice tone="red">{loadErr}</Notice> : !detail ? <Skeleton rows={2} /> : step === 'main' && (
          <MCard>
            {items.map((it) => (
              <ListRow key={it.key || it.name} title={it.name}
                subtitle={(it.sentQty || it.shortQty) ? <span>{it.sentQty ? `${it.sentQty} sent` : ''}{it.sentQty && it.shortQty ? ' · ' : ''}{it.shortQty ? <b className="text-[var(--bad)]">{it.shortQty} short{it.shortNote ? ` (${it.shortNote})` : ''}</b> : ''}</span> : undefined}
                right={<span className="tabular-nums">{it.orderedQty}{it.unit ? ` ${it.unit}` : ''}</span>}
                rightSub={(it.leftQty || 0) > 0 && (it.sentQty || 0) > 0 ? `${it.leftQty} to send` : undefined} />
            ))}
            {totalOnly && <div className="px-3 py-2 text-[12px] text-[var(--text-3)]">{o.dispatchedQty} sent in total; which items was not recorded. {o.pendingQty} still to go: use “Send the rest” and type what goes now.</div>}
          </MCard>
        )}

        {(o.transporterName || o.vehicleNumber || o.lrNumber || o.biltyNumber) && step === 'main' && (
          <div className="text-[13.5px] text-[var(--text-2)]">
            <span className="text-[var(--text-3)]">Transport: </span>
            {[o.city ? `→ ${o.city}` : null, o.transporterName, o.station, o.vehicleNumber, o.lrNumber ? `LR ${o.lrNumber}` : null, o.biltyNumber ? `bilty ${o.biltyNumber}` : null, o.nag ? `${o.nag} nag` : null].filter(Boolean).join(' · ')}
            {o.expectedDeliveryDate ? <span className="text-[var(--text-3)]"> · expected {indiaDateLabel(o.expectedDeliveryDate)}</span> : null}
            {o.biltyPhoto ? <button type="button" onClick={() => void openSavedPhoto()} className="ml-1 font-semibold text-[var(--accent-text)]">See bilty photo</button> : null}
          </div>
        )}
        {s === 'Delivery Issue' && step === 'main' && <Notice tone="red">Problem reported{o.issueReason ? `: ${o.issueReason}` : ''}. Once it is sorted, put it back on the road or mark it delivered.</Notice>}
        {o.lastBy && o.updatedAt && step === 'main' && <div className="text-[12px] text-[var(--text-4)]">Last changed by {o.lastBy}, {isoToTimeAgo(o.updatedAt)}</div>}

        {!canManage ? (
          <Notice tone="ink">Only the dispatch team can change this order. You can still share its status.</Notice>
        ) : step === 'transport' ? (
          <div className="space-y-3">
            {partReady && <Notice tone="blue">Sending part: {part.filter((p) => Number(p.now) > 0).length} item(s). The rest stays on the list.</Notice>}
            <CityField value={vehicle} set={setVehicle} firm={orderFirm} party={o.retailer} />
            <TransporterField value={vehicle} set={setVehicle} rates={rates} party={o.retailer} />
            <Field label="Vehicle number"><MInput value={vehicle.vehicleNumber} onChange={(e) => setVehicle({ ...vehicle, vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. MH12 AB 1234" autoCapitalize="characters" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="LR number"><MInput value={vehicle.lrNumber} onChange={(e) => setVehicle({ ...vehicle, lrNumber: e.target.value })} /></Field>
              <Field label="Bilty number"><MInput value={vehicle.biltyNumber} onChange={(e) => setVehicle({ ...vehicle, biltyNumber: e.target.value })} /></Field>
            </div>
            <FreightFields vehicle={vehicle} setVehicle={setVehicle} rates={rates} />
            <Field label="Expected delivery" hint={vehicle.expectedDeliveryDate && vehicle.expectedDeliveryDate < today ? 'This day is already past. Pick today or a later day.' : undefined}>
              <MInput type="date" min={today} value={vehicle.expectedDeliveryDate} onChange={(e) => setVehicle({ ...vehicle, expectedDeliveryDate: e.target.value })} />
            </Field>
            <Field label="Bilty photo">
              <input type="file" accept="image/*" capture="environment" onChange={(e) => addPhoto(e.target.files?.[0] || null)} className="block w-full text-[13.5px]" aria-label="Take a photo of the bilty" />
              {photoUrl && <img src={photoUrl} alt="Bilty photo to send" className="mt-2 max-h-40 rounded-[var(--r-md)] border border-[var(--border)]" />}
            </Field>
            {message}
            <BigButton onClick={() => void saveTransport()} disabled={busy || !transportReady}>{busy ? 'Saving…' : sending ? 'Save and mark on the road' : 'Save transport details'}</BigButton>
            {!transportReady && <div className="-mt-1 text-center text-[12.5px] text-[var(--text-3)]">Fill any one: transporter, vehicle, LR or bilty number.</div>}
            <BigButton tone="ghost" onClick={() => setStep(partReady ? 'part' : 'main')} disabled={busy}>Back</BigButton>
          </div>
        ) : step === 'part' || step === 'short' ? (
          <div className="space-y-3">
            <div className="text-[13.5px] text-[var(--text-2)]">{step === 'part' ? 'Type how many of each item go now. Mark what is not in stock as short.' : 'Type how many of each item are not in stock. The order stays on your list; the salesman and the office are told.'}</div>
            {totalOnly && <Notice tone="ink">{o.dispatchedQty} went before, and which items was not recorded. {o.pendingQty} in all are left.</Notice>}
            {items.map((it) => {
              const p = part.find((x) => x.key === (it.key || it.name));
              if (!p) return null;
              const setP = (patch: Partial<PartLine>) => setPart((cur) => cur.map((x) => (x.key === p.key ? { ...x, ...patch } : x)));
              const wrong = lineProblem(it, p, step);
              return (
                <div key={p.key} className="rounded-[var(--r-md)] border border-[var(--border-soft)] p-2.5">
                  <div className="text-[13.5px] font-medium">{it.name}</div>
                  <div className="text-[12px] text-[var(--text-3)]">{it.orderedQty}{it.unit ? ` ${it.unit}` : ''} ordered{it.sentQty ? ` · ${it.sentQty} sent` : ''}{(it.leftQty || 0) > 0 && !totalOnly ? ` · ${it.leftQty} left` : ''}</div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {step === 'part' && <Field label="Sending now"><MInput inputMode="decimal" value={p.now} onChange={(e) => setP({ now: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>}
                    <Field label="Short (not in stock)"><MInput inputMode="decimal" value={p.short} placeholder="0" onChange={(e) => setP({ short: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>
                  </div>
                  {wrong && <div role="alert" className="mt-1.5 text-[12.5px] font-medium text-[var(--bad)]">{wrong}</div>}
                </div>
              );
            })}
            {step === 'short' && <Field label="Note (optional)"><MInput value={shortNote} onChange={(e) => setShortNote(e.target.value)} placeholder="e.g. sirf 20 pc hai, kal aayega" /></Field>}
            {message}
            {partProblems > 0 && <div className="text-center text-[12.5px] text-[var(--bad)]">Correct the {partProblems === 1 ? 'line' : `${partProblems} lines`} marked in red first.</div>}
            {overTotal && <div role="alert" className="text-center text-[12.5px] text-[var(--bad)]">Only {o.pendingQty} in all are left, and this is more.</div>}
            {step === 'part'
              ? <BigButton onClick={() => { setMsg(''); setPartReady(true); setStep('transport'); }} disabled={busy || partProblems > 0 || overTotal || !part.some((p) => Number(p.now) > 0)}>Next: transport details</BigButton>
              : <BigButton onClick={() => void saveShort()} disabled={busy || partProblems > 0 || overTotal || !part.some((p) => p.short !== '')}>{busy ? 'Saving…' : 'Save short items'}</BigButton>}
            <BigButton tone="ghost" onClick={() => setStep('main')} disabled={busy}>Back</BigButton>
          </div>
        ) : step === 'problem' ? (
          <div className="space-y-3">
            <Field label="What went wrong?" hint="The team and the office see this with the order.">
              <MInput value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="e.g. shop closed, wrong item, damaged box" autoFocus />
            </Field>
            {message}
            <BigButton tone="danger" onClick={() => void reportProblem()} disabled={busy || !problem.trim()}>{busy ? 'Saving…' : 'Report this problem'}</BigButton>
            <BigButton tone="ghost" onClick={() => setStep('main')} disabled={busy}>Cancel</BigButton>
          </div>
        ) : (
          <div className="space-y-2.5">
            {message}
            {acts.map((a, i) => <BigButton key={a.label} tone={a.tone || (i === 0 ? 'primary' : 'ghost')} onClick={a.act} disabled={busy || !detail}>{busy && i === 0 ? 'Saving…' : a.label}</BigButton>)}
            {canReport && <BigButton tone="ghost" onClick={() => { setProblem(''); setStep('problem'); }} disabled={busy}>Report a delivery problem</BigButton>}
          </div>
        )}
        {step === 'main' && <button onClick={shareDispatch} className="mx-auto flex min-h-11 items-center px-2 text-[14px] font-semibold text-[var(--accent-text)]">Share status</button>}
        {!canManage && message}
      </div>
    </BottomSheet>
  );
}

interface ShortGroup { key: string; title: string; subtitle: string; value: number | null; lines: ShortageRow[] }

const stillOwed = (r: ShortageRow) => isToBill(r);

const stillToCome = (l: ShortageRow) => {
  const short = l.leftQty ?? l.shortageQty;
  const part = l.shortageQty > 0 ? short / l.shortageQty : 1;
  return { sent: Math.round((l.billedQty + l.shortageQty - short) * 1000) / 1000, short, value: l.shortageValue === null ? l.shortageValue : Math.round(l.shortageValue * part * 100) / 100 };
};

function ShortagePdfButton({ label, retailer, firm, lines }: { label: string; retailer: string; firm: string; lines: ShortageRow[] }) {
  const { companies } = useApp();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const owed = lines.filter(stillOwed);
  async function send() {
    setBusy(true); setNote('');
    try {
      const { shortagePdf } = await import('../statementPdf');
      const firmName = companies.find((c) => c.key === firm)?.name || firm;
      const bytes = await shortagePdf({
        firmName, retailer,
        lines: owed.map((l) => ({ bill: l.orderVoucherNo || l.orderNumber, date: l.orderDate ? ymdToDisplay(String(l.orderDate).replace(/-/g, '')) : '', item: l.itemName, ordered: l.orderedQty, ...stillToCome(l) })),
      });
      const safe = retailer.replace(/[^\p{L}\p{M}\p{N} ._&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Retailer';
      const outcome = await shareFile(bytes, `Items to come ${safe}.pdf`, 'application/pdf', `${retailer} · items still to come from ${new Set(owed.map((l) => l.orderNumber)).size} bill(s)`);
      if (outcome === 'downloaded') setNote('The PDF is saved on this phone. Open WhatsApp, pick the contact and attach it.');
      else if (outcome === 'linked') setNote('WhatsApp opened with a link to the PDF. Pick the contact and send.');
      else if (outcome === 'unsupported') setNote('This phone could not share the PDF. Check the internet and try again.');
    } catch (e: any) { setNote(e?.message || 'Could not make the PDF.'); }
    finally { setBusy(false); }
  }
  if (!owed.length) return null;
  return (
    <div>
      <BigButton tone="ghost" onClick={() => void send()} disabled={busy}>{busy ? 'Making the PDF…' : label}</BigButton>
      {note && <div className="mt-1 text-[12px] text-[var(--text-3)]">{note}</div>}
    </div>
  );
}

function groupState(lines: ShortageRow[]) {
  const toBill = lines.filter(isToBill);
  if (!toBill.length) return <StatusText tone={lines.some((l) => l.billedState === 'Billed') ? 'green' : 'ink'}>{lines.every((l) => l.billedState === 'Billed') ? 'Billed' : 'Closed'}</StatusText>;
  const ready = toBill.filter(isReady).length;
  return <StatusText tone={ready ? 'amber' : 'red'}>{ready ? `${ready} in stock, to bill` : `${toBill.length} not billed`}</StatusText>;
}

function groupShortages(rows: ShortageRow[], view: 'bill' | 'product' | 'party'): ShortGroup[] {
  const m = new Map<string, ShortGroup>();
  for (const r of rows) {
    const key = view === 'bill' ? `${r.firm}::${r.orderNumber}` : view === 'product' ? r.itemName : `${r.firm}::${r.retailer}`;
    let g = m.get(key);
    if (!g) {
      g = view === 'bill'
        ? { key, title: `${r.orderVoucherNo || r.orderNumber} · ${r.retailer}`, subtitle: r.orderDate ? ymdToDisplay(String(r.orderDate).replace(/-/g, '')) : '', value: 0, lines: [] }
        : view === 'product'
          ? { key, title: r.itemName, subtitle: '', value: 0, lines: [] }
          : { key, title: r.retailer, subtitle: '', value: 0, lines: [] };
      m.set(key, g);
    }
    g.lines.push(r);
  }
  for (const g of m.values()) {
    g.value = sumMoney(g.lines.map((l) => l.shortageValue));
    if (view === 'product') {
      const qty = g.lines.reduce((a, l) => a + (l.shortageQty || 0), 0);
      g.subtitle = `${Math.round(qty * 100) / 100} short across ${g.lines.length} ${g.lines.length === 1 ? 'bill' : 'bills'}`;
    } else if (view === 'party') {
      const bills = new Set(g.lines.map((l) => l.orderNumber)).size;
      g.subtitle = `${bills} ${bills === 1 ? 'bill' : 'bills'} went out short`;
    } else {
      g.subtitle = `${g.subtitle}${g.subtitle ? ' · ' : ''}${g.lines.length} ${g.lines.length === 1 ? 'item' : 'items'} short`;
    }
    g.lines.sort((a, b) => (b.shortageValue || 0) - (a.shortageValue || 0));
  }
  return [...m.values()].sort((a, b) => (b.value || 0) - (a.value || 0) || b.lines.length - a.lines.length);
}

export function Shortage() {
  const { firm, companies, setFirm } = useApp();
  const { user, permissions } = useAuth();
  const online = useOutbox((s) => s.online);
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<BilledFilter>(params.get('show') === 'ready' ? 'ready' : 'all');
  useEffect(() => {
    const want = params.get('firm');
    if (!want) return;
    if (want !== firm && firm !== '__combined__' && companies.some((c) => c.key === want)) setFirm(want);
    setParams((p) => { p.delete('firm'); return p; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [billNo, setBillNo] = useState('');
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    if (!online) {
      if (!user?.id) throw new Error('Sign in to browse cached shortages offline.');
      const pack = await readPack<ShortagesResponse>(user.id, firm, 'shortages');
      if (pack) { setCachedAt(pack.cachedAt); return pack.data; }
      return shortageRepo.list(firm); 
    }
    setCachedAt(null);
    const fresh = await shortageRepo.list(firm);
    if (user?.id) writePack({ ownerUserId: user.id, firm, kind: 'shortages', role: user.role, data: fresh }).catch(() => {  });
    return fresh;
  }, [firm, online, user?.id]);
  const [selected, setSelected] = useState<ShortageRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [datePreset, setDatePreset] = useState<OrderDatePreset>('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const bounds = orderDateBounds(datePreset, custom);
  const allRows = (data?.rows || []).filter((r) => inOrderDates(r.orderDate, bounds));
  const rows = allRows.filter(BILLED_FILTERS.find((f) => f.key === status)!.test);
  const [view, setView] = useState<'bill' | 'product' | 'party'>('bill');
  const [group, setGroup] = useState<ShortGroup | null>(null);
  const groups = groupShortages(rows, view);
  const canManage = user?.role === 'Admin' || !!permissions?.manageDispatch || !!permissions?.manageCreditControl;

  useRegisterRefresh(reload);

  async function updateSelected(patchIn: Record<string, any>) {
    if (!selected) return;
    hapticConfirm();
    setBusy(true); setMsg('');
    const patch: Record<string, any> = { ...patchIn, author: user?.name };
    try {
      const result = await shortageRepo.updateStatus(selected.firm, selected.orderNumber, selected.itemName, patch);
      if (result.ok === false) setMsg('Could not update shortage.');
      else { setSelected(null); setGroup(null); reload(); }
    } catch (cause: any) { setMsg(cause?.message || 'Could not update shortage'); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SelectPill label="Bill dates" value={datePreset} onChange={setDatePreset} options={[...ORDER_DATE_PRESETS, { key: 'custom' as OrderDatePreset, label: 'Pick dates' }]} />
        {datePreset !== 'all' && <span className="text-[12px] text-[var(--text-3)]">{allRows.length} of {(data?.rows || []).length} lines</span>}
      </div>
      {datePreset === 'custom' && <div className="grid grid-cols-2 gap-2">
        <Field label="From"><MInput type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></Field>
        <Field label="To"><MInput type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></Field>
      </div>}
      <FilterChips value={status} onChange={setStatus} options={BILLED_FILTERS.map((f) => ({ key: f.key, label: data && f.key !== 'all' ? `${f.label} ${allRows.filter(f.test).length}` : f.label }))} />
      {cachedAt && data && (
        <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">
          Offline — showing shortages cached {isoToTimeAgo(cachedAt)}. Will refresh automatically once you're back online.
        </div>
      )}
      <FilterChips value={view} onChange={(v) => setView(v as 'bill' | 'product' | 'party')} options={[
        { key: 'bill', label: 'Bill wise' }, { key: 'product', label: 'Product wise' }, { key: 'party', label: 'Party wise' },
      ]} />
      {loading ? <Skeleton rows={6} /> : error ? <InlineError error={error} onRetry={reload} /> : rows.length === 0 ? <EmptyState title={status === 'ready' ? 'No short item is in stock right now' : status === 'all' && datePreset === 'all' ? 'No shortages' : datePreset !== 'all' ? 'Nothing short on these dates' : 'Nothing here'} /> : (
        <>
          <MCard>
            {groups.slice(0, 150).map((g) => (
              <ListRow key={g.key} title={g.title} subtitle={g.subtitle}
                right={g.value === null ? undefined : inr(g.value)} rightSub={groupState(g.lines)}
                onClick={() => setGroup(g)} />
            ))}
          </MCard>
          {groups.length > 150 && <div className="pb-2 text-center text-[12px] text-[var(--text-4)]">Showing first 150 of {groups.length} — narrow with a status filter to see more</div>}
        </>
      )}
      <BottomSheet open={!!group && !selected} onClose={() => setGroup(null)} title={group?.title || ''}>
        {group && <div className="space-y-3">
          <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3 text-[12px] text-[var(--text-3)]">{group.subtitle}{group.value === null ? '' : ` · ${inr(group.value)} short`}</div>
          {view === 'bill' && <ShortagePdfButton label="Send this bill's shortage as PDF" retailer={group.lines[0].retailer} firm={group.lines[0].firm} lines={group.lines} />}
          {view !== 'product' && <ShortagePdfButton label={`Send all of ${group.lines[0].retailer}'s shortages as PDF`} retailer={group.lines[0].retailer} firm={group.lines[0].firm}
            lines={(data?.rows || []).filter((r) => r.firm === group.lines[0].firm && r.retailer === group.lines[0].retailer)} />}
          <MCard>
            {group.lines.map((s, i) => (
              <ListRow key={i}
                title={view === 'product' ? s.retailer : s.itemName}
                subtitle={<span>{view === 'bill' ? '' : `${s.orderVoucherNo} · `}{s.orderedQty} ordered · {s.billedQty} sent · <b>{s.shortageQty} short</b>{isToBill(s) && stockWord(s) ? <> · <span className={isReady(s) ? 'font-semibold text-[var(--ok)]' : ''}>{stockWord(s)}</span></> : null}</span>}
                right={s.shortageValue === null ? undefined : inr(s.shortageValue)} rightSub={<StatusText tone={billedTone(s)}>{billedWord(s)}</StatusText>}
                onClick={() => { setMsg(''); setBillNo(''); setSelected(s); }} />
            ))}
          </MCard>
        </div>}
      </BottomSheet>
      <BottomSheet open={!!selected} onClose={() => setSelected(null)} title={selected?.itemName || 'Shortage Follow-up'}>
        {selected && <div className="space-y-3">
          <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3">
            <div className="text-[14px] font-bold">{selected.retailer}</div>
            <div className="mt-1 text-[12px] text-[var(--text-3)]">{selected.orderVoucherNo} · {selected.shortageQty} short{selected.shortageValue === null ? '' : ` · ${inr(selected.shortageValue)}`}</div>
            <div className="mt-2 flex flex-wrap gap-1.5"><Pill tone={billedTone(selected)}>{billedWord(selected)}</Pill>{isToBill(selected) && stockWord(selected) && <Pill tone={isReady(selected) ? 'green' : 'ink'}>{stockWord(selected)}</Pill>}</div>
            {billedFrom(selected) && <div className="mt-2 text-[12px] text-[var(--text-3)]">{billedFrom(selected)}</div>}
            {isToBill(selected) && selected.arrivedAt && <div className="mt-1 text-[12px] text-[var(--text-3)]">Arrived: salesman and accountant told {isoToTimeAgo(selected.arrivedAt)}</div>}
          </div>
          {(selected.expectedRestockDate || selected.followUpDate || selected.assignedTo) && <MCard className="p-3 text-[12px] text-[var(--text-3)]">
            {selected.expectedRestockDate && <div>Expected restock: {ymdToDisplay(selected.expectedRestockDate.replace(/-/g, ''))}</div>}
            {selected.followUpDate && <div>Follow-up: {ymdToDisplay(selected.followUpDate.replace(/-/g, ''))}</div>}
            {selected.assignedTo && <div>Assigned to: {selected.assignedTo}</div>}
          </MCard>}
          {canManage ? <div className="space-y-2">
            {isToBill(selected) && <Field label="Bill number (if you have it)"><MInput value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="Bill that has the item" /></Field>}
            <div className="grid grid-cols-2 gap-2">
              <BigButton onClick={() => updateSelected({ billed_state: 'Billed', billed_bill_no: billNo })} disabled={busy || selected.billedState === 'Billed'}>Billed</BigButton>
              <BigButton tone="ghost" onClick={() => updateSelected({ billed_state: 'Not billed' })} disabled={busy || selected.billedState === 'Not billed'}>Not billed</BigButton>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <BigButton tone="ghost" onClick={() => updateSelected({ billed_state: 'Not needed' })} disabled={busy || selected.billedState === 'Not needed'}>Not needed</BigButton>
              <BigButton tone="danger" onClick={() => updateSelected({ billed_state: 'Lost' })} disabled={busy || selected.billedState === 'Lost'}>Lost</BigButton>
            </div>
            {isToBill(selected) && !isReady(selected) && <BigButton tone="ghost" onClick={() => updateSelected({ recovery_status: 'Restocked' })} disabled={busy}>Arrived: tell salesman and accountant</BigButton>}
          </div> : <div className="text-[12px] text-[var(--text-3)]">The accountant or dispatcher marks this billed. It also turns Billed by itself when the item is on the shop's bill in Tally.</div>}
          {msg && <div className="text-[12px] text-[var(--bad)]">{msg}</div>}
        </div>}
      </BottomSheet>
    </div>
  );
}
