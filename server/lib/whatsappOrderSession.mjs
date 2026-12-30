import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';

const SESSION_TTL_MS = 3 * 60 * 60 * 1000;

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS wa_order_sessions (
    conversation_id INTEGER PRIMARY KEY,
    lines_text TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

export function getSession(conversationId) {
  if (conversationId == null) return null;
  const row = db().prepare('SELECT * FROM wa_order_sessions WHERE conversation_id = ?').get(conversationId);
  if (!row) return null;
  if (Date.now() - Date.parse(row.updated_at) > SESSION_TTL_MS) { closeSession(conversationId); return null; }
  return { conversationId, text: row.lines_text, startedAt: row.started_at, updatedAt: row.updated_at };
}

export function openSession(conversationId, text = '') {
  const ts = new Date().toISOString();
  db().prepare(`INSERT INTO wa_order_sessions (conversation_id, lines_text, started_at, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(conversation_id) DO UPDATE SET lines_text = excluded.lines_text, started_at = excluded.started_at, updated_at = excluded.updated_at`)
    .run(conversationId, String(text || '').trim(), ts, ts);
  return getSession(conversationId);
}

export function appendLines(conversationId, text) {
  const current = getSession(conversationId);
  const joined = [current?.text, String(text || '').trim()].filter(Boolean).join('\n');
  if (!current) return openSession(conversationId, joined);
  db().prepare('UPDATE wa_order_sessions SET lines_text = ?, updated_at = ? WHERE conversation_id = ?').run(joined, new Date().toISOString(), conversationId);
  return getSession(conversationId);
}

export function closeSession(conversationId) {
  db().prepare('DELETE FROM wa_order_sessions WHERE conversation_id = ?').run(conversationId);
}

const clean = (text) => String(text || '').toLowerCase().replace(/[^a-zऀ-ॿ' ]+/g, ' ').replace(/\s+/g, ' ').trim();

const DONE = /^(?:no|nope|nah|na|nahi|nahin|nhi|nai|bas|done|finish(?:ed)?|complete|khatam|that'?s all|that is all|that'?s it|thats it|nothing(?: else)?|no thanks?|no thank you|no more|itna hi|bas itna(?: hi)?|bas itna hi hai|bas yahi|aur kuch nahi|kuch nahi|nothing more|all done|ho gaya|hogaya|ok that'?s all|no that'?s all|no that'?s it|no bas|nahi bas|send it|submit|place it|upload it)$/;
const MORE = /^(?:yes|yeah|yep|ya|haan|han|haa|ha|ji|ji haan|haan ji|more|one more|add more|aur hai|aur|haan aur|yes more|yes there is more|abhi aur hai|wait|ruko)$/;
const CANCEL = /^(?:cancel|cancel order|cancel it|order cancel|cancel karo|nahi chahiye|mat bhejo|rehne do|forget it|leave it)$/;

export const isDoneReply = (text) => DONE.test(clean(text));
export const isMoreReply = (text) => MORE.test(clean(text));
export const isCancelReply = (text) => CANCEL.test(clean(text));
