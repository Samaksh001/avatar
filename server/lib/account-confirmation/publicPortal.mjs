import * as Store from './accountConfirmationStore.mjs';
import * as OtpService from './otpService.mjs';
import * as WaStore from '../whatsappStore.mjs';
import { randomInt } from 'node:crypto';
import { normalizePhone } from '../whatsappIdentity.mjs';
import { loadSettings } from '../../config.mjs';
import { publicAppUrl } from '../webAddress.mjs';
import { sha256, maskPhone, expireInvitation, getInvitationSummary, verifyOtpAndCreateSession, getStatementForSession, listRequestsForRetailer, verifyPhoneOtp, listRequestsForVerifiedPhone, selectPhoneRequest, createInvitationCore, reissueInvitationTokenCore } from './publicPortalCore.mjs';

export { sha256, maskPhone, expireInvitation, getInvitationSummary, verifyOtpAndCreateSession, getStatementForSession, listRequestsForRetailer, verifyPhoneOtp, listRequestsForVerifiedPhone, selectPhoneRequest };

export { publicAppUrl };
export function createInvitation(args) {
  return createInvitationCore({ ...args, publicAppUrl: publicAppUrl() });
}

export function reissueInvitationToken(requestId, performedBy) {
  return reissueInvitationTokenCore(requestId, performedBy, publicAppUrl());
}

export async function startOtp(token, ipAddress) {
  const req = Store.getRequestByTokenHash(sha256(token));
  if (!req) return { ok: false, error: 'This confirmation link is invalid.' };
  if (new Date(req.invitation_expires_at).getTime() < Date.now()) return { ok: false, error: 'This confirmation link has expired.' };
  if (!req.phone_normalized) return { ok: false, error: 'No phone number on file for this confirmation. Please contact the office.' };

  const result = await OtpService.requestOtp({ requestId: req.id, phone: req.phone_normalized, ipAddress });
  if (!result.ok) return result;
  Store.logCommunication({ requestId: req.id, channel: result.delivery.channel, template: 'otp', recipient: req.phone_normalized, status: result.delivery.status });
  Store.appendAuditEvent({ requestId: String(req.id), actorType: 'retailer', action: 'otp_requested', metadata: { channel: result.delivery.channel } });
  return { ok: true, challengeId: result.challengeId, channel: result.delivery.channel, maskedPhone: maskPhone(req.phone_normalized) };
}

export async function startPhoneOtp(rawPhone, ipAddress) {
  const { normalized, valid } = normalizePhone(rawPhone);
  if (!valid) return { ok: false, error: 'Please enter a valid 10-digit mobile number.' };
  if (!isKnownPhone(normalized)) {
    Store.appendAuditEvent({ requestId: null, actorType: 'retailer', action: 'phone_otp_unknown_number', metadata: null });
    return { ok: true, challengeId: randomInt(1_000_000, 2_000_000_000), channel: 'manual', phone: normalized, maskedPhone: maskPhone(normalized) };
  }
  const result = await OtpService.requestOtp({ requestId: null, phone: normalized, ipAddress });
  if (!result.ok) return result;
  Store.logCommunication({ requestId: null, channel: result.delivery.channel, template: 'otp_phone_first', recipient: normalized, status: result.delivery.status });
  Store.appendAuditEvent({ requestId: null, actorType: 'retailer', action: 'phone_otp_requested', metadata: { channel: result.delivery.channel } });
  return { ok: true, challengeId: result.challengeId, channel: result.delivery.channel, phone: normalized, maskedPhone: maskPhone(normalized) };
}

export function isKnownPhone(phone) {
  try {
    if (Store.listRequestsByPhone(phone, 1).length) return true;
    if (WaStore.phoneIndexMatches(phone).some((r) => r.status === 'active')) return true;
    const linked = WaStore.getActiveLink(phone);
    return Array.isArray(linked) ? linked.length > 0 : !!linked;
  } catch { return false; }
}
