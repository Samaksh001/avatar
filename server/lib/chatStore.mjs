import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';

const now = () => new Date().toISOString();

let _db = null;
function db() {
  if (!_db) _db = openMetaDb();
  ensureSchemaOnce(_db, ensureSchema);
  return _db;
}
export function _useDb(instance) { _db = instance; if (instance) ensureSchema(instance); }

function ensureSchema(d) {
  d.exec(`
    -- A conversation: a 1:1 DM, or a named group.
    CREATE TABLE IF NOT EXISTS chat_conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('direct','group')),
      title TEXT,                       -- groups only; DMs are titled from the other member
      created_by INTEGER NOT NULL,      -- users.id
      -- For DMs: a stable, order-independent key ("7:12") so the same pair can
      -- never open two parallel threads by clicking from different directions.
      dm_key TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_dm_key ON chat_conversations(dm_key) WHERE dm_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS chat_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
      -- Read state lives per member, so unread counts are per person.
      last_read_message_id INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      left_at TEXT,
      UNIQUE (conversation_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      -- 'text'    : plain message
      -- 'image'   : a photo (attachment_path set)
      -- 'payment' : a structured payment report (see chat_payment_reports)
      -- 'system'  : "X added Y to the group"
      kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','image','payment','system')),
      body TEXT,
      attachment_path TEXT,             -- relative to data/uploads/chat
      attachment_name TEXT,
      attachment_mime TEXT,
      attachment_size INTEGER,
      reply_to_id INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat_messages_conv ON chat_messages(conversation_id, id);

    -- The structured half of a 'payment' message. Every field is OPTIONAL by
    -- design: the whole point is that a salesman can send "got 5000 from Ravi
    -- bhai" informally, or fill in retailer + amount + mode properly, and both
    -- are accepted. Structure is a bonus, never a barrier.
    CREATE TABLE IF NOT EXISTS chat_payment_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL UNIQUE,
      firm TEXT,
      retailer_ledger_name TEXT,        -- resolved against real Tally ledgers when given
      amount REAL,
      mode TEXT,                        -- Cash / UPI / Cheque / Bank Transfer / Other
      reference TEXT,                   -- cheque no, UPI ref, etc.
      collected_on TEXT,                -- YYYY-MM-DD, salesman's claim
      -- The accountant's workflow. 'reported' -> 'acknowledged' -> 'recorded'
      -- ('recorded' means THEY entered it in Tally; this app never does).
      status TEXT NOT NULL DEFAULT 'reported' CHECK (status IN ('reported','acknowledged','recorded','disputed')),
      status_by INTEGER,
      status_note TEXT,
      status_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat_payment_status ON chat_payment_reports(status);
  `);
}

export function dmKeyFor(a, b) {
  const x = Number(a); const y = Number(b);
  return x < y ? `${x}:${y}` : `${y}:${x}`;
}

export function createConversation({ kind, title, createdBy, memberIds }) {
  const d = db();
  const t = now();
  const ids = [...new Set((memberIds || []).map(Number).filter(Boolean))];
  const dmKey = kind === 'direct' && ids.length === 2 ? dmKeyFor(ids[0], ids[1]) : null;
  return d.transaction(() => {
    if (dmKey) {
      const existing = d.prepare('SELECT * FROM chat_conversations WHERE dm_key = ?').get(dmKey);
      if (existing) return existing;
    }
    const info = d.prepare(
      'INSERT INTO chat_conversations (kind, title, created_by, dm_key, created_at, updated_at) VALUES (?,?,?,?,?,?)'
    ).run(kind, kind === 'group' ? (title || 'Group') : null, createdBy, dmKey, t, t);
    const convId = info.lastInsertRowid;
    const add = d.prepare('INSERT OR IGNORE INTO chat_members (conversation_id, user_id, role, joined_at) VALUES (?,?,?,?)');
    for (const uid of ids) add.run(convId, uid, uid === Number(createdBy) && kind === 'group' ? 'admin' : 'member', t);
    return d.prepare('SELECT * FROM chat_conversations WHERE id = ?').get(convId);
  })();
}

export function getConversation(id) {
  return db().prepare('SELECT * FROM chat_conversations WHERE id = ?').get(Number(id)) || null;
}

export function isMember(conversationId, userId) {
  const row = db().prepare(
    'SELECT 1 FROM chat_members WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL'
  ).get(Number(conversationId), Number(userId));
  return !!row;
}

export function listMembers(conversationId) {
  return db().prepare(`
    SELECT m.user_id, m.role, m.joined_at, u.name, u.username, u.role AS user_role
      FROM chat_members m LEFT JOIN users u ON u.id = m.user_id
     WHERE m.conversation_id = ? AND m.left_at IS NULL
     ORDER BY u.name
  `).all(Number(conversationId));
}

export function addMember(conversationId, userId, role = 'member') {
  db().prepare('INSERT OR IGNORE INTO chat_members (conversation_id, user_id, role, joined_at) VALUES (?,?,?,?)')
    .run(Number(conversationId), Number(userId), role, now());
}

export function removeMember(conversationId, userId) {
  db().prepare('UPDATE chat_members SET left_at = ? WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL')
    .run(now(), Number(conversationId), Number(userId));
}

export function archiveConversation(conversationId) {
  db().prepare('UPDATE chat_conversations SET archived = 1, updated_at = ? WHERE id = ?').run(now(), Number(conversationId));
}

export function listConversationsForUser(userId) {
  return db().prepare(`
    SELECT c.*,
           (SELECT body FROM chat_messages WHERE conversation_id = c.id AND deleted = 0 ORDER BY id DESC LIMIT 1) AS last_body,
           (SELECT kind FROM chat_messages WHERE conversation_id = c.id AND deleted = 0 ORDER BY id DESC LIMIT 1) AS last_kind,
           (SELECT created_at FROM chat_messages WHERE conversation_id = c.id AND deleted = 0 ORDER BY id DESC LIMIT 1) AS last_at,
           (SELECT COUNT(*) FROM chat_messages x
             WHERE x.conversation_id = c.id AND x.deleted = 0 AND x.id > m.last_read_message_id AND x.sender_id <> ?) AS unread
      FROM chat_conversations c
      JOIN chat_members m ON m.conversation_id = c.id AND m.user_id = ? AND m.left_at IS NULL
     WHERE c.archived = 0
     ORDER BY COALESCE(last_at, c.created_at) DESC
  `).all(Number(userId), Number(userId));
}

export function insertMessage({ conversationId, senderId, kind = 'text', body = null, attachment = null, replyToId = null }) {
  const d = db();
  const t = now();
  const info = d.prepare(`
    INSERT INTO chat_messages (conversation_id, sender_id, kind, body, attachment_path, attachment_name, attachment_mime, attachment_size, reply_to_id, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `).run(
    Number(conversationId), Number(senderId), kind, body,
    attachment?.path || null, attachment?.name || null, attachment?.mime || null, attachment?.size || null,
    replyToId ? Number(replyToId) : null, t
  );
  d.prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').run(t, Number(conversationId));
  return d.prepare('SELECT * FROM chat_messages WHERE id = ?').get(info.lastInsertRowid);
}

export function listMessages(conversationId, { limit = 100, beforeId = null } = {}) {
  const d = db();
  const lim = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.min(Number(limit), 500) : 100;
  const rows = beforeId
    ? d.prepare(`
        SELECT m.*, u.name AS sender_name, u.role AS sender_role
          FROM chat_messages m LEFT JOIN users u ON u.id = m.sender_id
         WHERE m.conversation_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?
      `).all(Number(conversationId), Number(beforeId), lim)
    : d.prepare(`
        SELECT m.*, u.name AS sender_name, u.role AS sender_role
          FROM chat_messages m LEFT JOIN users u ON u.id = m.sender_id
         WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT ?
      `).all(Number(conversationId), lim);
  return rows.reverse(); 
}

export function getMessageById(id) {
  return db().prepare('SELECT * FROM chat_messages WHERE id = ?').get(Number(id)) || null;
}

export function markRead(conversationId, userId, messageId) {
  db().prepare(`
    UPDATE chat_members SET last_read_message_id = MAX(last_read_message_id, ?)
     WHERE conversation_id = ? AND user_id = ?
  `).run(Number(messageId) || 0, Number(conversationId), Number(userId));
}

export function totalUnreadForUser(userId) {
  const row = db().prepare(`
    SELECT COUNT(*) n FROM chat_messages x
      JOIN chat_members m ON m.conversation_id = x.conversation_id AND m.user_id = ? AND m.left_at IS NULL
     WHERE x.deleted = 0 AND x.id > m.last_read_message_id AND x.sender_id <> ?
  `).get(Number(userId), Number(userId));
  return row ? row.n : 0;
}

export function insertPaymentReport(messageId, fields) {
  const d = db();
  const t = now();
  d.prepare(`
    INSERT INTO chat_payment_reports (message_id, firm, retailer_ledger_name, amount, mode, reference, collected_on, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?)
  `).run(
    Number(messageId), fields.firm || null, fields.retailerLedgerName || null,
    fields.amount == null ? null : Number(fields.amount),
    fields.mode || null, fields.reference || null, fields.collectedOn || null, t, t
  );
  return d.prepare('SELECT * FROM chat_payment_reports WHERE message_id = ?').get(Number(messageId));
}

export function getPaymentReport(messageId) {
  return db().prepare('SELECT * FROM chat_payment_reports WHERE message_id = ?').get(Number(messageId)) || null;
}

export function setPaymentStatus(messageId, { status, byUserId, note }) {
  const d = db();
  const t = now();
  d.prepare(`
    UPDATE chat_payment_reports SET status = ?, status_by = ?, status_note = ?, status_at = ?, updated_at = ?
     WHERE message_id = ?
  `).run(status, byUserId ? Number(byUserId) : null, note || null, t, t, Number(messageId));
  return getPaymentReport(messageId);
}

export function listPaymentReports({ status = null, firm = null, limit = 200 } = {}) {
  const d = db();
  const where = [];
  const args = [];
  if (status) { where.push('p.status = ?'); args.push(status); }
  if (firm && firm !== '__combined__') { where.push('p.firm = ?'); args.push(firm); }
  const lim = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.min(Number(limit), 500) : 200;
  return d.prepare(`
    SELECT p.*, m.conversation_id, m.body, m.attachment_path, m.created_at AS message_at,
           u.name AS reported_by_name, u.role AS reported_by_role
      FROM chat_payment_reports p
      JOIN chat_messages m ON m.id = p.message_id
      LEFT JOIN users u ON u.id = m.sender_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY p.id DESC LIMIT ?
  `).all(...args, lim);
}

export function paymentTotals({ firm = null } = {}) {
  const d = db();
  const args = [];
  let w = '';
  if (firm && firm !== '__combined__') { w = 'WHERE firm = ?'; args.push(firm); }
  return d.prepare(`
    SELECT status, COUNT(*) n, COALESCE(SUM(amount), 0) total
      FROM chat_payment_reports ${w} GROUP BY status
  `).all(...args);
}
