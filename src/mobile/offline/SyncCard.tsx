import React from 'react';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { syncEverything, useFullSync } from './fullSync';

function when(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `today ${time}` : `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${time}`;
}

export function SyncCard() {
  const { firm } = useApp();
  const { user } = useAuth();
  const { running, done, total, lastAt, failed, shops, shopsSaved, full } = useFullSync();
  const all = shops > 0 && shopsSaved >= shops;
  const shopLine = !shops ? "A shop's page is saved when you open it." : all ? `All ${shops} shops saved.` : `${shopsSaved} of ${shops} shops saved so far.`;
  if (!user || firm === '__combined__') return null;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-3.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-[var(--text)]">{running ? 'Saving for offline…' : !lastAt ? 'Not saved for offline yet' : shops && !all ? 'Partly saved for offline' : 'Ready for offline'}</div>
          <div className="text-[12px] text-[var(--text-3)]">
            {running ? (shops ? `${shopsSaved} of ${shops} shops saved` : 'Saving your lists') : lastAt ? `Updated ${when(lastAt)}${failed ? ` · ${failed} could not be saved` : ''}. ${shopLine}` : 'Saves your lists and every shop of yours, to use with no internet'}
            {full && <div className="text-[var(--warn)]">This phone is short of space. Free some space to save every shop.</div>}
          </div>
        </div>
        <button type="button" disabled={running} onClick={() => void syncEverything({ userId: user.id, firm })}
          className="shrink-0 rounded-[var(--r-md)] border border-[var(--border)] px-3 py-2 text-[13px] font-semibold text-[var(--accent-text)] disabled:opacity-50">
          {running ? `${pct}%` : 'Sync now'}
        </button>
      </div>
      {running && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]"><div className="h-full bg-[var(--accent)] transition-[width]" style={{ width: `${pct}%` }} /></div>}
    </div>
  );
}
