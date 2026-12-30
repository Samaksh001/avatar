import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS os_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL DEFAULT 'whatsapp',      -- whatsapp | sms
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',           -- draft | scheduled | sending | sent | cancelled
      source TEXT NOT NULL DEFAULT 'owner',           -- owner | office | staff
      created_by TEXT,
      template_name TEXT,
      template_language TEXT,
      template_category TEXT,
      fills_json TEXT,                                -- {"1": {"field":"ledger"} | {"text":"..."}}
      filters_json TEXT,
      body TEXT,                                      -- SMS text (with {fields})
      note TEXT,
      scheduled_at TEXT,
      decided_by TEXT,
      decided_at TEXT,
      sent_at TEXT,
      estimate_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_os_campaigns_status ON os_campaigns(status);
    CREATE TABLE IF NOT EXISTS os_recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL,
      firm TEXT,
      ledger TEXT,
      phone TEXT,
      values_json TEXT,
      text TEXT,
      status TEXT NOT NULL DEFAULT 'ready',           -- ready | skipped | sent | simulated | failed
      reason TEXT,
      provider_message_id TEXT,
      sent_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_os_recipients_campaign ON os_recipients(campaign_id);
    CREATE TABLE IF NOT EXISTS os_opt_outs (
      phone TEXT PRIMARY KEY,
      ledger TEXT,
      note TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS os_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
const now = () => new Date().toISOString();
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

function out(c) {
  if (!c) return null;
  return { ...c, fills: parse(c.fills_json, {}), filters: parse(c.filters_json, {}), estimate: parse(c.estimate_json, null) };
}

export function createCampaign(c) {
  const ts = now();
  const r = db().prepare(`INSERT INTO os_campaigns (channel, title, status, source, created_by, template_name, template_language, template_category, fills_json, filters_json, body, note, estimate_json, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(c.channel || 'whatsapp', c.title, 'draft', c.source || 'owner', c.createdBy || null, c.templateName || null, c.templateLanguage || null,
    c.templateCategory || null, JSON.stringify(c.fills || {}), JSON.stringify(c.filters || {}), c.body || null, c.note || null, c.estimate ? JSON.stringify(c.estimate) : null, ts, ts);
  return Number(r.lastInsertRowid);
}
export function updateCampaign(id, patch) {
  const cols = { title: 'title', templateName: 'template_name', templateLanguage: 'template_language', templateCategory: 'template_category', body: 'body', note: 'note', status: 'status', scheduledAt: 'scheduled_at', decidedBy: 'decided_by', decidedAt: 'decided_at', sentAt: 'sent_at' };
  const sets = []; const args = [];
  for (const [k, col] of Object.entries(cols)) if (patch[k] !== undefined) { sets.push(`${col} = ?`); args.push(patch[k]); }
  if (patch.fills !== undefined) { sets.push('fills_json = ?'); args.push(JSON.stringify(patch.fills)); }
  if (patch.filters !== undefined) { sets.push('filters_json = ?'); args.push(JSON.stringify(patch.filters)); }
  if (patch.estimate !== undefined) { sets.push('estimate_json = ?'); args.push(JSON.stringify(patch.estimate)); }
  if (!sets.length) return;
  sets.push('updated_at = ?'); args.push(now());
  db().prepare(`UPDATE os_campaigns SET ${sets.join(', ')} WHERE id = ?`).run(...args, id);
}
export function getCampaign(id) { return out(db().prepare('SELECT * FROM os_campaigns WHERE id = ?').get(id)); }
export function listCampaigns({ channel, status, limit = 200 } = {}) {
  const where = []; const args = [];
  if (channel) { where.push('channel = ?'); args.push(channel); }
  if (status) { where.push('status = ?'); args.push(status); }
  return db().prepare(`SELECT c.*, (SELECT COUNT(*) FROM os_recipients r WHERE r.campaign_id = c.id) recipients,
      (SELECT COUNT(*) FROM os_recipients r WHERE r.campaign_id = c.id AND r.status IN ('sent','simulated')) delivered
    FROM os_campaigns c ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.id DESC LIMIT ?`).all(...args, limit).map(out);
}
export function dueScheduled(nowIso) {
  return db().prepare("SELECT * FROM os_campaigns WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at").all(nowIso).map(out);
}

export function replaceRecipients(campaignId, rows) {
  const d = db();
  const run = () => {
    d.prepare('DELETE FROM os_recipients WHERE campaign_id = ?').run(campaignId);
    const ins = d.prepare('INSERT INTO os_recipients (campaign_id, firm, ledger, phone, values_json, text, status, reason) VALUES (?,?,?,?,?,?,?,?)');
    for (const r of rows) ins.run(campaignId, r.firm || null, r.ledger || null, r.phone || null, JSON.stringify(r.values || {}), r.text || null, r.status || 'ready', r.reason || null);
  };
  if (typeof d.transaction === 'function') d.transaction(run)(); else run();
}
export function listRecipients(campaignId) {
  return db().prepare('SELECT * FROM os_recipients WHERE campaign_id = ? ORDER BY id').all(campaignId).map((r) => ({ ...r, values: parse(r.values_json, {}) }));
}
export function markRecipient(id, { status, reason, providerMessageId }) {
  db().prepare('UPDATE os_recipients SET status = ?, reason = ?, provider_message_id = ?, sent_at = ? WHERE id = ?').run(status, reason || null, providerMessageId || null, now(), id);
}
export function sentThisMonth(channel = 'whatsapp') {
  const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
  return db().prepare(`SELECT COUNT(*) n FROM os_recipients r JOIN os_campaigns c ON c.id = r.campaign_id WHERE c.channel = ? AND r.status = 'sent' AND r.sent_at >= ?`).get(channel, start.toISOString()).n;
}

export function listOptOuts() { return db().prepare('SELECT * FROM os_opt_outs ORDER BY created_at DESC').all(); }
export function addOptOut({ phone, ledger, note, by }) {
  db().prepare('INSERT INTO os_opt_outs (phone, ledger, note, created_by, created_at) VALUES (?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET note = excluded.note').run(phone, ledger || null, note || null, by || null, now());
}
export function removeOptOut(phone) { db().prepare('DELETE FROM os_opt_outs WHERE phone = ?').run(phone); }

export function getSetting(key, fallback) {
  const r = db().prepare('SELECT value FROM os_settings WHERE key = ?').get(key);
  return r ? parse(r.value, fallback) : fallback;
}
export function setSetting(key, value) {
  db().prepare('INSERT INTO os_settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}
