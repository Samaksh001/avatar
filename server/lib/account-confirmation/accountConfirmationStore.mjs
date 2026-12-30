import { sha256Hex } from '../../../cloud/shared/syncSha256.mjs';
import {openMetaDb, ensureSchemaOnce} from '../metaDbRuntime.mjs';
import { checkSettings } from '../settingsCheck.mjs';
import { activeIamLookupScope } from '../iamLookupScope.mjs';
import { shopKey, shopNamesJson } from '../warehouseRuntime.mjs';

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
function now() { return new Date().toISOString(); }

export function rupeesToPaise(r) { return Math.round(Number(r || 0) * 100); }
export function paiseToRupees(p) { return Math.round(Number(p || 0)) / 100; }

function ensureSchema(d) {
  d.exec(`
    -- Versioned legal text. Every acceptance freezes a reference to the exact
    -- version + content hash it was shown — editing a later version never
    -- touches historical acceptances. legal_review_status starts 'unreviewed'
    -- deliberately (see Part 22/50 of the spec) — production use requires an
    -- Admin to flip it after real legal counsel signs off.
    CREATE TABLE IF NOT EXISTS account_confirmation_terms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      version TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      content TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      effective_date TEXT,
      expiry_date TEXT,
      approved_by TEXT,
      legal_review_status TEXT NOT NULL DEFAULT 'unreviewed',
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- The immutable statement. Once created, only status/superseded_by ever
    -- change — every financial/content field is write-once. A "revised
    -- statement" is a NEW ROW that points back via supersedes_id; the
    -- original is never edited or deleted (spec: "original statements must
    -- never be overwritten").
    CREATE TABLE IF NOT EXISTS account_statement_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      statement_number TEXT NOT NULL UNIQUE,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      retailer_id TEXT NOT NULL,
      period_start TEXT,
      period_end TEXT,
      cutoff_date TEXT NOT NULL,
      cutoff_time TEXT NOT NULL,
      source_sync_captured_at TEXT,
      source_sync_age_hours REAL,
      opening_balance_paise INTEGER NOT NULL,
      closing_balance_paise INTEGER NOT NULL,
      total_debit_paise INTEGER NOT NULL DEFAULT 0,
      total_credit_paise INTEGER NOT NULL DEFAULT 0,
      entry_count INTEGER NOT NULL DEFAULT 0,
      content_hash TEXT NOT NULL,
      pdf_path TEXT,
      pdf_hash TEXT,
      generated_by TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      supersedes_id INTEGER,
      stale_override_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ass_retailer ON account_statement_snapshots(firm, retailer_ledger_name, generated_at);

    CREATE TABLE IF NOT EXISTS account_statement_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      snapshot_id INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      entry_date TEXT NOT NULL,
      voucher_type TEXT,
      voucher_number TEXT,
      description TEXT,
      debit_paise INTEGER NOT NULL DEFAULT 0,
      credit_paise INTEGER NOT NULL DEFAULT 0,
      running_balance_paise INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ase_snapshot ON account_statement_entries(snapshot_id, seq);

    CREATE TABLE IF NOT EXISTS account_confirmation_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      firm TEXT NOT NULL,
      cutoff_date TEXT NOT NULL,
      filter_json TEXT,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      reminder_schedule_json TEXT,
      expiry_date TEXT,
      owner TEXT,
      status TEXT NOT NULL DEFAULT 'Draft',
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- The per-retailer workflow instance — one row per statement sent,
    -- carrying the full lifecycle (spec Part 26). invitation_token_hash is
    -- the HASH of the opaque token mailed/messaged to the retailer; the raw
    -- token is never stored (same principle as OTP/passwords).
    CREATE TABLE IF NOT EXISTS account_confirmation_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      retailer_id TEXT NOT NULL,
      snapshot_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Draft',
      invitation_token_hash TEXT,
      invitation_expires_at TEXT,
      phone_normalized TEXT,
      channel TEXT,
      sent_at TEXT,
      delivered_at TEXT,
      viewed_at TEXT,
      otp_verified_at TEXT,
      resolved_at TEXT,
      last_reminder_at TEXT,
      reminder_count INTEGER DEFAULT 0,
      assigned_accountant TEXT,
      priority TEXT DEFAULT 'Normal',
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_acr_firm_status ON account_confirmation_requests(firm, status);
    CREATE INDEX IF NOT EXISTS idx_acr_retailer ON account_confirmation_requests(firm, retailer_ledger_name);

    -- OTP is bound to phone + request + purpose — an OTP issued for one
    -- action can never verify a different one (spec Part 17). Only the HASH
    -- is stored, never the raw code.
    CREATE TABLE IF NOT EXISTS account_otp_challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER,
      phone_normalized TEXT NOT NULL,
      purpose TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      resend_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      verified_at TEXT,
      consumed INTEGER NOT NULL DEFAULT 0,
      provider_status TEXT,
      dev_mode_code TEXT,
      created_at TEXT NOT NULL,
      ip_address TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_aoc_phone ON account_otp_challenges(phone_normalized, created_at);

    CREATE TABLE IF NOT EXISTS account_portal_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      session_token_hash TEXT NOT NULL UNIQUE,
      phone_normalized TEXT NOT NULL,
      retailer_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      ip_address TEXT,
      user_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_aps_request ON account_portal_sessions(request_id);

    CREATE TABLE IF NOT EXISTS account_confirmation_acceptances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      snapshot_id INTEGER NOT NULL,
      response_type TEXT NOT NULL,
      confirmed_amount_paise INTEGER,
      disputed_amount_paise INTEGER,
      terms_id INTEGER NOT NULL,
      terms_content_hash TEXT NOT NULL,
      authorized_name TEXT NOT NULL,
      authorized_designation TEXT NOT NULL,
      authority_declaration TEXT,
      authorized_mobile TEXT,
      authorized_email TEXT,
      gstin_confirmation TEXT,
      ip_address TEXT,
      user_agent TEXT,
      device_id TEXT,
      accepted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_aca_request ON account_confirmation_acceptances(request_id);

    CREATE TABLE IF NOT EXISTS account_confirmation_disputes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      acceptance_id INTEGER,
      scope TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_acd_request ON account_confirmation_disputes(request_id);

    CREATE TABLE IF NOT EXISTS account_dispute_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dispute_id INTEGER NOT NULL,
      entry_id INTEGER,
      category TEXT NOT NULL,
      disputed_amount_paise INTEGER,
      expected_amount_paise INTEGER,
      explanation TEXT,
      payment_date TEXT,
      payment_mode TEXT,
      reference TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_adi_dispute ON account_dispute_items(dispute_id);

    -- stored_path is a randomized on-disk name (never derived from the
    -- original filename) — same pattern as scheme/chat uploads. Never served
    -- through a static mount; always through an authenticated/session route.
    CREATE TABLE IF NOT EXISTS account_dispute_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dispute_id INTEGER NOT NULL,
      dispute_item_id INTEGER,
      original_file_name TEXT,
      stored_path TEXT NOT NULL,
      mime_type TEXT,
      size_bytes INTEGER,
      uploaded_by_type TEXT NOT NULL,
      uploaded_by TEXT,
      uploaded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ada_dispute ON account_dispute_attachments(dispute_id);

    CREATE TABLE IF NOT EXISTS account_reconciliation_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      dispute_id INTEGER,
      action TEXT NOT NULL,
      note TEXT,
      assigned_to TEXT,
      performed_by TEXT NOT NULL,
      performed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ara_request ON account_reconciliation_actions(request_id, performed_at);

    CREATE TABLE IF NOT EXISTS account_communication_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER,
      channel TEXT NOT NULL,
      template TEXT,
      recipient TEXT,
      status TEXT NOT NULL,
      provider_message_id TEXT,
      error TEXT,
      sent_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_acl_request ON account_communication_logs(request_id);

    CREATE TABLE IF NOT EXISTS account_confirmation_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      stale_sync_threshold_hours INTEGER NOT NULL DEFAULT 72,
      otp_expiry_minutes INTEGER NOT NULL DEFAULT 5,
      otp_max_attempts INTEGER NOT NULL DEFAULT 5,
      otp_resend_cooldown_seconds INTEGER NOT NULL DEFAULT 60,
      otp_daily_phone_limit INTEGER NOT NULL DEFAULT 10,
      session_ttl_minutes INTEGER NOT NULL DEFAULT 30,
      invitation_ttl_days INTEGER NOT NULL DEFAULT 14,
      max_attachment_mb INTEGER NOT NULL DEFAULT 10,
      reminder_schedule_days TEXT NOT NULL DEFAULT '[3,7,14]',
      updated_at TEXT
    );

    -- account_confirmation_audit_events already declared in
    -- prestigeStore.mjs (Phase 2) — CREATE TABLE IF NOT EXISTS here too is a
    -- harmless no-op if it already exists; this module owns its CRUD.
    CREATE TABLE IF NOT EXISTS account_confirmation_audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prev_event_hash TEXT,
      event_hash TEXT NOT NULL,
      statement_id TEXT,
      actor_type TEXT NOT NULL,
      actor_id TEXT,
      action TEXT NOT NULL,
      metadata_json TEXT,
      source_ip TEXT,
      request_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_acae_statement ON account_confirmation_audit_events(statement_id, created_at);
  `);
  const existing = d.prepare('SELECT id FROM account_confirmation_settings WHERE id = 1').get();
  if (!existing) d.prepare('INSERT INTO account_confirmation_settings (id, updated_at) VALUES (1, ?)').run(now());
  seedDefaultTerms(d);
  ensureColumn(d, 'account_confirmation_settings', 'otp_whatsapp_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(d, 'account_confirmation_settings', 'campaign_whatsapp_enabled', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(d, 'account_statement_snapshots', 'pdf_r2_key', 'TEXT');
}

const DEFAULT_TERMS_CONTENT = `By submitting this confirmation, I confirm the balance shown in the statement referenced above, as of the date shown, except for any disputes I have expressly identified in this same submission.

I confirm that:
1. I have reviewed the transaction details listed in this statement.
2. I am authorized to confirm this statement on behalf of the business named in it, in the capacity I have declared below.
3. Where I have identified specific disputed items in this submission, my confirmation applies only to the remaining, undisputed balance -- it does not extend to the disputed items, which remain open for review.
4. This confirmation is a record of the balance as understood by both parties as of the statement date. It does not itself constitute a payment, a waiver of any other right, or an admission beyond the amount expressly confirmed here.
5. I understand that Avatar will retain a record of this confirmation -- including the statement, my response, and technical details of this submission such as the time and device used -- for accounting and dispute-resolution purposes, consistent with applicable data protection law.

This confirmation does not affect any statutory rights either party may have under applicable law.`;
function seedDefaultTerms(d) {
  const count = d.prepare('SELECT COUNT(*) c FROM account_confirmation_terms').get().c;
  if (count > 0) return;
  const ts = now();
  const contentHash = sha256Hex(DEFAULT_TERMS_CONTENT);
  d.prepare(`INSERT INTO account_confirmation_terms (title, version, language, content, content_hash, effective_date, expiry_date, approved_by, legal_review_status, active, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run('Account Balance Confirmation -- Terms of Confirmation', 'v1-draft', 'en', DEFAULT_TERMS_CONTENT, contentHash, ts.slice(0, 10), null, null, 'unreviewed', 1, ts, ts);
}

function ensureColumn(d, table, column, definition) {
  const columns = d.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((row) => row.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

export function getSettings() {
  const active = activeIamLookupScope();
  if (active && active.reads.accountConfirmationSettings) return active.reads.accountConfirmationSettings;
  return db().prepare('SELECT * FROM account_confirmation_settings WHERE id = 1').get();
}
const SETTING_RULES = {
  stale_sync_threshold_hours: { label: 'Oldest books allowed (hours)', type: 'int', min: 1, max: 2160 },
  otp_expiry_minutes: { label: 'Code expiry (minutes)', type: 'int', min: 1, max: 60 },
  otp_max_attempts: { label: 'Code attempts', type: 'int', min: 1, max: 20 },
  otp_resend_cooldown_seconds: { label: 'Wait before a new code (seconds)', type: 'int', min: 0, max: 3600 },
  otp_daily_phone_limit: { label: 'Codes per phone in a day', type: 'int', min: 1, max: 1000 },
  session_ttl_minutes: { label: 'Signed-in time (minutes)', type: 'int', min: 1, max: 1440 },
  invitation_ttl_days: { label: 'Link life (days)', type: 'int', min: 1, max: 365 },
  max_attachment_mb: { label: 'Largest file (MB)', type: 'int', min: 1, max: 50 },
  reminder_schedule_days: { label: 'Reminder days', type: 'days', min: 1, max: 365 },
  otp_whatsapp_enabled: { label: 'Codes on WhatsApp', type: 'flag', asNumber: true },
  campaign_whatsapp_enabled: { label: 'Campaigns on WhatsApp', type: 'flag', asNumber: true },
};
export function saveSettings(patch) {
  const cur = getSettings();
  const merged = { ...cur, ...checkSettings(patch, SETTING_RULES), updated_at: now() };
  db().prepare(`UPDATE account_confirmation_settings SET stale_sync_threshold_hours=?, otp_expiry_minutes=?, otp_max_attempts=?, otp_resend_cooldown_seconds=?,
    otp_daily_phone_limit=?, session_ttl_minutes=?, invitation_ttl_days=?, max_attachment_mb=?, reminder_schedule_days=?, otp_whatsapp_enabled=?, campaign_whatsapp_enabled=?, updated_at=? WHERE id=1`)
    .run(merged.stale_sync_threshold_hours, merged.otp_expiry_minutes, merged.otp_max_attempts, merged.otp_resend_cooldown_seconds,
      merged.otp_daily_phone_limit, merged.session_ttl_minutes, merged.invitation_ttl_days, merged.max_attachment_mb, merged.reminder_schedule_days,
      merged.otp_whatsapp_enabled ? 1 : 0, merged.campaign_whatsapp_enabled ? 1 : 0, merged.updated_at);
  return getSettings();
}

export function listTerms() { return db().prepare('SELECT * FROM account_confirmation_terms ORDER BY id DESC').all(); }
export function getActiveTerms(language = 'en') { return db().prepare('SELECT * FROM account_confirmation_terms WHERE active = 1 AND language = ? ORDER BY id DESC LIMIT 1').get(language) || null; }
export function getTermsById(id) { return db().prepare('SELECT * FROM account_confirmation_terms WHERE id = ?').get(id) || null; }
export function createTerms(t) {
  const ts = now();
  if (t.active) db().prepare('UPDATE account_confirmation_terms SET active = 0 WHERE language = ?').run(t.language || 'en');
  const info = db().prepare(`INSERT INTO account_confirmation_terms (title, version, language, content, content_hash, effective_date, expiry_date, approved_by, legal_review_status, active, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(t.title, t.version, t.language || 'en', t.content, t.contentHash, t.effectiveDate || null, t.expiryDate || null, t.approvedBy || null, t.legalReviewStatus || 'unreviewed', t.active ? 1 : 0, ts, ts);
  return info.lastInsertRowid;
}

export function insertSnapshot(s) {
  const info = db().prepare(`INSERT INTO account_statement_snapshots
    (statement_number, firm, retailer_ledger_name, retailer_id, period_start, period_end, cutoff_date, cutoff_time, source_sync_captured_at, source_sync_age_hours,
     opening_balance_paise, closing_balance_paise, total_debit_paise, total_credit_paise, entry_count, content_hash, pdf_path, pdf_hash, pdf_r2_key, generated_by, generated_at, status, supersedes_id, stale_override_reason)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(s.statementNumber, s.firm, s.retailerLedgerName, s.retailerId, s.periodStart || null, s.periodEnd || null, s.cutoffDate, s.cutoffTime, s.sourceSyncCapturedAt || null, s.sourceSyncAgeHours ?? null,
      s.openingBalancePaise, s.closingBalancePaise, s.totalDebitPaise || 0, s.totalCreditPaise || 0, s.entryCount || 0, s.contentHash, s.pdfPath || null, s.pdfHash || null, s.pdfR2Key || null,
      s.generatedBy, s.generatedAt || now(), s.status || 'active', s.supersedesId || null, s.staleOverrideReason || null);
  if (s.supersedesId) db().prepare(`UPDATE account_statement_snapshots SET status = 'superseded' WHERE id = ?`).run(s.supersedesId);
  return info.lastInsertRowid;
}
export function getSnapshot(id) { return db().prepare('SELECT * FROM account_statement_snapshots WHERE id = ?').get(id) || null; }
export function updateSnapshotPdfMeta(id, pdfPath, pdfHash) { db().prepare('UPDATE account_statement_snapshots SET pdf_path=?, pdf_hash=? WHERE id=?').run(pdfPath, pdfHash, id); }
export function listSnapshotsForRetailer(firm, retailerLedgerName) { return db().prepare('SELECT * FROM account_statement_snapshots WHERE firm = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) ORDER BY generated_at DESC').all(firm, shopNamesJson(firm, retailerLedgerName)); }
export function insertEntries(snapshotId, entries) {
  const stmt = db().prepare(`INSERT INTO account_statement_entries (snapshot_id, seq, entry_date, voucher_type, voucher_number, description, debit_paise, credit_paise, running_balance_paise) VALUES (?,?,?,?,?,?,?,?,?)`);
  const tx = db().transaction((rows) => { for (const e of rows) stmt.run(snapshotId, e.seq, e.entryDate, e.voucherType || null, e.voucherNumber || null, e.description || null, e.debitPaise || 0, e.creditPaise || 0, e.runningBalancePaise); });
  tx(entries);
}
export function listEntries(snapshotId) { return db().prepare('SELECT * FROM account_statement_entries WHERE snapshot_id = ? ORDER BY seq').all(snapshotId); }
export function nextStatementSequence(firm) {
  const row = db().prepare(`SELECT COUNT(*) c FROM account_statement_snapshots WHERE firm = ?`).get(firm);
  return (row?.c || 0) + 1;
}

export function createCampaign(c) {
  const ts = now();
  const info = db().prepare(`INSERT INTO account_confirmation_campaigns (name, firm, cutoff_date, filter_json, channel, reminder_schedule_json, expiry_date, owner, status, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(c.name, c.firm, c.cutoffDate, JSON.stringify(c.filter || {}), c.channel || 'whatsapp', JSON.stringify(c.reminderSchedule || [3, 7, 14]), c.expiryDate || null, c.owner || null, c.status || 'Draft', c.createdBy || null, ts, ts);
  return info.lastInsertRowid;
}
export function listCampaigns(firm) { return firm ? db().prepare('SELECT * FROM account_confirmation_campaigns WHERE firm = ? ORDER BY id DESC').all(firm) : db().prepare('SELECT * FROM account_confirmation_campaigns ORDER BY id DESC').all(); }
export function getCampaign(id) { return db().prepare('SELECT * FROM account_confirmation_campaigns WHERE id = ?').get(id) || null; }
export function updateCampaignStatus(id, status) { db().prepare('UPDATE account_confirmation_campaigns SET status=?, updated_at=? WHERE id=?').run(status, now(), id); }

export function createRequest(r) {
  const ts = now();
  const info = db().prepare(`INSERT INTO account_confirmation_requests
    (campaign_id, firm, retailer_ledger_name, retailer_id, snapshot_id, status, invitation_token_hash, invitation_expires_at, phone_normalized, channel, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(r.campaignId || null, r.firm, r.retailerLedgerName, r.retailerId, r.snapshotId, r.status || 'Draft', r.invitationTokenHash || null, r.invitationExpiresAt || null, r.phoneNormalized || null, r.channel || null, r.createdBy || null, ts, ts);
  return info.lastInsertRowid;
}
export function getRequest(id) { return db().prepare('SELECT * FROM account_confirmation_requests WHERE id = ?').get(id) || null; }
export function rotateInvitationToken(id, tokenHash, expiresAt) {
  db().prepare('UPDATE account_confirmation_requests SET invitation_token_hash=?, invitation_expires_at=?, updated_at=? WHERE id=?').run(tokenHash, expiresAt, now(), id);
  return getRequest(id);
}
export function getRequestByTokenHash(hash) { return db().prepare(`SELECT * FROM account_confirmation_requests WHERE invitation_token_hash = ?`).get(hash) || null; }
export function listLatestRequestPerRetailer(firm) {
  const rows = listRequests({ firm });
  const seen = new Set();
  const latest = [];
  for (const r of rows) {
    const shop = `${r.firm}::${shopKey(r.firm)(r.retailer_ledger_name)}`;
    if (seen.has(shop)) continue;
    seen.add(shop);
    latest.push(r);
  }
  return latest;
}
export function listRequests({ firm, status, retailerLedgerName } = {}) {
  let sql = 'SELECT * FROM account_confirmation_requests WHERE 1=1';
  const params = [];
  if (firm && firm !== '__combined__') { sql += ' AND firm = ?'; params.push(firm); }
  if (status) { sql += ' AND status = ?'; params.push(status); }
  if (retailerLedgerName) { sql += ' AND retailer_ledger_name IN (SELECT value FROM json_each(?))'; params.push(shopNamesJson(firm, retailerLedgerName)); }
  sql += ' ORDER BY created_at DESC, id DESC';
  return db().prepare(sql).all(...params);
}
const OPEN_STATUSES = ['Draft', 'Sent', 'Viewed'];
export function getOpenRequestForRetailer(firm, retailerLedgerName) {
  const placeholders = OPEN_STATUSES.map(() => '?').join(',');
  return db().prepare(`SELECT * FROM account_confirmation_requests WHERE firm = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) AND status IN (${placeholders}) ORDER BY created_at DESC LIMIT 1`)
    .get(firm, shopNamesJson(firm, retailerLedgerName), ...OPEN_STATUSES) || null;
}
export function listRequestsForCampaign(campaignId) { return db().prepare('SELECT * FROM account_confirmation_requests WHERE campaign_id = ? ORDER BY created_at DESC').all(campaignId); }
export function listRequestsByPhone(phoneNormalized, limit = 20) {
  return db().prepare('SELECT * FROM account_confirmation_requests WHERE phone_normalized = ? ORDER BY created_at DESC LIMIT ?').all(phoneNormalized, limit);
}
export function listOpenRequests(opts = {}) {
  const { firm } = opts;
  const placeholders = OPEN_STATUSES.map(() => '?').join(',');
  let sql = `SELECT * FROM account_confirmation_requests WHERE status IN (${placeholders})`;
  const params = [...OPEN_STATUSES];
  if (firm && firm !== '__combined__') { sql += ' AND firm = ?'; params.push(firm); }
  if ('campaignId' in opts) {
    if (opts.campaignId == null) { sql += ' AND campaign_id IS NULL'; }
    else { sql += ' AND campaign_id = ?'; params.push(opts.campaignId); }
  }
  return db().prepare(sql).all(...params);
}
export function updateRequest(id, patch) {
  const cur = getRequest(id);
  if (!cur) return null;
  const merged = { ...cur, ...patch, updated_at: now() };
  db().prepare(`UPDATE account_confirmation_requests SET status=?, sent_at=?, delivered_at=?, viewed_at=?, otp_verified_at=?, resolved_at=?,
    last_reminder_at=?, reminder_count=?, assigned_accountant=?, priority=?, updated_at=? WHERE id=?`)
    .run(merged.status, merged.sent_at, merged.delivered_at, merged.viewed_at, merged.otp_verified_at, merged.resolved_at,
      merged.last_reminder_at, merged.reminder_count, merged.assigned_accountant, merged.priority, merged.updated_at, id);
  return getRequest(id);
}

export function createOtpChallenge(o) {
  const info = db().prepare(`INSERT INTO account_otp_challenges (request_id, phone_normalized, purpose, otp_hash, max_attempts, expires_at, provider_status, dev_mode_code, created_at, ip_address)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(o.requestId || null, o.phoneNormalized, o.purpose, o.otpHash, o.maxAttempts || 5, o.expiresAt, o.providerStatus || null, o.devModeCode || null, now(), o.ipAddress || null);
  return info.lastInsertRowid;
}
export function getOtpChallenge(id) { return db().prepare('SELECT * FROM account_otp_challenges WHERE id = ?').get(id) || null; }
export function latestOtpChallenge(phoneNormalized, purpose) { return db().prepare('SELECT * FROM account_otp_challenges WHERE phone_normalized = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1').get(phoneNormalized, purpose) || null; }
export function incrementOtpAttempts(id) { db().prepare('UPDATE account_otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(id); }
export function markOtpVerified(id) { db().prepare('UPDATE account_otp_challenges SET verified_at = ?, consumed = 1 WHERE id = ?').run(now(), id); }
export function countOtpToday(phoneNormalized) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return db().prepare('SELECT COUNT(*) c FROM account_otp_challenges WHERE phone_normalized = ? AND created_at > ?').get(phoneNormalized, since).c;
}

export function createSession(s) {
  const info = db().prepare(`INSERT INTO account_portal_sessions (request_id, session_token_hash, phone_normalized, retailer_id, created_at, expires_at, ip_address, user_agent)
    VALUES (?,?,?,?,?,?,?,?)`).run(s.requestId, s.sessionTokenHash, s.phoneNormalized, s.retailerId, now(), s.expiresAt, s.ipAddress || null, s.userAgent || null);
  return info.lastInsertRowid;
}
export function getSessionByHash(hash) { return db().prepare('SELECT * FROM account_portal_sessions WHERE session_token_hash = ?').get(hash) || null; }
export function revokeSession(id) { db().prepare('UPDATE account_portal_sessions SET revoked_at = ? WHERE id = ?').run(now(), id); }

export function insertAcceptance(a) {
  const info = db().prepare(`INSERT INTO account_confirmation_acceptances
    (request_id, snapshot_id, response_type, confirmed_amount_paise, disputed_amount_paise, terms_id, terms_content_hash,
     authorized_name, authorized_designation, authority_declaration, authorized_mobile, authorized_email, gstin_confirmation, ip_address, user_agent, device_id, accepted_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(a.requestId, a.snapshotId, a.responseType, a.confirmedAmountPaise ?? null, a.disputedAmountPaise ?? null, a.termsId, a.termsContentHash,
      a.authorizedName, a.authorizedDesignation, a.authorityDeclaration || null, a.authorizedMobile || null, a.authorizedEmail || null, a.gstinConfirmation || null,
      a.ipAddress || null, a.userAgent || null, a.deviceId || null, now());
  return info.lastInsertRowid;
}
export function getAcceptance(id) { return db().prepare('SELECT * FROM account_confirmation_acceptances WHERE id = ?').get(id) || null; }
export function listAcceptancesForRequest(requestId) { return db().prepare('SELECT * FROM account_confirmation_acceptances WHERE request_id = ? ORDER BY accepted_at DESC').all(requestId); }

export function createDispute(d) {
  const ts = now();
  const info = db().prepare(`INSERT INTO account_confirmation_disputes (request_id, acceptance_id, scope, status, created_at, updated_at) VALUES (?,?,?,?,?,?)`)
    .run(d.requestId, d.acceptanceId || null, d.scope, 'Open', ts, ts);
  return info.lastInsertRowid;
}
export function getDispute(id) { return db().prepare('SELECT * FROM account_confirmation_disputes WHERE id = ?').get(id) || null; }
export function listDisputes({ firm, status } = {}) {
  let sql = `SELECT d.*, r.firm, r.retailer_ledger_name FROM account_confirmation_disputes d JOIN account_confirmation_requests r ON r.id = d.request_id WHERE 1=1`;
  const params = [];
  if (firm && firm !== '__combined__') { sql += ' AND r.firm = ?'; params.push(firm); }
  if (status) { sql += ' AND d.status = ?'; params.push(status); }
  sql += ' ORDER BY d.created_at DESC';
  return db().prepare(sql).all(...params);
}
export function updateDisputeStatus(id, status) { db().prepare('UPDATE account_confirmation_disputes SET status=?, updated_at=? WHERE id=?').run(status, now(), id); }

export function insertDisputeItem(i) {
  const info = db().prepare(`INSERT INTO account_dispute_items (dispute_id, entry_id, category, disputed_amount_paise, expected_amount_paise, explanation, payment_date, payment_mode, reference, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(i.disputeId, i.entryId || null, i.category, i.disputedAmountPaise ?? null, i.expectedAmountPaise ?? null, i.explanation || null, i.paymentDate || null, i.paymentMode || null, i.reference || null, now());
  return info.lastInsertRowid;
}
export function listDisputeItems(disputeId) { return db().prepare('SELECT * FROM account_dispute_items WHERE dispute_id = ?').all(disputeId); }

export function insertAttachment(a) {
  const info = db().prepare(`INSERT INTO account_dispute_attachments (dispute_id, dispute_item_id, original_file_name, stored_path, mime_type, size_bytes, uploaded_by_type, uploaded_by, uploaded_at)
    VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(a.disputeId, a.disputeItemId || null, a.originalFileName || null, a.storedPath, a.mimeType || null, a.sizeBytes || null, a.uploadedByType, a.uploadedBy || null, now());
  return info.lastInsertRowid;
}
export function listAttachments(disputeId) { return db().prepare('SELECT * FROM account_dispute_attachments WHERE dispute_id = ?').all(disputeId); }
export function getAttachment(id) { return db().prepare('SELECT * FROM account_dispute_attachments WHERE id = ?').get(id) || null; }

export function insertReconciliationAction(a) {
  const info = db().prepare(`INSERT INTO account_reconciliation_actions (request_id, dispute_id, action, note, assigned_to, performed_by, performed_at) VALUES (?,?,?,?,?,?,?)`)
    .run(a.requestId, a.disputeId || null, a.action, a.note || null, a.assignedTo || null, a.performedBy, now());
  return info.lastInsertRowid;
}
export function listReconciliationActions(requestId) { return db().prepare('SELECT * FROM account_reconciliation_actions WHERE request_id = ? ORDER BY performed_at').all(requestId); }

export function logCommunication(c) {
  const info = db().prepare(`INSERT INTO account_communication_logs (request_id, channel, template, recipient, status, provider_message_id, error, sent_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(c.requestId || null, c.channel, c.template || null, c.recipient || null, c.status, c.providerMessageId || null, c.error || null, now());
  return info.lastInsertRowid;
}
export function listCommunications(requestId) { return db().prepare('SELECT * FROM account_communication_logs WHERE request_id = ? ORDER BY sent_at DESC').all(requestId); }

export function getLastAuditEvent() { return db().prepare('SELECT * FROM account_confirmation_audit_events ORDER BY id DESC LIMIT 1').get() || null; }
export function insertAuditEvent(e) {
  const info = db().prepare(`INSERT INTO account_confirmation_audit_events (prev_event_hash, event_hash, statement_id, actor_type, actor_id, action, metadata_json, source_ip, request_id, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(e.prevEventHash || null, e.eventHash, e.statementId || null, e.actorType, e.actorId || null, e.action, JSON.stringify(e.metadata ?? null), e.sourceIp || null, e.requestId || null, e.createdAt || now());
  return info.lastInsertRowid;
}

export function appendAuditEvent({ requestId, actorType, actorId, action, metadata, statementId, sourceIp }) {
  const txn = db().transaction(() => {
    const prev = db().prepare('SELECT * FROM account_confirmation_audit_events ORDER BY id DESC LIMIT 1').get() || null;
    const createdAt = now();
    const payload = { requestId: requestId != null ? String(requestId) : null, actorType, actorId: actorId || null, action, metadata: metadata ?? null, createdAt };
    const eventHash = sha256Hex((prev?.event_hash || '') + JSON.stringify(payload));
    const info = db().prepare(`INSERT INTO account_confirmation_audit_events (prev_event_hash, event_hash, statement_id, actor_type, actor_id, action, metadata_json, source_ip, request_id, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(prev?.event_hash || null, eventHash, statementId || null, actorType, actorId || null, action, JSON.stringify(metadata ?? null), sourceIp || null, payload.requestId, createdAt);
    return { id: info.lastInsertRowid, prevEventHash: prev?.event_hash || null, eventHash, createdAt };
  });
  return txn.immediate();
}

export function listAuditEvents(requestId) { return db().prepare('SELECT * FROM account_confirmation_audit_events WHERE request_id = ? ORDER BY id').all(String(requestId)); }
export function listAllAuditEvents() { return db().prepare('SELECT * FROM account_confirmation_audit_events ORDER BY id').all(); }
