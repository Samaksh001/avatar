import * as Store from './accountConfirmationStore.mjs';
import * as Iam from '../iamDirectory.mjs';

const DECISIONS = new Set(['accepted', 'rejected', 'partially_accepted']);

export function resolveDispute({ disputeId, decision, note, performedBy }) {
  const dispute = Store.getDispute(Number(disputeId));
  if (!dispute) return { ok: false, error: 'Dispute not found.' };
  if (dispute.status !== 'Open') return { ok: false, error: `This dispute is already ${dispute.status}.` };
  if (!DECISIONS.has(decision)) return { ok: false, error: 'Decision must be accepted, rejected, or partially_accepted.' };
  if (!note || !String(note).trim()) return { ok: false, error: 'A resolution note is required for the audit trail.' };
  if (!performedBy) return { ok: false, error: 'Resolving staff member is required.' };

  Store.updateDisputeStatus(dispute.id, 'Resolved');
  const actionId = Store.insertReconciliationAction({
    requestId: dispute.request_id, disputeId: dispute.id, action: decision, note: note.trim(), performedBy,
  });

  Store.updateRequest(dispute.request_id, { status: 'Reconciled' });
  logAudit(dispute.request_id, 'staff', performedBy, 'dispute_resolved', { disputeId: dispute.id, decision });
  const request = Store.getRequest(dispute.request_id);
  if (request) {
    const decisionLabel = decision === 'accepted' ? 'accepted' : decision === 'rejected' ? 'rejected' : 'partially accepted';
    try { Iam.notify({ roleTarget: 'Admin', firm: request.firm, title: 'Dispute resolved', message: `${request.retailer_ledger_name}'s dispute was ${decisionLabel} by ${performedBy}`, module: 'Account Confirmation', entityType: 'dispute', entityId: dispute.id, priority: 'Normal' }); } catch {  }
  }

  return { ok: true, actionId, disputeStatus: 'Resolved', requestStatus: 'Reconciled' };
}

export function getDisputeQueue({ firm, status }) {
  return Store.listDisputes({ firm, status: status || 'Open' });
}

export function getReconciliationHistory(requestId) {
  return Store.listReconciliationActions(requestId);
}

function logAudit(requestId, actorType, actorId, action, metadata) {
  Store.appendAuditEvent({ requestId, actorType, actorId, action, metadata });
}
