import React from 'react';
import { IconAlert, IconRefresh } from '../ui/Icons';
import { useAuth } from '../../app/useAuth';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16" role="status" aria-live="polite">
      <span className="current-track w-40" aria-hidden />
      <span className="text-sm" style={{ color: 'var(--text-4)' }}>{label}</span>
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="card overflow-hidden p-0" role="status" aria-live="polite" aria-label="Loading table">
      <div className="current-track" aria-hidden />
      <div className="p-3">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="enter flex items-center gap-3 border-b py-2.5 last:border-0"
            style={{ borderColor: 'var(--border-soft, var(--border))', ['--enter-i' as any]: Math.min(r, 12) }}>
            {Array.from({ length: cols }).map((__, c) => (
              <span key={c} className="skeleton h-3.5" style={{ flex: c === 0 ? 2.4 : 1, opacity: 1 - c * 0.08 }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardSkeleton({ count = 4, height = 84 }: { count?: number; height?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-live="polite" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skeleton enter" style={{ height, borderRadius: 14, ['--enter-i' as any]: i }} />
      ))}
    </div>
  );
}

export const isBooksLoading = (error: string) => /books are loading|loading after a restart/i.test(String(error || ''));
const devHint = (error: string) => typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname) && /failed to fetch|networkerror|econnrefused/i.test(String(error || ''));
const RETRY_MS = 15_000;
const MAX_TRIES = 24; 

export function ErrorState({ error, onRetry }: { error: string; onRetry?: () => void }) {
  const { isCloud } = useAuth();
  const loading = isBooksLoading(error);
  const tries = React.useRef(0);
  React.useEffect(() => {
    if (!loading || !onRetry || tries.current >= MAX_TRIES) return undefined;
    const t = window.setTimeout(() => { tries.current += 1; onRetry(); }, RETRY_MS);
    return () => window.clearTimeout(t);
  }, [loading, onRetry, error]);
  if (loading) {
    return (
      <div className="card flex flex-col items-center gap-3 p-10 text-center" role="status" aria-live="polite">
        <IconRefresh className="animate-spin text-[var(--text-3)]" width={24} height={24} />
        <div>
          <p className="font-semibold text-[var(--text)]">Getting the latest Tally books ready</p>
          <p className="mt-1 max-w-md text-sm text-[var(--text-3)]">This happens for a minute or two after an update or a Tally sync. This page fills in by itself.</p>
        </div>
        {onRetry && <button className="btn-outline" onClick={onRetry}><IconRefresh /> Try now</button>}
      </div>
    );
  }
  return (
    <div className="card flex flex-col items-center gap-3 p-10 text-center">
      <IconAlert className="text-red-500" width={28} height={28} />
      <div>
        <p className="font-semibold text-[var(--text)]">Could not load data</p>
        <p className="mt-1 max-w-md text-sm text-[var(--text-3)]">{error}</p>
        {!isCloud && devHint(error) && <p className="mt-1 text-xs text-[var(--text-4)]">The app is not running on this PC now. Start it again the way you always open it, then press Retry.</p>}
      </div>
      {onRetry && <button className="btn-outline" onClick={onRetry}><IconRefresh /> Retry</button>}
    </div>
  );
}

export function EmptyState({ title = 'No data', message }: { title?: string; message?: string }) {
  return (
    <div className="card flex flex-col items-center gap-2 p-12 text-center text-[var(--text-4)]">
      <IconAlert width={26} height={26} />
      <p className="font-semibold text-[var(--text-2)]">{title}</p>
      {message && <p className="max-w-md text-sm">{message}</p>}
    </div>
  );
}

export function DataUnavailable({ message }: { message: string }) {
  return (
    <div className="card flex items-start gap-3 border-amber-200 bg-amber-50 p-5 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
      <IconAlert className="mt-0.5 shrink-0" />
      <div>
        <p className="font-semibold">Data unavailable</p>
        <p className="text-sm">{message}</p>
      </div>
    </div>
  );
}

export function WarningBanner({ warnings }: { warnings?: string[] }) {
  if (!warnings || warnings.length === 0) return null;
  return (
    <div className="card flex items-start gap-3 border-amber-200 bg-amber-50 p-4 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
      <IconAlert className="mt-0.5 shrink-0" />
      <ul className="space-y-1 text-sm">
        {warnings.map((w, i) => <li key={i}>{w}</li>)}
      </ul>
    </div>
  );
}

export function SampleBadge() {
  return <span className="chip bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">Sample data</span>;
}
