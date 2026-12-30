import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { reportRepo } from '../../data/repositories/reportRepo';
import { presetToRange } from '../../utils/dateRanges';
import type { OutstandingRiskRow, PromisesResponse } from '../../types/creditControl';
import { submitWrite, useOutbox } from '../offline/outbox';
import { FilterChips, MCard, ListRow, BottomSheet, BigButton, Field, MInput, MTextarea, SearchBar, Skeleton, EmptyState, StatusText, Tone, InlineError, FirmWriteNotice } from '../ui';
import { useRetailerSearch, shopLine } from '../useSearch';
import { inr, displayDate, isoToTimeAgo } from '../../utils/format';
import { useRegisterRefresh } from '../usePullToRefresh';
import { haptic, hapticConfirm } from '../haptics';
import { readPack, writePack } from '../offline/db';
import { retailerIdFor } from '../retailerId';
import { checkPromise, promiseMinDate } from '../../utils/promiseCheck';
import { indiaIsoDate, indiaDateLabel } from '../../utils/indiaDate';

type Tab = 'promises' | 'holds' | 'outstanding';

export default function Credit() {
  const { user } = useAuth();
  const [sp] = useSearchParams();
  const askedTab = sp.get('tab');
  const isSalesman = /salesman/i.test(user?.role || '');
  const wantsPromise = askedTab === 'promises' || askedTab === 'promise' || sp.get('new') === 'promise';
  const [tab, setTab] = useState<Tab>(askedTab === 'holds' || askedTab === 'outstanding' ? askedTab : wantsPromise || !isSalesman ? 'promises' : 'outstanding');
  const [newPromise, setNewPromise] = useState(askedTab === 'promise' || sp.get('new') === 'promise');
  const [preset, setPreset] = useState<PromisePreset | null>(() => {
    const r = sp.get('retailer');
    return r && wantsPromise ? { retailer: r, outstanding: Number(sp.get('amount')) || 0, salesman: user?.name || '' } : null;
  });
  const collectTab = { key: 'outstanding' as Tab, label: 'To collect' };
  const options: { key: Tab; label: string }[] = [
    ...(isSalesman ? [collectTab] : []),
    { key: 'promises', label: 'Promises' },
    ...(user?.role === 'Accountant' || user?.role === 'Admin' ? [{ key: 'holds' as Tab, label: 'Holds' }] : []),
    ...(isSalesman ? [] : [collectTab]),
  ];
  function promiseFor(row: PromisePreset) { setPreset(row); setTab('promises'); setNewPromise(true); }
  return (
    <div className="space-y-3">
      <FilterChips options={options} value={tab} onChange={setTab} />
      {tab === 'promises' && <Promises openNew={newPromise} preset={preset} clearNew={() => { setNewPromise(false); setPreset(null); }} />}
      {tab === 'holds' && <Holds />}
      {tab === 'outstanding' && <Outstanding onPromise={promiseFor} onSeePromises={() => setTab('promises')} />}
    </div>
  );
}

function statusTone(s: string): Tone {
  const l = s.toLowerCase();
  if (l.includes('overdue') || l.includes('broken')) return 'red';
  if (l.includes('due')) return 'amber';
  if (l.includes('kept') || l.includes('fulfil')) return 'green';
  return 'ink';
}

type PromisePreset = { retailer: string; outstanding: number; salesman: string };

function Promises({ openNew, preset, clearNew }: { openNew: boolean; preset: PromisePreset | null; clearNew: () => void }) {
  const { firm } = useApp();
  const { user } = useAuth();
  const online = useOutbox((s) => s.online);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    if (!online) {
      if (!user?.id) throw new Error('Sign in to browse cached promises offline.');
      const pack = await readPack<PromisesResponse>(user.id, firm, 'promises');
      if (pack) { setCachedAt(pack.cachedAt); return pack.data; }
      return creditControlRepo.promises(firm); 
    }
    setCachedAt(null);
    const fresh = await creditControlRepo.promises(firm);
    if (user?.id) writePack({ ownerUserId: user.id, firm, kind: 'promises', role: user.role, data: fresh }).catch(() => {  });
    return fresh;
  }, [firm, online, user?.id]);
  const [creating, setCreating] = useState(openNew);
  React.useEffect(() => { if (openNew) setCreating(true); }, [openNew]);
  useRegisterRefresh(reload);

  return (
    <div className="space-y-3">
      <FirmWriteNotice firm={firm} />
      <BigButton onClick={() => setCreating(true)} disabled={firm === '__combined__'}>Record a payment promise</BigButton>
      {cachedAt && data && (
        <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">
          Offline — showing promises cached {isoToTimeAgo(cachedAt)}. Will refresh automatically once you're back online.
        </div>
      )}
      {loading ? <Skeleton rows={5} /> : error ? <InlineError error={error} onRetry={reload} /> : (data?.rows || []).length === 0 ? <EmptyState title="No payment promises yet" sub="When a retailer promises to pay by a date, record it here and it will remind you." /> : (
        <MCard>
          {(data?.rows || []).map((p) => (
            <ListRow key={p.id} title={p.retailer_ledger_name} subtitle={<span>{displayDate(p.promise_date)}{p.related_order ? ` · ${p.related_order}` : ''}{p.salesman ? ` · ${p.salesman}` : ''}</span>}
              right={inr(p.promise_amount)} rightSub={<StatusText tone={statusTone(p.liveStatus || p.promise_status)}>{p.liveStatus || p.promise_status}</StatusText>} />
          ))}
        </MCard>
      )}
      <NewPromiseSheet open={creating} preset={preset} onClose={() => { setCreating(false); clearNew(); }} firm={firm} onDone={() => { setCreating(false); clearNew(); reload(); }} />
    </div>
  );
}

function NewPromiseSheet({ open, preset, onClose, firm, onDone }: { open: boolean; preset?: PromisePreset | null; onClose: () => void; firm: string; onDone: () => void }) {
  const [retailer, setRetailer] = useState('');
  const [outstanding, setOutstanding] = useState(0);
  const [salesman, setSalesman] = useState('');
  React.useEffect(() => {
    if (open && preset) { setRetailer(preset.retailer); setOutstanding(preset.outstanding); setSalesman(preset.salesman); }
  }, [open, preset]);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => indiaIsoDate(Date.now() + 3 * 86_400_000));
  const [note, setNote] = useState('');
  const [overReason, setOverReason] = useState('');
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState('');
  const { rows } = useRetailerSearch(firm, q, pick, 20);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const check = checkPromise({ date, amount, balance: outstanding, overReason });
  async function save() {
    if (!retailer || !amount) { setMsg('Retailer and amount required'); return; }
    if (check.error) { setMsg(check.error); return; }
    hapticConfirm();
    setSaving(true); setMsg('');
    const res = await submitWrite({ entityType: 'collection_promise', firm, label: `Promise · ${retailer}`,
      payload: { firm, retailerLedgerName: retailer, salesman, outstandingAmount: outstanding, promiseAmount: Number(amount), promiseDate: date, promiseNote: note,
        recordedOn: indiaIsoDate(), confirmOver: check.over === true, overReason: check.over ? overReason.trim() : '' } });
    setSaving(false);
    if (res.status === 'synced' || res.status === 'conflict') onDone();
    else if (res.queued) { setMsg('Saved — it sends in the background.'); onDone(); }
    else setMsg(res.error || 'Could not save');
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="New promise" footer={<BigButton onClick={save} disabled={saving || !retailer || !amount}>{saving ? 'Saving…' : 'Record promise'}</BigButton>}>
      <div className="space-y-3">
        <Field label="Retailer">
          <button onClick={() => setPick(true)} className={`w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left text-[15px] ${retailer ? '' : 'text-[var(--text-4)]'}`}>{retailer || 'Select retailer'}</button>
        </Field>
        {retailer && outstanding > 0 && <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-2.5 text-[12px]">Outstanding: <span className="font-bold text-[var(--bad)]">{inr(outstanding)}</span></div>}
        <Field label="Promised Amount"><MInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} placeholder="₹" /></Field>
        <Field label="Promise Date"><MInput type="date" min={promiseMinDate()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {check.over && <Field label="More than the shop owes. Why?"><MInput value={overReason} onChange={(e) => setOverReason(e.target.value)} placeholder="For example: also pays the new bill" /></Field>}
        <Field label="Note (optional)"><MTextarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {msg && <div className="text-[12px] text-[var(--warn)]">{msg}</div>}
      </div>
      <BottomSheet open={pick} onClose={() => setPick(false)} title="Select retailer" search={<SearchBar value={q} onChange={setQ} placeholder="Search…" autoFocus />}>
        <MCard className="mt-3">{rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.trim() ? 'No retailers match' : 'Type to search'} /></div> : rows.map((r) => <ListRow key={r.id} title={r.ledgerName} subtitle={shopLine(r, r.state)} right={r.outstanding > 0 ? inr(r.outstanding) : undefined} tone="red" onClick={() => { setRetailer(r.ledgerName); setOutstanding(r.outstanding || 0); setSalesman(r.salesman || ''); setPick(false); }} />)}</MCard>
      </BottomSheet>
    </BottomSheet>
  );
}

function Holds() {
  const { firm } = useApp();
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.holds(firm, 'Active'), [firm]);
  const [busy, setBusy] = useState<number | null>(null);
  const canRelease = user?.role === 'Accountant' || user?.role === 'Admin';
  useRegisterRefresh(reload);

  async function release(id: number, holdFirm: string) {
    haptic();
    setBusy(id);
    try {
      const r: any = await creditControlRepo.releaseHold(id, holdFirm, user?.name);
      const back = (r?.ordersReleased || []).map((o: any) => o.orderNumber).filter(Boolean);
      setReleased(r?.ok === false ? `Not released: ${r.error || 'try again'}` : `Hold released${back.length ? `. ${back.join(', ')} ${back.length === 1 ? 'is' : 'are'} back for approval.` : '.'}`);
      reload();
    } catch (e: any) { setReleased(`Not released: ${String(e?.message || e)}`); } finally { setBusy(null); }
  }
  const [released, setReleased] = useState('');

  if (loading) return <Skeleton rows={5} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  const releasedLine = released ? <div role="status" className="mb-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-[13px]">{released}</div> : null;
  if (rows.length === 0) return <>{releasedLine}<EmptyState title="No active payment holds" /></>;
  return (
    <>{releasedLine}
    <MCard>
      {rows.map((h) => (
        <div key={h.id} className="border-b border-[var(--border)] px-3 py-3 last:border-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><div className="break-words text-[14px] font-semibold">{h.retailer_ledger_name}</div>
              <div className="text-[12px] text-[var(--text-3)]">{h.order_ref ? `Order ${h.order_ref}` : 'Whole shop'} · {h.hold_reason || 'Payment hold'}</div>
              <div className="text-[11px] text-[var(--text-4)]">Since {indiaDateLabel(h.created_at)}{h.created_by ? ` · by ${h.created_by}` : ''}</div></div>
            <div className="shrink-0 whitespace-nowrap text-right text-[13px] font-bold tabular-nums text-[var(--bad)]">{inr(h.outstanding_amount)}</div>
          </div>
          {canRelease && <button onClick={() => release(h.id, h.firm)} disabled={busy === h.id} className="mt-2 rounded-lg bg-[var(--ok)] px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-50">{busy === h.id ? 'Releasing…' : 'Release hold'}</button>}
        </div>
      ))}
    </MCard>
    </>
  );
}

function Outstanding({ onPromise, onSeePromises }: { onPromise: (row: PromisePreset) => void; onSeePromises: () => void }) {
  const { firm } = useApp();
  const nav = useNavigate();
  const { data, loading, error, reload } = useAsync(() => creditControlRepo.outstandingRisk(firm), [firm]);
  const month = presetToRange('thisMonth');
  const collected = useAsync(async () => {
    const t = (await reportRepo.grouped({ firm, fact: 'receipt', groupBy: 'ledger', range: month, compareWith: 'none' })).total;
    return { amount: t?.amount || 0, count: t?.voucherCount || 0 };
  }, [firm, month?.from]);
  const promises = useAsync(() => creditControlRepo.promises(firm), [firm]);
  const [picked, setPicked] = useState<OutstandingRiskRow | null>(null);
  useRegisterRefresh(() => { reload(); collected.reload(); promises.reload(); });
  const open = (promises.data?.rows || []).filter((row) => row.promise_status === 'Open').sort((a, b) => String(a.promise_date).localeCompare(String(b.promise_date)));
  if (loading) return <Skeleton rows={6} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  const rows = (data?.rows || []).filter((r) => r.outstanding > 0).sort((a, b) => b.outstanding - a.outstanding);
  if (rows.length === 0) return <EmptyState title="Nothing to collect" sub="None of your retailers owes money right now." />;
  const total = rows.reduce((sum, r) => sum + r.outstanding, 0);
  const overdue = rows.reduce((sum, r) => sum + (r.overdue || 0), 0);
  const collectedTotal = collected.data?.amount || 0;
  const advances = data?.advances?.amount || 0;
  const phone = (picked?.mobile || '').replace(/[^\d]/g, '');
  const retailerPath = (row: OutstandingRiskRow) => `/m/retailer/${encodeURIComponent(retailerIdFor(row.firm || firm, row.retailer))}`;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--border-soft)] shadow-[var(--sh-1)]" style={{ gap: 1 }}>
        <div className="bg-[var(--surface)] px-4 py-3">
          <div className="text-[12.5px] text-[var(--text-3)]">To collect</div>
          <div className="mt-1 font-[family-name:var(--f-display)] text-[21px] font-semibold tabular-nums text-[var(--bad)]">{inr(total)}</div>
          <div className="mt-0.5 text-[11.5px] text-[var(--text-4)]">{rows.length} retailer{rows.length === 1 ? '' : 's'}</div>
        </div>
        <div className="bg-[var(--surface)] px-4 py-3">
          <div className="text-[12.5px] text-[var(--text-3)]">Overdue</div>
          <div className="mt-1 font-[family-name:var(--f-display)] text-[21px] font-semibold tabular-nums">{inr(overdue)}</div>
          <div className="mt-0.5 text-[11.5px] text-[var(--text-4)]">past the credit days</div>
        </div>
        <div className="col-span-2 flex items-baseline justify-between bg-[var(--surface)] px-4 py-3">
          <div>
            <div className="text-[12.5px] text-[var(--text-3)]">Collected this month</div>
            <div className="text-[11.5px] text-[var(--text-4)]">{collected.loading ? '…' : !collected.data ? (navigator.onLine ? 'Could not load' : 'Not saved for offline') : `${collected.data.count} receipt${collected.data.count === 1 ? '' : 's'} in Tally`}</div>
          </div>
          <div className="font-[family-name:var(--f-display)] text-[21px] font-semibold tabular-nums text-[var(--ok)]">{collected.loading ? '…' : !collected.data ? '—' : inr(collectedTotal)}</div>
        </div>
        {advances > 0 && (
          <div className="col-span-2 flex items-baseline justify-between bg-[var(--surface)] px-4 py-3">
            <div>
              <div className="text-[12.5px] text-[var(--text-3)]">Advances paid</div>
              <div className="text-[11.5px] text-[var(--text-4)]">{data?.advances?.count || 0} retailer{data?.advances?.count === 1 ? '' : 's'} paid ahead · not taken off To collect</div>
            </div>
            <div className="font-[family-name:var(--f-display)] text-[17px] font-semibold tabular-nums">{inr(advances)}</div>
          </div>
        )}
      </div>
      {open.length > 0 && (
        <div>
          <div className="mb-1 flex items-center justify-between px-1">
            <span className="text-[13px] font-semibold text-[var(--text-3)]">Promised · {open.length}</span>
            <button onClick={onSeePromises} className="min-h-9 px-1 text-[13px] font-semibold text-[var(--accent-text)]">See all</button>
          </div>
          <MCard>
            {open.slice(0, 5).map((p) => (
              <ListRow key={p.id} title={p.retailer_ledger_name}
                subtitle={<span>{displayDate(p.promise_date)}{p.related_order ? ` · ${p.related_order}` : ''}</span>}
                right={inr(p.promise_amount)} rightSub={<StatusText tone={statusTone(p.liveStatus || p.promise_status)}>{p.liveStatus === 'Overdue' ? 'Missed' : p.liveStatus || p.promise_status}</StatusText>}
                onClick={onSeePromises} />
            ))}
          </MCard>
        </div>
      )}
      <MCard>
        {rows.slice(0, 100).map((r) => (
          <ListRow key={`${r.firm}::${r.retailer}`} title={r.retailer}
            subtitle={<span>{r.overdue > 0 ? `${inr(r.overdue)} overdue` : 'Not overdue yet'}{r.openPromises ? ` · ${r.openPromises} promise${r.openPromises === 1 ? '' : 's'}` : ''}</span>}
            right={inr(r.outstanding)} rightSub={r.brokenPromises ? <StatusText tone="red">Promise broken</StatusText> : undefined} tone="red"
            onClick={() => setPicked(r)} />
        ))}
      </MCard>
      {rows.length > 100 && <div className="pb-2 text-center text-[12px] text-[var(--text-4)]">Showing the 100 who owe most</div>}
      <BottomSheet open={!!picked} onClose={() => setPicked(null)} title={picked?.retailer}>
        {picked && (
          <div className="space-y-2.5">
            <div className="text-[13px] text-[var(--text-3)]">Owes <span className="font-semibold text-[var(--bad)]">{inr(picked.outstanding)}</span>{picked.overdue > 0 ? ` · ${inr(picked.overdue)} overdue` : ''}</div>
            <BigButton onClick={() => { const row = picked; setPicked(null); onPromise({ retailer: row.retailer, outstanding: row.outstanding, salesman: row.salesman }); }}>Record a payment promise</BigButton>
            <BigButton tone="ghost" onClick={() => nav(`${retailerPath(picked)}?statement=1`)}>Send account statement</BigButton>
            {phone && <a href={`tel:${phone}`} className="flex min-h-12 w-full items-center justify-center rounded-[var(--r-md)] border border-[var(--border)] text-[15px] font-semibold text-[var(--text-2)] active:bg-[var(--surface-3)]">Call {picked.mobile}</a>}
            <BigButton tone="ghost" onClick={() => nav(retailerPath(picked))}>Open retailer</BigButton>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
