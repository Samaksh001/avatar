import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationRepo } from '../../data/repositories/iamRepo';
import { useAuth } from '../../app/useAuth';
import type { NotificationRow } from '../../types/iam';
import { notificationRoute, notificationTargets } from '../../utils/notificationRoutes';
import { firmTag, repeatText } from '../../utils/notificationText';
import { useApp } from '../../app/store';

function relTime(iso: string) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}
const PRIORITY_DOT: Record<string, string> = { Low: 'bg-[var(--text-4)]', Normal: 'bg-blue-400', High: 'bg-amber-500', Critical: 'bg-red-500' };

export function NotificationBell() {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const firm = useApp((s) => s.firm);
  const admin = useAuth((s) => s.user?.role === 'Admin');

  const load = () => notificationRepo.list().then(setItems).catch(() => {});
  useEffect(() => {
    load();
    const look = () => { if (document.visibilityState === 'visible') load(); };
    const t = setInterval(look, 60000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firm]);

  const unread = items.filter((n) => n.status === 'Unread').length;
  const markRead = async (n: NotificationRow) => { if (n.status === 'Unread') { await notificationRepo.markRead(n.id); load(); } };
  const open2 = (n: NotificationRow) => {
    markRead(n);
    setOpen(false);
    const first = notificationTargets(n, { admin })[0];
    if (first) nav(first.type === 'order' ? `/notifications?open=${n.id}` : first.to);
    else { const route = notificationRoute(n.module); if (route) nav(route); }
  };

  return (
    <div className="relative">
      <button className="btn-ghost relative" title="Notifications" onClick={() => setOpen((o) => !o)}>
        🔔
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full z-20 mt-1 max-h-96 w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-pop">
            <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">Notifications</div>
            {items.length === 0 && <p className="p-4 text-center text-xs text-[var(--text-4)]">No notifications yet.</p>}
            {items.slice(0, 20).map((n) => (
              <button key={n.id} onClick={() => open2(n)} className={`flex w-full gap-2 border-b border-[var(--border)] px-3 py-2 text-left last:border-0 hover:bg-[var(--surface-2)] ${n.status === 'Unread' ? 'bg-[var(--accent-soft)]' : ''}`}>
                <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${PRIORITY_DOT[n.priority] || 'bg-[var(--text-4)]'}`} />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-xs font-medium">{n.title}</span>
                  {n.message && <span className="block truncate text-xs text-[var(--text-3)]">{n.message}</span>}
                  <span className="block text-[10px] text-[var(--text-4)]">{[firmTag(n.firm), n.kindLabel || n.module || 'System', relTime(n.createdAt), repeatText(n)].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            ))}
            <button onClick={() => { setOpen(false); nav('/notifications'); }} className="block w-full border-t border-[var(--border)] px-3 py-2 text-center text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--surface-2)]">View all notifications</button>
          </div>
        </>
      )}
    </div>
  );
}
