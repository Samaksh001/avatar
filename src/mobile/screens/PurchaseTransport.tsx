import React, { useMemo, useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { useApp } from '../../app/store';
import { firmTag } from '../../app/company';
import { dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import { MCard, ListRow, BottomSheet, BigButton, Field, MInput, Skeleton, EmptyState, StatusText, InlineError, FilterChips } from '../ui';
import { ymdToDisplay } from '../../utils/format';
import { useRegisterRefresh } from '../usePullToRefresh';
import { hapticConfirm } from '../haptics';
import { PURCHASE_STATUS, changeFill, fillBody, fillKey, sameBiltyBills, startFill, type PurchaseFill, type PurchaseHints } from '../../app/purchaseFreight';

type PRow = {
  company?: string; ref?: string; receivedDate?: string; purNo?: string; sharedWith?: string;
  firm: string; key: string; no: string; date: string; party: string; goodsQty?: number; status: 'pending' | 'done';
  transporter?: string; station?: string; lr?: string; vehicle?: string; nag?: number | null; freight?: number | null; payer?: string; payerLabel?: string; source?: string; note?: string; at?: string;
};
const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

/** Transport saved, but no freight and no paid status yet. */
const half = (r: PRow) => r.status === 'pending' && !!(r.transporter || r.nag || r.lr || r.vehicle);

export default function PurchaseTransport() {
  const { firm, companies } = useApp();
  const manyFirms = companies.filter((c) => c.key !== '__combined__').length > 1;
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [open, setOpen] = useState<PRow | null>(null);
  const [back, setBack] = useState<'30' | '90' | 'fy'>('30');
  const range = useMemo(() => {
    const t = new Date();
    const today = ymd(t);
    if (back === 'fy') { const y = Number(today.slice(0, 4)) - (Number(today.slice(4, 6)) < 4 ? 1 : 0); return { from: `${y}0401`, to: today }; }
    return { from: ymd(new Date(t.getTime() - Number(back) * 864e5)), to: today };
  }, [back]);
  const bills = useAsync(() => dispatchRepo.purchaseBills(range.from, range.to), [range.from]);
  useRegisterRefresh(() => bills.reload());
  const all: PRow[] = (bills.data?.rows || []).filter((r: PRow) => firm === '__combined__' || firmTag(r.firm) === firmTag(String(firm)));
  const waiting = all.filter((r) => r.status === 'pending');
  const done = all.filter((r) => r.status === 'done');
  const [q, setQ] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (parts: unknown[]) => { const t = parts.join(' ').toLowerCase(); return words.every((w) => t.includes(w)); };
  const rows = (tab === 'pending' ? waiting : done).filter((r) => !words.length || hit([r.party, r.no, r.transporter, r.lr, r.vehicle, r.station]));

  return (
    <div className="space-y-3">
      <FilterChips<'pending' | 'done'> value={tab} onChange={setTab} options={[
        { key: 'pending', label: `Waiting${bills.data ? ` · ${waiting.length}` : ''}` },
        { key: 'done', label: `Done${bills.data ? ` · ${done.length}` : ''}` },
      ]} />
      <MInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search supplier, bill no., transporter, LR…" aria-label="Search purchase bills" />
      <FilterChips<'30' | '90' | 'fy'> value={back} onChange={setBack} options={[{ key: '30', label: 'Last 30 days' }, { key: '90', label: 'Last 90 days' }, { key: 'fy', label: 'This year' }]} />
      {!bills.loading && !bills.error && (
        <div className="px-1 text-[13px] leading-snug text-[var(--text-3)]">
          {tab === 'pending' ? `Purchase bills of ${back === 'fy' ? 'this year' : `the last ${back} days`} not complete yet. Tap one: transporter, nag, freight. "Freight to fill" = the transport is saved, only the freight or the status is missing.` : 'Purchase bills with transport entered. Tap one to change it.'}
        </div>
      )}
      {bills.loading ? <Skeleton rows={6} /> : bills.error ? <InlineError error={bills.error} onRetry={bills.reload} /> : rows.length === 0 ? (
        <EmptyState title={tab === 'pending' ? 'Nothing waiting' : 'Nothing entered yet'} sub={tab === 'pending' ? 'Purchase bills show here as soon as they are made in Tally.' : undefined} />
      ) : (
        <MCard>
          {rows.slice(0, 200).map((r) => (
            <ListRow key={`${r.firm}-${r.key}`} title={r.party}
              subtitle={`${r.no} · ${ymdToDisplay(r.date)}${r.goodsQty ? ` · ${Math.round(r.goodsQty)} pcs` : ''}${manyFirms ? ` · ${r.firm}` : ''}`}
              right={<StatusText tone={r.status === 'done' ? 'green' : 'amber'}>{r.status === 'done' ? (r.nag ? `${r.nag} nag` : 'Done') : half(r) ? 'Freight to fill' : 'Waiting'}</StatusText>}
              rightSub={half(r) ? [r.transporter, r.nag ? `${r.nag} nag` : '', r.lr ? `GR ${r.lr}` : ''].filter(Boolean).join(' · ') : r.status === 'done' ? [r.transporter, r.freight != null ? `₹${Math.round(r.freight).toLocaleString('en-IN')}` : ''].filter(Boolean).join(' · ') : undefined}
              onClick={() => setOpen((r.sharedWith && all.find((x) => x.key === r.sharedWith && x.firm === r.firm)) || r)} />
          ))}
        </MCard>
      )}
      {open && <PurchaseSheet key={open.firm + open.key} bill={open} rows={all} hints={bills.data?.hints?.[open.company || '']} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); bills.reload(); }} />}
    </div>
  );
}

const pill = (on: boolean) => `min-h-11 rounded-full border px-3.5 text-[13.5px] font-medium ${on ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`;

function PurchaseSheet({ bill, rows, hints, onClose, onSaved }: { bill: PRow; rows: PRow[]; hints?: PurchaseHints; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<PurchaseFill>(() => startFill(bill, hints));
  const set = (p: Partial<PurchaseFill>) => setV((cur) => changeFill(cur, p, hints));
  const others = useMemo(() => sameBiltyBills(bill, rows), [bill, rows]);
  const [shared, setShared] = useState<string[]>(() => others.filter((r) => r.sharedWith === bill.key).map((r) => r.key));
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const save = async () => {
    hapticConfirm(); setBusy(true); setMsg('');
    try {
      await dispatchRepo.savePurchase({ key: bill.key, firm: bill.firm, baseAt: bill.at || '', ...fillBody(v, shared) });
      onSaved();
    } catch (e: any) { setMsg(e?.message || 'That did not save. Try again.'); } finally { setBusy(false); }
  };
  const can = !!(v.transporter.trim() || v.nag || v.lr.trim() || v.freight || v.payer);
  return (
    <BottomSheet open onClose={onClose} title={bill.party}>
      <div className="space-y-3">
        <div className="text-[13.5px] font-semibold text-[var(--text-2)]">{bill.firm}</div>
        <div className="text-[13.5px] text-[var(--text-3)]">{bill.ref || bill.no} · {ymdToDisplay(bill.date)}{bill.goodsQty ? ` · ${Math.round(bill.goodsQty)} pcs` : ''}{bill.source === 'Tally bill' ? ' · freight already on the Tally bill' : ''}</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date goods came"><MInput type="date" value={v.receivedDate} onChange={(e) => set({ receivedDate: e.target.value })} /></Field>
          <Field label="Pur. No."><MInput value={v.purNo} onChange={(e) => set({ purNo: e.target.value })} /></Field>
          <Field label="Nag"><MInput inputMode="numeric" value={v.nag} onChange={(e) => set({ nag: e.target.value.replace(/[^0-9]/g, '') })} /></Field>
          <Field label="GR No"><MInput value={v.lr} onChange={(e) => set({ lr: e.target.value })} /></Field>
        </div>
        <Field label="Transporter">
          <MInput list="purchase-transporters" value={v.transporter} onChange={(e) => set({ transporter: e.target.value })} placeholder="Pick or type" />
          <datalist id="purchase-transporters">{(hints?.transporters || []).map((n) => <option key={n} value={n} />)}</datalist>
          {!!hints?.transporters?.length && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {hints.transporters.slice(0, 8).map((n) => <button key={n} type="button" onClick={() => set({ transporter: n })} aria-pressed={fillKey(n) === fillKey(v.transporter)} className={pill(fillKey(n) === fillKey(v.transporter))}>{n}</button>)}
            </div>
          )}
        </Field>
        <div>
          <div className="mb-1.5 text-[13px] font-medium text-[var(--text-2)]">Status</div>
          <div className="flex flex-wrap gap-2">
            {PURCHASE_STATUS.map((p) => <button key={p.key} type="button" onClick={() => set({ payer: p.key })} aria-pressed={v.payer === p.key} className={pill(v.payer === p.key)}>{p.label}</button>)}
          </div>
        </div>
        {v.payer !== 'party' && <Field label="Freight ₹ on the bilty"><MInput inputMode="decimal" value={v.freight} onChange={(e) => set({ freight: e.target.value.replace(/[^0-9.]/g, '') })} /></Field>}
        {others.length > 0 && (
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-[var(--text-2)]">Other bills on the same bilty</div>
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {others.slice(0, 40).map((r) => (
                <label key={r.key} className="flex min-h-11 items-center gap-3 text-[13.5px]">
                  <input type="checkbox" className="h-5 w-5" checked={shared.includes(r.key)} onChange={(e) => setShared((s) => (e.target.checked ? [...s, r.key] : s.filter((k) => k !== r.key)))} />
                  <span>{r.ref || r.no} · {ymdToDisplay(r.date)}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Vehicle"><MInput value={v.vehicle} onChange={(e) => set({ vehicle: e.target.value.toUpperCase() })} autoCapitalize="characters" /></Field>
          <Field label="Note"><MInput value={v.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        </div>
        {msg && <div className="text-[13.5px] text-[var(--bad)]">{msg}</div>}
        <BigButton onClick={save} disabled={busy || !can}>{busy ? 'Saving…' : 'Save'}</BigButton>
        <BigButton tone="ghost" onClick={onClose} disabled={busy}>Cancel</BigButton>
      </div>
    </BottomSheet>
  );
}
