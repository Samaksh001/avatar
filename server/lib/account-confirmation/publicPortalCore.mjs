import { sha256Hex } from '../../../cloud/shared/syncSha256.mjs';
import * as Store from './accountConfirmationStore.mjs';
import * as WaStore from '../whatsappStore.mjs';
import { verifyOtp, verifyPhoneOnly, resolvePortalSession, requireVerifiedPhoneChallenge, selectPhoneRequest as coreSelectPhoneRequest } from './otpVerificationCore.mjs';
import { getSnapshotWithEntries } from './statementReadCore.mjs';
import { normalizePhone } from '../whatsappIdentity.mjs';
import { randomSecret } from '../../../cloud/shared/bridgeProtocol.mjs';
import { resolveRetailerPhone } from './phoneResolver.mjs';
import { isUsablePublicUrl } from './publicAppUrlValidation.mjs';
import { isShop } from '../warehouseRuntime.mjs';

export function sha256(v) { return sha256Hex(String(v)); }

export function maskPhone(p) {
  if (!p) return null;
  const digits = String(p).replace(/\D/g, '');
  return digits.length >= 4 ? `••••••${digits.slice(-4)}` : '••••';
}

export function expireInvitation(requestId, performedBy) {
  const request = Store.getRequest(requestId);
  if (!request) return { ok: false, error: 'Request not found.' };
  if (!['Draft', 'Sent', 'Viewed'].includes(request.status)) return { ok: false, error: `Cannot expire a request that is already ${request.status}.` };
  Store.updateRequest(requestId, { status: 'Expired' });
  Store.appendAuditEvent({ requestId: String(requestId), actorType: 'staff', actorId: performedBy, action: 'invitation_expired_manually', metadata: null });
  return { ok: true, status: 'Expired' };
}

function buildLinkCore(token, publicAppUrl) {
  const base = String(publicAppUrl || '').trim().replace(/\/+$/, '');
  const usable = base && isUsablePublicUrl(base) ? base : null;
  return { link: usable ? `${usable}/confirm-account?token=${token}` : null, linkIsPublic: !!usable };
}
export function reissueInvitationTokenCore(requestId, performedBy, publicAppUrl) {
  const request = Store.getRequest(requestId);
  if (!request) return { ok: false, error: 'Request not found.' };
  if (!['Draft', 'Sent', 'Viewed'].includes(request.status)) return { ok: false, error: `Cannot reissue a link for a request that is already ${request.status}.` };
  const settings = Store.getSettings();
  const token = randomSecret(32);
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + settings.invitation_ttl_days * 86_400_000).toISOString();
  Store.rotateInvitationToken(requestId, tokenHash, expiresAt);
  Store.appendAuditEvent({ requestId: String(requestId), actorType: 'staff', actorId: performedBy, action: 'invitation_reissued', metadata: null });
  return { ok: true, token, expiresAt, phone: request.phone_normalized, ...buildLinkCore(token, publicAppUrl) };
}

export function createInvitationCore({ firm, retailerLedgerName, snapshotId, createdBy, channel = 'manual', campaignId = null, publicAppUrl }) {
  const snapshot = Store.getSnapshot(snapshotId);
  if (!snapshot) return { ok: false, error: 'Statement snapshot not found.' };
  if (snapshot.firm !== firm || !isShop(firm, retailerLedgerName)(snapshot.retailer_ledger_name)) {
    return { ok: false, error: 'Snapshot does not match the given firm/retailer.' };
  }
  const phoneResult = resolveRetailerPhone(firm, retailerLedgerName);
  if (!phoneResult.ok) {
    return {
      ok: false,
      error: phoneResult.ambiguous
        ? 'This retailer has more than one phone number on file — resolve the WhatsApp phone link before sending a confirmation invitation.'
        : 'No usable phone number on file for this retailer.',
      ambiguous: phoneResult.ambiguous, candidates: phoneResult.candidates || [],
    };
  }

  const settings = Store.getSettings();
  const token = randomSecret(32);
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + settings.invitation_ttl_days * 86_400_000).toISOString();

  const requestId = Store.createRequest({
    campaignId, firm, retailerLedgerName, retailerId: snapshot.retailer_id, snapshotId,
    status: 'Draft', invitationTokenHash: tokenHash, invitationExpiresAt: expiresAt,
    phoneNormalized: phoneResult.phone, channel, createdBy,
  });
  Store.updateRequest(requestId, { status: 'Sent', sent_at: new Date().toISOString() });
  Store.appendAuditEvent({ requestId: String(requestId), actorType: 'staff', actorId: createdBy, action: 'invitation_created', metadata: { snapshotId, phoneSource: phoneResult.source, campaignId } });

  return { ok: true, requestId, token, expiresAt, phone: phoneResult.phone, phoneSource: phoneResult.source, ...buildLinkCore(token, publicAppUrl) };
}

export function getInvitationSummary(token) {
  const req = Store.getRequestByTokenHash(sha256(token));
  if (!req) return { ok: false, error: 'This confirmation link is invalid.' };
  if (new Date(req.invitation_expires_at).getTime() < Date.now()) return { ok: false, error: 'This confirmation link has expired. Please contact the office for a new one.' };
  const snapshot = Store.getSnapshot(req.snapshot_id);
  return {
    ok: true,
    requestId: req.id,
    statementNumber: snapshot?.statement_number || null,
    firm: req.firm,
    cutoffDate: snapshot?.cutoff_date || null,
    phoneHint: maskPhone(req.phone_normalized),
    otpVerified: !!req.otp_verified_at,
    status: req.status,
  };
}

export async function verifyOtpAndCreateSession(token, challengeId, code, ipAddress, userAgent) {
  const req = Store.getRequestByTokenHash(sha256(token));
  if (!req) return { ok: false, error: 'This confirmation link is invalid.' };
  const result = await verifyOtp({ challengeId, code, requestId: req.id, retailerId: req.retailer_id, phone: req.phone_normalized, ipAddress, userAgent });
  if (result.ok) Store.appendAuditEvent({ requestId: String(req.id), actorType: 'retailer', action: 'otp_verified' });
  return result;
}

export function getStatementForSession(sessionToken) {
  const session = resolvePortalSession(sessionToken);
  if (!session) return { ok: false, error: 'Your session has expired. Please verify your phone number again.' };
  const req = Store.getRequest(session.request_id);
  if (!req) return { ok: false, error: 'Confirmation request not found.' };
  const snapshot = getSnapshotWithEntries(req.snapshot_id);
  if (!snapshot) return { ok: false, error: 'Statement not found.' };
  if (!req.viewed_at) {
    Store.updateRequest(req.id, { viewed_at: new Date().toISOString() });
    Store.appendAuditEvent({ requestId: String(req.id), actorType: 'retailer', action: 'statement_viewed' });
  }
  return {
    ok: true,
    request: { id: req.id, status: req.status, firm: req.firm, retailerLedgerName: req.retailer_ledger_name },
    snapshot,
  };
}

export function listRequestsForRetailer(firm, retailerLedgerName) {
  return Store.listRequests({ firm, retailerLedgerName });
}

export async function verifyPhoneOtp(rawPhone, challengeId, code) {
  const { normalized, valid } = normalizePhone(rawPhone);
  if (!valid) return { ok: false, error: 'Please enter a valid 10-digit mobile number.' };
  const result = await verifyPhoneOnly({ challengeId: Number(challengeId), code, phone: normalized });
  if (result.ok) Store.appendAuditEvent({ requestId: null, actorType: 'retailer', action: 'phone_otp_verified', metadata: null });
  return result;
}

export function listRequestsForVerifiedPhone(rawPhone, challengeId) {
  const { normalized, valid } = normalizePhone(rawPhone);
  if (!valid) return { ok: false, error: 'Please enter a valid 10-digit mobile number.' };
  const gate = requireVerifiedPhoneChallenge(Number(challengeId), normalized);
  if (!gate.ok) return gate;
  return { ok: true, requests: resolveOrCreatePhoneRequests(normalized) };
}

export function selectPhoneRequest(rawPhone, challengeId, requestId, ipAddress, userAgent) {
  const { normalized, valid } = normalizePhone(rawPhone);
  if (!valid) return { ok: false, error: 'Please enter a valid 10-digit mobile number.' };
  const result = coreSelectPhoneRequest(Number(challengeId), normalized, Number(requestId), ipAddress, userAgent);
  if (result.ok) Store.appendAuditEvent({ requestId: String(requestId), actorType: 'retailer', action: 'phone_first_session_started', metadata: null });
  return result;
}

export function resolveOrCreatePhoneRequests(phone) {
  const indexed = WaStore.phoneIndexMatches(phone).filter((r) => r.status === 'active');
  const linked = WaStore.getActiveLink(phone);
  const matches = [...indexed, ...(Array.isArray(linked) ? linked : linked ? [linked] : [])];
  const distinctRetailers = [...new Map(matches.map((m) => [`${m.firm}::${m.retailer_ledger_name}`, m])).values()];
  return distinctRetailers.map((m) => {
    let existing = Store.listRequests({ firm: m.firm, retailerLedgerName: m.retailer_ledger_name })
      .find((r) => r.phone_normalized === phone);
    if (!existing) {
      const latestSnapshot = Store.listSnapshotsForRetailer(m.firm, m.retailer_ledger_name)[0];
      if (latestSnapshot) {
        const requestId = Store.createRequest({
          firm: m.firm, retailerLedgerName: m.retailer_ledger_name, retailerId: m.retailer_ledger_id,
          snapshotId: latestSnapshot.id, status: 'Sent', phoneNormalized: phone, channel: 'self_service',
        });
        existing = Store.getRequest(requestId);
        Store.appendAuditEvent({ requestId: String(requestId), actorType: 'retailer', action: 'self_service_request_created', metadata: { snapshotId: latestSnapshot.id } });
      }
    }
    if (!existing) return { requestId: null, firm: m.firm, retailerLedgerName: m.retailer_ledger_name, ready: false };
    const snapshot = Store.getSnapshot(existing.snapshot_id);
    return {
      requestId: existing.id, firm: existing.firm, retailerLedgerName: existing.retailer_ledger_name,
      statementNumber: snapshot?.statement_number || null, cutoffDate: snapshot?.cutoff_date || null,
      status: existing.status, ready: true,
    };
  });
}
