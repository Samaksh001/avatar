import { openMetaDb } from './metaDbRuntime.mjs';
import * as Iam from './iamDirectory.mjs';
import { normalizePhone } from './whatsappIdentity.mjs';
import { scanConfig } from './scanBridge.mjs';
import { safeFetch } from './testRun.mjs';
import { publicAppUrl } from './webAddress.mjs';
import { profile } from './companyProfileCore.mjs';

export const DIGEST_WINDOW_MS = 10 * 60_000;
export const DIGEST_AFTER = 5;
export const OLD_WAIT_MINUTES = 24 * 60;
export const OLD_DIGEST_HOUR_IST = 10;

let ready = false;
function db() {
  const d = openMetaDb();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS wa_owner_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,                 -- lead | waiting | digest
      ref_key TEXT NOT NULL UNIQUE,       -- lead:<id> | wait:<message id> | digest:<time>
      conversation_id INTEGER,
      text TEXT,
      sms_status TEXT,                    -- sent | queued | failed | held | digested | off | no_phone | not_set_up
      sms_error TEXT,
      created_at TEXT NOT NULL,
      created_ms INTEGER NOT NULL
    )`);
    ready = true;
  }
  return d;
}

export function inboxLink(conversationId) {
  const base = publicAppUrl();
  if (!base) return 'WhatsApp Connect in the app';
  return `${base}/whatsapp-connect${conversationId ? `?c=${conversationId}` : ''}`;
}

export function ownerPhone(settings = {}, users = null) {
  const set = normalizePhone(settings.ownerLeadAlertPhone || '');
  if (set.valid) return set.normalized;
  let list = users;
  if (!list) { try { list = Iam.listUsers() || []; } catch { list = []; } }
  for (const u of list) {
    if (!u || u.active === 0 || u.active === false || u.role !== 'Admin') continue;
    const n = normalizePhone(u.mobile || '');
    if (n.valid) return n.normalized;
  }
  return null;
}
const tenDigits = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);

export async function scanSms({ to, body }) {
  const cfg = scanConfig();
  if (!cfg.secret || !cfg.url) return { status: 'not_set_up', error: 'Loyalty is not running on this server.' };
  try {
    const res = await safeFetch()(`${cfg.call || cfg.url}/api/bridge/sms-notice`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-scan-secret': cfg.secret },
      body: JSON.stringify({ to: tenDigits(to), body: String(body).slice(0, 300), kind: 'owner_alert' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.error || `HTTP ${res.status}` };
    return { status: data?.status === 'dev' ? 'failed' : 'queued', error: data?.status === 'dev' ? 'Loyalty has no phone linked to send SMS' : null };
  } catch (e) {
    return { status: 'failed', error: String(e?.message || e) };
  }
}

function recentSmsCount(d, nowMs) {
  return d.prepare("SELECT COUNT(*) n FROM wa_owner_alerts WHERE sms_status IN ('sent','queued') AND kind NOT IN ('digest','olddigest') AND created_ms >= ?").get(nowMs - DIGEST_WINDOW_MS).n;
}

async function deliver({ kind, refKey, conversationId, title, text, settings = {}, now = Date.now(), deps = {}, smsLater = false }) {
  if (settings.ownerLeadAlertEnabled === false) return { ok: false, skipped: 'off' };
  const d = db();
  const ins = d.prepare('INSERT OR IGNORE INTO wa_owner_alerts (kind, ref_key, conversation_id, text, sms_status, created_at, created_ms) VALUES (?,?,?,?,?,?,?)')
    .run(kind, refKey, conversationId ?? null, text, 'pending', new Date(now).toISOString(), now);
  if (!ins.changes) return { ok: true, already: true };
  const id = Number(ins.lastInsertRowid);
  const notify = deps.notify || ((n) => Iam.notify(n));
  try {
    notify({ roleTarget: 'Admin', module: 'WhatsApp Connect', title, message: text, entityType: 'wa_conversation', entityId: conversationId ?? null, priority: 'High' });
  } catch {  }
  const phone = ownerPhone(settings, deps.users || null);
  let sms;
  if (smsLater) sms = { status: 'old', error: null };
  else if (!phone) sms = { status: 'no_phone', error: 'No owner phone in settings or on an Admin login' };
  else if (recentSmsCount(d, now) >= DIGEST_AFTER) sms = { status: 'held', error: null };
  else sms = await (deps.sendSms || scanSms)({ to: phone, body: text });
  d.prepare('UPDATE wa_owner_alerts SET sms_status=?, sms_error=? WHERE id=?').run(sms.status, sms.error || null, id);
  return { ok: true, id, bell: true, sms: sms.status };
}

const KIND_WORDS = { dealer: 'to become a dealer / retailer', project: 'a project / BOQ', electrician: 'electrician supplies', enquiry: 'an enquiry' };
export function leadAlertText({ lead, phone, conversationId }) {
  const need = [String(lead?.text || '').trim(), KIND_WORDS[lead?.kind] ? `(${KIND_WORDS[lead.kind]})` : ''].filter(Boolean).join(' ');
  return `New lead: ${lead?.name || 'no name'}, ${lead?.town || 'town not given'}, wants ${need || 'not said'}, ${phone || lead?.phone || 'no number'}, open: ${inboxLink(conversationId)}`;
}
export async function alertNewLead({ lead, conversationId, phone, settings, now, deps } = {}) {
  if (!lead?.id) return { ok: false, skipped: 'no_lead' };
  return deliver({ kind: 'lead', refKey: `lead:${lead.id}`, conversationId, title: `New lead: ${lead.name || 'customer'}`, text: leadAlertText({ lead, phone, conversationId }), settings, now, deps });
}
export async function alertChatWaiting({ conv, messageId, waitedMinutes, preview, autoAnswered, settings, now, deps } = {}) {
  if (!conv?.id || !messageId) return { ok: false, skipped: 'no_chat' };
  const who = conv.retailer_ledger_name || conv.profile_name || conv.phone_normalized;
  const text = `WhatsApp chat waiting ${waitedMinutes || 60}+ min, no staff reply: ${who}, ${conv.phone_normalized}${preview ? `, "${String(preview).slice(0, 60)}"` : ''}${autoAnswered ? ' (bot auto-answered)' : ''}, open: ${inboxLink(conv.id)}`;
  const old = Number(waitedMinutes) > OLD_WAIT_MINUTES;
  return deliver({ kind: 'waiting', refKey: `wait:${messageId}`, conversationId: conv.id, title: old ? 'WhatsApp chat waiting over a day' : 'WhatsApp chat waiting 1h+', text, settings, now, deps, smsLater: old });
}

const istDay = (ms) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
const istHour = (ms) => new Date(ms + 5.5 * 3600_000).getUTCHours();
export async function flushOldDigest({ settings = {}, now = Date.now(), deps = {} } = {}) {
  if (settings.ownerLeadAlertEnabled === false) return { sent: false };
  if (istHour(now) < OLD_DIGEST_HOUR_IST) return { sent: false, notYet: true };
  const d = db();
  const old = d.prepare("SELECT * FROM wa_owner_alerts WHERE sms_status='old' ORDER BY id").all();
  if (!old.length) return { sent: false };
  const phone = ownerPhone(settings, deps.users || null);
  if (!phone) return { sent: false };
  const byChat = new Map();
  for (const h of old) byChat.set(h.conversation_id ?? `a${h.id}`, String(h.text || '').replace(/^WhatsApp chat waiting [^:]*: /, '').split(',')[0]);
  const chats = byChat.size;
  const text = `${profile().app.name}: ${chats} WhatsApp chat${chats > 1 ? 's' : ''} waiting over a day with no staff reply: ${[...byChat.values()].slice(0, 4).join('; ')}${chats > 4 ? ' ...' : ''}. Open: ${inboxLink(null)}`;
  const ins = d.prepare("INSERT OR IGNORE INTO wa_owner_alerts (kind, ref_key, text, sms_status, created_at, created_ms) VALUES ('olddigest',?,?,'pending',?,?)")
    .run(`olddigest:${istDay(now)}`, text, new Date(now).toISOString(), now);
  if (!ins.changes) return { sent: false, already: true };
  const sms = await (deps.sendSms || scanSms)({ to: phone, body: text });
  d.prepare('UPDATE wa_owner_alerts SET sms_status=?, sms_error=? WHERE id=?').run(sms.status, sms.error || null, Number(ins.lastInsertRowid));
  const ids = old.map((h) => h.id);
  d.prepare(`UPDATE wa_owner_alerts SET sms_status='old_digested' WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
  return { sent: true, chats, sms: sms.status, text };
}

export async function flushDigest({ settings = {}, now = Date.now(), deps = {} } = {}) {
  if (settings.ownerLeadAlertEnabled === false) return { sent: false };
  try { await flushOldDigest({ settings, now, deps }); } catch {  }
  const d = db();
  const held = d.prepare("SELECT * FROM wa_owner_alerts WHERE sms_status='held' ORDER BY id").all();
  if (!held.length) return { sent: false };
  if (now - held[0].created_ms < DIGEST_WINDOW_MS) return { sent: false, waiting: held.length };
  const phone = ownerPhone(settings, deps.users || null);
  if (!phone) return { sent: false };
  const leads = held.filter((h) => h.kind === 'lead').length;
  const waits = held.length - leads;
  const names = held.slice(0, 4).map((h) => String(h.text || '').replace(/^New lead: |^WhatsApp chat waiting [^:]*: /, '').split(',')[0]).join('; ');
  const text = `${profile().app.name}: ${leads ? `${leads} more new lead${leads > 1 ? 's' : ''}` : ''}${leads && waits ? ' and ' : ''}${waits ? `${waits} chat${waits > 1 ? 's' : ''} waiting` : ''}: ${names}${held.length > 4 ? ' ...' : ''}. Open: ${inboxLink(null)}`;
  const sms = await (deps.sendSms || scanSms)({ to: phone, body: text });
  d.prepare('INSERT INTO wa_owner_alerts (kind, ref_key, text, sms_status, sms_error, created_at, created_ms) VALUES (?,?,?,?,?,?,?)')
    .run('digest', `digest:${now}`, text, sms.status, sms.error || null, new Date(now).toISOString(), now);
  const ids = held.map((h) => h.id);
  d.prepare(`UPDATE wa_owner_alerts SET sms_status='digested' WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
  return { sent: true, count: held.length, sms: sms.status, text };
}

export function listOwnerAlerts(limit = 50) {
  return db().prepare('SELECT * FROM wa_owner_alerts ORDER BY id DESC LIMIT ?').all(limit);
}
