import { bySerial } from '../../mobile/screens/billSerial';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { orderService } from '../../services';
import { billsFor, dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { RecordSheet, type RecordRequest } from '../../components/records/RecordSheet';
import { inr, sumMoney, ymdToShort } from '../../utils/format';
import type { BillDispatchStatus, BillRow, TallyOrdersResponse, WaitingOrderRow } from '../../types/dispatchShortage';
import { PRESET_LABELS } from '../../utils/dateRanges';
import { deliveredKeysFor, markDelivered, markSent } from './todayMarks';
import { Narration } from '../../components/records/Narration';

type Card = { narration?: string; key: string; firm: string; party: string; no: string; type: string; date: string; amount: number | null; itemCount: number; note?: string; tone?: string; status?: BillDispatchStatus; assumed?: boolean; canUndo?: boolean };

function useBillData(range?: { from: string; to: string } | null) {
  const { firm, companies } = useApp();
  const firms = useMemo(() => (firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [String(firm)]), [firm, companies]);
  const bills = useAsync(() => billsFor(firms, undefined, range), [firms.join('|'), range?.from, range?.to]);
  const orders = useAsync<TallyOrdersResponse>(() => orderService.salesOrders(firm, null, '', range), [firm, range?.from, range?.to]);
  const keyFor = (name: string) => (firm === '__combined__' ? companies.find((c) => c.name === name || c.key === name)?.key || name : String(firm));
  return { firm, firms, bills, orders, keyFor };
}

const toCard = (r: BillRow): Card => ({
  key: r.key, narration: r.narration, firm: r.firm, party: r.party, no: r.no, type: r.type, date: r.date, amount: r.amount, itemCount: r.itemCount, status: r.status, assumed: r.assumed, canUndo: r.canUndo,
  note: r.paymentHold ? ['Payment hold', r.status === 'not_sent' ? r.reason : ''].filter(Boolean).join(' · ') : r.status === 'not_sent' ? r.reason : r.status === 'sent' ? (r.assumed ? 'not marked' : [r.markedBy, r.vehicleNumber].filter(Boolean).join(' · ') || 'marked sent') : undefined,
  tone: r.paymentHold || r.status === 'not_sent' ? 'var(--bad)' : r.status === 'to_send' ? 'var(--warn)' : 'var(--ok)',
});
const orderCard = (o: WaitingOrderRow): Card => ({ key: o.key, firm: o.firm, party: o.party, no: o.no, type: o.type, date: o.date, amount: o.amount, itemCount: o.itemCount, note: o.upcoming ? 'dated ahead' : undefined, tone: 'var(--info)' });

function Figure({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: string }) {
  return (
    <div className="px-4 py-4">
      <div className="text-[length:var(--t-micro)] font-bold uppercase tracking-[0.1em] text-[var(--text-4)]">{label}</div>
      <div className="mt-1 font-[family-name:var(--f-display)] text-[length:var(--t-2xl)] font-bold tabular-nums" style={{ color: tone || 'var(--text)' }}>{value}</div>
      {sub && <div className="mt-0.5 text-[length:var(--t-tiny)] text-[var(--text-4)]">{sub}</div>}
    </div>
  );
}

function CardRow({ c, onOpen }: { c: Card; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="w-full rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--surface)] px-3 py-2.5 text-left shadow-[var(--sh-1)] hover:border-[var(--accent-line)]">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 break-words text-[length:var(--t-sm)] font-semibold text-[var(--text)]">{c.party}</span>
        {c.amount !== null && <span className="shrink-0 text-[length:var(--t-sm)] font-semibold tabular-nums text-[var(--text)]">{inr(c.amount)}</span>}
      </div>
      <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[length:var(--t-tiny)] text-[var(--text-4)]">
        <span className="min-w-0 truncate">{c.no} · {ymdToShort(c.date)} · {c.itemCount} item{c.itemCount === 1 ? '' : 's'}</span>
        {c.note && <span className="shrink-0 truncate font-medium" style={{ color: c.tone }}>{c.note}</span>}
      </div>
    </button>
  );
}

function Column({ title, tone, cards, onOpen, empty, total }: { title: string; tone: string; cards: Card[]; onOpen: (c: Card) => void; empty: string; total?: number | null }) {
  const [all, setAll] = useState(false);
  const shown = all ? cards : cards.slice(0, 15);
  return (
    <section className="min-w-0">
      <div className="flex items-center gap-2 px-1 pb-2.5">
        <span className="h-2 w-2 rounded-[3px]" style={{ background: tone }} />
        <b className="text-[length:var(--t-sm)] font-semibold text-[var(--text)]">{title}</b>
        <span className="text-[length:var(--t-tiny)] tabular-nums text-[var(--text-4)]">{cards.length}{total != null ? ` · ${inr(total)}` : ''}</span>
      </div>
      <div className="flex max-h-[620px] flex-col gap-2 overflow-y-auto pr-0.5">
        {shown.map((c) => <CardRow key={`${c.firm}-${c.key}`} c={c} onOpen={() => onOpen(c)} />)}
        {cards.length === 0 && <div className="rounded-[var(--r-lg)] border border-dashed border-[var(--border)] px-3 py-8 text-center text-[length:var(--t-sm)] text-[var(--text-4)]">{empty}</div>}
        {!all && cards.length > 15 && (
          <button onClick={() => setAll(true)} className="rounded-[var(--r-md)] border border-dashed border-[var(--border)] p-2.5 text-[length:var(--t-sm)] text-[var(--text-4)] hover:border-[var(--accent-line)] hover:text-[var(--accent-text)]">+ {cards.length - 15} more</button>
        )}
      </div>
    </section>
  );
}

const sum = (cards: { amount: number | null }[]) => sumMoney(cards.map((c) => c.amount));

type TodayList = 'to_send' | 'not_sent' | 'sent' | 'waiting';
export function BillsToday() {
  const { firms, bills, orders, keyFor } = useBillData();
  const { permissions } = useAuth();
  const canMark = !!permissions?.manageDispatch;
  const delivered = useAsync(() => deliveredKeysFor(firms), [firms.join('|')]);
  const [record, setRecord] = useState<RecordRequest | null>(null);
  const [picked, setPicked] = useState<TodayList | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [markMsg, setMarkMsg] = useState<{ bad: boolean; text: string; undo?: Card } | null>(null);
  const undo = async (event: React.MouseEvent, card: Card) => {
    if (event.detail > 1) return;
    setBusy(`${card.firm}-${card.key}`);
    try {
      await dispatchRepo.undoBill(keyFor(card.firm), card.key);
      setMarkMsg({ bad: false, text: `${card.no} · ${card.party}: undone.` });
      bills.reload(); delivered.reload();
    } catch (err: any) {
      setMarkMsg({ bad: true, text: `${card.no}: ${err?.message || 'That did not undo. Try again.'}` });
    } finally { setBusy(''); }
  };
  const mark = async (event: React.MouseEvent, card: Card, what: 'sent' | 'delivered') => {
    event.stopPropagation();
    // The rows move up when a bill leaves the list, so the second click of a double click would mark the next bill.
    if (event.detail > 1) return;
    setBusy(`${card.firm}-${card.key}`);
    try {
      if (what === 'sent') await markSent(keyFor(card.firm), card.key);
      else await markDelivered(keyFor(card.firm), card.key);
      setMarkMsg({ bad: false, text: `${card.no} · ${card.party}: marked ${what === 'sent' ? 'sent' : 'delivered'}.`, undo: card });
      bills.reload(); delivered.reload();
    } catch (err: any) {
      setMarkMsg({ bad: true, text: `${card.no}: ${err?.message || 'That did not save. Try again.'}` });
    } finally { setBusy(''); }
  };
  if (bills.loading && !bills.data) return <Loading />;
  if (bills.error) return <ErrorState error={bills.error} onRetry={bills.reload} />;
  const c = bills.data!.counts;
  const rows = bySerial(bills.data!.rows);
  const today = bills.data!.today;
  const sendDays = bills.data!.sendDays || 3;
  const lists: Record<TodayList, Card[]> = {
    to_send: rows.filter((r) => r.status === 'to_send').map(toCard),
    not_sent: rows.filter((r) => r.status === 'not_sent').map(toCard),
    sent: rows.filter((r) => r.status === 'sent' && r.sentOn === today).map(toCard),
    waiting: bySerial(orders.data?.rows || []).map(orderCard),
  };
  const showMoney = c.toSendValue !== null; 
  const tiles: { key: TodayList; label: string; count: number; value: number; tone: string; empty: string }[] = [
    { key: 'to_send', label: 'To send', count: c.toSend, value: c.toSendValue, tone: 'var(--warn)', empty: 'Nothing waiting to go.' },
    { key: 'not_sent', label: 'Not sent', count: c.notSent, value: c.notSentValue, tone: 'var(--bad)', empty: 'Nothing held back.' },
    { key: 'sent', label: 'Sent today', count: c.sentToday, value: c.sentTodayValue, tone: 'var(--ok)', empty: 'Nothing sent today yet.' },
    { key: 'waiting', label: 'Orders waiting in Tally', count: orders.data?.total.count || 0, value: orders.data?.total.amount || 0, tone: 'var(--info)', empty: 'No orders waiting to be billed.' },
  ];
  const active = picked || tiles.find((t) => t.count > 0)?.key || 'to_send';
  const tile = tiles.find((t) => t.key === active)!;
  const query = q.trim().toLowerCase();
  const shown = lists[active].filter((x) => !query || `${x.party} ${x.no} ${x.narration || ''}`.toLowerCase().includes(query));
  const open = (card: Card) => setRecord({ kind: 'tallyBill', firm: keyFor(card.firm), billKey: card.key, label: `${card.type} ${card.no}`, onChanged: bills.reload });
  const th = 'px-4 py-2.5 text-left text-[length:var(--t-micro)] font-bold uppercase tracking-[0.08em] text-[var(--text-4)]';
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => {
          const on = t.key === active;
          return (
            <button key={t.key} type="button" onClick={() => setPicked(t.key)}
              className={`rounded-[var(--r-lg)] border bg-[var(--surface)] px-4 py-3.5 text-left transition-shadow hover:shadow-[var(--sh-2)] ${on ? 'border-transparent ring-2' : 'border-[var(--border)]'}`}
              style={on ? { ['--tw-ring-color' as any]: t.tone } : undefined}>
              <div className="flex items-center gap-2 text-[length:var(--t-sm)] font-semibold text-[var(--text-2)]"><span className="h-2.5 w-2.5 rounded-full" style={{ background: t.tone }} />{t.label}</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-[family-name:var(--f-display)] text-[length:var(--t-2xl)] font-bold tabular-nums" style={{ color: t.count ? t.tone : 'var(--text-4)' }}>{t.key === 'waiting' && orders.loading ? '…' : t.count.toLocaleString('en-IN')}</span>
                {showMoney && <span className="text-[length:var(--t-sm)] tabular-nums text-[var(--text-3)]">{inr(t.value)}</span>}
              </div>
            </button>
          );
        })}
      </div>
      <div className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div className="text-[length:var(--t-sm)] font-semibold text-[var(--text)]">{tile.label} <span className="font-normal text-[var(--text-4)]">· {shown.length.toLocaleString('en-IN')}</span></div>
          <input className="input w-64 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a party or number" />
        </div>
        {markMsg && <div className="border-b border-[var(--border)] px-4 py-2 text-[length:var(--t-sm)]" style={{ color: markMsg.bad ? 'var(--bad)' : 'var(--ok)' }}>{markMsg.text}{markMsg.undo && <button type="button" className="btn-outline ml-2 px-2 py-0.5 text-xs" disabled={!!busy} onClick={(e) => void undo(e, markMsg.undo!)}>Undo</button>}</div>}
        {shown.length === 0 ? (
          <div className="px-4 py-12 text-center text-[length:var(--t-sm)] text-[var(--text-4)]">{query ? 'No match.' : tile.empty}</div>
        ) : (
          <div className="max-h-[620px] overflow-auto">
            <table className="w-full text-[length:var(--t-sm)]">
              <thead className="sticky top-0 bg-[var(--surface-2)]"><tr>
                <th className={th}>Party</th><th className={th}>Number</th><th className={th}>Date</th>
                <th className={`${th} text-right`}>Items</th>{showMoney && <th className={`${th} text-right`}>Amount</th>}<th className={th} /><th className={th} />
              </tr></thead>
              <tbody>
                {shown.map((x) => {
                  const id = `${x.firm}-${x.key}`;
                  const isDelivered = !!x.status && !!delivered.data?.has(x.key);
                  return (
                  <tr key={id} onClick={() => open(x)} className="cursor-pointer border-t border-[var(--border-soft)] hover:bg-[var(--surface-2)]">
                    <td className="px-4 py-2.5 font-semibold text-[var(--text)]">{x.party}<span className="block font-normal"><Narration text={x.narration} /></span></td>
                    <td className="whitespace-nowrap py-2.5 pl-4 pr-2 normal-nums text-[var(--text-3)]">{x.no}</td>
                    <td className="whitespace-nowrap py-2.5 pl-4 pr-2 tabular-nums text-[var(--text-3)]">{ymdToShort(x.date)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--text-3)]">{x.itemCount}</td>
                    {showMoney && <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[var(--text)]">{inr(x.amount)}</td>}
                    <td className="px-4 py-2.5 text-right">{x.note && <span className="rounded-full normal-nums px-2 py-0.5 text-[length:var(--t-tiny)] font-semibold" style={{ color: x.tone, background: 'var(--surface-2)' }}>{x.note}</span>}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                      {isDelivered ? (<>
                        <span className="rounded-full px-2 py-0.5 text-[length:var(--t-tiny)] font-semibold" style={{ color: 'var(--ok)', background: 'var(--ok-bg)' }}>Delivered</span>
                        {canMark && x.canUndo && <button type="button" className="btn-ghost ml-1 px-2 py-1 text-xs" disabled={busy === id} onClick={(e) => void undo(e, x)}>Undo</button>}
                      </>
                      ) : x.status && canMark ? (
                        <span className="inline-flex gap-1.5">
                          {(x.status !== 'sent' || x.assumed) && (
                            <button type="button" className="btn-outline px-2.5 py-1 text-xs" disabled={busy === id} onClick={(e) => mark(e, x, 'sent')}>{busy === id ? '…' : 'Sent'}</button>
                          )}
                          <button type="button" className="btn-outline px-2.5 py-1 text-xs" disabled={busy === id} onClick={(e) => mark(e, x, 'delivered')}>{busy === id ? '…' : 'Delivered'}</button>
                          {x.status !== 'to_send' && !x.assumed && x.canUndo && <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={busy === id} onClick={(e) => void undo(e, x)}>Undo</button>}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-[length:var(--t-tiny)] text-[var(--text-4)]">A regular bill in Tally is the dispatcher's to send for {sendDays} days, the day it was made included; if nobody marks it, it counts as sent after that. A bill marked "Not sent" stays with its reason until it is marked sent. Press Sent or Delivered on a row, and Undo if it was the wrong one. Open the row to add the transporter, vehicle, LR or why it did not go.</p>
      <RecordSheet request={record} onClose={() => setRecord(null)} />
    </div>
  );
}

export function BillsFlow() {
  const { range: period, preset } = useApp();
  const [pickFrom, setPickFrom] = useState('');
  const [pickTo, setPickTo] = useState('');
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const { bills, orders, keyFor } = useBillData(range);
  const [record, setRecord] = useState<RecordRequest | null>(null);
  const showDays = (days: { from: string; to: string } | null) => {
    const box = (ymd?: string) => (ymd ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : '');
    setRange(days); setPickFrom(box(days?.from)); setPickTo(box(days?.to));
  };
  const periodKey = period ? `${period.from}-${period.to}` : '';
  const seenPeriod = useRef(periodKey);
  useEffect(() => {
    if (seenPeriod.current === periodKey) return;
    seenPeriod.current = periodKey;
    showDays(period);
  }, [periodKey]);
  const rangeBar = (
    <div className="mb-3 flex flex-wrap items-end gap-2 text-xs">
      <label>From<input type="date" className="input ml-1 py-1 text-xs" value={pickFrom} max={pickTo || undefined} onChange={(e) => setPickFrom(e.target.value)} /></label>
      <label>To<input type="date" className="input ml-1 py-1 text-xs" value={pickTo} min={pickFrom || undefined} onChange={(e) => setPickTo(e.target.value)} /></label>
      <button className="btn-outline text-xs" disabled={!pickFrom} onClick={() => setRange({ from: pickFrom.replace(/-/g, ''), to: (pickTo || pickFrom).replace(/-/g, '') })}>Show these days</button>
      {period && (range?.from !== period.from || range?.to !== period.to) && <button className="btn-outline text-xs" title="The period picked at the top of the app" onClick={() => showDays(period)}>{preset === 'custom' ? `${ymdToShort(period.from)} to ${ymdToShort(period.to)}` : PRESET_LABELS[preset]}</button>}
      {range && <button className="btn-ghost text-xs" onClick={() => showDays(null)}>Back to the last 10 days</button>}
      <span className="text-[var(--text-4)]">{range ? `Bills of ${ymdToShort(range.from)} to ${ymdToShort(range.to)}` : 'Bills of the last 10 days'}</span>
    </div>
  );
  if (bills.loading) return <>{rangeBar}<Loading /></>;
  if (bills.error) return <ErrorState error={bills.error} onRetry={bills.reload} />;
  const rows = bySerial(bills.data!.rows);
  const waiting = bySerial(orders.data?.rows || []).map(orderCard);
  const toSend = rows.filter((r) => r.status === 'to_send').map(toCard);
  const notSent = rows.filter((r) => r.status === 'not_sent').map(toCard);
  const sent = rows.filter((r) => r.status === 'sent').map(toCard);
  const open = (card: Card) => setRecord({ kind: 'tallyBill', firm: keyFor(card.firm), billKey: card.key, label: `${card.type} ${card.no}`, onChanged: bills.reload });
  return (
    <div>
      {rangeBar}
      <div className="mb-5 grid grid-cols-2 divide-x divide-[var(--border-soft)] border-y border-[var(--border-soft)] md:grid-cols-4">
        <Figure label="Waiting in Tally" value={waiting.length.toLocaleString('en-IN')} sub={range ? 'optional bills of these days' : 'optional bills, last 10 days'} />
        <Figure label="To send" value={toSend.length.toLocaleString('en-IN')} sub={`bills of the last ${bills.data!.sendDays || 3} days`} tone={toSend.length ? 'var(--warn)' : undefined} />
        <Figure label="Not sent" value={notSent.length.toLocaleString('en-IN')} sub="held back by dispatch" tone={notSent.length ? 'var(--bad)' : undefined} />
        <Figure label="Sent" value={sent.length.toLocaleString('en-IN')} sub={`${bills.data!.counts.sentAssumed} of them never marked`} tone="var(--ok)" />
      </div>
      <div className="grid grid-flow-col auto-cols-[minmax(260px,1fr)] gap-3 overflow-x-auto pb-3 xl:grid-flow-row xl:grid-cols-4">
        <Column title="Waiting in Tally" tone="var(--info)" cards={waiting} total={sum(waiting)} onOpen={open} empty={orders.loading ? 'Loading the optional bills…' : orders.error ? 'The optional bills could not be read. Open this tab again.' : 'No optional bills.'} />
        <Column title="To send" tone="var(--warn)" cards={toSend} total={sum(toSend)} onOpen={open} empty="Nothing to send." />
        <Column title="Not sent" tone="var(--bad)" cards={notSent} total={sum(notSent)} onOpen={open} empty="Nothing held back." />
        <Column title="Sent" tone="var(--ok)" cards={sent} total={sum(sent)} onOpen={open} empty={range ? 'Nothing sent on these days.' : 'Nothing sent in the last 10 days.'} />
      </div>
      <RecordSheet request={record} onClose={() => setRecord(null)} />
    </div>
  );
}
