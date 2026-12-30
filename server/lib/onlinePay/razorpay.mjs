import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { DATA_ROOT } from '../../appPaths.mjs';
import { keptMetaDb } from '../metaDbRuntime.mjs';
import { normName } from '../util.mjs';
import { isLocked, lock, unlock } from '../secretBox.mjs';
import { profile } from '../companyProfileCore.mjs';

export const HOOK_PATH = '/api/retailer/razorpay-hook';
export const MAX_RUPEES = 500000;
const FILE = path.join(DATA_ROOT, 'secrets', 'razorpay.json');
const MODES = ['test', 'live'];
const DEF = { on: false, mode: 'test', keys: {}, hookSecret: '', testShops: [] };
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const iso = (ms) => new Date(ms).toISOString();
export const rs = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const FAKE = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.RAZORPAY_FAKE_BASE || '') ? process.env.RAZORPAY_FAKE_BASE : '';
const HOST = FAKE || 'https://api.razorpay.com';
const goodUrl = (u) => /^https:\/\/([a-z0-9-]+\.)*(rzp\.io|razorpay\.com)\//i.test(String(u || '')) || (!!FAKE && String(u).startsWith('http://'));

/** The same settings with every secret passed through fn (lock before saving, unlock after reading). */
const withSecrets = (c, fn) => ({ ...c, hookSecret: fn(c.hookSecret), keys: Object.fromEntries(Object.entries(c.keys || {}).map(([m, k]) => [m, { ...k, keySecret: fn(k?.keySecret) }])) });
export function config() {
  let saved;
  try { saved = { ...DEF, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return { ...DEF, keys: {}, testShops: [] }; }
  const c = withSecrets(saved, unlock);
  const plain = [saved.hookSecret, ...Object.values(saved.keys || {}).map((k) => k?.keySecret)].some((v) => v && !isLocked(v));
  if (plain) { try { write(c); } catch (e) { console.warn('  Online payment keys could not be locked:', e?.message || e); } }
  return c;
}
function write(c) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(withSecrets(c, lock), null, 2), { mode: 0o600 });
  fs.renameSync(`${FILE}.tmp`, FILE);
}
const keysOf = (c, mode) => { const k = c.keys?.[mode]; return k?.keyId && k?.keySecret ? k : null; };
const ready = (c) => c.on === true && MODES.includes(c.mode) && !!keysOf(c, c.mode);

export function publicConfig(publicUrl = '') {
  const c = config();
  const key = (m) => ({ keyId: c.keys?.[m]?.keyId || '', hasSecret: !!c.keys?.[m]?.keySecret });
  return { on: c.on === true, mode: c.mode, test: key('test'), live: key('live'), hookUrl: `${publicUrl}${HOOK_PATH}`, hookSecret: c.hookSecret, testShops: c.testShops };
}
export function saveConfig(b = {}) {
  const c = config();
  const changed = [];
  if (b.mode !== undefined) {
    if (!MODES.includes(b.mode)) throw err('Pick Test or Live.');
    if (b.mode !== c.mode) { c.mode = b.mode; c.on = false; changed.push('mode'); }
  }
  if (b.remove !== undefined) {
    if (!MODES.includes(b.remove)) throw err('Pick the Test or the Live key.');
    if (c.keys?.[b.remove]) {
      const { [b.remove]: _gone, ...rest } = c.keys;
      c.keys = rest;
      if (c.mode === b.remove) c.on = false;
      changed.push(`${b.remove} key removed`);
    }
  }
  const id = clip(b.keyId, 60);
  const secret = clip(b.keySecret, 120);
  if (id || secret) {
    const m = /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/.exec(id);
    if (!m) throw err('The Key ID starts with rzp_test_ or rzp_live_.');
    if (m[1] !== c.mode && b.otherMode !== true) throw Object.assign(err(`This is a ${m[1] === 'live' ? 'Live' : 'Test'} key, and you are on the ${c.mode === 'live' ? 'Live' : 'Test'} screen. Save it as the ${m[1] === 'live' ? 'Live' : 'Test'} key?`, 409), { needConfirm: 'otherMode' });
    const had = c.keys?.[m[1]] || {};
    if (!secret && had.keyId !== id) throw err('Paste the Key Secret that belongs to this Key ID too.');
    if (secret && (/\s/.test(secret) || secret.length < 8)) throw err('That does not look like a Key Secret.');
    c.keys = { ...c.keys, [m[1]]: { keyId: id, keySecret: secret || had.keySecret } };
    changed.push(`${m[1]} key`);
  }
  if (b.testShops !== undefined) {
    if (!Array.isArray(b.testShops)) throw err('Pick the test shops from the list.');
    c.testShops = [...new Set(b.testShops.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
    changed.push('test shops');
  }
  if (!c.hookSecret) c.hookSecret = randomBytes(24).toString('hex');
  if (b.on !== undefined) {
    if (b.on && !keysOf(c, c.mode)) throw err(`Save the ${c.mode === 'live' ? 'Live' : 'Test'} Key ID and Key Secret first.`);
    if (c.on !== !!b.on) { c.on = !!b.on; changed.push(c.on ? 'on' : 'off'); }
  }
  write(c);
  return { changed, on: c.on, mode: c.mode };
}
export function offeredTo({ accountId = null, role = '' } = {}) {
  const c = config();
  if (!ready(c)) return null;
  if (c.mode === 'live') return { mode: 'live' };
  return (accountId ? c.testShops.includes(Number(accountId)) : role === 'Admin') ? { mode: 'test' } : null;
}

let fetcher = (...a) => fetch(...a);
export function _fetchWith(f) { fetcher = f || ((...a) => fetch(...a)); } 
async function call(mode, method, p, body) {
  const k = keysOf(config(), mode);
  if (!k) return { status: 0, json: null, error: `No ${mode} key is saved` };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetcher(HOST + p, {
      method, signal: ctrl.signal, redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${k.keyId}:${k.keySecret}`).toString('base64')}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {  }
    return { status: res.status, json };
  } catch (e) {
    return { status: 0, json: null, error: e?.name === 'AbortError' ? 'Razorpay did not answer in time' : 'Could not reach Razorpay' };
  } finally { clearTimeout(t); }
}
const said = (r) => clip(r.json?.error?.description || r.error || `Razorpay answered ${r.status}`, 160);
export async function checkConnection(mode = config().mode) {
  if (!MODES.includes(mode) || !keysOf(config(), mode)) throw err('Save the Key ID and Key Secret first.');
  const r = await call(mode, 'GET', '/v1/payments?count=1');
  if (r.status === 401) throw err('Razorpay refused this key. Paste the Key ID and Key Secret again.', 502);
  if (r.status !== 200 || !r.json) throw err(said(r), 502);
  return { ok: true, mode };
}

let schemaOn = null;
function db() {
  const d = keptMetaDb();
  if (schemaOn !== d) {
    d.exec(`CREATE TABLE IF NOT EXISTS online_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, mode TEXT NOT NULL,
        firm TEXT NOT NULL, ledger TEXT NOT NULL, ledger_key TEXT NOT NULL, account_id INTEGER,
        source TEXT NOT NULL, by_name TEXT, by_user_id INTEGER, amount INTEGER NOT NULL,
        status TEXT NOT NULL, -- unknown / open / paid / expired / cancelled / failed
        link_id TEXT, url TEXT, payment_id TEXT, method TEXT, fee INTEGER, tax INTEGER, message TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, checked_at TEXT, expires_at TEXT NOT NULL,
        paid_at TEXT, hook_at TEXT, entered_at TEXT, entered_by TEXT, receipt_no TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS online_payments_one_open ON online_payments(firm, ledger_key, mode) WHERE status IN ('unknown','open');
      CREATE INDEX IF NOT EXISTS online_payments_link ON online_payments(link_id);`);
    schemaOn = d;
  }
  return d;
}
const row = (id) => db().prepare('SELECT * FROM online_payments WHERE id = ?').get(Number(id)) || null;
const set = (r, patch, now) => {
  const p = { ...patch, checked_at: iso(now), ...(patch.status && patch.status !== r.status ? { updated_at: iso(now) } : {}) };
  const k = Object.keys(p);
  db().prepare(`UPDATE online_payments SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...k.map((x) => p[x]), r.id);
  return row(r.id);
};
export const view = (r) => r && ({
  id: r.id, ref: r.ref, test: r.mode === 'test', amount: r.amount / 100, status: r.status, url: r.status === 'open' ? r.url : '',
  by: r.source === 'shop' ? 'shop' : (r.by_name || 'Avatar'), at: r.created_at, expiresAt: r.expires_at, paidAt: r.paid_at || '',
  method: r.method || '', paymentId: r.payment_id || '', entered: !!r.entered_at, receiptNo: r.receipt_no || '',
});
export const officeView = (r) => r && ({
  ...view(r), firm: r.firm, shop: r.ledger, source: r.source, byName: r.by_name || '', linkId: r.link_id || '', message: r.message || '',
  fee: r.fee == null ? null : r.fee / 100, gstOnFee: r.tax == null ? null : r.tax / 100, checkedAt: r.checked_at || '', hookAt: r.hook_at || '',
  enteredAt: r.entered_at || '', enteredBy: r.entered_by || '',
});

const notice = { paid: null }; 
export function onPaid(fn) { notice.paid = fn; }
const busy = new Map(); 
async function alone(key, fn) {
  const before = busy.get(key) || Promise.resolve();
  const mine = before.catch(() => {}).then(fn);
  busy.set(key, mine);
  try { return await mine; } finally { if (busy.get(key) === mine) busy.delete(key); }
}
const newRef = () => `SMK-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString('hex').toUpperCase()}`;

export function cleanAmount(v) {
  const s = String(v ?? '').trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s) || Number(s) < 1) throw err('Enter the amount in rupees, at least ₹1.');
  const paise = Math.round(Number(s) * 100);
  if (paise > MAX_RUPEES * 100) throw err(`One online payment can be at most ${rs(MAX_RUPEES * 100)}. Pay the rest in another payment.`);
  return paise;
}

export function makeLink(who, amount, { now = Date.now() } = {}) {
  const key = normName(who.ledger);
  return alone(`shop:${who.firm}::${key}`, async () => {
    const offer = offeredTo(who.source === 'shop' ? { accountId: who.accountId || -1 } : { role: who.role });
    if (!offer) throw err('Online payment is not open for this login yet.', 403);
    const paise = cleanAmount(amount);
    const { mode } = offer;
    if (Array.isArray(who.seen)) {
      const seen = new Set(who.seen.slice(0, 200).map(Number));
      const fresh = forShop(who.firm, who.ledger, { mode }).find((r) => r.status === 'paid' && r.paid_at >= iso(now - 24 * 3600_000) && !seen.has(r.id));
      if (fresh) return { ok: true, alreadyPaid: true, payment: view(fresh) };
    }
    let old = db().prepare("SELECT * FROM online_payments WHERE firm = ? AND ledger_key = ? AND mode = ? AND status IN ('unknown','open')").get(who.firm, key, mode);
    if (old) {
      old = await refresh(old.id, { now });
      if (old.status === 'paid') return { ok: true, alreadyPaid: true, payment: view(old) };
      if (old.status === 'unknown') throw err('Razorpay has not answered yet. Try again in a minute.', 503);
      if (old.status === 'open') {
        if (old.amount === paise && Date.parse(old.expires_at) - now > 30 * 60_000) return { ok: true, payment: view(old) };
        old = await closeLink(old, now);
        if (old.status === 'paid') return { ok: true, alreadyPaid: true, payment: view(old) };
        if (old.status === 'open') throw err('The earlier link could not be closed. Try again in a minute.', 503);
      }
    }
    const ref = newRef();
    const expires = now + (who.source === 'shop' ? 24 : 72) * 3600_000;
    const id = db().prepare(`INSERT INTO online_payments (ref, mode, firm, ledger, ledger_key, account_id, source, by_name, by_user_id, amount, status, created_at, updated_at, expires_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'unknown',?,?,?)`).run(ref, mode, who.firm, who.ledger, key, who.accountId || null, who.source, who.byName || null, who.userId || null, paise, iso(now), iso(now), iso(expires)).lastInsertRowid;
    const r = await call(mode, 'POST', '/v1/payment_links', {
      amount: paise, currency: 'INR', accept_partial: false, reference_id: ref, description: clip(`Payment to ${profile().company.legalName || profile().app.name} from ${who.ledger}`, 200),
      expire_by: Math.floor(expires / 1000), notify: { sms: false, email: false }, reminder_enable: false,
      notes: { firm: clip(who.firm, 200), shop: clip(who.ledger, 200) },
    });
    if (r.status === 200 && take(row(id), r.json, now)) return { ok: true, payment: view(row(id)) };
    if (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408) {
      set(row(id), { status: 'failed', message: said(r) }, now);
      throw err(r.status === 401 ? 'Razorpay refused the key. Tell the office.' : `Razorpay did not make the link: ${said(r)}`, 502);
    }
    set(row(id), { message: said(r) }, now); 
    throw err('Razorpay did not answer. Nothing was paid. Try again in a minute.', 503);
  });
}
const ours = (r, o) => !!o && String(o.id || '').startsWith('plink_') && o.reference_id === r.ref && Number(o.amount) === r.amount && o.currency === 'INR' && (!r.link_id || r.link_id === o.id);
function take(r, o, now) {
  if (!ours(r, o) || !goodUrl(o.short_url)) return false;
  set(r, { link_id: o.id, url: o.short_url, status: 'open', message: null }, now);
  return true;
}
async function closeLink(r, now) {
  const c = await call(r.mode, 'POST', `/v1/payment_links/${encodeURIComponent(r.link_id)}/cancel`);
  if (c.status === 200 && ours(r, c.json) && c.json.status === 'cancelled') return set(r, { status: 'cancelled' }, now);
  return refresh(r.id, { now }); 
}

export function refresh(id, { now = Date.now() } = {}) {
  return alone(`pay:${Number(id)}`, async () => {
    let r = row(id);
    if (!r) throw err('No such payment.', 404);
    if (r.status === 'paid' || r.status === 'failed') return r;
    let o = null;
    if (!r.link_id) { 
      const f = await call(r.mode, 'GET', `/v1/payment_links?reference_id=${encodeURIComponent(r.ref)}`);
      if (f.status !== 200 || !Array.isArray(f.json?.payment_links)) return set(r, { message: said(f) }, now);
      o = f.json.payment_links.find((x) => ours(r, x));
      if (!o) return now - Date.parse(r.created_at) > 150_000 ? set(r, { status: 'failed', message: 'Razorpay never made this link' }, now) : set(r, {}, now);
      if (!take(r, o, now)) return row(r.id);
      r = row(r.id);
    } else {
      const g = await call(r.mode, 'GET', `/v1/payment_links/${encodeURIComponent(r.link_id)}`);
      if (g.status !== 200) return set(r, { message: said(g) }, now);
      o = g.json;
    }
    if (!ours(r, o)) return set(r, { message: 'Razorpay’s answer did not match this payment' }, now);
    if (o.status === 'paid' && Number(o.amount_paid) >= r.amount) {
      const list = Array.isArray(o.payments) ? o.payments : [];
      const p = list.find((x) => x.status === 'captured') || list[0] || null;
      const payId = /^pay_[A-Za-z0-9]+$/.test(p?.payment_id || '') ? p.payment_id : '';
      let more = null;
      if (payId) { const q = await call(r.mode, 'GET', `/v1/payments/${payId}`); if (q.status === 200 && q.json?.id === payId) more = q.json; }
      const at = Number(more?.created_at || p?.created_at || o.updated_at) * 1000;
      const n = db().prepare(`UPDATE online_payments SET status = 'paid', payment_id = ?, method = ?, fee = ?, tax = ?, paid_at = ?, message = NULL, checked_at = ?, updated_at = ? WHERE id = ? AND status <> 'paid'`)
        .run(payId || null, clip(more?.method || p?.method, 30) || null, Number.isFinite(more?.fee) ? more.fee : null, Number.isFinite(more?.tax) ? more.tax : null, iso(at > 0 ? at : now), iso(now), iso(now), r.id).changes;
      const done = row(r.id);
      if (n && notice.paid) { try { notice.paid(done); } catch (e) { console.error(`  Online payment: notice failed: ${e?.message || e}`); } }
      return done;
    }
    return set(r, { status: o.status === 'cancelled' ? 'cancelled' : o.status === 'expired' ? 'expired' : 'open', message: null }, now);
  });
}
export async function poll({ now = Date.now() } = {}) {
  const rows = db().prepare(`SELECT * FROM online_payments WHERE status IN ('unknown','open') OR (status IN ('expired','cancelled') AND link_id IS NOT NULL AND updated_at > ?)
    ORDER BY COALESCE(checked_at,'') LIMIT 200`).all(iso(now - 2 * 3600_000));
  let looked = 0;
  for (const r of rows) {
    const gap = r.status === 'expired' || r.status === 'cancelled' ? 30 : now - Date.parse(r.created_at) < 3600_000 ? 1 : 10;
    if (r.checked_at && now - Date.parse(r.checked_at) < gap * 60_000 - 5000) continue;
    if (looked >= 20) break;
    looked++;
    await refresh(r.id, { now }).catch((e) => console.error(`  Online payment ${r.id}: ${e?.message || e}`));
  }
  return looked;
}
let timer = null;
export function startPolling() {
  if (timer) return;
  let going = false;
  timer = setInterval(() => {
    if (going || !Object.keys(config().keys || {}).length) return;
    going = true;
    poll().catch(() => {}).finally(() => { going = false; });
  }, 60_000);
  timer.unref?.();
}

export function hookAllowed(rawBody, signature) {
  const { hookSecret } = config();
  if (!hookSecret || !Buffer.isBuffer(rawBody) || !/^[0-9a-f]{64}$/i.test(String(signature || ''))) return false;
  const h = (v) => createHash('sha256').update(v).digest();
  return timingSafeEqual(h(createHmac('sha256', hookSecret).update(rawBody).digest('hex')), h(String(signature).toLowerCase()));
}
export function hook(body, { now = Date.now() } = {}) {
  const o = body?.payload?.payment_link?.entity;
  const r = o?.id ? db().prepare('SELECT * FROM online_payments WHERE link_id = ? OR ref = ?').get(String(o.id), String(o.reference_id || '')) : null;
  if (r) {
    db().prepare('UPDATE online_payments SET hook_at = ? WHERE id = ?').run(iso(now), r.id);
    setTimeout(() => refresh(r.id).catch(() => {}), 0);
  }
  return { ok: true };
}

export const forShop = (firm, ledger, { mode, limit = 10 } = {}) => db().prepare('SELECT * FROM online_payments WHERE firm = ? AND ledger_key = ? AND mode = ? ORDER BY id DESC LIMIT ?').all(firm, normName(ledger), mode, limit);
export function oneOfShop(id, firm, ledger) { const r = row(id); return r && r.firm === firm && r.ledger_key === normName(ledger) ? r : null; }
export const office = ({ limit = 20000 } = {}) => db().prepare("SELECT * FROM online_payments ORDER BY (status = 'paid' AND entered_at IS NULL AND mode = 'live') DESC, id DESC LIMIT ?").all(limit);
export const get = row;
export function markEntered(id, { entered, receiptNo, by }) {
  const r = row(id);
  if (!r) throw err('No such payment.', 404);
  if (r.status !== 'paid') throw err('Only a paid payment can be entered.');
  if (entered && r.mode === 'test') throw err('This is a test payment. No money came, so do not enter it in Tally.');
  if (entered && r.entered_at) return r;
  const no = clip(receiptNo, 200);
  if (entered && !no) throw err('Type the Receipt number from Tally.');
  if (entered && no.length > 40) throw err('That Receipt number is too long (40 letters at most).');
  db().prepare('UPDATE online_payments SET entered_at = ?, entered_by = ?, receipt_no = ? WHERE id = ?').run(entered ? iso(Date.now()) : null, entered ? clip(by, 80) : null, entered ? no : null, r.id);
  return row(id);
}
