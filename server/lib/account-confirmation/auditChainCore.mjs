import { sha256Hex } from '../../../cloud/shared/syncSha256.mjs';
import * as Store from './accountConfirmationStore.mjs';

function reconstructPayload(row) {
  return {
    requestId: row.request_id,
    actorType: row.actor_type,
    actorId: row.actor_id,
    action: row.action,
    metadata: JSON.parse(row.metadata_json ?? 'null'),
    createdAt: row.created_at,
  };
}

export function verifyChain(scopeRequestId) {
  const rows = Store.listAllAuditEvents();
  const results = [];
  let prevHash = null;
  let intact = true;
  for (const row of rows) {
    const recomputedHash = sha256Hex((row.prev_event_hash || '') + JSON.stringify(reconstructPayload(row)));
    const hashMatches = recomputedHash === row.event_hash;
    const linkMatches = (row.prev_event_hash || null) === (prevHash || null);
    const ok = hashMatches && linkMatches;
    if (!ok) intact = false;
    if (scopeRequestId == null || String(row.request_id) === String(scopeRequestId)) {
      results.push({
        id: row.id, requestId: row.request_id, actorType: row.actor_type, action: row.action, createdAt: row.created_at,
        ok, hashMatches, linkMatches,
      });
    }
    prevHash = row.event_hash;
  }
  return { ok: true, chainIntact: intact, totalEvents: rows.length, events: results };
}
