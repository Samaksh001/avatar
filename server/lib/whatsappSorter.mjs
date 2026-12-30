import * as Store from './whatsappStore.mjs';
import * as Core from './whatsappSorterCore.mjs';
import * as Customer from './whatsappCustomer.mjs';
import * as Identity from './whatsappIdentity.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Ollama from './ollamaAdapter.mjs';
import { underTest } from './testRun.mjs';

export const { FOLDERS, FOLDER_KEYS, isFolder } = Core;
export const MODEL_TIMEOUT_MS = 8000;

let _modelFn;
let _timeoutMs = MODEL_TIMEOUT_MS + 1000;
export function setModelForTests(fn, { timeoutMs } = {}) { _modelFn = fn; _timeoutMs = Number(timeoutMs) || MODEL_TIMEOUT_MS + 1000; }
function modelFn() {
  if (_modelFn !== undefined) return _modelFn;
  if (underTest()) return null;
  return (prompt) => Ollama.generateText(prompt, { timeoutMs: MODEL_TIMEOUT_MS });
}
async function askModel(prompt) {
  const fn = modelFn();
  if (!fn) return null;
  let timer;
  try {
    const raw = await Promise.race([
      Promise.resolve().then(() => fn(prompt)),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), _timeoutMs); }),
    ]);
    return Core.parseModelAnswer(raw);
  } catch { return null; } finally { clearTimeout(timer); }
}

let _staff = { at: 0, set: new Set() };
function staffPhones() {
  if (Date.now() - _staff.at < 5 * 60_000) return _staff.set;
  const set = new Set();
  try {
    for (const u of Iam.listUsers() || []) {
      if (u && u.active === 0) continue;
      const n = Identity.normalizePhone(u?.mobile).normalized;
      if (n) set.add(n);
    }
  } catch {  }
  _staff = { at: Date.now(), set };
  return set;
}
export function _resetStaffCacheForTests() { _staff = { at: 0, set: new Set() }; }

function shape(m) {
  return { id: m.id, direction: m.direction, body: m.body, messageType: m.message_type, intent: m.intent, at: m.created_at };
}
function inputsFor(conv, messageId) {
  const all = Store.listMessages(conv.id).map(shape);
  let idx = -1;
  if (messageId != null) idx = all.findIndex((m) => m.id === Number(messageId));
  if (idx < 0) for (let i = all.length - 1; i >= 0; i--) if (all[i].direction === 'inbound') { idx = i; break; }
  const current = idx >= 0 ? all[idx] : null;
  return {
    current,
    history: idx >= 0 ? all.slice(0, idx) : all,
    messages: all,
    linked: conv.identity_status === 'linked',
    isStaff: staffPhones().has(conv.phone_normalized),
  };
}

function maybeLead(conv, rules, isStaff) {
  if (rules.category !== 'lead' || !rules.lead || isStaff || conv.identity_status === 'linked') return null;
  const town = (() => {
    try { return Customer.placeFromText(rules.lead.whatAsked)?.town || null; } catch { return null; }
  })() || rules.lead.town;
  try {
    return Customer.upsertSorterLead({
      conversationId: conv.id, phone: conv.phone_normalized,
      name: conv.profile_name || '', town: town || '', text: rules.lead.whatAsked,
    });
  } catch { return null; }
}

export async function sortConversation(conversationId, { messageId = null, model = 'auto', modelEnabled = true } = {}) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return null;
  const inp = inputsFor(conv, messageId);
  const rules = Core.sortByRules({
    text: inp.current?.body || '', messageType: inp.current?.messageType || 'text',
    linked: inp.linked, isStaff: inp.isStaff, history: inp.history, now: Date.now(),
  });
  const stored = Store.getSort(conv.id);
  const decided = Core.decide({ stored, rules });
  const lead = maybeLead(conv, rules, inp.isStaff);
  let row = Store.saveSort(conv.id, {
    ...decided,
    sorted_message_id: inp.current?.id ?? null,
    model_category: stored?.model_category ?? null, model_reason: stored?.model_reason ?? null,
    ...(lead ? { lead_id: lead.id } : {}),
  });
  const wantModel = model !== 'off' && modelEnabled && decided.source !== 'person' && rules.confidence < Core.MODEL_CONSULT_BELOW && !!modelFn();
  if (wantModel) {
    const job = refineWithModel(conv.id, rules, inp, row.sorted_message_id);
    if (model === 'await') row = (await job) || Store.getSort(conv.id);
    else job.catch(() => {});
  }
  return row;
}

async function refineWithModel(conversationId, rules, inp, sortedMessageId) {
  const answer = await askModel(Core.buildModelPrompt({ messages: inp.messages, linked: inp.linked }));
  if (!answer) return null;
  const now = Store.getSort(conversationId);
  if (!now || now.source === 'person' || (now.sorted_message_id ?? null) !== (sortedMessageId ?? null)) return now;
  const decided = Core.decide({ stored: now, rules, model: answer });
  let leadId = {};
  if (decided.category === 'lead' && !inp.linked && !inp.isStaff && !now.lead_id) {
    const conv = Store.getConversation(conversationId);
    const l = maybeLead(conv, { ...rules, category: 'lead', lead: rules.lead || Core.leadFrom({ text: inp.current?.body, history: inp.history }) }, false);
    if (l) leadId = { lead_id: l.id };
  }
  return Store.saveSort(conversationId, { ...decided, model_at: new Date().toISOString(), ...leadId });
}

export async function sortOnInbound({ conversationId, messageId, settings = {} }) {
  try {
    return await sortConversation(conversationId, { messageId, model: 'auto', modelEnabled: settings.smartSortModel !== false });
  } catch (e) {
    try { console.warn('[whatsappSorter] sort failed:', e?.message || e); } catch {  }
    return null;
  }
}

const BOT_INTENT_FOLDER = { complaint: 'service', warranty: 'service', place_order: 'order', confirm_order: 'order', cart_order: 'order', outstanding: 'payment', statement: 'payment', bills: 'payment', dispatch: 'dispatch', order_status: 'dispatch', shortage: 'complaint', customer_lead: 'lead' };
export function noteBotOutcome({ conversationId, intent, confidence, toolData }) {
  try {
    const row = Store.getSort(conversationId);
    const patch = {};
    if (toolData?.complaintId && !row?.handoff_id) {
      Object.assign(patch, { handoff_kind: 'complaint', handoff_id: Number(toolData.complaintId), handoff_ref: toolData.complaintReference || null, handoff_by: 'bot', handoff_at: new Date().toISOString() });
    }
    const folder = BOT_INTENT_FOLDER[intent];
    if (folder && row && row.source === 'rule' && row.category !== folder && (row.confidence ?? 0) < 0.6 && (confidence ?? 0) >= 0.6) {
      Object.assign(patch, { category: folder, confidence: Math.min(0.85, Number(confidence) || 0.6), reason: `The bot read it as "${intent}"` });
    }
    if (Object.keys(patch).length) return Store.saveSort(conversationId, patch);
    return row;
  } catch { return null; }
}

export async function setFolderByPerson({ conversationId, category, author }) {
  const conv = Store.getConversation(conversationId);
  if (!conv) return { ok: false, error: 'conversation not found' };
  if (category == null || category === 'auto') {
    Store.saveSort(conversationId, { source: 'rule', set_by: author || null, set_at: new Date().toISOString() });
    const row = await sortConversation(conversationId, { model: 'off' });
    return { ok: true, sort: publicSort(row) };
  }
  if (!Core.isFolder(category)) return { ok: false, error: `Unknown folder "${category}"` };
  const f = FOLDERS.find((x) => x.key === category);
  const row = Store.saveSort(conversationId, {
    category, source: 'person', confidence: 1,
    reason: `Moved to ${f.label} by ${author || 'staff'}`,
    set_by: author || null, set_at: new Date().toISOString(),
  });
  if (category === 'lead' && conv.identity_status !== 'linked' && !row.lead_id) {
    const inp = inputsFor(conv, null);
    const l = maybeLead(conv, { category: 'lead', lead: Core.leadFrom({ text: inp.current?.body || '', history: inp.history }) }, inp.isStaff);
    if (l) Store.saveSort(conversationId, { lead_id: l.id });
  }
  return { ok: true, sort: publicSort(Store.getSort(conversationId)) };
}

export function recordHandoff({ conversationId, kind, id, reference, author }) {
  return Store.saveSort(conversationId, { handoff_kind: kind, handoff_id: Number(id), handoff_ref: reference || null, handoff_by: author || null, handoff_at: new Date().toISOString() });
}

export function publicSort(row) {
  if (!row) return null;
  return {
    category: row.category, confidence: row.confidence, reason: row.reason, source: row.source,
    ruleCategory: row.rule_category, ruleConfidence: row.rule_confidence, ruleReason: row.rule_reason,
    modelCategory: row.model_category, modelReason: row.model_reason,
    setBy: row.set_by, setAt: row.set_at,
    handoff: row.handoff_id ? { kind: row.handoff_kind, id: row.handoff_id, reference: row.handoff_ref, by: row.handoff_by, at: row.handoff_at } : null,
    leadId: row.lead_id || null,
  };
}
export function backfill({ limit = 300 } = {}) {
  const have = new Set(Store.listSorts().map((r) => r.conversation_id));
  let n = 0;
  for (const c of Store.listConversations()) {
    if (n >= limit) break;
    if (have.has(c.id)) continue;
    try {
      const conv = c;
      const inp = inputsFor(conv, null);
      const rules = Core.sortByRules({ text: inp.current?.body || '', messageType: inp.current?.messageType || 'text', linked: inp.linked, isStaff: inp.isStaff, history: inp.history, now: Date.now() });
      const lead = maybeLead(conv, rules, inp.isStaff);
      Store.saveSort(conv.id, { ...Core.decide({ stored: null, rules }), sorted_message_id: inp.current?.id ?? null, ...(lead ? { lead_id: lead.id } : {}) });
      n++;
    } catch {  }
  }
  return n;
}
export function sortMap() {
  const m = new Map();
  for (const r of Store.listSorts()) m.set(r.conversation_id, r);
  return m;
}
