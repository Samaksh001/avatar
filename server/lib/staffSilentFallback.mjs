import { openMetaDb } from './metaDbRuntime.mjs';
import * as Store from './whatsappStore.mjs';
import * as Identity from './whatsappIdentity.mjs';
import * as Customer from './whatsappCustomer.mjs';
import * as Bot from './whatsappBot.mjs';
import * as Tools from './whatsappTools.mjs';
import * as Provider from './whatsappProvider.mjs';
import * as Iam from './iamDirectory.mjs';
import * as LeadAlert from './ownerLeadAlert.mjs';

export const DEFAULT_MINUTES = 60;
export const AUTHOR = 'bot · staff-silent fallback';
const WINDOW_MS = 24 * 3600_000;
const WINDOW_MARGIN_MS = 10 * 60_000; 
const FAILED = new Set(['failed', 'permanent_failure']);

export const PREFIX_EN = '(Auto-reply while our team is busy)';
export const SUFFIX_EN = 'Our team will still get back to you.';
export const PREFIX_HI = '(Auto-reply: hamari team abhi vyast hai)';
export const SUFFIX_HI = 'Hamari team phir bhi aapko jawab degi.';

let ready = false;
function db() {
  const d = openMetaDb();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS wa_staff_silent_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        message_id INTEGER NOT NULL UNIQUE,   -- the newest unanswered customer message
        outcome TEXT NOT NULL,                -- sending | replied | flagged | skipped | staff_replied | failed
        reason TEXT,
        intent TEXT,
        reply_message_id INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_wa_ssl_conv ON wa_staff_silent_log(conversation_id, id);
      CREATE TABLE IF NOT EXISTS wa_staff_silent_prefs (
        conversation_id INTEGER PRIMARY KEY,
        auto_answer_off INTEGER NOT NULL DEFAULT 0,
        awaiting_place INTEGER NOT NULL DEFAULT 0,
        updated_by TEXT,
        updated_at TEXT
      );`);
    ready = true;
  }
  return d;
}
const iso = (ms) => new Date(ms).toISOString();

export function settingsOf(settings = {}) {
  const m = Number(settings.staffSilentFallbackMinutes);
  return {
    enabled: settings.staffSilentFallbackEnabled !== false,
    minutes: Number.isFinite(m) && m >= 5 && m <= 1440 ? Math.round(m) : DEFAULT_MINUTES,
  };
}

export function getPrefs(conversationId) {
  const r = db().prepare('SELECT * FROM wa_staff_silent_prefs WHERE conversation_id=?').get(conversationId);
  return { autoAnswerOff: !!r?.auto_answer_off, awaitingPlace: !!r?.awaiting_place, updatedBy: r?.updated_by || null };
}
function savePrefs(conversationId, patch, by = null) {
  const cur = getPrefs(conversationId);
  const next = { ...cur, ...patch };
  db().prepare(`INSERT INTO wa_staff_silent_prefs (conversation_id, auto_answer_off, awaiting_place, updated_by, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(conversation_id) DO UPDATE SET auto_answer_off=excluded.auto_answer_off, awaiting_place=excluded.awaiting_place, updated_by=COALESCE(excluded.updated_by, updated_by), updated_at=excluded.updated_at`)
    .run(conversationId, next.autoAnswerOff ? 1 : 0, next.awaitingPlace ? 1 : 0, by, iso(Date.now()));
  return next;
}
export function setAutoAnswerOff({ conversationId, off, author }) {
  const id = Number(conversationId);
  if (!Store.getConversation(id)) return { ok: false, error: 'conversation not found' };
  savePrefs(id, { autoAnswerOff: !!off }, author || null);
  try { Iam.audit({ userName: author, module: 'WhatsApp Connect', action: off ? "Don't auto-answer this chat" : 'Auto-answer allowed again', entityType: 'wa_conversation', entityId: id }); } catch {  }
  return { ok: true, autoAnswerOff: !!off };
}
function logFor(messageId) { return db().prepare('SELECT * FROM wa_staff_silent_log WHERE message_id=?').get(messageId) || null; }
function claim(conversationId, messageId, outcome, reason = null, intent = null) {
  const ts = iso(Date.now());
  return db().prepare('INSERT OR IGNORE INTO wa_staff_silent_log (conversation_id, message_id, outcome, reason, intent, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(conversationId, messageId, outcome, reason, intent, ts, ts).changes > 0;
}
function finish(messageId, patch) {
  db().prepare('UPDATE wa_staff_silent_log SET outcome=?, reason=COALESCE(?, reason), reply_message_id=COALESCE(?, reply_message_id), updated_at=? WHERE message_id=?')
    .run(patch.outcome, patch.reason ?? null, patch.replyMessageId ?? null, iso(Date.now()), messageId);
}

const isBotAuthor = (a) => /^(bot\b|business-hours-policy|whatsapp-bot|customer-bot|system$)/i.test(String(a || ''));
export function isStaffMessage(m) { return m.direction === 'outbound' && !FAILED.has(String(m.status || '')) && !isBotAuthor(m.author); }

export function unansweredBatch(messages) {
  const list = messages || [];
  let lastOut = -1;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const m = list[i];
    if (m.direction === 'outbound' && !FAILED.has(String(m.status || ''))) { lastOut = i; break; }
  }
  return { batch: list.slice(lastOut + 1).filter((m) => m.direction === 'inbound'), lastOutbound: lastOut >= 0 ? list[lastOut] : null, before: list.slice(0, lastOut + 1) };
}
export function waitingForStaffSince(messages) {
  const list = messages || [];
  let lastStaff = -1;
  for (let i = list.length - 1; i >= 0; i -= 1) if (isStaffMessage(list[i])) { lastStaff = i; break; }
  const first = list.slice(lastStaff + 1).find((m) => m.direction === 'inbound');
  return first ? Date.parse(first.created_at) : null;
}

let _staff = { at: 0, set: new Set() };
function staffPhones() {
  if (Date.now() - _staff.at < 5 * 60_000) return _staff.set;
  const set = new Set();
  try {
    for (const u of Iam.listUsers() || []) {
      if (!u || u.active === 0 || u.active === false) continue;
      const n = Identity.normalizePhone(u.mobile).normalized;
      if (n) set.add(n);
    }
  } catch {  }
  _staff = { at: Date.now(), set };
  return set;
}
function optedOutPhones() {
  try {
    const d = openMetaDb();
    const has = d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='os_opt_outs'").get();
    if (!has) return new Set();
    return new Set(d.prepare('SELECT phone FROM os_opt_outs').all().map((r) => String(r.phone || '').replace(/\D/g, '').slice(-10)));
  } catch { return new Set(); }
}
const STOP_WORDS = /^\s*(stop|unsubscribe|band karo|mat bhejo|no more messages?)\s*[.!]*\s*$/i;

function sentAtMs(m) {
  try {
    const log = Store.getIntentLogForMessage(m.id);
    const e = log?.entities_json ? JSON.parse(log.entities_json) : null;
    const t = e?.sentAt ? Date.parse(e.sentAt) : NaN;
    if (Number.isFinite(t)) return Math.min(t, Date.parse(m.created_at));
  } catch {  }
  return Date.parse(m.created_at);
}

const RETAILER_TOOLS = { outstanding: 'getOutstanding', bills: 'getLastBills', order_status: 'getOrderStatus', dispatch: 'getDispatchStatus' };
const TIMINGS = /\b(timing|timings|time table|open|opening|closing|close|khulega|khulta|band hota|kitne baje|working hours|office hours|shop hours)\b/i;
function timingsReply(businessHours, hi) {
  if (!businessHours?.enabled || !businessHours.days) return null;
  const names = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
  const rows = Object.entries(names).map(([k, n]) => { const d = businessHours.days[k]; return d?.enabled ? `${n} ${d.start}-${d.end}` : `${n} closed`; });
  return hi ? `Avatar office ka samay: ${rows.join(', ')}.` : `Avatar office hours: ${rows.join(', ')}.`;
}

async function retailerAnswer({ text, identity, conversationId, deps }) {
  const t = String(text || '');
  if (/\b(complaint|complain|problem|not working|kharab|kharaab|warranty|guarantee|replace|repair|defective|shikayat|sikayat)\b/i.test(t)) {
    return { replyText: 'Please send the product name, what is wrong and a photo here. Our team will register the complaint.', intent: 'complaint', toolCalled: null };
  }
  const c = await (deps.classify || Bot.classify)(t, {});
  if (!c?.intent || c.modelUsed !== 'keyword' || c.confidence < 0.6) return null;
  const tool = RETAILER_TOOLS[c.intent];
  if (!tool) return null;
  const args = { identity, conversationId, messageType: 'text' };
  if (c.intent === 'order_status' || c.intent === 'dispatch') args.requestedOrderNumber = Bot.extractOrderNumber(t);
  if (c.intent === 'bills' && Bot.wantsSingleLatest(t)) args.limit = 1;
  const tools = deps.tools || Tools.TOOLS;
  let result;
  try { result = await tools[tool](args); } catch { return null; }
  if (!result?.ok || result.authorized === false || !String(result.text || '').trim()) return null;
  return { replyText: String(result.text).trim(), intent: c.intent, toolCalled: tool };
}

export async function decideAnswer({ conv, batch, before, prefs, settings, deps = {} }) {
  const texts = batch.map((m) => String(m.body || ''));
  const hi = texts.some((x) => Customer.wantsHindi(x));
  const resolve = deps.resolveIdentity || ((p) => Identity.resolveIdentity(p, { autoLink: false }));
  const identity = resolve(conv.phone_normalized);
  if (identity?.status === 'blocked') return null;
  const linked = identity?.status === 'linked';
  if (conv.identity_status === 'linked' && !linked) return null; 
  const timing = texts.some((x) => TIMINGS.test(x)) ? timingsReply(settings.businessHours, hi) : null;
  if (linked) {
    if (identity.normalizedPhone !== conv.phone_normalized) return null;
    if (conv.retailer_ledger_id && identity.authorizedRetailerLedgerId !== conv.retailer_ledger_id) return null;
    for (let i = texts.length - 1; i >= 0; i -= 1) {
      const a = await retailerAnswer({ text: texts[i], identity, conversationId: conv.id, deps });
      if (a) return { ...a, hi };
    }
    return timing ? { replyText: timing, intent: 'timings', toolCalled: null, hi } : null;
  }
  const earlierTexts = (before || []).filter((m) => m.direction === 'inbound').map((m) => String(m.body || ''));
  let knownTown = null;
  try { knownTown = Customer.leadForConversation(conv.id)?.town || null; } catch { knownTown = null; }
  const locTown = batch.map((m) => { try { return JSON.parse(m.entities_json || 'null')?.locationTown || null; } catch { return null; } }).filter(Boolean).pop();
  const a = Customer.answerForFallback({ texts: locTown ? [...texts, locTown] : texts, earlierTexts, knownTown, awaitingPlace: !!prefs?.awaitingPlace || !!locTown });
  if (a) return a;
  return timing ? { replyText: timing, intent: 'timings', toolCalled: null, hi } : null;
}

export function wrapReply(text, hi) {
  return hi ? `${PREFIX_HI}\n\n${text}\n\n${SUFFIX_HI}` : `${PREFIX_EN}\n\n${text}\n\n${SUFFIX_EN}`;
}

function flag(conv, messageId, reason, minutes) {
  try { Store.raisePendingHandover(conv.id, 'High', `Waiting ${minutes}+ min with no staff reply (${reason})`); } catch {  }
}

export async function considerConversation(conv, { settings = {}, now = Date.now(), deps = {} } = {}) {
  const cfg = settingsOf(settings);
  if (!cfg.enabled) return { id: conv.id, outcome: 'off' };
  if (!(conv.mode === 'human' || conv.status === 'pending_human') || conv.status === 'blocked' || conv.status === 'resolved') return { id: conv.id, outcome: 'not_handed_over' };
  const messages = Store.listMessages(conv.id);
  const { batch, lastOutbound, before } = unansweredBatch(messages);
  if (!batch.length) return { id: conv.id, outcome: 'answered' };
  const newestIn = batch[batch.length - 1];
  if (logFor(newestIn.id)) return { id: conv.id, outcome: 'already', messageId: newestIn.id };
  const prefs = getPrefs(conv.id);
  const firstAt = Date.parse(batch[0].created_at);
  const waited = now - firstAt;
  const followUp = prefs.awaitingPlace && lastOutbound?.author === AUTHOR;
  if (waited < cfg.minutes * 60_000 && !followUp) return { id: conv.id, outcome: 'not_yet', dueAt: iso(firstAt + cfg.minutes * 60_000) };

  const minutes = cfg.minutes;
  const phone = Identity.normalizePhone(conv.phone_normalized);
  const skip = (reason) => { claim(conv.id, newestIn.id, 'skipped', reason); return { id: conv.id, outcome: 'skipped', reason, messageId: newestIn.id }; };
  if (!phone.valid || phone.normalized !== conv.phone_normalized) return skip('not_a_customer_number');
  if ((deps.staffPhones || staffPhones)().has(conv.phone_normalized)) return skip('staff_number');
  if (Store.getBlock(conv.phone_normalized) || conv.identity_status === 'blocked') return skip('blocked');
  if ((deps.optedOut || optedOutPhones)().has(conv.phone_normalized.slice(-10)) || batch.some((m) => STOP_WORDS.test(String(m.body || '')))) return skip('opted_out');

  const early = waited < cfg.minutes * 60_000;
  const flagOnly = async (reason) => {
    if (early) return { id: conv.id, outcome: 'not_yet', dueAt: iso(firstAt + cfg.minutes * 60_000) };
    if (!claim(conv.id, newestIn.id, 'flagged', reason)) return { id: conv.id, outcome: 'already', messageId: newestIn.id };
    flag(conv, newestIn.id, reason, minutes);
    if (!followUp) await alertWaiting(conv, newestIn, waited, false, settings, now, deps);
    return { id: conv.id, outcome: 'flagged', reason, messageId: newestIn.id };
  };
  const lastInboundAt = Math.max(...messages.filter((m) => m.direction === 'inbound').map(sentAtMs).filter(Number.isFinite));
  if (!(now - lastInboundAt < WINDOW_MS - WINDOW_MARGIN_MS)) return flagOnly('outside_24h_window');
  if (settings.autoReplyEnabled === false || settings.botMode === 'off') return flagOnly('bot_switched_off');
  if (prefs.autoAnswerOff) return flagOnly('staff_turned_off_for_chat');

  const answer = await decideAnswer({ conv, batch, before, prefs, settings, deps });
  if (early && answer?.toolCalled !== 'nearestShops') return { id: conv.id, outcome: 'not_yet', dueAt: iso(firstAt + cfg.minutes * 60_000) };
  if (!answer) {
    if (followUp) savePrefs(conv.id, { awaitingPlace: false });
    return flagOnly('not_confident');
  }
  if (!claim(conv.id, newestIn.id, 'sending', null, answer.intent)) return { id: conv.id, outcome: 'already', messageId: newestIn.id };
  const fresh = unansweredBatch(Store.listMessages(conv.id));
  if (!fresh.batch.length || fresh.batch[fresh.batch.length - 1].id !== newestIn.id) {
    finish(newestIn.id, { outcome: 'staff_replied' });
    return { id: conv.id, outcome: 'staff_replied', messageId: newestIn.id };
  }
  const body = wrapReply(answer.replyText, !!answer.hi);
  const send = await (deps.send || ((o) => Provider.sendText({ to: o.to, body: o.body, cfg: settings })))({ to: conv.phone_normalized, body });
  const replyId = Store.addMessage({ conversationId: conv.id, direction: 'outbound', body, author: AUTHOR, intent: answer.intent, confidence: 1, modelUsed: 'staff-silent-fallback', toolCalled: answer.toolCalled || null, toolSuccess: true, status: send.status, error: send.error || null, waMessageId: send.providerMessageId || null, inReplyTo: newestIn.id });
  Store.logSend({ conversationId: conv.id, recipient: conv.phone_normalized, messageType: 'text', status: send.status, error: send.error || null, providerMessageId: send.providerMessageId || null, author: AUTHOR, purpose: 'staff_silent_fallback', context: { messageId: newestIn.id, intent: answer.intent } });
  Store.bumpConversationOnMessage(conv.id, { direction: 'outbound', body, intent: answer.intent, confidence: 1 });
  savePrefs(conv.id, { awaitingPlace: !!answer.awaitingPlace });
  const ok = !FAILED.has(String(send.status || ''));
  finish(newestIn.id, { outcome: ok ? 'replied' : 'failed', reason: ok ? null : String(send.error || 'send failed').slice(0, 200), replyMessageId: Number(replyId) });
  flag(conv, newestIn.id, 'auto-answered', minutes);
  if (!followUp) await alertWaiting(conv, newestIn, waited, ok, settings, now, deps);
  return { id: conv.id, outcome: ok ? 'replied' : 'failed', intent: answer.intent, messageId: newestIn.id, replyMessageId: Number(replyId), body };
}

async function alertWaiting(conv, msg, waited, autoAnswered, settings, now, deps) {
  try {
    await (deps.alertWaiting || LeadAlert.alertChatWaiting)({ conv, messageId: msg.id, waitedMinutes: Math.floor(waited / 60_000), preview: msg.body, autoAnswered, settings, now, deps: deps.alertDeps || {} });
  } catch {  }
}

let _running = false;
export async function runStaffSilentTick({ settings = {}, now = Date.now(), deps = {} } = {}) {
  if (_running) return { skipped: 'busy' };
  _running = true;
  try {
    const out = [];
    if (settingsOf(settings).enabled) {
      const convs = Store.listConversations().filter((c) => (c.mode === 'human' || c.status === 'pending_human') && c.status !== 'blocked' && c.status !== 'resolved');
      for (const c of convs) {
        try { out.push(await considerConversation(c, { settings, now, deps })); } catch (e) { out.push({ id: c.id, outcome: 'error', error: String(e?.message || e) }); }
      }
    }
    try { await (deps.flushDigest || LeadAlert.flushDigest)({ settings, now, deps: deps.alertDeps || {} }); } catch {  }
    return { checked: out.length, results: out };
  } finally { _running = false; }
}

export function chatState(conv, { settings = {}, now = Date.now(), messages = null } = {}) {
  const cfg = settingsOf(settings);
  const handedOver = (conv.mode === 'human' || conv.status === 'pending_human') && conv.status !== 'resolved' && conv.status !== 'blocked';
  if (!handedOver) return { handedOver: false, waiting1h: false, waitingSince: null, autoAnswerAt: null, autoAnswerOff: false, fallbackEnabled: cfg.enabled, minutes: cfg.minutes, last: null };
  const msgs = messages || Store.listMessages(conv.id);
  const since = waitingForStaffSince(msgs);
  const prefs = getPrefs(conv.id);
  const { batch } = unansweredBatch(msgs);
  let autoAnswerAt = null; let last = null;
  if (batch.length) {
    const log = logFor(batch[batch.length - 1].id);
    if (log) last = { outcome: log.outcome, reason: log.reason };
    else if (cfg.enabled && !prefs.autoAnswerOff && settings.autoReplyEnabled !== false && settings.botMode !== 'off') autoAnswerAt = iso(Date.parse(batch[0].created_at) + cfg.minutes * 60_000);
  }
  const lastFallback = db().prepare("SELECT outcome, reason, updated_at FROM wa_staff_silent_log WHERE conversation_id=? ORDER BY id DESC LIMIT 1").get(conv.id) || null;
  return {
    handedOver: true,
    waiting1h: since != null && now - since >= 60 * 60_000,
    waitingSince: since != null ? iso(since) : null,
    autoAnswerAt, autoAnswerOff: prefs.autoAnswerOff, fallbackEnabled: cfg.enabled, minutes: cfg.minutes,
    last: last || (lastFallback ? { outcome: lastFallback.outcome, reason: lastFallback.reason, at: lastFallback.updated_at } : null),
  };
}
