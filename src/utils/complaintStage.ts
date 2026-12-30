import { stageOf, type ComplaintStage } from '../../server/lib/serviceCounts.mjs';

export type { ComplaintStage };
export { lateDays, lateWords, isLateComplaint, OPEN_REPLACEMENT_WORDS, finishedReplacements } from '../../server/lib/serviceCounts.mjs';

export const complaintStage = (status: string | null | undefined): ComplaintStage => stageOf(status);

export interface StageCounts { notSent: number; atCentre: number; toClose: number; closed: number; stopped: number; open: number; all: number }

export function countComplaintStages(statuses: Iterable<string | null | undefined>): StageCounts {
  const n: StageCounts = { notSent: 0, atCentre: 0, toClose: 0, closed: 0, stopped: 0, open: 0, all: 0 };
  for (const s of statuses) { n[complaintStage(s)] += 1; n.all += 1; }
  n.open = n.notSent + n.atCentre + n.toClose;
  return n;
}

export const STAGE_LABEL: Record<ComplaintStage, string> = {
  notSent: 'not sent to a centre',
  atCentre: 'at centres, to do',
  toClose: 'done by the centre, waiting for the office to close',
  closed: 'closed',
  stopped: 'rejected or deleted',
};

export function openBreakdown(n: Pick<StageCounts, 'notSent' | 'atCentre' | 'toClose'>): string {
  const f = (x: number) => x.toLocaleString('en-IN');
  return `${f(n.notSent)} not sent · ${f(n.atCentre)} at centres · ${f(n.toClose)} done, to close`;
}
