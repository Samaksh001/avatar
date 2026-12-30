import * as Store from './whatsappStore.mjs';
import * as Identity from './whatsappIdentity.mjs';
import * as Orders from './orderManagement.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Tools from './whatsappToolsCore.mjs';
import * as DraftStore from './orderDraftStore.mjs';
import * as CreditControl from './creditControl.mjs';
import { normName } from './util.mjs';
import { statementPreview } from './whatsappDocumentsCore.mjs';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const BUSINESS_HOURS_DEFAULTS = {
  enabled: false,
  timezone: 'Asia/Kolkata',
  outOfHoursMode: 'bot',
  afterHoursReply: 'Thanks for messaging Avatar. Our team is currently offline. We have received your message and will respond during business hours.',
  days: {
    mon: { enabled: true, start: '09:00', end: '19:00' }, tue: { enabled: true, start: '09:00', end: '19:00' },
    wed: { enabled: true, start: '09:00', end: '19:00' }, thu: { enabled: true, start: '09:00', end: '19:00' },
    fri: { enabled: true, start: '09:00', end: '19:00' }, sat: { enabled: true, start: '09:00', end: '19:00' },
    sun: { enabled: false, start: '09:00', end: '19:00' },
  },
};
const SETTINGS_DEFAULTS = {
  autoReplyEnabled: true,
  botMode: 'bot',
  autoLinkUniqueMatch: false,
  confidenceThreshold: 0.5,
  handoverKeywords: ['human', 'agent', 'complaint', 'sikayat', 'shikayat', 'manager'],
  businessHours: BUSINESS_HOURS_DEFAULTS,
  unknownNumberReply: 'Hello! This number is not yet linked to a Avatar account. Please share your shop name, or contact the Avatar team to get connected.',
  menuEnabled: true,
  naturalReplies: true,
  model: 'keyword + local LLM (if available)',
};
const SETTINGS_KEYS = new Set(Object.keys(SETTINGS_DEFAULTS));
const SETTINGS_KEY = 'config';

function validTime(value, fallback) { return /^\d{2}:\d{2}$/.test(String(value || '')) ? value : fallback; }
function normalizeBusinessHours(input) {
  const src = input && typeof input === 'object' ? input : {};
  const days = {};
  for (const day of WEEKDAYS) {
    const d = src.days?.[day] || {};
    days[day] = { enabled: d.enabled !== false && BUSINESS_HOURS_DEFAULTS.days[day].enabled, start: validTime(d.start, BUSINESS_HOURS_DEFAULTS.days[day].start), end: validTime(d.end, BUSINESS_HOURS_DEFAULTS.days[day].end) };
  }
  return {
    enabled: !!src.enabled, timezone: typeof src.timezone === 'string' && src.timezone.trim() ? src.timezone.trim() : BUSINESS_HOURS_DEFAULTS.timezone,
    outOfHoursMode: ['bot', 'acknowledge', 'handover'].includes(src.outOfHoursMode) ? src.outOfHoursMode : BUSINESS_HOURS_DEFAULTS.outOfHoursMode,
    afterHoursReply: typeof src.afterHoursReply === 'string' && src.afterHoursReply.trim() ? src.afterHoursReply : BUSINESS_HOURS_DEFAULTS.afterHoursReply,
    days,
  };
}
function timeMinutes(value) { const [h, m] = String(value || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); }
export function businessHoursState(input, now = new Date()) {
  const config = normalizeBusinessHours(input);
  if (!config.enabled) return { withinHours: true, action: 'bot', reason: 'disabled', timezone: config.timezone };
  let parts;
  try { parts = new Intl.DateTimeFormat('en-US', { timeZone: config.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now); }
  catch { return { withinHours: false, action: config.outOfHoursMode, reason: 'invalid_timezone', timezone: config.timezone }; }
  const part = (type) => parts.find((row) => row.type === type)?.value || '';
  const dayIndex = WEEKDAYS.indexOf(part('weekday').slice(0, 3).toLowerCase());
  const minute = Number(part('hour')) * 60 + Number(part('minute'));
  const currentKey = WEEKDAYS[Math.max(0, dayIndex)];
  const previousKey = WEEKDAYS[(Math.max(0, dayIndex) + 6) % 7];
  const current = config.days[currentKey];
  const previous = config.days[previousKey];
  const inCurrent = current.enabled && (timeMinutes(current.start) <= timeMinutes(current.end) ? minute >= timeMinutes(current.start) && minute < timeMinutes(current.end) : minute >= timeMinutes(current.start));
  const inPreviousOvernight = previous.enabled && timeMinutes(previous.start) > timeMinutes(previous.end) && minute < timeMinutes(previous.end);
  const withinHours = inCurrent || inPreviousOvernight;
  return { withinHours, action: withinHours ? 'bot' : config.outOfHoursMode, reason: withinHours ? 'open' : (current.enabled ? 'closed' : 'day_disabled'), timezone: config.timezone, day: currentKey, localTime: `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}` };
}

function safeSettings(input) { if (!input || Array.isArray(input) || typeof input !== 'object') return {}; return Object.fromEntries(Object.entries(input).filter(([key]) => SETTINGS_KEYS.has(key))); }
export function getSettings() {
  let stored = {};
  try { stored = JSON.parse(Store.getSetting(SETTINGS_KEY) || '{}'); } catch { stored = {}; }
  const safe = safeSettings(stored);
  return { ...SETTINGS_DEFAULTS, ...safe, businessHours: normalizeBusinessHours(safe.businessHours) };
}
export function saveSettingsCore(patch, author) {
  const safePatch = safeSettings(patch);
  const current = getSettings();
  const next = { ...current, ...safePatch, businessHours: normalizeBusinessHours(safePatch.businessHours ?? current.businessHours) };
  Store.setSetting(SETTINGS_KEY, JSON.stringify(next));
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Settings updated', entityType: 'wa_settings', after: safePatch });
  return { ok: true, settings: next };
}

export function conversationIdentity(conv) {
  if (conv && conv.identity_status === 'linked' && conv.retailer_ledger_id && conv.firm) {
    return { status: 'linked', authorizedRetailerLedgerId: conv.retailer_ledger_id, authorizedRetailerName: conv.retailer_ledger_name, authorizedFirm: conv.firm, normalizedPhone: conv.phone_normalized, confidence: 1, authorizationSource: 'approved_link' };
  }
  return { status: conv?.identity_status || 'unknown', normalizedPhone: conv?.phone_normalized || null };
}

export function documentIdentity(identity) {
  return {
    status: identity.status,
    firm: identity.authorizedFirm,
    retailerLedgerId: identity.authorizedRetailerLedgerId,
    retailerLedgerName: identity.authorizedRetailerName,
  };
}

export function linkedConversation(conversationId) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const identity = conversationIdentity(conv);
  if (identity.status !== 'linked') return { ok: false, error: 'conversation is not linked to one verified retailer' };
  return { ok: true, conv, identity };
}

export function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

function mapConv(c) {
  return {
    id: c.id, phone: c.phone_normalized, phoneRaw: c.phone_raw, profileName: c.profile_name,
    firm: c.firm, retailerLedgerId: c.retailer_ledger_id, retailerName: c.retailer_ledger_name,
    mode: c.mode, assignedStaff: c.assigned_staff, status: c.status, identityStatus: c.identity_status,
    unreadCount: c.unread_count, lastMessage: c.last_message, lastIntent: c.last_intent, lastConfidence: c.last_confidence,
    lastMessageAt: c.last_message_at, updatedAt: c.updated_at,
  };
}

function lastEvidence(convId) {
  const rows = Store.listIntents({}).filter((r) => r.conversation_id === convId);
  const last = rows[0];
  if (!last) return null;
  return { intent: last.detected_intent, confidence: last.confidence, modelUsed: last.model_used, toolCalled: last.tool_called, success: last.success, entities: last.entities_json ? safeJson(last.entities_json) : null, at: last.created_at };
}
function buildRetailerContext(identity) {
  if (identity.status !== 'linked') return { linked: false, status: identity.status };
  const safe = (fn) => { try { return fn(); } catch { return null; } };
  return {
    linked: true,
    retailer: identity.authorizedRetailerName, firm: identity.authorizedFirm, retailerLedgerId: identity.authorizedRetailerLedgerId,
    outstanding: safe(() => Tools.getOutstanding({ identity }).data?.outstanding ?? null),
    pendingOrders: safe(() => Tools.getPendingOrders({ identity }).data?.orders?.length ?? 0),
    dispatch: safe(() => Tools.getDispatchStatus({ identity }).data?.dispatch ?? []),
    shortages: safe(() => Tools.getShortageItems({ identity }).data?.shortages ?? []),
    schemes: safe(() => Tools.getActiveSchemes({ identity }).data?.schemes ?? []),
  };
}
export function getConversationDetail(id) {
  const conv = Store.getConversation(id);
  if (!conv) return { ok: false, error: 'conversation not found' };
  Store.markRead(id);
  const messages = Store.listMessages(id).map((m) => ({
    id: m.id, direction: m.direction, body: m.body, type: m.message_type, intent: m.intent, confidence: m.confidence,
    toolCalled: m.tool_called, toolSuccess: m.tool_success, status: m.status, error: m.error, author: m.author, at: m.created_at,
    entities: m.entities_json ? safeJson(m.entities_json) : null, modelUsed: m.model_used,
  }));
  const identity = conversationIdentity(conv);
  const context = buildRetailerContext(identity);
  const handover = Store.pendingHandoverForConversation(id);
  const suggested = conv.identity_status !== 'linked' ? (Identity.resolveIdentity(conv.phone_raw || conv.phone_normalized, {}).suggested || []) : [];
  const replyWindow = sessionWindowState(Store.listMessages(id));
  return { ok: true, conversation: mapConv(conv), messages, context, evidence: lastEvidence(id), handover: handover || null, suggested, replyWindow };
}

function canonicalLinesToLegacyShape(canonicalDraft) {
  return (canonicalDraft?.lines || []).filter((l) => !l.removed).map((l) => ({
    logId: l.lineId, raw: l.originalText, qty: l.normalizedQty, unit: l.unit, itemText: l.interpretedText,
    matched: l.matchedItem ? { name: l.matchedItem.name, group: l.matchedItem.group, unit: l.matchedItem.unit, rate: l.resolvedPrice || 0 } : null,
    confidence: l.confidence, candidates: l.candidates || [],
    pricing: l.matchedItem ? { rate: l.resolvedPrice, priceLevel: l.priceLevel, source: l.priceSource, reason: null } : null,
  }));
}
export function listOrderDrafts({ status, search, limit, offset } = {}) {
  const page = Store.listOrderDrafts({ status, search, limit, offset });
  return { total: page.total, offset: page.offset, rows: page.rows.map((d) => {
    const linked = d.linked_order_id ? Orders.getOrderDetail(d.linked_order_id) : null;
    const canonical = d.canonical_draft_id ? DraftStore.getDraft(d.canonical_draft_id) : null;
    const parsed = canonical ? canonicalLinesToLegacyShape(canonical) : (d.parsed_json ? safeJson(d.parsed_json) : []);
    const matched = canonical ? parsed.filter((l) => l.matched) : (d.matched_json ? safeJson(d.matched_json) : []);
    return {
      id: d.id, conversationId: d.conversation_id, firm: d.firm, retailerName: d.retailer_ledger_name, sourceText: d.source_text,
      parsed, matched, confidence: d.confidence,
      status: d.status, linkedOrderId: d.linked_order_id, linkedOrderNumber: linked?.ok ? linked.order.order_number : null,
      createdAt: d.created_at, note: d.note, canonicalDraftId: d.canonical_draft_id || null,
    };
  }) };
}
function inboxCounts() {
  const all = Store.listConversations();
  return {
    all: all.length, open: all.filter((c) => c.status === 'open').length, pending_human: all.filter((c) => c.status === 'pending_human').length,
    unknown: all.filter((c) => c.identity_status === 'unknown' || c.identity_status === 'multiple_matches' || c.identity_status === 'needs_review').length,
    resolved: all.filter((c) => c.status === 'resolved').length,
  };
}
export function listInbox({ filter, search } = {}) { return { rows: Store.listConversations({ filter, search }).map(mapConv), counts: inboxCounts() }; }
export function listUnknownNumbers() {
  const rows = Store.listConversations().filter((c) => c.identity_status !== 'linked' && c.status !== 'blocked').map((c) => {
    const suggested = Identity.resolveIdentity(c.phone_raw || c.phone_normalized, {}).suggested || [];
    return { ...mapConv(c), suggested, firstMessage: c.last_message };
  });
  return { rows };
}
export function listHandovers({ status } = {}) { return { rows: Store.listHandovers({ status }).map((h) => ({ id: h.id, conversationId: h.conversation_id, reason: h.reason, priority: h.priority, assignedStaff: h.assigned_staff, status: h.status, createdAt: h.created_at, resolvedBy: h.resolved_by, resolvedAt: h.resolved_at })) }; }
export function listIntents({ lowOnly } = {}) { return { rows: Store.listIntents({ lowOnly }).map((r) => ({ id: r.id, conversationId: r.conversation_id, messageText: r.message_text, intent: r.detected_intent, confidence: r.confidence, modelUsed: r.model_used, toolCalled: r.tool_called, success: r.success, lowConfidence: r.low_confidence, reviewed: r.reviewed, at: r.created_at, entities: r.entities_json ? safeJson(r.entities_json) : null })) }; }
export function listSendLog({ limit } = {}) { return { rows: Store.listSendLog({ limit }) }; }
export function listPaymentReminders({ limit } = {}) { return { rows: Store.listPaymentReminders({ limit }) }; }
export function reviewIntent({ id, author }) { return Store.reviewIntent(id, author); }

export function assignConversation({ conversationId, staff, author }) { Store.patchConversation(conversationId, { assignedStaff: staff }); Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Conversation assigned', entityType: 'wa_conversation', entityId: conversationId, after: { staff } }); return { ok: true }; }
export function setMode({ conversationId, mode, author }) { Store.patchConversation(conversationId, { mode, status: mode === 'human' ? 'pending_human' : 'open' }); Iam.audit({ userName: author, module: 'WhatsApp Connect', action: `Mode -> ${mode}`, entityType: 'wa_conversation', entityId: conversationId }); return { ok: true }; }
export function resolveConversation({ conversationId, author }) {
  Store.patchConversation(conversationId, { status: 'resolved' });
  const h = Store.pendingHandoverForConversation(conversationId);
  if (h) Store.resolveHandover(h.id, author);
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Conversation resolved', entityType: 'wa_conversation', entityId: conversationId });
  return { ok: true };
}
export function linkRetailer({ conversationId, retailerLedgerId, firm, retailerLedgerName, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  Store.upsertLink({ phoneNormalized: conv.phone_normalized, firm, retailerLedgerId, retailerLedgerName, status: 'active', source: 'approved_link', approvedBy: author });
  const identity = Identity.resolveIdentity(conv.phone_normalized, {});
  Store.applyIdentityToConversation(conversationId, identity);
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Retailer linked (staff override)', entityType: 'wa_conversation', entityId: conversationId, after: { firm, retailerLedgerName } });
  return { ok: true, identity };
}
export function blockContact({ conversationId, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  Store.blockPhone(conv.phone_normalized, author);
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Contact blocked', entityType: 'wa_conversation', entityId: conversationId });
  return { ok: true };
}
export function resolveHandover({ id, author }) { Store.resolveHandover(id, author); return { ok: true }; }

const RECOMMENDED_TEMPLATE_BLUEPRINTS = [
  { name: 'avatar_payment_reminder', category: 'utility', language: 'en', body: 'Hello {{1}}, this is a payment reminder from {{2}}. Your outstanding is INR {{3}} as of {{4}}. Please share payment details or a payment date. If already paid, please ignore this message.', variables: ['retailer_name', 'company_name', 'outstanding_amount', 'as_of_date'] },
  { name: 'avatar_order_update', category: 'utility', language: 'en', body: 'Hello {{1}}, your Avatar order {{2}} is now {{3}}.', variables: ['retailer_name', 'order_number', 'order_status'] },
];
function ensureRecommendedTemplateBlueprints() {
  for (const blueprint of RECOMMENDED_TEMPLATE_BLUEPRINTS) if (!Store.getTemplateByName(blueprint.name, blueprint.language)) Store.addTemplate({ ...blueprint, status: 'draft', createdBy: 'system-blueprint' });
}
export function listTemplates() { ensureRecommendedTemplateBlueprints(); return { rows: Store.listTemplates(), recommended: RECOMMENDED_TEMPLATE_BLUEPRINTS }; }
export function addTemplate({ name, category, language, body, variables, author }) { const id = Store.addTemplate({ name, category, language, body, variables, createdBy: author }); return { ok: true, id }; }
export function deleteTemplate({ id }) { return Store.deleteTemplate(id); }

export function getMessageTrace(messageId) {
  const message = Store.getMessage(Number(messageId));
  if (!message) return { ok: false, error: 'message not found' };
  const conversation = Store.getConversation(message.conversation_id);
  const inboundId = message.direction === 'inbound' ? message.id : message.in_reply_to;
  const inbound = inboundId ? (message.direction === 'inbound' ? message : Store.getMessage(inboundId)) : null;
  const reply = inbound ? (inbound.id === message.id ? Store.getReplyToMessage(inbound.id) : message) : null;
  const intentLog = inbound ? Store.getIntentLogForMessage(inbound.id) : null;
  const draft = inbound ? Store.getOrderDraftBySourceMessage(inbound.id) : null;
  let linkedOrder = null;
  if (draft?.linked_order_id) {
    const detail = Orders.getOrderDetail(draft.linked_order_id);
    if (detail.ok) linkedOrder = { id: detail.order.id, orderNumber: detail.order.order_number, status: detail.order.status, tallyExportStatus: detail.order.tally_export_status || null, approvalStatus: detail.order.approval_status || null };
  }
  return {
    ok: true,
    conversation: conversation ? { id: conversation.id, phoneNormalized: conversation.phone_normalized, firm: conversation.firm, retailerLedgerName: conversation.retailer_ledger_name, identityStatus: conversation.identity_status, mode: conversation.mode, status: conversation.status } : null,
    inbound: inbound ? { id: inbound.id, body: inbound.body, messageType: inbound.message_type, createdAt: inbound.created_at } : null,
    intent: intentLog ? { detectedIntent: intentLog.detected_intent, confidence: intentLog.confidence, modelUsed: intentLog.model_used, toolCalled: intentLog.tool_called, success: !!intentLog.success, lowConfidence: !!intentLog.low_confidence } : null,
    draft: draft ? { id: draft.id, status: draft.status, confidence: draft.confidence, linkedOrderId: draft.linked_order_id } : null,
    linkedOrder,
    reply: reply ? { id: reply.id, body: reply.body, status: reply.status, error: reply.error, retryCount: reply.retry_count, waMessageId: reply.wa_message_id, createdAt: reply.created_at } : null,
  };
}

export function rebuildPhoneIndexCore({ author } = {}) {
  const r = Identity.rebuildPhoneIndex();
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Phone index rebuilt', entityType: 'wa_phone_index', after: r });
  return r;
}
export function getPhoneIndexAudit() { return Identity.getPhoneIndexAudit(); }

export function syncPermitsRebuild(latest) {
  const job = (latest && (latest.run || latest.job || latest.latest)) || latest || null;
  if (!job || typeof job !== 'object') return { allowed: false, reason: 'No sync run reported by the bridge yet.' };
  const status = String(job.status || job.state || '').toLowerCase();
  if (!status) return { allowed: false, reason: 'The bridge did not report a status for the last sync run.' };
  if (/(running|in[_\s-]?progress|started|queued|pending)/.test(status)) return { allowed: false, reason: `A sync is still ${status} — the mirror is not committed yet.` };
  if (/(fail|error|abort|cancel|reject)/.test(status)) return { allowed: false, reason: `The last sync did not succeed (status: ${status}) — refusing to index a partial mirror.` };
  if (!/(success|complete|completed|done|ok|finished)/.test(status)) return { allowed: false, reason: `Unrecognised sync status "${status}" — refusing to rebuild rather than guess.` };
  return { allowed: true, reason: null, status };
}

export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;
export function sessionWindowState(messages, now = Date.now()) {
  const inbound = (messages || []).filter((m) => m && m.direction === 'inbound' && m.created_at);
  const lastAt = inbound.reduce((max, m) => { const t = Date.parse(m.created_at); return Number.isFinite(t) && t > max ? t : max; }, 0);
  if (!lastAt) return { open: false, lastInboundAt: null, expiresAt: null, msRemaining: 0, reason: 'no_inbound_message' };
  const expiresAt = lastAt + SESSION_WINDOW_MS;
  const msRemaining = expiresAt - now;
  return { open: msRemaining > 0, lastInboundAt: new Date(lastAt).toISOString(), expiresAt: new Date(expiresAt).toISOString(), msRemaining: Math.max(0, msRemaining), reason: msRemaining > 0 ? null : 'window_expired' };
}
export function conversationWindow(conversationId) { return sessionWindowState(Store.listMessages(conversationId)); }

export function previewStatementCore({ conversationId, from, to }) {
  const scoped = linkedConversation(conversationId);
  if (!scoped.ok) return scoped;
  try {
    return { ok: true, preview: statementPreview({ identity: documentIdentity(scoped.identity), from, to }) };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
}

function reminderPreviewForConversationCore(conversationId) {
  const scoped = linkedConversation(conversationId);
  if (!scoped.ok) return scoped;
  const risk = CreditControl.getOutstandingRisk({ firm: scoped.identity.authorizedFirm });
  const row = (risk.rows || []).find((entry) =>
    entry.firm === scoped.identity.authorizedFirm
    && normName(entry.retailer) === normName(scoped.identity.authorizedRetailerName)
  );
  if (!row) return { ok: false, error: 'No receivable balance was found for this linked retailer.' };
  const money = (value) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const body = `Hello ${scoped.identity.authorizedRetailerName}, this is a payment reminder from ${scoped.identity.authorizedFirm}. Outstanding: INR ${money(row.outstanding)}; overdue: INR ${money(row.overdue)} as of ${risk.asOf}. Please share payment details or a payment date. If already paid, please ignore this message.`;
  return {
    ok: true,
    conversation: scoped.conv,
    identity: scoped.identity,
    reminder: {
      outstanding: Number(row.outstanding || 0),
      overdue: Number(row.overdue || 0),
      asOf: risk.asOf,
      body,
      suggestedAction: row.suggestedAction,
    },
    window: sessionWindowState(Store.listMessages(conversationId)),
  };
}

export function previewPaymentReminderCore({ conversationId }) {
  const result = reminderPreviewForConversationCore(conversationId);
  if (!result.ok) return result;
  return { ok: true, reminder: result.reminder, window: result.window };
}
