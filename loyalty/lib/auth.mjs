import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { open, sqlNow, addDays, settings } from './db.mjs';
import { httpErr, EARNER_ROLES } from './rules.mjs';
import { fill } from './brand.mjs';
import { smsEnv } from './smsSettings.mjs';
import { enqueue } from './smsPhone.mjs';
import { isReviewPhone, reviewCodeOk } from './review.mjs';

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
export const cleanPhone = (p) => {
  const digits = String(p || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
};

// ---- how codes go out ----
const MODES = ['phone', 'httpsms', 'sms', 'dev'];
export function otpConfig(env = smsEnv()) {
  const mode = String(env.OTP_MODE || '').trim();
  if (!mode) return { mode: '', problem: 'No way to send sign-in codes is picked yet. Members cannot sign in until you pick one.' };
  if (!MODES.includes(mode)) return { mode, problem: `OTP_MODE=${mode.slice(0, 20)} is not a known mode. Use phone, httpsms, sms or dev.` };
  if (mode === 'httpsms' && !(env.HTTPSMS_KEY && cleanPhone(env.HTTPSMS_FROM))) return { mode, problem: 'OTP_MODE=httpsms needs HTTPSMS_KEY and HTTPSMS_FROM (the 10-digit number of the sending phone).' };
  if (mode === 'sms' && !(/^https?:\/\//.test(env.SMS_URL || '') && env.SMS_URL.includes('{phone}') && env.SMS_URL.includes('{otp}'))) return { mode, problem: 'OTP_MODE=sms needs SMS_URL, a web address with {phone} and {otp} in it.' };
  if (mode === 'dev' && env.NODE_ENV === 'production' && env.SCAN_ALLOW_DEV_OTP !== '1') return { mode, problem: 'OTP_MODE=dev only writes codes to the log, and NODE_ENV=production. Set the real OTP_MODE (phone), or SCAN_ALLOW_DEV_OTP=1 if this really is a test server.' };
  return { mode, problem: null };
}
let warned = '';
export function checkOtpConfig(env = smsEnv()) {
  const c = otpConfig(env);
  if (c.problem && c.problem !== warned) {
    warned = c.problem;
    console.error(`\n  !!!!! SIGN-IN CODES ARE NOT WORKING: ${c.problem}\n  !!!!! Pick a way on the "Sign-in codes" page of the loyalty admin.\n`);
  }
  return c;
}
const callUs = (d) => { const p = String(settings(d).officePhone || ''); return /^\d{10}$/.test(p) ? ` Call %FIRM% on ${p}.` : ' Call %FIRM%.'; };

export function signInRefusal(u) {
  if (!u) return null;
  if (u.status === 'blocked') return 'This account is blocked in %APP% Loyalty. Call %FIRM%.';
  if (u.status === 'rejected' && !EARNER_ROLES.includes(u.role)) return 'This account is not active in %APP% Loyalty. Call %FIRM%.';
  return null;
}

// The code itself is answered only on a demo or test copy that is open on this computer alone.
export const showCodes = () => process.env.SCAN_DEV === '1' && process.env.NODE_ENV !== 'production' && (process.env.SCAN_TEST_CODES === '1' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(process.env.SCAN_PUBLIC_URL || 'http://localhost'));
const OTP_TTL_MIN = 10;
export const OTP_LIMITS = { coolDownS: 60, perHour: 5, perDay: 10, missesPerHour: 10 };
const waitText = (ms) => { const m = Math.max(1, Math.ceil(ms / 60e3)); return m < 60 ? `${m} minute${m > 1 ? 's' : ''}` : `${Math.ceil(m / 60)} hour${m > 60 ? 's' : ''}`; };
const events = (d, p, kind, since) => d.prepare('SELECT at FROM otp_events WHERE phone=? AND kind=? AND at > ? ORDER BY at').all(p, kind, since).map((r) => r.at);
const tooMany = (message, { haveCode = false, retryInSec } = {}) => Object.assign(httpErr(429, message), { haveCode, retryInSec });

function sendLimit(d, p, now) {
  const L = OTP_LIMITS;
  const day = events(d, p, 'send', now - 86400e3);
  const hour = day.filter((t) => t > now - 3600e3);
  const last = day[day.length - 1];
  if (last && now - last < L.coolDownS * 1000) {
    const s = Math.ceil((last + L.coolDownS * 1000 - now) / 1000);
    return tooMany(`We just sent a code to this number. Type it, or ask again in ${s} seconds.`, { haveCode: true, retryInSec: s });
  }
  if (hour.length < L.perHour && day.length < L.perDay) return null;
  const freeAt = Math.max(hour.length >= L.perHour ? hour[hour.length - L.perHour] + 3600e3 : 0, day.length >= L.perDay ? day[day.length - L.perDay] + 86400e3 : 0);
  // The newest code we sent stays good until this number may ask again.
  d.prepare('UPDATE otps SET expires_at=? WHERE phone=? AND expires_at < ?').run(sqlNow(freeAt), p, sqlNow(freeAt));
  const haveCode = !!d.prepare('SELECT 1 FROM otps WHERE phone=?').get(p);
  return tooMany(haveCode
    ? `This number has asked for many codes. Type the newest code we sent you by SMS (it still works), or ask again in ${waitText(freeAt - now)}.`
    : `Too many codes asked for this number. Try again in ${waitText(freeAt - now)}.`, { haveCode, retryInSec: Math.ceil((freeAt - now) / 1000) });
}

export async function sendOtp(phone, d = open(), now = Date.now()) {
  const p = cleanPhone(phone);
  if (!p) throw httpErr(400, 'Type a 10-digit mobile number.');
  if (isReviewPhone(p)) return { ok: true };
  const env = smsEnv(), cfg = checkOtpConfig(env);
  if (cfg.problem) throw httpErr(503, `Sign-in codes are not working right now.${callUs(d)}`);
  // A blocked number gets no SMS at all.
  const accounts = d.prepare("SELECT role, status FROM users WHERE phone=? AND deleted_at IS NULL AND role<>'customer'").all(p);
  if (accounts.length && accounts.every((u) => signInRefusal(u))) throw httpErr(403, signInRefusal(accounts.find((u) => u.status === 'blocked') || accounts[0]));
  const stop = sendLimit(d, p, now);
  if (stop) throw stop;

  const otp = String(randomInt(0, 1e6)).padStart(6, '0');
  const text = fill(`${otp} is your %APP% Loyalty code. It works for ${OTP_TTL_MIN} minutes. Do not share it.`);
  const slot = d.prepare("INSERT INTO otp_events(phone, kind, at) VALUES (?, 'send', ?)").run(p, now).lastInsertRowid;
  const save = () => {
    d.prepare(`INSERT INTO otps(phone, code_hash, expires_at, tries, sent_count, first_sent_at) VALUES (?,?,?,0,1,?)
      ON CONFLICT(phone) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, tries=0`)
      .run(p, sha(p + otp), sqlNow(now + OTP_TTL_MIN * 60e3), sqlNow(now));
    d.prepare('DELETE FROM otp_events WHERE at < ?').run(now - 86400e3);
  };
  try {
    if (cfg.mode === 'phone') {
      try { enqueue(d, { to: p, body: text }, now); }
      catch (e) {
        const admin = d.prepare("SELECT 1 FROM users WHERE phone=? AND role='admin' AND deleted_at IS NULL").get(p);
        if (admin && e.status === 503) throw httpErr(503, 'The SMS phone is not connected. Open the loyalty admin from %APP% (Control → Loyalty) and look at the "Sign-in codes" page.');
        throw e;
      }
      save();
      return { ok: true };
    }
    if (cfg.mode === 'httpsms') {
      const from = '+91' + cleanPhone(env.HTTPSMS_FROM);
      const r = await fetch('https://api.httpsms.com/v1/messages/send', {
        method: 'POST',
        headers: { 'x-api-key': env.HTTPSMS_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ from, to: '+91' + p, content: text }),
        signal: AbortSignal.timeout(15000),
      }).catch(() => null);
      if (!r || !r.ok) { console.error(`  [OTP httpsms] send failed: ${r ? r.status : 'no answer'}`); throw httpErr(502, 'Could not send the SMS. Try again in a minute.'); }
      save();
      return { ok: true };
    }
    if (cfg.mode === 'sms') {
      const url = env.SMS_URL.replace('{phone}', p).replace('{otp}', otp);
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (!r || !r.ok) { console.error(`  [OTP sms] send failed: ${r ? r.status : 'no answer'}`); throw httpErr(502, 'Could not send the SMS. Try again in a minute.'); }
      save();
      return { ok: true };
    }
    save();
    console.log(`  [OTP dev] ${p}: ${otp}`);
    return { ok: true, ...(showCodes() ? { devOtp: otp } : {}) };
  } catch (e) {
    d.prepare('DELETE FROM otp_events WHERE id=?').run(slot);
    throw e;
  }
}

export function checkOtp(phone, otp, d = open(), now = Date.now(), { consume = true } = {}) {
  const p = cleanPhone(phone);
  if (!p) throw httpErr(400, 'The code has expired. Ask for a new one.');
  const misses = events(d, p, 'miss', now - 3600e3);
  if (misses.length >= OTP_LIMITS.missesPerHour) throw httpErr(429, `Too many wrong codes for this number. Try again in ${waitText(misses[misses.length - OTP_LIMITS.missesPerHour] + 3600e3 - now)}.`);
  if (isReviewPhone(p)) {
    if (reviewCodeOk(otp)) return p;
    d.prepare("INSERT INTO otp_events(phone, kind, at) VALUES (?, 'miss', ?)").run(p, now);
    throw httpErr(400, 'That code is not right.');
  }
  const row = d.prepare('SELECT * FROM otps WHERE phone=?').get(p);
  if (!row || row.expires_at < sqlNow(now)) throw httpErr(400, 'The code has expired. Ask for a new one.');
  if (row.code_hash !== sha(p + String(otp || '').trim())) {
    d.prepare("INSERT INTO otp_events(phone, kind, at) VALUES (?, 'miss', ?)").run(p, now);
    throw httpErr(400, 'That code is not right.');
  }
  if (consume) useOtp(p, otp, d);
  return p;
}
export function useOtp(phone, otp, d = open()) {
  const p = cleanPhone(phone);
  if (p && isReviewPhone(p) && reviewCodeOk(otp)) return p; // the fixed code is not used up
  const r = p ? d.prepare('DELETE FROM otps WHERE phone=? AND code_hash=?').run(p, sha(p + String(otp || '').trim())) : { changes: 0 };
  if (!r.changes) throw httpErr(400, 'The code has expired. Ask for a new one.');
  d.prepare('DELETE FROM otp_events WHERE phone=?').run(p); // this person has the number: its counts start again
  return p;
}

// ---- sessions ----
const SESSION_DAYS = 180;
export function startSession(userId, d = open(), now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  d.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha(token), userId, sqlNow(addDays(now, SESSION_DAYS)));
  return token;
}
export function userForToken(token, d = open(), now = Date.now()) {
  if (!token) return null;
  const s = d.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND expires_at > ?').get(sha(token), sqlNow(now));
  if (!s) return null;
  const u = d.prepare('SELECT * FROM users WHERE id=? AND deleted_at IS NULL').get(s.user_id) || null;
  return u && !signInRefusal(u) ? u : null; // a blocked account is signed out at once
}
export function endSession(token, d = open()) { if (token) d.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token)); }

export const SSO_MAX_AGE_MS = 10 * 60e3;
export function signSso(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
export function verifySso(token, secret, now = Date.now()) {
  if (!secret) throw httpErr(503, 'Sign-in from %APP% is not set up on this server.');
  const [body, sig, extra] = String(token || '').split('.');
  if (!body || !sig || extra !== undefined) throw httpErr(400, 'This sign-in link is broken.');
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw httpErr(401, 'This sign-in link is not from %APP%.');
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { throw httpErr(400, 'This sign-in link is broken.'); }
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw httpErr(400, 'This sign-in link is broken.');
  const ms = (t) => (Number.isFinite(t) && t < 1e11 ? t * 1000 : t);
  p.exp = ms(p.exp); if (p.iat !== undefined) p.iat = ms(p.iat);
  if (!Number.isFinite(p.exp)) throw httpErr(401, 'This sign-in link is not valid.');
  if (!(p.exp > now)) throw httpErr(401, 'This sign-in link has expired. Open %APP% Loyalty from the app again.');
  if (p.exp > now + SSO_MAX_AGE_MS) throw httpErr(401, 'This sign-in link is not valid.');
  if (p.iat !== undefined && !(Number.isFinite(p.iat) && now - p.iat <= SSO_MAX_AGE_MS && p.iat <= now + 2 * 60e3)) throw httpErr(401, 'This sign-in link has expired. Open %APP% Loyalty from the app again.');
  const nonceOk = typeof p.nonce === 'string' && p.nonce.length >= 8 && p.nonce.length <= 100;
  let kind;
  if (p.v === 1) kind = 'retailer';
  else if (p.kind === 'admin' && p.v === undefined) kind = 'admin';
  else throw httpErr(401, 'This sign-in link is not valid.');
  if (!nonceOk || p.iat === undefined) throw httpErr(400, 'This sign-in link is broken.');
  if (kind === 'admin' && !String(p.bi ?? '').replace(/[^\w-]/g, '')) throw httpErr(400, 'This sign-in link is broken.');
  return { ...p, kind, once: `n:${p.nonce}` };
}
// A link works once: its one-time value is kept a little longer than any link can live.
export function useSsoOnce(d, p, now = Date.now()) {
  d.prepare('DELETE FROM sso_nonces WHERE at < ?').run(now - SSO_MAX_AGE_MS - 5 * 60e3);
  if (d.prepare('INSERT OR IGNORE INTO sso_nonces(nonce, at) VALUES (?,?)').run(String(p.once), now).changes === 0) {
    throw httpErr(401, 'This sign-in link was already used. Open %APP% Loyalty from the app again.');
  }
}
