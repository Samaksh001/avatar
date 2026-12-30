import { brand } from './brand.mjs';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { randomBytes, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, audit, sqlNow } from './db.mjs';
import * as R from './rules.mjs';
import * as K from './kyc.mjs';

const FILE = path.join(DATA_DIR, 'razorpayx.json');
const HOST = 'https://api.razorpay.com';
const MODES = { test: 'rzp_test_', live: 'rzp_live_' };
const DEF = { on: false, mode: 'test', keyId: '', keySecret: '', accountNumber: '', hookSecret: '', dailyMax: 25000 };
const fail = (status, message) => R.httpErr(status, message);
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

export function config() { try { return { ...DEF, ...JSON.parse(readFileSync(FILE, 'utf8')) }; } catch { return { ...DEF }; } }
const write = (c) => { writeFileSync(FILE + '.tmp', JSON.stringify(c, null, 2), { mode: 0o600 }); renameSync(FILE + '.tmp', FILE); };
const keyFits = (c) => !!c.keyId && c.keyId.startsWith(MODES[c.mode]);
const ready = (c) => c.on && keyFits(c) && !!c.keySecret && !!c.accountNumber;
export const live = (c = config()) => ready(c) && c.mode === 'live';

export function publicConfig(publicUrl = '') {
  const c = config();
  return { on: c.on, mode: c.mode, keyId: c.keyId, hasSecret: !!c.keySecret, accountNumber: c.accountNumber, dailyMax: c.dailyMax,
    hookUrl: `${publicUrl}/api/razorpayx/payout-hook`, hookSecret: c.hookSecret, test: probeView(c) };
}
const probeView = (c) => (c.probe ? { order: c.probe.order, status: c.probe.status, message: c.probe.message, utr: c.probe.utr, at: c.probe.at, hookAt: c.probe.hookAt || '' } : null);
export function saveConfig(b = {}, by = '') {
  const c = config(); const changed = [];
  const set = (k, v) => { if (c[k] !== v) { c[k] = v; changed.push(k); } };
  if (b.mode !== undefined) { if (!Object.hasOwn(MODES, b.mode)) throw fail(400, 'Pick Test or Live.'); if (b.mode !== c.mode) { set('mode', b.mode); set('on', false); } }
  if (b.keyId !== undefined) { const k = clip(b.keyId, 40); if (k && !/^rzp_(test|live)_[A-Za-z0-9]{6,30}$/.test(k)) throw fail(400, 'The Key ID starts with rzp_test_ or rzp_live_.'); set('keyId', k); }
  if (clip(b.keySecret, 100)) { const k = clip(b.keySecret, 100); if (/\s/.test(k) || k.length < 8) throw fail(400, 'That does not look like a Key Secret.'); set('keySecret', k); }
  if (b.accountNumber !== undefined) { const a = clip(b.accountNumber, 30).replace(/\s+/g, ''); if (a && !/^[0-9]{6,25}$/.test(a)) throw fail(400, 'The RazorpayX account number has only digits.'); set('accountNumber', a); }
  if (b.dailyMax !== undefined) { const n = Math.round(Number(b.dailyMax)); if (!(n >= 1 && n <= 1000000)) throw fail(400, 'The daily limit is ₹1 to ₹10,00,000.'); set('dailyMax', n); }
  if (!c.hookSecret) c.hookSecret = randomBytes(24).toString('hex');
  if (b.on !== undefined) {
    if (b.on && (!c.keyId || !c.keySecret || !c.accountNumber)) throw fail(400, 'Save the Key ID, the Key Secret and the account number first.');
    if (b.on && !keyFits(c)) throw fail(400, `${c.mode === 'live' ? 'Live' : 'Test'} needs a ${MODES[c.mode]}... Key ID.`);
    set('on', !!b.on);
  }
  write(c);
  if (changed.length) audit(by, 'razorpayx.settings', { changed: changed.filter((k) => k !== 'keySecret').concat(changed.includes('keySecret') ? ['key secret'] : []), on: c.on, mode: c.mode });
  return { ok: true };
}

// ---------- talking to RazorpayX ----------
let fetcher = (...a) => fetch(...a);
export function _fetchWith(f) { fetcher = f || ((...a) => fetch(...a)); } // tests
async function call(c, method, p, { body, key } = {}) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetcher(HOST + p, {
      method, signal: ctrl.signal, redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString('base64')}`, ...(key ? { 'X-Payout-Idempotency': key } : {}) },
      ...(body ? { body } : {}),
    });
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json };
  } catch (e) { return { status: 0, json: null, error: e?.name === 'AbortError' ? 'RazorpayX did not answer in time' : 'Could not reach RazorpayX' }; }
  finally { clearTimeout(t); }
}
const said = (r) => clip(r.json?.error?.description || r.error || `RazorpayX answered ${r.status}`, 120);
export async function checkConnection() {
  const c = config(); if (!c.keyId || !c.keySecret || !c.accountNumber) throw fail(400, 'Save the Key ID, the Key Secret and the account number first.');
  const r = await call(c, 'GET', `/v1/payouts?account_number=${encodeURIComponent(c.accountNumber)}&count=1`);
  if (r.status === 401 || r.status === 403) throw fail(502, `RazorpayX refused the key: ${said(r)}. Check the keys, and that this server's IP is on RazorpayX's allowed list.`);
  if (r.status !== 200 || !r.json) throw fail(502, said(r));
  return { ok: true, mode: c.mode, keyMatches: keyFits(c) };
}

// ---------- paying ----------
export const OPEN = ['sending', 'unknown', 'pending', 'review'];
export function ensure(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS payout_sends (
      id INTEGER PRIMARY KEY, payout_id INTEGER NOT NULL REFERENCES payouts(id), mode TEXT NOT NULL,
      order_id TEXT NOT NULL UNIQUE, amount INTEGER NOT NULL, dest TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'sending', -- sending / unknown / pending / review / success / failed / reversed
      message TEXT NOT NULL DEFAULT '', utr TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, checked_at TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS payout_sends_one ON payout_sends(payout_id, mode) WHERE status NOT IN ('failed','reversed');`);
  // RazorpayX's own payout id (pout_...) and the exact body sent, so a retry is byte-for-byte the same.
  const cols = d.prepare('PRAGMA table_info(payout_sends)').all().map((x) => x.name);
  if (!cols.includes('bank_ref')) d.exec("ALTER TABLE payout_sends ADD COLUMN bank_ref TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('req')) d.exec("ALTER TABLE payout_sends ADD COLUMN req TEXT NOT NULL DEFAULT ''");
}
const sendRow = (d, id) => d.prepare('SELECT * FROM payout_sends WHERE id=?').get(id);
export const lastSend = (d, payoutId, mode = 'live') => d.prepare('SELECT * FROM payout_sends WHERE payout_id=? AND mode=? ORDER BY id DESC LIMIT 1').get(payoutId, mode) || null;
const mark = (d, id, status, { message = '', utr = '' } = {}, now = Date.now()) =>
  d.prepare("UPDATE payout_sends SET status=?, message=?, utr=CASE WHEN ?<>'' THEN ? ELSE utr END, updated_at=?, checked_at=? WHERE id=?").run(status, clip(message, 160), utr, utr, sqlNow(now), sqlNow(now), id);
const touch = (d, id, now) => d.prepare('UPDATE payout_sends SET checked_at=? WHERE id=?').run(sqlNow(now), id);
export const view = (s) => s && { status: s.status, mode: s.mode, message: s.message, utr: s.utr, order: s.order_id, amount: s.amount, at: s.created_at };
const result = (d, id) => ({ ok: true, send: view(sendRow(d, id)) });
// RazorpayX wants 3-50 characters for a contact's name, and at least 4 for a bank account's.
// what the bank statement shows: letters and numbers only, 30 at most
const payNote = (what) => `${brand().firm.replace(/[^A-Za-z0-9 ]+/g, '').trim().slice(0, 29 - what.length) || 'Loyalty'} ${what}`.slice(0, 30);
const cleanName = (v) => (clip(String(v || '').replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' '), 50) || 'Loyalty member').padEnd(4, '.');

// The composite payout: contact + fund account + payout in one call. Amount in paise.
function payoutBody(d, p, s, c) {
  const u = d.prepare('SELECT * FROM users WHERE id=?').get(p.user_id); const k = K.rowOf(d, p.user_id);
  const phone = /^\d{10}$/.test(u.phone) ? u.phone : '';
  const name = cleanName(k?.name_at_bank || k?.bank_holder || u.name || u.shop_name);
  const contact = { name, type: 'customer', reference_id: s.customer, ...(phone ? { contact: phone } : {}) };
  const bank = p.kind === 'bank';
  const fund_account = bank
    ? { account_type: 'bank_account', bank_account: { name: clip(name, 120), ifsc: String(k.ifsc).toUpperCase(), account_number: k.account_no }, contact }
    : { account_type: 'vpa', vpa: { address: p.upi }, contact };
  return JSON.stringify({ account_number: c.accountNumber, amount: s.amount * 100, currency: 'INR', mode: bank ? 'IMPS' : 'UPI', purpose: 'payout',
    fund_account, queue_if_low_balance: true, reference_id: s.order_id, narration: payNote(`rewards ${p.id}`), notes: { payout: String(p.id) } });
}

export async function pay(d, payoutId, by, { now = Date.now() } = {}) {
  const c = config();
  if (!ready(c)) throw fail(409, 'RazorpayX payouts are off. Turn them on first, or pay from your bank app.');
  const get = () => d.prepare('SELECT * FROM payouts WHERE id=?').get(payoutId);
  let p = get(); if (!p) throw fail(404, 'No such payout.');
  if (!['upi', 'bank'].includes(p.kind)) throw fail(400, 'This one is a credit on the Tally bill, not a bank payment.');
  if (!['requested', 'approved', 'on_hold'].includes(p.status)) throw fail(409, `This payout is already ${p.status}.`);
  const amount = p.amount - p.tds;
  if (!(Number.isInteger(amount) && amount >= 1)) throw fail(400, 'Nothing is left to pay after TDS.');
  const before = lastSend(d, p.id, c.mode);
  let s = null, resend = false;
  if (before && OPEN.includes(before.status)) {
    // Only one RazorpayX may never have got goes again, with the same key and body (it cannot pay twice).
    if (before.status !== 'unknown') throw fail(409, 'This is already with RazorpayX. Wait for its answer.');
    if (await refresh(d, before.id, { now }) !== 'missing') return result(d, before.id);
    s = sendRow(d, before.id); resend = true;
  } else if (before?.status === 'success') throw fail(409, 'This is already paid.');
  else if (before?.status === 'failed' && !before.message.startsWith('Not accepted')) {
    // A failed payout can still change at RazorpayX: ask once more, and wait a little.
    await refresh(d, before.id, { now });
    if (sendRow(d, before.id).status !== 'failed') return result(d, before.id);
    if (now - Date.parse(`${before.updated_at.replace(' ', 'T')}Z`) < 30 * 60000) throw fail(409, 'The last try failed a short while ago. Wait 30 minutes before paying again, so it cannot go twice.');
  }
  // From here to the saved row nothing waits, so two taps cannot both get through.
  p = get();
  if (s) {
    if (d.prepare("UPDATE payout_sends SET status='sending', updated_at=? WHERE id=? AND status='unknown'").run(sqlNow(now), s.id).changes !== 1) throw fail(409, 'This is already with RazorpayX. Wait for its answer.');
    R.checkPayable(d, p, 'paid');
  } else {
    d.transaction(() => {
      if (c.mode === 'live') {
        if (p.status !== 'approved') { R.decidePayout(d, p.id, { status: 'approved', by, now }); p = get(); } else R.checkPayable(d, p, 'paid');
        const today = d.prepare("SELECT COALESCE(SUM(amount),0) n FROM payout_sends WHERE mode='live' AND status NOT IN ('failed','reversed') AND date(created_at,'+330 minutes')=?").get(R.ymd(now)).n;
        if (today + amount > c.dailyMax) throw fail(409, `This passes today's limit of ${inr(c.dailyMax)} (${inr(today)} sent). Pay it tomorrow, or raise the limit.`);
      } else R.checkPayable(d, p, 'paid');
      const nth = d.prepare('SELECT COUNT(*) n FROM payout_sends WHERE payout_id=? AND mode=?').get(p.id, c.mode).n + 1;
      const id = d.prepare('INSERT INTO payout_sends(payout_id, mode, order_id, amount, dest, customer, by_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(p.id, c.mode, `LOY${c.mode === 'live' ? 'P' : 'T'}${p.id}N${nth}`, amount, p.upi, `loy${p.user_id}`, by, sqlNow(now), sqlNow(now)).lastInsertRowid;
      s = sendRow(d, id);
      d.prepare('UPDATE payout_sends SET req=? WHERE id=?').run(payoutBody(d, p, s, c), id);
      s = sendRow(d, id);
      audit(by, 'payout.bank_sent', { id: p.id, userId: p.user_id, order: s.order_id, amount, mode: c.mode, via: 'RazorpayX' });
    })();
  }
  const r = await call(c, 'POST', '/v1/payouts', { body: s.req, key: s.order_id });
  if (r.status >= 200 && r.status < 300 && r.json?.id) { saveRef(d, s.id, r.json); apply(d, s.id, r.json, now); }
  else if (r.status === 401 || r.status === 403 || r.status === 400) {
    const look = r.status === 400 || resend ? await refresh(d, s.id, { now }) : 'missing';
    if (look === 'missing' && resend && now - Date.parse(`${s.created_at.replace(' ', 'T')}Z`) < 30 * 60000) mark(d, s.id, 'unknown', { message: `${said(r)}. Try again after 30 minutes.` }, now);
    else if (look === 'missing') mark(d, s.id, 'failed', { message: `Not accepted: ${said(r)}` }, now);
    else if (look === null) mark(d, s.id, 'unknown', { message: said(r) }, now);
  } else mark(d, s.id, 'unknown', { message: `${said(r)}. Asking RazorpayX what happened.` }, now);
  return result(d, s.id);
}
const saveRef = (d, id, o) => { if (/^pout_[A-Za-z0-9]{6,30}$/.test(String(o?.id || ''))) d.prepare("UPDATE payout_sends SET bank_ref=? WHERE id=? AND bank_ref=''").run(o.id, id); };

// RazorpayX's word on one payout, put on our books. Only called with an answer read from RazorpayX itself.
function apply(d, id, o, now) {
  const s = sendRow(d, id);
  if (o.reference_id !== s.order_id || Number(o.amount) !== s.amount * 100 || (s.bank_ref && o.id !== s.bank_ref)) {
    if (s.status === 'sending') mark(d, id, 'unknown', { message: 'RazorpayX answered about another payout or amount' }, now); else touch(d, id, now);
    return;
  }
  const why = clip(o.status_details?.description || o.failure_reason || o.error?.description || '', 120);
  if (o.status === 'processed') return paid(d, s, clip(o.utr, 40), now);
  if (o.status === 'reversed') {
    if (s.status === 'success') return cameBack(d, s, why, now);
    if (['failed', 'reversed'].includes(s.status)) return touch(d, id, now);
    return mark(d, id, 'failed', { message: why || 'RazorpayX sent the money back' }, now);
  }
  if (['failed', 'rejected', 'cancelled'].includes(o.status)) {
    if (s.status === 'success') return cameBack(d, s, why, now);
    if (['failed', 'reversed'].includes(s.status)) return touch(d, id, now);
    return mark(d, id, 'failed', { message: why || `RazorpayX: ${o.status}` }, now);
  }
  // Still moving (queued, pending, scheduled, processing). A finished one stays finished.
  if (!OPEN.includes(s.status)) return touch(d, id, now);
  const low = o.status === 'queued' && /balance/i.test(`${o.status_details?.reason || ''} ${why}`);
  const review = o.status === 'pending'; // waiting for an approval inside RazorpayX
  mark(d, id, review || low ? 'review' : 'pending', { message: low ? 'Waiting: not enough balance in RazorpayX. Add money there.' : review ? 'Waiting for approval inside RazorpayX' : '' }, now);
}
function paid(d, s, utr, now) {
  if (s.status === 'success') return touch(d, s.id, now);
  const p = d.prepare('SELECT * FROM payouts WHERE id=?').get(s.payout_id);
  const txn = /^[A-Za-z0-9/-]{4,40}$/.test(utr) ? utr : (s.bank_ref || s.order_id);
  const other = d.prepare("SELECT id FROM payout_sends WHERE payout_id=? AND mode=? AND id<>? AND status NOT IN ('failed','reversed')").get(s.payout_id, s.mode, s.id);
  // A "failed" one that went through after all, when another try, a hand payment or a rejection came first.
  if (other || (s.mode === 'live' && !['requested', 'approved', 'on_hold'].includes(p.status))) {
    const first = !s.message.startsWith('PAID AS WELL');
    d.prepare('UPDATE payout_sends SET message=?, utr=?, checked_at=? WHERE id=?').run('PAID AS WELL: RazorpayX says this earlier try went through too. Check RazorpayX.', txn, sqlNow(now), s.id);
    if (first) audit('RazorpayX', 'payout.paid_twice', { id: p.id, userId: p.user_id, order: s.order_id, utr: txn });
    return;
  }
  d.transaction(() => {
    mark(d, s.id, 'success', { utr: txn }, now);
    if (s.mode === 'live') R.settlePaid(d, p.id, { utr: txn, by: 'RazorpayX', now });
  })();
}
function cameBack(d, s, why, now) {
  d.transaction(() => {
    mark(d, s.id, 'reversed', { message: why || 'The money came back' }, now);
    if (s.mode === 'live') R.unsettle(d, s.payout_id, { reason: 'The money came back from the bank. %FIRM% is checking the account details.', by: 'RazorpayX', now });
  })();
}

// Ask RazorpayX about one payout. 'missing' = it never got it; null = no clear answer.
export async function refresh(d, id, { now = Date.now() } = {}) {
  const s = sendRow(d, id); const c = config();
  if (!s || c.mode !== s.mode || !c.keySecret) return null;
  if (s.bank_ref) {
    const r = await call(c, 'GET', `/v1/payouts/${encodeURIComponent(s.bank_ref)}`);
    if (r.status === 200 && r.json?.id) { apply(d, id, r.json, now); return sendRow(d, id).status; }
    touch(d, id, now); return null;
  }
  // No payout id yet (the answer to the send was lost): look it up by our reference.
  const r = await call(c, 'GET', `/v1/payouts?account_number=${encodeURIComponent(c.accountNumber)}&reference_id=${encodeURIComponent(s.order_id)}&count=10`);
  if (r.status !== 200 || !Array.isArray(r.json?.items)) { touch(d, id, now); return null; }
  const o = r.json.items.find((x) => x?.reference_id === s.order_id);
  if (o) { saveRef(d, id, o); apply(d, id, o, now); return sendRow(d, id).status; }
  touch(d, id, now);
  if (OPEN.includes(sendRow(d, id).status)) mark(d, id, 'unknown', { message: 'RazorpayX never got this payment. You can send it again (it cannot go twice).' }, now);
  return 'missing';
}
// Every 2 minutes: open ones (hourly once a day old), and for 3 days the finished ones every 6 hours,
// because money can still come back.
let busy = false;
export async function poll(d, { now = Date.now() } = {}) {
  const c = config(); if (busy || !c.keySecret || !c.accountNumber) return 0;
  busy = true; let n = 0;
  try {
    const t = (ms) => sqlNow(now - ms);
    const rows = d.prepare(`SELECT id FROM payout_sends WHERE mode=? AND (
        (status IN ('sending','unknown','pending','review') AND updated_at <= ? AND (created_at > ? OR COALESCE(checked_at,'') < ?) AND created_at > ?)
        OR (status IN ('success','failed') AND created_at > ? AND COALESCE(checked_at,'') < ?)) ORDER BY COALESCE(checked_at,'') LIMIT 40`)
      .all(c.mode, t(60e3), t(86400e3), t(3600e3), t(175 * 86400e3), t(3 * 86400e3), t(6 * 3600e3));
    for (const r of rows) { await refresh(d, r.id, { now }); n++; }
  } finally { busy = false; }
  return n;
}
export function startPolling(d) {
  // A restart in the middle of a call: RazorpayX may or may not have it. Ask, never assume.
  d.prepare("UPDATE payout_sends SET status='unknown', message='%FIRM% restarted while sending. Asking RazorpayX.' WHERE status='sending'").run();
  setInterval(() => { poll(d).catch((e) => console.error('RazorpayX check failed:', e?.message || e)); }, 120e3).unref();
}

const saveProbe = (order, patch) => { const c = config(); if (c.probe?.order !== order) return; c.probe = { ...c.probe, ...patch }; write(c); };
const probeTake = (order, o) => {
  if (o.reference_id !== order || Number(o.amount) !== 100) return saveProbe(order, { status: 'unknown', message: 'RazorpayX answered about another payout' });
  saveProbe(order, { id: clip(o.id, 40), status: clip(o.status, 20), utr: clip(o.utr, 40), message: clip(o.status_details?.description || '', 120) });
};
const testOnly = (c) => { if (c.mode !== 'test' || !keyFits(c)) throw fail(409, 'The test payment works only in Test mode, with a rzp_test_ key.'); if (!c.keySecret || !c.accountNumber) throw fail(400, 'Save the Key ID, the Key Secret and the account number first.'); };
export async function testPay(by = '', { now = Date.now() } = {}) {
  const c = config(); testOnly(c);
  const order = `LOYTEST${now.toString(36).toUpperCase()}${randomBytes(2).toString('hex').toUpperCase()}`;
  c.probe = { order, status: 'sending', message: '', utr: '', id: '', at: sqlNow(now), hookAt: '' }; write(c);
  audit(by, 'razorpayx.test_payment', { order });
  const body = JSON.stringify({ account_number: c.accountNumber, amount: 100, currency: 'INR', mode: 'UPI', purpose: 'payout',
    fund_account: { account_type: 'vpa', vpa: { address: 'success@razorpay' }, contact: { name: 'Loyalty Test', type: 'customer', reference_id: 'loytest' } },
    queue_if_low_balance: true, reference_id: order, narration: payNote('test') });
  const r = await call(c, 'POST', '/v1/payouts', { body, key: order });
  if (r.status >= 200 && r.status < 300 && r.json?.id) probeTake(order, r.json);
  else saveProbe(order, { status: r.status === 0 || r.status >= 500 ? 'unknown' : 'failed', message: said(r) });
  return { ok: true, test: probeView(config()) };
}
export async function probeRefresh() {
  const c = config(); if (!c.probe) return { ok: true, test: null }; testOnly(c);
  const { order, id } = c.probe;
  const r = id ? await call(c, 'GET', `/v1/payouts/${encodeURIComponent(id)}`) : await call(c, 'GET', `/v1/payouts?account_number=${encodeURIComponent(c.accountNumber)}&reference_id=${encodeURIComponent(order)}&count=10`);
  const o = id ? r.json : r.json?.items?.find((x) => x?.reference_id === order);
  if (r.status === 200 && o?.id) probeTake(order, o); else if (r.status !== 200) saveProbe(order, { message: said(r) });
  return { ok: true, test: probeView(config()) };
}

// ---------- the webhook ----------
// X-Razorpay-Signature = hex HMAC-SHA256 of the raw body, keyed with the webhook secret.
const same = (a, b) => timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(String(b)).digest());
export function hookAllowed(rawBody, signature) {
  const c = config(); if (!c.hookSecret || !rawBody || !signature) return false;
  return same(createHmac('sha256', c.hookSecret).update(rawBody).digest('hex'), String(signature).trim());
}
// RazorpayX waits 5 seconds for our answer, so the asking goes on after it.
export function hook(d, body) {
  const e = body?.payload?.payout?.entity || {};
  const c = config();
  if (c.probe && e.reference_id === c.probe.order) {
    saveProbe(c.probe.order, { hookAt: sqlNow() });
    probeRefresh().catch((x) => console.error('RazorpayX test check failed:', x?.message || x));
    return { ok: true };
  }
  const s = (typeof e.reference_id === 'string' && d.prepare('SELECT id FROM payout_sends WHERE order_id=?').get(e.reference_id.slice(0, 64)))
    || (typeof e.id === 'string' && /^pout_/.test(e.id) && d.prepare('SELECT id FROM payout_sends WHERE bank_ref=?').get(e.id.slice(0, 40)));
  if (s) refresh(d, s.id).catch((x) => console.error('RazorpayX check after a webhook failed:', x?.message || x));
  return { ok: true };
}

// ---------- whose account is it ----------
// RazorpayX charges for each account check, so it is not done: the UPI ID or account the member
// saved is used as saved. (Kept so the callers stay the same; returns "no answer".)
export async function checkName() { return null; }
