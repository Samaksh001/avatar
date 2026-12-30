import React from 'react';
import { EmptyState, InlineError, Skeleton } from '../mobile/ui';
import { displayDate } from '../utils/format';
import { api, type RetailerUpdate } from './api';
import { useLoad, type SignedOutFn } from './shared';
import { useLang } from './lang';

const LOOK: Record<string, { mark: string; tone: string }> = {
  order: { mark: '◷', tone: 'var(--accent-text)' },
  billed: { mark: '₹', tone: 'var(--info)' },
  dispatched: { mark: '➜', tone: 'var(--viz-2-ink)' },
  payment: { mark: '✓', tone: 'var(--ok)' },
  replacement: { mark: '↺', tone: 'var(--warn)' },
  complaint: { mark: '⚒', tone: 'var(--info)' },
  note: { mark: 'i', tone: 'var(--text-2)' },
};
const ymdDate = (y: string) => (y && y.length === 8 ? displayDate(`${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6, 8)}`) : '');

export function UpdatesFeed({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const { t, line } = useLang();
  const feed = useLoad(() => api.updates(), [], onSignedOut);
  if (feed.loading && !feed.data) return <Skeleton rows={6} />;
  if (feed.error) return <InlineError error={feed.error} onRetry={feed.reload} />;
  const rows = feed.data?.rows || [];
  if (!rows.length) return <EmptyState title={t('No updates yet')} sub={t('Your orders, bills, dispatches, payments and complaints show here as they happen.')} />;
  let lastDay = '';
  return (
    <div className="r-card p-1">
      {rows.map((u: RetailerUpdate, i: number) => {
        const look = LOOK[u.kind] || LOOK.note;
        const showDay = u.date !== lastDay;
        lastDay = u.date;
        const say = u.posted ? (s: string) => s : line;
        return (
          <React.Fragment key={`${u.kind}-${u.ref || i}-${i}`}>
            {showDay && <div className="px-3 pb-1 pt-3 text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{ymdDate(u.date)}</div>}
            <div className="flex items-start gap-3 px-3 py-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--surface-3)] text-[15px] font-bold" style={{ color: look.tone }} aria-hidden>{look.mark}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-semibold leading-snug">{say(u.title)}</div>
                {u.body && <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">{say(u.body)}</div>}
                {u.expected && <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">{t('Expected by')} {ymdDate(String(u.expected).replace(/-/g, ''))}</div>}
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}
