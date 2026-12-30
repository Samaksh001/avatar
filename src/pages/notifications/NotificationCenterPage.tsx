import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { notificationRepo } from '../../data/repositories/iamRepo';
import type { NotificationRow, NotificationKindRow } from '../../types/iam';
import { notificationTargets, type NotificationTarget } from '../../utils/notificationRoutes';
import { OrderPeek } from './OrderPeek';
import { firmTag, repeatText, OLDER_NOTE } from '../../utils/notificationText';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';

const PRIORITY_TONE: Record<string, string> = {
  Low: 'bg-[var(--surface-3)] text-[var(--text-2)]', Normal: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  High: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300', Critical: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
};
const PRIORITY_RANK: Record<string, number> = { Critical: 0, High: 1, Normal: 2, Low: 3 };
const FILTERS = ['Unread', 'All', 'Critical', 'High'] as const;
type Filter = typeof FILTERS[number];

function relTime(iso: string) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export default function NotificationCenterPage() {
  const [showMuted, setShowMuted] = useState(false);
  const firm = useApp((s) => s.firm);
  const { data, loading, error, reload } = useAsync(() => (showMuted ? notificationRepo.listAll() : notificationRepo.list()), [showMuted, firm]);
  const kindsQ = useAsync(() => notificationRepo.kinds(), [firm]);
  const navigate = useNavigate();
  const admin = useAuth((s) => s.user?.role === 'Admin');
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('Unread');
  const [kindFilter, setKindFilter] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [peek, setPeek] = useState<{ orderId: number; firm: string } | null>(null);
  const [kindsOpen, setKindsOpen] = useState(false);
  const [kindBusy, setKindBusy] = useState('');
  const [kindMsg, setKindMsg] = useState<{ kind: string; label: string; muted: boolean } | null>(null);
  const [kindError, setKindError] = useState('');

  const rows = data || [];
  const kinds: NotificationKindRow[] = kindsQ.data?.kinds || [];
  const mutedKinds = kinds.filter((k) => k.muted);
  const mutedUnread = mutedKinds.reduce((s, k) => s + k.unread, 0);
  const counts = useMemo(() => ({
    Unread: rows.filter((n) => n.status === 'Unread').length,
    Critical: rows.filter((n) => n.priority === 'Critical' && n.status === 'Unread').length,
    High: rows.filter((n) => n.priority === 'High' && n.status === 'Unread').length,
  }), [rows]);
  const visible = useMemo(() => {
    let out = rows;
    if (filter === 'Unread') out = out.filter((n) => n.status === 'Unread');
    else if (filter === 'Critical') out = out.filter((n) => n.priority === 'Critical');
    else if (filter === 'High') out = out.filter((n) => n.priority === 'High');
    if (kindFilter) out = out.filter((n) => n.kind === kindFilter);
    return [...out].sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || +new Date(b.createdAt) - +new Date(a.createdAt));
  }, [rows, filter, kindFilter]);

  const markRead = async (id: number) => { await notificationRepo.markRead(id); reload(); };
  const markAllRead = async () => {
    setBulkBusy(true);
    try { await Promise.all(visible.filter((n) => n.status === 'Unread').map((n) => notificationRepo.markRead(n.id))); reload(); }
    finally { setBulkBusy(false); }
  };
  const go = (n: NotificationRow, t: NotificationTarget) => {
    if (n.status === 'Unread') markRead(n.id);
    if (t.type === 'order') setPeek({ orderId: t.orderId, firm: t.firm });
    else navigate(t.to);
  };
  const open = (n: NotificationRow) => {
    const first = notificationTargets(n, { admin })[0];
    if (first) go(n, first);
    else if (n.status === 'Unread') markRead(n.id);
  };
  const setMuted = async (kind: string, label: string, muted: boolean) => {
    setKindBusy(kind); setKindError('');
    try {
      await notificationRepo.setKindMuted(kind, muted);
      setKindMsg({ kind, label, muted });
      kindsQ.reload(); reload();
    } catch (e: any) { setKindError(e?.message || 'Could not save that.'); }
    finally { setKindBusy(''); }
  };

  const openId = Number(params.get('open') || 0);
  useEffect(() => {
    if (!openId || !data) return;
    const n = data.find((r) => r.id === openId);
    if (n) open(n);
    const next = new URLSearchParams(params); next.delete('open'); setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, data]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-xl font-semibold">Notifications</h1><p className="text-sm text-[var(--text-4)]">Each alert opens the order, visit or shop it is about. {firm && firm !== '__combined__' ? `Showing ${firmTag(firm)} alerts and alerts for every company.` : 'Showing every company.'} The same alert again shows once, with how many times.</p></div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {counts.Unread > 0 && <button className="btn-outline text-xs" disabled={bulkBusy} onClick={markAllRead}>{bulkBusy ? 'Marking…' : `Mark ${visible.filter((n) => n.status === 'Unread').length} shown as read`}</button>}
          <button className="btn-outline text-xs" onClick={() => setKindsOpen((v) => !v)}>{kindsOpen ? 'Hide kinds' : 'Choose which alerts to see'}</button>
        </div>
      </div>

      {kindMsg && (
        <div className="flex flex-wrap items-center gap-2 rounded bg-[var(--accent-soft)] px-3 py-2 text-xs">
          <span>{kindMsg.muted ? `"${kindMsg.label}" alerts are muted. Old ones are kept.` : `"${kindMsg.label}" alerts show again.`}</span>
          <button className="btn-ghost text-xs" disabled={!!kindBusy} onClick={() => setMuted(kindMsg.kind, kindMsg.label, !kindMsg.muted)}>Undo</button>
          <button className="btn-ghost text-xs" onClick={() => setKindMsg(null)}>OK</button>
        </div>
      )}
      {kindError && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{kindError}</div>}

      {kindsOpen && (
        <div className="card p-0">
          <div className="border-b border-[var(--border)] px-4 py-2 text-xs text-[var(--text-3)]">
            Muted alerts stay saved; they just leave your list and the bell count. Use "Show muted too" to see them.
          </div>
          {kindsQ.loading && <Loading />}
          {kindsQ.error && <ErrorState error={kindsQ.error} onRetry={kindsQ.reload} />}
          {kinds.map((k) => (
            <div key={k.key} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2 text-sm last:border-0">
              <button className="min-w-0 flex-1 text-left hover:underline" onClick={() => { setKindFilter(k.key); setFilter('All'); if (k.muted) setShowMuted(true); }}>
                <span className="font-medium">{k.label}</span>
                <span className="ml-2 text-xs text-[var(--text-4)]">{k.total} in all · {k.unread} unread{k.mutedByDefault ? ' · muted at first' : ''}</span>
              </button>
              <button className={k.muted ? 'btn-outline text-xs' : 'btn-ghost text-xs'} disabled={kindBusy === k.key} onClick={() => setMuted(k.key, k.label, !k.muted)}>
                {kindBusy === k.key ? 'Saving…' : k.muted ? 'Muted · Show again' : 'Mute'}
              </button>
            </div>
          ))}
          {kindsQ.data && kinds.length === 0 && <p className="p-4 text-center text-sm text-[var(--text-4)]">No alerts yet.</p>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((f) => {
          const badge = f === 'Unread' ? counts.Unread : f === 'Critical' ? counts.Critical : f === 'High' ? counts.High : 0;
          return (
            <button key={f} onClick={() => setFilter(f)} className={`chip cursor-pointer text-xs ${filter === f ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>
              {f}{badge > 0 ? ` (${badge})` : ''}
            </button>
          );
        })}
        {kinds.length > 0 && (
          <select className="input text-xs" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="">Every kind</option>
            {kinds.map((k) => <option key={k.key} value={k.key}>{k.label} ({k.total}){k.muted ? ' · muted' : ''}</option>)}
          </select>
        )}
        <label className="ml-1 flex cursor-pointer items-center gap-1 text-xs text-[var(--text-3)]">
          <input type="checkbox" checked={showMuted} onChange={(e) => setShowMuted(e.target.checked)} />
          Show muted and older{mutedUnread > 0 && !showMuted ? ` (${mutedUnread} muted unread)` : ''}
        </label>
      </div>
      {!showMuted && <p className="text-xs text-[var(--text-4)]">{OLDER_NOTE}</p>}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="card overflow-hidden p-0">
          {visible.length === 0 && <p className="p-6 text-center text-sm text-[var(--text-4)]">{filter === 'Unread' && !kindFilter ? "You're all caught up." : 'No notifications match this filter.'}</p>}
          {visible.map((n) => {
            const targets = notificationTargets(n, { admin });
            return (
              <div key={n.id}
                className={`flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3 last:border-0 ${targets.length ? 'cursor-pointer hover:bg-[var(--surface-2)]' : ''} ${n.status === 'Unread' ? 'bg-[var(--accent-soft)]' : ''}`}
                onClick={() => open(n)}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`chip text-[11px] ${PRIORITY_TONE[n.priority] || ''}`}>{n.priority}</span>
                    <span className="font-medium">{n.title}</span>
                    {(n.kindLabel || n.module) && <span className="text-xs text-[var(--text-4)]">· {n.kindLabel || n.module}</span>}
                    {n.muted && <span className="chip border border-[var(--border)] text-[11px] text-[var(--text-4)]">muted</span>}
                  </div>
                  {n.party && <p className="mt-0.5 text-sm font-medium text-[var(--text-2)]">{n.party}</p>}
                  {n.message && <p className="mt-0.5 text-sm text-[var(--text-3)]">{n.message}</p>}
                  {n.done && <p className="mt-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">{n.done}</p>}
                  <p className="mt-0.5 text-xs text-[var(--text-4)]">{[relTime(n.createdAt), repeatText(n), n.firm ? firmTag(n.firm) : ''].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                  {targets.map((t) => (
                    <button key={t.label} className="btn-outline text-xs" onClick={() => go(n, t)}>{t.label}</button>
                  ))}
                  {n.status === 'Unread' && <button className="btn-ghost text-xs" onClick={() => markRead(n.id)}>Mark read</button>}
                  {n.kind && !n.muted && (
                    <button className="btn-ghost text-xs text-[var(--text-4)]" disabled={kindBusy === n.kind} title="Stop showing alerts of this kind. You can undo it."
                      onClick={() => setMuted(n.kind!, n.kindLabel || n.title, true)}>Mute this kind</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {peek && <OrderPeek orderId={peek.orderId} firm={peek.firm} onClose={() => setPeek(null)} />}
    </div>
  );
}
