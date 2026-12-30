import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { useAuth } from '../../app/useAuth';
import { phoneNotificationTargets } from '../../utils/notificationRoutes';
import { notificationRepo } from '../../data/repositories/iamRepo';
import type { NotificationRow } from '../../types/iam';
import {
  BigButton, BottomSheet, EmptyState, FilterChips, InlineError, MCard,
  Pill, SearchBar, Skeleton, Tone,
} from '../ui';
import { messageTime } from '../../utils/format';
import { useRegisterRefresh } from '../usePullToRefresh';
import { haptic } from '../haptics';
import { firmTag, repeatText, OLDER_NOTE } from '../../utils/notificationText';
import { useApp } from '../../app/store';

type Filter = 'all' | 'unread' | 'high' | 'orders' | 'field' | 'tasks';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'high', label: 'High priority' },
  { key: 'orders', label: 'Orders' },
  { key: 'field', label: 'Field & dispatch' },
  { key: 'tasks', label: 'Tasks' },
];
const PRIO_TONE: Record<string, Tone> = { Critical: 'red', High: 'red', Normal: 'blue', Low: 'ink' };

function unavailableNote(notification: NotificationRow): string {
  return notification.entityType === 'wa_conversation'
    ? 'WhatsApp conversation handover is currently available in the desktop workspace only.'
    : '';
}

function matchesFilter(notification: NotificationRow, filter: Filter): boolean {
  if (filter === 'unread') return notification.status === 'Unread';
  if (filter === 'high') return notification.priority === 'High' || notification.priority === 'Critical';
  if (filter === 'orders') return notification.module === 'Orders' || notification.entityType === 'order';
  if (filter === 'field') return ['Field Force', 'Dispatch', 'Shortage'].includes(notification.module || '');
  if (filter === 'tasks') return notification.module === 'Task' || notification.entityType === 'task';
  return true;
}

function shareText(notification: NotificationRow): string {
  const parts = [notification.title, notification.message, notification.firm ? `Firm: ${notification.firm}` : '']
    .filter(Boolean);
  return parts.join('\n');
}

export default function Notifications() {
  const navigate = useNavigate();
  const { user, permissions } = useAuth();
  const canApprove = user?.role === 'Admin' || !!permissions?.approveOrders;
  const [showMuted, setShowMuted] = useState(false);
  const firm = useApp((s) => s.firm);
  const { data, loading, error, reload } = useAsync(() => (showMuted ? notificationRepo.listAll() : notificationRepo.list()), [showMuted, firm]);
  const [muteMsg, setMuteMsg] = useState<{ kind: string; label: string; muted: boolean } | null>(null);
  const [sp] = useSearchParams();
  const askedFilter = sp.get('filter') as Filter | null;
  const [filter, setFilter] = useState<Filter>(askedFilter && ['unread', 'high', 'orders', 'field', 'tasks'].includes(askedFilter) ? askedFilter : 'all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<NotificationRow | null>(null);
  const [busy, setBusy] = useState<number | 'all' | null>(null);
  const [actionError, setActionError] = useState('');
  const [shareStatus, setShareStatus] = useState('');

  const notifications = data || [];
  const unread = notifications.filter((notification) => notification.status === 'Unread');
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return notifications.filter((notification) => {
      if (!matchesFilter(notification, filter)) return false;
      if (!query) return true;
      return [notification.title, notification.message, notification.module, notification.firm, notification.party, notification.kindLabel]
        .some((value) => String(value || '').toLowerCase().includes(query));
    });
  }, [filter, notifications, search]);

  useRegisterRefresh(reload);

  async function markRead(notification: NotificationRow) {
    if (notification.status !== 'Unread') return;
    haptic();
    setBusy(notification.id);
    setActionError('');
    try {
      await notificationRepo.markRead(notification.id);
      setSelected((current) => current?.id === notification.id ? { ...current, status: 'Read', readAt: new Date().toISOString() } : current);
      reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not mark this notification as read.');
    } finally {
      setBusy(null);
    }
  }

  async function markAllRead() {
    if (unread.length === 0) return;
    haptic();
    setBusy('all');
    setActionError('');
    try {
      await Promise.all(unread.map((notification) => notificationRepo.markRead(notification.id)));
      reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Some notifications could not be marked as read.');
      reload();
    } finally {
      setBusy(null);
    }
  }

  async function share(notification: NotificationRow) {
    const text = shareText(notification);
    setShareStatus('');
    try {
      const shareNavigator = navigator as Navigator & { share?: (input: { title?: string; text?: string }) => Promise<void> };
      if (shareNavigator.share) {
        await shareNavigator.share({ title: notification.title, text });
        setShareStatus('Shared');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setShareStatus('Copied');
      } else {
        setShareStatus('Sharing is unavailable in this browser');
      }
    } catch (cause) {
      if ((cause as DOMException)?.name !== 'AbortError') setShareStatus('Could not share');
    }
  }

  async function setKindMuted(kind: string, label: string, muted: boolean) {
    haptic();
    setActionError('');
    try {
      await notificationRepo.setKindMuted(kind, muted);
      setMuteMsg({ kind, label, muted });
      setSelected(null);
      reload();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not save that.');
    }
  }

  const actions = selected ? phoneNotificationTargets(selected, { canApprove }) : [];
  const unavailable = selected ? unavailableNote(selected) : '';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 px-1 text-[12px] text-[var(--text-3)]">
        <span>{unread.length} unread · {notifications.length} total</span>
        <button
          onClick={() => setShowMuted((value) => !value)}
          className="min-h-10 rounded-[var(--r-md)] px-2 font-semibold text-[var(--text-3)]"
        >
          {showMuted ? 'Hide muted and older' : 'Show muted and older'}
        </button>
        <button
          onClick={markAllRead}
          disabled={unread.length === 0 || busy !== null}
          className="min-h-10 rounded-[var(--r-md)] px-2 font-semibold text-[var(--accent-text)] disabled:text-[var(--text-4)]"
        >
          {busy === 'all' ? 'Marking…' : 'Mark all read'}
        </button>
      </div>
      {!showMuted && <div className="px-1 text-[11.5px] text-[var(--text-4)]">{firm && firm !== '__combined__' ? `${firmTag(firm)} and every-company alerts. ` : ''}{OLDER_NOTE}</div>}
      <SearchBar value={search} onChange={setSearch} placeholder="Search notifications…" />
      <FilterChips options={FILTERS} value={filter} onChange={setFilter} />
      {actionError && <InlineError error={actionError} />}
      {muteMsg && (
        <div className="flex items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12.5px] text-[var(--text-2)]">
          <span>{muteMsg.muted ? `"${muteMsg.label}" alerts are muted. Old ones are kept.` : `"${muteMsg.label}" alerts show again.`}</span>
          <button className="min-h-10 shrink-0 px-2 font-semibold text-[var(--accent-text)]" onClick={() => setKindMuted(muteMsg.kind, muteMsg.label, !muteMsg.muted)}>Undo</button>
        </div>
      )}
      {loading ? <Skeleton rows={6} /> : error ? <InlineError error={error} onRetry={reload} /> : rows.length === 0 ? (
        <EmptyState title="No notifications here" sub={search || filter !== 'all' ? 'Try another search or filter.' : 'New alerts will appear here.'} />
      ) : (
        <div className="space-y-2">
          {rows.map((notification) => (
            <MCard
              key={notification.id}
              className={`p-3.5 ${notification.status === 'Unread' ? 'border-l-4 border-l-brand-500' : ''}`}
              onClick={() => { setSelected(notification); setShareStatus(''); setActionError(''); }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-[14px] font-semibold">{notification.title}</div>
                <Pill tone={PRIO_TONE[notification.priority] || 'ink'}>{notification.priority}</Pill>
              </div>
              {notification.party && <div className="mt-0.5 text-[13px] font-medium text-[var(--text-2)]">{notification.party}</div>}
              {notification.message && <div className="mt-1 line-clamp-2 text-[12.5px] text-[var(--text-3)]">{notification.message}</div>}
              {notification.done && <div className="mt-1 text-[12px] font-semibold text-[var(--ok)]">{notification.done}</div>}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--text-4)]">
                {firmTag(notification.firm) && <span className="font-semibold text-[var(--text-3)]">{firmTag(notification.firm)}</span>}
                {(notification.kindLabel || notification.module) && <span>{notification.kindLabel || notification.module}</span>}
                {notification.muted && <span>· muted</span>}
                <span>{messageTime(notification.createdAt)}</span>
                {repeatText(notification) && <span>· {repeatText(notification)}</span>}
                {notification.status === 'Unread' && <span className="ml-auto font-semibold text-[var(--accent-text)]">Unread</span>}
              </div>
            </MCard>
          ))}
        </div>
      )}

      <BottomSheet open={!!selected} onClose={() => setSelected(null)} title={selected?.title || 'Notification'}>
        {selected && (
          <div className="space-y-4 py-1 text-[13px]">
            <div className="flex flex-wrap gap-2">
              <Pill tone={PRIO_TONE[selected.priority] || 'ink'}>{selected.priority}</Pill>
              <Pill>{selected.status}</Pill>
              {selected.broadcast && <Pill tone="blue">Team notice</Pill>}
            </div>
            {selected.party && <p className="text-[14px] font-semibold text-[var(--text-2)]">{selected.party}</p>}
            {selected.message && <p className="whitespace-pre-wrap text-[14px] leading-6 text-[var(--text-2)]">{selected.message}</p>}
            {selected.done && <p className="text-[13px] font-semibold text-[var(--ok)]">{selected.done}</p>}
            <div className="space-y-1 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12px] text-[var(--text-3)]">
              {selected.module && <div><span className="font-semibold text-[var(--text-2)]">Module:</span> {selected.module}</div>}
              {selected.firm && <div><span className="font-semibold text-[var(--text-2)]">Firm:</span> {selected.firm}</div>}
              <div><span className="font-semibold text-[var(--text-2)]">Received:</span> {new Date(selected.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</div>
              {repeatText(selected) && <div><span className="font-semibold text-[var(--text-2)]">Came:</span> {repeatText(selected)}</div>}
            </div>
            {unavailable && (
              <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-3 text-[12px] text-[var(--warn)]">
                {unavailable}
              </div>
            )}
            {shareStatus && <div className="text-center text-[12px] font-semibold text-[var(--text-3)]">{shareStatus}</div>}
            <div className="space-y-2">
              {selected.status === 'Unread' && (
                <BigButton tone="ghost" onClick={() => markRead(selected)} disabled={busy !== null}>
                  {busy === selected.id ? 'Marking…' : 'Mark as read'}
                </BigButton>
              )}
              {actions.map((action, index) => (
                <BigButton key={action.to} tone={index === 0 ? 'primary' : 'ghost'} onClick={() => { markRead(selected); setSelected(null); navigate(action.to); }}>{action.label}</BigButton>
              ))}
              <BigButton tone="ghost" onClick={() => share(selected)}>Share notification</BigButton>
              {selected.kind && !selected.muted && (
                <BigButton tone="ghost" onClick={() => setKindMuted(selected.kind!, selected.kindLabel || selected.title, true)}>Mute alerts like this</BigButton>
              )}
              {selected.kind && selected.muted && (
                <BigButton tone="ghost" onClick={() => setKindMuted(selected.kind!, selected.kindLabel || selected.title, false)}>Show alerts like this again</BigButton>
              )}
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
