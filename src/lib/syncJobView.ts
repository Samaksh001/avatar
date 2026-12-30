export type SyncJobLike = {
  status: string;
  displayStatus?: string;
  heartbeatAt?: string;
  stopRequestedAt?: string;
  progress?: { entityType?: string } | null;
};

export type SyncPollState = {
  notFound?: boolean;
  bridgeStopped?: boolean;
  unreachableSince?: number | null;
};

export type SyncJobTone = 'running' | 'ok' | 'warn' | 'bad' | 'muted';
export type SyncJobView = { label: string; tone: SyncJobTone; terminal: boolean; detail: string };

export const NOT_RESPONDING_AFTER_MS = 60_000;

const TERMINAL: Record<string, SyncJobView> = {
  success: { label: 'Completed', tone: 'ok', terminal: true, detail: '' },
  partial: { label: 'Completed with problems', tone: 'warn', terminal: true, detail: '' },
  failed: { label: 'Failed', tone: 'bad', terminal: true, detail: '' },
  cancelled: { label: 'Cancelled', tone: 'muted', terminal: true, detail: 'Stopped at your request. A full sync keeps what it fetched; running the same range again continues from it.' },
};

export function isTerminalJobStatus(status: string): boolean {
  return Object.prototype.hasOwnProperty.call(TERMINAL, status);
}

export function syncJobView(job: SyncJobLike, poll: SyncPollState = {}, now: number = Date.now()): SyncJobView {
  if (isTerminalJobStatus(job.status)) return TERMINAL[job.status];
  if (poll.bridgeStopped) {
    return { label: 'Ended — Avatar Sync is not running', tone: 'bad', terminal: true, detail: 'This sync is no longer running. See Latest result for how far it got.' };
  }
  if (poll.notFound) {
    return { label: 'Ended — Avatar Sync restarted', tone: 'bad', terminal: true, detail: 'Avatar Sync no longer knows this job, so it is not running. See Latest result for how far it got.' };
  }
  if (poll.unreachableSince && now - poll.unreachableSince > NOT_RESPONDING_AFTER_MS) {
    return { label: 'Not responding', tone: 'bad', terminal: false, detail: `Avatar Sync has not answered for ${Math.round((now - poll.unreachableSince) / 1000)} s.` };
  }
  const heartbeat = Date.parse(job.heartbeatAt || '');
  if (Number.isFinite(heartbeat) && now - heartbeat > NOT_RESPONDING_AFTER_MS) {
    return { label: 'Not responding', tone: 'bad', terminal: false, detail: `No sign of life from this sync for ${Math.round((now - heartbeat) / 1000)} s.` };
  }
  if (job.status === 'queued') return { label: 'Queued', tone: 'running', terminal: false, detail: '' };
  const label = job.displayStatus
    || (job.progress?.entityType === 'promotion' ? 'Finishing safe handover'
      : job.stopRequestedAt ? 'Stopping'
        : job.progress?.entityType === 'waiting-for-tally' ? 'Waiting for Tally' : 'Running');
  const detail = label === 'Finishing safe handover'
    ? 'The new mirror is being handed over in one transaction. It completes even if Stop was pressed.'
    : label === 'Waiting for Tally' ? 'Tally is still busy with an earlier request; nothing more is sent until it answers.'
      : label === 'Stopping' ? 'Stopping at the next safe point.' : '';
  const tone: SyncJobTone = label === 'Not responding' ? 'bad' : label === 'Stopping' || label === 'Waiting for Tally' ? 'warn' : 'running';
  return { label, tone, terminal: false, detail };
}
