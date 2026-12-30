import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconBell } from '../components/ui/Icons';
import { BottomSheet, EmptyState } from '../mobile/ui';
import { messageTime } from '../utils/format';
import { api, getToken, type RetailerNotice } from './api';
import { useLang } from './lang';

const SEEN = 'avatar.retailer.noticesSeen';
const readSeen = () => { try { return Number(localStorage.getItem(SEEN)) || 0; } catch { return 0; } };

interface NativeNotify { registerNotifications?: (path: string, token: string, seenId: number) => void; unregisterNotifications?: () => void }
const native = () => (window as unknown as { AvatarNative?: NativeNotify }).AvatarNative;

export function registerPhoneNotifications(seenId = readSeen()) {
  const token = getToken();
  try { if (token) native()?.registerNotifications?.('/api/retailer/notifications', token, seenId); } catch {  }
}
export function unregisterPhoneNotifications() {
  try { native()?.unregisterNotifications?.(); } catch {  }
}

export function NoticeBell() {
  const nav = useNavigate();
  const { t, line } = useLang();
  const [rows, setRows] = useState<RetailerNotice[]>([]);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  const load = useCallback(() => { api.notifications().then((r) => setRows(r.rows)).catch(() => {}); }, []);
  useEffect(() => {
    load();
    registerPhoneNotifications();
    const timer = window.setInterval(load, 5 * 60_000);
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onShow); };
  }, [load]);
  const list = rows.filter((r, i) => rows.findIndex((x) => x.title === r.title && x.body === r.body) === i);
  const unread = list.filter((r) => r.id > seen).length;
  const [seenAtOpen, setSeenAtOpen] = useState(seen);
  function show() {
    setSeenAtOpen(seen);
    setOpen(true);
    const top = rows.reduce((m, r) => Math.max(m, r.id), seen);
    try { localStorage.setItem(SEEN, String(top)); } catch {  }
    setSeen(top);
    registerPhoneNotifications(top);
  }
  return (
    <>
      <button type="button" onClick={show} aria-label={unread ? t('{n} new messages', { n: unread }) : t('Messages')}
        className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--text-3)] active:bg-[var(--surface-3)] after:absolute after:-inset-1 after:rounded-full after:content-['']">
        <IconBell />
        {unread > 0 && <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--bad)] px-1 text-[10px] font-bold text-white">{unread}</span>}
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={t('Messages from Avatar')}>
        {list.length === 0 ? <EmptyState title={t('No messages yet')} sub={t('News, offers, replies and order updates from Avatar show here.')} /> : (
          <div className="space-y-2.5">{list.map((r) => {
            const fresh = r.id > seenAtOpen;
            const ours = line(r.title) !== r.title;
            const kind = /reply|chat/i.test(r.title) || r.link === '/r/chat' ? 'chat' : /^complaint\b/i.test(r.title) || r.link === '/r/help' ? 'complaint' : /^order\b|dispatch|bill/i.test(r.title) ? 'order' : /offer|scheme|%|off\b/i.test(`${r.title} ${r.body}`) ? 'offer' : 'news';
            const icon = { chat: '💬', offer: '🏷️', order: '📦', complaint: '🛠️', news: '✨' }[kind];
            const go = r.link ? () => { setOpen(false); nav(r.link!); } : undefined;
            return (
              <button key={r.id} type="button" onClick={go} disabled={!go}
                className={`flex w-full items-start gap-3 rounded-[var(--r-xl)] border p-3.5 text-left ${fresh ? 'border-[var(--accent-line)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--surface)]'} ${go ? 'active:opacity-80' : ''}`}>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--surface)] text-[18px] shadow-[var(--sh-1)]" aria-hidden>{icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-[14.5px] font-bold leading-snug text-[var(--text)]">{line(r.title)}</span>
                    {fresh && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" aria-label={t('New')} />}
                  </span>
                  <span className="mt-0.5 block whitespace-pre-line text-[13.5px] leading-snug text-[var(--text-2)]">{ours ? line(r.body) : r.body}</span>
                  <span className="mt-1.5 flex items-center justify-between text-[11.5px] text-[var(--text-4)]"><span>{messageTime(r.created_at)}</span>{go && <span className="font-semibold text-[var(--accent-text)]">{t('Open →')}</span>}</span>
                </span>
              </button>
            );
          })}</div>
        )}
      </BottomSheet>
    </>
  );
}
