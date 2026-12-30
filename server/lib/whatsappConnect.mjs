import { handOver } from './handoverNotice.mjs';
import { toRetailerApp, waMeLink } from './freeDelivery.mjs';
import { checkSettings } from './settingsCheck.mjs';
import * as Store from './whatsappStore.mjs';
import * as Identity from './whatsappIdentity.mjs';
import * as Bot from './whatsappBot.mjs';
import * as Provider from './whatsappProvider.mjs';
import * as Ollama from './ollamaAdapter.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Orders from './orderManagement.mjs';
import * as Tools from './whatsappTools.mjs';
import * as PriceLevels from './pricing/priceLevels.mjs';
import * as RetailerPricing from './pricing/retailerPricing.mjs';
import * as OrderDraftEngine from './orderDraftEngine.mjs';
import * as AiWriter from './aiOrderWriter.mjs';
import * as Documents from './whatsappDocuments.mjs';
import * as CustomerDocuments from './customerDocuments.mjs';
import * as CreditControl from './creditControl.mjs';
import { captureWhatsAppComplaintMedia } from './serviceComplaintMedia.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { normName, todayIndiaYmd } from './util.mjs';
import * as Sorter from './whatsappSorter.mjs';
import * as Customer from './whatsappCustomer.mjs';
import * as StaffSilent from './staffSilentFallback.mjs';
import * as LeadAlert from './ownerLeadAlert.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import * as RepCompany from './replacementCompany.mjs';
import * as WhatsAppSecrets from './whatsappSecrets.mjs';
import * as MetaAdmin from './whatsappMetaAdmin.mjs';
import * as Orchestrator from './orchestrator.mjs';

const SETTINGS_KEY = 'config';
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const BUSINESS_HOURS_DEFAULTS = {
  enabled: false,
  timezone: 'Asia/Kolkata',
  outOfHoursMode: 'bot', 
  afterHoursReply: 'Thanks for messaging Avatar. Our team is currently offline. We have received your message and will respond during business hours.',
  days: {
    mon: { enabled: true, start: '09:00', end: '19:00' },
    tue: { enabled: true, start: '09:00', end: '19:00' },
    wed: { enabled: true, start: '09:00', end: '19:00' },
    thu: { enabled: true, start: '09:00', end: '19:00' },
    fri: { enabled: true, start: '09:00', end: '19:00' },
    sat: { enabled: true, start: '09:00', end: '19:00' },
    sun: { enabled: false, start: '09:00', end: '19:00' },
  },
};
const SETTINGS_DEFAULTS = {
  autoReplyEnabled: true,
  botMode: 'bot',                    
  autoLinkUniqueMatch: false,        
  confidenceThreshold: 0.5,
  handoverKeywords: Bot.DEFAULTS.handoverKeywords,
  businessHours: BUSINESS_HOURS_DEFAULTS,
  unknownNumberReply: Bot.DEFAULTS.unknownNumberReply,
  menuEnabled: true,
  smartSortModel: true, 
  naturalReplies: true, 
  model: 'keyword + local LLM (if available)',
  staffSilentFallbackEnabled: true,
  staffSilentFallbackMinutes: 60,
  ownerLeadAlertEnabled: true,
  ownerLeadAlertPhone: '',
};
const SETTINGS_KEYS = new Set(Object.keys(SETTINGS_DEFAULTS));

function validTime(value, fallback) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || '')) ? String(value) : fallback;
}

function normalizeBusinessHours(input) {
  const value = input && !Array.isArray(input) && typeof input === 'object' ? input : {};
  const legacyStart = validTime(value.start, '09:00');
  const legacyEnd = validTime(value.end, '19:00');
  const days = {};
  for (const key of WEEKDAYS) {
    const fallback = BUSINESS_HOURS_DEFAULTS.days[key];
    const row = value.days?.[key] && typeof value.days[key] === 'object' ? value.days[key] : {};
    days[key] = {
      enabled: row.enabled === undefined ? fallback.enabled : !!row.enabled,
      start: validTime(row.start, legacyStart || fallback.start),
      end: validTime(row.end, legacyEnd || fallback.end),
    };
  }
  const mode = ['bot', 'acknowledge', 'handover'].includes(value.outOfHoursMode) ? value.outOfHoursMode : 'bot';
  return {
    enabled: !!value.enabled,
    timezone: String(value.timezone || BUSINESS_HOURS_DEFAULTS.timezone),
    outOfHoursMode: mode,
    afterHoursReply: String(value.afterHoursReply || BUSINESS_HOURS_DEFAULTS.afterHoursReply),
    days,
  };
}

function timeMinutes(value) {
  const [hour, minute] = String(value).split(':').map(Number);
  return hour * 60 + minute;
}

export function businessHoursState(input, now = new Date()) {
  const config = normalizeBusinessHours(input);
  if (!config.enabled) return { withinHours: true, action: 'bot', reason: 'disabled', timezone: config.timezone };
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: config.timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    return { withinHours: false, action: config.outOfHoursMode, reason: 'invalid_timezone', timezone: config.timezone };
  }
  const part = (type) => parts.find((row) => row.type === type)?.value || '';
  const dayIndex = WEEKDAYS.indexOf(part('weekday').slice(0, 3).toLowerCase());
  const minute = Number(part('hour')) * 60 + Number(part('minute'));
  const currentKey = WEEKDAYS[Math.max(0, dayIndex)];
  const previousKey = WEEKDAYS[(Math.max(0, dayIndex) + 6) % 7];
  const current = config.days[currentKey];
  const previous = config.days[previousKey];
  const inCurrent = current.enabled && (timeMinutes(current.start) <= timeMinutes(current.end)
    ? minute >= timeMinutes(current.start) && minute < timeMinutes(current.end)
    : minute >= timeMinutes(current.start));
  const inPreviousOvernight = previous.enabled && timeMinutes(previous.start) > timeMinutes(previous.end)
    && minute < timeMinutes(previous.end);
  const withinHours = inCurrent || inPreviousOvernight;
  return {
    withinHours,
    action: withinHours ? 'bot' : config.outOfHoursMode,
    reason: withinHours ? 'open' : (current.enabled ? 'closed' : 'day_disabled'),
    timezone: config.timezone,
    day: currentKey,
    localTime: `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`,
  };
}

function safeSettings(input) {
  if (!input || Array.isArray(input) || typeof input !== 'object') return {};
  return Object.fromEntries(Object.entries(input).filter(([key]) => SETTINGS_KEYS.has(key)));
}

export function getSettings() {
  let stored = {};
  try { stored = JSON.parse(Store.getSetting(SETTINGS_KEY) || '{}'); } catch { stored = {}; }
  const safe = safeSettings(stored);
  return { ...SETTINGS_DEFAULTS, ...safe, businessHours: normalizeBusinessHours(safe.businessHours) };
}
const SETTING_RULES = {
  confidenceThreshold: { label: 'How sure the bot must be', type: 'number', min: 0, max: 1 },
  staffSilentFallbackMinutes: { label: 'Minutes before the bot answers', type: 'int', min: 1, max: 1440 },
  ownerLeadAlertPhone: { label: "Owner's phone", type: 'phone' },
  unknownNumberReply: { label: 'Reply to unknown numbers', type: 'text', max: 1000 },
};
function checkHours(hours) {
  if (hours === undefined) return;
  const bad = (error) => { throw Object.assign(new Error(error), { status: 400 }); };
  if (!hours || typeof hours !== 'object') bad('Business hours are not right. Set them again.');
  if (hours.timezone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(hours.timezone) }); } catch { bad('This time zone does not exist. Write it like Asia/Kolkata.'); } }
  for (const d of Object.values(hours.days || {})) for (const t of [d?.start, d?.end]) if (t !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t))) bad('Write opening times like 09:00.');
}
export function saveSettings(patch, author) {
  checkHours(patch?.businessHours);
  const safePatch = checkSettings(safeSettings(patch), SETTING_RULES, { keepOthers: true });
  const current = getSettings();
  const next = { ...current, ...safePatch, businessHours: normalizeBusinessHours(safePatch.businessHours ?? current.businessHours) };
  Store.setSetting(SETTINGS_KEY, JSON.stringify(next));
  invalidateModuleStatusCache();
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Settings updated', entityType: 'wa_settings', after: safePatch });
  return { ok: true, settings: next };
}

function conversationIdentity(conv) {
  if (conv && conv.identity_status === 'linked' && conv.retailer_ledger_id && conv.firm) {
    return { status: 'linked', authorizedRetailerLedgerId: conv.retailer_ledger_id, authorizedRetailerName: conv.retailer_ledger_name, authorizedFirm: conv.firm, normalizedPhone: conv.phone_normalized, confidence: 1, authorizationSource: 'approved_link' };
  }
  return { status: conv?.identity_status || 'unknown', normalizedPhone: conv?.phone_normalized || null };
}

function documentIdentity(identity) {
  return {
    status: identity.status,
    firm: identity.authorizedFirm,
    retailerLedgerId: identity.authorizedRetailerLedgerId,
    retailerLedgerName: identity.authorizedRetailerName,
  };
}

function linkedConversation(conversationId) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const identity = conversationIdentity(conv);
  if (identity.status !== 'linked') return { ok: false, error: 'conversation is not linked to one verified retailer' };
  return { ok: true, conv, identity };
}

async function deliverStatementPdf({ conversationId, identity, from, to, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const generated = await Documents.generateStatementPdf({
    conversationId,
    identity: documentIdentity(identity),
    from,
    to,
    author,
  });
  const sent = await Provider.sendDocument({
    to: conv.phone_normalized,
    filePath: generated.filePath,
    filename: generated.filename,
    caption: `Private account statement: ${generated.data.periodFrom} to ${generated.data.periodTo}`,
    cfg: getSettings(),
  });
  Store.patchDocument(generated.documentId, {
    status: sent.status,
    error: sent.error || null,
    providerMessageId: sent.providerMessageId || null,
  });
  const body = `[Account statement PDF: ${generated.filename}]`;
  Store.addMessage({
    conversationId,
    direction: 'outbound',
    body,
    author,
    status: sent.status,
    error: sent.error,
    messageType: 'document',
    waMessageId: sent.providerMessageId,
  });
  Store.logSend({
    conversationId,
    recipient: conv.phone_normalized,
    messageType: 'document',
    status: sent.status,
    error: sent.error,
    providerMessageId: sent.providerMessageId,
    author,
    purpose: 'ledger_statement',
    context: { documentId: generated.documentId, from: generated.data.periodFrom, to: generated.data.periodTo },
  });
  return {
    ok: sent.status !== 'failed',
    deliveryStatus: sent.status,
    error: sent.error || null,
    documentId: generated.documentId,
    filename: generated.filename,
    preview: generated.data,
  };
}

async function deliverOperationalPdf({ conversationId, identity, kind, entityId, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const generated = await CustomerDocuments.generateOperationalPdf({ firm: identity.authorizedFirm, kind, entityId, author });
  if (!generated.ok) return generated;
  const sent = await Provider.sendDocument({ to: conv.phone_normalized, filePath: generated.filePath, filename: generated.filename, caption: kind === 'complaint_acknowledgement' ? 'Your Avatar service complaint acknowledgement' : 'Your Avatar customer operations document', cfg: getSettings() });
  CustomerDocuments.markOperationalDocument({ firm: identity.authorizedFirm, id: generated.id, status: sent.status, providerMessageId: sent.providerMessageId, error: sent.error });
  Store.addMessage({ conversationId, direction: 'outbound', body: '[Operational PDF: '+generated.filename+']', author, status: sent.status, error: sent.error, messageType: 'document', waMessageId: sent.providerMessageId });
  Store.logSend({ conversationId, recipient: conv.phone_normalized, messageType: 'document', status: sent.status, error: sent.error, providerMessageId: sent.providerMessageId, author, purpose: kind, context: { documentId: generated.id, entityId } });
  return { ok: sent.status !== 'failed', deliveryStatus: sent.status, error: sent.error || null, documentId: generated.id, filename: generated.filename };
}

export const LATE_MESSAGE_MS = 15 * 60_000;
const FREE_REPLY_WINDOW_MS = 24 * 3600_000;

export async function ingestInbound({ from, profileName, text, messageType = 'text', media = null, interactiveReplyId = null, waMessageId, cart = null, location = null, sentAt = null } = {}) {
  const duplicate = waMessageId ? Store.getMessageByProviderId(waMessageId) : null;
  if (duplicate) {
    return { conversationId: duplicate.conversation_id, duplicate: true, botReplied: false, deliveryStatus: null };
  }
  const settings = getSettings();
  const norm = Identity.normalizePhone(from);
  const conv = Store.upsertConversation({ phoneNormalized: norm.normalized || String(from || 'unknown'), phoneRaw: from, profileName });
  const identity = Identity.resolveIdentity(from, { autoLink: settings.autoLinkUniqueMatch });
  Store.applyIdentityToConversation(conv.id, identity);

  let locationTown = null;
  if (location && Number.isFinite(location.lat)) { try { locationTown = Customer.nearestShops(location, { limit: 1 })[0]?.town || null; } catch { locationTown = null; } }
  const inMsgId = Store.addMessage({ conversationId: conv.id, direction: 'inbound', body: text, messageType, author: 'retailer', status: 'received', waMessageId, entities: locationTown ? { locationTown } : undefined });
  Store.bumpConversationOnMessage(conv.id, { direction: 'inbound', body: text });
  await Sorter.sortOnInbound({ conversationId: conv.id, messageId: inMsgId, settings });

  if (identity.status !== 'linked') {
    Iam.audit({ userName: 'whatsapp-bot', module: 'WhatsApp Connect', action: 'Unauthorized identity', entityType: 'wa_conversation', entityId: conv.id, note: `status=${identity.status}; phone=${identity.normalizedPhone || from}` });
  }

  const lateBy = Number.isFinite(sentAt) ? Date.now() - sentAt : 0;
  if (lateBy > LATE_MESSAGE_MS) {
    const sentText = new Date(sentAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    Store.logIntent({ conversationId: conv.id, messageId: inMsgId, messageText: text, detectedIntent: 'late_delivery', confidence: 1, modelUsed: 'late-delivery-policy', toolCalled: null, success: true, lowConfidence: false, entities: { sentAt: new Date(sentAt).toISOString(), lateMinutes: Math.round(lateBy / 60_000) } });
    const canReply = lateBy < FREE_REPLY_WINDOW_MS;
    if (canReply && !Store.pendingHandoverForConversation(conv.id)) {
      Store.patchConversation(conv.id, { status: 'pending_human' });
      handOver({ conversationId: conv.id, firm: identity.authorizedFirm, ledger: identity.authorizedRetailerName, phone: conv.phone_normalized, reason: `Message sent ${sentText} reached us late; the bot did not answer it`, priority: 'Normal', createdBy: 'late-delivery-policy' });
    }
    return { conversationId: conv.id, identity, botReplied: false, reply: null, intent: 'late_delivery', confidence: 1, toolCalled: null, handover: canReply, deliveryStatus: null, late: true };
  }

  const fresh = Store.getConversation(conv.id);
  const botActive = settings.autoReplyEnabled && settings.botMode !== 'off' && fresh.mode !== 'human';
  if (!botActive) {
    return { conversationId: conv.id, identity, botReplied: false, reply: null, intent: null, confidence: null, toolCalled: null, handover: false, deliveryStatus: null };
  }

  const hours = businessHoursState(settings.businessHours);
  if (!hours.withinHours && hours.action !== 'bot') {
    const replyText = settings.businessHours.afterHoursReply;
    const handover = hours.action === 'handover';
    Store.logIntent({
      conversationId: conv.id,
      messageId: inMsgId,
      messageText: text,
      detectedIntent: 'after_hours',
      confidence: 1,
      modelUsed: 'business-hours-policy',
      toolCalled: null,
      success: true,
      lowConfidence: false,
      entities: hours,
    });
    if (handover) {
      Store.patchConversation(conv.id, { mode: 'human', status: 'pending_human' });
      handOver({ conversationId: conv.id, firm: identity.authorizedFirm, ledger: identity.authorizedRetailerName, phone: fresh.phone_normalized, reason: 'Message received outside business hours', priority: 'Normal', createdBy: 'business-hours-policy' });
    }
    const send = await Provider.sendText({ to: norm.normalized || from, body: replyText, cfg: settings });
    Store.addMessage({ conversationId: conv.id, direction: 'outbound', body: replyText, author: 'business-hours-policy', intent: 'after_hours', confidence: 1, modelUsed: 'business-hours-policy', status: send.status, error: send.error, waMessageId: send.providerMessageId, inReplyTo: inMsgId });
    Store.logSend({ conversationId: conv.id, recipient: norm.normalized || from, messageType: 'text', status: send.status, error: send.error, providerMessageId: send.providerMessageId, author: 'business-hours-policy' });
    Store.bumpConversationOnMessage(conv.id, { direction: 'outbound', body: replyText, intent: 'after_hours', confidence: 1 });
    return { conversationId: conv.id, identity, botReplied: true, reply: replyText, intent: 'after_hours', confidence: 1, toolCalled: null, handover, deliveryStatus: send.status, businessHours: hours };
  }

  const history = Store.listMessages(conv.id).slice(-15, -1).map((m) => ({ direction: m.direction, body: m.body }));
  const out = await Bot.respond({ text, selectionId: interactiveReplyId, identity, settings, history, conversationId: conv.id, messageId: inMsgId, messageType, cart, waMessageId, location, profileName });
  if (out.toolData?.complaintId && media?.id) {
    const captured = await captureWhatsAppComplaintMedia({ firm: SERVICE_COMMON_FIRM, complaintId: out.toolData.complaintId, media, settings, author: `WhatsApp retailer: ${identity.authorizedRetailerName}` });
    if (!captured.ok) Iam.audit({ userName: 'whatsapp-bot', module: 'Service Complaints', action: 'media_capture_failed', entityType: 'complaint', entityId: out.toolData.complaintId, note: captured.error || 'unknown media capture failure' });
  }
  Store.logIntent({ conversationId: conv.id, messageId: inMsgId, messageText: text, detectedIntent: out.intent, confidence: out.confidence, modelUsed: out.modelUsed, toolCalled: out.toolCalled, success: out.toolSuccess, lowConfidence: out.lowConfidence });
  Sorter.noteBotOutcome({ conversationId: conv.id, intent: out.intent, confidence: out.confidence, toolData: out.toolData });
  if (out.leadId) {
    try { LeadAlert.alertNewLead({ lead: Customer.getLead(out.leadId), conversationId: conv.id, phone: fresh.phone_normalized, settings }).catch(() => {}); } catch {  }
  }

  if (out.handover) {
    if (!out.unauthorized) Store.patchConversation(conv.id, { mode: 'human', status: 'pending_human' });
    else Store.patchConversation(conv.id, { status: 'pending_human' });
    handOver({ conversationId: conv.id, firm: identity.authorizedFirm, ledger: identity.authorizedRetailerName, phone: fresh.phone_normalized, reason: out.handoverReason || (out.intent === 'human' ? 'Customer requested a person' : (out.unauthorized ? 'Unlinked / unverified sender' : 'Bot could not resolve')), priority: identity.status === 'linked' || out.customer ? 'Normal' : 'High', createdBy: out.customer ? 'customer-bot' : 'bot' });
  }

  let outboundBody = out.replyText;
  let outboundType = 'text';
  let send;
  if (out.quickActions) {
    const attempted = await Provider.sendInteractiveButtons({ to: norm.normalized || from, buttons: out.quickActions, cfg: settings });
    if (attempted.status !== 'failed') {
      send = attempted;
      outboundType = 'interactive_button';
      outboundBody = `${out.replyText}\n\n[Quick actions sent]`;
    } else {
      Store.logSend({ conversationId: conv.id, recipient: norm.normalized || from, messageType: 'interactive_button', status: 'failed', error: attempted.error, author: 'bot', purpose: 'quick_actions_failure' });
      const fallbackMenu = Bot.getSelfServiceMenu();
      const fallback = await Provider.sendInteractiveList({ to: norm.normalized || from, menu: fallbackMenu, cfg: settings });
      if (fallback.status !== 'failed') {
        send = fallback;
        outboundType = 'interactive_list';
        outboundBody = `${out.replyText}\n\n[Self-service menu sent]`;
      } else {
        Store.logSend({ conversationId: conv.id, recipient: norm.normalized || from, messageType: 'interactive_list', status: 'failed', error: fallback.error, author: 'bot', purpose: 'quick_actions_list_fallback_failure' });
        outboundBody = `${out.replyText}\n\n${Bot.selfServiceMenuText()}`;
        send = await Provider.sendText({ to: norm.normalized || from, body: outboundBody, cfg: settings });
      }
    }
  } else if (out.menu) {
    send = await Provider.sendInteractiveList({ to: norm.normalized || from, menu: out.menu, cfg: settings });
    if (send.status !== 'failed') {
      outboundType = 'interactive_list';
      outboundBody = `${out.replyText}\n\n[Self-service menu sent]`;
    } else {
      Store.logSend({ conversationId: conv.id, recipient: norm.normalized || from, messageType: 'interactive_list', status: 'failed', error: send.error, author: 'bot', purpose: 'self_service_menu_failure' });
      outboundBody = `${out.replyText}\n\n${Bot.selfServiceMenuText()}`;
      send = await Provider.sendText({ to: norm.normalized || from, body: outboundBody, cfg: settings });
    }
  } else {
    send = await Provider.sendText({ to: norm.normalized || from, body: outboundBody, cfg: settings });
  }
  Store.addMessage({ conversationId: conv.id, direction: 'outbound', body: outboundBody, author: 'bot', intent: out.intent, confidence: out.confidence, modelUsed: out.modelUsed, toolCalled: out.toolCalled, toolSuccess: out.toolSuccess, status: send.status, error: send.error, waMessageId: send.providerMessageId, messageType: outboundType, inReplyTo: inMsgId });
  Store.logSend({ conversationId: conv.id, recipient: norm.normalized || from, messageType: outboundType, status: send.status, error: send.error, providerMessageId: send.providerMessageId, author: 'bot' });
  Store.bumpConversationOnMessage(conv.id, { direction: 'outbound', body: outboundBody, intent: out.intent, confidence: out.confidence });

  let documentDelivery = null;
  if (out.toolData?.complaintId && identity.status === 'linked') {
    try {
      documentDelivery = await deliverOperationalPdf({ conversationId: conv.id, identity, kind: 'complaint_acknowledgement', entityId: out.toolData.complaintId, author: 'whatsapp-bot' });
      if (!documentDelivery.ok) Iam.notify({ roleTarget: 'Admin', module: 'WhatsApp Connect', title: 'Complaint acknowledgement PDF failed', message: `${identity.authorizedRetailerName}: ${documentDelivery.error || 'provider rejected document'}`, entityType: 'complaint', entityId: out.toolData.complaintId, priority: 'Normal' });
    } catch (error) {
      documentDelivery = { ok: false, error: String(error.message || error) };
      Iam.notify({ roleTarget: 'Admin', module: 'WhatsApp Connect', title: 'Complaint acknowledgement PDF failed', message: `${identity.authorizedRetailerName}: ${documentDelivery.error}`, entityType: 'complaint', entityId: out.toolData.complaintId, priority: 'Normal' });
    }
  } else if (out.toolData?.documentRequested && identity.status === 'linked') {
    try {
      documentDelivery = await deliverStatementPdf({
        conversationId: conv.id,
        identity,
        author: 'whatsapp-bot',
      });
      if (!documentDelivery.ok) throw new Error(documentDelivery.error || 'WhatsApp did not accept the statement PDF.');
    } catch (error) {
      documentDelivery = { ok: false, error: String(error.message || error) };
      const failureText = 'I could not generate the PDF safely. The Avatar team has been notified.';
      const failureSend = await Provider.sendText({ to: norm.normalized || from, body: failureText, cfg: settings });
      Store.addMessage({ conversationId: conv.id, direction: 'outbound', body: failureText, author: 'bot', intent: 'statement', status: failureSend.status, error: failureSend.error, waMessageId: failureSend.providerMessageId, inReplyTo: inMsgId });
      Store.logSend({ conversationId: conv.id, recipient: norm.normalized || from, messageType: 'text', status: failureSend.status, error: failureSend.error, providerMessageId: failureSend.providerMessageId, author: 'bot', purpose: 'statement_failure' });
      Iam.notify({ roleTarget: 'Admin', module: 'WhatsApp Connect', title: 'Statement PDF failed', message: `${identity.authorizedRetailerName}: ${documentDelivery.error}`, entityType: 'wa_conversation', entityId: conv.id, priority: 'High' });
    }
  }

  return { conversationId: conv.id, identity, botReplied: true, reply: out.replyText, intent: out.intent, confidence: out.confidence, toolCalled: out.toolCalled, entities: { orderNumber: Bot.extractOrderNumber(text) }, handover: out.handover, deliveryStatus: send.status, documentDelivery };
}

export async function testBot({ text, phone }) {
  const res = await ingestInbound({ from: phone || '+910000000000', profileName: 'Test Bot', text });
  const conv = Store.getConversation(res.conversationId);
  return { ...res, identityStatus: res.identity.status, authorizedRetailer: res.identity.authorizedRetailerName || null, suggested: res.identity.suggested || [], conversation: mapConv(conv) };
}

function mapConv(c) {
  return {
    id: c.id, phone: c.phone_normalized, phoneRaw: c.phone_raw, profileName: c.profile_name,
    firm: c.firm, retailerLedgerId: c.retailer_ledger_id, retailerName: c.retailer_ledger_name,
    mode: c.mode, assignedStaff: c.assigned_staff, status: c.status, identityStatus: c.identity_status,
    unreadCount: c.unread_count, lastMessage: c.last_message, lastIntent: c.last_intent, lastConfidence: c.last_confidence,
    lastMessageAt: c.last_message_at, updatedAt: c.updated_at,
  };
}
export function listInbox({ filter, search, folder } = {}) {
  try { Sorter.backfill(); } catch {  }
  const sorts = Sorter.sortMap();
  const folderOf = (c) => sorts.get(c.id)?.category || 'other';
  let rows = Store.listConversations({ filter, search });
  const settings = getSettings();
  if (folder && folder !== 'all') rows = rows.filter((c) => folderOf(c) === folder);
  return {
    rows: rows.map((c) => ({ ...mapConv(c), sort: Sorter.publicSort(sorts.get(c.id)), waiting1h: waitingBadge(c, settings) })),
    counts: inboxCounts(),
    folders: folderCounts(Store.listConversations(), folderOf),
  };
}
function waitingBadge(c, settings) {
  if (!(c.mode === 'human' || c.status === 'pending_human') || c.status === 'resolved' || c.status === 'blocked') return false;
  try { return StaffSilent.chatState(c, { settings }).waiting1h; } catch { return false; }
}
function folderCounts(all, folderOf) {
  const live = all.filter((c) => c.status !== 'blocked');
  const one = (list) => ({ total: list.length, unreadChats: list.filter((c) => (c.unread_count || 0) > 0).length, unread: list.reduce((n, c) => n + (c.unread_count || 0), 0) });
  return [
    { key: 'all', label: 'All chats', short: 'All', ...one(live) },
    ...Sorter.FOLDERS.map((f) => ({ ...f, ...one(live.filter((c) => folderOf(c) === f.key)) })),
  ];
}
function inboxCounts() {
  const all = Store.listConversations();
  return {
    all: all.length,
    open: all.filter((c) => c.status === 'open').length,
    pending_human: all.filter((c) => c.status === 'pending_human').length,
    unknown: all.filter((c) => c.identity_status === 'unknown' || c.identity_status === 'multiple_matches' || c.identity_status === 'needs_review').length,
    resolved: all.filter((c) => c.status === 'resolved').length,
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
  const sortRow = Store.getSort(id);
  let lead = null;
  try { lead = sortRow?.lead_id ? Customer.getLead(sortRow.lead_id) : (conv.identity_status !== 'linked' ? Customer.leadForConversation(id) : null); } catch { lead = null; }
  let staffSilent = null;
  try { staffSilent = StaffSilent.chatState(conv, { settings: getSettings() }); } catch { staffSilent = null; }
  return { ok: true, staffSilent, conversation: mapConv(conv), messages, context, evidence: lastEvidence(id), handover: handover || null, suggested, replyWindow, sort: Sorter.publicSort(sortRow), lead, folders: Sorter.FOLDERS };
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

export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;
export function sessionWindowState(messages, now = Date.now()) {
  const inbound = (messages || []).filter((m) => m && m.direction === 'inbound' && m.created_at);
  const lastAt = inbound.reduce((max, m) => {
    const t = Date.parse(m.created_at);
    return Number.isFinite(t) && t > max ? t : max;
  }, 0);
  if (!lastAt) return { open: false, lastInboundAt: null, expiresAt: null, msRemaining: 0, reason: 'no_inbound_message' };
  const expiresAt = lastAt + SESSION_WINDOW_MS;
  const msRemaining = expiresAt - now;
  return {
    open: msRemaining > 0,
    lastInboundAt: new Date(lastAt).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
    msRemaining: Math.max(0, msRemaining),
    reason: msRemaining > 0 ? null : 'window_expired',
  };
}
export function conversationWindow(conversationId) {
  return sessionWindowState(Store.listMessages(conversationId));
}

export async function sendManualReply({ conversationId, text, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const win = sessionWindowState(Store.listMessages(conversationId));
  if (!win.open) {
    return {
      ok: false,
      windowClosed: true,
      window: win,
      error: win.reason === 'no_inbound_message'
        ? 'This customer has never messaged you, so WhatsApp does not allow a free-form message. Send an approved template instead.'
        : 'The 24-hour reply window has closed (last customer message: '
          + new Date(win.lastInboundAt).toLocaleString()
          + '). WhatsApp only allows an approved template until they message again.',
    };
  }
  const send = await Provider.sendText({ to: conv.phone_normalized, body: text, cfg: getSettings() });
  Store.addMessage({ conversationId, direction: 'outbound', body: text, author: author || 'staff', status: send.status, error: send.error, messageType: 'text', waMessageId: send.providerMessageId });
  Store.logSend({ conversationId, recipient: conv.phone_normalized, messageType: 'text', status: send.status, error: send.error, providerMessageId: send.providerMessageId, author: author || 'staff' });
  Store.bumpConversationOnMessage(conversationId, { direction: 'outbound', body: text });
  Store.patchConversation(conversationId, { mode: 'human' });
  return { ok: send.status !== 'failed', deliveryStatus: send.status, error: send.error || null };
}
export async function sendSelfServiceMenu({ conversationId, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const win = sessionWindowState(Store.listMessages(conversationId));
  if (!win.open) {
    return {
      ok: false,
      windowClosed: true,
      window: win,
      error: 'The 24-hour reply window is closed. Ask the retailer to message first, or send an approved template instead.',
    };
  }
  const settings = getSettings();
  const menu = Bot.getSelfServiceMenu();
  const intro = 'Please choose what you need from the self-service menu below.';
  let body = `${intro}\n\n[Self-service menu sent]`;
  let messageType = 'interactive';
  let send = await Provider.sendInteractiveList({ to: conv.phone_normalized, menu, cfg: settings });
  if (send.status === 'failed') {
    body = `${intro}\n\n${Bot.selfServiceMenuText()}`;
    messageType = 'text';
    send = await Provider.sendText({ to: conv.phone_normalized, body, cfg: settings });
  }
  Store.addMessage({ conversationId, direction: 'outbound', body, author: author || 'staff', status: send.status, error: send.error, messageType, waMessageId: send.providerMessageId });
  Store.logSend({ conversationId, recipient: conv.phone_normalized, messageType, status: send.status, error: send.error, providerMessageId: send.providerMessageId, author: author || 'staff', purpose: 'self_service_menu' });
  Store.bumpConversationOnMessage(conversationId, { direction: 'outbound', body });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Sent self-service menu', entityType: 'wa_conversation', entityId: conversationId, after: { deliveryStatus: send.status, messageType } });
  return { ok: send.status !== 'failed', deliveryStatus: send.status, error: send.error || null, messageType };
}
export function assignConversation({ conversationId, staff, author }) {
  Store.patchConversation(conversationId, { assignedStaff: staff });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Conversation assigned', entityType: 'wa_conversation', entityId: conversationId, after: { staff } });
  return { ok: true };
}
export function setMode({ conversationId, mode, author }) {
  Store.patchConversation(conversationId, { mode, status: mode === 'human' ? 'pending_human' : 'open' });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: `Mode -> ${mode}`, entityType: 'wa_conversation', entityId: conversationId });
  return { ok: true };
}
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

export async function setFolder({ conversationId, category, author }) {
  const res = await Sorter.setFolderByPerson({ conversationId, category, author });
  if (res.ok) Iam.audit({ userName: author, module: 'WhatsApp Connect', action: category === 'auto' || category == null ? 'Folder back to automatic' : 'Folder set', entityType: 'wa_conversation', entityId: conversationId, after: { category: res.sort?.category } });
  return res;
}

const NOT_A_PERSON = /\b(demo|test|testing|sample|dummy|trial)\b/i;
export function staffDirectory() {
  let rows = [];
  try { rows = Iam.listUsers() || []; } catch { rows = []; }
  return {
    rows: rows
      .filter((u) => u && u.name && u.active !== 0 && u.active !== false)
      .filter((u) => !NOT_A_PERSON.test(`${u.name} ${u.username || ''}`))
      .map((u) => ({ name: u.name, role: u.role || '' }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function assignLead({ id, staff, author }) {
  const res = Customer.assignLead(id, staff, author);
  if (res.ok) Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Lead assigned', entityType: 'wa_customer_lead', entityId: id, after: { staff } });
  return res;
}

function recentInboundText(conversationId, max = 6) {
  return Store.listMessages(conversationId)
    .filter((m) => m.direction === 'inbound' && String(m.body || '').trim())
    .slice(-max).map((m) => String(m.body).trim()).join('\n');
}

export function serviceHandoff({ conversationId, kind = 'complaint', issueText, productName, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const existing = Store.getSort(conversationId);
  if (existing?.handoff_id) return { ok: true, already: true, handoff: Sorter.publicSort(existing).handoff };
  const issue = String(issueText || '').trim() || recentInboundText(conversationId);
  if (!issue) return { ok: false, error: 'Write what is wrong before sending it to the service centre.' };
  const who = conv.retailer_ledger_name || conv.profile_name || conv.phone_normalized;
  const by = `${author || 'staff'} (from WhatsApp)`;
  let created;
  if (kind === 'replacement') {
    if (!String(productName || '').trim()) return { ok: false, error: 'Name the product to replace.' };
    created = CustomerOps.createReplacementCase({
      firm: SERVICE_COMMON_FIRM, retailerLedgerName: conv.retailer_ledger_name || null, customerName: who,
      phone: conv.phone_normalized, requestedItemName: String(productName).trim(), reason: issue, author: by,
    });
    if (created?.ok && conv.firm && RepCompany.pageFamily(conv.firm)) {
      try { RepCompany.setCaseCompany(created.id, conv.firm); } catch {  }
    }
  } else {
    created = CustomerOps.createComplaint({
      firm: SERVICE_COMMON_FIRM, retailerLedgerName: conv.retailer_ledger_name || null, customerName: who,
      phone: conv.phone_normalized, productName: String(productName || '').trim() || null,
      issueText: issue, sourceChannel: 'whatsapp', author: by,
    });
  }
  if (!created?.ok) return { ok: false, error: created?.error || 'The service centre did not accept it.' };
  const handoffKind = kind === 'replacement' ? 'replacement' : 'complaint';
  Sorter.recordHandoff({ conversationId, kind: handoffKind, id: created.id, reference: created.reference, author });
  const row = Store.getSort(conversationId);
  if (row && row.source !== 'person' && row.category !== 'service') Store.saveSort(conversationId, { category: 'service', confidence: 1, reason: `Sent to the service centre as ${created.reference}` });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: handoffKind === 'replacement' ? 'Sent to Replacement' : 'Sent to Service Centre', entityType: 'wa_conversation', entityId: conversationId, after: { reference: created.reference, id: created.id } });
  return { ok: true, handoff: Sorter.publicSort(Store.getSort(conversationId)).handoff };
}

export function orderPasteText({ conversationId }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const head = conv.retailer_ledger_name || conv.profile_name || conv.phone_normalized;
  return { ok: true, text: `${head}\n${recentInboundText(conversationId, 10)}`.trim() };
}

export function listUnknownNumbers() {
  const rows = Store.listConversations().filter((c) => c.identity_status !== 'linked' && c.status !== 'blocked').map((c) => {
    const suggested = Identity.resolveIdentity(c.phone_raw || c.phone_normalized, {}).suggested || [];
    return { ...mapConv(c), suggested, firstMessage: c.last_message };
  });
  return { rows };
}

export function listHandovers({ status } = {}) { return { rows: Store.listHandovers({ status }).map((h) => ({ id: h.id, conversationId: h.conversation_id, reason: h.reason, priority: h.priority, assignedStaff: h.assigned_staff, status: h.status, createdAt: h.created_at, resolvedBy: h.resolved_by, resolvedAt: h.resolved_at })) }; }
export function resolveHandover({ id, author }) { Store.resolveHandover(id, author); return { ok: true }; }

export function listIntents({ lowOnly } = {}) {
  return { rows: Store.listIntents({ lowOnly }).map((r) => ({ id: r.id, conversationId: r.conversation_id, messageText: r.message_text, intent: r.detected_intent, confidence: r.confidence, modelUsed: r.model_used, toolCalled: r.tool_called, success: r.success, lowConfidence: r.low_confidence, reviewed: r.reviewed, at: r.created_at, entities: r.entities_json ? safeJson(r.entities_json) : null })) };
}
export function reviewIntent({ id, author }) { return Store.reviewIntent(id, author); }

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
    const canonical = d.canonical_draft_id ? OrderDraftEngine.getDraft(d.canonical_draft_id) : null;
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
async function notifyRetailerText({ conversationId, text, purpose, author = 'system' }) {
  if (!conversationId) return { ok: false, error: 'no conversation' };
  const conv = Store.getConversation(conversationId);
  if (!conv || !conv.phone_normalized) return { ok: false, error: 'conversation not found' };
  if (!sessionWindowState(Store.listMessages(conversationId)).open) {
    const app = await toRetailerApp({ firm: conv.firm, ledger: conv.retailer_ledger_name, kind: 'order', title: purpose === 'order_draft_rejected' ? 'Order request not processed' : 'Order received', body: text, link: '/r/orders?tab=updates', by: author });
    return { ok: app.delivered === 'retailer_app', deliveryStatus: app.delivered || 'not_delivered', noRetailerApp: !!app.noRetailerApp };
  }
  const settings = getSettings();
  const send = await Provider.sendText({ to: conv.phone_normalized, body: text, cfg: settings });
  const messageId = Store.addMessage({ conversationId, direction: 'outbound', body: text, author, status: send.status, error: send.error, waMessageId: send.providerMessageId, messageType: 'text' });
  Store.logSend({ conversationId, recipient: conv.phone_normalized, messageType: 'text', status: send.status, error: send.error, providerMessageId: send.providerMessageId, author, purpose });
  Store.bumpConversationOnMessage(conversationId, { direction: 'outbound', body: text });
  return { ok: send.status !== 'failed', deliveryStatus: send.status, messageId };
}

async function approveCanonicalDraft(draft, { author, priceLevel }) {
  const alreadySubmitted = draft.status === 'submitted' || draft.status === 'sent';
  const canonical = OrderDraftEngine.getDraft(draft.canonical_draft_id);
  if (!canonical) return { ok: false, error: 'canonical draft not found' };

  if (canonical.status === 'submitted' && canonical.linked_order_id) {
    const detail = Orders.getOrderDetail(canonical.linked_order_id);
    Store.patchOrderDraft(draft.id, { status: 'submitted', linkedOrderId: canonical.linked_order_id, reviewedBy: author, submittedAt: draft.submitted_at || new Date().toISOString() });
    if (!alreadySubmitted && detail.ok) {
      await notifyRetailerText({
        conversationId: draft.conversation_id,
        text: `Your order (${detail.order.order_number}) has been received by our team and submitted for accountant approval. We will let you know once it is approved.`,
        purpose: 'order_draft_submitted', author: 'whatsapp-bot',
      }).catch(() => null);
    }
    return { ok: true, orderId: canonical.linked_order_id, orderNumber: detail.ok ? detail.order.order_number : null, alreadyCreated: true };
  }

  if (priceLevel) OrderDraftEngine.overrideLinePrice({ draftId: draft.canonical_draft_id, priceLevel, author });

  const result = OrderDraftEngine.submitDraft({ draftId: draft.canonical_draft_id, author, role: 'Accountant', acknowledgeWarnings: true });
  if (!result.ok) {
    Store.patchOrderDraft(draft.id, { status: 'needs_correction', reviewedBy: author, note: (result.blockingErrors || []).join('; ') || result.error || 'Every order line needs a matched product, quantity, and price before submission.' });
    return { ok: false, error: result.error || 'correct every product and quantity before submission', blockingErrors: result.blockingErrors };
  }
  Store.patchOrderDraft(draft.id, {
    status: 'submitted', linkedOrderId: result.orderId, reviewedBy: author,
    confirmedBy: draft.confirmed_by || author, confirmedAt: draft.confirmed_at || new Date().toISOString(),
  });
  Iam.audit({
    userName: author, module: 'WhatsApp Connect', action: 'Order draft approved and submitted', entityType: 'wa_order_draft', entityId: draft.id,
    after: { firm: draft.firm, retailer: draft.retailer_ledger_name, orderId: result.orderId, priceLevel: priceLevel || null, canonicalDraftId: draft.canonical_draft_id },
  });
  if (!alreadySubmitted) {
    await notifyRetailerText({
      conversationId: draft.conversation_id,
      text: `Your order (${result.orderNumber}) has been received by our team and submitted for accountant approval. We will let you know once it is approved.`,
      purpose: 'order_draft_submitted', author: 'whatsapp-bot',
    }).catch(() => null);
  }
  return { ok: true, orderId: result.orderId, orderNumber: result.orderNumber, submitted: true };
}

export async function approveOrderDraft({ id, author, priceLevel }) {
  const draft = Store.getOrderDraft(id);
  if (!draft) return { ok: false, error: 'draft not found' };
  if (draft.canonical_draft_id) return approveCanonicalDraft(draft, { author, priceLevel });
  const alreadySubmitted = draft.status === 'submitted' || draft.status === 'sent';

  if (draft.linked_order_id) {
    const detail = Orders.getOrderDetail(draft.linked_order_id);
    if (!detail.ok) return detail;
    if (detail.order.status === 'Draft') {
      const submitted = Orders.submitOrder(draft.linked_order_id, { author, role: 'Accountant' });
      if (!submitted.ok) return submitted;
    }
    Store.patchOrderDraft(id, {
      status: 'submitted',
      reviewedBy: author,
      submittedAt: draft.submitted_at || new Date().toISOString(),
    });
    if (!alreadySubmitted) {
      await notifyRetailerText({
        conversationId: draft.conversation_id,
        text: `Your order (${detail.order.order_number}) has been received by our team and submitted for accountant approval. We will let you know once it is approved.`,
        purpose: 'order_draft_submitted',
        author: 'whatsapp-bot',
      }).catch(() => null);
    }
    return { ok: true, orderId: draft.linked_order_id, orderNumber: detail.order.order_number, alreadyCreated: true };
  }

  const parsed = draft.parsed_json ? safeJson(draft.parsed_json) : [];
  const readyLines = Array.isArray(parsed) ? parsed : [];
  if (!readyLines.length || readyLines.some((line) => !line?.matched?.name || !(Number(line.qty) > 0))) {
    Store.patchOrderDraft(id, {
      status: 'needs_correction',
      reviewedBy: author,
      note: 'Every order line needs a matched product and positive quantity before submission.',
    });
    return { ok: false, error: 'correct every product and quantity before submission' };
  }
  const finalPricingByLine = [];
  const items = readyLines.map((line) => {
    const quantity = Number(line.qty);
    const basePricing = line.pricing?.ok ? line.pricing : RetailerPricing.getRetailerItemPrice({ firm: draft.firm, retailerLedgerName: draft.retailer_ledger_name, itemName: line.matched.name });
    let rate = Number(basePricing?.rate || 0);
    let finalPricing = basePricing;
    if (priceLevel) {
      const levelRate = PriceLevels.getItemPriceAtLevel({ firm: draft.firm, itemName: line.matched.name, priceLevel });
      if (levelRate) {
        rate = levelRate.rate;
        finalPricing = { ok: true, status: 'ok', rate: levelRate.rate, priceLevel, source: 'staff_override_price_level', asOf: new Date().toISOString(), asOfDate: levelRate.asOfDate, reason: `Staff explicitly selected price level "${priceLevel}" at approval time.` };
      }
    }
    finalPricingByLine.push(finalPricing);
    return {
      stockItemName: line.matched.name,
      displayProductName: line.matched.name,
      quantity,
      unit: line.unit || line.matched.unit || 'PCS',
      rate,
      amount: rate * quantity,
    };
  });
  if (!items.length || items.some((item) => !(item.quantity > 0) || !(item.rate > 0))) {
    Store.patchOrderDraft(id, { status: 'needs_correction', reviewedBy: author, note: 'Missing a confidently matched item, quantity, or price.' });
    return { ok: false, error: 'draft needs item or price correction before submission' };
  }

  const created = Orders.createOrder({
    firm: draft.firm,
    retailerLedgerName: draft.retailer_ledger_name,
    orderDate: todayIndiaYmd(),
    items,
    createdBy: author || 'whatsapp',
    role: 'Accountant',
    salesman: null,
  });
  if (!created.ok) return created;
  const finalizedLines = readyLines.map((line, idx) => ({ ...line, pricing: finalPricingByLine[idx] }));
  Store.patchOrderDraft(id, {
    status: 'approved',
    linkedOrderId: created.id,
    reviewedBy: author,
    confirmedBy: draft.confirmed_by || author,
    confirmedAt: draft.confirmed_at || new Date().toISOString(),
    matched: finalizedLines,
  });
  const submitted = Orders.submitOrder(created.id, { author, role: 'Accountant' });
  if (!submitted.ok) return submitted;
  Store.patchOrderDraft(id, { status: 'submitted', submittedAt: new Date().toISOString() });
  Iam.audit({
    userName: author,
    module: 'WhatsApp Connect',
    action: 'Order draft approved and submitted',
    entityType: 'wa_order_draft',
    entityId: id,
    after: { firm: draft.firm, retailer: draft.retailer_ledger_name, orderId: created.id, priceLevel: priceLevel || null },
  });
  if (!alreadySubmitted) {
    await notifyRetailerText({
      conversationId: draft.conversation_id,
      text: `Your order (${created.orderNumber}) has been received by our team and submitted for accountant approval. We will let you know once it is approved.`,
      purpose: 'order_draft_submitted',
      author: 'whatsapp-bot',
    }).catch(() => null);
  }
  return { ok: true, orderId: created.id, orderNumber: created.orderNumber, submitted: true };
}
export async function rejectOrderDraft({ id, author, note }) {
  const draft = Store.getOrderDraft(id);
  if (!draft) return { ok: false, error: 'draft not found' };
  const alreadyRejected = draft.status === 'rejected';
  if (draft.canonical_draft_id) OrderDraftEngine.discardDraft({ draftId: draft.canonical_draft_id, author, note });
  Store.patchOrderDraft(id, { status: 'rejected', reviewedBy: author, note });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Order draft rejected', entityType: 'wa_order_draft', entityId: id, after: { note: note || null } });
  if (!alreadyRejected) {
    await notifyRetailerText({
      conversationId: draft.conversation_id,
      text: `Your recent order request could not be processed${note ? `: ${note}` : ''}. The Avatar team will contact you if anything further is needed.`,
      purpose: 'order_draft_rejected',
      author: 'whatsapp-bot',
    }).catch(() => null);
  }
  return { ok: true };
}

function correctCanonicalDraftLine({ draft, logId, chosenItemName, quantity, author, remember }) {
  const result = OrderDraftEngine.correctLine({ draftId: draft.canonical_draft_id, lineId: logId, chosenItemName, quantity, author, remember });
  if (!result.ok) return result;
  const canonical = OrderDraftEngine.getDraft(draft.canonical_draft_id);
  const activeLines = (canonical?.lines || []).filter((l) => !l.removed);
  const matchedCount = activeLines.filter((l) => l.matchedItem).length;
  const confidence = matchedCount === activeLines.length && matchedCount > 0 ? 'High' : matchedCount ? 'Partial' : 'Low';
  const readyForApproval = canonical?.status === 'ready';
  const status = readyForApproval ? 'pending' : 'needs_correction';
  Store.patchOrderDraft(draft.id, { confidence, status, note: readyForApproval ? 'Ready for staff approval.' : 'Every order line needs a matched product and positive quantity.' });
  return { ok: true, confidence, status, readyForApproval };
}

export function correctOrderDraftLine({ draftId, logId, chosenItemName, quantity, author, remember = true }) {
  const draft = Store.getOrderDraft(draftId);
  if (!draft) return { ok: false, error: 'draft not found' };
  if (['submitted', 'rejected', 'cancelled'].includes(draft.status)) return { ok: false, error: 'this draft is already closed' };
  if (draft.canonical_draft_id) return correctCanonicalDraftLine({ draft, logId, chosenItemName, quantity, author, remember });
  const parsed = draft.parsed_json ? safeJson(draft.parsed_json) : [];
  const idx = (parsed || []).findIndex((line) => line.logId === logId);
  if (idx < 0) return { ok: false, error: 'line not found on this draft' };
  const line = parsed[idx];
  const nextQty = quantity === undefined || quantity === null || quantity === '' ? Number(line.qty) : Number(quantity);
  if (!(nextQty > 0)) return { ok: false, error: 'enter a positive quantity for this line' };

  let chosen = line.matched || null;
  if (chosenItemName) {
    chosen = (line.candidates || []).find((c) => c.name === chosenItemName) || null;
    if (!chosen) return { ok: false, error: 'that product is not one of this line\'s candidates' };
    AiWriter.logCorrection(logId, { chosenItemName, author, remember });
  }
  if (!chosen?.name) return { ok: false, error: 'choose one of the suggested products before saving this line' };

  parsed[idx] = { ...line, qty: nextQty, matched: chosen, confidence: 'High' };
  const matched = parsed.filter((l) => l.matched);
  const confidence = matched.length === parsed.length && matched.length > 0 ? 'High' : matched.length ? 'Partial' : 'Low';
  const readyForApproval = parsed.length > 0 && parsed.every((item) => item?.matched?.name && Number(item.qty) > 0);
  const status = readyForApproval ? 'pending' : 'needs_correction';
  Store.patchOrderDraft(draftId, {
    parsed,
    matched,
    confidence,
    status,
    note: readyForApproval ? 'Ready for staff approval.' : 'Every order line needs a matched product and positive quantity.',
  });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Order draft line corrected', entityType: 'wa_order_draft', entityId: draftId, after: { logId, raw: line.raw, chosenItemName: chosenItemName || null, quantity: nextQty, status } });
  return { ok: true, confidence, status, readyForApproval };
}

export function previewStatement({ conversationId, from, to }) {
  const scoped = linkedConversation(conversationId);
  if (!scoped.ok) return scoped;
  try {
    return { ok: true, preview: Documents.statementPreview({ identity: documentIdentity(scoped.identity), from, to }) };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
}

export async function sendStatement({ conversationId, from, to, author }) {
  const scoped = linkedConversation(conversationId);
  if (!scoped.ok) return scoped;
  const window = sessionWindowState(Store.listMessages(conversationId));
  if (!window.open) {
    return { ok: false, windowClosed: true, window, error: 'The 24-hour WhatsApp reply window is closed. Ask the retailer to message first, then send the private PDF.' };
  }
  try {
    const result = await deliverStatementPdf({ conversationId, identity: scoped.identity, from, to, author: author || 'staff' });
    Iam.audit({ userName: author, module: 'WhatsApp Connect', action: result.ok ? 'Statement PDF sent' : 'Statement PDF send failed', entityType: 'wa_conversation', entityId: conversationId, after: { documentId: result.documentId, from, to, status: result.deliveryStatus } });
    return result;
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
}

export function getDocumentForDownload(id) {
  return Documents.getDocumentForDownload(id);
}

function reminderPreviewForConversation(conversationId) {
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

export function previewPaymentReminder({ conversationId }) {
  const result = reminderPreviewForConversation(conversationId);
  if (!result.ok) return result;
  return { ok: true, reminder: result.reminder, window: result.window };
}

export function isPaymentReminderTemplateCompatible(template) {
  if (!template || String(template.status || '').toLowerCase() !== 'approved') return false;
  if (String(template.category || '').toLowerCase() !== 'utility') return false;
  const body = String(template.body || '');
  const placeholders = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1]));
  const unique = [...new Set(placeholders)].sort((a, b) => a - b);
  return unique.length === 4 && unique.every((value, index) => value === index + 1);
}

export async function sendPaymentReminder({ conversationId, templateName, language, author, force = false }) {
  const preview = reminderPreviewForConversation(conversationId);
  if (!preview.ok) return preview;
  if (!(preview.reminder.outstanding > 0)) return { ok: false, error: 'There is no positive outstanding amount to remind.' };

  const key = [
    'payment-reminder',
    conversationId,
    preview.reminder.asOf,
    preview.reminder.outstanding.toFixed(2),
    preview.reminder.overdue.toFixed(2),
    preview.window.open ? 'session-text' : 'free-route',
  ].join(':');
  const existing = Store.getPaymentReminderByKey(key);
  if (existing && !force && ['sent', 'simulated', 'delivered', 'read'].includes(String(existing.status).toLowerCase())) {
    return { ok: true, duplicatePrevented: true, reminderId: existing.id, deliveryStatus: existing.status };
  }

  let send;
  const usedTemplate = null;
  void templateName; void language;
  let freeRoute = null;
  if (preview.window.open) {
    send = await Provider.sendText({ to: preview.conversation.phone_normalized, body: preview.reminder.body, cfg: getSettings() });
  } else {
    const app = await toRetailerApp({ firm: preview.identity.authorizedFirm, ledger: preview.identity.authorizedRetailerName, kind: 'note', title: 'Payment reminder', body: preview.reminder.body, link: '/r/account', by: author || 'staff' });
    freeRoute = { retailerApp: app.delivered === 'retailer_app', noRetailerApp: !!app.noRetailerApp, waMeLink: waMeLink(preview.conversation.phone_normalized, preview.reminder.body) };
    send = { status: app.delivered === 'retailer_app' ? 'retailer_app' : 'staff_phone', error: null, providerMessageId: null };
  }

  const reminderId = Store.addPaymentReminder({
    conversationId,
    firm: preview.identity.authorizedFirm,
    retailerLedgerId: preview.identity.authorizedRetailerLedgerId,
    retailerLedgerName: preview.identity.authorizedRetailerName,
    outstanding: preview.reminder.outstanding,
    overdue: preview.reminder.overdue,
    asOf: preview.reminder.asOf,
    templateName: usedTemplate,
    messageBody: preview.reminder.body,
    status: send.status,
    error: send.error || null,
    providerMessageId: send.providerMessageId || null,
    idempotencyKey: key,
    author,
  });
  if (!freeRoute) Store.addMessage({ conversationId, direction: 'outbound', body: preview.reminder.body, author: author || 'staff', status: send.status, error: send.error, messageType: 'text', waMessageId: send.providerMessageId });
  if (!freeRoute) Store.logSend({ conversationId, recipient: preview.conversation.phone_normalized, messageType: usedTemplate ? 'template' : 'text', templateName: usedTemplate, status: send.status, error: send.error, providerMessageId: send.providerMessageId, author: author || 'staff', purpose: 'payment_reminder', context: preview.reminder, idempotencyKey: key });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: send.status === 'failed' ? 'Payment reminder failed' : 'Payment reminder sent', entityType: 'wa_payment_reminder', entityId: reminderId, after: { conversationId, status: send.status, outstanding: preview.reminder.outstanding, overdue: preview.reminder.overdue, template: usedTemplate } });
  return { ok: send.status !== 'failed', reminderId, deliveryStatus: send.status, error: send.error || null, templateName: usedTemplate, window: preview.window, ...(freeRoute ? { freeRoute } : {}) };
}

export function listPaymentReminders({ limit } = {}) {
  return { rows: Store.listPaymentReminders({ limit }) };
}

const RECOMMENDED_TEMPLATE_BLUEPRINTS = [
  {
    name: 'avatar_payment_reminder',
    category: 'utility',
    language: 'en',
    body: 'Hello {{1}}, this is a payment reminder from {{2}}. Your outstanding is INR {{3}} as of {{4}}. Please share payment details or a payment date. If already paid, please ignore this message.',
    variables: ['retailer_name', 'company_name', 'outstanding_amount', 'as_of_date'],
  },
  {
    name: 'avatar_order_update',
    category: 'utility',
    language: 'en',
    body: 'Hello {{1}}, your Avatar order {{2}} is now {{3}}.',
    variables: ['retailer_name', 'order_number', 'order_status'],
  },
];

function ensureRecommendedTemplateBlueprints() {
  for (const blueprint of RECOMMENDED_TEMPLATE_BLUEPRINTS) {
    if (!Store.getTemplateByName(blueprint.name, blueprint.language)) {
      Store.addTemplate({ ...blueprint, status: 'draft', createdBy: 'system-blueprint' });
    }
  }
}

export function listTemplates() {
  ensureRecommendedTemplateBlueprints();
  return { rows: Store.listTemplates(), recommended: RECOMMENDED_TEMPLATE_BLUEPRINTS };
}
export function addTemplate({ name, category, language, body, variables, author }) { const id = Store.addTemplate({ name, category, language, body, variables, createdBy: author }); return { ok: true, id }; }
export function deleteTemplate({ id }) { return Store.deleteTemplate(id); }
export async function syncMetaTemplates({ author } = {}) {
  const fetched = await MetaAdmin.fetchMessageTemplates({ secrets: WhatsAppSecrets.loadSecrets() });
  if (fetched.wabaId) WhatsAppSecrets.saveMetaMetadata({ wabaId: fetched.wabaId });
  const saved = Store.upsertProviderTemplates(fetched.rows);
  const statusCounts = fetched.rows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Meta templates synced', entityType: 'wa_template', after: { total: saved.total, inserted: saved.inserted, updated: saved.updated, removed: saved.removed, statusCounts } });
  return { ok: true, ...saved, statusCounts };
}
export async function sendTemplateTest({ conversationId, templateName, language, components }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  const template = Store.getTemplateByName(templateName, language);
  if (!template) return { ok: false, error: 'template not found; sync approved templates from Meta first' };
  const params = (components || []).find((c) => c?.type === 'body')?.parameters || [];
  const preview = String(template.body || '').replace(/\{\{(\d+)\}\}/g, (m, n) => params[Number(n) - 1]?.text ?? m);
  return { ok: true, previewOnly: true, deliveryStatus: 'not_sent', preview, note: 'Preview only: templates cost money, so nothing was sent.', template: { name: template.name, language: template.language || 'en' } };
}

export function applyDeliveryStatuses(statuses = []) {
  const results = [];
  for (const status of Array.isArray(statuses) ? statuses : []) {
    results.push(Store.applyProviderDeliveryStatus(status));
  }
  return { ok: true, processed: results.length, updated: results.filter((row) => row.messageUpdated || row.sendLogUpdated).length, results };
}
export function listSendLog({ limit } = {}) { return { rows: Store.listSendLog({ limit }) }; }

let metaHealthCache = { value: null, expiresAt: 0 };
let moduleStatusCache = { value: null, expiresAt: 0 };
let phoneIndexStatusCache = { value: null, expiresAt: 0 };

/** What Meta itself said at the last real check. Saved keys alone prove nothing. */
export function metaState() {
  const last = metaHealthCache.value;
  return !last ? 'not checked' : last.error ? 'not answering' : 'working';
}
export function invalidateModuleStatusCache({ phoneIndex = false, keys = false } = {}) {
  if (keys) metaHealthCache = { value: null, expiresAt: 0 };
  moduleStatusCache = { value: null, expiresAt: 0 };
  if (phoneIndex) phoneIndexStatusCache = { value: null, expiresAt: 0 };
}
export async function getMetaHealth({ force = false } = {}) {
  if (!force && metaHealthCache.value && Date.now() < metaHealthCache.expiresAt) return metaHealthCache.value;
  const raw = await MetaAdmin.getMetaHealth({ secrets: WhatsAppSecrets.loadSecrets() });
  if (raw?.resolvedIds?.wabaId) WhatsAppSecrets.saveMetaMetadata({ wabaId: raw.resolvedIds.wabaId });
  const safe = MetaAdmin.redactHealth(raw);
  metaHealthCache = { value: safe, expiresAt: Date.now() + 60_000 };
  return safe;
}
export async function repairMetaSubscription({ author } = {}) {
  const result = await MetaAdmin.ensureWabaSubscription({ secrets: WhatsAppSecrets.loadSecrets() });
  if (result.resolvedMetadata) WhatsAppSecrets.saveMetaMetadata(result.resolvedMetadata);
  metaHealthCache = { value: null, expiresAt: 0 };
  invalidateModuleStatusCache();
  const health = await getMetaHealth({ force: true });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: result.ok ? 'Meta WABA subscription verified/repaired' : 'Meta WABA subscription repair failed', entityType: 'wa_provider', after: { ok: result.ok, repaired: result.repaired, alreadySubscribed: result.alreadySubscribed, error: result.error || null } });
  return { ok: result.ok, repaired: !!result.repaired, alreadySubscribed: !!result.alreadySubscribed, health, error: result.error || null };
}

export async function moduleStatus({ force = false } = {}) {
  if (!force && moduleStatusCache.value && Date.now() < moduleStatusCache.expiresAt) return moduleStatusCache.value;
  const settings = getSettings();
  const phoneIndexPromise = new Promise((resolve) => setImmediate(() => {
    if (!force && phoneIndexStatusCache.value && Date.now() < phoneIndexStatusCache.expiresAt) return resolve(phoneIndexStatusCache.value);
    // Nothing here may throw: an error in a later turn is caught by nobody and stops the server. No numbers yet = null, and it is asked again.
    try {
      const value = Identity.getPhoneIndexAudit();
      phoneIndexStatusCache = { value, expiresAt: Date.now() + 5 * 60_000 };
      return resolve(value);
    } catch (e) {
      if (e?.code !== 'BOOKS_LOADING') console.error('[whatsapp phone index]', e);
      return resolve(null);
    }
  }));
  const [ollamaUp, bridge, phoneIndex] = await Promise.all([
    Ollama.isLocalRunning().catch(() => false),
    Orchestrator.getWhatsAppBridgeStatus().catch(() => null),
    phoneIndexPromise,
  ]);
  const value = {
    provider: { ...Provider.status(settings), ...WhatsAppSecrets.safeStatus() },
    ollama: { available: ollamaUp, model: Ollama.localModel(), outside: Ollama.outsideServices() },
    settings,
    phoneIndex,
    bridge,
  };
  if (phoneIndex) moduleStatusCache = { value, expiresAt: Date.now() + 30_000 };
  return value;
}
export function rebuildPhoneIndex({ author } = {}) {
  const r = Identity.rebuildPhoneIndex();
  invalidateModuleStatusCache({ phoneIndex: true });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Phone index rebuilt', entityType: 'wa_phone_index', after: r });
  return r;
}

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
export async function rebuildPhoneIndexAfterSync({ author, company, fetchLatest } = {}) {
  let latest = null;
  try { latest = await fetchLatest(company); }
  catch (e) { return { ok: false, rebuilt: false, reason: `Could not read the last sync status from the bridge: ${String(e.message || e)}` }; }
  const verdict = syncPermitsRebuild(latest);
  if (!verdict.allowed) {
    Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Phone index rebuild SKIPPED after sync', entityType: 'wa_phone_index', after: { company: company || null, reason: verdict.reason } });
    return { ok: false, rebuilt: false, reason: verdict.reason };
  }
  const r = Identity.rebuildPhoneIndex();
  invalidateModuleStatusCache({ phoneIndex: true });
  Iam.audit({ userName: author, module: 'WhatsApp Connect', action: 'Phone index rebuilt after sync', entityType: 'wa_phone_index', after: { company: company || null, syncStatus: verdict.status, ...r } });
  return { ok: true, rebuilt: true, syncStatus: verdict.status, ...r };
}
export function getPhoneIndexAudit() { return Identity.getPhoneIndexAudit(); }

export async function retryFailedSends({ maxAttempts = 3, limit = 50 } = {}) {
  const settings = getSettings();
  const candidates = Store.listRetryableFailedSends({ maxAttempts, limit });
  let attempted = 0, sent = 0, permanentlyFailed = 0;
  for (const row of candidates) {
    attempted++;
    const send = await Provider.sendText({ to: row.phone_normalized, body: row.body, cfg: settings });
    const outcome = Store.recordRetryOutcome(row.id, { success: send.status !== 'failed', status: send.status, error: send.error, providerId: send.providerMessageId, maxAttempts });
    if (send.status !== 'failed') sent++; else if (outcome.terminal) permanentlyFailed++;
    Store.logSend({ conversationId: row.conversation_id, recipient: row.phone_normalized, messageType: 'text', status: send.status, error: send.error, providerMessageId: send.providerMessageId, author: 'send-retry-sweep', purpose: 'retry' });
  }
  return { attempted, sent, permanentlyFailed };
}

const SEND_RETRY_INTERVAL_MS = 10 * 60 * 1000;
let _sendRetryTimer = null;
export function startSendRetryWatcher() {
  if (_sendRetryTimer) return;
  const run = () => { retryFailedSends().catch((e) => console.error('[whatsapp send-retry]', e)); };
  run();
  _sendRetryTimer = setInterval(run, SEND_RETRY_INTERVAL_MS);
}
export function runStaffSilentFallback(opts = {}) { return StaffSilent.runStaffSilentTick({ settings: getSettings(), ...opts }); }
export function setAutoAnswerOff({ conversationId, off, author }) { return StaffSilent.setAutoAnswerOff({ conversationId, off, author }); }
export function listOwnerAlerts() { return { rows: LeadAlert.listOwnerAlerts(50) }; }
let _staffSilentTimer = null;
export function startStaffSilentWatcher() {
  if (_staffSilentTimer) return;
  const run = () => { runStaffSilentFallback().catch((e) => console.error('[whatsapp staff-silent]', e)); };
  _staffSilentTimer = setInterval(run, 60_000);
  _staffSilentTimer.unref?.();
  setTimeout(run, 30_000).unref?.();
}
export function stopStaffSilentWatcher() { if (_staffSilentTimer) { clearInterval(_staffSilentTimer); _staffSilentTimer = null; } }
export function stopSendRetryWatcher() { if (_sendRetryTimer) { clearInterval(_sendRetryTimer); _sendRetryTimer = null; } }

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

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }
