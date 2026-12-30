import { sha256Hex } from '../../shared/syncSha256.mjs';
import * as Store from '../../../server/lib/account-confirmation/accountConfirmationStore.mjs';
import { getInvitationSummary, getStatementForSession, maskPhone, resolveOrCreatePhoneRequests } from '../../../server/lib/account-confirmation/publicPortalCore.mjs';
import { getTermsForSession, submitFullConfirmation, submitPartialConfirmation } from '../../../server/lib/account-confirmation/confirmationService.mjs';
import { genCode, hashSecret, verifySecret, mintSession, resolvePortalSession, PURPOSE } from '../../../server/lib/account-confirmation/otpVerificationCore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withIamLookupScope } from '../../../server/lib/iamLookupScope.mjs';

export const TOKEN_KIND = 'acct-confirm-token';
export const SESSION_KIND = 'acct-confirm-session';

export function invitationSummaryCloud({ database, token }) {
  return withScopedMetaDb(database, () => getInvitationSummary(token));
}

export function gatherOtpRequest({ database, token }) {
  return withScopedMetaDb(database, () => {
    const req = Store.getRequestByTokenHash(sha256Hex(token));
    if (!req) return { ok: false, error: 'This confirmation link is invalid.' };
    if (new Date(req.invitation_expires_at).getTime() < Date.now()) return { ok: false, error: 'This confirmation link has expired.' };
    if (!req.phone_normalized) return { ok: false, error: 'No phone number on file for this confirmation. Please contact the office.' };
    const settings = Store.getSettings();
    const dailyCount = Store.countOtpToday(req.phone_normalized);
    if (dailyCount >= settings.otp_daily_phone_limit) {
      return { ok: false, error: 'Too many verification codes requested for this number today. Please try again tomorrow or contact the office.' };
    }
    const last = Store.latestOtpChallenge(req.phone_normalized, PURPOSE.PORTAL_ACCESS);
    if (last) {
      const elapsedSec = (Date.now() - new Date(last.created_at).getTime()) / 1000;
      if (elapsedSec < settings.otp_resend_cooldown_seconds) {
        return { ok: false, error: 'A code was already sent recently. Please wait before requesting another.', retryAfterSec: Math.ceil(settings.otp_resend_cooldown_seconds - elapsedSec) };
      }
    }
    const code = genCode();
    return { ok: true, requestId: req.id, phone: req.phone_normalized, code, maxAttempts: settings.otp_max_attempts, expiryMinutes: settings.otp_expiry_minutes };
  });
}
export async function finalizeOtpRequest({ database, requestId, phone, code, maxAttempts, expiryMinutes }) {
  const otpHash = await hashSecret(code);
  return withScopedMetaDb(database, () => {
    const expiresAt = new Date(Date.now() + expiryMinutes * 60_000).toISOString();
    const challengeId = Store.createOtpChallenge({
      requestId, phoneNormalized: phone, purpose: PURPOSE.PORTAL_ACCESS, otpHash,
      maxAttempts, expiresAt, providerStatus: 'manual_relay', devModeCode: code, ipAddress: null,
    });
    Store.logCommunication({ requestId, channel: 'manual', template: 'otp', recipient: phone, status: 'manual_relay' });
    Store.appendAuditEvent({ requestId: String(requestId), actorType: 'retailer', action: 'otp_requested', metadata: { channel: 'manual' } });
    return { ok: true, challengeId, channel: 'manual', maskedPhone: maskPhone(phone) };
  });
}

export function gatherOtpVerify({ database, token, challengeId }) {
  return withScopedMetaDb(database, () => {
    const req = Store.getRequestByTokenHash(sha256Hex(token));
    if (!req) return { ok: false, error: 'This confirmation link is invalid.' };
    const challenge = Store.getOtpChallenge(Number(challengeId));
    if (!challenge) return { ok: false, error: 'Verification code not found. Please request a new one.' };
    if (challenge.phone_normalized !== req.phone_normalized) return { ok: false, error: 'Verification code not found. Please request a new one.' };
    if (challenge.consumed) return { ok: false, error: 'This code has already been used. Please request a new one.' };
    if (new Date(challenge.expires_at).getTime() < Date.now()) return { ok: false, error: 'This code has expired. Please request a new one.' };
    if (challenge.attempts >= challenge.max_attempts) return { ok: false, error: 'Too many incorrect attempts. Please request a new code.' };
    return { ok: true, challenge, requestId: req.id, retailerId: req.retailer_id, phone: req.phone_normalized };
  });
}
export async function finalizeOtpVerify({ database, challenge, requestId, retailerId, phone, code, ipAddress, userAgent, accountConfirmationSettings }) {
  const matches = await verifySecret(code, challenge.otp_hash);
  const { result } = withIamLookupScope({ accountConfirmationSettings }, () => withScopedMetaDb(database, () => {
    if (!matches) {
      Store.incrementOtpAttempts(challenge.id);
      const remaining = challenge.max_attempts - (challenge.attempts + 1);
      return { ok: false, error: remaining > 0 ? `Incorrect code. ${remaining} attempt(s) remaining.` : 'Incorrect code. No attempts remaining — please request a new code.' };
    }
    Store.markOtpVerified(challenge.id);
    Store.updateRequest(requestId, { otp_verified_at: new Date().toISOString() });
    const session = mintSession({ requestId, retailerId, phone, ipAddress, userAgent });
    Store.appendAuditEvent({ requestId: String(requestId), actorType: 'retailer', action: 'otp_verified' });
    return { ok: true, ...session };
  }));
  return result;
}

export function getStatementForSessionCloud({ database, sessionToken }) {
  return withScopedMetaDb(database, () => getStatementForSession(sessionToken));
}
export function getTermsForSessionCloud({ database, sessionToken }) {
  return withScopedMetaDb(database, () => getTermsForSession(sessionToken));
}
export function submitFullConfirmationCloud({ database, sessionToken, body, meta }) {
  return withScopedMetaDb(database, () => submitFullConfirmation(sessionToken, body, meta));
}
export function submitPartialConfirmationCloud({ database, sessionToken, body, meta }) {
  return withScopedMetaDb(database, () => submitPartialConfirmation(sessionToken, body, meta));
}

export function createDisputeAttachmentAsRetailer({ database, sessionToken, disputeId, disputeItemId, file }) {
  return withScopedMetaDb(database, () => {
    const session = resolvePortalSession(sessionToken);
    if (!session) return { ok: false, error: 'Your session has expired. Please verify your phone number again.' };
    const dispute = Store.getDispute(Number(disputeId));
    if (!dispute || dispute.request_id !== session.request_id) return { ok: false, error: 'Dispute not found.' };
    if (disputeItemId != null) {
      const items = Store.listDisputeItems(dispute.id);
      if (!items.some((i) => i.id === Number(disputeItemId))) return { ok: false, error: 'That item does not belong to this dispute.' };
    }
    const settings = Store.getSettings();
    if (file.size > settings.max_attachment_mb * 1024 * 1024) return { ok: false, error: `File exceeds the ${settings.max_attachment_mb}MB limit.` };
    const id = Store.insertAttachment({
      disputeId: dispute.id, disputeItemId: disputeItemId != null ? Number(disputeItemId) : null,
      originalFileName: file.filename, storedPath: file.key, mimeType: file.mimeType, sizeBytes: file.size,
      uploadedByType: 'retailer', uploadedBy: session.phone_normalized,
    });
    return { ok: true, id };
  });
}
export function getAttachmentForRetailerDownloadRecord({ database, sessionToken, attachmentId }) {
  return withScopedMetaDb(database, () => {
    const session = resolvePortalSession(sessionToken);
    if (!session) return { ok: false, error: 'Your session has expired.' };
    const attachment = Store.getAttachment(Number(attachmentId));
    if (!attachment) return { ok: false, error: 'Attachment not found.' };
    const dispute = Store.getDispute(attachment.dispute_id);
    if (!dispute || dispute.request_id !== session.request_id) return { ok: false, error: 'Attachment not found.' };
    return { ok: true, attachment };
  });
}

export function phoneLookupCloud({ database, phone }) {
  return withScopedMetaDb(database, () => ({ ok: true, requests: resolveOrCreatePhoneRequests(phone) }));
}
export function phoneSelectCloud({ database, phone, requestId, ipAddress, userAgent, accountConfirmationSettings }) {
  const { result } = withIamLookupScope({ accountConfirmationSettings }, () => withScopedMetaDb(database, () => {
    const request = Store.getRequest(requestId);
    if (!request || request.phone_normalized !== phone) return { ok: false, error: 'Confirmation request not found.' };
    Store.updateRequest(request.id, { otp_verified_at: new Date().toISOString() });
    const session = mintSession({ requestId: request.id, retailerId: request.retailer_id, phone, ipAddress, userAgent });
    Store.appendAuditEvent({ requestId: String(request.id), actorType: 'retailer', action: 'phone_first_session_started', metadata: null });
    return { ok: true, ...session };
  }));
  return result;
}
