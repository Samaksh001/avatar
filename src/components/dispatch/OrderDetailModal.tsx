import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../common/States';
import { dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import type { PendingAd, DispatchSaveBody } from '../../data/repositories/dispatchShortageRepo';
import type { DispatchOrderDetail } from '../../types/dispatchShortage';
import { useRates, withAuto, cardOf, CityField, PAYER_OPTIONS, type Payer } from '../../mobile/screens/transportFields';
import { indiaDateLabel, indiaIsoDate } from '../../utils/indiaDate';
import { isoToTimeAgo } from '../../utils/format';
import { fmtDate } from '../../pages/retailer360/Retailer360Page';

export const DISPATCH_STATUSES = ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport', 'Delivered', 'Returned', 'Delivery Issue', 'Cancelled'];

function AdAlert({ firm, retailer, orderNumber, readOnly }: { firm: string; retailer: string; orderNumber: string; readOnly: boolean }) {
  const { data, loading, reload } = useAsync(() => dispatchRepo.pendingAds(firm, retailer), [firm, retailer]);
  const ads = data?.rows || [];
  if (loading || ads.length === 0) return null;
  return (
    <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800/60 dark:bg-amber-950/30">
      <div className="flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-300">
        <span aria-hidden>⚑</span> Advertisement required for this retailer
      </div>
      <p className="mt-0.5 text-[11px] text-amber-700/80 dark:text-amber-400/80">
        {readOnly ? 'These approved items are owed to this retailer.' : 'Pack the approved item with this dispatch, or record why it is not going.'}
      </p>
      <div className="mt-2 space-y-2">
        {ads.map((ad) => <AdRow key={ad.id} ad={ad} orderNumber={orderNumber} readOnly={readOnly} onDone={reload} />)}
      </div>
    </div>
  );
}
function AdRow({ ad, orderNumber, readOnly, onDone }: { ad: PendingAd; orderNumber: string; readOnly: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<'idle' | 'refuse'>('idle');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const act = async (packed: boolean) => {
    if (!packed && !reason.trim()) { setMode('refuse'); return; }
    setBusy(true); setErr('');
    try {
      const res = await dispatchRepo.decideAd(ad.id, packed, packed ? undefined : reason.trim(), orderNumber);
      if (!res.ok) { setErr(res.error || 'Failed'); return; }
      onDone();
    } catch (e: any) { setErr(e?.message || 'Failed'); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-md border border-amber-200 bg-[var(--surface)] p-2 dark:border-amber-900/50">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-xs">
          <span className="font-medium">{ad.item_type}</span>
          {ad.cost ? <span className="text-[var(--text-4)]"> · ~₹{ad.cost.toLocaleString('en-IN')}</span> : null}
          {ad.salesman ? <span className="text-[var(--text-4)]"> · req {ad.salesman}</span> : null}
          {ad.reason ? <div className="text-[11px] text-[var(--text-3)]">Reason: {ad.reason}</div> : null}
          {ad.admin_decision_note ? <div className="text-[11px] text-[var(--text-4)]">Admin: {ad.admin_decision_note}</div> : null}
        </div>
        {!readOnly && (
          <div className="flex shrink-0 gap-1">
            <button className="chip cursor-pointer bg-emerald-600 text-[11px] text-white disabled:opacity-50" disabled={busy} onClick={() => act(true)}>Pack it</button>
            <button className="chip cursor-pointer border border-amber-400 text-[11px] text-amber-700 disabled:opacity-50 dark:text-amber-300" disabled={busy} onClick={() => setMode(mode === 'refuse' ? 'idle' : 'refuse')}>Don't pack</button>
          </div>
        )}
      </div>
      {!readOnly && mode === 'refuse' && (
        <div className="mt-2 flex items-center gap-1.5">
          <input className="input flex-1 text-xs" placeholder="Reason for not packing…" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          <button className="chip cursor-pointer bg-amber-600 text-[11px] text-white disabled:opacity-50" disabled={busy || !reason.trim()} onClick={() => act(false)}>Confirm</button>
        </div>
      )}
      {err && <div className="mt-1 text-[11px] text-red-600 dark:text-red-400">{err}</div>}
    </div>
  );
}

type Line = { sent: string; short: string; note: string };
const TRANSPORT_KEYS = ['city', 'transporter_name', 'freight_station', 'nag', 'freight_amount', 'freight_payer', 'lr_number', 'bilty_number', 'vehicle_number', 'driver_name', 'transport_date', 'expected_delivery_date', 'delivery_note'] as const;
const qty = (n: number | null | undefined) => (n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function printSlip(d: DispatchOrderDetail) {
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return false;
  const rows = d.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td class="n">${qty(it.orderedQty)} ${esc(it.unit || '')}</td><td class="n">${it.sentQty != null ? qty(it.sentQty) : qty(it.billedQty)}</td><td class="n">${it.shortQty ? qty(it.shortQty) : ''}</td><td></td></tr>`).join('');
  const transport = [d.city ? `to ${d.city}` : '', d.transporterName, d.station, d.lrNumber ? `LR ${d.lrNumber}` : '', d.biltyNumber ? `Bilty ${d.biltyNumber}` : '', d.vehicleNumber, d.nag ? `${d.nag} nag` : ''].filter(Boolean).map(esc).join(' · ');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Packing slip ${esc(d.orderVoucherNo)}</title><style>
    body{font:13px system-ui,sans-serif;margin:24px;color:#111} h1{font-size:18px;margin:0 0 4px} .m{color:#555;margin:0 0 12px}
    table{width:100%;border-collapse:collapse;margin-top:8px} th,td{border:1px solid #999;padding:5px 6px;text-align:left} .n{text-align:right} th{background:#eee}
    .sig{margin-top:40px;display:flex;justify-content:space-between} @media print{button{display:none}}</style></head><body>
    <button onclick="print()">Print</button>
    <h1>Packing slip · ${esc(d.orderVoucherNo)}</h1>
    <p class="m">${esc(d.retailer)} · ${esc(d.firm)} · order ${esc(indiaDateLabel(String(d.orderDate || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')))}${d.salesman ? ` · ${esc(d.salesman)}` : ''}</p>
    ${transport ? `<p class="m">Transport: ${transport}</p>` : ''}
    <table><thead><tr><th>#</th><th>Item</th><th class="n">Ordered</th><th class="n">Sent</th><th class="n">Short</th><th>Packed ✓</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sig"><span>Packed by ____________</span><span>Checked by ____________</span></div>
    </body></html>`);
  w.document.close();
  return true;
}

export function OrderDetailModal({ row, onClose, onSaved, readOnly = false }: { row: { firm: string; orderNumber: string; retailer?: string }; onClose: () => void; onSaved: () => void; readOnly?: boolean }) {
  const { data, loading, error, reload } = useAsync(() => dispatchRepo.orderDetail(row.firm, row.orderNumber, row.retailer), [row.firm, row.orderNumber, row.retailer]);
  const rates = useRates(row.firm, data?.retailer || row.retailer || '');
  const [status, setStatus] = useState('');
  const [transport, setTransport] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [dispatchedQty, setDispatchedQty] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');
  const start = React.useRef('');
  const [opened, setOpened] = useState<unknown>(null);
  // After "someone changed this order": the copy these boxes were typed on, so only the untouched ones take the new values.
  const typedOn = React.useRef<typeof data>(null);
  const boxesOf = (data: NonNullable<typeof typedOn.current>) => ({
    status: data.status as string,
    transport: {
      city: data.city || '', transporter_name: data.transporterName || '', freight_station: data.station || '', nag: data.nag != null ? String(data.nag) : '', freight_amount: data.freightAmount != null ? String(data.freightAmount) : '',
      freight_payer: data.freightPayer || '', lr_number: data.lrNumber || '', bilty_number: data.biltyNumber || '', vehicle_number: data.vehicleNumber || '', driver_name: data.driverName || '',
      transport_date: data.transportDate || '', expected_delivery_date: data.expectedDeliveryDate || '', delivery_note: data.deliveryNote || '',
    } as Record<string, string>,
    reason: data.issueReason || '',
    lines: Object.fromEntries(data.items.map((it) => [it.key || it.name, { sent: String(it.sentQty ?? 0), short: String(it.shortQty ?? 0), note: it.shortNote || '' }])) as Record<string, Line>,
    dispatchedQty: String(data.dispatchedQty || 0),
  });
  React.useEffect(() => {
    if (!data) return;
    const fresh = boxesOf(data);
    if (typedOn.current && typedOn.current !== data) {
      const was = boxesOf(typedOn.current);
      typedOn.current = null;
      const keep = <T,>(now: T, before: T, next: T) => (JSON.stringify(now) !== JSON.stringify(before) ? now : next);
      const each = <T,>(now: Record<string, T>, before: Record<string, T>, next: Record<string, T>) => Object.fromEntries(Object.keys(next).map((k) => [k, k in now ? keep(now[k], before[k], next[k]) : next[k]]));
      setStatus((v) => keep(v, was.status, fresh.status));
      setTransport((v) => each(v, was.transport, fresh.transport));
      setReason((v) => keep(v, was.reason, fresh.reason));
      setLines((v) => each(v, was.lines, fresh.lines));
      setDispatchedQty((v) => keep(v, was.dispatchedQty, fresh.dispatchedQty));
      return;
    }
    setOpened(data);
    setStatus(fresh.status); setTransport(fresh.transport); setReason(fresh.reason); setLines(fresh.lines); setDispatchedQty(fresh.dispatchedQty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;
  React.useEffect(() => { if (!saved) return; const t = window.setTimeout(() => closeRef.current(), 900); return () => window.clearTimeout(t); }, [saved]);

  const isApp = data?.source === 'app';
  const citySuggested = React.useRef(false);
  const shape = JSON.stringify([status, { ...transport, city: citySuggested.current ? data?.city || '' : transport.city || '' }, reason, lines, dispatchedQty]);
  // What the window opened with, taken when the boxes are filled; anything typed later is a change.
  React.useEffect(() => { if (opened) start.current = shape; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [opened]);
  const tryClose = () => {
    const changed = !readOnly && !saved && !!start.current && shape !== start.current;
    if (changed && !window.confirm('Close without saving? What you typed will be lost.')) return;
    onClose();
  };
  const tryCloseRef = React.useRef(tryClose);
  tryCloseRef.current = tryClose;
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) tryCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const undo = async () => {
    if (!data || !window.confirm('Undo the last change on this order?')) return;
    setSaving(true); setErr('');
    try {
      const r = await dispatchRepo.undo(row.orderNumber, data.firm || row.firm, data.updatedAt, data.retailer);
      onSaved(); setSaved(`Undone.${r.row?.statusLine ? ` ${r.row.statusLine}` : ''}`);
    } catch (e: any) { setErr(e?.message || 'That did not undo. Try again.'); if (e?.conflict) reload(); }
    finally { setSaving(false); }
  };
  const setT =(k: string, v: string) => setTransport((t) => {
    const next = { ...t, [k]: v };
    if (k === 'transporter_name' || k === 'freight_station' || k === 'nag' || k === 'freight_payer') {
      const bits = (x: Record<string, string>) => ({ transporterName: x.transporter_name || '', station: x.freight_station || '', nag: x.nag || '', freightAmount: x.freight_amount || '', freightPayer: (x.freight_payer || '') as Payer });
      const auto = withAuto(rates, bits(t), bits(next));
      next.freight_amount = auto.freightAmount;
    }
    return next;
  });
  const card = data ? cardOf(rates, transport.transporter_name || '', transport.freight_station || '') : null;
  const stations = Array.from(new Set(rates.filter((r) => r.station && r.name.trim().toLowerCase() === String(transport.transporter_name || '').trim().toLowerCase()).map((r) => r.station)));
  const names = Array.from(new Set(rates.map((r) => r.name)));

  const [holdErr, setHoldErr] = useState<{ text: string; canOverride: boolean } | null>(null);
  const [overrideText, setOverrideText] = useState('');
  const save = async (overrideReason?: string) => {
    if (!data) return;
    setSaving(true); setErr(''); setSaved(''); setHoldErr(null);
    try {
      const changedTransport: Record<string, string> = {};
      const before: Record<string, string> = {
        city: data.city || '', transporter_name: data.transporterName || '', freight_station: data.station || '', nag: data.nag != null ? String(data.nag) : '', freight_amount: data.freightAmount != null ? String(data.freightAmount) : '',
        freight_payer: data.freightPayer || '', lr_number: data.lrNumber || '', bilty_number: data.biltyNumber || '', vehicle_number: data.vehicleNumber || '', driver_name: data.driverName || '',
        transport_date: data.transportDate || '', expected_delivery_date: data.expectedDeliveryDate || '', delivery_note: data.deliveryNote || '',
      };
      for (const k of TRANSPORT_KEYS) if ((transport[k] || '') !== (before[k] || '')) changedTransport[k] = transport[k] || '';
      if (citySuggested.current && !sentStatus && Object.keys(changedTransport).length === 1) delete changedTransport.city;
      const items = isApp ? data.items.flatMap((it) => {
        const l = lines[it.key || it.name];
        if (!l) return [];
        const sent = Number(l.sent) || 0, short = Number(l.short) || 0;
        if (sent === (it.sentQty || 0) && short === (it.shortQty || 0) && l.note === (it.shortNote || '')) return [];
        return [{ key: it.key || it.name, sentQty: sent, shortQty: short, shortNote: l.note }];
      }) : undefined;
      const body: DispatchSaveBody = {
        baseUpdatedAt: data.updatedAt || '', party: data.retailer,
        ...(status !== data.status ? { status } : {}),
        ...(Object.keys(changedTransport).length ? { transport: changedTransport } : {}),
        ...(items && items.length ? { items } : {}),
        ...(!isApp && (Number(dispatchedQty) || 0) !== (data.dispatchedQty || 0) ? { dispatchedQty: Number(dispatchedQty) || 0 } : {}),
        ...(status === 'Delivery Issue' && reason.trim() !== (data.issueReason || '') ? { issueReason: reason.trim() } : {}),
      };
      if (Object.keys(body).length <= 2) { setSaved('Nothing changed.'); return; }
      const r = await dispatchRepo.save(row.orderNumber, data.firm || row.firm, overrideReason ? { ...body, overrideReason } : body);
      onSaved();
      setSaved(r.row?.statusLine ? `Saved. ${r.row.statusLine}` : 'Saved.');
    } catch (e: any) {
      if (e?.onHold) { setHoldErr({ text: e.message || 'Not saved.', canOverride: !!e.canOverride }); return; }
      setErr(e?.message || 'That did not save. Try again.');
      if (e?.conflict) { typedOn.current = data; reload(); }
    } finally { setSaving(false); }
  };

  const sentStatus = ['Partially Dispatched', 'Dispatched', 'In Transport', 'Delivered'].includes(status);
  return (
    <div data-asks className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={tryClose}>
      <div className="max-h-[88vh] w-[40rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        {loading && !data && <Loading />}
        {error && <ErrorState error={error} onRetry={reload} />}
        {data && (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">{data.orderVoucherNo} — {data.retailer}</h3>
                <p className="text-xs text-[var(--text-4)]">{data.salesman} · {fmtDate(data.orderDate)} · {data.itemCount} items</p>
              </div>
              <button type="button" className="btn-outline shrink-0 text-xs" onClick={() => { if (!printSlip(data)) setErr('The print window was blocked. Allow pop-ups for this site.'); }}>Print slip</button>
            </div>
            {data.statusLine && <p className="mt-1 text-xs font-medium text-[var(--text-2)]">{data.statusLine}</p>}
            {data.lastBy && data.updatedAt && <p className="mb-2 text-[11px] text-[var(--text-4)]">Last changed by {data.lastBy}, {isoToTimeAgo(data.updatedAt)}</p>}
            {data.status === 'Delivery Issue' && data.issueReason && <div className="mb-2 rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">Problem reported: {data.issueReason}</div>}
            {data.paymentHold && (
              <div role="status" className="mb-2 rounded border border-[var(--bad)] bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">
                <b>{data.paymentHold.kind === 'shop' ? 'Shop on payment hold' : 'Order on payment hold'}:</b> {data.paymentHold.reason}
                {data.paymentHold.amount ? ` · owed ₹${Math.round(data.paymentHold.amount).toLocaleString('en-IN')}` : ''}. Packing and sending wait until it is released.
              </div>
            )}
            {holdErr && (
              <div role="alert" className="mb-2 space-y-1 rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">
                <div>{holdErr.text}</div>
                {holdErr.canOverride && (
                  <div className="flex gap-1.5">
                    <input className="input flex-1 py-1 text-xs" placeholder="Why go ahead? (kept in the log)" value={overrideText} onChange={(e) => setOverrideText(e.target.value)} />
                    <button type="button" className="btn-outline px-2 py-1 text-xs" disabled={saving || !overrideText.trim()} onClick={() => void save(overrideText.trim())}>Go ahead anyway</button>
                  </div>
                )}
              </div>
            )}
            <AdAlert firm={row.firm} retailer={data.retailer} orderNumber={row.orderNumber} readOnly={readOnly} />
            <div className="space-y-2">
              {readOnly ? (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-4)]">Status</span>
                  <span className="chip">{data.status}</span>
                </div>
              ) : (
                <label className="block text-xs">Status
                  <select className="input mt-1 block w-full" value={status} onChange={(e) => setStatus(e.target.value)}>{DISPATCH_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                  {isApp && sentStatus && data.itemsKnown !== false && data.items.every((it) => (it.sentQty || 0) === 0) && Object.values(lines).every((l) => !Number(l.sent)) && <span className="text-[11px] text-[var(--text-4)]">Every line not short is counted as sent, unless you type the sent quantities below.</span>}
                </label>
              )}
              {!readOnly && status === 'Delivery Issue' && (
                <label className="block text-xs">What went wrong? (shown on Home and to the office)
                  <input className="input mt-1 block w-full" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. shop closed, wrong item, damaged box" />
                </label>
              )}
              { }
              {!isApp && (data.orderedText || data.billedText) && (
                <p className="text-xs text-[var(--text-3)]">
                  Ordered {data.orderedText} · billed {data.billedText} · sent {data.sentText || 0} · still to send {data.leftText || 0}
                  {data.overBilled ? <span className="text-[var(--warn)]"> · billed more than ordered</span> : null}
                </p>
              )}
              {!readOnly && !isApp && data.oneUnit !== false && (
                <label className="block text-xs">Sent quantity (of {data.orderedText || data.totalOrderedQty} ordered)
                  <input type="number" min={0} max={Math.max(data.totalOrderedQty, data.totalBilledQty)} className="input mt-1 block w-full" value={dispatchedQty} onChange={(e) => setDispatchedQty(e.target.value)} />
                </label>
              )}
              {!readOnly && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <CityField pc value={{ city: transport.city || '' }} set={(v, suggested) => { citySuggested.current = !!suggested; setT('city', v.city || ''); }} firm={data.firm || row.firm} party={data.retailer} />
                  </div>
                  <label className="text-xs">Transporter
                    <input className="input mt-1 block w-full" list="dispatch-rate-names" value={transport.transporter_name || ''} onChange={(e) => setT('transporter_name', e.target.value)} />
                    <datalist id="dispatch-rate-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
                  </label>
                  <label className="text-xs">Station
                    <input className="input mt-1 block w-full" list="dispatch-rate-stations" value={transport.freight_station || ''} onChange={(e) => setT('freight_station', e.target.value)} />
                    <datalist id="dispatch-rate-stations">{stations.map((n) => <option key={n} value={n} />)}</datalist>
                  </label>
                  <label className="text-xs">Nag (packages)<input type="number" min={0} className="input mt-1 block w-full" value={transport.nag || ''} onChange={(e) => setT('nag', e.target.value)} /></label>
                  <label className="text-xs">Freight ₹{card ? <span className="text-[var(--text-4)]"> (card: ₹{card.perNag}/nag{card.bilty ? ` + ₹${card.bilty} bilty` : ''})</span> : null}
                    <input type="number" min={0} className="input mt-1 block w-full" value={transport.freight_amount || ''} onChange={(e) => setT('freight_amount', e.target.value)} />
                  </label>
                  <label className="text-xs">Who pays freight
                    <select className="input mt-1 block w-full" value={transport.freight_payer || ''} onChange={(e) => setT('freight_payer', e.target.value)}>
                      <option value="">—</option>{PAYER_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                  </label>
                  <label className="text-xs">Vehicle no.<input className="input mt-1 block w-full" value={transport.vehicle_number || ''} onChange={(e) => setT('vehicle_number', e.target.value.toUpperCase())} /></label>
                  <label className="text-xs">LR number<input className="input mt-1 block w-full" value={transport.lr_number || ''} onChange={(e) => setT('lr_number', e.target.value)} /></label>
                  <label className="text-xs">Bilty number<input className="input mt-1 block w-full" value={transport.bilty_number || ''} onChange={(e) => setT('bilty_number', e.target.value)} /></label>
                  <label className="text-xs">Driver<input className="input mt-1 block w-full" value={transport.driver_name || ''} onChange={(e) => setT('driver_name', e.target.value)} /></label>
                  <label className="text-xs">Transport date<input type="date" className="input mt-1 block w-full" value={transport.transport_date || ''} onChange={(e) => setT('transport_date', e.target.value)} /></label>
                  <label className="text-xs">Expected delivery<input type="date" min={transport.transport_date || indiaIsoDate()} className="input mt-1 block w-full" value={transport.expected_delivery_date || ''} onChange={(e) => setT('expected_delivery_date', e.target.value)} /></label>
                </div>
              )}
              {!readOnly && <label className="block text-xs">Remarks<textarea className="input mt-1 block w-full" rows={2} value={transport.delivery_note || ''} onChange={(e) => setT('delivery_note', e.target.value)} /></label>}
              {readOnly && (data.city || data.transporterName || data.lrNumber) && (
                <div className="text-xs text-[var(--text-3)]">{[data.city ? `to ${data.city}` : '', data.transporterName, data.lrNumber ? `LR ${data.lrNumber}` : '', data.biltyNumber ? `bilty ${data.biltyNumber}` : '', data.vehicleNumber].filter(Boolean).join(' · ')}</div>
              )}
              <div className="border-t border-[var(--border)] pt-2 text-xs">
                <div className="mb-1 font-medium">Items ({data.items.length}){isApp && !readOnly ? ' — type what was sent and what is short' : isApp ? ' — sent / ordered' : ' — what the bill has of each'}</div>
                {isApp && data.itemsKnown === false && (
                  <p className="mb-1 text-[11px] text-[var(--text-3)]">
                    {qty(data.dispatchedQty)} of {qty(data.totalOrderedQty)} went before, and which items was not recorded; {qty(data.pendingQty)} in all are left.
                    {readOnly ? '' : ' In “Sent”, type how much of every item has gone so far, the old part included.'}
                  </p>
                )}
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full">
                    <thead><tr className="text-left text-[11px] text-[var(--text-4)]">
                      <th className="py-1 font-normal">Item</th><th className="py-1 text-right font-normal">Ordered</th><th className="py-1 text-right font-normal">In stock</th>
                      <th className="py-1 text-right font-normal">{isApp ? 'Sent' : 'Billed'}</th><th className="py-1 text-right font-normal">Short</th>
                    </tr></thead>
                    <tbody>
                      {data.items.map((it) => {
                        const k = it.key || it.name;
                        const l = lines[k] || { sent: '0', short: '0', note: '' };
                        const edit = isApp && !readOnly;
                        const over = (Number(l.sent) || 0) + (Number(l.short) || 0) > it.orderedQty;
                        const lowStock = it.stockQty != null && it.stockQty < (it.leftQty ?? it.orderedQty);
                        return (
                          <tr key={k} className="border-t border-[var(--border)] align-top">
                            <td className="py-1 pr-2">{it.name}{l.note ? <div className="text-[11px] text-[var(--text-4)]">{l.note}</div> : null}</td>
                            <td className="py-1 text-right tabular-nums">{qty(it.orderedQty)}{it.unit ? ` ${it.unit}` : ''}</td>
                            <td className={`py-1 text-right tabular-nums ${lowStock ? 'text-[var(--bad)]' : 'text-[var(--text-3)]'}`} title={it.stockGodowns ? Object.entries(it.stockGodowns).map(([g, q]) => `${g}: ${q}`).join('\n') : undefined}>{qty(it.stockQty)}</td>
                            <td className="py-1 text-right tabular-nums">
                              {edit ? <input type="number" min={0} max={it.orderedQty} className={`input w-20 py-0.5 text-right text-xs ${over ? 'border-[var(--bad)]' : ''}`} value={l.sent} onChange={(e) => setLines((m) => ({ ...m, [k]: { ...l, sent: e.target.value } }))} aria-label={`Sent of ${it.name}`} />
                                : qty(isApp ? it.sentQty : it.billedQty)}
                            </td>
                            <td className="py-1 text-right tabular-nums">
                              {edit ? <input type="number" min={0} max={it.orderedQty} className={`input w-20 py-0.5 text-right text-xs ${over ? 'border-[var(--bad)]' : ''}`} value={l.short} onChange={(e) => setLines((m) => ({ ...m, [k]: { ...l, short: e.target.value } }))} aria-label={`Short of ${it.name}`} />
                                : <span className={(isApp ? it.shortQty : it.shortageQty) ? 'text-red-600 dark:text-red-400' : ''}>{qty(isApp ? it.shortQty : it.shortageQty) === '0' ? '—' : qty(isApp ? it.shortQty : it.shortageQty)}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {isApp && !readOnly && Object.values(lines).some((l) => Number(l.short) > 0) && (
                  <label className="mt-2 block text-xs">Note for the short items (optional)
                    <input className="input mt-1 block w-full" value={Object.values(lines).find((l) => l.note)?.note || ''} onChange={(e) => setLines((m) => Object.fromEntries(Object.entries(m).map(([k, l]) => [k, Number(l.short) > 0 ? { ...l, note: e.target.value } : l])))} placeholder="e.g. only 20 in godown, more on Friday" />
                  </label>
                )}
              </div>
            </div>
            {err && <div role="alert" className="mt-3 rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{err}</div>}
            {saved && <div role="status" className="mt-3 rounded bg-[var(--ok-bg)] p-2 text-xs font-medium text-[var(--ok)]">✓ {saved}</div>}
            <div className="mt-3 flex justify-end gap-2">
              {!readOnly && data.canUndo && <button type="button" className="btn-outline mr-auto text-xs" disabled={saving || !!saved} onClick={() => void undo()}>Undo last change</button>}
              <button className="btn-outline text-xs" onClick={tryClose}>Close</button>
              {!readOnly && <button className="btn-primary text-xs" disabled={saving || !!saved} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
