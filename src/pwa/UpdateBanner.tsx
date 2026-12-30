import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { usePwa } from './register';

export function UpdateBanner() {
  const updateAvailable = usePwa((s) => s.updateAvailable);
  const applyUpdate = usePwa((s) => s.applyUpdate);
  const [reloading, setReloading] = useState(false);
  const location = useLocation();
  const seenAt = useRef<string | null>(null);

  useEffect(() => {
    if (!updateAvailable) { seenAt.current = null; return; }
    const here = location.pathname + location.search;
    if (seenAt.current === null) { seenAt.current = here; return; }
    if (seenAt.current !== here && !reloading) { setReloading(true); applyUpdate(); }
  }, [updateAvailable, location.pathname, location.search, applyUpdate, reloading]);

  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-[100] flex items-center justify-center px-3"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 12px)' }}
    >
      <div className="card m-2 flex w-full max-w-md items-center gap-3 border-brand-300 bg-[var(--surface)] p-3 shadow-pop dark:border-brand-800">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-bold text-ink-800 dark:text-ink-100">Update available</div>
          <div className="text-[11px] text-ink-500 dark:text-ink-400">A new version is ready. Reload to apply it — any unsaved offline drafts are kept.</div>
        </div>
        <button
          type="button"
          disabled={reloading}
          onClick={() => { setReloading(true); applyUpdate(); }}
          className="btn-primary shrink-0 disabled:opacity-60"
        >
          {reloading ? 'Reloading…' : 'Reload'}
        </button>
      </div>
    </div>
  );
}
