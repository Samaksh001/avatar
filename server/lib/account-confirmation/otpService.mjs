import * as Store from './accountConfirmationStore.mjs';
import * as Provider from './otpProvider.mjs';
import * as WhatsAppConnect from '../whatsappConnect.mjs';
import { PURPOSE, genCode, hashSecret, sha256, verifyOtp, verifyPhoneOnly, resolvePortalSession, listRequestsForVerifiedPhone, selectPhoneRequest, getManualRelayCode } from './otpVerificationCore.mjs';

export { PURPOSE, sha256, verifyOtp, verifyPhoneOnly, resolvePortalSession, listRequestsForVerifiedPhone, selectPhoneRequest, getManualRelayCode };

export async function requestOtp({ requestId, phone, purpose = PURPOSE.PORTAL_ACCESS, ipAddress }) {
  const settings = Store.getSettings();

  const dailyCount = Store.countOtpToday(phone);
  if (dailyCount >= settings.otp_daily_phone_limit) {
    return { ok: false, error: 'Too many verification codes requested for this number today. Please try again tomorrow or contact the office.' };
  }
  const last = Store.latestOtpChallenge(phone, purpose);
  if (last) {
    const elapsedSec = (Date.now() - new Date(last.created_at).getTime()) / 1000;
    if (elapsedSec < settings.otp_resend_cooldown_seconds) {
      return { ok: false, error: 'A code was already sent recently. Please wait before requesting another.', retryAfterSec: Math.ceil(settings.otp_resend_cooldown_seconds - elapsedSec) };
    }
  }

  const code = genCode();
  const otpHash = await hashSecret(code);
  const expiresAt = new Date(Date.now() + settings.otp_expiry_minutes * 60_000).toISOString();

  const waSettings = WhatsAppConnect.getSettings();
  const sent = await Provider.sendOtp({ phone, code, waSettings, whatsappEnabled: !!settings.otp_whatsapp_enabled });

  const challengeId = Store.createOtpChallenge({
    requestId: requestId || null, phoneNormalized: phone, purpose, otpHash,
    maxAttempts: settings.otp_max_attempts, expiresAt,
    providerStatus: sent.status, devModeCode: sent.devCode || null, ipAddress: ipAddress || null,
  });

  return {
    ok: true, challengeId,
    delivery: { channel: sent.channel, status: sent.status, devCode: sent.devCode || null },
  };
}

export async function testOtpProvider(phone) {
  const settings = Store.getSettings();
  const waSettings = WhatsAppConnect.getSettings();
  const code = genCode();
  const sent = await Provider.sendOtp({ phone, code, waSettings, whatsappEnabled: !!settings.otp_whatsapp_enabled });
  return {
    ok: sent.status === 'sent',
    channel: sent.channel,
    status: sent.status,
    providerMessageId: sent.providerMessageId || null,
    testCode: sent.channel === 'manual' ? code : null,
  };
}
