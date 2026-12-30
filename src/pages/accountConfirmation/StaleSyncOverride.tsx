import React, { useState } from 'react';

export const isStaleSyncError = (e: any) => e?.code === 'stale_sync' || /brought in from tally|freshness threshold/i.test(String(e?.message || e?.error || ''));

export function StaleSyncOverride({ message, busy, onGo }: { message: string; busy: boolean; onGo: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="mt-2 rounded-[var(--r-md)] border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
      <p>{message}</p>
      <label className="mt-2 block font-medium" htmlFor="stale-reason">Why go ahead now?</label>
      <input id="stale-reason" className="input mt-1 w-full text-sm" value={reason} maxLength={300}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. The office PC is off and the shop wants its statement today" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-outline text-xs" disabled={busy || !reason.trim()} onClick={() => onGo(reason.trim())}>
          {busy ? 'Making the statement…' : 'Go ahead with older figures'}
        </button>
        <span className="text-[11px] opacity-80">The statement notes that its figures could not be checked as fresh. Your reason is kept with it.</span>
      </div>
    </div>
  );
}
