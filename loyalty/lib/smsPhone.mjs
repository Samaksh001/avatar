import { fill } from './brand.mjs';
import { smsEnv } from './smsSettings.mjs';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { sqlNow } from './db.mjs';
import { isReviewPhone } from './review.mjs';
import { httpErr } from './rules.mjs';

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const ALPHA = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const ONLINE_MS = 90e3;
const PAIR_MIN = 15;                  // a pairing code works for 15 minutes
const EXPIRE_MIN = 10;                // a code SMS older than this is useless: never send it late
const STUCK_MS = 120e3;               // "sending" with no answer for 2 min goes back in the queue (once)
export const PHONE_HOUR_MAX = 60;     // protects the SIM: operators block a number that sends too much
export const PHONE_DAY_MAX = 300;
export const NOTICE_HOUR_MAX = 20;
export const NOTICE_DAY_MAX = 100;
const CODE_KINDS = "('otp','test')";  // queued by enqueue(): a person is waiting for it
export const PHONE_TOKEN_DAYS = 180;
const tokenCutoff = (now) => sqlNow(now - PHONE_TOKEN_DAYS * 86400e3);
const expiresAt = (pairedAt) => sqlNow(Date.parse(pairedAt.replace(' ', 'T') + 'Z') + PHONE_TOKEN_DAYS * 86400e3);

// Long wait: the phone's request sleeps here until a message is queued.
const waiters = new Set();
function wake() { for (const w of [...waiters]) w(); }
export function waitForWork(ms) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); waiters.delete(done); resolve(); };
    const t = setTimeout(done, ms);
    waiters.add(done);
  });
}

export function newPairCode(d, now = Date.now()) {
  const raw = Array.from({ length: 8 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
  d.prepare('DELETE FROM sms_pair').run(); // only the newest code works
  d.prepare('INSERT INTO sms_pair(code_hash, expires_at) VALUES (?,?)').run(sha(raw), sqlNow(now + PAIR_MIN * 60e3));
  return { code: `${raw.slice(0, 4)}-${raw.slice(4)}`, minutes: PAIR_MIN };
}

export function pair(d, { code, name, version }, now = Date.now()) {
  const raw = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  const row = raw.length === 8 && d.prepare('SELECT * FROM sms_pair WHERE code_hash=?').get(sha(raw));
  if (!row || row.expires_at < sqlNow(now)) throw httpErr(400, 'That pairing code is wrong or too old. Make a new one on the admin page (SMS phone).');
  d.prepare('DELETE FROM sms_pair').run();
  const token = randomBytes(32).toString('hex');
  const label = String(name || 'Phone').trim().slice(0, 40) || 'Phone';
  const id = d.transaction(() => {
    d.prepare('UPDATE sms_phones SET revoked_at=? WHERE revoked_at IS NULL').run(sqlNow(now));
    return d.prepare('INSERT INTO sms_phones(name, token_hash, paired_at, last_seen, app_version) VALUES (?,?,?,?,?)')
      .run(label, sha(token), sqlNow(now), sqlNow(now), String(version || '').slice(0, 20)).lastInsertRowid;
  })();
  wake();
  return { ok: true, token, phoneId: id, name: label, expiresAt: expiresAt(sqlNow(now)) };
}

export function phoneForToken(d, token, now = Date.now()) {
  if (!token || String(token).length < 32) return null;
  const p = d.prepare('SELECT * FROM sms_phones WHERE token_hash=? AND revoked_at IS NULL AND paired_at >= ?').get(sha(token), tokenCutoff(now));
  if (p) d.prepare('UPDATE sms_phones SET last_seen=? WHERE id=?').run(sqlNow(now), p.id);
  return p || null;
}

export function onlinePhone(d, now = Date.now()) {
  return d.prepare('SELECT * FROM sms_phones WHERE revoked_at IS NULL AND paired_at >= ? AND last_seen >= ? ORDER BY last_seen DESC LIMIT 1').get(tokenCutoff(now), sqlNow(now - ONLINE_MS)) || null;
}

// SMS that went out (or are going) since ms: all kinds, or only codes / only notices.
function sentSince(d, ms, only = '') {
  const k = only === 'codes' ? ` AND kind IN ${CODE_KINDS}` : only === 'notices' ? ` AND kind NOT IN ${CODE_KINDS}` : '';
  return d.prepare(`SELECT COUNT(*) n FROM sms_out WHERE status IN ('sent','sending') AND created_at >= ?${k}`).get(sqlNow(ms)).n;
}

export function enqueue(d, { to, body, kind = 'otp' }, now = Date.now()) {
  if (!/^[6-9]\d{9}$/.test(String(to))) throw httpErr(400, 'Type a 10-digit mobile number.');
  if (!onlinePhone(d, now)) throw httpErr(503, 'Sign-in SMS is not working right now. Try again in a few minutes.');
  if (sentSince(d, now - 3600e3) >= PHONE_HOUR_MAX || sentSince(d, now - 86400e3) >= PHONE_DAY_MAX) throw httpErr(503, 'Too many sign-ins right now. Try again in an hour.');
  const id = d.prepare('INSERT INTO sms_out(to_phone, body, kind, created_at) VALUES (?,?,?,?)').run(String(to), fill(String(body)).slice(0, 300), kind, sqlNow(now)).lastInsertRowid;
  wake();
  return id;
}

// A notice to a customer (warranty started, replacement): no sign-in waits on
// it, so it waits for the SMS phone (up to a day) instead of failing. Only a
// server with OTP_MODE=phone queues it; anywhere else (dev, tests) it is kept
// as 'dev' and nothing ever leaves.
export const NOTICE_HOURS = 24;
export function notify(d, { to, body, kind = 'notice' }, now = Date.now()) {
  if (!/^[6-9]\d{9}$/.test(String(to))) throw httpErr(400, 'Type a 10-digit mobile number.');
  if (kind === 'otp') throw httpErr(400, 'Sign-in codes go through enqueue.');
  const live = smsEnv().OTP_MODE === 'phone' && !process.env.SCAN_TEST && !isReviewPhone(to);
  const id = d.prepare('INSERT INTO sms_out(to_phone, body, kind, status, created_at) VALUES (?,?,?,?,?)')
    .run(String(to), fill(String(body)).slice(0, 300), kind, live ? 'queued' : 'dev', sqlNow(now)).lastInsertRowid;
  if (live) wake();
  return { id, status: live ? 'queued' : 'dev' };
}

export function noticeStatus(d, ids) {
  const get = d.prepare(`SELECT id, status, error, done_at FROM sms_out WHERE id=? AND kind NOT IN ${CODE_KINDS}`);
  return [...new Set(ids.map(Number))].filter((n) => Number.isInteger(n) && n > 0).slice(0, 50).map((n) => get.get(n)).filter(Boolean)
    .map((r) => ({ id: r.id, status: r.status, error: r.error, doneAt: r.done_at ? r.done_at.replace(' ', 'T') + 'Z' : null }));
}

export function take(d, phone, now = Date.now(), max = 5) {
  d.prepare("UPDATE sms_out SET status='expired', body='', done_at=? WHERE status IN ('queued','sending') AND kind='otp' AND created_at < ?").run(sqlNow(now), sqlNow(now - EXPIRE_MIN * 60e3));
  d.prepare("UPDATE sms_out SET status='expired', body='', done_at=? WHERE status IN ('queued','sending') AND kind<>'otp' AND created_at < ?").run(sqlNow(now), sqlNow(now - NOTICE_HOURS * 3600e3));
  d.prepare("UPDATE sms_out SET status='queued' WHERE status='sending' AND tries < 2 AND picked_at < ?").run(sqlNow(now - STUCK_MS));
  const rows = d.prepare(`SELECT id, to_phone, body FROM sms_out WHERE status='queued' AND kind IN ${CODE_KINDS} ORDER BY kind='test', id LIMIT ?`).all(max);
  const room = Math.min(max - rows.length,
    NOTICE_HOUR_MAX - sentSince(d, now - 3600e3, 'notices'), NOTICE_DAY_MAX - sentSince(d, now - 86400e3, 'notices'),
    PHONE_HOUR_MAX - sentSince(d, now - 3600e3), PHONE_DAY_MAX - sentSince(d, now - 86400e3));
  if (room > 0) rows.push(...d.prepare(`SELECT id, to_phone, body FROM sms_out WHERE status='queued' AND kind NOT IN ${CODE_KINDS} ORDER BY id LIMIT ?`).all(room));
  const mark = d.prepare("UPDATE sms_out SET status='sending', phone_id=?, picked_at=?, tries=tries+1 WHERE id=? AND status='queued'");
  return rows.filter((r) => mark.run(phone.id, sqlNow(now), r.id).changes).map((r) => ({ id: r.id, to: '+91' + r.to_phone, body: r.body }));
}

export function done(d, phone, { id, ok, error }, now = Date.now()) {
  const r = d.prepare(`UPDATE sms_out SET status=?, error=?, body='', done_at=? WHERE id=? AND phone_id=? AND status='sending'`)
    .run(ok ? 'sent' : 'failed', ok ? null : String(error || 'failed').slice(0, 200), sqlNow(now), +id, phone.id);
  return { ok: true, updated: r.changes };
}

export function heartbeat(d, phone, { version, battery } = {}) {
  d.prepare('UPDATE sms_phones SET app_version=COALESCE(?, app_version), battery=COALESCE(?, battery) WHERE id=?')
    .run(version ? String(version).slice(0, 20) : null, Number.isFinite(+battery) && battery !== null && battery !== '' ? Math.round(+battery) : null, phone.id);
}

export function status(d, now = Date.now()) {
  const phones = d.prepare('SELECT id, name, paired_at, last_seen, app_version, battery FROM sms_phones WHERE revoked_at IS NULL ORDER BY id DESC').all()
    .map((p) => {
      const expires_at = expiresAt(p.paired_at);
      return { ...p, online: !!p.last_seen && p.last_seen >= sqlNow(now - ONLINE_MS), expires_at, expired: expires_at < sqlNow(now),
        days_left: Math.max(0, Math.floor((Date.parse(expires_at.replace(' ', 'T') + 'Z') - now) / 86400e3)) };
    });
  const day = Object.fromEntries(d.prepare('SELECT status, COUNT(*) n FROM sms_out WHERE created_at >= ? GROUP BY status').all(sqlNow(now - 86400e3)).map((r) => [r.status, r.n]));
  const recent = d.prepare('SELECT id, to_phone, kind, status, error, created_at, done_at FROM sms_out ORDER BY id DESC LIMIT 30').all()
    .map((r) => ({ ...r, to_phone: r.to_phone.slice(0, 2) + '••••' + r.to_phone.slice(-4) }));
  const waiting = (codes) => d.prepare(`SELECT COUNT(*) n FROM sms_out WHERE status='queued' AND kind ${codes ? '' : 'NOT '}IN ${CODE_KINDS}`).get().n;
  return {
    paired: phones.find((p) => !p.expired) || null, phones, today: day, lastHour: sentSince(d, now - 3600e3), hourMax: PHONE_HOUR_MAX, dayMax: PHONE_DAY_MAX,
    codes: { lastHour: sentSince(d, now - 3600e3, 'codes'), lastDay: sentSince(d, now - 86400e3, 'codes'), waiting: waiting(true) },
    notices: { lastHour: sentSince(d, now - 3600e3, 'notices'), hourMax: NOTICE_HOUR_MAX, lastDay: sentSince(d, now - 86400e3, 'notices'), dayMax: NOTICE_DAY_MAX, waiting: waiting(false) },
    recent,
  };
}

// For /healthz: did the paired phone ask for work in the last 10 minutes?
export function health(d, now = Date.now()) {
  const p = d.prepare('SELECT last_seen FROM sms_phones WHERE revoked_at IS NULL AND paired_at >= ? ORDER BY last_seen DESC LIMIT 1').get(tokenCutoff(now));
  return { paired: !!p, lastSeen: p?.last_seen || null, checkedIn10m: !!p?.last_seen && p.last_seen >= sqlNow(now - 10 * 60e3) };
}

export function revoke(d, id, now = Date.now()) {
  const r = d.prepare('UPDATE sms_phones SET revoked_at=? WHERE id=? AND revoked_at IS NULL').run(sqlNow(now), +id);
  wake(); // its waiting request ends and is refused next time
  return r.changes; // 1 = removed, 0 = no such paired phone
}
