import React, { useContext, useEffect, useState } from 'react';
import { useChecking, useOfflineSavedAt } from './apiCache';
import { useFullSync } from './fullSync';
import { UiWords, type Say } from '../ui';

function when(at: number, say: Say): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return say('today {t}', { t: time });
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${time}`;
}

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function SavedNote({ queued = false }: { queued?: boolean }) {
  const say = useContext(UiWords);
  const online = useOnline();
  const servedAt = useOfflineSavedAt();
  const syncedAt = useFullSync((s) => s.lastAt);
  const checkingAt = useChecking();
  if (online && servedAt == null) return checkingAt == null ? null : (
    <div role="status" className="border-b border-[var(--border-soft)] bg-[var(--surface-2)] px-4 py-1 text-center text-[11.5px] text-[var(--text-3)]">
      {say('Updated {when} · checking for new figures…', { when: when(checkingAt, say) })}
    </div>
  );
  const at = servedAt ?? syncedAt;
  return (
    <div role="status" className="border-b border-[var(--warn-line)] bg-[var(--warn-bg)] px-4 py-1.5 text-center text-[12px] font-medium text-[var(--warn)]">
      <b>{say(online ? 'Cannot reach Avatar' : "You're offline")}</b>
      {at ? say(' — showing what was saved {when}.', { when: when(at, say) }) : say(' — showing what is saved on this phone.')}
      {say(queued ? ' Orders you save go when the network is back.' : ' Placing an order needs the internet.')}
    </div>
  );
}
