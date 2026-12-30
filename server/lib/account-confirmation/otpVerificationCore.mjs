import { constantTimeEqual, randomSecret } from '../../../cloud/shared/bridgeProtocol.mjs';
import { sha256Hex } from '../../../cloud/shared/syncSha256.mjs';
import * as Store from './accountConfirmationStore.mjs';

const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 100_000;
function randomHex(byteLength) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
async function pbkdf2Hex(value, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(String(value)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: encoder.encode(salt), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, key, 512);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function hashSecret(value, salt = randomHex(16)) {
  return `${salt}$${await pbkdf2Hex(value, salt)}`;
}
export async function verifySecret(value, stored) {
  const [salt, hash] = String(stored || '').split('$');
  if (!salt || !hash) return false;
  const check = await pbkdf2Hex(value, salt);
  return constantTimeEqual(check, hash);
}
export function sha256(value) { return sha256Hex(String(value)); }
export function genCode() {
  const value = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(value).padStart(6, '0');
}

export const PURPOSE = { PORTAL_ACCESS: 'portal_access' };

async function validateAndConsumeOtp({ challengeId, code, phone }) {
  const challenge = Store.getOtpChallenge(challengeId);
  if (!challenge) return { ok: false, error: 'Verification code not found. Please request a new one.' };
  if (phone && challenge.phone_normalized !== phone) return { ok: false, error: 'Verification code not found. Please request a new one.' };
  if (challenge.consumed) return { ok: false, error: 'This code has already been used. Please request a new one.' };
  if (new Date(challenge.expires_at).getTime() < Date.now()) return { ok: false, error: 'This code has expired. Please request a new one.' };
  if (challenge.attempts >= challenge.max_attempts) return { ok: false, error: 'Too many incorrect attempts. Please request a new code.' };

  if (!(await verifySecret(code, challenge.otp_hash))) {
    Store.incrementOtpAttempts(challengeId);
    const remaining = challenge.max_attempts - (challenge.attempts + 1);
    return { ok: false, error: remaining > 0 ? `Incorrect code. ${remaining} attempt(s) remaining.` : 'Incorrect code. No attempts remaining — please request a new code.' };
  }
  Store.markOtpVerified(challengeId);
  return { ok: true, challenge };
}

export function mintSession({ requestId, retailerId, phone, ipAddress, userAgent }) {
  const settings = Store.getSettings();
  const sessionToken = randomSecret(32);
  const sessionTokenHash = sha256(sessionToken);
  const expiresAt = new Date(Date.now() + settings.session_ttl_minutes * 60_000).toISOString();
  Store.createSession({ requestId, sessionTokenHash, phoneNormalized: phone, retailerId, expiresAt, ipAddress, userAgent });
  return { sessionToken, expiresAt };
}

export async function verifyOtp({ challengeId, code, requestId, retailerId, phone, ipAddress, userAgent }) {
  const result = await validateAndConsumeOtp({ challengeId, code, phone });
  if (!result.ok) return result;
  if (requestId) Store.updateRequest(requestId, { otp_verified_at: new Date().toISOString() });
  return { ok: true, ...mintSession({ requestId, retailerId, phone, ipAddress, userAgent }) };
}

export async function verifyPhoneOnly({ challengeId, code, phone }) {
  const result = await validateAndConsumeOtp({ challengeId, code, phone });
  if (!result.ok) return result;
  return { ok: true };
}

export function requireVerifiedPhoneChallenge(challengeId, phone) {
  const challenge = Store.getOtpChallenge(challengeId);
  if (!challenge) return { ok: false, error: 'Your verification has expired. Please verify your phone number again.' };
  if (challenge.phone_normalized !== phone) return { ok: false, error: 'Your verification has expired. Please verify your phone number again.' };
  if (!challenge.verified_at) return { ok: false, error: 'Your verification has expired. Please verify your phone number again.' };
  const settings = Store.getSettings();
  const ageMin = (Date.now() - new Date(challenge.verified_at).getTime()) / 60_000;
  if (ageMin > settings.session_ttl_minutes) return { ok: false, error: 'Your verification has expired. Please verify your phone number again.' };
  return { ok: true };
}

export function listRequestsForVerifiedPhone(challengeId, phone) {
  const gate = requireVerifiedPhoneChallenge(challengeId, phone);
  if (!gate.ok) return gate;
  return { ok: true, requests: Store.listRequestsByPhone(phone) };
}

export function selectPhoneRequest(challengeId, phone, requestId, ipAddress, userAgent) {
  const gate = requireVerifiedPhoneChallenge(challengeId, phone);
  if (!gate.ok) return gate;
  const request = Store.getRequest(requestId);
  if (!request || request.phone_normalized !== phone) return { ok: false, error: 'Confirmation request not found.' };
  Store.updateRequest(request.id, { otp_verified_at: new Date().toISOString() });
  return { ok: true, ...mintSession({ requestId: request.id, retailerId: request.retailer_id, phone, ipAddress, userAgent }) };
}

export function resolvePortalSession(sessionToken) {
  if (!sessionToken) return null;
  const row = Store.getSessionByHash(sha256(sessionToken));
  if (!row) return null;
  if (row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row;
}

export function getManualRelayCode(requestId, phone) {
  const challenge = Store.latestOtpChallenge(phone, PURPOSE.PORTAL_ACCESS);
  if (!challenge || String(challenge.request_id) !== String(requestId)) return null;
  if (challenge.provider_status !== 'manual_relay') return null;
  if (challenge.consumed) return null;
  if (new Date(challenge.expires_at).getTime() < Date.now()) return null;
  return { code: challenge.dev_mode_code, expiresAt: challenge.expires_at, attempts: challenge.attempts, maxAttempts: challenge.max_attempts };
}
