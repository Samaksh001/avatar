import { visitRunning } from '../../server/lib/visitRunning.mjs';
import type { VisitRow } from '../types/fieldForce';

export interface ActiveVisitDraft {
  id?: number;
  startKey?: string;
  retailer: string;
  firm: string;
  startedAt: string;
  distanceFromRetailerM?: number | null;
  accuracyM?: number | null;
  gpsMissing?: boolean;
  firstGpsCaptured?: boolean;
  gpsSourceUnverified?: boolean;
  suspiciousAccuracy?: boolean;
  outOfScope?: boolean;
  underSalesman?: string | null;
  farFromShop?: boolean;
}

export function activeFromServer(v: VisitRow): ActiveVisitDraft {
  return {
    id: v.id, retailer: v.retailer_ledger_name, firm: v.firm, startedAt: v.time_in || v.created_at,
    distanceFromRetailerM: v.distance_from_retailer_m, gpsMissing: v.lat == null || v.lng == null,
  };
}

export const rowRunning = (v: Pick<VisitRow, 'time_out' | 'visit_date' | 'time_in' | 'created_at'>, now = Date.now()) =>
  visitRunning({ endedAt: v.time_out, visitDate: v.visit_date, startedAt: v.time_in || v.created_at }, now);

interface QueuedItem { ownerUserId?: number; entityType: string; status: string; attempts?: number }
export function visitStillSending(items: QueuedItem[], userId: number | undefined, retryLimit: number): boolean {
  return items.some((i) => i.ownerUserId === userId && (i.entityType === 'visit_start' || i.entityType === 'visit_end')
    && (i.status === 'pending' || i.status === 'syncing' || (i.status === 'failed' && (i.attempts || 0) < retryLimit)));
}

export type ServerVerdict = { do: 'keep' } | { do: 'show' | 'save'; visit: ActiveVisitDraft | null };
export function fromServer(shown: ActiveVisitDraft | null, savedElsewhere: boolean,
  res: { visit?: VisitRow | null; visits?: VisitRow[] } | null | undefined, now = Date.now()): ServerVerdict {
  const running = (res?.visits ?? (res?.visit ? [res.visit] : [])).filter((v) => rowRunning(v, now));
  if (shown) {
    const same = running.find((v) => (shown.id ? v.id === shown.id : v.retailer_ledger_name === shown.retailer && v.firm === shown.firm));
    if (same) return shown.id ? { do: 'keep' } : { do: 'save', visit: { ...shown, id: same.id } };
    if (!shown.id) return { do: 'keep' }; 
  }
  const v = running[0];
  if (!v) return shown ? { do: 'save', visit: null } : { do: 'keep' }; 
  return { do: savedElsewhere ? 'show' : 'save', visit: activeFromServer(v) };
}
