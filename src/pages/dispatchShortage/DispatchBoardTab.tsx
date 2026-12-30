import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { SuccessTick } from '../../components/common/SuccessTick';
import { dispatchBoardRepo } from '../../data/repositories/dispatchShortageRepo';
import type { BoardBill, DispatchReason, BillTimelineResponse } from '../../types/dispatchShortage';
import { inr } from '../retailer360/Retailer360Page';


function dmy(ymd: string | null | undefined) {
  const s = String(ymd || '');
  if (!/^\d{8}$/.test(s)) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${s.slice(6, 8)} ${months[Number(s.slice(4, 6)) - 1]}`;
}
function addDays(ymd: string, days: number) {
  const d = new Date(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)));
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function Stat({ label, value, sub, tone = 'ink' }: { label: string; value: number; sub?: string; tone?: string }) {
  const tones: Record<string, string> = {
    ink: 'var(--text)', ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', info: 'var(--info)',
  };
  return (
    <div className="rounded-[var(--r-lg)] border p-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
      <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-4)' }}>{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: tones[tone] || tones.ink, fontFamily: 'var(--f-display)' }}>
        <AnimatedNumber value={value} />
      </div>
      {sub ? <div className="text-xs" style={{ color: 'var(--text-4)' }}>{sub}</div> : null}
    </div>
  );
}

function BillRow({ bill, onPick, right }: { bill: BoardBill; onPick: (b: BoardBill) => void; right?: React.ReactNode }) {
  return (
    <div
      role="button" tabIndex={0}
      onClick={() => onPick(bill)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(bill); } }}
      className="lift flex cursor-pointer items-center gap-3 border-b px-3 py-2.5 text-sm last:border-0"
      style={{ borderColor: 'var(--border-soft)' }}
    >
      <div className="min-w-0 flex-1">
        <div className="break-words font-medium" style={{ color: 'var(--text)' }}>{bill.retailer || '(no party)'}</div>
        <div className="break-words text-xs" style={{ color: 'var(--text-4)' }}>
          {bill.voucherNumber}{bill.salesman ? ` · ${bill.salesman}` : ''}{bill.itemCount ? ` · ${bill.itemCount} item${bill.itemCount === 1 ? '' : 's'}` : ''}
        </div>
      </div>
      {bill.rollCount > 0 && (
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px]" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}
          title={`First meant for ${dmy(bill.originalPlannedDate)}`}>
          pushed {bill.rollCount}×
        </span>
      )}
      {bill.creditHold && (
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px]" style={{ background: 'var(--bad-bg)', color: 'var(--bad)' }} title={bill.creditHold}>
          accounts hold
        </span>
      )}
      <div className="w-24 shrink-0 text-right tabular-nums" style={{ color: 'var(--text-2)' }}>{inr(bill.amount)}</div>
      {right}
    </div>
  );
}

function Column({ title, when, bills, empty, onPick, tone }: {
  title: string; when: string; bills: BoardBill[]; empty: string; onPick: (b: BoardBill) => void; tone?: string;
}) {
  return (
    <section className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
      <header className="flex items-baseline justify-between border-b px-3 py-2" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
        <h3 className="text-sm font-semibold" style={{ color: tone || 'var(--text)' }}>{title}</h3>
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-4)' }}>{when} · {bills.length}</span>
      </header>
      {bills.length === 0
        ? <p className="px-3 py-6 text-center text-sm" style={{ color: 'var(--text-4)' }}>{empty}</p>
        : bills.map((b, i) => (
          <div key={b.externalKey} className="enter" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
            <BillRow bill={b} onPick={onPick} />
          </div>
        ))}
    </section>
  );
}

function BillDrawer({ firm, bill, reasons, onClose, onChanged }: {
  firm: string; bill: BoardBill; reasons: { hold: DispatchReason[]; roll: DispatchReason[] };
  onClose: () => void; onChanged: () => void;
}) {
  const { data, loading, error } = useAsync<BillTimelineResponse>(() => dispatchBoardRepo.timeline(firm, bill.externalKey), [firm, bill.externalKey]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [moveTo, setMoveTo] = useState(addDays(bill.plannedDate, 1));

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(true); setMsg(null);
    try {
      const res = await fn();
      if (!res.ok) throw new Error(res.error || 'Could not save that');
      setMsg(done); onChanged();
    } catch (e: any) { setMsg(e?.message || 'Could not save that'); }
    finally { setBusy(false); }
  };

  const shortLines = (() => {
    if (!data?.orderedItems?.length || !data?.dispatchedItems?.length) return [];
    const final = new Map(data.dispatchedItems.map((i) => [i.name, Number(i.qty) || 0]));
    return data.orderedItems
      .map((i) => ({ name: i.name, ordered: Number(i.qty) || 0, sent: final.get(i.name) ?? 0 }))
      .filter((l) => l.ordered - l.sent > 0.001);
  })();

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <div className="panel-in-right flex h-full w-full max-w-xl flex-col overflow-y-auto p-5"
        style={{ background: 'var(--surface)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words text-lg font-bold" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{bill.retailer}</h2>
            <p className="text-sm" style={{ color: 'var(--text-3)' }}>{bill.voucherNumber}{bill.salesman ? ` · ${bill.salesman}` : ''}</p>
          </div>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>

        {loading && <Loading label="Reading this bill's history…" />}
        {error && <ErrorState error={error} />}

        {data?.plan && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="First meant for" value={0} sub={dmy(data.plan.originalPlannedDate)} />
            <Stat label="Now planned" value={0} sub={dmy(data.plan.plannedDate)} />
            <Stat label="Times pushed" value={data.plan.rollCount} tone={data.plan.rollCount ? 'warn' : 'ink'} />
            <Stat label="Days slipped" value={data.plan.slipDays} tone={data.plan.slipDays > 2 ? 'bad' : 'ink'} />
          </div>
        )}

        {shortLines.length > 0 && (
          <div className="mt-4 rounded-[var(--r-lg)] border p-3" style={{ borderColor: 'var(--warn-line)', background: 'var(--warn-bg)' }}>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>What came off this bill on the way out</h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-3)' }}>
              Tally now only holds the quantity that actually went. This is what the party had ordered.
            </p>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="text-left text-xs" style={{ color: 'var(--text-4)' }}>
                  <th className="py-1 font-semibold">Item</th>
                  <th className="py-1 text-right font-semibold">Ordered</th>
                  <th className="py-1 text-right font-semibold">Sent</th>
                  <th className="py-1 text-right font-semibold">Short</th>
                </tr>
              </thead>
              <tbody>
                {shortLines.map((l) => (
                  <tr key={l.name}>
                    <td className="py-1 pr-2" style={{ color: 'var(--text-2)' }}>{l.name}</td>
                    <td className="py-1 text-right tabular-nums" style={{ color: 'var(--text-3)' }}>{l.ordered}</td>
                    <td className="py-1 text-right tabular-nums" style={{ color: 'var(--text-3)' }}>{l.sent}</td>
                    <td className="py-1 text-right font-semibold tabular-nums" style={{ color: 'var(--bad)' }}>{Math.round((l.ordered - l.sent) * 100) / 100}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {bill.status !== 'DISPATCHED' && bill.status !== 'CANCELLED' && (
          <div className="mt-4 rounded-[var(--r-lg)] border p-3" style={{ borderColor: 'var(--border)' }}>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Move or hold this bill</h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className="text-xs" style={{ color: 'var(--text-3)' }}>
                Reason
                <select className="input mt-1 w-full" value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Pick a reason…</option>
                  <optgroup label="Holding it">
                    {reasons.hold.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                  </optgroup>
                  <optgroup label="Could not send it">
                    {reasons.roll.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                  </optgroup>
                </select>
              </label>
              <label className="text-xs" style={{ color: 'var(--text-3)' }}>
                Note (optional)
                <input className="input mt-1 w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything the next person should know" />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {bill.status === 'HELD'
                ? <button className="btn" disabled={busy} onClick={() => run(() => dispatchBoardRepo.release(firm, bill.externalKey, note), 'Released. It is back in the normal queue.')}>Release the hold</button>
                : <button className="btn" disabled={busy || !reason} onClick={() => run(() => dispatchBoardRepo.hold(firm, bill.externalKey, reason, note), 'Held. It is now planned for a day later.')}>Hold this bill</button>}
              <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-3)' }}>
                Move to
                <input className="input" type="date" value={`${moveTo.slice(0, 4)}-${moveTo.slice(4, 6)}-${moveTo.slice(6, 8)}`}
                  onChange={(e) => setMoveTo(e.target.value.replace(/-/g, ''))} />
              </label>
              <button className="btn-primary" disabled={busy}
                onClick={() => run(() => dispatchBoardRepo.reschedule(firm, bill.externalKey, moveTo, reason || undefined, note), `Moved to ${dmy(moveTo)}.`)}>
                Move it
              </button>
              {bill.needsReason && (
                <button className="btn" disabled={busy || !reason}
                  onClick={() => run(() => dispatchBoardRepo.explain(firm, bill.externalKey, reason, note), 'Thanks — recorded why it slipped.')}>
                  Just record the reason
                </button>
              )}
            </div>
            {msg && (
              <p className="mt-2 flex items-center gap-1.5 text-sm" style={{ color: 'var(--text-2)' }}>
                <SuccessTick size={15} /> {msg}
              </p>
            )}
          </div>
        )}

        {!!data?.events?.length && (
          <div className="mt-4">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Everything that happened to it</h3>
            <ol className="mt-2 space-y-2">
              {data.events.map((e, i) => (
                <li key={i} className="enter flex gap-3 text-sm" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--accent)' }} />
                  <div className="min-w-0">
                    <span className="font-medium" style={{ color: 'var(--text)' }}>{eventText(e.event)}</span>
                    {e.fromDate && e.toDate && e.fromDate !== e.toDate ? <span style={{ color: 'var(--text-3)' }}> — {dmy(e.fromDate)} to {dmy(e.toDate)}</span> : null}
                    {e.reasonLabel ? <span style={{ color: 'var(--text-3)' }}> · {e.reasonLabel}</span> : null}
                    {e.note ? <div className="text-xs" style={{ color: 'var(--text-4)' }}>{e.note}</div> : null}
                    <div className="text-[11px]" style={{ color: 'var(--text-4)' }}>{new Date(e.at).toLocaleString()}{e.author && e.author !== 'system' ? ` · ${e.author}` : ''}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}

function eventText(event: string) {
  switch (event) {
    case 'PLANNED': return 'Planned for dispatch';
    case 'HELD': return 'Held';
    case 'RELEASED': return 'Hold released';
    case 'ROLLED': return 'Did not go out, carried forward';
    case 'RESCHEDULED': return 'Moved by hand';
    case 'EXPLAINED': return 'Reason recorded';
    case 'DISPATCHED': return 'Dispatched';
    case 'CANCELLED': return 'Cancelled in Tally';
    default: return event;
  }
}

export default function DispatchBoardTab() {
  const { firm } = useApp();
  const [picked, setPicked] = useState<BoardBill | null>(null);
  const [nonce, setNonce] = useState(0);
  const { data, loading, error, reload } = useAsync(() => dispatchBoardRepo.board(firm), [firm, nonce]);

  if (firm === '__combined__') {
    return (
      <div className="rounded-[var(--r-lg)] border p-8 text-center" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        <p className="font-semibold" style={{ color: 'var(--text-2)' }}>Pick a single firm to work the dispatch board</p>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-4)' }}>
          A dispatch day belongs to one company's godown and one set of vehicles, so Combined has no board to show.
        </p>
      </div>
    );
  }
  if (loading) return <Loading label="Reading today's dispatch plan…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const refresh = () => setNonce((n) => n + 1);
  const c = data.cards;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="To go today" value={c.todayPlanned} sub={inr(c.todayPlannedValue)} />
        <Stat label="Gone today" value={c.dispatchedToday} sub={inr(c.dispatchedTodayValue)} tone="ok" />
        <Stat label="Held" value={c.todayHeld} tone={c.todayHeld ? 'warn' : 'ink'} />
        <Stat label="Tomorrow" value={c.tomorrowPlanned} sub={inr(c.tomorrowPlannedValue)} tone="info" />
        <Stat label="No reason given" value={c.needsReason} tone={c.needsReason ? 'bad' : 'ink'} />
      </div>

      {data.needsReason.length > 0 && (
        <section className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--bad-line)', background: 'var(--bad-bg)' }}>
          <header className="px-3 py-2">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>These slipped and nobody said why</h3>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              They have already been carried forward so nothing is lost. Open one and record what happened.
            </p>
          </header>
          <div style={{ background: 'var(--surface)' }}>
            {data.needsReason.slice(0, 8).map((b) => <BillRow key={b.externalKey} bill={b} onPick={setPicked} />)}
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Column title="Going out today" when={dmy(data.asOf)} bills={data.today.ready} onPick={setPicked}
          empty="Nothing is planned for today." />
        <Column title="Planned for tomorrow" when={dmy(data.tomorrow)} bills={[...data.next.planned, ...data.next.held]} onPick={setPicked}
          empty="Nothing is planned for tomorrow yet." tone="var(--info)" />
        {(data.today.held.length > 0 || data.today.creditHeld.length > 0) && (
          <Column title="Held today" when={dmy(data.asOf)} bills={[...data.today.held, ...data.today.creditHeld]} onPick={setPicked}
            empty="Nothing held." tone="var(--warn)" />
        )}
        {data.today.dispatched.length > 0 && (
          <Column title="Already gone today" when={dmy(data.asOf)} bills={data.today.dispatched} onPick={setPicked}
            empty="Nothing dispatched yet." tone="var(--ok)" />
        )}
        {data.later.length > 0 && (
          <Column title="Later this week" when={`after ${dmy(data.tomorrow)}`} bills={data.later} onPick={setPicked} empty="" />
        )}
      </div>

      {picked && (
        <BillDrawer firm={firm} bill={picked} reasons={data.reasons}
          onClose={() => setPicked(null)}
          onChanged={() => { refresh(); setPicked(null); }} />
      )}
    </div>
  );
}
