import React, { useState } from 'react';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import type { OutstandingRiskRow } from '../../types/creditControl';
import { checkPromise, promiseMinDate } from '../../utils/promiseCheck';

const rupeesIn = (n: number | null | undefined) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;


export type HoldCreated = { id?: number; salesmanNotified?: boolean; salesmanMissing?: string | null; alreadyActive?: boolean; salesmanTold?: string | null; retailer?: string };

export function holdSavedText(r?: HoldCreated): string {
  const head = `${r?.alreadyActive ? 'Hold kept' : 'Hold placed'}${r?.retailer ? ` on ${r.retailer}` : ''}.`;
  if (r?.salesmanNotified) return `${head} ${r.salesmanTold ? `${r.salesmanTold} has` : 'The salesman has'} a note on the bell.`;
  if (r?.salesmanMissing) return `${head} Salesman not told: ${r.salesmanMissing}.`;
  return head;
}

const box = 'w-[min(24rem,calc(100vw-2rem))] rounded-xl bg-[var(--surface)] p-4 shadow-xl';

export function CreatePromiseModal({ row, onClose, onCreated }: { row: OutstandingRiskRow; onClose: () => void; onCreated: (message?: string) => void }) {
  const [amount, setAmount] = useState(String(Math.max(0, Math.min(row.outstanding, row.overdue || row.outstanding))));
  const [date, setDate] = useState(promiseMinDate());
  const [note, setNote] = useState('');
  const [overReason, setOverReason] = useState('');
  const [askOver, setAskOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    const c = checkPromise({ date, amount, balance: row.outstanding, overReason });
    if (c.over) setAskOver(true);
    if (c.error) { setError(c.error); return; }
    setSaving(true); setError('');
    try {
      const r = await creditControlRepo.createPromise({ firm: row.firm, retailerLedgerName: row.retailer, salesman: row.salesman, outstandingAmount: row.outstanding, overdueAmount: row.overdue, promiseAmount: Number(amount), promiseDate: date, promiseNote: note, confirmOver: c.over === true || askOver, overReason });
      if (r && r.ok === false) { if (r.needsConfirm) setAskOver(true); setError(r.error || 'Could not save the promise.'); return; }
      onCreated(r?.message); onClose();
    } catch (e: any) { setError(e?.message || 'Could not save the promise.'); } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className={box} onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-sm font-semibold">Collection Promise — {row.retailer}</h3>
        <div className="space-y-2">
          <p className="text-xs text-[var(--text-3)]">The shop owes {rupeesIn(row.outstanding)}{row.overdue ? `, ${rupeesIn(row.overdue)} of it past due` : ''}.</p>
          <label className="block text-xs">Promise Amount<input type="number" min={1} className="input mt-1 block w-full" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="block text-xs">Promise Date<input type="date" min={promiseMinDate()} className="input mt-1 block w-full" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          {askOver && <label className="block text-xs text-[var(--warn,#b45309)]">Why is the promise more than the balance?<input className="input mt-1 block w-full" value={overReason} onChange={(e) => setOverReason(e.target.value)} placeholder="For example: also pays the new bill" /></label>}
          <label className="block text-xs">Note<textarea className="input mt-1 block w-full" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        {error && <p className="mt-2 text-xs text-[var(--bad)]">{error}</p>}
        <div className="mt-3 flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onClose}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={submit}>{saving ? 'Saving…' : 'Create promise'}</button></div>
      </div>
    </div>
  );
}

export function CreateHoldModal({ row, onClose, onCreated, notifyDefault = false, defaultOrderRef = '' }: {
  row: OutstandingRiskRow; onClose: () => void; onCreated: (r?: HoldCreated) => void; notifyDefault?: boolean; defaultOrderRef?: string;
}) {
  const [reason, setReason] = useState('High outstanding');
  const [orderRef, setOrderRef] = useState(defaultOrderRef);
  const [notify, setNotify] = useState(notifyDefault);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setSaving(true); setError('');
    try {
      const r: any = await creditControlRepo.createHold({ firm: row.firm, retailerLedgerName: row.retailer, salesman: row.salesman, orderRef, holdReason: reason, shopReads: true, outstandingAmount: row.outstanding, notifySalesman: notify });
      if (r && r.ok === false) { setError(r.error || 'Could not save the hold.'); return; }
      onCreated({ id: Number(r?.id) || undefined, salesmanNotified: !!r?.salesmanNotified, salesmanMissing: r?.salesmanMissing ?? null, alreadyActive: !!r?.alreadyActive, salesmanTold: r?.salesmanTold ?? null, retailer: row.retailer }); onClose();
    } catch (e: any) { setError(e?.message || 'Could not save the hold.'); } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className={box} onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-sm font-semibold">Payment Hold — {row.retailer}</h3>
        <div className="space-y-2">
          <label className="block text-xs">Order # (optional)<input className="input mt-1 block w-full" value={orderRef} onChange={(e) => setOrderRef(e.target.value)} /></label>
          <label className="block text-xs">Why? The salesman and the shop see this.<input className="input mt-1 block w-full" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>Tell the salesman{row.salesman ? ` (${row.salesman})` : ''} in this app<span className="block text-[11px] text-[var(--text-4)]">A note on their bell. No WhatsApp or SMS is sent.</span></span>
          </label>
        </div>
        {error && <p className="mt-2 text-xs text-[var(--bad)]">{error}</p>}
        <div className="mt-3 flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onClose}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={submit}>{saving ? 'Saving…' : 'Create hold'}</button></div>
      </div>
    </div>
  );
}
