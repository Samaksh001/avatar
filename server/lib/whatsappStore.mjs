import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';

const now = () => new Date().toISOString();
const DELIVERY_RANK = { queued: 0, accepted: 1, sent: 1, delivered: 2, read: 3, failed: 4 };

function canAdvanceDelivery(current, next) {
  const from = String(current || '').toLowerCase();
  const to = String(next || '').toLowerCase();
  if (!to || from === to || from === 'read' || from === 'failed') return false;
  if (to === 'failed') return true;
  return (DELIVERY_RANK[to] ?? 0) >= (DELIVERY_RANK[from] ?? 0);
}

function ensureColumn(d, table, column, definition) {
  const columns = d.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((row) => row.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

let _db = null;
function db() {
  if (!_db) _db = openMetaDb();
  ensureSchemaOnce(_db, ensureSchema);
  return _db;
}

export function ensureSchema(d) {
  d.exec(`
    -- Normalized retailer phone index, rebuilt after each Tally ledger sync
    -- from ledgers.mobile / ledgers.phone. The source for auto phone->retailer
    -- resolution. status: active (unique) | duplicate | invalid | blocked.
    CREATE TABLE IF NOT EXISTS wa_phone_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      company_name TEXT,
      retailer_ledger_id TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      phone_raw TEXT,
      phone_normalized TEXT NOT NULL,
      source_field TEXT,                 -- mobile | phone
      source_last_synced_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_pi_norm ON wa_phone_index(phone_normalized);
    CREATE INDEX IF NOT EXISTS idx_wa_pi_firm ON wa_phone_index(firm);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_pi_uniq ON wa_phone_index(firm, retailer_ledger_name, phone_normalized, source_field);

    -- Staff-approved (or auto, if org permits) phone -> one retailer per firm.
    -- Checked BEFORE the phone index during identity resolution. One active
    -- link per (phone, firm); a phone may map to different retailers across
    -- firms only after separate staff review.
    CREATE TABLE IF NOT EXISTS wa_retailer_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone_normalized TEXT NOT NULL,
      firm TEXT NOT NULL,
      retailer_ledger_id TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',   -- active | pending | blocked
      source TEXT,                             -- approved_link | unique_tally_mobile_match
      approved_by TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_link_uniq ON wa_retailer_links(phone_normalized, firm);
    CREATE INDEX IF NOT EXISTS idx_wa_link_norm ON wa_retailer_links(phone_normalized);

    -- One row per WhatsApp contact conversation. firm/retailer are the
    -- SERVER-RESOLVED authorized scope (null while unknown/ambiguous).
    CREATE TABLE IF NOT EXISTS wa_conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone_normalized TEXT NOT NULL,
      phone_raw TEXT,
      profile_name TEXT,
      firm TEXT,
      retailer_ledger_id TEXT,
      retailer_ledger_name TEXT,
      mode TEXT NOT NULL DEFAULT 'bot',           -- bot | human
      assigned_staff TEXT,
      status TEXT NOT NULL DEFAULT 'open',         -- open | pending_human | unknown | resolved | blocked
      identity_status TEXT DEFAULT 'unknown',      -- linked | multiple_matches | unknown | blocked
      unread_count INTEGER NOT NULL DEFAULT 0,
      last_message TEXT,
      last_direction TEXT,
      last_intent TEXT,
      last_confidence REAL,
      last_message_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_conv_phone ON wa_conversations(phone_normalized);
    CREATE INDEX IF NOT EXISTS idx_wa_conv_status ON wa_conversations(status);

    CREATE TABLE IF NOT EXISTS wa_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES wa_conversations(id) ON DELETE CASCADE,
      direction TEXT NOT NULL,                     -- inbound | outbound
      body TEXT,
      message_type TEXT DEFAULT 'text',            -- text | template | image | order | system
      intent TEXT,
      confidence REAL,
      entities_json TEXT,
      model_used TEXT,
      tool_called TEXT,
      tool_success INTEGER,
      status TEXT DEFAULT 'received',              -- received | queued | sent | delivered | failed | permanent_failure | simulated
      error TEXT,
      author TEXT,                                 -- retailer | bot | <staff name>
      wa_message_id TEXT,
      in_reply_to INTEGER,                         -- inbound wa_messages.id this outbound message answers
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_msg_conv ON wa_messages(conversation_id, id);
    -- Meta retries a webhook delivery whenever it does not get a prompt 200,
    -- so the same inbound message arrives more than once as a matter of
    -- routine. ingestInbound() already refuses a provider id it has seen, but
    -- that check was a full scan of every message ever exchanged, run on
    -- every single inbound message.
    --
    -- UNIQUE, not just indexed: the check was a SELECT followed by an INSERT,
    -- which two deliveries arriving together can both pass. With the
    -- constraint in place a second row for one provider id cannot exist at
    -- all, whatever the timing. Verified clean on the live database first
    -- (154 messages carrying a provider id, zero duplicated) so the index
    -- builds rather than failing on existing data.
    --
    -- Partial, because an outbound message that never reached the provider
    -- has no id, and any number of those may legitimately be NULL.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_msg_provider ON wa_messages(wa_message_id)
      WHERE wa_message_id IS NOT NULL AND wa_message_id <> '';

    -- Every inbound message the bot classifies logs one intent row (review
    -- queue for low-confidence detections).
    CREATE TABLE IF NOT EXISTS wa_intent_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER,
      message_id INTEGER,
      message_text TEXT,
      detected_intent TEXT,
      confidence REAL,
      entities_json TEXT,
      model_used TEXT,
      tool_called TEXT,
      success INTEGER,
      low_confidence INTEGER DEFAULT 0,
      reviewed INTEGER DEFAULT 0,
      reviewed_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_intent_low ON wa_intent_log(low_confidence, reviewed);

    -- Order drafts parsed from a retailer's WhatsApp message. ALWAYS scoped to
    -- the authorized retailer of the conversation (never a name typed in text).
    CREATE TABLE IF NOT EXISTS wa_order_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER,
      firm TEXT NOT NULL,
      retailer_ledger_id TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      source_text TEXT,
      parsed_json TEXT,
      matched_json TEXT,
      confidence TEXT,
      status TEXT NOT NULL DEFAULT 'pending',       -- pending | approved | rejected | needs_correction | sent
      linked_order_id INTEGER,
      created_by TEXT,
      reviewed_by TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_draft_status ON wa_order_drafts(status);

    CREATE TABLE IF NOT EXISTS wa_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'utility',              -- marketing | utility | authentication
      language TEXT DEFAULT 'en',
      body TEXT,
      variables_json TEXT,
      status TEXT DEFAULT 'draft',                  -- approved | draft | pending | rejected
      provider_template_id TEXT,
      rejection_reason TEXT,
      provider_components_json TEXT,
      provider_updated_at TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_send_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER,
      recipient TEXT,
      message_type TEXT,
      template_name TEXT,
      status TEXT,                                  -- sent | failed | simulated | queued
      error TEXT,
      provider_message_id TEXT,
      author TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_sendlog_created ON wa_send_log(id);

    -- Simple key/value settings blob for the module.
    CREATE TABLE IF NOT EXISTS wa_settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS wa_handovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      reason TEXT,
      priority TEXT DEFAULT 'Normal',              -- Low | Normal | High | Urgent
      assigned_staff TEXT,
      status TEXT NOT NULL DEFAULT 'pending',       -- pending | resolved
      created_by TEXT,
      resolved_by TEXT,
      resolved_at TEXT,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_handover_status ON wa_handovers(status);

    CREATE TABLE IF NOT EXISTS wa_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      firm TEXT NOT NULL,
      retailer_ledger_id TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      kind TEXT NOT NULL,
      period_from TEXT,
      period_to TEXT,
      filename TEXT NOT NULL,
      file_path TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'generated',
      error TEXT,
      provider_message_id TEXT,
      author TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_documents_conv ON wa_documents(conversation_id, id DESC);

    CREATE TABLE IF NOT EXISTS wa_payment_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      firm TEXT NOT NULL,
      retailer_ledger_id TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      outstanding REAL NOT NULL DEFAULT 0,
      overdue REAL NOT NULL DEFAULT 0,
      as_of TEXT NOT NULL,
      template_name TEXT,
      message_body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'previewed',
      error TEXT,
      provider_message_id TEXT,
      idempotency_key TEXT,
      author TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_reminders_conv ON wa_payment_reminders(conversation_id, id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_reminders_idem
      ON wa_payment_reminders(idempotency_key) WHERE idempotency_key IS NOT NULL;
  `);
  ensureColumn(d, 'wa_templates', 'rejection_reason', 'TEXT');
  ensureColumn(d, 'wa_templates', 'provider_components_json', 'TEXT');
  ensureColumn(d, 'wa_templates', 'provider_updated_at', 'TEXT');
  d.exec("CREATE INDEX IF NOT EXISTS idx_wa_templates_provider ON wa_templates(provider_template_id)");
  ensureColumn(d, 'wa_order_drafts', 'confirmed_by', 'TEXT');
  ensureColumn(d, 'wa_order_drafts', 'confirmed_at', 'TEXT');
  ensureColumn(d, 'wa_order_drafts', 'cancelled_at', 'TEXT');
  ensureColumn(d, 'wa_order_drafts', 'submitted_at', 'TEXT');
  ensureColumn(d, 'wa_send_log', 'purpose', 'TEXT');
  ensureColumn(d, 'wa_send_log', 'context_json', 'TEXT');
  ensureColumn(d, 'wa_send_log', 'idempotency_key', 'TEXT');
  d.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_sendlog_idem
    ON wa_send_log(idempotency_key) WHERE idempotency_key IS NOT NULL`);
  ensureColumn(d, 'wa_messages', 'in_reply_to', 'INTEGER');
  ensureColumn(d, 'wa_messages', 'retry_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(d, 'wa_order_drafts', 'source_message_id', 'INTEGER');
  ensureColumn(d, 'wa_order_drafts', 'canonical_draft_id', 'INTEGER');

  d.exec(`
    CREATE TABLE IF NOT EXISTS wa_conversation_sort (
      conversation_id INTEGER PRIMARY KEY,
      category TEXT NOT NULL,
      confidence REAL,
      reason TEXT,
      source TEXT NOT NULL DEFAULT 'rule',
      rule_category TEXT,
      rule_confidence REAL,
      rule_reason TEXT,
      model_category TEXT,
      model_reason TEXT,
      model_at TEXT,
      set_by TEXT,
      set_at TEXT,
      sorted_message_id INTEGER,
      handoff_kind TEXT,
      handoff_id INTEGER,
      handoff_ref TEXT,
      handoff_by TEXT,
      handoff_at TEXT,
      lead_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_sort_category ON wa_conversation_sort(category);
  `);
}

const SORT_COLUMNS = ['category', 'confidence', 'reason', 'source', 'rule_category', 'rule_confidence', 'rule_reason',
  'model_category', 'model_reason', 'model_at', 'set_by', 'set_at', 'sorted_message_id',
  'handoff_kind', 'handoff_id', 'handoff_ref', 'handoff_by', 'handoff_at', 'lead_id'];
export function getSort(conversationId) {
  return db().prepare('SELECT * FROM wa_conversation_sort WHERE conversation_id=?').get(conversationId) || null;
}
export function listSorts() {
  return db().prepare('SELECT * FROM wa_conversation_sort').all();
}
export function saveSort(conversationId, fields = {}) {
  const d = db(); const ts = now();
  const cols = SORT_COLUMNS.filter((c) => fields[c] !== undefined);
  const existing = getSort(conversationId);
  if (!existing) {
    const row = { category: 'other', source: 'rule', ...fields };
    const insertCols = SORT_COLUMNS.filter((c) => row[c] !== undefined);
    d.prepare(`INSERT INTO wa_conversation_sort (conversation_id, ${insertCols.join(', ')}, created_at, updated_at)
      VALUES (?, ${insertCols.map(() => '?').join(', ')}, ?, ?)`).run(conversationId, ...insertCols.map((c) => row[c]), ts, ts);
  } else if (cols.length) {
    d.prepare(`UPDATE wa_conversation_sort SET ${cols.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE conversation_id=?`)
      .run(...cols.map((c) => fields[c]), ts, conversationId);
  }
  return getSort(conversationId);
}

export function replacePhoneIndex(rows) {
  const d = db();
  const tx = d.transaction((list) => {
    d.prepare('DELETE FROM wa_phone_index').run();
    const ins = d.prepare(`INSERT OR IGNORE INTO wa_phone_index
      (firm, company_name, retailer_ledger_id, retailer_ledger_name, phone_raw, phone_normalized, source_field, source_last_synced_at, status, created_at, updated_at)
      VALUES (@firm,@company_name,@retailer_ledger_id,@retailer_ledger_name,@phone_raw,@phone_normalized,@source_field,@source_last_synced_at,@status,@ts,@ts)`);
    const ts = now();
    for (const r of list) ins.run({ ...r, ts });
  });
  tx(rows);
  return { ok: true, count: rows.length };
}
export function phoneIndexMatches(phoneNormalized) {
  return db().prepare("SELECT * FROM wa_phone_index WHERE phone_normalized = ? AND status IN ('active','duplicate')").all(phoneNormalized);
}
export function phoneIndexForRetailer(retailerLedgerId) {
  return db().prepare("SELECT * FROM wa_phone_index WHERE retailer_ledger_id = ? AND status IN ('active','duplicate') ORDER BY source_field").all(retailerLedgerId);
}
export function activeLinksForRetailer(retailerLedgerId) {
  return db().prepare("SELECT * FROM wa_retailer_links WHERE retailer_ledger_id = ? AND status = 'active'").all(retailerLedgerId);
}
export function phoneIndexStats() {
  const d = db();
  const one = (sql, ...a) => d.prepare(sql).get(...a)?.n ?? 0;
  return {
    indexedRows: one('SELECT COUNT(*) n FROM wa_phone_index'),
    uniqueNormalized: one("SELECT COUNT(*) n FROM (SELECT phone_normalized FROM wa_phone_index WHERE status='active' GROUP BY phone_normalized HAVING COUNT(*)=1)"),
    duplicateNormalized: one("SELECT COUNT(*) n FROM (SELECT phone_normalized FROM wa_phone_index GROUP BY phone_normalized HAVING COUNT(*)>1)"),
    invalid: one("SELECT COUNT(*) n FROM wa_phone_index WHERE status='invalid'"),
  };
}

export function getActiveLink(phoneNormalized, firm) {
  if (firm) return db().prepare("SELECT * FROM wa_retailer_links WHERE phone_normalized=? AND firm=? AND status='active'").get(phoneNormalized, firm) || null;
  return db().prepare("SELECT * FROM wa_retailer_links WHERE phone_normalized=? AND status='active'").all(phoneNormalized);
}
export function getBlock(phoneNormalized) {
  return db().prepare("SELECT * FROM wa_retailer_links WHERE phone_normalized=? AND status='blocked' LIMIT 1").get(phoneNormalized) || null;
}
export function upsertLink({ phoneNormalized, firm, retailerLedgerId, retailerLedgerName, status = 'active', source = 'approved_link', approvedBy, note }) {
  const d = db(); const ts = now();
  const existing = d.prepare('SELECT id FROM wa_retailer_links WHERE phone_normalized=? AND firm=?').get(phoneNormalized, firm);
  if (existing) {
    d.prepare('UPDATE wa_retailer_links SET retailer_ledger_id=?, retailer_ledger_name=?, status=?, source=?, approved_by=?, note=?, updated_at=? WHERE id=?')
      .run(retailerLedgerId, retailerLedgerName, status, source, approvedBy || null, note || null, ts, existing.id);
    return { ok: true, id: existing.id };
  }
  const r = d.prepare(`INSERT INTO wa_retailer_links (phone_normalized, firm, retailer_ledger_id, retailer_ledger_name, status, source, approved_by, note, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(phoneNormalized, firm, retailerLedgerId, retailerLedgerName, status, source, approvedBy || null, note || null, ts, ts);
  return { ok: true, id: r.lastInsertRowid };
}
export function blockPhone(phoneNormalized, by) {
  const d = db(); const ts = now();
  d.prepare("UPDATE wa_conversations SET status='blocked', identity_status='blocked', updated_at=? WHERE phone_normalized=?").run(ts, phoneNormalized);
  const existing = d.prepare('SELECT id FROM wa_retailer_links WHERE phone_normalized=? LIMIT 1').get(phoneNormalized);
  if (existing) { d.prepare("UPDATE wa_retailer_links SET status='blocked', approved_by=?, updated_at=? WHERE id=?").run(by || null, ts, existing.id); return { ok: true }; }
  d.prepare(`INSERT INTO wa_retailer_links (phone_normalized, firm, retailer_ledger_id, retailer_ledger_name, status, source, approved_by, created_at, updated_at)
    VALUES (?,?,?,?,'blocked','block',?,?,?)`).run(phoneNormalized, '', '', '', by || null, ts, ts);
  return { ok: true };
}

export function getConversation(id) { return db().prepare('SELECT * FROM wa_conversations WHERE id=?').get(id) || null; }
export function getConversationByPhone(phoneNormalized) { return db().prepare('SELECT * FROM wa_conversations WHERE phone_normalized=?').get(phoneNormalized) || null; }
export function upsertConversation({ phoneNormalized, phoneRaw, profileName }) {
  const d = db(); const ts = now();
  const ex = d.prepare('SELECT * FROM wa_conversations WHERE phone_normalized=?').get(phoneNormalized);
  if (ex) {
    if (profileName && profileName !== ex.profile_name) d.prepare('UPDATE wa_conversations SET profile_name=?, updated_at=? WHERE id=?').run(profileName, ts, ex.id);
    return getConversation(ex.id);
  }
  const r = d.prepare(`INSERT INTO wa_conversations (phone_normalized, phone_raw, profile_name, mode, status, identity_status, unread_count, created_at, updated_at)
    VALUES (?,?,?,'bot','open','unknown',0,?,?)`).run(phoneNormalized, phoneRaw || null, profileName || null, ts, ts);
  return getConversation(r.lastInsertRowid);
}
export function applyIdentityToConversation(convId, identity) {
  const d = db();
  d.prepare('UPDATE wa_conversations SET firm=?, retailer_ledger_id=?, retailer_ledger_name=?, identity_status=?, status=CASE WHEN status=\'unknown\' AND ?=\'linked\' THEN \'open\' ELSE status END, updated_at=? WHERE id=?')
    .run(identity.authorizedFirm || null, identity.authorizedRetailerLedgerId || null, identity.authorizedRetailerName || null, identity.status, identity.status, now(), convId);
}
export function patchConversation(id, patch) {
  const cols = { mode: 'mode', assignedStaff: 'assigned_staff', status: 'status', unreadCount: 'unread_count' };
  const sets = [], vals = [];
  for (const [k, col] of Object.entries(cols)) if (patch[k] !== undefined) { sets.push(`${col}=?`); vals.push(patch[k]); }
  if (!sets.length) return { ok: true };
  vals.push(now(), id);
  db().prepare(`UPDATE wa_conversations SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...vals);
  return { ok: true };
}
export function bumpConversationOnMessage(convId, { direction, body, intent, confidence }) {
  const d = db(); const ts = now();
  const conv = getConversation(convId);
  const unread = direction === 'inbound' ? (conv?.unread_count || 0) + 1 : (conv?.unread_count || 0);
  d.prepare('UPDATE wa_conversations SET last_message=?, last_direction=?, last_intent=COALESCE(?,last_intent), last_confidence=COALESCE(?,last_confidence), last_message_at=?, unread_count=?, updated_at=? WHERE id=?')
    .run((body || '').slice(0, 500), direction, intent ?? null, confidence ?? null, ts, unread, ts, convId);
}
export function markRead(convId) { db().prepare('UPDATE wa_conversations SET unread_count=0, updated_at=? WHERE id=?').run(now(), convId); }
export function listConversations({ filter, search } = {}) {
  const d = db();
  let rows = d.prepare('SELECT * FROM wa_conversations ORDER BY (last_message_at IS NULL), last_message_at DESC, id DESC').all();
  if (filter === 'open') rows = rows.filter((r) => r.status === 'open');
  else if (filter === 'pending_human') rows = rows.filter((r) => r.status === 'pending_human');
  else if (filter === 'unknown') rows = rows.filter((r) => r.identity_status === 'unknown' || r.identity_status === 'multiple_matches');
  else if (filter === 'low_confidence') rows = rows.filter((r) => r.last_confidence != null && r.last_confidence < 0.5);
  else if (filter === 'resolved') rows = rows.filter((r) => r.status === 'resolved');
  else if (filter === 'today') { const t = now().slice(0, 10); rows = rows.filter((r) => (r.last_message_at || '').slice(0, 10) === t); }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    rows = rows.filter((r) => [r.retailer_ledger_name, r.profile_name, r.phone_normalized, r.phone_raw, r.last_message].some((v) => (v || '').toLowerCase().includes(q)));
  }
  return rows;
}

export function addMessage(m) {
  const d = db();
  const r = d.prepare(`INSERT INTO wa_messages (conversation_id, direction, body, message_type, intent, confidence, entities_json, model_used, tool_called, tool_success, status, error, author, wa_message_id, in_reply_to, created_at)
    VALUES (@conversation_id,@direction,@body,@message_type,@intent,@confidence,@entities_json,@model_used,@tool_called,@tool_success,@status,@error,@author,@wa_message_id,@in_reply_to,@created_at)
    ON CONFLICT(wa_message_id) WHERE wa_message_id IS NOT NULL AND wa_message_id <> '' DO NOTHING`).run({
    conversation_id: m.conversationId, direction: m.direction, body: m.body ?? null, message_type: m.messageType || 'text',
    intent: m.intent ?? null, confidence: m.confidence ?? null, entities_json: m.entities ? JSON.stringify(m.entities) : null,
    model_used: m.modelUsed ?? null, tool_called: m.toolCalled ?? null, tool_success: m.toolSuccess == null ? null : (m.toolSuccess ? 1 : 0),
    status: m.status || (m.direction === 'inbound' ? 'received' : 'queued'), error: m.error ?? null, author: m.author ?? null,
    wa_message_id: m.waMessageId ?? null, in_reply_to: m.inReplyTo ?? null, created_at: now(),
  });
  if (r.changes === 0 && m.waMessageId) {
    const existing = d.prepare(`SELECT id FROM wa_messages
      WHERE wa_message_id = ? AND wa_message_id IS NOT NULL AND wa_message_id <> ''`).get(String(m.waMessageId));
    if (existing) return existing.id;
  }
  return r.lastInsertRowid;
}
export function getMessage(id) { return db().prepare('SELECT * FROM wa_messages WHERE id=?').get(id) || null; }
export function getReplyToMessage(inboundMessageId) {
  return db().prepare('SELECT * FROM wa_messages WHERE in_reply_to=? ORDER BY id ASC LIMIT 1').get(inboundMessageId) || null;
}
export function getIntentLogForMessage(messageId) {
  return db().prepare('SELECT * FROM wa_intent_log WHERE message_id=? ORDER BY id DESC LIMIT 1').get(messageId) || null;
}
export function getOrderDraftBySourceMessage(messageId) {
  return db().prepare('SELECT * FROM wa_order_drafts WHERE source_message_id=? ORDER BY id DESC LIMIT 1').get(messageId) || null;
}

export function listRetryableFailedSends({ maxAttempts = 3, limit = 50 } = {}) {
  return db().prepare(`SELECT m.*, c.phone_normalized FROM wa_messages m
    JOIN wa_conversations c ON c.id = m.conversation_id
    WHERE m.direction='outbound' AND m.status='failed' AND m.message_type='text' AND m.retry_count < ?
    ORDER BY m.id ASC LIMIT ?`).all(maxAttempts, limit);
}
export function recordRetryOutcome(id, { success, status, error, providerId, maxAttempts = 3 }) {
  const d = db();
  if (success) {
    d.prepare('UPDATE wa_messages SET status=?, error=NULL, wa_message_id=COALESCE(?,wa_message_id), retry_count=retry_count+1 WHERE id=?').run(status || 'sent', providerId || null, id);
    return { ok: true };
  }
  const row = d.prepare('SELECT retry_count FROM wa_messages WHERE id=?').get(id);
  const nextCount = (row?.retry_count || 0) + 1;
  const terminal = nextCount >= maxAttempts;
  d.prepare('UPDATE wa_messages SET status=?, error=?, retry_count=? WHERE id=?').run(terminal ? 'permanent_failure' : 'failed', error || null, nextCount, id);
  return { ok: true, terminal };
}
export function getMessageByProviderId(waMessageId) {
  if (!waMessageId) return null;
  return db().prepare(`SELECT * FROM wa_messages
    WHERE wa_message_id = ? AND wa_message_id IS NOT NULL AND wa_message_id <> ''
    ORDER BY id ASC LIMIT 1`).get(String(waMessageId)) || null;
}
export function listMessages(convId) { return db().prepare('SELECT * FROM wa_messages WHERE conversation_id=? ORDER BY id ASC').all(convId); }
export function updateMessageStatus(id, status, error, providerId) {
  db().prepare('UPDATE wa_messages SET status=?, error=?, wa_message_id=COALESCE(?,wa_message_id) WHERE id=?').run(status, error || null, providerId || null, id);
}
export function applyProviderDeliveryStatus({ providerMessageId, status, error }) {
  const providerId = String(providerMessageId || '').trim();
  const nextStatus = String(status || '').toLowerCase();
  if (!providerId || !nextStatus) return { matched: false, messageUpdated: false, sendLogUpdated: false };
  const d = db();
  const apply = d.transaction(() => {
    const message = d.prepare('SELECT id, status FROM wa_messages WHERE wa_message_id=? ORDER BY id DESC LIMIT 1').get(providerId);
    const sendLog = d.prepare('SELECT id, status FROM wa_send_log WHERE provider_message_id=? ORDER BY id DESC LIMIT 1').get(providerId);
    let messageUpdated = false;
    let sendLogUpdated = false;
    if (message && canAdvanceDelivery(message.status, nextStatus)) {
      d.prepare('UPDATE wa_messages SET status=?, error=? WHERE id=?').run(nextStatus, error || null, message.id);
      messageUpdated = true;
    }
    if (sendLog && canAdvanceDelivery(sendLog.status, nextStatus)) {
      d.prepare('UPDATE wa_send_log SET status=?, error=? WHERE id=?').run(nextStatus, error || null, sendLog.id);
      sendLogUpdated = true;
    }
    return { matched: !!message || !!sendLog, messageUpdated, sendLogUpdated };
  });
  return apply();
}

export function logIntent(row) {
  db().prepare(`INSERT INTO wa_intent_log (conversation_id, message_id, message_text, detected_intent, confidence, entities_json, model_used, tool_called, success, low_confidence, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(row.conversationId ?? null, row.messageId ?? null, row.messageText ?? null, row.detectedIntent ?? null,
    row.confidence ?? null, row.entities ? JSON.stringify(row.entities) : null, row.modelUsed ?? null, row.toolCalled ?? null,
    row.success == null ? null : (row.success ? 1 : 0), row.lowConfidence ? 1 : 0, now());
}
export function listIntents({ lowOnly } = {}) {
  const sql = lowOnly ? 'SELECT * FROM wa_intent_log WHERE low_confidence=1 ORDER BY id DESC LIMIT 500' : 'SELECT * FROM wa_intent_log ORDER BY id DESC LIMIT 500';
  return db().prepare(sql).all();
}
export function reviewIntent(id, by) { db().prepare('UPDATE wa_intent_log SET reviewed=1, reviewed_by=? WHERE id=?').run(by || null, id); return { ok: true }; }

export function addOrderDraft(dft) {
  const ts = now();
  const r = db().prepare(`INSERT INTO wa_order_drafts (conversation_id, firm, retailer_ledger_id, retailer_ledger_name, source_text, parsed_json, matched_json, confidence, status, created_by, source_message_id, canonical_draft_id, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?, 'pending', ?, ?, ?, ?, ?)`).run(dft.conversationId ?? null, dft.firm, dft.retailerLedgerId, dft.retailerLedgerName,
    dft.sourceText ?? null, dft.parsed ? JSON.stringify(dft.parsed) : null, dft.matched ? JSON.stringify(dft.matched) : null,
    dft.confidence ?? null, dft.createdBy ?? 'bot', dft.sourceMessageId ?? null, dft.canonicalDraftId ?? null, ts, ts);
  return r.lastInsertRowid;
}
export function listOrderDrafts({ status, search, limit, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (status) { where.push('status=?'); params.push(status); }
  const term = String(search || '').trim();
  if (term) { where.push('(retailer_ledger_name LIKE ? OR source_text LIKE ?)'); params.push(`%${term}%`, `%${term}%`); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db().prepare(`SELECT COUNT(*) AS n FROM wa_order_drafts ${clause}`).get(...params).n;
  const asked = Number(limit);
  const size = Number.isFinite(asked) && asked > 0 ? Math.min(Math.floor(asked), 200) : null;
  const start = Number.isFinite(Number(offset)) && Number(offset) > 0 ? Math.floor(Number(offset)) : 0;
  const rows = size === null
    ? db().prepare(`SELECT * FROM wa_order_drafts ${clause} ORDER BY id DESC`).all(...params)
    : db().prepare(`SELECT * FROM wa_order_drafts ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, size, start);
  return { rows, total, offset: start };
}
export function getOrderDraft(id) { return db().prepare('SELECT * FROM wa_order_drafts WHERE id=?').get(id) || null; }
export function latestDraftForConversation({ conversationId, firm, retailerLedgerId }) {
  return db().prepare(`SELECT * FROM wa_order_drafts
    WHERE conversation_id=? AND firm=? AND retailer_ledger_id=?
    ORDER BY id DESC LIMIT 1`).get(conversationId, firm, retailerLedgerId) || null;
}
export function latestActionableOrderDraft({ conversationId, firm, retailerLedgerId }) {
  return db().prepare(`SELECT * FROM wa_order_drafts
    WHERE conversation_id=? AND firm=? AND retailer_ledger_id=? AND status IN ('pending','confirmed','approved')
    ORDER BY id DESC LIMIT 1`).get(conversationId, firm, retailerLedgerId) || null;
}
export function patchOrderDraft(id, patch) {
  const cols = { status: 'status', linkedOrderId: 'linked_order_id', reviewedBy: 'reviewed_by', note: 'note',
    confirmedBy: 'confirmed_by', confirmedAt: 'confirmed_at', cancelledAt: 'cancelled_at',
    submittedAt: 'submitted_at', confidence: 'confidence' };
  const sets = [], vals = [];
  for (const [k, col] of Object.entries(cols)) if (patch[k] !== undefined) { sets.push(`${col}=?`); vals.push(patch[k]); }
  if (patch.parsed !== undefined) { sets.push('parsed_json=?'); vals.push(JSON.stringify(patch.parsed)); }
  if (patch.matched !== undefined) { sets.push('matched_json=?'); vals.push(JSON.stringify(patch.matched)); }
  if (!sets.length) return { ok: true };
  vals.push(now(), id);
  db().prepare(`UPDATE wa_order_drafts SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...vals);
  return { ok: true };
}

export function addDocument(doc) {
  const r = db().prepare(`INSERT INTO wa_documents
    (conversation_id, firm, retailer_ledger_id, retailer_ledger_name, kind, period_from, period_to,
     filename, file_path, status, error, provider_message_id, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      doc.conversationId, doc.firm, doc.retailerLedgerId, doc.retailerLedgerName, doc.kind,
      doc.periodFrom ?? null, doc.periodTo ?? null, doc.filename, doc.filePath,
      doc.status || 'generated', doc.error ?? null, doc.providerMessageId ?? null,
      doc.author ?? null, now());
  return Number(r.lastInsertRowid);
}
export function getDocument(id) {
  return db().prepare('SELECT * FROM wa_documents WHERE id=?').get(id) || null;
}
export function listDocuments({ conversationId, limit = 100 } = {}) {
  if (conversationId) return db().prepare('SELECT * FROM wa_documents WHERE conversation_id=? ORDER BY id DESC LIMIT ?').all(conversationId, limit);
  return db().prepare('SELECT * FROM wa_documents ORDER BY id DESC LIMIT ?').all(limit);
}
export function patchDocument(id, patch) {
  const cols = { status: 'status', error: 'error', providerMessageId: 'provider_message_id' };
  const sets = [], vals = [];
  for (const [key, column] of Object.entries(cols)) {
    if (patch[key] !== undefined) { sets.push(`${column}=?`); vals.push(patch[key]); }
  }
  if (!sets.length) return { ok: true };
  vals.push(id);
  db().prepare(`UPDATE wa_documents SET ${sets.join(', ')} WHERE id=?`).run(...vals);
  return { ok: true };
}

export function addPaymentReminder(reminder) {
  const r = db().prepare(`INSERT OR IGNORE INTO wa_payment_reminders
    (conversation_id, firm, retailer_ledger_id, retailer_ledger_name, outstanding, overdue, as_of,
     template_name, message_body, status, error, provider_message_id, idempotency_key, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      reminder.conversationId, reminder.firm, reminder.retailerLedgerId, reminder.retailerLedgerName,
      reminder.outstanding || 0, reminder.overdue || 0, reminder.asOf, reminder.templateName ?? null,
      reminder.messageBody, reminder.status || 'previewed', reminder.error ?? null,
      reminder.providerMessageId ?? null, reminder.idempotencyKey ?? null, reminder.author ?? null, now());
  if (r.changes) return Number(r.lastInsertRowid);
  return db().prepare('SELECT id FROM wa_payment_reminders WHERE idempotency_key=?').get(reminder.idempotencyKey)?.id || null;
}
export function patchPaymentReminder(id, patch) {
  const cols = { status: 'status', error: 'error', providerMessageId: 'provider_message_id' };
  const sets = [], vals = [];
  for (const [key, column] of Object.entries(cols)) {
    if (patch[key] !== undefined) { sets.push(`${column}=?`); vals.push(patch[key]); }
  }
  if (!sets.length) return { ok: true };
  vals.push(id);
  db().prepare(`UPDATE wa_payment_reminders SET ${sets.join(', ')} WHERE id=?`).run(...vals);
  return { ok: true };
}
export function getPaymentReminderByKey(key) {
  return db().prepare('SELECT * FROM wa_payment_reminders WHERE idempotency_key=?').get(key) || null;
}
export function listPaymentReminders({ limit = 200 } = {}) {
  return db().prepare('SELECT * FROM wa_payment_reminders ORDER BY id DESC LIMIT ?').all(limit);
}

export function listTemplates() {
  return db().prepare(`SELECT * FROM wa_templates
    ORDER BY CASE status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END,
      name COLLATE NOCASE, language COLLATE NOCASE, id DESC`).all();
}
export function getTemplateByName(name, language) {
  if (!name) return null;
  if (language) return db().prepare(`SELECT * FROM wa_templates WHERE name=? AND language=?
    ORDER BY CASE status WHEN 'approved' THEN 0 ELSE 1 END, id DESC LIMIT 1`).get(name, language) || null;
  return db().prepare(`SELECT * FROM wa_templates WHERE name=?
    ORDER BY CASE status WHEN 'approved' THEN 0 ELSE 1 END, id DESC LIMIT 1`).get(name) || null;
}
export function addTemplate(t) {
  const ts = now();
  const r = db().prepare(`INSERT INTO wa_templates (name, category, language, body, variables_json, status, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(t.name, t.category || 'utility', t.language || 'en', t.body || '', t.variables ? JSON.stringify(t.variables) : null, t.status || 'draft', t.createdBy || null, ts, ts);
  return r.lastInsertRowid;
}
export function upsertProviderTemplates(rows = []) {
  const d = db();
  const find = d.prepare('SELECT id FROM wa_templates WHERE provider_template_id=? LIMIT 1');
  const insert = d.prepare(`INSERT INTO wa_templates
    (name, category, language, body, variables_json, status, provider_template_id, rejection_reason, provider_components_json, provider_updated_at, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const update = d.prepare(`UPDATE wa_templates SET name=?, category=?, language=?, body=?, variables_json=?, status=?,
    rejection_reason=?, provider_components_json=?, provider_updated_at=?, updated_at=? WHERE id=?`);
  const markRemoved = d.prepare(`UPDATE wa_templates SET status='deleted', rejection_reason='No longer returned by Meta',
    provider_updated_at=?, updated_at=? WHERE id=?`);
  let inserted = 0;
  let updated = 0;
  let removed = 0;
  const ts = now();
  const validRows = rows.filter((row) => row?.providerTemplateId && row?.name);
  const seenProviderIds = new Set(validRows.map((row) => String(row.providerTemplateId)));
  const tx = d.transaction((templates) => {
    for (const row of templates) {
      const componentsJson = JSON.stringify(Array.isArray(row.variables) ? row.variables : []);
      const existing = find.get(String(row.providerTemplateId));
      if (existing) {
        update.run(row.name, row.category || 'utility', row.language || 'en', row.body || '', componentsJson,
          row.status || 'pending', row.rejectionReason || null, componentsJson, ts, ts, existing.id);
        updated += 1;
      } else {
        insert.run(row.name, row.category || 'utility', row.language || 'en', row.body || '', componentsJson,
          row.status || 'pending', String(row.providerTemplateId), row.rejectionReason || null, componentsJson, ts,
          'meta-sync', ts, ts);
        inserted += 1;
      }
    }
    for (const existing of d.prepare("SELECT id, provider_template_id, status FROM wa_templates WHERE provider_template_id IS NOT NULL AND provider_template_id <> ''").all()) {
      if (!seenProviderIds.has(String(existing.provider_template_id)) && String(existing.status).toLowerCase() !== 'deleted') {
        markRemoved.run(ts, ts, existing.id);
        removed += 1;
      }
    }
  });
  tx(validRows);
  return { ok: true, total: inserted + updated, inserted, updated, removed };
}
export function deleteTemplate(id) {
  const row = db().prepare('SELECT provider_template_id FROM wa_templates WHERE id=?').get(id);
  if (row?.provider_template_id) return { ok: false, error: 'Meta-synced templates must be managed in WhatsApp Manager, then synced again.' };
  db().prepare('DELETE FROM wa_templates WHERE id=?').run(id);
  return { ok: true };
}

export function logSend(s) {
  const r = db().prepare(`INSERT OR IGNORE INTO wa_send_log
    (conversation_id, recipient, message_type, template_name, purpose, context_json, idempotency_key,
     status, error, provider_message_id, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      s.conversationId ?? null, s.recipient ?? null, s.messageType ?? 'text', s.templateName ?? null,
      s.purpose ?? null, s.context ? JSON.stringify(s.context) : null, s.idempotencyKey ?? null,
      s.status ?? null, s.error ?? null, s.providerMessageId ?? null, s.author ?? null, now());
  return r.changes ? Number(r.lastInsertRowid) : null;
}
export function countServiceSends(sinceIso) {
  return db().prepare("SELECT COUNT(*) n FROM wa_messages WHERE direction = 'outbound' AND COALESCE(message_type, 'text') != 'template' AND status IN ('sent','delivered','read') AND created_at >= ?").get(sinceIso).n;
}
export function listSendLog({ limit = 300 } = {}) { return db().prepare('SELECT * FROM wa_send_log ORDER BY id DESC LIMIT ?').all(limit); }
export function getSendByIdempotencyKey(key) { return db().prepare('SELECT * FROM wa_send_log WHERE idempotency_key=?').get(key) || null; }

export function getSetting(key) { const r = db().prepare('SELECT value FROM wa_settings WHERE key=?').get(key); return r ? r.value : null; }
export function setSetting(key, value) {
  db().prepare('INSERT INTO wa_settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
}

export function addHandover(h) {
  const r = db().prepare(`INSERT INTO wa_handovers (conversation_id, reason, priority, assigned_staff, status, created_by, created_at)
    VALUES (?,?,?,?, 'pending', ?, ?)`).run(h.conversationId, h.reason ?? null, h.priority || 'Normal', h.assignedStaff ?? null, h.createdBy ?? null, now());
  return r.lastInsertRowid;
}
export function listHandovers({ status = 'pending' } = {}) {
  return status === 'all' ? db().prepare('SELECT * FROM wa_handovers ORDER BY id DESC').all() : db().prepare('SELECT * FROM wa_handovers WHERE status=? ORDER BY id DESC').all(status);
}
export function resolveHandover(id, by) { db().prepare("UPDATE wa_handovers SET status='resolved', resolved_by=?, resolved_at=? WHERE id=?").run(by || null, now(), id); return { ok: true }; }
export function pendingHandoverForConversation(convId) { return db().prepare("SELECT * FROM wa_handovers WHERE conversation_id=? AND status='pending' LIMIT 1").get(convId) || null; }
export function raisePendingHandover(convId, priority = 'High', note = null) {
  return db().prepare("UPDATE wa_handovers SET priority=?, note=COALESCE(?, note) WHERE conversation_id=? AND status='pending' AND priority NOT IN ('High','Urgent')").run(priority, note, convId).changes;
}

export function _seedIndexRows(rows) {
  const d = db(); const ts = now();
  const ins = d.prepare(`INSERT OR IGNORE INTO wa_phone_index
    (firm, company_name, retailer_ledger_id, retailer_ledger_name, phone_raw, phone_normalized, source_field, source_last_synced_at, status, created_at, updated_at)
    VALUES (@firm,@company_name,@retailer_ledger_id,@retailer_ledger_name,@phone_raw,@phone_normalized,@source_field,NULL,@status,@ts,@ts)`);
  const tx = d.transaction((list) => { for (const r of list) ins.run({ company_name: r.firm, phone_raw: r.phone_normalized, source_field: 'mobile', status: 'active', ...r, ts }); });
  tx(rows);
}
export function _purgeByPhonePrefix(prefix) {
  const d = db(); const like = prefix + '%';
  const convIds = d.prepare('SELECT id FROM wa_conversations WHERE phone_normalized LIKE ?').all(like).map((r) => r.id);
  for (const id of convIds) {
    d.prepare('DELETE FROM wa_messages WHERE conversation_id=?').run(id);
    d.prepare('DELETE FROM wa_intent_log WHERE conversation_id=?').run(id);
    d.prepare('DELETE FROM wa_order_drafts WHERE conversation_id=?').run(id);
    d.prepare('DELETE FROM wa_handovers WHERE conversation_id=?').run(id);
    d.prepare('DELETE FROM wa_documents WHERE conversation_id=?').run(id);
    d.prepare('DELETE FROM wa_payment_reminders WHERE conversation_id=?').run(id);
    d.prepare('DELETE FROM wa_conversation_sort WHERE conversation_id=?').run(id);
  }
  d.prepare('DELETE FROM wa_conversations WHERE phone_normalized LIKE ?').run(like);
  d.prepare('DELETE FROM wa_retailer_links WHERE phone_normalized LIKE ?').run(like);
  d.prepare('DELETE FROM wa_phone_index WHERE phone_normalized LIKE ?').run(like);
  return { ok: true, purgedConversations: convIds.length };
}

export function _debugCounts() {
  const d = db();
  const t = (name) => d.prepare(`SELECT COUNT(*) n FROM ${name}`).get().n;
  return { conversations: t('wa_conversations'), messages: t('wa_messages'), drafts: t('wa_order_drafts'),
    links: t('wa_retailer_links'), intents: t('wa_intent_log'), sendLog: t('wa_send_log'),
    handovers: t('wa_handovers'), documents: t('wa_documents'), reminders: t('wa_payment_reminders') };
}
