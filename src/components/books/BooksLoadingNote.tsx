import React, { useEffect, useState } from 'react';

type Status = { loading: boolean; minutesLeft: number | null; words: string };

export function BooksLoadingNote({ className = '' }: { className?: string }) {
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    let stop = false; let timer: number | undefined;
    const ask = async () => {
      try {
        const r = await fetch('/api/books-status', { cache: 'no-store' });
        const j = r.ok ? await r.json() : null;
        if (stop) return;
        setS(j && j.loading ? j : null);
        if (j?.loading) timer = window.setTimeout(ask, 20_000);
      } catch { if (!stop) { setS(null); timer = window.setTimeout(ask, 30_000); } }
    };
    void ask();
    return () => { stop = true; if (timer) window.clearTimeout(timer); };
  }, []);
  if (!s?.loading) return null;
  return (
    <div role="status" className={`rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 ${className}`}>
      {s.words || 'The books are loading after a restart. Ready in a few minutes.'}
    </div>
  );
}
