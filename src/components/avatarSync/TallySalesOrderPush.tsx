import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../app/useAuth';
import { can } from '../../lib/permissions';
import { orderManagementRepo, TallyExportAttempt, TallyExportInfo } from '../../data/repositories/orderManagementRepo';
import type { OrderItemRow, OrderRow, TallyOff } from '../../types/orderManagement';


function blockerOf(order: OrderRow, items: OrderItemRow[]): string | null {
  const unmatched = items.filter((it) => String(it.stock_item_name || '').startsWith('To match: ')).length;
  if (unmatched) return `${unmatched} line${unmatched === 1 ? ' has' : 's have'} no product yet -- pick ${unmatched === 1 ? 'it' : 'them'} above.`;
  const unpriced = items.filter((it) => !(Number(it.rate) > 0)).length;
  if (unpriced) return `${unpriced} line${unpriced === 1 ? ' has' : 's have'} no rate -- press Fill rates above, or type ${unpriced === 1 ? 'it' : 'them'} with Edit. It goes to Tally once every line has one.`;
  if (!['Approved', 'Partially Approved', 'Sent to Dispatch'].includes(order.status)) return 'It goes to Tally once approved.';
  return null;
}

function voucherDay(ymd?: string | null): string {
  const s = String(ymd || '').replace(/[^0-9]/g, '');
  if (s.length !== 8) return '';
  const d = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8))));
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
}
function when(iso?: string | null): string {
  const t = Date.parse(String(iso || ''));
  return Number.isFinite(t) ? new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
}

export function tallyEvidenceLines(order: Pick<OrderRow, 'tally_voucher_number'>, info: TallyExportInfo | null, confirmedFallback?: string | null): { line: string; warning: string | null; note: string | null } {
  const ev = info?.tally || null;
  const seen = ev?.seen || null;
  const type = seen?.voucherType || ev?.voucherType || 'Sales Order';
  const no = seen?.voucherNumber || info?.mirrorVoucherNumber || order.tally_voucher_number || info?.tallyVoucherNumber || '';
  const day = voucherDay(seen?.date || ev?.voucherDate);
  const confirmed = when(ev?.confirmedAt || info?.pushedAt || confirmedFallback);
  const seenAt = when(seen?.lastSeenAt || seen?.lastSyncedAt);
  const line = `In Tally: ${type}${no ? ` ${no}` : ''}${day ? `, dated ${day}` : ''}${confirmed ? ` -- Tally confirmed it at ${confirmed}` : ''}${seenAt ? `; seen again by Sync at ${seenAt}` : ''}.`;
  const checked = Date.parse(ev?.indexCheckedAt || '');
  const at = Date.parse(ev?.confirmedAt || '');
  const warning = ev && !seen && Number.isFinite(checked) && Number.isFinite(at) && checked > at
    ? `Sync read Tally's sales orders at ${when(ev.indexCheckedAt)} and did not find this voucher${ev.masterId ? ` (Tally id ${ev.masterId})` : ''}. Check it in Tally before relying on it.`
    : null;
  const note = ev?.optional ? 'It is an optional voucher: Tally lists it under Sales Orders and Optional Vouchers, and its Day Book shows it only when optional vouchers are switched on.' : null;
  return { line, warning, note };
}

const POLL_MS = 4000;
const POLL_FOR_MS = 10 * 60_000;

export function TallySalesOrderPush({ order, items = [], off = null, onExported }: { order: OrderRow; items?: OrderItemRow[]; off?: TallyOff | null; onExported?: () => void }) {
  const { permissions, isCloud } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<TallyExportAttempt[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [progress, setProgress] = useState<{ pickedUp?: boolean; since?: string } | null>(null);
  const pollUntil = useRef(0);
  const [info, setInfo] = useState<TallyExportInfo | null>(null);

  const status = order.tally_export_status;
  const mayRead = can(permissions, 'exportToTally'); // the server gives the list of tries only with this right
  const loadHistory = () => { if (mayRead) orderManagementRepo.tallyExportAttempts(order.id, order.firm).then((r) => setHistory(r.rows || [])).catch(() => {}); };
  useEffect(() => { loadHistory(); }, [order.id, status, mayRead]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (status !== 'Exported') { setInfo(null); return; }
    let stop = false;
    orderManagementRepo.tallyExportInfo(order.id, order.firm).then((r) => { if (!stop) setInfo(r?.ok === false ? null : r); }).catch(() => {});
    return () => { stop = true; };
  }, [order.id, order.firm, status]);

  useEffect(() => {
    if (status !== 'Queued') return;
    pollUntil.current = Date.now() + POLL_FOR_MS;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    if (!isCloud) {
      const reload = () => {
        if (stop) return;
        onExported?.();
        if (Date.now() < pollUntil.current) timer = setTimeout(reload, POLL_MS * 2);
      };
      timer = setTimeout(reload, POLL_MS * 2);
      return () => { stop = true; clearTimeout(timer); };
    }
    const look = async () => {
      try {
        const p = await orderManagementRepo.tallyProgress(order.id, order.firm);
        if (stop) return;
        if (p.state === 'exported' || p.state === 'failed') { onExported?.(); return; }
        setProgress(p.state === 'sending' ? { pickedUp: p.pickedUp, since: p.since } : null);
      } catch {  }
      if (!stop && Date.now() < pollUntil.current) timer = setTimeout(look, POLL_MS);
    };
    look();
    return () => { stop = true; clearTimeout(timer); };
  }, [order.id, order.firm, status, isCloud]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!can(permissions, 'exportToTally')) return status === 'Exported' ? null : (
    <div className="rounded-lg border border-[var(--border)] p-3 text-xs text-[var(--text-3)]"><b className="text-[var(--text-2)]">{status === 'Queued' ? 'On its way to Tally.' : 'Not in Tally yet.'}</b> {status === 'Queued' ? '' : 'Your login cannot send to Tally; the owner can send it from here.'}</div>
  );

  const blocker = blockerOf(order, items);
  const lastError = history.find((a) => a.status === 'failed')?.error_message || null;

  async function send(again = false) {
    setBusy(true); setMessage(null);
    try {
      if (isCloud) {
        const r = await orderManagementRepo.tallySend(order.id, order.firm, again && status === 'Exported' ? { forceReExport: true, forceReason: 'Sent again from the order' } : status === 'Queued' ? { again: true } : undefined);
        if (!r.ok) setMessage(r.error || 'Could not send it to Tally.');
        onExported?.();
      } else {
        const dry = await orderManagementRepo.tallyDryRun(order.id, order.firm);
        const problems = [...(dry?.errors || []), ...(dry?.validationErrors || [])];
        if (dry?.alreadyExported) { onExported?.(); return; }
        if (dry?.ok === false || problems.length) { setMessage(`Tally check: ${problems.map((p: any) => (typeof p === 'string' ? p : p?.message || JSON.stringify(p))).join('; ') || dry?.error || 'refused'}`); return; }
        const r = await orderManagementRepo.tallyPush(order.id, order.firm, again && status === 'Exported' ? { forceReExport: true, forceReason: 'Sent again from the order' } : undefined);
        if (r?.ok === false) setMessage(r.error || 'Tally refused the order.');
        onExported?.();
      }
    } catch (e: any) { setMessage(String(e?.message || e)); }
    finally { setBusy(false); loadHistory(); }
  }

  let line: React.ReactNode;
  let tone = 'var(--text-3)';
  let action: React.ReactNode = null;
  if (status === 'Exported') {
    tone = 'var(--ok)';
    const told = tallyEvidenceLines(order, info, history.find((a) => a.stage === 'push' && a.status === 'success')?.resolved_at);
    line = <>{told.line}{told.note && <span className="block font-normal text-[var(--text-3)]">{told.note}</span>}{told.warning && <span className="block text-[var(--warn)]">{told.warning}</span>}</>;
  } else if (status === 'Queued') {
    tone = 'var(--accent-text)';
    line = !isCloud ? 'Sending… checking Tally. It updates by itself when Tally answers.' : progress?.pickedUp ? 'Sending to Tally -- the office PC is writing it now.' : 'Sending to Tally -- waiting for the office PC to pick it up (usually under a minute).';
    if (off) {
      tone = 'var(--warn)';
      line = `Waiting: the office PC or Tally is off. It will go by itself when it is back.${off.last ? ` Last try ${when(off.last)}.` : ''}`;
    }
    if (progress?.since && Date.now() - Date.parse(progress.since) > 5 * 60_000) {
      line = 'Still waiting for the office PC -- check that it is on and Tally is open.';
      action = <button className="btn-outline text-xs" disabled={busy} onClick={() => send()}>Send again</button>;
    }
  } else if (status === 'Failed') {
    tone = 'var(--bad)';
    line = <>Tally did not take it{lastError ? <>: <span className="font-normal">{lastError}</span></> : '.'}{blocker && <span className="block text-[var(--warn)]">Before sending again: {blocker}</span>}</>;
    action = <button className="btn-primary text-xs" disabled={busy || !!blocker} title={blocker || 'Send this order to Tally again'} onClick={() => send()}>{busy ? 'Sending…' : 'Send to Tally again'}</button>;
  } else {
    line = blocker ? `Not in Tally yet. ${blocker}` : 'Not in Tally yet.';
    action = blocker ? null : <button className="btn-primary text-xs" disabled={busy} onClick={() => send()}>{busy ? 'Sending…' : 'Send to Tally'}</button>;
  }

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]">Tally</div>
          <div className="mt-0.5 font-semibold" style={{ color: tone }}>{line}</div>
        </div>
        {action}
      </div>
      {message && <div className="rounded bg-[var(--bad-bg)] p-2 text-[var(--bad)]">{message}</div>}
      <div>
        <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => { setHistoryOpen((o) => !o); if (!historyOpen) loadHistory(); }}>
          {historyOpen ? 'Hide' : 'Show'} what was sent ({history.length})
        </button>
        {historyOpen && (
          <table className="mt-2 w-full text-left">
            <thead className="text-[var(--text-3)]"><tr><th className="py-0.5 pr-2">When</th><th className="py-0.5 pr-2">Result</th><th className="py-0.5 pr-2">Voucher</th><th className="py-0.5">Tally said</th></tr></thead>
            <tbody>
              {history.filter((a) => a.stage === 'push').map((a) => (
                <tr key={a.id} className="border-t border-[var(--border)]">
                  <td className="py-0.5 pr-2 whitespace-nowrap">{new Date(a.created_at).toLocaleString('en-IN')}</td>
                  <td className="py-0.5 pr-2" style={{ color: a.status === 'success' ? 'var(--ok)' : a.status === 'failed' ? 'var(--bad)' : 'var(--warn)' }}>{a.status === 'success' ? 'In Tally' : a.status === 'failed' ? 'Refused' : 'Unconfirmed'}</td>
                  <td className="py-0.5 pr-2">{a.voucher_number || '—'}</td>
                  <td className="py-0.5 text-[var(--text-3)]">{a.error_message || '—'}</td>
                </tr>
              ))}
              {!history.some((a) => a.stage === 'push') && <tr><td colSpan={4} className="py-2 text-center text-[var(--text-4)]">Nothing sent yet.</td></tr>}
            </tbody>
          </table>
        )}
        {status === 'Exported' && historyOpen && (
          <button className="btn-ghost mt-1 px-1.5 py-0.5 text-[11px] text-[var(--warn)]" disabled={busy}
            onClick={() => { if (window.confirm('This makes a NEW voucher in Tally. Only do it if the one already there is wrong. Send again?')) send(true); }}>
            Send again as a new voucher
          </button>
        )}
      </div>
    </div>
  );
}
