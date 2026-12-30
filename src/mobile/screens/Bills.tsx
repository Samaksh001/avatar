import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { orderService } from '../../services';
import { billsFor, changedOnly, dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import type { BillLine, BillRow, BillsResponse, TallyOrdersResponse, WaitingOrderRow } from '../../types/dispatchShortage';
import { MCard, ListRow, BottomSheet, BigButton, Field, MInput, Skeleton, EmptyState, StatusText, InlineError, FilterChips, Notice, type Tone } from '../ui';
import { inr, ymdToDisplay } from '../../utils/format';
import { useRegisterRefresh } from '../usePullToRefresh';
import { bySerial } from './billSerial';
import { hapticConfirm } from '../haptics';
import { CityField, FreightFields, TransporterField, useRates } from './transportFields';

type Tab = 'to_send' | 'not_sent' | 'sent' | 'coming';
const TABS: Tab[] = ['to_send', 'not_sent', 'sent', 'coming'];
const REASONS = [
  { code: 'stock_pending', label: 'Stock not ready' },
  { code: 'no_vehicle', label: 'No vehicle / transport' },
  { code: 'party_wait', label: 'Party asked to wait' },
  { code: 'payment_pending', label: 'Payment pending' },
  { code: 'other', label: 'Other' },
];
const lastOf = <T,>(rows: T[], n = 200) => (rows.length > n ? rows.slice(rows.length - n) : rows);
const plural = (n: number, word: string) => `${n.toLocaleString('en-IN')} ${word}${n === 1 ? '' : 's'}`;

function statusLine(row: BillRow): { text: string; tone: Tone } {
  if (row.status === 'to_send') return row.packed ? { text: 'Packed', tone: 'blue' } : { text: 'To pack', tone: 'amber' };
  if (row.status === 'not_sent') return { text: 'Not sent', tone: 'red' };
  return row.assumed ? { text: 'Sent · not marked', tone: 'ink' } : { text: 'Sent', tone: 'green' };
}

export default function Bills() {
  const { user } = useAuth();
  if (user?.role === 'Dispatcher') return <DispatcherBills />;
  return <FullBills />;
}

function DispatcherBills() {
  const { firm, companies } = useApp();
  const [params, setParams] = useSearchParams();
  const asked = params.get('q') || '';
  const [q, setQ] = useState(asked);
  useEffect(() => { setQ(asked); }, [asked]);
  const [open, setOpen] = useState<BillRow | null>(null);
  const firms = useMemo(() => (firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [String(firm)]), [firm, companies]);
  const bills = useAsync(() => billsFor(firms), [firms.join('|')]);
  useRegisterRefresh(() => bills.reload());
  const all = bills.data?.rows || [];
  const todo = bySerial(all.filter((r) => r.status !== 'sent'));
  const done = bySerial(all.filter((r) => r.status === 'sent'));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (parts: unknown[]) => { const t = parts.join(' ').toLowerCase(); return words.every((w) => t.includes(w)); };
  const found = (list: BillRow[]) => list.filter((r) => !words.length || hit([r.party, r.no, r.salesman, r.vehicleNumber, r.transporterName, r.lrNumber, r.station, r.city]));
  const todoHits = found(todo); const doneHits = found(done);
  // Coming from a search with nothing to send, open the sent bills instead of an empty list.
  const tab: 'to_send' | 'sent' = params.get('tab') === 'sent' || (!params.get('tab') && !!words.length && !todoHits.length && !!doneHits.length) ? 'sent' : 'to_send';
  const rows = tab === 'sent' ? doneHits : todoHits;
  const keyFor = (name: string) => (firm === '__combined__' ? companies.find((co) => co.name === name || co.key === name)?.key || name : String(firm));
  const choose = (next: 'to_send' | 'sent') => { const p = new URLSearchParams(params); p.set('tab', next); setParams(p, { replace: true }); };

  return (
    <div className="space-y-3">
      <FilterChips<'to_send' | 'sent'> value={tab} onChange={choose} options={[
        { key: 'to_send', label: `To send${bills.data ? ` · ${todoHits.length}` : ''}` },
        { key: 'sent', label: `Sent${bills.data ? ` · ${doneHits.length}` : ''}` },
      ]} />
      <MInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search shop, bill no., vehicle, LR…" aria-label="Search bills" />
      {!bills.loading && !bills.error && (
        <div className="px-1 text-[13px] leading-snug text-[var(--text-3)]">
          {tab === 'to_send' ? 'Bills of the last 3 days. Tap a bill: Packed, then Sent. Older bills count as sent.' : 'Sent bills. Tap one to add the vehicle or LR.'}
        </div>
      )}
      {bills.loading ? <Skeleton rows={6} /> : bills.error ? <InlineError error={bills.error} onRetry={bills.reload} /> : rows.length === 0 ? (
        <EmptyState title={words.length ? `No bill ${tab === 'to_send' ? 'to send' : 'sent'} matches "${q.trim()}"` : tab === 'to_send' ? 'Nothing to send' : 'No bills sent yet'} sub={!words.length && tab === 'to_send' ? 'Bills show here as soon as they are made in Tally.' : undefined} />
      ) : (
        <MCard>
          {lastOf(rows).map((r) => {
            const s = statusLine(r);
            return (
              <ListRow key={`${r.firm}-${r.key}`} title={r.party}
                subtitle={`${r.no} · ${ymdToDisplay(r.date)} · ${plural(r.itemCount, 'item')}${r.status === 'not_sent' && r.reason ? ` · ${r.reason}` : ''}${r.paymentHold ? ' · payment hold' : ''}`}
                right={<StatusText tone={s.tone}>{r.status === 'sent' ? 'Sent' : s.text}</StatusText>}
                rightSub={r.status === 'sent' ? (r.vehicleNumber || (r.assumed ? '' : 'no vehicle yet')) : undefined}
                note={r.narration} onClick={() => setOpen(r)} />
            );
          })}
        </MCard>
      )}
      <SimpleBillSheet key={open?.key || 'none'} bill={open} firmKey={keyFor(open?.firm || '')} onClose={() => setOpen(null)}
        onChanged={() => { setOpen(null); bills.reload(); }} />
    </div>
  );
}

type Vehicle = { vehicleNumber: string; transporterName: string; station: string; city: string; lrNumber: string; nag: string; freightAmount: string; freightPayer: '' | 'we' | 'party' | 'own' };
const vehicleOf = (bill: BillRow | null | undefined): Vehicle => ({
  vehicleNumber: bill?.vehicleNumber || '', transporterName: bill?.transporterName || '', station: bill?.station || '', city: bill?.city || '', lrNumber: bill?.lrNumber || '',
  nag: bill?.nag ? String(bill.nag) : '', freightAmount: bill?.freightAmount != null ? String(bill.freightAmount) : '', freightPayer: (bill?.freightPayer || '') as Vehicle['freightPayer'],
});
function HoldNotice({ bill }: { bill: BillRow }) {
  if (!bill.paymentHold) return null;
  const h = bill.paymentHold;
  return <Notice tone="red"><b>{h.kind === 'shop' ? 'Shop on payment hold' : 'Order on payment hold'}:</b> {h.reason}{h.amount ? ` · owed ₹${Math.round(h.amount).toLocaleString('en-IN')}` : ''}. Sending waits until it is released.</Notice>;
}
const freightText = (b: BillRow) => (b.freightPayer === 'own' ? 'own vehicle' : b.freightAmount != null ? `freight ₹${Math.round(b.freightAmount).toLocaleString('en-IN')}${b.freightPayer === 'party' ? ' (to pay)' : ''}` : b.freightPayer === 'party' ? 'to pay' : '');
/** Did the user type vehicle details? The city is filled in by itself, so it does not count. */
const vehicleTyped = (changed: Partial<Vehicle>) => Object.keys(changed).some((k) => k !== 'city');
const NotSaved = () => <Notice tone="amber">The vehicle details you typed are not saved yet. Open them again and press Save.</Notice>;

function SimpleBillSheet({ bill, firmKey, onClose, onChanged }: { bill: BillRow | null; firmKey: string; onClose: () => void; onChanged: () => void }) {
  const [step, setStep] = useState<'main' | 'vehicle' | 'reason'>('main');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [vehicle, setVehicle] = useState(() => vehicleOf(bill));
  const rates = useRates(bill?.firm || firmKey, bill?.party || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const key = bill?.key || '';
  const needLines = !!bill && !(bill.items && bill.items.length);
  const detail = useAsync(() => (needLines ? dispatchRepo.billDetail(firmKey, key) : Promise.resolve(null)), [needLines, firmKey, key]);
  if (!bill) return null;
  const items: BillLine[] = bill.items && bill.items.length ? bill.items : (detail.data?.items || []);
  const sent = bill.status === 'sent';
  const packed = sent || !!bill.packed;
  const hasTransport = !!(bill.city || bill.vehicleNumber || bill.transporterName || bill.lrNumber || bill.nag || bill.freightPayer);

  async function save(mark: { sent: boolean; packed?: boolean; reasonCode?: string; note?: string } & Partial<Vehicle>) {
    hapticConfirm();
    setBusy(true); setMsg('');
    try { await dispatchRepo.markBill(firmKey, { key, ...mark }); onChanged(); }
    catch (cause: any) { setMsg(cause?.message || 'That did not save. Try again.'); }
    finally { setBusy(false); }
  }
  async function undo() {
    hapticConfirm();
    setBusy(true); setMsg('');
    try { await dispatchRepo.undoBill(firmKey, key); onChanged(); }
    catch (cause: any) { setMsg(cause?.message || 'That did not undo. Try again.'); }
    finally { setBusy(false); }
  }
  const changed = changedOnly(vehicle, vehicleOf(bill));
  const typed = vehicleTyped(changed);
  const Done = ({ text }: { text: string }) => (
    <div className="flex min-h-12 items-center gap-2 rounded-[var(--r-md)] border border-[var(--ok-line)] bg-[var(--ok-bg)] px-4 text-[15px] font-semibold text-[var(--ok)]">✓ {text}</div>
  );

  return (
    <BottomSheet open onClose={onClose} title={bill.party}>
      <div className="space-y-4">
        <div className="text-[13.5px] text-[var(--text-3)]">{bill.no} · {ymdToDisplay(bill.date)} · {plural(bill.itemCount || items.length, 'item')}</div>
        {bill.status === 'not_sent' && <Notice tone="red">Not sent{bill.reason ? `: ${bill.reason}` : ''}. It stays here until you mark it sent.</Notice>}
        <HoldNotice bill={bill} />

        {step === 'main' && (detail.loading && needLines ? <Skeleton rows={3} /> : <Lines items={items} />)}

        {step === 'main' && (
          <div className="space-y-2.5">
            {typed && <NotSaved />}
            {packed ? <Done text="Packed" /> : <BigButton onClick={() => save({ sent: false, packed: true })} disabled={busy}>{busy ? 'Saving…' : '1 · Packed'}</BigButton>}
            {sent ? <Done text={bill.assumed ? 'Sent (not marked)' : 'Sent'} /> : <BigButton onClick={() => save({ sent: true })} disabled={busy}>{busy ? 'Saving…' : '2 · Sent'}</BigButton>}
            {hasTransport
              ? <button onClick={() => setStep('vehicle')} className="w-full text-left"><Done text={[bill.city ? `→ ${bill.city}` : '', bill.vehicleNumber, bill.transporterName, bill.lrNumber ? `LR ${bill.lrNumber}` : '', bill.nag ? `${bill.nag} nag` : '', freightText(bill)].filter(Boolean).join(' · ')} /></button>
              : <BigButton tone={sent ? undefined : 'ghost'} onClick={() => setStep('vehicle')} disabled={busy}>3 · Vehicle / LR</BigButton>}
            {!sent && <button onClick={() => { setNote(''); setStep('reason'); }} disabled={busy} className="w-full py-2 text-center text-[13.5px] font-medium text-[var(--bad)]">{bill.status === 'not_sent' ? 'Change why it did not go' : 'Not going today?'}</button>}
            {bill.canUndo && <BigButton tone="ghost" onClick={() => void undo()} disabled={busy}>Undo last mark</BigButton>}
          </div>
        )}

        {step === 'vehicle' && (
          <div className="space-y-3">
            <Field label="Vehicle number"><MInput value={vehicle.vehicleNumber} onChange={(e) => setVehicle({ ...vehicle, vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. MH12 AB 1234" autoCapitalize="characters" /></Field>
            <CityField value={vehicle} set={setVehicle} firm={firmKey} party={bill?.party || ''} />
            <TransporterField value={vehicle} set={setVehicle} rates={rates} party={bill?.party || ''} />
            <Field label="LR / bilty number"><MInput value={vehicle.lrNumber} onChange={(e) => setVehicle({ ...vehicle, lrNumber: e.target.value })} /></Field>
            <FreightFields vehicle={vehicle} setVehicle={setVehicle} rates={rates} />
            <BigButton onClick={() => save({ sent: true, ...changed })} disabled={busy || !Object.keys(changed).length}>{busy ? 'Saving…' : sent ? 'Save' : 'Save and mark sent'}</BigButton>
            <BigButton tone="ghost" onClick={() => setStep('main')} disabled={busy}>Back</BigButton>
          </div>
        )}

        {step === 'reason' && (
          <div className="space-y-3">
            <div className="text-[13px] font-medium text-[var(--text-2)]">Why isn't it going?</div>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button key={r.code} onClick={() => setReason(r.code)} aria-pressed={reason === r.code}
                  className={`min-h-11 rounded-full border px-3.5 text-[13.5px] font-medium ${reason === r.code ? 'border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>{r.label}</button>
              ))}
            </div>
            <Field label={reason === 'other' ? 'What held it back?' : 'Note (optional)'}><MInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 4 boxes short" /></Field>
            <BigButton tone="danger" onClick={() => save({ sent: false, reasonCode: reason, note: note.trim() || undefined })} disabled={busy || !reason || (reason === 'other' && !note.trim())}>{busy ? 'Saving…' : 'Mark not sent'}</BigButton>
            <BigButton tone="ghost" onClick={() => setStep('main')} disabled={busy}>Back</BigButton>
          </div>
        )}
        {msg && <div role="status" className="text-center text-[13px] text-[var(--bad)]">{msg}</div>}
      </div>
    </BottomSheet>
  );
}

function FullBills() {
  const { firm, companies } = useApp();
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab') as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) ? asked : 'to_send';
  const [open, setOpen] = useState<{ bill?: BillRow; order?: WaitingOrderRow } | null>(null);
  const firms = useMemo(() => (firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [String(firm)]), [firm, companies]);
  const bills = useAsync(() => billsFor(firms), [firms.join('|')]);
  const coming = useAsync<TallyOrdersResponse | null>(() => orderService.salesOrders(firm, null, '').catch(() => null), [firm]);
  useRegisterRefresh(() => { bills.reload(); coming.reload(); });

  const c = bills.data?.counts;
  const today = bills.data?.today || '';
  const comingRows = bySerial(coming.data?.rows || []);
  const rows = bySerial((bills.data?.rows || []).filter((r) => r.status === tab));
  const keyFor = (name: string) => (firm === '__combined__' ? companies.find((co) => co.name === name || co.key === name)?.key || name : String(firm));
  const choose = (next: Tab) => { const p = new URLSearchParams(params); p.set('tab', next); setParams(p, { replace: true }); };

  const summary = tab === 'to_send'
    ? (c ? `${plural(c.toSend, 'bill')} to send · ${inr(c.toSendValue)}. Anything you don't mark counts as sent after today.` : '')
    : tab === 'not_sent' ? (c ? `${plural(c.notSent, 'bill')} held back · ${inr(c.notSentValue)}. They stay here until you mark them sent.` : '')
    : tab === 'sent' ? (c ? `${plural(c.sent, 'bill')} sent in the last 10 days · ${c.sentAssumed} of them never marked.` : '')
    : `${plural(comingRows.length, 'order')} still optional in Tally (last 10 days and dated ahead). Each moves to To send once billed.`;

  return (
    <div className="space-y-3">
      <FilterChips<Tab> value={tab} onChange={choose} options={[
        { key: 'to_send', label: `To send${c ? ` · ${c.toSend}` : ''}` },
        { key: 'not_sent', label: `Not sent${c ? ` · ${c.notSent}` : ''}` },
        { key: 'sent', label: `Sent${c ? ` · ${c.sent}` : ''}` },
        { key: 'coming', label: `Waiting${coming.data ? ` · ${comingRows.length}` : ''}` },
      ]} />
      {!bills.loading && !bills.error && <div className="px-1 text-[13px] leading-snug text-[var(--text-3)]">{summary}</div>}

      {tab === 'coming' ? (
        coming.loading ? <Skeleton rows={6} /> : !coming.data ? <Notice tone="ink">The orders waiting in Tally could not be loaded. Pull down to try again.</Notice>
          : comingRows.length === 0 ? <EmptyState title="No orders waiting in Tally" sub="Optional bills of the last 10 days and the days ahead show here." />
          : (
            <MCard>
              {lastOf(comingRows, 150).map((o) => (
                <ListRow key={`${o.firm}-${o.key}`} title={o.party} subtitle={`${o.no} · ${ymdToDisplay(o.date)} · ${plural(o.itemCount, 'item')}`}
                  right={inr(o.amount)} rightSub={<StatusText tone={o.date > today ? 'blue' : o.date === today ? 'amber' : 'ink'}>{o.date > today ? 'Ahead' : o.date === today ? 'Today' : 'Waiting'}</StatusText>} onClick={() => setOpen({ order: o })} />
              ))}
            </MCard>
          )
      ) : bills.loading ? <Skeleton rows={6} /> : bills.error ? <InlineError error={bills.error} onRetry={bills.reload} /> : rows.length === 0 ? (
        <EmptyState title={tab === 'to_send' ? 'Nothing to send today' : tab === 'not_sent' ? 'Nothing held back' : 'No bills in the last 10 days'}
          sub={tab === 'to_send' ? 'Bills appear here as soon as they are made regular in Tally.' : undefined} />
      ) : (
        <>
          <MCard>
            {lastOf(rows).map((r) => {
              const s = statusLine(r);
              return (
                <ListRow key={`${r.firm}-${r.key}`} title={r.party}
                  subtitle={<span>{r.no} · {ymdToDisplay(r.date)} · {plural(r.itemCount, 'item')}{r.status === 'not_sent' && r.reason ? ` · ${r.reason}` : ''}{r.paymentHold ? <b className="text-[var(--bad)]"> · payment hold</b> : null}</span>}
                  right={inr(r.amount)} rightSub={<StatusText tone={s.tone}>{s.text}</StatusText>} note={r.narration} onClick={() => setOpen({ bill: r })} />
              );
            })}
          </MCard>
          {rows.length > 200 && <div className="pb-2 text-center text-[12px] text-[var(--text-4)]">Showing the newest 200 of {rows.length}</div>}
        </>
      )}

      <BillSheet key={open?.bill?.key || open?.order?.key || 'none'} bill={open?.bill || null} order={open?.order || null}
        firmKey={keyFor(open?.bill?.firm || open?.order?.firm || '')} onClose={() => setOpen(null)}
        onChanged={() => { setOpen(null); bills.reload(); }} />
    </div>
  );
}

function Lines({ items }: { items: BillLine[] }) {
  if (!items.length) return <div className="text-[13px] text-[var(--text-4)]">No item lines on this bill.</div>;
  return (
    <div className="max-h-[38vh] overflow-y-auto rounded-[var(--r-md)] border border-[var(--border-soft)]">
      {items.map((it, i) => (
        <div key={`${it.name}-${i}`} className="flex items-baseline justify-between gap-3 border-b border-[var(--border-soft)] px-3 py-2 last:border-0">
          <span className="min-w-0 flex-1 text-[13.5px] text-[var(--text)]">{it.name}</span>
          <span className="shrink-0 text-[13.5px] font-semibold tabular-nums text-[var(--text)]">{it.qty.toLocaleString('en-IN')}{it.unit ? ` ${it.unit}` : ''}</span>
        </div>
      ))}
    </div>
  );
}

function BillSheet({ bill, order, firmKey, onClose, onChanged }: { bill: BillRow | null; order: WaitingOrderRow | null; firmKey: string; onClose: () => void; onChanged: () => void }) {
  const { user, permissions } = useAuth();
  const [step, setStep] = useState<'main' | 'vehicle' | 'reason'>('main');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [vehicle, setVehicle] = useState(() => vehicleOf(bill));
  const [holdReason, setHoldReason] = useState('');
  const rates = useRates(bill?.firm || order?.firm || firmKey, bill?.party || order?.party || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const row = bill || order;
  const key = row?.key || '';
  const needLines = !!row && !(bill?.items && bill.items.length);
  const detail = useAsync(() => (needLines ? dispatchRepo.billDetail(firmKey, key) : Promise.resolve(null)), [needLines, firmKey, key]);
  if (!row) return null;
  const items: BillLine[] = bill?.items && bill.items.length ? bill.items : (detail.data?.items || []);
  const canManage = !!bill && (user?.role === 'Admin' || !!permissions?.manageDispatch);

  const changed = changedOnly(vehicle, vehicleOf(bill));
  const typed = vehicleTyped(changed);
  async function mark(sent: boolean, withVehicle = false) {
    hapticConfirm();
    setBusy(true); setMsg('');
    try {
      await dispatchRepo.markBill(firmKey, sent
        ? { key, sent: true, overrideReason: holdReason.trim() || undefined, ...(withVehicle ? changed : {}) }
        : { key, sent: false, reasonCode: reason, note: note.trim() || undefined });
      onChanged();
    } catch (cause: any) { setMsg(cause?.message || 'That did not save. Try again.'); }
    finally { setBusy(false); }
  }
  async function undo() {
    hapticConfirm();
    setBusy(true); setMsg('');
    try { await dispatchRepo.undoBill(firmKey, key); onChanged(); }
    catch (cause: any) { setMsg(cause?.message || 'That did not undo. Try again.'); }
    finally { setBusy(false); }
  }

  return (
    <BottomSheet open={!!row} onClose={onClose} title={row.party}>
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-2 text-[13.5px]">
          <span className="text-[var(--text-3)]">{row.type} {row.no} · {ymdToDisplay(row.date)}</span>
          <span className="font-[family-name:var(--f-display)] text-[17px] font-semibold tabular-nums text-[var(--text)]">{inr(row.amount)}</span>
        </div>
        {row.salesman && <div className="-mt-2 text-[13px] text-[var(--text-3)]">Salesman: {row.salesman}</div>}

        {order && <Notice tone="blue">Still an optional bill in Tally. Once it is made a regular bill it shows under To send.</Notice>}
        {bill && <HoldNotice bill={bill} />}
        {bill?.paymentHold && user?.role === 'Admin' && step !== 'reason' && <Field label="Reason to send it anyway"><MInput value={holdReason} onChange={(e) => setHoldReason(e.target.value)} /></Field>}
        {bill?.status === 'not_sent' && <Notice tone="red">Not sent{bill.reason ? `: ${bill.reason}` : ''}{bill.markedBy ? ` (${bill.markedBy})` : ''}. It stays on your list until you mark it sent.</Notice>}
        {bill?.status === 'sent' && bill.assumed && <Notice tone="ink">Nobody marked this bill, so it counts as sent. If it did not go, say so below.</Notice>}
        {bill?.status === 'sent' && !bill.assumed && (
          <Notice tone="green">Marked sent{bill.markedBy ? ` by ${bill.markedBy}` : ''}{bill.city || bill.vehicleNumber || bill.nag || bill.freightPayer ? ` · ${[bill.city ? `→ ${bill.city}` : '', bill.vehicleNumber, bill.transporterName, bill.lrNumber ? `LR ${bill.lrNumber}` : '', bill.nag ? `${bill.nag} nag` : '', freightText(bill)].filter(Boolean).join(' · ')}` : ''}.</Notice>
        )}

        {step === 'main' && (detail.loading && needLines ? <Skeleton rows={3} /> : <Lines items={items} />)}

        {canManage && step === 'vehicle' && (
          <div className="space-y-3">
            <Field label="Vehicle number"><MInput value={vehicle.vehicleNumber} onChange={(e) => setVehicle({ ...vehicle, vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. MH12 AB 1234" autoCapitalize="characters" /></Field>
            <CityField value={vehicle} set={setVehicle} firm={firmKey} party={bill?.party || ''} />
            <TransporterField value={vehicle} set={setVehicle} rates={rates} party={bill?.party || ''} />
            <Field label="LR / bilty number"><MInput value={vehicle.lrNumber} onChange={(e) => setVehicle({ ...vehicle, lrNumber: e.target.value })} /></Field>
            <FreightFields vehicle={vehicle} setVehicle={setVehicle} rates={rates} />
            <BigButton onClick={() => mark(true, true)} disabled={busy || !Object.keys(changed).length}>{busy ? 'Saving…' : bill?.status === 'sent' && !bill.assumed ? 'Save' : 'Save and mark sent'}</BigButton>
            <BigButton tone="ghost" onClick={() => setStep('main')} disabled={busy}>Back</BigButton>
          </div>
        )}

        {canManage && step === 'reason' && (
          <div className="space-y-3">
            <div className="text-[13px] font-medium text-[var(--text-2)]">Why didn't it go?</div>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button key={r.code} onClick={() => setReason(r.code)} aria-pressed={reason === r.code}
                  className={`min-h-11 rounded-full border px-3.5 text-[13.5px] font-medium ${reason === r.code ? 'border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>{r.label}</button>
              ))}
            </div>
            <Field label={reason === 'other' ? 'What held it back?' : 'Note (optional)'}><MInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 4 boxes of panel light short" /></Field>
            <BigButton tone="danger" onClick={() => mark(false)} disabled={busy || !reason || (reason === 'other' && !note.trim())}>{busy ? 'Saving…' : 'Mark not sent'}</BigButton>
            <BigButton tone="ghost" onClick={() => setStep('main')} disabled={busy}>Back</BigButton>
          </div>
        )}

        {canManage && step === 'main' && bill && (
          <div className="space-y-2.5">
            {typed && <NotSaved />}
            {bill.status === 'to_send' && <BigButton onClick={() => mark(true)} disabled={busy}>{busy ? 'Saving…' : 'Sent'}</BigButton>}
            {bill.status === 'not_sent' && <BigButton onClick={() => mark(true)} disabled={busy}>{busy ? 'Saving…' : 'Sent now'}</BigButton>}
            { }
            <BigButton tone="ghost" onClick={() => setStep('vehicle')} disabled={busy}>
              {bill.status === 'sent' && !bill.assumed ? (bill.vehicleNumber || bill.lrNumber || bill.nag || bill.freightPayer ? 'Change vehicle, nag or freight' : 'Add vehicle, nag, freight') : 'Sent, add vehicle number'}
            </BigButton>
            <BigButton tone="ghost" onClick={() => { setNote(''); setStep('reason'); }} disabled={busy}>
              {bill.status === 'not_sent' ? 'Change the reason' : bill.status === 'sent' ? 'It did not go' : 'Not sent'}
            </BigButton>
            {bill.canUndo && <BigButton tone="ghost" onClick={() => void undo()} disabled={busy}>Undo last mark</BigButton>}
          </div>
        )}
        {!canManage && bill && <Notice tone="ink">Only the dispatch team marks bills sent or not sent.</Notice>}
        {msg && <div role="status" className="text-center text-[13px] text-[var(--bad)]">{msg}</div>}
      </div>
    </BottomSheet>
  );
}
