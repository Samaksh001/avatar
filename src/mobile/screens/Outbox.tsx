import React, { useState } from 'react';
import { useOutbox, OutboxItem, OutboxStatus, SIGNED_OUT_NOTE } from '../offline/outbox';
import { useAuth } from '../../app/useAuth';
import { MCard, ListRow, BigButton, EmptyState, Pill, Tone, StatTile, BottomSheet } from '../ui';
import { isoToTimeAgo } from '../../utils/format';

const TONE: Record<OutboxStatus, Tone> = { pending: 'amber', syncing: 'blue', synced: 'green', failed: 'red', conflict: 'green', unauthorized: 'purple' };
const LABELS: Record<OutboxStatus, string> = { pending: 'Pending', syncing: 'Syncing…', synced: 'Synced', failed: 'Failed', conflict: 'Already saved', unauthorized: 'Not permitted' };

function reasonFor(item: OutboxItem): string {
  switch (item.status) {
    case 'failed': return item.error || 'The server rejected this action.';
    case 'unauthorized': return item.error || 'Your account role does not have permission for this action.';
    case 'conflict': return 'The office already has this one. It was not saved twice.';
    case 'synced': return item.resultRef ? `Saved as ${item.resultRef}.` : 'Saved successfully.';
    case 'syncing': return 'Sending to the server now…';
    default: return item.error === SIGNED_OUT_NOTE ? SIGNED_OUT_NOTE : 'Saved on the phone. It sends by itself when the internet is back.';
  }
}

export default function Outbox() {
  const { user } = useAuth();
  const allItems = useOutbox((s) => s.items);
  const items = allItems.filter((i) => i.ownerUserId === user?.id);
  const online = useOutbox((s) => s.online);
  const flushing = useOutbox((s) => s.flushing);
  const flush = useOutbox((s) => s.flush);
  const retryFailed = useOutbox((s) => s.retryFailed);
  const retryItem = useOutbox((s) => s.retryItem);
  const discardItem = useOutbox((s) => s.discardItem);
  const removeSynced = useOutbox((s) => s.removeSynced);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const counts = {
    pending: items.filter((i) => i.status === 'pending' || i.status === 'syncing').length,
    synced: items.filter((i) => i.status === 'synced').length,
    failed: items.filter((i) => i.status === 'failed').length,
    conflict: items.filter((i) => i.status === 'conflict').length,
    unauthorized: items.filter((i) => i.status === 'unauthorized').length,
  };

  const open = items.find((i) => i.key === openKey) || null;
  const closeSheet = () => setOpenKey(null);

  const handleDiscard = (item: OutboxItem) => {
    if (!window.confirm(`Discard "${item.label}"? This local copy will be permanently removed and will not be sent.`)) return;
    discardItem(item.key);
    closeSheet();
  };
  const handleRetry = async (item: OutboxItem) => {
    if (!online) return;
    await retryItem(item.key);
    closeSheet();
  };

  return (
    <div className="space-y-3">
      <MCard className="flex items-center justify-between p-3.5">
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-[var(--text-4)]'}`} />
          <span className="text-[14px] font-bold">{online ? 'Online' : 'Offline'}</span>
        </div>
        <BigButton onClick={() => flush()} disabled={!online || flushing || counts.pending === 0}>{flushing ? 'Syncing…' : counts.pending ? `Sync ${counts.pending} now` : 'All synced'}</BigButton>
      </MCard>

      <div className="grid grid-cols-4 gap-2">
        <StatTile label="Pending" value={counts.pending} tone="amber" />
        <StatTile label="Synced" value={counts.synced} tone="green" />
        <StatTile label="Failed" value={counts.failed} tone="red" />
        <StatTile label="Blocked" value={counts.unauthorized} tone="purple" />
      </div>

      {(counts.failed > 0 || counts.synced > 0) && (
        <div className="flex gap-2">
          {counts.failed > 0 && <button onClick={() => retryFailed()} className="flex-1 rounded-[var(--r-md)] border border-[var(--border)] py-2 text-[12px] font-semibold">Retry {counts.failed} failed</button>}
          {counts.synced > 0 && <button onClick={() => removeSynced()} className="flex-1 rounded-[var(--r-md)] border border-[var(--border)] py-2 text-[12px] font-semibold">Clear synced</button>}
        </div>
      )}

      {items.length === 0 ? <EmptyState title="Nothing queued" sub="Offline orders, visits, notes and promises appear here" /> : (
        <MCard>
          {items.map((it: OutboxItem) => (
            <ListRow key={it.key} title={it.label} onClick={() => setOpenKey(it.key)}
              subtitle={<span>{it.entityType.replace(/_/g, ' ')} · {isoToTimeAgo(it.createdAt)}{it.status === 'failed' || it.status === 'unauthorized' ? ` · ${reasonFor(it)}` : ''}</span>}
              right={<Pill tone={TONE[it.status]}>{LABELS[it.status]}</Pill>} />
          ))}
        </MCard>
      )}
      <div className="pb-2 text-center text-[12px] text-[var(--text-4)]">Sending again never makes a second order.</div>

      <BottomSheet open={!!open} onClose={closeSheet} title={open?.label}
        footer={open && (
          <div className="flex gap-2">
            {(open.status === 'failed' || open.status === 'unauthorized' || open.status === 'conflict') && (
              <button onClick={() => handleRetry(open)} disabled={!online} className="flex-1 rounded-[var(--r-md)] bg-[var(--accent)] py-2.5 text-[13px] font-bold text-white disabled:opacity-50">Retry</button>
            )}
            {open.status !== 'syncing' && (
              <button onClick={() => handleDiscard(open)} className="flex-1 rounded-[var(--r-md)] border border-[var(--bad-line)] py-2.5 text-[13px] font-bold text-[var(--bad)]">Discard</button>
            )}
          </div>
        )}>
        {open && (
          <div className="space-y-3 pb-2">
            <div className="flex items-center gap-2">
              <Pill tone={TONE[open.status]}>{LABELS[open.status]}</Pill>
              <span className="text-[12px] text-[var(--text-4)]">{open.entityType.replace(/_/g, ' ')} · {open.firm}</span>
            </div>
            <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3 text-[13px] text-[var(--text-2)]">{reasonFor(open)}</div>
            {open.status === 'unauthorized' && (
              <div className="text-[12px] text-[var(--text-4)]">If your permissions have changed, Retry will re-check them. Otherwise, ask an Admin to grant this permission or discard this item.</div>
            )}
            <div className="flex justify-between text-[12px] text-[var(--text-4)]">
              <span>Queued</span><span>{isoToTimeAgo(open.createdAt)}</span>
            </div>
            {open.syncedAt && <div className="flex justify-between text-[12px] text-[var(--text-4)]"><span>Synced</span><span>{isoToTimeAgo(open.syncedAt)}</span></div>}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
