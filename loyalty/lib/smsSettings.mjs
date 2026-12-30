// How sign-in codes go out. The owner picks it on the "Sign-in codes" page; it is kept in <data>/sms.json.
// Settings given to the server when it starts (OTP_MODE, ...) win, so a hosted server can fix them.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.mjs';

const FILE = () => path.join(DATA_DIR, 'sms.json');
const read = () => { try { return JSON.parse(readFileSync(FILE(), 'utf8')) || {}; } catch { return {}; } };
export const fixedByServer = () => !!String(process.env.OTP_MODE || '').trim();
export function smsEnv() {
  if (fixedByServer()) return process.env;
  const s = read();
  return { NODE_ENV: process.env.NODE_ENV, OTP_MODE: ['phone', 'httpsms', 'sms'].includes(s.mode) ? s.mode : '', HTTPSMS_KEY: s.key || '', HTTPSMS_FROM: s.from || '', SMS_URL: s.url || '' };
}
const bad = (m) => Object.assign(new Error(m), { status: 400 });
export function saveSms(b) {
  if (fixedByServer()) throw Object.assign(new Error('This is fixed in the server settings, so it cannot be changed here.'), { status: 409 });
  const old = read(), mode = String(b.mode || '');
  if (!['', 'phone', 'httpsms', 'sms'].includes(mode)) throw bad('Pick one of the ways on the page.');
  const next = { ...old, mode };
  if (mode === 'httpsms') {
    next.key = String(b.key || '').trim().slice(0, 200) || old.key || ''; // empty = keep the saved key
    next.from = String(b.from || '').replace(/\D/g, '').slice(-10);
    if (!next.key) throw bad('Paste the key from your httpSMS account.');
    if (!/^[6-9]\d{9}$/.test(next.from)) throw bad('Type the 10-digit number of the phone that sends the SMS.');
  }
  if (mode === 'sms') {
    next.url = String(b.url || '').trim().slice(0, 600) || old.url || '';
    if (!/^https:\/\/[^\s]+$/.test(next.url) || !next.url.includes('{phone}') || !next.url.includes('{otp}')) throw bad('The web address must start with https:// and have {phone} and {otp} in it.');
  }
  writeFileSync(`${FILE()}.tmp`, JSON.stringify(next)); renameSync(`${FILE()}.tmp`, FILE());
}
/** What the page may show: never the key or the full address. */
export function smsChoice() {
  const s = read(), e = smsEnv();
  return { choice: fixedByServer() ? e.OTP_MODE : s.mode || '', fixed: fixedByServer(), hasKey: !!s.key, from: s.from || '', hasUrl: !!s.url, urlHost: (() => { try { return new URL(s.url).host; } catch { return ''; } })() };
}
