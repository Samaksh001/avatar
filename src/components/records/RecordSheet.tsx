import { BillDetails } from './BillDetails';
import React, { useEffect } from 'react';
import { billKind, fetchInvoicePdf } from '../../mobile/invoicePdf';
import { useNavigate } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { reportRepo } from '../../data/repositories/reportRepo';
import { changedOnly, dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import { Loading, ErrorState } from '../common/States';
import { IconClose, IconReceipt, IconBox } from '../ui/Icons';
import { inr, inrFull, ymdToShort } from '../../utils/format';
import type { VoucherDetail } from '../../types';
import type { DispatchOrderDetail, BillDetail } from '../../types/dispatchShortage';
import { useAuth } from '../../app/useAuth';
import { pcPathOpen } from '../../app/routeAccess';
import { orderHref } from '../../utils/deepLinks';
import { useRates, withAuto, cardOf, CityField, PAYER_OPTIONS, type Payer } from '../../mobile/screens/transportFields';


export type RecordRequest =
  | { kind: 'bill'; firm: string; voucherId: number; label?: string }
  | { kind: 'order'; firm: string; orderNumber: string; label?: string; party?: string; date?: string; orderKey?: string; appOrderId?: number; status?: string }
  | { kind: 'tallyBill'; firm: string; billKey: string; label?: string; onChanged?: () => void };

export function RecordSheet({ request, onClose }: { request: RecordRequest | null; onClose: () => void }) {
  useEffect(() => {
    if (!request) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, onClose]);

  if (!request) return null;
  const heading = request.kind === 'bill' ? 'Bill' : request.kind === 'tallyBill' ? 'Tally bill' : 'Sales order';
  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-xl flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div className="min-w-0">
            <p className="label">{heading}</p>
            <h3 className="break-words font-semibold text-[var(--text)]">{request.label || (request.kind === 'order' ? request.orderNumber : 'Loading…')}</h3>
          </div>
          <button className="btn-outline flex items-center gap-1.5 text-sm" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <IconClose width={14} height={14} /> Close
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {request.kind === 'bill'
            ? <BillBody firm={request.firm} voucherId={request.voucherId} />
            : request.kind === 'tallyBill'
              ? <TallyBillBody firm={request.firm} billKey={request.billKey} onChanged={request.onChanged} />
              : <OrderBody firm={request.firm} orderNumber={request.orderNumber} party={request.party} date={request.date} orderKey={request.orderKey} appOrderId={request.appOrderId} status={request.status} />}
        </div>
      </div>
    </div>
  );
}

function InvoiceButton({ firm, voucherId }: { firm: string; voucherId: number }) {
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const open = async () => {
    setBusy(true); setErr('');
    const tab = window.open('', '_blank');
    try {
      const bytes = await fetchInvoicePdf(firm, voucherId);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
      if (tab) tab.location.href = url; else window.location.assign(url);
      window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e: any) { tab?.close(); setErr(e?.message || 'Could not make the invoice PDF.'); }
    finally { setBusy(false); }
  };
  return <div className="mt-3 flex items-center gap-3"><button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => void open()}>{busy ? 'Making the invoice…' : 'Invoice PDF (e-invoice)'}</button>{err && <span className="text-xs text-[var(--bad)]">{err}</span>}</div>;
}

function BillBody({ firm, voucherId }: { firm: string; voucherId: number }) {
  const { data, loading, error, reload } = useAsync<VoucherDetail>(() => reportRepo.voucherDetail(firm, voucherId), [firm, voucherId]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data?.voucher) return <p className="text-[var(--text-4)]">This bill is no longer in the mirror.</p>;
  const voucher = data.voucher;
  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Field label="Bill number" value={voucher.no} />
          <Field label="Type" value={voucher.type} />
          <Field label="Date" value={ymdToShort(voucher.date)} />
          <Field label="Party" value={voucher.party} />
          <Field label="Firm" value={voucher.firm} />
          <Field label="Value" value={<span className="font-semibold">{inrFull(voucher.mag)}</span>} />
        </div>
        {voucher.narration && <p className="mt-3 rounded-lg bg-[var(--surface-2)] p-2 text-sm text-[var(--text-2)]">{voucher.narration}</p>}
        {billKind(voucher) === 'invoice' && <InvoiceButton firm={firm} voucherId={voucherId} />}
      </div>

      {data.bill ? <BillDetails detail={data} /> : <LineTable
          icon={<IconBox width={15} height={15} />}
          title={`What was billed (${data.items.length})`}
          head={['Item', 'Qty', 'Rate', 'Amount']}
          rows={data.items.map((item: any) => [
            item.name,
            `${item.qty} ${item.unit || ''}`.trim(),
            inrFull(item.rate),
            <b>{inrFull(item.amount)}</b>,
          ])}
          empty="This voucher carries no inventory lines."
        />}

      <LineTable
        icon={<IconReceipt width={15} height={15} />}
        title={`Accounting entries (${data.ledgerEntries.length})`}
        head={['Ledger', 'Dr/Cr', 'Amount']}
        rows={data.ledgerEntries.map((entry: any) => [
          entry.ledger,
          <span className={`chip text-[11px] ${entry.type === 'Dr' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{entry.type}</span>,
          inrFull(Math.abs(entry.amount)),
        ])}
        empty="No ledger entries recorded."
      />
    </div>
  );
}

function OrderBody({ firm, orderNumber, party, date, orderKey, appOrderId, status }: { firm: string; orderNumber: string; party?: string; date?: string; orderKey?: string; appOrderId?: number; status?: string }) {
  const navigate = useNavigate();
  const { user, permissions } = useAuth();
  const { data, loading, error, reload } = useAsync<DispatchOrderDetail>(() => dispatchRepo.orderDetail(firm, orderNumber, party, date, orderKey), [firm, orderNumber, party, date, orderKey]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data?.orderNumber && appOrderId) return (
    <div className="space-y-3">
      <p className="text-[var(--text-3)]">{status ? `This order is "${status}". ` : ''}It has not gone to dispatch, so there is nothing packed or sent to show.</p>
      {pcPathOpen(user?.role, '/order-management', permissions) && <button className="btn-outline text-sm" onClick={() => navigate(orderHref(appOrderId, firm, orderNumber, status))}>Open the order →</button>}
    </div>
  );
  if (!data?.orderNumber) return <p className="text-[var(--text-4)]">This order is not in the dispatch register.</p>;
  const shortLines = (data.items || []).filter((item) => item.shortageQty > 0.001);
  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Field label="Order" value={data.orderNumber} />
          <Field label="Date" value={ymdToShort(data.orderDate)} />
          <Field label="State" value={data.status} />
          <Field label="Retailer" value={data.retailer} />
          <Field label="Salesman" value={data.salesman} />
          {data.inDispatch === false
            ? <Field label="Ordered quantity" value={data.totalOrderedQty} />
            : data.source === 'app'
              ? <Field label="Ordered / sent" value={`${data.orderedText || data.totalOrderedQty} / ${data.sentText || data.dispatchedQty}`} />
              : <Field label="Ordered / billed" value={<>{data.orderedText || data.totalOrderedQty} / {data.billedText || data.totalBilledQty}{data.overBilled ? <span className="text-[var(--warn)]"> · billed more than ordered</span> : null}</>} />}
          {data.inDispatch === false && data.orderValue != null && <Field label="Order value" value={inrFull(data.orderValue)} />}
        </div>
        {data.narration && <p className="mt-3 rounded-lg bg-[var(--surface-2)] p-2 text-sm text-[var(--text-2)]">{data.narration}</p>}
        {data.transporterName && (
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[var(--border-soft)] pt-3 text-sm sm:grid-cols-3">
            <Field label="Transporter" value={data.transporterName} />
            <Field label="LR / Bilty" value={data.lrNumber || data.biltyNumber} />
            <Field label="Expected delivery" value={data.expectedDeliveryDate ? ymdToShort(data.expectedDeliveryDate) : '—'} />
          </div>
        )}
      </div>

      {(data.alsoMatching?.length || 0) > 0 && (
        <div className="rounded-[var(--r-md)] border p-3 text-sm" style={{ borderColor: 'var(--warn)', background: 'color-mix(in srgb, var(--warn) 8%, transparent)' }}>
          <b>Tally reuses this order number.</b>
          <span className="ml-1 text-[var(--text-3)]">
            {data.alsoMatching!.length} other order{data.alsoMatching!.length === 1 ? ' has' : 's have'} the number {data.orderNumber}
            {' '}({data.alsoMatching!.slice(0, 3).map((other) => `${other.retailer}, ${ymdToShort(other.orderDate)}`).join('; ')}
            {data.alsoMatching!.length > 3 ? '; …' : ''}). The lines below are {data.retailer}'s of {ymdToShort(data.orderDate)}.
          </span>
        </div>
      )}
      {data.inDispatch === false && (
        <p className="rounded-[var(--r-md)] border border-dashed p-3 text-sm text-[var(--text-3)]" style={{ borderColor: 'var(--border-soft)' }}>
          This is the order as Tally holds it. Nothing has been billed against it yet, so there is no packed, dispatched or short quantity to show.
        </p>
      )}
      {shortLines.length > 0 && (
        <div className="rounded-[var(--r-md)] border p-3 text-sm" style={{ borderColor: 'var(--bad)', background: 'color-mix(in srgb, var(--bad) 8%, transparent)' }}>
          <b style={{ color: 'var(--bad)' }}>{shortLines.length} line{shortLines.length === 1 ? '' : 's'} short</b>
          <span className="ml-1 text-[var(--text-3)]">worth {inr(shortLines.reduce((sum, line) => sum + line.shortageValue, 0))}</span>
        </div>
      )}

      <LineTable
        icon={<IconBox width={15} height={15} />}
        title={`Lines (${(data.items || []).length})`}
        head={['Item', 'Ordered', data.source === 'app' ? 'Sent' : 'Billed', data.source === 'app' ? 'Left' : 'Short']}
        rows={(data.items || []).map((item) => [
          item.name,
          `${item.orderedQty}${item.unit ? ` ${item.unit}` : ''}`,
          item.billedQty,
          item.shortageQty > 0.001 ? <b style={{ color: 'var(--bad)' }}>{item.shortageQty}</b> : <span className="text-[var(--text-4)]">—</span>,
        ])}
        empty="No lines recorded against this order."
      />

      {data.inDispatch !== false && (
        <button className="btn-outline text-sm" onClick={() => navigate('/dispatch-shortage')}>Open in Dispatch &amp; Shortage →</button>
      )}
    </div>
  );
}

const DISPATCH_WORD: Record<string, string> = { to_send: 'To send', sent: 'Sent', not_sent: 'Not sent' };

type Way = { city: string; transporterName: string; station: string; vehicleNumber: string; lrNumber: string; nag: string; freightAmount: string; freightPayer: Payer };
const wayOf = (d: BillDetail | null | undefined): Way => ({
  city: d?.city || '', transporterName: d?.transporterName || '', station: d?.station || '', vehicleNumber: d?.vehicleNumber || '', lrNumber: d?.lrNumber || '',
  nag: d?.nag ? String(d.nag) : '', freightAmount: d?.freightAmount != null ? String(d.freightAmount) : '', freightPayer: (d?.freightPayer || '') as Payer,
});

function TallyBillBody({ firm, billKey, onChanged }: { firm: string; billKey: string; onChanged?: () => void }) {
  const { user, permissions } = useAuth();
  const { data, loading, error, reload } = useAsync<BillDetail>(() => dispatchRepo.billDetail(firm, billKey), [firm, billKey]);
  const [reason, setReason] = React.useState('');
  const [note, setNote] = React.useState('');
  const [holdReason, setHoldReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState('');
  const rates = useRates(data?.firm || firm, data?.party || '');
  const [way, setWay] = React.useState<Way>(() => wayOf(null));
  // Transport typed and not saved yet stays when the bill is read again (after Mark sent or Undo).
  const loaded = React.useRef<Way>(wayOf(null));
  React.useEffect(() => { const was = loaded.current; loaded.current = wayOf(data); setWay((cur) => ({ ...wayOf(data), ...changedOnly(cur, was) })); }, [data]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data?.ok) return <p className="text-[var(--text-4)]">{data?.error || 'This bill is no longer in Tally.'}</p>;
  const isOrder = data.kind === 'order';
  const canMark = !isOrder && (user?.role === 'Admin' || !!permissions?.manageDispatch);
  async function mark(sent: boolean) {
    setBusy(true); setMsg('');
    try { await dispatchRepo.markBill(firm, { key: billKey, sent, reasonCode: sent ? undefined : reason, note: note.trim() || undefined, overrideReason: holdReason.trim() || undefined }); reload(); onChanged?.(); setMsg(sent ? 'Marked sent.' : 'Marked not sent.'); }
    catch (cause: any) { setMsg(cause?.message || 'That did not save. Try again.'); }
    finally { setBusy(false); }
  }
  const marked = data.status === 'sent' && !data.assumed;
  const run = async (job: () => Promise<unknown>, done: string) => {
    setBusy(true); setMsg('');
    try { await job(); reload(); onChanged?.(); setMsg(done); }
    catch (cause: any) { setMsg(cause?.message || 'That did not save. Try again.'); }
    finally { setBusy(false); }
  };
  const saveWay = () => run(async () => { await dispatchRepo.markBill(firm, { key: billKey, sent: true, note: note.trim() || undefined, overrideReason: holdReason.trim() || undefined, ...wayChanged }); loaded.current = way; }, marked ? 'Transport saved.' : 'Transport saved and marked sent.');
  const undoMark = () => run(() => dispatchRepo.undoBill(firm, billKey), 'Undone.');
  const setW = (patch: Partial<Way>) => setWay((cur) => withAuto(rates, cur, { ...cur, ...patch }));
  const card = cardOf(rates, way.transporterName, way.station);
  const names = Array.from(new Set(rates.map((r) => r.name)));
  const wayChanged = changedOnly(way, wayOf(data));
  const wayTyped = Object.keys(wayChanged).length > 0 || !!note.trim();
  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Field label={isOrder ? 'Order (optional bill)' : 'Bill number'} value={data.no} />
          <Field label="Type" value={data.type} />
          <Field label="Date" value={data.date ? ymdToShort(data.date) : '—'} />
          <Field label="Party" value={data.party} />
          <Field label="Salesman" value={data.salesman} />
          {data.amount !== null && <Field label="Value" value={<span className="font-semibold">{inrFull(data.amount || 0)}</span>} />}
          {!isOrder && <Field label="Dispatch" value={<>{data.delivered ? 'Delivered' : DISPATCH_WORD[data.status || ''] || '—'}{data.assumed ? <span className="text-[var(--text-4)]"> · nobody marked it</span> : null}</>} />}
          {!isOrder && data.markedBy && <Field label="Marked by" value={data.markedBy} />}
          {!isOrder && (data.vehicleNumber || data.transporterName || data.lrNumber || data.nag) && <Field label="Transport" value={[data.city ? `to ${data.city}` : '', data.transporterName, data.vehicleNumber, data.lrNumber ? `LR ${data.lrNumber}` : '', data.nag ? `${data.nag} nag` : ''].filter(Boolean).join(' · ')} />}
        </div>
        {data.status === 'not_sent' && data.reason && <p className="mt-3 rounded-lg p-2 text-sm" style={{ background: 'color-mix(in srgb, var(--bad) 8%, transparent)', color: 'var(--bad)' }}>Not sent: {data.reason}</p>}
        {isOrder && <p className="mt-3 rounded-lg bg-[var(--surface-2)] p-2 text-sm text-[var(--text-2)]">Still an optional bill in Tally. When it is made a regular bill it goes to the dispatcher.</p>}
      </div>
      <LineTable
        icon={<IconBox width={15} height={15} />}
        title={`Items (${(data.items || []).length})`}
        head={data.amount === null ? ['Item', 'Qty'] : ['Item', 'Qty', 'Amount']}
        rows={(data.items || []).map((item) => [item.name, `${item.qty} ${item.unit || ''}`.trim(), ...(data.amount === null ? [] : [inrFull(item.amount)])])}
        empty="No item lines on this bill."
      />
      {canMark && (
        <div className="card space-y-3 p-4">
          <p className="label">Dispatch</p>
          {data.paymentHold && (
            <div className="rounded-lg p-2 text-sm" style={{ background: 'color-mix(in srgb, var(--bad) 8%, transparent)', color: 'var(--bad)' }}>
              <b>{data.paymentHold.kind === 'shop' ? 'Shop on payment hold' : 'Order on payment hold'}:</b> {data.paymentHold.reason}
              {data.paymentHold.amount ? ` · owed ₹${Math.round(data.paymentHold.amount).toLocaleString('en-IN')}` : ''}. Sending waits until it is released.
              {user?.role === 'Admin' && <input className="input mt-2 block w-full text-sm" value={holdReason} onChange={(event) => setHoldReason(event.target.value)} placeholder="Reason to send it anyway" aria-label="Reason to send it anyway" />}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary text-sm" disabled={busy || data.status === 'sent' && !data.assumed} onClick={() => mark(true)}>Mark sent</button>
            <select className="input text-sm" value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Why it did not go">
              <option value="">Not sent because…</option>
              {[['stock_pending', 'Stock not ready'], ['no_vehicle', 'No vehicle / transport'], ['party_wait', 'Party asked to wait'], ['payment_pending', 'Payment pending'], ['other', 'Other']].map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
            <input className="input text-sm" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note (optional)" />
            <button className="btn-outline text-sm" disabled={busy || !reason || (reason === 'other' && !note.trim())} onClick={() => mark(false)}>Mark not sent</button>
            {data.canUndo && <button className="btn-outline text-sm" disabled={busy} onClick={(e) => { if (e.detail <= 1) void undoMark(); }}>Undo last mark</button>}
          </div>
          <p className="label pt-1">Transport</p>
          <CityField pc value={{ city: way.city }} set={(v) => setWay((cur) => ({ ...cur, city: v.city || '' }))} firm={data.firm || firm} party={data.party || ''} />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">Transporter or driver<input className="input mt-1 block w-full" list="bill-rate-names" value={way.transporterName} onChange={(e) => setW({ transporterName: e.target.value })} />
              <datalist id="bill-rate-names">{names.map((n) => <option key={n} value={n} />)}</datalist></label>
            <label className="text-xs">Station<input className="input mt-1 block w-full" value={way.station} onChange={(e) => setW({ station: e.target.value })} /></label>
            <label className="text-xs">Vehicle no.<input className="input mt-1 block w-full" value={way.vehicleNumber} onChange={(e) => setW({ vehicleNumber: e.target.value.toUpperCase() })} /></label>
            <label className="text-xs">LR number<input className="input mt-1 block w-full" value={way.lrNumber} onChange={(e) => setW({ lrNumber: e.target.value })} /></label>
            <label className="text-xs">Nag (packages)<input inputMode="numeric" className="input mt-1 block w-full" value={way.nag} onChange={(e) => setW({ nag: e.target.value.replace(/[^0-9]/g, '') })} /></label>
            <label className="text-xs">Freight ₹{card ? <span className="text-[var(--text-4)]"> (card: ₹{card.perNag}/nag{card.bilty ? ` + ₹${card.bilty} bilty` : ''})</span> : null}
              <input inputMode="decimal" className="input mt-1 block w-full" value={way.freightAmount} onChange={(e) => setW({ freightAmount: e.target.value.replace(/[^0-9.]/g, '') })} /></label>
            <label className="text-xs">Who pays freight<select className="input mt-1 block w-full" value={way.freightPayer} onChange={(e) => setW({ freightPayer: e.target.value as Payer })}>
              <option value="">—</option>{PAYER_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
          </div>
          <button className="btn-primary text-sm" disabled={busy || !wayTyped} onClick={() => void saveWay()}>{busy ? 'Saving…' : marked ? 'Save transport' : 'Save transport and mark sent'}</button>
          {msg && <p role="status" className="text-sm text-[var(--text-3)]">{msg}</p>}
        </div>
      )}
    </div>
  );
}

function LineTable({ icon, title, head, rows, empty }: {
  icon: React.ReactNode; title: string; head: string[]; rows: React.ReactNode[][]; empty: string;
}) {
  return (
    <div>
      <p className="label mb-2 flex items-center gap-1.5">{icon} {title}</p>
      {rows.length === 0 ? (
        <p className="rounded-[var(--r-md)] border border-dashed p-4 text-center text-sm text-[var(--text-4)]" style={{ borderColor: 'var(--border-soft)' }}>{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-[var(--r-md)] border" style={{ borderColor: 'var(--border-soft)' }}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ color: 'var(--text-4)' }}>
                {head.map((cell, index) => (
                  <th key={cell} className={`px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.05em] ${index === 0 ? 'text-left' : 'text-right'}`}>{cell}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t" style={{ borderColor: 'var(--border-soft)' }}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className={`px-3 py-2 ${cellIndex === 0 ? 'font-medium' : 'text-right tabular-nums'}`}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><p className="label">{label}</p><p className="font-medium text-[var(--text)]">{value || '—'}</p></div>;
}
