import { getSyncHistory } from '../syncHistory.mjs';
import * as Store from './accountConfirmationStore.mjs';

export function syncFreshnessHours(firm) {
  const hist = getSyncHistory(firm, 1);
  const last = hist?.[0];
  if (!last || !last.capturedAt) return { hours: null, capturedAt: null, status: last?.syncStatus || null };
  const hours = (Date.now() - new Date(last.capturedAt).getTime()) / 3600000;
  return { hours: Math.round(hours * 10) / 10, capturedAt: last.capturedAt, status: last.syncStatus };
}

export function staleSyncRefusal(freshness, thresholdHours) {
  const h = freshness?.hours;
  const age = h == null ? null : h >= 48 ? `${Math.floor(h / 24)} days` : `${Math.max(1, Math.round(h))} hours`;
  const error = h == null
    ? 'We cannot tell when the books were last brought in from Tally. Bring them in first, or go ahead with the figures we have and write why.'
    : `The books were last brought in from Tally ${age} ago (the limit is ${thresholdHours} hours). Bring them in first, or go ahead with the older figures and write why.`;
  return { ok: false, code: 'stale_sync', error, staleSyncHours: h ?? null, threshold: thresholdHours, lastSyncAt: freshness?.capturedAt || null };
}

export function getSnapshotWithEntries(id) {
  const snapshot = Store.getSnapshot(id);
  if (!snapshot) return null;
  return { ...snapshot, entries: Store.listEntries(id) };
}
export function listSnapshotsForRetailer(firm, retailerLedgerName) { return Store.listSnapshotsForRetailer(firm, retailerLedgerName); }
