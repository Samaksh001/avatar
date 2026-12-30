import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { schemeRepo } from '../../data/repositories/schemeRepo';
import { ChatPhotoLink } from '../../components/chat/ChatImage';
import { FilterChips, MCard, ListRow, Skeleton, EmptyState, Pill, InlineError, BigButton } from '../ui';
import { ymdToDisplay } from '../../utils/format';
import { shareOrCopy } from '../share';
import { useRegisterRefresh } from '../usePullToRefresh';
import { haptic } from '../haptics';

export default function Schemes() {
  const { firm } = useApp();
  const [tab, setTab] = useState<'notices' | 'active'>('notices');
  return (
    <div className="space-y-3">
      <FilterChips options={[{ key: 'notices', label: 'Notice Board' }, { key: 'active', label: 'Active Schemes' }]} value={tab} onChange={setTab} />
      {tab === 'notices' ? <Notices firm={firm} /> : <Active firm={firm} />}
    </div>
  );
}

function Notices({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => schemeRepo.notices(firm), [firm]);
  const [busy, setBusy] = useState<number | null>(null);
  const [shareStatus, setShareStatus] = useState('');
  useRegisterRefresh(reload);
  async function ack(id: number) { haptic(); setBusy(id); try { await schemeRepo.acknowledgeNotice(id); reload(); } finally { setBusy(null); } }
  async function shareNotice(notice: { title: string; description?: string | null; posted_by?: string | null }) {
    try {
      const outcome = await shareOrCopy(notice.title, [notice.title, notice.description, notice.posted_by ? `Posted by ${notice.posted_by}` : null].filter(Boolean).join('\n'));
      setShareStatus(outcome === 'copied' ? 'Notice copied' : outcome === 'shared' ? 'Notice shared' : '');
    } catch (cause: any) { setShareStatus(cause?.message || 'Could not share'); }
  }

  if (loading) return <Skeleton rows={4} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  if (rows.length === 0) return <EmptyState title="No notices on the board" />;
  return (
    <div className="space-y-2.5">
      {rows.map((n) => (
        <MCard key={n.id} className="p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[15px] font-bold">{n.title}</div>
            {n.ackedByMe ? <Pill tone="green">Acknowledged</Pill> : <Pill tone="amber">New</Pill>}
          </div>
          {n.description && <div className="mt-1 text-[13px] text-[var(--text-3)]">{n.description}</div>}
          <div className="mt-2 flex items-center gap-3 text-[12px] text-[var(--text-4)]">
            <span>{n.posted_by}</span><span>{new Date(n.created_at).toLocaleDateString('en-IN')}</span><span>{n.ackCount} acknowledged</span>
          </div>
          {n.file_path && <ChatPhotoLink url={schemeRepo.noticeFileUrl(n.id)} name={n.file_name || ''} failed="Could not load the file." className="mt-2 inline-block text-left text-[12px] font-semibold text-[var(--accent-text)]" label={`View attachment (${n.file_name}) →`} />}
          <div className={`mt-3 grid gap-2 ${n.ackedByMe ? 'grid-cols-1' : 'grid-cols-2'}`}>
            <BigButton tone="ghost" onClick={() => shareNotice(n)}>Share</BigButton>
            {!n.ackedByMe && <BigButton onClick={() => ack(n.id)} disabled={busy === n.id}>{busy === n.id ? 'Saving…' : 'Acknowledge'}</BigButton>}
          </div>
        </MCard>
      ))}
      {shareStatus && <div className="text-center text-[12px] font-semibold text-[var(--text-3)]">{shareStatus}</div>}
    </div>
  );
}

function Active({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => schemeRepo.list({ firm, status: 'Active' }), [firm]);
  useRegisterRefresh(reload);
  if (loading) return <Skeleton rows={4} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  if (rows.length === 0) return <EmptyState title="No active schemes" />;
  return (
    <MCard>
      {rows.map((s) => (
        <ListRow key={s.id} title={s.name} subtitle={<span>{s.product_filter_value} · target {s.quantity_target}</span>}
          right={s.incentive_amount ? `₹${s.incentive_amount}` : undefined} rightSub={`${ymdToDisplay(s.start_date.replace(/-/g, ''))}`} />
      ))}
    </MCard>
  );
}
