import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { syncQueueRepo } from '../../data/repositories/syncQueueRepo';
import type { SyncQueueItem } from '../../types/syncQueue';
import { shop360Href } from '../../components/tasks/AssignTaskModal';
import { OrderPeek } from '../notifications/OrderPeek';

function Kpi({ label, value, tone = 'ink', onClick }: { label: string; value: string | number; tone?: string; onClick?: () => void }) {
  const tones: Record<string, string> = {
    ink: 'text-[var(--text)]', green: 'text-emerald-600 dark:text-emerald-400',
    red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400',
  };
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left ${onClick ? 'cursor-pointer hover:bg-[var(--surface-2)]' : 'cursor-default'}`}>
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tones[tone] || tones.ink}`}>{value}</div>
    </button>
  );
}

const TYPE_LABEL: Record<string, string> = {
  order: 'Order', order_draft_text: 'Order (typed)', visit_start: 'Visit start', visit_end: 'Visit end', note: 'Shop note',
  collection_promise: 'Payment promise', advertisement_request: 'Advertisement request', task_update: 'Task update', task_create: 'New task', dispatch_save: 'Dispatch update',
  attendance_check_in: 'Check in', attendance_check_out: 'Check out',
};
const STATUS_LABEL: Record<string, string> = { Unauthorized: 'Not allowed', Failed: 'Failed', Pending: 'Waiting', Synced: 'Went through', Discarded: 'Discarded' };

function parse(json: string | null): any { try { return json ? JSON.parse(json) : null; } catch { return null; } }
function orderIdOf(r: SyncQueueItem): number | null {
  if (r.entity_type !== 'order' && r.entity_type !== 'order_draft_text') return null;
  const res = parse(r.result_json);
  const id = Number(res?.id ?? res?.createdOrder?.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}
function shopOf(r: SyncQueueItem): string {
  const p = parse(r.payload_json);
  return String(p?.retailerLedgerName || p?.retailer_ledger_name || '').trim();
}

const RETRYABLE = ['Failed', 'Unauthorized', 'Pending'];

type Section = 'action' | 'clash' | 'pending' | 'orders' | 'discarded';

function QueueTable({ id, title, hint, rows, busy, onRetry, onDiscard, onOpenOrder, discardLabel = 'Discard' }: {
  id: Section; title: string; hint?: string; rows: SyncQueueItem[]; busy: number | null;
  onRetry?: (r: SyncQueueItem) => void; onDiscard?: (r: SyncQueueItem) => void; onOpenOrder: (r: SyncQueueItem, orderId: number) => void; discardLabel?: string;
}) {
  return (
    <div id={`sq-${id}`} className="card overflow-hidden p-0">
      <div className="px-3 py-2">
        <div className="text-sm font-semibold">{title} ({rows.length})</div>
        {hint && <div className="text-xs text-[var(--text-4)]">{hint}</div>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">When</th><th className="px-2 py-2">What</th><th className="px-2 py-2">Shop</th><th className="px-2 py-2">Sent by</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Detail</th><th className="px-2 py-2 text-right">Action</th>
          </tr></thead>
          <tbody>{rows.slice(0, 100).map((r) => {
            const orderId = orderIdOf(r);
            const shop = shopOf(r);
            return (
              <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5 text-xs">{new Date(r.created_at).toLocaleString('en-IN')}</td>
                <td className="px-2 py-1.5 text-xs">{TYPE_LABEL[r.entity_type] || r.entity_type}</td>
                <td className="px-2 py-1.5 text-xs">{shop || '—'}</td>
                <td className="px-2 py-1.5 text-xs">{r.user_name || '—'}</td>
                <td className="px-2 py-1.5 text-xs">{STATUS_LABEL[r.status] || r.status}</td>
                <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">
                  {r.error || r.conflict_reason || '—'}
                  {r.discarded_at && <div className="text-[var(--text-3)]">Discarded by {r.discarded_by || 'office'} · {new Date(r.discarded_at).toLocaleString('en-IN')}{r.discard_note ? ` · ${r.discard_note}` : ''}</div>}
                  {r.retried_at && !r.discarded_at && <div className="text-[var(--text-3)]">Tried again by {r.retried_by || 'office'} · {new Date(r.retried_at).toLocaleString('en-IN')}</div>}
                </td>
                <td className="px-2 py-1.5">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {orderId && r.firm && <button className="btn-outline text-xs" onClick={() => onOpenOrder(r, orderId)}>Open order</button>}
                    {shop && r.firm && <Link className="btn-ghost text-xs" to={shop360Href(r.firm, shop, orderId ? 'Orders & Dispatch' : undefined)}>Open shop</Link>}
                    {onRetry && RETRYABLE.includes(r.status) && !r.discarded_at && (
                      <button className="btn-outline text-xs" disabled={busy === r.id} onClick={() => onRetry(r)}>{busy === r.id ? 'Trying…' : 'Retry'}</button>
                    )}
                    {onDiscard && !r.discarded_at && (
                      <button className="btn-ghost text-xs text-red-600 dark:text-red-400" disabled={busy === r.id} onClick={() => onDiscard(r)}>{discardLabel}</button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}</tbody>
        </table>
        {rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">None.</div>}
        {rows.length > 100 && <div className="px-3 py-2 text-xs text-[var(--text-4)]">Showing the newest 100 of {rows.length}.</div>}
      </div>
    </div>
  );
}

export default function SyncQueuePage() {
  const { firm } = useApp();
  const { data, loading, error, reload } = useAsync(() => syncQueueRepo.reports(firm), [firm]);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [peek, setPeek] = useState<{ orderId: number; firm: string } | null>(null);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  const unauthorized = data.unauthorizedSync || [];
  const needsRows = [...data.failedSync, ...unauthorized].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const needsAction = c.needsAction ?? (c.failed + (c.unauthorized || 0) + c.conflicts);
  const jump = (s: Section) => document.getElementById(`sq-${s}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const retry = async (r: SyncQueueItem) => {
    setBusy(r.id); setMsg(null);
    try {
      const out = await syncQueueRepo.retry(r.id);
      const status = out.row?.status || out.status;
      if (status === 'Synced') setMsg({ tone: 'ok', text: `${TYPE_LABEL[r.entity_type] || r.entity_type} went through.` });
      else setMsg({ tone: 'bad', text: out.error || out.row?.error || `Still not through (${STATUS_LABEL[status || ''] || status || 'unknown'}).` });
      reload();
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || 'Retry failed.' }); }
    finally { setBusy(null); }
  };
  const discard = async (r: SyncQueueItem) => {
    const what = `${TYPE_LABEL[r.entity_type] || r.entity_type}${shopOf(r) ? ` for ${shopOf(r)}` : ''} from ${r.user_name || 'a phone'}`;
    const clash = r.status === 'Synced';
    const note = window.prompt(clash
      ? `Clear this clash? ${what}.\nThe row is kept and marked as checked. Nothing is deleted.\n\nOptional note:`
      : `Discard ${what}?\nIt will not be tried again. The row is kept and marked as discarded. Nothing is deleted.\n\nOptional note:`, '');
    if (note === null) return;
    setBusy(r.id); setMsg(null);
    try {
      const out = await syncQueueRepo.discard(r.id, note.trim());
      setMsg(out.ok ? { tone: 'ok', text: clash ? 'Marked as checked.' : 'Discarded. The row is kept below under Discarded.' } : { tone: 'bad', text: out.error || 'Could not discard.' });
      reload();
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || 'Could not discard.' }); }
    finally { setBusy(null); }
  };
  const openOrder = (r: SyncQueueItem, orderId: number) => setPeek({ orderId, firm: r.firm || firm });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Offline Sync Queue</h1>
        <p className="text-sm text-[var(--text-4)]">Orders, visits and notes the phone app saved while offline and sent later. Each one goes through the same steps as on the PC. Retry or discard the ones that did not go through.</p>
      </div>
      {msg && <div className={`rounded p-2 text-xs ${msg.tone === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300'}`}>{msg.text}</div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <Kpi label="Need a look" value={needsAction} tone={needsAction > 0 ? 'red' : 'ink'} onClick={() => jump('action')} />
        <Kpi label="Failed" value={c.failed} tone={c.failed > 0 ? 'red' : 'ink'} onClick={() => jump('action')} />
        <Kpi label="Not allowed" value={c.unauthorized || 0} tone={(c.unauthorized || 0) > 0 ? 'red' : 'ink'} onClick={() => jump('action')} />
        <Kpi label="Clashes" value={c.conflicts} tone={c.conflicts > 0 ? 'amber' : 'ink'} onClick={() => jump('clash')} />
        <Kpi label="Waiting" value={c.pending} tone="amber" onClick={() => jump('pending')} />
        <Kpi label="Went through" value={c.synced} tone="green" onClick={() => jump('orders')} />
        <Kpi label="Discarded" value={c.discarded || 0} onClick={() => jump('discarded')} />
      </div>
      <QueueTable id="action" title="Did not go through" hint="Retry runs it again as the person who sent it. Discard stops it for good (the row is kept)."
        rows={needsRows} busy={busy} onRetry={retry} onDiscard={discard} onOpenOrder={openOrder} />
      <QueueTable id="clash" title="Clashes" hint="Sent twice, or changed on the PC first. Open the order to check it, then mark it checked."
        rows={data.conflictLog} busy={busy} onDiscard={discard} onOpenOrder={openOrder} discardLabel="Mark checked" />
      <QueueTable id="pending" title="Waiting to go through" rows={data.pendingSync} busy={busy} onRetry={retry} onDiscard={discard} onOpenOrder={openOrder} />
      <QueueTable id="orders" title="Orders from phones" rows={data.offlineOrders} busy={busy} onOpenOrder={openOrder} />
      <QueueTable id="discarded" title="Discarded" hint="Kept for the record. Nothing here is tried again." rows={data.discardedSync || []} busy={busy} onOpenOrder={openOrder} />
      {peek && <OrderPeek orderId={peek.orderId} firm={peek.firm} onClose={() => setPeek(null)} />}
    </div>
  );
}
