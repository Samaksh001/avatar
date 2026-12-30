import { DurableObject } from 'cloudflare:workers';
import { companyIdFromName, constantTimeEqual, safeSegment, verifyBridgeSignature } from '../../shared/bridgeProtocol.mjs';
import { createDoSqliteCompat } from '../../shared/doSqliteCompat.mjs';
import * as Iam from '../../../server/lib/iamDirectory.mjs';
import * as Perm from '../../../server/lib/permissions.mjs';
import * as RetailerStore from '../../../server/lib/retailerStore.mjs';
import * as PI from '../../../server/lib/productIntelligence.mjs';
import * as Pricing from '../../../server/lib/pricing/engine.mjs';
import { applyMapping as pricingApplyMapping, suggestColumnMapping as pricingSuggestColumnMapping, requiredFields as pricingRequiredFields, allMappableFields as pricingAllMappableFields } from '../../../server/lib/pricing/importParserCore.mjs';
import { runLocalActionAndAwait } from './localActionSyncBridge.mjs';
import * as AcctConfirm from '../../../server/lib/account-confirmation/accountConfirmationStore.mjs';
import { genCode, hashSecret, verifySecret, requireVerifiedPhoneChallenge } from '../../../server/lib/account-confirmation/otpVerificationCore.mjs';
import { maskPhone } from '../../../server/lib/account-confirmation/publicPortalCore.mjs';
import * as SmsProvider from '../../../server/lib/smsProviderCore.mjs';
import { normalizePhone } from '../../../server/lib/whatsappIdentity.mjs';
const PHONE_FIRST_PURPOSE = 'phone_first_portal';
import { sha256Hex } from '../../shared/syncSha256.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedCombinedWarehouses } from '../../../server/lib/warehouseRuntime.mjs';
import { IDENTITY_SYNC_SCHEMA_VERSION, IDENTITY_SYNC_TABLES, IDENTITY_SYNC_TABLE_COLUMNS } from './identitySyncSchema.mjs';
import { stableSha256 } from './canonicalJson.mjs';
import { isChatReadPath, isChatWritePath, queryChatRead, queryChatWrite, getChatAttachment } from './chatAdapter.mjs';
import { putFile, getFile } from './fileStore.mjs';

const MAX_LEGACY_SYNC_CHUNK_ROWS = 5_000;
const MAX_LEGACY_SYNC_MANIFEST_CHUNKS = 20_000;
const SYNC_HASH = /^[a-f0-9]{64}$/i;
const quote = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`;
const stageTable = (table) => `_legacy_stage_${table}`;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SESSION_SECONDS = 12 * 60 * 60;
const PENDING_MFA_SECONDS = 15 * 60;
const INVITE_SECONDS = 7 * 24 * 60 * 60;
const MOBILE_REFRESH_SECONDS = 30 * 24 * 60 * 60;
const ENROLL_SECONDS = 10 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_ATTEMPTS = 5;
const PBKDF2_ITERATIONS = 100_000;
const PRICING_WAREHOUSE_PATHS = new Set([
  '/api/pricing/firms', '/api/pricing/overview', '/api/pricing/matching', '/api/pricing/matching/candidates', '/api/pricing/matching/save',
  '/api/pricing/coverage-gaps', '/api/pricing/price-list', '/api/pricing/profitability-all', '/api/pricing/workbook',
  '/api/pricing/costs', '/api/pricing/margins', '/api/pricing/profitability', '/api/pricing/simulate',
  '/api/pricing/suggestions', '/api/pricing/approval', '/api/pricing/competitors/comparison', '/api/pricing/diagnostics',
]);
const PRICING_METADATA_PATHS = new Set([
  '/api/pricing/versions', '/api/pricing/versions/detail', '/api/pricing/versions/activate', '/api/pricing/versions/archive', '/api/pricing/versions/duplicate', '/api/pricing/versions/compare',
  '/api/pricing/price-lists', '/api/pricing/price-list/import',
  '/api/pricing/workbook/save', '/api/pricing/workbook/columns', '/api/pricing/workbook/columns/add', '/api/pricing/workbook/columns/rename', '/api/pricing/workbook/columns/delete', '/api/pricing/workbook/columns/reorder',
  '/api/pricing/workbook/rows/add', '/api/pricing/workbook/rows/delete', '/api/pricing/workbook/rows/duplicate', '/api/pricing/workbook/bulk-apply',
  '/api/pricing/rows/lock', '/api/pricing/rows/unlock', '/api/pricing/locks', '/api/pricing/audit-log',
  '/api/pricing/suggestions', '/api/pricing/approval',
  '/api/pricing/competitors', '/api/pricing/competitors/delete',
  '/api/pricing/cost-settings', '/api/pricing/help',
  '/api/pricing/column-map',
]);
const PRICING_IMPORT_PATHS = new Set(['/api/pricing/import/sheets', '/api/pricing/import/sheet']);
const ACCOUNT_CONFIRMATION_METADATA_PATHS = new Set(['/api/account-confirmation/settings', '/api/account-confirmation/terms']);
const ROLES = new Set(['owner', 'admin', 'member', 'viewer']);
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const nowIso = () => new Date().toISOString();
const nowSeconds = () => Math.floor(Date.now() / 1000);
const bytesToHex = (bytes) => Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
const b64url = (bytes) => { let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''); };
const unb64url = (value) => { const text = String(value || ''); return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - text.length % 4) % 4)), (char) => char.charCodeAt(0)); };
const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
const fail = (message, status = 400) => { const error = new Error(message); error.status = status; throw error; };
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const bad = (error, status) => json({ ok: false, error }, status);
const cookie = (token, age = SESSION_SECONDS) => `__Host-avatar_native=${encodeURIComponent(token)}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const clearCookie = () => '__Host-avatar_native=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict';
const hiddenCompanyIds = (env) => new Set(String(env?.NATIVE_HIDDEN_COMPANY_IDS || '').split(/[\s,]+/).filter(Boolean));
const publicUser = (row) => ({ id: row.user_id, companyId: row.company_id, email: row.email, name: row.display_name, mobile: row.mobile || null, role: row.role, status: row.status, mfaEnabled: !!row.mfa_enabled, mfaExempt: !!row.mfa_exempt, replacementRole: row.replacement_role || null, replacementCompany: row.replacement_company || null, serviceRole: row.service_role || null, serviceCentreId: row.service_centre_id ?? null, lastLoginAt: row.last_login_at || null, createdAt: row.created_at });
function mobilePermissionsForRole(role) {
  if (role === 'owner' || role === 'admin') return ['manage_users', 'manage_devices', 'view_audit', 'create_tickets', 'update_tickets', 'approve_replacements'];
  if (role === 'member') return ['create_tickets', 'update_tickets'];
  return ['view_only'];
}

function readCookie(request) {
  const match = String(request.headers.get('cookie') || '').match(/(?:^|;\s*)__Host-avatar_native=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}
function readBearer(request) {
  const header = request.headers.get('authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== request.headers.get('x-avatar-public-origin')) fail('Cross-origin mutation is not allowed', 403);
}
async function readJson(request, maximum = 64 * 1024) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maximum) fail('Request payload too large', 413);
  const raw = await request.text();
  if (encoder.encode(raw).byteLength > maximum) fail('Request payload too large', 413);
  try { return JSON.parse(raw || '{}'); } catch { fail('Invalid JSON'); }
}
async function sha256(value) { return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof value === 'string' ? encoder.encode(value) : value))); }
function companyId(value) {
  const text = String(value || '').trim();
  if (text === '__combined__') return text;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(text) && /[A-Za-z0-9]/.test(text)) return companyIdFromName(text);
  return safeSegment(text, 'company id');
}
function email(value) { const result = String(value || '').trim().toLowerCase(); const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(result) && result.length <= 254; const isUsername = /^[a-z0-9][a-z0-9._-]{2,63}$/.test(result); if (!isEmail && !isUsername) fail('Enter an email address or a username (letters, numbers, dots)'); return result; }
function displayName(value) { const result = String(value || '').trim(); if (result.length < 2 || result.length > 120) fail('Name must contain 2-120 characters'); return result; }
function password(value) { const result = String(value || ''); if (result.length < 6 || result.length > 256) fail('Password must be at least 6 characters'); return result; }
function requireRole(ctx, ...roles) { if (!ctx) fail('Authentication required', 401); if (!roles.includes(ctx.role)) fail('Not permitted', 403); }
function base32(bytes) { let bits = 0; let current = 0; let result = ''; for (const byte of bytes) { current = (current << 8) | byte; bits += 8; while (bits >= 5) { result += BASE32[(current >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) result += BASE32[(current << (5 - bits)) & 31]; return result; }
function unbase32(value) { let bits = 0; let current = 0; const bytes = []; for (const char of String(value || '').replace(/[\s=]/g, '').toUpperCase()) { const index = BASE32.indexOf(char); if (index < 0) fail('Invalid TOTP secret', 500); current = (current << 5) | index; bits += 5; if (bits >= 8) { bytes.push((current >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(bytes); }
async function totp(secret, at = nowSeconds()) { const data = new Uint8Array(8); let counter = Math.floor(at / 30); for (let i = 7; i >= 0; i -= 1) { data[i] = counter & 255; counter = Math.floor(counter / 256); } const key = await crypto.subtle.importKey('raw', unbase32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']); const hash = new Uint8Array(await crypto.subtle.sign('HMAC', key, data)); const offset = hash[hash.length - 1] & 15; const value = ((hash[offset] & 127) << 24) | ((hash[offset + 1] & 255) << 16) | ((hash[offset + 2] & 255) << 8) | (hash[offset + 3] & 255); return String(value % 1_000_000).padStart(6, '0'); }
async function validTotp(secret, code) { const wanted = String(code || '').replace(/\s/g, ''); return /^\d{6}$/.test(wanted) && (constantTimeEqual(await totp(secret, nowSeconds() - 30), wanted) || constantTimeEqual(await totp(secret), wanted) || constantTimeEqual(await totp(secret, nowSeconds() + 30), wanted)); }

async function passwordHash(value, salt = randomToken(18)) { const key = await crypto.subtle.importKey('raw', encoder.encode(password(value)), 'PBKDF2', false, ['deriveBits']); const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: encoder.encode(salt), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, key, 256); return { salt, hash: bytesToHex(new Uint8Array(bits)) }; }
async function passwordMatches(value, hash, salt) {
  try { return constantTimeEqual((await passwordHash(value, salt)).hash, String(hash || '')); }
  catch { return false; }
}
async function encryptionKey(secret, purpose) { if (!secret) fail('Identity encryption secret is not configured', 503); return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encoder.encode(`${purpose}:${secret}`)), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']); }
async function seal(value, secret, purpose) { const iv = crypto.getRandomValues(new Uint8Array(12)); const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(secret, purpose), encoder.encode(value)); return `${b64url(iv)}.${b64url(new Uint8Array(cipher))}`; }
async function open(value, secret, purpose) { const [iv, cipher] = String(value || '').split('.'); if (!iv || !cipher) fail('Stored identity data is invalid', 500); try { return decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(iv) }, await encryptionKey(secret, purpose), unb64url(cipher))); } catch { fail('Stored identity data cannot be decrypted', 500); } }

export class AvatarIdentityStore extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.ctx = ctx; this.env = env; this.db = createDoSqliteCompat(ctx.storage); }
  assertEdge(request) { if (!this.env.NATIVE_EDGE_SHARED_SECRET || !constantTimeEqual(request.headers.get('x-avatar-edge-authorization'), this.env.NATIVE_EDGE_SHARED_SECRET)) fail('Internal authorization failed', 401); }
  ensureSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS native_companies (company_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','disabled')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      -- Distinct from native_companies above (that one is the native-
      -- platform login/bootstrap registry). This is a lightweight "which
      -- company Durable Objects actually exist" registry, populated by
      -- AvatarCompanyHotStore itself the first time its hot sync commits
      -- (see hotStore.mjs's commit()). Needed for Account Confirmation's
      -- PUBLIC token/phone routes, which have no firm parameter in the
      -- request at all (a retailer arrives via an SMS link or types their
      -- own phone number, with no company selected first) -- resolving
      -- which company DO owns a given token/phone means trying each known
      -- company DO in turn, and this is the only source of truth for
      -- "which ones exist."
      CREATE TABLE IF NOT EXISTS hot_companies (company_id TEXT PRIMARY KEY, company_name TEXT NOT NULL, shard_id INTEGER, registered_at TEXT NOT NULL);
      -- Which company carries on which when Tally starts new books (a yearly
      -- split, 11 Oct 2026): newer company -> the one it continues, as the
      -- office PC works it out from the books (company-lineage bridge route).
      CREATE TABLE IF NOT EXISTS company_lineage (company_id TEXT PRIMARY KEY, continues_from TEXT NOT NULL, updated_at TEXT NOT NULL);
      -- Global opaque-id/token -> companyId routing registry (2026-08-15).
      -- kind namespaces the id space (e.g. 'acct-confirm-request',
      -- 'acct-confirm-snapshot'); key_hash is sha256(kind + ':' + rawId) for
      -- token-shaped values (invitation tokens, OTP session ids) and the raw
      -- numeric id string for plain auto-increment ids (no confidentiality
      -- need, hashing would just add a lookup step for nothing). One entry
      -- per id, written once at creation time by the owning company DO.
      CREATE TABLE IF NOT EXISTS public_id_registry (kind TEXT NOT NULL, key_hash TEXT NOT NULL, company_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (kind, key_hash));
      CREATE TABLE IF NOT EXISTS native_users (user_id TEXT PRIMARY KEY, company_id TEXT NOT NULL, email TEXT NOT NULL, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','admin','member','viewer')), status TEXT NOT NULL CHECK(status IN ('active','disabled')), mfa_enabled INTEGER NOT NULL DEFAULT 0, mfa_secret_ciphertext TEXT, mfa_pending_ciphertext TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_login_at TEXT, UNIQUE(company_id,email));
      CREATE INDEX IF NOT EXISTS idx_native_users_company ON native_users(company_id,status);
      CREATE TABLE IF NOT EXISTS native_sessions (session_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, csrf_token TEXT NOT NULL, mfa_verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at INTEGER NOT NULL, last_seen_at TEXT NOT NULL, user_agent TEXT NOT NULL DEFAULT '', ip_hash TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS native_mobile_refresh_tokens (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, company_id TEXT NOT NULL, session_hash TEXT NOT NULL, created_at TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS native_login_attempts (attempt_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, first_attempt_at INTEGER NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS native_invites (invite_id TEXT PRIMARY KEY, company_id TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','member','viewer')), token_hash TEXT NOT NULL UNIQUE, created_by_user_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','accepted','revoked','expired')), expires_at INTEGER NOT NULL, created_at TEXT NOT NULL, accepted_at TEXT);
      CREATE TABLE IF NOT EXISTS native_devices (device_id TEXT PRIMARY KEY, company_id TEXT NOT NULL, display_name TEXT NOT NULL, secret_ciphertext TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','disabled')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_heartbeat_at TEXT);
      CREATE TABLE IF NOT EXISTS native_device_enrollment_codes (enrollment_id TEXT PRIMARY KEY, company_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, created_by_user_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','used','revoked','expired')), expires_at INTEGER NOT NULL, created_at TEXT NOT NULL, used_at TEXT, used_by_device_id TEXT);
      CREATE TABLE IF NOT EXISTS native_device_replay_nonces (nonce TEXT PRIMARY KEY, device_id TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS native_audit_events (event_id TEXT PRIMARY KEY, company_id TEXT, user_id TEXT, event_type TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL);
    `);
    this.ensureLegacyIamSchema();
    this.ensureLegacySyncSchema();
    this.ensureChatSchema();
    this.ensureApplicationMetadataSchema();
    this.ensureAccountConfirmationMetadataSchema();
  }
  ensureAccountConfirmationMetadataSchema() {
    this.db.exec(`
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
        otp_whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
        campaign_whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT
      );
      CREATE TABLE IF NOT EXISTS account_confirmation_terms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT, version TEXT, language TEXT NOT NULL DEFAULT 'en',
        content TEXT NOT NULL, content_hash TEXT,
        effective_date TEXT, expiry_date TEXT, approved_by TEXT,
        legal_review_status TEXT NOT NULL DEFAULT 'unreviewed',
        active INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      -- account_otp_challenges (2026-08-20, phone-first portal): this DO's
      -- OWN copy, same DDL as hotStore.mjs's -- NOT for company-scoped
      -- token-first challenges (those stay in their owning company DO, via
      -- hotStore.mjs's existing table), only for the phone-first flow's
      -- genuinely company-less challenges (identityStore.mjs's
      -- phonePortalOtpRequest/Verify), which have nowhere else to live.
      -- Hit the SAME "accountConfirmationStore.mjs's db() singleton only
      -- self-initializes once per Worker isolate" gap this method's own
      -- header already documents for settings/terms -- found via a real
      -- multi-company test (company A's snapshot write was the first-ever
      -- AcctConfirm.db() call in the isolate, so its lazy ensureSchema()
      -- only ever ran against company A's storage, never this DO's).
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
    `);
    if (!this.db.prepare('SELECT id FROM account_confirmation_settings WHERE id = 1').get()) {
      this.db.prepare('INSERT INTO account_confirmation_settings (id, updated_at) VALUES (1, ?)').run(nowIso());
    }
  }
  ensureApplicationMetadataSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS score_weights (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        weights_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by TEXT
      );
      CREATE TABLE IF NOT EXISTS classification_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        rule_name TEXT NOT NULL,
        field TEXT NOT NULL,
        operator TEXT NOT NULL,
        value TEXT NOT NULL,
        result TEXT NOT NULL,
        active INTEGER DEFAULT 1,
        created_at TEXT
      );
    `);
  }
  ensureChatSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chat_conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK (kind IN ('direct','group')),
        title TEXT, created_by INTEGER NOT NULL, dm_key TEXT, archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_dm_key ON chat_conversations(dm_key) WHERE dm_key IS NOT NULL;
      CREATE TABLE IF NOT EXISTS chat_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
        last_read_message_id INTEGER NOT NULL DEFAULT 0, joined_at TEXT NOT NULL, left_at TEXT,
        UNIQUE (conversation_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL, sender_id INTEGER NOT NULL,
        kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','image','payment','system')), body TEXT,
        attachment_path TEXT, attachment_name TEXT, attachment_mime TEXT, attachment_size INTEGER,
        reply_to_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_conv ON chat_messages(conversation_id, id);
      CREATE TABLE IF NOT EXISTS chat_payment_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL UNIQUE, firm TEXT,
        retailer_ledger_name TEXT, amount REAL, mode TEXT, reference TEXT, collected_on TEXT,
        status TEXT NOT NULL DEFAULT 'reported' CHECK (status IN ('reported','acknowledged','recorded','disputed')),
        status_by INTEGER, status_note TEXT, status_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chat_payment_status ON chat_payment_reports(status);
    `);
  }
  chatActor(ctx) {
    const legacy = this.resolveLegacyIdentity(ctx.email);
    return legacy ? { id: legacy.legacyId, name: legacy.legacyName, role: legacy.legacyRole } : null;
  }
  async chatRead(request, url) {
    const ctx = await this.context(request);
    if (!ctx) return bad('Authentication required', 401);
    const user = this.chatActor(ctx);
    if (!user && url.pathname === '/api/chat/unread') return json({ ok: true, unread: 0 });
    if (!user) return bad('No linked staff account for this session', 403);
    return withScopedMetaDb(this.db, () => {
      const result = queryChatRead({ pathname: url.pathname, query: Object.fromEntries(url.searchParams), user });
      if (result === undefined) return bad('Not found', 404);
      return json({ ok: true, ...result });
    });
  }
  async chatWrite(request, pathname) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) return bad('Authentication required', 401);
    const user = this.chatActor(ctx);
    if (!user) return bad('No linked staff account for this session', 403);
    const body = await request.json();
    return withScopedMetaDb(this.db, () => {
      const result = queryChatWrite({ pathname, body, user });
      if (result === undefined) return bad('Not found', 404);
      return json(result);
    });
  }
  async chatAttachmentWrite(request, pathname) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) return bad('Authentication required', 401);
    const user = this.chatActor(ctx);
    if (!user) return bad('No linked staff account for this session', 403);
    const formData = await request.formData();
    const file = formData.get('photo');
    let attachment = null;
    if (file instanceof File && file.size > 0) {
      const MAX_CHAT_PHOTO_BYTES = 15 * 1024 * 1024;
      if (file.size > MAX_CHAT_PHOTO_BYTES) return bad(`File is ${(file.size / 1024 / 1024).toFixed(2)}MB, larger than the ${(MAX_CHAT_PHOTO_BYTES / 1024 / 1024).toFixed(0)}MB limit.`, 413);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const stored = await putFile(this.env.AVATAR_FILES, { companyId: 'global-chat', category: 'chat-attachments', objectId: crypto.randomUUID(), filename: file.name || 'photo', mimeType: file.type || 'application/octet-stream', bytes });
      attachment = { path: stored.key, name: file.name || 'photo', mime: file.type || 'application/octet-stream', size: stored.size };
    }
    const body = {
      body: formData.get('body') ?? undefined, replyToId: formData.get('replyToId') ?? undefined,
      firm: formData.get('firm') ?? undefined, retailer: formData.get('retailer') ?? undefined,
      amount: formData.get('amount') ?? undefined, mode: formData.get('mode') ?? undefined,
      reference: formData.get('reference') ?? undefined, collectedOn: formData.get('collectedOn') ?? undefined,
      attachment,
    };
    return withScopedMetaDb(this.db, () => {
      const result = queryChatWrite({ pathname, body, user });
      if (result === undefined) return bad('Not found', 404);
      return json(result);
    });
  }
  async chatAttachmentDownload(request, messageId) {
    const ctx = await this.context(request);
    if (!ctx) return bad('Authentication required', 401);
    const user = this.chatActor(ctx);
    if (!user) return bad('No linked staff account for this session', 403);
    const found = withScopedMetaDb(this.db, () => getChatAttachment({ user, messageId }));
    if (!found) return bad('Not found', 404);
    const stored = await getFile(this.env.AVATAR_FILES, found.path);
    if (!stored) return bad('Not found', 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': found.mime || stored.mimeType, 'content-disposition': `inline; filename="${encodeURIComponent(found.name || 'photo')}"`, 'cache-control': 'private, no-store' } });
  }
  combinedCompanyIds(legacy) {
    const rows = this.db.prepare('SELECT company_id AS companyId, company_name AS companyName, registered_at AS registeredAt FROM hot_companies ORDER BY company_id').all();
    const grants = new Set(legacy.firmAccess || []);
    const allowAll = legacy.legacyRole === 'Admin' || !!legacy.capabilities?.viewAllFirms;
    const scoped = (allowAll && grants.size === 0) ? rows : rows.filter((row) => grants.has(row.companyId));
    const byName = new Map();
    for (const row of scoped) {
      const key = String(row.companyName || row.companyId).trim().toLowerCase();
      const held = byName.get(key);
      if (!held) { byName.set(key, row); continue; }
      const rowGranted = grants.has(row.companyId);
      const heldGranted = grants.has(held.companyId);
      if (rowGranted !== heldGranted) { if (rowGranted) byName.set(key, row); continue; }
      if (String(row.registeredAt || '') > String(held.registeredAt || '')) byName.set(key, row);
    }
    return [...byName.values()].map((row) => row.companyId).sort();
  }
  async fanOutPricingFacts(legacy, requestedFirm = null) {
    const openable = legacy.openableCompanyIds || legacy.firmAccess || [];
    const single = requestedFirm && requestedFirm !== '__combined__' && openable.includes(requestedFirm) ? [requestedFirm] : null;
    const companies = single || this.combinedCompanyIds(legacy);
    if (!companies.length) fail('No companies are registered for this account\'s Combined Pricing view yet', 403);
    const results = await Promise.all(companies.map(async (companyId) => {
      const stub = this.env.AVATAR_COMPANY_HOT.get(this.env.AVATAR_COMPANY_HOT.idFromName(companyId));
      const response = await stub.fetch(new Request('https://avatar.internal/compat/pricing/facts', { method: 'POST', headers: { 'x-avatar-edge-authorization': this.env.NATIVE_EDGE_SHARED_SECRET, 'content-type': 'application/json' }, body: '{}' }));
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) return null; 
      return { key: payload.key, name: payload.name, firm: payload.firm, items: payload.items, stockSummary: payload.stockSummary, itemMeta: new Map(payload.itemMeta) };
    }));
    return results.filter(Boolean);
  }
  async pricingImportRequest(request, path) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) return bad('Authentication required', 401);
    const MAX_RAW_BYTES = 1.25 * 1024 * 1024;
    const declared = Number(request.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > MAX_RAW_BYTES * 1.4) return bad(`File is larger than the ${(MAX_RAW_BYTES / 1024 / 1024).toFixed(2)}MB import limit.`, 413);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return bad('Invalid request body', 400);
    const base64 = String(body.base64 || '');
    if (!base64) return bad('A file is required', 400);
    const rawBytes = Math.ceil(base64.length * 0.75);
    if (rawBytes > MAX_RAW_BYTES) return bad(`File is ${(rawBytes / 1024 / 1024).toFixed(2)}MB, larger than the ${(MAX_RAW_BYTES / 1024 / 1024).toFixed(2)}MB import limit.`, 413);
    const filename = String(body.filename || '');
    const mimeType = String(body.mimeType || '');
    const isListPath = path === '/api/pricing/import/sheets';
    const reportKey = isListPath ? 'pricing-import-list-sheets' : 'pricing-import-parse-sheet';
    const parameters = isListPath ? {} : {
      sheetIndex: Number.isFinite(Number(body.sheetIndex)) ? Number(body.sheetIndex) : 0,
      ...(body.headerRowIndex === undefined || body.headerRowIndex === null ? {} : { headerRowIndex: Number(body.headerRowIndex) }),
    };
    const actor = { userId: ctx.user_id, companyId: ctx.company_id, role: ctx.role, name: ctx.display_name };
    const outcome = await runLocalActionAndAwait(this.env, {
      companyId: ctx.company_id, actor, type: 'LOCAL_UPLOAD',
      payload: { uploadId: crypto.randomUUID(), reportKey, filename: filename || 'workbook', mimeType: mimeType || 'application/octet-stream', contentBase64: base64, parameters },
      idempotencyKey: `pricing-import-${reportKey}-${ctx.company_id}-${crypto.randomUUID()}`,
    });
    if (!outcome.completed) return json({ ok: true, pending: true, jobId: outcome.jobId }, 202);
    const job = outcome.job;
    if (job.status !== 'succeeded') return bad(job.error || `Local action ${job.status}`, 400);
    if (isListPath) return json(job.result);
    const parsedBytes = Uint8Array.from(atob(job.result.parsedJson), (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(parsedBytes));
    const suggestedMapping = pricingSuggestColumnMapping(parsed.columns);
    return json({
      ...parsed, grid: parsed.grid ? parsed.grid.slice(0, 50) : null,
      suggestedMapping, requiredFields: pricingRequiredFields(), mappableFields: pricingAllMappableFields(), filename,
    });
  }

  async phonePortalOtpRequest(request) {
    const body = await request.json().catch(() => null);
    const { normalized, valid } = normalizePhone(String(body?.phone || ''));
    if (!valid) return bad('Please enter a valid 10-digit mobile number.', 400);
    const gathered = withScopedMetaDb(this.db, () => {
      const settings = AcctConfirm.getSettings();
      const dailyCount = AcctConfirm.countOtpToday(normalized);
      if (dailyCount >= settings.otp_daily_phone_limit) return { ok: false, error: 'Too many verification codes requested for this number today. Please try again tomorrow or contact the office.' };
      const last = AcctConfirm.latestOtpChallenge(normalized, PHONE_FIRST_PURPOSE);
      if (last) {
        const elapsedSec = (Date.now() - new Date(last.created_at).getTime()) / 1000;
        if (elapsedSec < settings.otp_resend_cooldown_seconds) return { ok: false, error: 'A code was already sent recently. Please wait before requesting another.', retryAfterSec: Math.ceil(settings.otp_resend_cooldown_seconds - elapsedSec) };
      }
      return { ok: true, code: genCode(), maxAttempts: settings.otp_max_attempts, expiryMinutes: settings.otp_expiry_minutes };
    });
    if (!gathered.ok) return json(gathered, 400);
    const otpHash = await hashSecret(gathered.code);
    const smsCfg = { apiKey: this.env.HTTPSMS_API_KEY, fromNumber: this.env.HTTPSMS_FROM_NUMBER };
    const delivery = await SmsProvider.sendSms({
      to: normalized,
      body: `${gathered.code} is your Avatar account confirmation code. Valid for ${gathered.expiryMinutes} minutes. Do not share this code.`,
      cfg: smsCfg,
    });
    return withScopedMetaDb(this.db, () => {
      const expiresAt = new Date(Date.now() + gathered.expiryMinutes * 60_000).toISOString();
      const providerStatus = delivery.status === 'sent' ? 'sms' : 'manual_relay';
      const challengeId = AcctConfirm.createOtpChallenge({ requestId: null, phoneNormalized: normalized, purpose: PHONE_FIRST_PURPOSE, otpHash, maxAttempts: gathered.maxAttempts, expiresAt, providerStatus, devModeCode: gathered.code, ipAddress: null });
      return json({ ok: true, challengeId, channel: providerStatus === 'sms' ? 'sms' : 'manual', phone: normalized, maskedPhone: maskPhone(normalized) });
    });
  }
  async phonePortalOtpVerify(request) {
    const body = await request.json().catch(() => null);
    const challengeId = Number(body?.challengeId);
    const { normalized: phone, valid } = normalizePhone(String(body?.phone || ''));
    const code = String(body?.code || '');
    if (!valid) return bad('Verification code not found. Please request a new one.', 400);
    const gathered = withScopedMetaDb(this.db, () => {
      const challenge = AcctConfirm.getOtpChallenge(challengeId);
      if (!challenge) return { ok: false, error: 'Verification code not found. Please request a new one.' };
      if (challenge.phone_normalized !== phone) return { ok: false, error: 'Verification code not found. Please request a new one.' };
      if (challenge.consumed) return { ok: false, error: 'This code has already been used. Please request a new one.' };
      if (new Date(challenge.expires_at).getTime() < Date.now()) return { ok: false, error: 'This code has expired. Please request a new one.' };
      if (challenge.attempts >= challenge.max_attempts) return { ok: false, error: 'Too many incorrect attempts. Please request a new code.' };
      return { ok: true, challenge };
    });
    if (!gathered.ok) return json(gathered, 400);
    const matches = await verifySecret(code, gathered.challenge.otp_hash);
    return withScopedMetaDb(this.db, () => {
      if (!matches) {
        AcctConfirm.incrementOtpAttempts(gathered.challenge.id);
        const remaining = gathered.challenge.max_attempts - (gathered.challenge.attempts + 1);
        return json({ ok: false, error: remaining > 0 ? `Incorrect code. ${remaining} attempt(s) remaining.` : 'Incorrect code. No attempts remaining — please request a new code.' }, 400);
      }
      AcctConfirm.markOtpVerified(gathered.challenge.id);
      return json({ ok: true });
    });
  }
  async phonePortalRequests(request, url) {
    const { normalized: phone, valid } = normalizePhone(String(url.searchParams.get('phone') || ''));
    const challengeId = Number(url.searchParams.get('challengeId'));
    if (!valid) return bad('Your verification has expired. Please verify your phone number again.', 401);
    const gate = withScopedMetaDb(this.db, () => requireVerifiedPhoneChallenge(challengeId, phone));
    if (!gate.ok) return json(gate, 401);
    const registered = this.db.prepare('SELECT company_id AS companyId FROM hot_companies ORDER BY company_id').all().map((row) => row.companyId);
    const results = await Promise.all(registered.map(async (companyId) => {
      const stub = this.env.AVATAR_COMPANY_HOT.get(this.env.AVATAR_COMPANY_HOT.idFromName(companyId));
      const response = await stub.fetch(new Request('https://avatar.internal/compat/public-account-confirmation/phone-lookup', { method: 'POST', headers: { 'x-avatar-edge-authorization': this.env.NATIVE_EDGE_SHARED_SECRET, 'content-type': 'application/json' }, body: JSON.stringify({ phone }) }));
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) return []; 
      return payload.requests || [];
    }));
    return json({ ok: true, requests: results.flat() });
  }
  async phonePortalSelect(request) {
    const body = await request.json().catch(() => null);
    const { normalized: phone, valid } = normalizePhone(String(body?.phone || ''));
    const challengeId = Number(body?.challengeId);
    const requestId = Number(body?.requestId);
    const companyId = String(body?.firm || '');
    if (!valid) return bad('Your verification has expired. Please verify your phone number again.', 401);
    const gate = withScopedMetaDb(this.db, () => requireVerifiedPhoneChallenge(challengeId, phone));
    if (!gate.ok) return json(gate, 401);
    if (!companyId) return bad('Confirmation request not found.', 400);
    const stub = this.env.AVATAR_COMPANY_HOT.get(this.env.AVATAR_COMPANY_HOT.idFromName(companyId));
    const internalUrl = new URL('https://avatar.internal/compat/public-account-confirmation/phone-select');
    internalUrl.searchParams.set('companyId', companyId);
    const headers = { 'x-avatar-edge-authorization': this.env.NATIVE_EDGE_SHARED_SECRET, 'content-type': 'application/json' };
    const clientIp = request.headers.get('x-avatar-client-ip'); if (clientIp) headers['x-avatar-client-ip'] = clientIp;
    const userAgent = request.headers.get('x-avatar-client-user-agent'); if (userAgent) headers['x-avatar-client-user-agent'] = userAgent;
    const response = await stub.fetch(new Request(internalUrl, { method: 'POST', headers, body: JSON.stringify({ phone, requestId }) }));
    const payload = await response.json().catch(() => ({ ok: false, error: 'Confirmation request not found.' }));
    return json(payload, response.ok && payload.ok !== false ? 200 : (response.status || 400));
  }

  async pricingRequest(request, url) {
    const ctx = await this.context(request, { mutate: request.method === 'POST' });
    if (!ctx) return bad('Authentication required', 401);
    const legacy = this.resolveLegacyIdentity(ctx.email);
    const author = legacy?.legacyName || ctx.email;
    const body = request.method === 'POST' ? await request.json() : null;
    const q = url.searchParams;
    const isPricingWarehouseRequest = PRICING_WAREHOUSE_PATHS.has(url.pathname)
      && (request.method === 'GET' || (url.pathname !== '/api/pricing/suggestions' && url.pathname !== '/api/pricing/approval'));
    if (isPricingWarehouseRequest) {
      if (!legacy) fail('Authentication required', 401);
      const combinedWarehouses = await this.fanOutPricingFacts(legacy, q.get('firm'));
      return withScopedMetaDb(this.db, () => withScopedCombinedWarehouses(combinedWarehouses, () => {
        const p = url.pathname;
        if (p === '/api/pricing/firms') return json(Pricing.getFirms());
        if (p === '/api/pricing/overview') return json(Pricing.getOverview({ firm: q.get('firm') }));
        if (p === '/api/pricing/matching' && request.method === 'POST') return json(Pricing.runMatching(body));
        if (p === '/api/pricing/matching/candidates') return json(Pricing.manualMatchCandidates({ firm: q.get('firm'), search: q.get('search') }));
        if (p === '/api/pricing/matching/save') return json(Pricing.saveManualMatch(body));
        if (p === '/api/pricing/coverage-gaps') return json(Pricing.getCoverageGaps({ firm: q.get('firm') }));
        if (p === '/api/pricing/price-list') return json(Pricing.getPriceList({ firm: q.get('firm'), category: q.get('category') }));
        if (p === '/api/pricing/profitability-all') return json(Pricing.getProfitabilityAll({ firm: q.get('firm') }));
        if (p === '/api/pricing/workbook') return json(Pricing.getWorkbook({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined, from: q.get('from'), to: q.get('to') }));
        if (p === '/api/pricing/costs') return json(Pricing.getCosts({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined }));
        if (p === '/api/pricing/margins') return json(Pricing.getMargins({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined }));
        if (p === '/api/pricing/profitability') return json(Pricing.getProfitability({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined, from: q.get('from'), to: q.get('to') }));
        if (p === '/api/pricing/simulate') return json(Pricing.simulate(body));
        if (p === '/api/pricing/suggestions') return json(Pricing.getSuggestions({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined }));
        if (p === '/api/pricing/approval') return json(Pricing.getApprovalQueue({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined, status: q.get('status') }));
        if (p === '/api/pricing/competitors/comparison') return json(Pricing.getCompetitorComparison({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined }));
        if (p === '/api/pricing/diagnostics') return json(Pricing.getDiagnostics({ firm: q.get('firm'), versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined }));
        return bad('Not found', 404);
      }));
    }
    return withScopedMetaDb(this.db, () => {
      const p = url.pathname;
      if (p === '/api/pricing/versions' && request.method === 'GET') return json(Pricing.listVersions(q.get('firm')));
      if (p === '/api/pricing/versions/detail') return json(Pricing.getVersionDetail(Number(q.get('id'))));
      if (p === '/api/pricing/versions' && request.method === 'POST') return json(Pricing.createVersionFromImport({ ...body, importedBy: body?.importedBy || author }));
      if (p === '/api/pricing/versions/activate') return json(Pricing.activateVersion(body.id));
      if (p === '/api/pricing/versions/archive') return json(Pricing.archiveVersion(body.id));
      if (p === '/api/pricing/versions/duplicate') return json(Pricing.duplicateVersion(body.id, body));
      if (p === '/api/pricing/versions/compare') return json(Pricing.compareVersions(Number(q.get('oldId')), Number(q.get('newId'))));
      if (p === '/api/pricing/price-lists') return json(Pricing.listPriceLists(q.get('firm')));
      if (p === '/api/pricing/price-list/import') return json(Pricing.importIntoPriceList(body));
      if (p === '/api/pricing/workbook/save') return json(Pricing.saveWorkbookEdits({ ...body, changedBy: body?.changedBy || author }));
      if (p === '/api/pricing/workbook/columns' && request.method === 'GET') return json(Pricing.listWorkbookColumns(Number(q.get('versionId'))));
      if (p === '/api/pricing/workbook/columns/add') return json(Pricing.addWorkbookColumn(body));
      if (p === '/api/pricing/workbook/columns/rename') return json(Pricing.renameWorkbookColumn(body));
      if (p === '/api/pricing/workbook/columns/delete') return json(Pricing.deleteWorkbookColumn(body));
      if (p === '/api/pricing/workbook/columns/reorder') return json(Pricing.reorderWorkbookColumns(body));
      if (p === '/api/pricing/workbook/rows/add') return json(Pricing.addWorkbookRow(body));
      if (p === '/api/pricing/workbook/rows/delete') return json(Pricing.deleteWorkbookRow(body.rowId));
      if (p === '/api/pricing/workbook/rows/duplicate') return json(Pricing.duplicateWorkbookRow(body.rowId));
      if (p === '/api/pricing/workbook/bulk-apply') return json(Pricing.bulkApplyExpenses({ ...body, changedBy: body?.changedBy || author }));
      if (p === '/api/pricing/rows/lock') return json(Pricing.lockRow(body.rowId, body.lockedCost, body.changedBy || author));
      if (p === '/api/pricing/rows/unlock') return json(Pricing.unlockRow(body.rowId, body.changedBy || author));
      if (p === '/api/pricing/locks') return json(Pricing.listLockedRows(Number(q.get('versionId'))));
      if (p === '/api/pricing/audit-log') return json(Pricing.getAuditLog({ versionId: q.get('versionId') ? Number(q.get('versionId')) : undefined, rowId: q.get('rowId') ? Number(q.get('rowId')) : undefined }));
      if (p === '/api/pricing/suggestions' && request.method === 'POST') return json(Pricing.createSuggestion({ ...body, decidedBy: body?.decidedBy || author }));
      if (p === '/api/pricing/approval' && request.method === 'POST') return json(Pricing.decide({ ...body, decidedBy: body?.decidedBy || author }));
      if (p === '/api/pricing/competitors' && request.method === 'GET') return json(Pricing.listCompetitors({ itemKey: q.get('itemKey'), firm: q.get('firm') }));
      if (p === '/api/pricing/competitors' && request.method === 'POST') return json(Pricing.addCompetitor(body));
      if (p === '/api/pricing/competitors/delete') return json(Pricing.deleteCompetitor(body.id));
      if (p === '/api/pricing/cost-settings') return json(Pricing.updateCostSettings(body));
      if (p === '/api/pricing/help') return json(Pricing.getHelp());
      if (p === '/api/pricing/column-map') return json(pricingApplyMapping(body));
      return bad('Not found', 404);
    });
  }
  async accountConfirmationMetadataRequest(request, url) {
    const ctx = await this.context(request, { mutate: request.method === 'POST' });
    if (!ctx) return bad('Authentication required', 401);
    const legacy = this.resolveLegacyIdentity(ctx.email);
    if (!legacy || (legacy.legacyRole !== 'Admin' && !legacy.capabilities?.manageAccountConfirmation)) return bad('Not permitted', 403);
    const author = legacy.legacyName || ctx.email;
    const body = request.method === 'POST' ? await request.json() : null;
    return withScopedMetaDb(this.db, () => {
      const p = url.pathname;
      if (p === '/api/account-confirmation/settings' && request.method === 'GET') return json(AcctConfirm.getSettings());
      if (p === '/api/account-confirmation/settings' && request.method === 'POST') return json(AcctConfirm.saveSettings(body || {}));
      if (p === '/api/account-confirmation/terms' && request.method === 'GET') return json({ rows: AcctConfirm.listTerms() });
      if (p === '/api/account-confirmation/terms' && request.method === 'POST') {
        const content = String(body?.content || '');
        if (!content.trim()) return json({ ok: false, error: 'Terms content is required.' });
        const contentHash = sha256Hex(content);
        const id = AcctConfirm.createTerms({
          title: body.title || 'Account Balance Confirmation — Terms of Confirmation',
          version: body.version, language: body.language || 'en', content, contentHash,
          effectiveDate: body.effectiveDate, expiryDate: body.expiryDate,
          approvedBy: body.approvedBy || author, legalReviewStatus: body.legalReviewStatus || 'unreviewed', active: body.active !== false,
        });
        return json({ ok: true, id });
      }
      return bad('Not found', 404);
    });
  }
  ensureLegacySyncSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS _legacy_sync_runs (
        sync_id TEXT PRIMARY KEY,
        source_schema_fingerprint TEXT NOT NULL,
        status TEXT NOT NULL,
        manifest_hash TEXT,
        created_at TEXT NOT NULL,
        completed_at TEXT
      );
      CREATE TABLE IF NOT EXISTS _legacy_sync_chunks (
        sync_id TEXT NOT NULL, table_name TEXT NOT NULL, chunk_index INTEGER NOT NULL,
        row_count INTEGER NOT NULL, chunk_hash TEXT NOT NULL,
        PRIMARY KEY (sync_id, table_name, chunk_index)
      );
      CREATE TABLE IF NOT EXISTS _legacy_sync_nonces (nonce TEXT PRIMARY KEY, created_at TEXT NOT NULL);
    `);
    for (const table of IDENTITY_SYNC_TABLES) {
      const columns = IDENTITY_SYNC_TABLE_COLUMNS[table].map(quote).join(', ');
      this.db.exec(`CREATE TABLE IF NOT EXISTS ${quote(stageTable(table))} (sync_id TEXT NOT NULL, ${columns});`);
      this.db.exec(`CREATE INDEX IF NOT EXISTS ${quote(`idx_${stageTable(table)}_sync`)} ON ${quote(stageTable(table))} (sync_id);`);
    }
  }
  claimSyncNonce(request) {
    const nonce = String(request.headers.get('x-avatar-nonce') || '').trim();
    if (!nonce || nonce.length > 160) fail('Invalid sync nonce');
    const inserted = this.db.prepare('INSERT INTO _legacy_sync_nonces (nonce, created_at) VALUES (?, ?) ON CONFLICT(nonce) DO NOTHING').run(nonce, nowIso());
    if (!inserted.changes) fail('Sync request replay detected', 409);
  }
  legacySyncTableName(value) {
    const table = String(value || '');
    if (!IDENTITY_SYNC_TABLES.includes(table)) fail('Table is not eligible for legacy identity sync');
    return table;
  }
  ensureLegacyIamSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT, mobile TEXT,
        username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'Salesman', active INTEGER NOT NULL DEFAULT 1,
        senior_salesman_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_login_at TEXT
      );
      CREATE TABLE IF NOT EXISTS user_firm_access (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, firm TEXT NOT NULL, UNIQUE(user_id, firm));
      CREATE TABLE IF NOT EXISTS role_permission_matrix (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL UNIQUE, permissions_json TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS role_page_access (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL UNIQUE, paths_json TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS salesman_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL UNIQUE, salesman_name TEXT, linked_ledger_group TEXT,
        linked_route TEXT, linked_tally_name TEXT, senior_salesman_id INTEGER, firm_access_json TEXT,
        active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS senior_salesman_mappings (id INTEGER PRIMARY KEY AUTOINCREMENT, senior_user_id INTEGER NOT NULL, junior_user_id INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE(senior_user_id, junior_user_id));
      CREATE TABLE IF NOT EXISTS security_settings (id INTEGER PRIMARY KEY CHECK (id = 1), session_expiry_hours INTEGER NOT NULL DEFAULT 168, min_password_length INTEGER NOT NULL DEFAULT 6, updated_at TEXT);
      CREATE TABLE IF NOT EXISTS session_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT, token TEXT, action TEXT NOT NULL, device TEXT, created_at TEXT NOT NULL, expires_at TEXT);
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, user_id INTEGER, user_name TEXT, role TEXT, firm TEXT,
        module TEXT NOT NULL, action TEXT NOT NULL, entity_type TEXT, entity_id TEXT, before_json TEXT, after_json TEXT, note TEXT, device TEXT
      );
      CREATE TABLE IF NOT EXISTS legacy_iam_sync_state (id INTEGER PRIMARY KEY CHECK (id = 1), last_synced_at TEXT, source_checksum TEXT, row_counts_json TEXT);
    `);
    const settings = this.db.prepare('SELECT id FROM security_settings WHERE id = 1').get();
    if (!settings) this.db.prepare('INSERT INTO security_settings (id, updated_at) VALUES (1, ?)').run(nowIso());
    if (!this.db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === 'password_algo')) {
      this.db.exec("ALTER TABLE users ADD COLUMN password_algo TEXT NOT NULL DEFAULT 'scrypt'");
    }
    if (!this.db.prepare("PRAGMA table_info(hot_companies)").all().some((c) => c.name === 'shard_id')) {
      this.db.exec('ALTER TABLE hot_companies ADD COLUMN shard_id INTEGER');
    }
    if (!this.db.prepare("PRAGMA table_info(native_users)").all().some((c) => c.name === 'mobile')) {
      this.db.exec('ALTER TABLE native_users ADD COLUMN mobile TEXT');
    }
    if (!this.db.prepare("PRAGMA table_info(native_users)").all().some((c) => c.name === 'mfa_exempt')) {
      this.db.exec('ALTER TABLE native_users ADD COLUMN mfa_exempt INTEGER NOT NULL DEFAULT 0');
    }
    if (!this.db.prepare("PRAGMA table_info(native_users)").all().some((c) => c.name === 'replacement_role')) {
      this.db.exec("ALTER TABLE native_users ADD COLUMN replacement_role TEXT CHECK(replacement_role IN ('ADMIN','PICKUP','OFFICE','VIEWER') OR replacement_role IS NULL)");
    }
    if (!this.db.prepare("PRAGMA table_info(native_users)").all().some((c) => c.name === 'replacement_company')) {
      this.db.exec('ALTER TABLE native_users ADD COLUMN replacement_company TEXT');
    }
    const serviceColumns = this.db.prepare("PRAGMA table_info(native_users)").all().map((c) => c.name);
    if (!serviceColumns.includes('service_role')) this.db.exec("ALTER TABLE native_users ADD COLUMN service_role TEXT CHECK(service_role IN ('ADMIN','REGISTRAR','SERVICE_CENTRE') OR service_role IS NULL)");
    if (!serviceColumns.includes('service_centre_id')) this.db.exec('ALTER TABLE native_users ADD COLUMN service_centre_id INTEGER');
  }
  serviceRoleValue(value) {
    const role = value ? String(value).trim().toUpperCase() : null;
    if (role !== null && !['ADMIN', 'REGISTRAR', 'SERVICE_CENTRE'].includes(role)) throw Object.assign(new Error('Invalid Service Centre app role'), { status: 400 });
    return role;
  }
  replacementCompanyValue(value) {
    const id = String(value || '').trim();
    if (!id || id === '__combined__') return null;
    if (!this.db.prepare('SELECT 1 FROM hot_companies WHERE company_id=?').get(id)) throw Object.assign(new Error('Unknown company for the Replacement app'), { status: 400 });
    return id;
  }
  resolveLegacyIdentity(email) {
    return withScopedMetaDb(this.db, () => {
      const legacy = Iam.getUserByEmail(email);
      if (!legacy || !legacy.active) return null;
      const capabilities = Iam.getPermissionsForRole(legacy.role) || {};
      const combinedEligible = legacy.role === 'Admin' || !!capabilities.viewAllFirms || (legacy.firmAccess || []).length > 1;
      const visibleSalesmanUserIds = Perm.visibleSalesmanUserIds(legacy);
      const openAll = legacy.role === 'Admin' || !!capabilities.viewAllFirms;
      const openableCompanyIds = openAll
        ? [...new Set([...(legacy.firmAccess || []).filter((firm) => firm && firm !== '__combined__'), ...this.db.prepare('SELECT company_id FROM hot_companies WHERE company_name <> company_id ORDER BY company_id').all().map((row) => row.company_id).filter((id) => !hiddenCompanyIds(this.env).has(id))])]
        : this.withNewerBooks((legacy.firmAccess || []).filter((firm) => firm && firm !== '__combined__'));
      const companyNames = Object.fromEntries(this.db.prepare('SELECT company_id AS id, company_name AS name FROM hot_companies').all()
        .filter((row) => openableCompanyIds.includes(row.id) && row.name && row.name !== row.id)
        .map((row) => [row.id, row.name]));
      return {
        legacyId: legacy.id,
        legacyName: legacy.name,
        legacyRole: legacy.role,
        firmAccess: legacy.firmAccess || [],
        openableCompanyIds,
        companyNames,
        newerBooks: Object.fromEntries(Object.entries(this.newerBooks()).filter(([older]) => openableCompanyIds.includes(older))),
        capabilities,
        combinedEligible,
        visibleSalesmanUserIds,
      };
    });
  }
  enrichedUser(row) {
    return { ...publicUser(row), legacy: this.resolveLegacyIdentity(row.email) };
  }
  async legacySyncBegin(request) {
    const body = await request.json();
    const id = String(body.syncId || '').trim();
    if (!id || id.length > 160) fail('Invalid sync id');
    const sourceSchemaFingerprint = String(body.sourceSchemaFingerprint || '');
    if (body.schemaVersion !== IDENTITY_SYNC_SCHEMA_VERSION || !SYNC_HASH.test(sourceSchemaFingerprint)) fail('Unsupported legacy identity sync schema');
    this.claimSyncNonce(request);
    const existing = this.db.prepare('SELECT status, source_schema_fingerprint AS sourceSchemaFingerprint FROM _legacy_sync_runs WHERE sync_id = ?').get(id);
    if (existing) {
      if (existing.sourceSchemaFingerprint !== sourceSchemaFingerprint) fail('Sync id conflicts with a different schema fingerprint', 409);
      return json({ ok: true, syncId: id, status: existing.status, idempotent: true });
    }
    const receiving = this.db.prepare("SELECT sync_id AS syncId FROM _legacy_sync_runs WHERE status = 'receiving' LIMIT 1").get();
    if (receiving) fail(`Another legacy identity sync is already receiving: ${receiving.syncId}`, 409);
    this.db.prepare('INSERT INTO _legacy_sync_runs (sync_id, source_schema_fingerprint, status, created_at) VALUES (?, ?, ?, ?)').run(id, sourceSchemaFingerprint.toLowerCase(), 'receiving', nowIso());
    return json({ ok: true, syncId: id, status: 'receiving' });
  }
  async legacySyncChunk(request) {
    const body = await request.json();
    const id = String(body.syncId || '').trim();
    if (!id || id.length > 160) fail('Invalid sync id');
    const table = this.legacySyncTableName(body.table);
    const chunkIndex = Number(body.chunkIndex);
    const rows = body.rows;
    const chunkHash = String(body.chunkHash || '').toLowerCase();
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || !Array.isArray(rows) || rows.length < 1 || rows.length > MAX_LEGACY_SYNC_CHUNK_ROWS || !SYNC_HASH.test(chunkHash)) {
      fail('Invalid legacy identity sync chunk');
    }
    if (await stableSha256(rows) !== chunkHash) fail('Legacy identity sync chunk hash mismatch');
    this.claimSyncNonce(request);
    const run = this.db.prepare('SELECT status FROM _legacy_sync_runs WHERE sync_id = ?').get(id);
    if (!run) fail('Unknown legacy identity sync', 404);
    if (run.status !== 'receiving') fail('Legacy identity sync is not receiving chunks', 409);
    const existing = this.db.prepare('SELECT row_count AS rowCount, chunk_hash AS chunkHash FROM _legacy_sync_chunks WHERE sync_id = ? AND table_name = ? AND chunk_index = ?').get(id, table, chunkIndex);
    if (existing) {
      if (existing.rowCount !== rows.length || existing.chunkHash !== chunkHash) fail('Legacy identity sync retry conflicts with stored chunk', 409);
      return json({ ok: true, syncId: id, table, chunkIndex, imported: 0, skipped: true, chunkHash });
    }
    const allowedColumns = new Set(IDENTITY_SYNC_TABLE_COLUMNS[table]);
    const columns = Object.keys(rows[0]);
    if (!columns.length || !columns.includes('id') || columns.some((column) => !allowedColumns.has(column))) fail('Legacy identity sync chunk has unsupported columns');
    if (rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== columns.length || columns.some((column) => !(column in row)))) {
      fail('Legacy identity sync chunk rows have inconsistent columns');
    }
    const statement = this.db.prepare(`INSERT INTO ${quote(stageTable(table))} (sync_id, ${columns.map(quote).join(', ')}) VALUES (${['?'].concat(columns.map(() => '?')).join(', ')})`);
    this.db.transaction(() => {
      for (const row of rows) {
        statement.run(id, ...columns.map((column) => {
          const value = row[column];
          if (value === null || typeof value === 'string' || typeof value === 'number') return value;
          if (typeof value === 'boolean') return value ? 1 : 0;
          fail(`Invalid scalar value in ${table}.${column}`);
        }));
      }
      this.db.prepare('INSERT INTO _legacy_sync_chunks (sync_id, table_name, chunk_index, row_count, chunk_hash) VALUES (?, ?, ?, ?, ?)').run(id, table, chunkIndex, rows.length, chunkHash);
    })();
    return json({ ok: true, syncId: id, table, chunkIndex, imported: rows.length, chunkHash });
  }
  async legacySyncCommit(request) {
    const body = await request.json();
    const id = String(body.syncId || '').trim();
    if (!id || id.length > 160) fail('Invalid sync id');
    const manifest = body.manifest;
    if (!Array.isArray(manifest) || manifest.length !== IDENTITY_SYNC_TABLES.length) fail('Legacy identity sync completion manifest is incomplete');
    this.claimSyncNonce(request);
    const run = this.db.prepare('SELECT status, manifest_hash AS manifestHash FROM _legacy_sync_runs WHERE sync_id = ?').get(id);
    if (!run) fail('Unknown legacy identity sync', 404);
    const manifestHash = await stableSha256(manifest);
    if (run.status === 'complete') {
      if (run.manifestHash !== manifestHash) fail('Legacy identity sync completion conflicts with the already-applied manifest', 409);
      return json({ ok: true, syncId: id, status: 'complete', idempotent: true });
    }
    if (run.status !== 'receiving') fail('Legacy identity sync cannot be completed from its current state', 409);
    const expectedByTable = new Map();
    for (const entry of manifest) {
      const table = this.legacySyncTableName(entry?.table);
      if (expectedByTable.has(table) || !Array.isArray(entry?.chunks) || entry.chunks.length > MAX_LEGACY_SYNC_MANIFEST_CHUNKS) fail('Invalid legacy identity sync completion manifest');
      expectedByTable.set(table, entry.chunks);
    }
    if (expectedByTable.size !== IDENTITY_SYNC_TABLES.length) fail('Legacy identity sync completion manifest does not cover every table');
    for (const table of IDENTITY_SYNC_TABLES) {
      const expected = expectedByTable.get(table);
      const actual = this.db.prepare('SELECT chunk_index AS chunkIndex, row_count AS rowCount, chunk_hash AS chunkHash FROM _legacy_sync_chunks WHERE sync_id = ? AND table_name = ? ORDER BY chunk_index').all(id, table);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`Legacy identity sync completion mismatch for ${table}`, 409);
    }
    this.db.transaction(() => {
      for (const table of IDENTITY_SYNC_TABLES) {
        const columns = IDENTITY_SYNC_TABLE_COLUMNS[table];
        const columnList = columns.map(quote).join(', ');
        const setClause = columns.filter((column) => column !== 'id').map((column) => `${quote(column)} = excluded.${quote(column)}`).join(', ');
        this.db.prepare(`DELETE FROM ${quote(table)} WHERE id NOT IN (SELECT id FROM ${quote(stageTable(table))} WHERE sync_id = ?)`).run(id);
        const upsert = setClause
          ? `INSERT INTO ${quote(table)} (${columnList}) SELECT ${columnList} FROM ${quote(stageTable(table))} WHERE sync_id = ? ON CONFLICT(id) DO UPDATE SET ${setClause}`
          : `INSERT INTO ${quote(table)} (${columnList}) SELECT ${columnList} FROM ${quote(stageTable(table))} WHERE sync_id = ? ON CONFLICT(id) DO NOTHING`;
        this.db.prepare(upsert).run(id);
      }
      this.db.prepare('UPDATE _legacy_sync_runs SET status = ?, completed_at = ?, manifest_hash = ? WHERE sync_id = ? AND status = ?').run('complete', nowIso(), manifestHash, id, 'receiving');
      const rowCounts = Object.fromEntries(IDENTITY_SYNC_TABLES.map((table) => [table, this.db.prepare(`SELECT COUNT(*) AS count FROM ${quote(table)}`).get().count]));
      this.db.prepare('INSERT INTO legacy_iam_sync_state (id, last_synced_at, source_checksum, row_counts_json) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET last_synced_at = excluded.last_synced_at, source_checksum = excluded.source_checksum, row_counts_json = excluded.row_counts_json')
        .run(nowIso(), manifestHash, JSON.stringify(rowCounts));
      for (const table of IDENTITY_SYNC_TABLES) this.db.prepare(`DELETE FROM ${quote(stageTable(table))}`).run();
    })();
    return json({ ok: true, syncId: id, status: 'complete' });
  }
  async lookups(request) {
    const body = await request.json();
    const need = new Set(Array.isArray(body.need) ? body.need : []);
    if (need.size > 8 || [...need].some((entry) => typeof entry !== 'string')) fail('Invalid lookup request');
    return withScopedMetaDb(this.db, () => {
      const result = {};
      if (need.has('salesmanProfileIndex')) result.salesmanProfileIndex = [...Iam.salesmanProfileIndex().entries()];
      if (need.has('users')) result.users = Iam.listUsers();
      if (need.has('salesmanProfiles')) result.salesmanProfiles = Iam.listSalesmanProfiles();
      if (need.has('seniorMappings')) result.seniorMappings = Iam.listSeniorMappings();
      if (need.has('permissionsByRole')) result.permissionsByRole = Object.fromEntries(Iam.getPermissionMatrix().map((entry) => [entry.role, entry.permissions]));
      if (need.has('scoreWeights')) result.scoreWeights = RetailerStore.getScoreWeights();
      if (need.has('classificationRules')) result.classificationRules = PI.piGetRules();
      if (need.has('accountConfirmationSettings')) result.accountConfirmationSettings = AcctConfirm.getSettings();
      return json({ ok: true, lookups: result });
    });
  }
  async applicationMetadataRead(request) {
    const body = await request.json();
    const op = String(body.op || '');
    return withScopedMetaDb(this.db, () => {
      switch (op) {
        case 'getScoreWeights': return json({ ok: true, weights: RetailerStore.getScoreWeights(), defaults: RetailerStore.defaultScoreWeights() });
        case 'listScoreWeightsHistory': return json({ ok: true, rows: RetailerStore.listScoreWeightsHistory(body.limit) });
        case 'piGetRules': return json(PI.piGetRules());
        default: return bad('Unknown application-metadata read op', 400);
      }
    });
  }
  async seedApplicationMetadata(request) {
    const body = await request.json();
    const table = String(body.table || '');
    if (table !== 'score_weights' && table !== 'classification_rules') fail('Table is not eligible for identity-owned application-metadata seeding');
    const rows = body.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_LEGACY_SYNC_CHUNK_ROWS) fail('Invalid application-metadata seed rows');
    this.claimSyncNonce(request);
    const allowedColumns = new Set(Object.keys(rows[0]));
    if (!allowedColumns.size) fail('Application-metadata seed row has no columns');
    const columns = [...allowedColumns];
    if (rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== columns.length || columns.some((column) => !(column in row)))) {
      fail('Application-metadata seed rows have inconsistent columns');
    }
    const statement = this.db.prepare(`INSERT OR IGNORE INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
    let imported = 0;
    this.db.transaction(() => { for (const row of rows) imported += statement.run(...columns.map((column) => row[column])).changes; })();
    return json({ ok: true, table, receivedRows: rows.length, imported });
  }
  async dumpApplicationMetadata(request) {
    const body = await request.json();
    const table = String(body.table || '');
    if (table !== 'score_weights' && table !== 'classification_rules') fail('Table is not eligible for identity-owned application-metadata dump');
    this.claimSyncNonce(request);
    return json({ ok: true, table, rows: this.db.prepare(`SELECT * FROM ${quote(table)}`).all() });
  }
  async registerHotCompany(request) {
    const body = await request.json();
    const companyId = String(body.companyId || '').trim();
    const companyName = String(body.companyName || '').trim();
    if (!companyId || !companyName) fail('companyId and companyName are required');
    if (!this.db.prepare('SELECT 1 FROM hot_companies WHERE company_id = ?').get(companyId)) {
      const next = this.db.prepare('SELECT COALESCE(MAX(shard_id), 0) + 1 AS next FROM hot_companies').get().next;
      this.db.prepare('INSERT INTO hot_companies (company_id, company_name, shard_id, registered_at) VALUES (?, ?, ?, ?)').run(companyId, companyName, next, nowIso());
    } else {
      this.db.prepare('UPDATE hot_companies SET company_name = ? WHERE company_id = ? AND company_name = company_id').run(companyName, companyId);
    }
    return json({ ok: true });
  }
  async shardIdForCompany(request) {
    const body = await request.json();
    const companyId = String(body.companyId || '').trim();
    if (!companyId) fail('companyId is required');
    let row = this.db.prepare('SELECT shard_id AS shardId FROM hot_companies WHERE company_id = ?').get(companyId);
    if (!row) {
      const next = this.db.prepare('SELECT COALESCE(MAX(shard_id), 0) + 1 AS next FROM hot_companies').get().next;
      this.db.prepare('INSERT INTO hot_companies (company_id, company_name, shard_id, registered_at) VALUES (?, ?, ?, ?)').run(companyId, companyId, next, nowIso());
      row = { shardId: next };
    }
    return json({ ok: true, shardId: row.shardId });
  }
  async companyForShard(request) {
    const body = await request.json();
    const shardId = Number(body.shardId);
    if (!Number.isFinite(shardId)) fail('shardId is required');
    const row = this.db.prepare('SELECT company_id AS companyId FROM hot_companies WHERE shard_id = ?').get(shardId);
    return json({ ok: true, companyId: row?.companyId || null });
  }
  async registerPublicId(request) {
    const body = await request.json();
    const kind = String(body.kind || '').trim();
    const id = String(body.id ?? '').trim();
    const companyId = String(body.companyId || '').trim();
    const sensitive = !!body.sensitive;
    if (!kind || !id || !companyId) fail('kind, id, and companyId are required');
    const keyHash = sensitive ? await sha256(`${kind}:${id}`) : id;
    this.db.prepare('INSERT OR IGNORE INTO public_id_registry (kind, key_hash, company_id, created_at) VALUES (?, ?, ?, ?)').run(kind, keyHash, companyId, nowIso());
    return json({ ok: true });
  }
  async resolvePublicId(request) {
    const body = await request.json();
    const kind = String(body.kind || '').trim();
    const id = String(body.id ?? '').trim();
    const sensitive = !!body.sensitive;
    if (!kind || !id) fail('kind and id are required');
    const keyHash = sensitive ? await sha256(`${kind}:${id}`) : id;
    const row = this.db.prepare('SELECT company_id AS companyId FROM public_id_registry WHERE kind = ? AND key_hash = ?').get(kind, keyHash);
    return json({ ok: true, companyId: row?.companyId || null });
  }
  async listHotCompanies(request) {
    void request;
    return json({ ok: true, companies: this.db.prepare('SELECT company_id AS companyId, company_name AS companyName FROM hot_companies ORDER BY company_id').all(), newerBooks: this.newerBooks() });
  }

  newerBooks() {
    const next = new Map(this.db.prepare('SELECT continues_from AS older, company_id AS newer FROM company_lineage').all().map((row) => [row.older, row.newer]));
    const out = {};
    for (const older of next.keys()) {
      let current = older; const seen = new Set([older]);
      while (next.has(current) && !seen.has(next.get(current))) { current = next.get(current); seen.add(current); }
      if (current !== older) out[older] = current;
    }
    return out;
  }
  withNewerBooks(companyIds) {
    const next = new Map(this.db.prepare('SELECT continues_from AS older, company_id AS newer FROM company_lineage').all().map((row) => [row.older, row.newer]));
    if (!next.size) return [...companyIds];
    const byName = new Map(this.db.prepare('SELECT company_id AS id, company_name AS name FROM hot_companies').all().map((row) => [String(row.name).trim().toLowerCase(), row.id]));
    const out = new Set(companyIds);
    for (const given of companyIds) {
      let current = next.has(given) ? given : (byName.get(String(given).trim().toLowerCase()) || given);
      if (!next.has(current)) continue;
      out.add(current);
      while (next.has(current) && !out.has(next.get(current))) { current = next.get(current); out.add(current); }
    }
    return [...out];
  }
  async setCompanyLineage(request) {
    const body = await readJson(request);
    const known = new Set(this.db.prepare('SELECT company_id FROM hot_companies').all().map((row) => row.company_id));
    const links = [];
    const olderTaken = new Set(); const newerTaken = new Set();
    for (const link of (Array.isArray(body.links) ? body.links : []).slice(0, 200)) {
      const newer = String(link?.companyId || '').trim(); const older = String(link?.continuesFrom || '').trim();
      if (!known.has(newer) || !known.has(older) || newer === older || olderTaken.has(older) || newerTaken.has(newer)) continue;
      olderTaken.add(older); newerTaken.add(newer);
      links.push({ newer, older });
    }
    const at = new Date().toISOString();
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM company_lineage').run();
      const insert = this.db.prepare('INSERT INTO company_lineage (company_id, continues_from, updated_at) VALUES (?,?,?)');
      for (const link of links) insert.run(link.newer, link.older, at);
    })();
    return json({ ok: true, links: links.length });
  }
  async authorizeCombined(request) {
    const ctx = await this.context(request);
    if (!ctx) return bad('Authentication required', 401);
    const legacy = this.resolveLegacyIdentity(ctx.email);
    if (!legacy) return bad('not authenticated', 401);
    const requireCapability = await request.json().then((b) => b?.requireCapability).catch(() => undefined);
    const capabilityOk = !requireCapability || legacy.legacyRole === 'Admin'
      || (Array.isArray(requireCapability) ? requireCapability.some((c) => legacy.capabilities?.[c]) : !!legacy.capabilities?.[requireCapability]);
    if (!capabilityOk) return bad('Not permitted', 403);
    const companies = this.combinedCompanyIds(legacy);
    return json({ ok: true, companies, openable: legacy.openableCompanyIds || companies, actor: { legacyId: legacy.legacyId, legacyName: legacy.legacyName, legacyRole: legacy.legacyRole, email: ctx.email } });
  }
  async applicationMetadataWrite(request) {
    const body = await request.json();
    const op = String(body.op || '');
    return withScopedMetaDb(this.db, () => {
      switch (op) {
        case 'setScoreWeights': return json(RetailerStore.setScoreWeights(body.patch || {}, body.author, body.note));
        case 'rollbackScoreWeights': return json(RetailerStore.rollbackScoreWeights(Number(body.versionId), body.author));
        case 'piCreateRule': return json(PI.piCreateRule(body.payload || {}));
        default: return bad('Unknown application-metadata write op', 400);
      }
    });
  }
  async productIntelligenceSeedBrandRules(request) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) return bad('Authentication required', 401);
    const legacy = this.resolveLegacyIdentity(ctx.email);
    if (!legacy) return bad('Authentication required', 401);
    const combinedWarehouses = await this.fanOutPricingFacts(legacy);
    const { brands, rulesCreated, ruleEntries } = withScopedMetaDb(this.db, () => withScopedCombinedWarehouses(combinedWarehouses, () => PI.createMissingBrandRules(combinedWarehouses)));
    let classified = 0;
    await Promise.all(combinedWarehouses.map(async (wh) => {
      const stub = this.env.AVATAR_COMPANY_HOT.get(this.env.AVATAR_COMPANY_HOT.idFromName(wh.key));
      const response = await stub.fetch(new Request('https://avatar.internal/compat/product-intelligence/apply-brand-rules-to-unknown', { method: 'POST', headers: { 'x-avatar-edge-authorization': this.env.NATIVE_EDGE_SHARED_SECRET, 'content-type': 'application/json' }, body: JSON.stringify({ ruleEntries }) }));
      const payload = await response.json().catch(() => null);
      if (response.ok && payload?.ok !== false && typeof payload?.classified === 'number') classified += payload.classified;
    }));
    return json({ ok: true, brands, rulesCreated, classified });
  }
  async applyQueuedWrites(request) {
    const body = await request.json();
    const notifications = Array.isArray(body.notifications) ? body.notifications : [];
    const audits = Array.isArray(body.audits) ? body.audits : [];
    if (notifications.length > 200 || audits.length > 200) fail('Too many queued identity writes');
    return withScopedMetaDb(this.db, () => {
      for (const entry of notifications) Iam.notify(entry);
      for (const entry of audits) Iam.audit(entry);
      return json({ ok: true, appliedNotifications: notifications.length, appliedAudits: audits.length });
    });
  }
  async identityCreateUser(request) {
    const ctx = await this.requireManageUsers(request);
    const body = await request.json();
    const { name, email, mobile, username, password, role, active, firmAccess, seniorSalesmanId, linkedLedgerGroup } = body || {};
    if (!name || !username || !password) return bad('name, username and password are required', 400);
    if (!Iam.ROLES.includes(role)) return bad(`role must be one of ${Iam.ROLES.join(', ')}`, 400);
    const digest = await passwordHash(password);
    return withScopedMetaDb(this.db, () => {
      if (Iam.getUserByUsername(username)) return bad('username already exists', 400);
      if (seniorSalesmanId && role !== 'Salesman') return bad('Only a Salesman can report to a Senior Salesman', 400);
      const seniorError = Iam.validateSeniorSalesman(seniorSalesmanId);
      if (seniorError) return bad(seniorError, 400);
      const ts = nowIso();
      const isSalesmanRole = role === 'Salesman' || role === 'Senior Salesman';
      const id = this.db.transaction(() => {
        const r = this.db.prepare(`INSERT INTO users (name, email, mobile, username, password_hash, password_salt, password_algo, role, active, senior_salesman_id, created_at, updated_at)
          VALUES (?,?,?,?,?,?,'pbkdf2',?,?,?,?,?)`).run(name, email || '', mobile || '', username, digest.hash, digest.salt, role, active === false ? 0 : 1, seniorSalesmanId || null, ts, ts);
        const newId = r.lastInsertRowid;
        if (Array.isArray(firmAccess)) Iam.setFirmAccess(newId, firmAccess);
        if (isSalesmanRole && linkedLedgerGroup) {
          this.db.prepare(`INSERT INTO salesman_profiles (user_id, salesman_name, linked_ledger_group, senior_salesman_id, active, created_at, updated_at) VALUES (?,?,?,?,1,?,?)`).run(newId, name, linkedLedgerGroup, seniorSalesmanId || null, ts, ts);
        }
        if (seniorSalesmanId) this.db.prepare('INSERT OR IGNORE INTO senior_salesman_mappings (senior_user_id, junior_user_id, created_at) VALUES (?,?,?)').run(seniorSalesmanId, newId, ts);
        return newId;
      })();
      Iam.audit({ userName: ctx.legacyName, module: 'User Management', action: 'User created', entityType: 'user', entityId: id, after: { name, username, role, linkedLedgerGroup, seniorSalesmanId } });
      return json({ ok: true, id, user: Iam.getUser(id) });
    });
  }
  async identityUpdateUser(request, userId) {
    const ctx = await this.requireManageUsers(request);
    const body = await request.json();
    const digest = body.password ? await passwordHash(body.password) : null;
    return withScopedMetaDb(this.db, () => {
      const cur = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      if (!cur) return bad('user not found', 404);
      const effectiveRole = body.role != null ? body.role : cur.role;
      if (body.seniorSalesmanId && effectiveRole !== 'Salesman') return bad('Only a Salesman can report to a Senior Salesman', 400);
      if (body.seniorSalesmanId && Number(body.seniorSalesmanId) === Number(userId)) return bad('A user cannot report to themselves.', 400);
      if (body.seniorSalesmanId) { const seniorError = Iam.validateSeniorSalesman(body.seniorSalesmanId); if (seniorError) return bad(seniorError, 400); }
      const fields = {};
      if (body.name != null) fields.name = body.name;
      if (body.email != null) fields.email = body.email;
      if (body.mobile != null) fields.mobile = body.mobile;
      if (body.role != null) { if (!Iam.ROLES.includes(body.role)) return bad('invalid role', 400); fields.role = body.role; }
      if (body.active != null) fields.active = body.active ? 1 : 0;
      if (body.seniorSalesmanId !== undefined) fields.senior_salesman_id = body.seniorSalesmanId;
      if (digest) { fields.password_hash = digest.hash; fields.password_salt = digest.salt; fields.password_algo = 'pbkdf2'; }
      const ts = nowIso();
      const isSalesmanRole = effectiveRole === 'Salesman' || effectiveRole === 'Senior Salesman';
      this.db.transaction(() => {
        if (Object.keys(fields).length) this.db.prepare(`UPDATE users SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...fields, ts, id: userId });
        if (Array.isArray(body.firmAccess)) Iam.setFirmAccess(userId, body.firmAccess);
        if (body.linkedLedgerGroup !== undefined && isSalesmanRole) Iam.upsertSalesmanProfile({ userId, salesmanName: body.name || cur.name, linkedLedgerGroup: body.linkedLedgerGroup, seniorSalesmanId: body.seniorSalesmanId !== undefined ? body.seniorSalesmanId : cur.senior_salesman_id, author: ctx.legacyName });
        if (body.seniorSalesmanId !== undefined) {
          this.db.prepare('DELETE FROM senior_salesman_mappings WHERE junior_user_id = ?').run(userId);
          if (body.seniorSalesmanId) this.db.prepare('INSERT OR IGNORE INTO senior_salesman_mappings (senior_user_id, junior_user_id, created_at) VALUES (?,?,?)').run(body.seniorSalesmanId, userId, ts);
        }
        if (cur.role === 'Senior Salesman' && (effectiveRole !== 'Senior Salesman' || body.active === false)) this.db.prepare('DELETE FROM senior_salesman_mappings WHERE senior_user_id = ?').run(userId);
      })();
      const roleChanged = body.role != null && body.role !== cur.role;
      Iam.audit({ userName: ctx.legacyName, module: 'User Management', action: roleChanged ? 'Role changed' : 'User edited', entityType: 'user', entityId: userId, before: Iam.userPublic(cur), after: { ...body, password: body.password ? '(changed)' : undefined } });
      return json({ ok: true, user: Iam.getUser(userId) });
    });
  }
  async identityPermissionMatrixWrite(request, role) {
    const ctx = await this.requireManageUsers(request);
    const body = await request.json();
    return withScopedMetaDb(this.db, () => {
      const r = Iam.updateRolePermissions(role, body || {});
      if (r.ok) Iam.audit({ userName: ctx.legacyName, module: 'User Management', action: 'Permission changed', entityType: 'role', entityId: role, before: r.before, after: r.after });
      return json(r, r.ok ? 200 : 400);
    });
  }
  async identityPageAccessWrite(request, role) {
    const ctx = await this.requireManageUsers(request);
    const body = await request.json();
    return withScopedMetaDb(this.db, () => {
      const r = Iam.updateRolePageAccess(role, body || {});
      if (r.ok) Iam.audit({ userName: ctx.legacyName, module: 'User Management', action: 'Page access changed', entityType: 'role', entityId: role, before: r.before, after: r.after });
      return json(r, r.ok ? 200 : 400);
    });
  }
  async identitySalesmanProfileWrite(request) {
    const ctx = await this.requireManageUsers(request);
    const body = await request.json();
    return withScopedMetaDb(this.db, () => json(Iam.upsertSalesmanProfile({ ...body, author: ctx.legacyName })));
  }
  async identitySeniorMappingWrite(request) {
    const ctx = await this.requireManageUsers(request);
    const body = await request.json();
    return withScopedMetaDb(this.db, () => {
      const r = Iam.setSeniorMapping(body.seniorUserId, body.juniorUserId);
      if (r.ok) Iam.audit({ userName: ctx.legacyName, module: 'User Management', action: 'Senior/junior mapping changed', entityType: 'user', entityId: body.juniorUserId, after: body });
      return json(r, r.ok ? 200 : 400);
    });
  }
  async identitySeniorMappingDelete(request) {
    await this.requireManageUsers(request);
    const body = await request.json();
    return withScopedMetaDb(this.db, () => json(Iam.removeSeniorMapping(body.seniorUserId, body.juniorUserId)));
  }
  async identitySecuritySettingsWrite(request) {
    await this.requireManageUsers(request);
    const body = await request.json();
    return withScopedMetaDb(this.db, () => json(Iam.saveSecuritySettings(body || {})));
  }
  async requireManageUsers(request) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) fail('Authentication required', 401);
    const legacy = this.resolveLegacyIdentity(ctx.email);
    if (!legacy || !(legacy.legacyRole === 'Admin' || legacy.capabilities?.manageUsers)) fail('Not permitted', 403);
    return legacy;
  }
  legacySyncState() {
    const state = this.db.prepare('SELECT last_synced_at AS lastSyncedAt, source_checksum AS sourceChecksum, row_counts_json AS rowCountsJson FROM legacy_iam_sync_state WHERE id = 1').get();
    return state ? { lastSyncedAt: state.lastSyncedAt, sourceChecksum: state.sourceChecksum, rowCounts: JSON.parse(state.rowCountsJson || '{}') } : { lastSyncedAt: null, sourceChecksum: null, rowCounts: {} };
  }
  async iamGlobalRead(request) {
    const body = await request.json();
    const kind = String(body.kind || '');
    const capability = body.capability ? String(body.capability) : null;
    const ctx = await this.context(request);
    if (!ctx) return bad('Authentication required', 401);
    const legacy = this.resolveLegacyIdentity(ctx.email);
    if (capability && !(legacy && (legacy.legacyRole === 'Admin' || legacy.capabilities?.[capability]))) return bad('Not permitted', 403);
    return withScopedMetaDb(this.db, () => {
      switch (kind) {
        case 'me': {
          const user = Iam.getUserByEmail(ctx.email);
          if (!user) return json({ ok: false, error: 'not authenticated' });
          return json({ ok: true, user, permissions: Iam.getPermissionsForRole(user.role) });
        }
        case 'users': return json({ ok: true, rows: Iam.listUsers() });
        case 'roles': return json({ ok: true, rows: Iam.ROLES });
        case 'permissionMatrix': return json({ ok: true, matrix: Iam.getPermissionMatrix() });
        case 'pageAccess': return json({ ok: true, rows: Iam.getPageAccess() });
        case 'salesmanProfiles': return json({ ok: true, rows: Iam.listSalesmanProfiles() });
        case 'seniorMappings': return json({ ok: true, rows: Iam.listSeniorMappings() });
        case 'auditLogs': return json({ ok: true, rows: Iam.listAuditLogs(body.query || {}) });
        case 'sessionLogs': return json({ ok: true, rows: Iam.listSessions() });
        case 'securitySettings': return json({ ok: true, settings: Iam.getSecuritySettings() });
        default: return bad('Unknown IAM read kind', 400);
      }
    });
  }
  audit(event, company = null, user = null, detail = {}) { this.db.prepare('INSERT INTO native_audit_events (event_id, company_id, user_id, event_type, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(crypto.randomUUID(), company, user, event, JSON.stringify(detail), nowIso()); }
  async createSession(user, request, mfa) { const token = randomToken(); const csrf = randomToken(24); const ttl = mfa ? (Number(this.env?.NATIVE_SESSION_TTL_SECONDS) || SESSION_SECONDS) : PENDING_MFA_SECONDS; const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || ''; this.db.prepare('INSERT INTO native_sessions (session_hash,user_id,csrf_token,mfa_verified,created_at,expires_at,last_seen_at,user_agent,ip_hash) VALUES (?,?,?,?,?,?,?,?,?)').run(await sha256(token), user.user_id, csrf, mfa ? 1 : 0, nowIso(), nowSeconds() + ttl, nowIso(), String(request.headers.get('user-agent') || '').slice(0, 300), await sha256(ip)); return { token, csrf, ttl }; }
  async context(request, { mfa = true, mutate = false } = {}) { const bearer = readBearer(request); const token = bearer || readCookie(request); if (!token) return null; if (mutate && !bearer) sameOrigin(request); const row = this.db.prepare(`SELECT s.session_hash,s.csrf_token,s.mfa_verified,s.expires_at,u.user_id,u.company_id,u.email,u.display_name,u.role,u.status,u.mfa_enabled,u.mfa_exempt,u.replacement_role,u.replacement_company,u.service_role,u.service_centre_id,u.last_login_at,u.created_at FROM native_sessions s JOIN native_users u ON u.user_id=s.user_id WHERE s.session_hash=?`).get(await sha256(token)); if (!row || row.status !== 'active' || Number(row.expires_at) <= nowSeconds()) { if (row?.session_hash) this.db.prepare('DELETE FROM native_sessions WHERE session_hash=?').run(row.session_hash); return null; } if (mutate && !bearer && !constantTimeEqual(request.headers.get('x-avatar-csrf'), row.csrf_token)) fail('CSRF validation failed', 403); if (mfa && !row.mfa_exempt && (!row.mfa_enabled || !row.mfa_verified)) fail('Multi-factor authentication is required', 401); this.db.prepare('UPDATE native_sessions SET last_seen_at=? WHERE session_hash=?').run(nowIso(), row.session_hash); return row; }
  async lockout() { return false; }
  recordLogin(key, success) { if (success) return this.db.prepare('DELETE FROM native_login_attempts WHERE attempt_key=?').run(key); const old = this.db.prepare('SELECT attempts,first_attempt_at AS firstAt FROM native_login_attempts WHERE attempt_key=?').get(key); const now = nowSeconds(); const first = old && now - Number(old.firstAt) < LOGIN_WINDOW_SECONDS ? Number(old.firstAt) : now; const attempts = old && first === Number(old.firstAt) ? Number(old.attempts) + 1 : 1; this.db.prepare('INSERT INTO native_login_attempts (attempt_key,attempts,first_attempt_at,locked_until,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(attempt_key) DO UPDATE SET attempts=excluded.attempts,first_attempt_at=excluded.first_attempt_at,locked_until=excluded.locked_until,updated_at=excluded.updated_at').run(key, attempts, first, attempts >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_WINDOW_SECONDS : 0, nowIso()); }

  async bootstrap(request) {
    if (!constantTimeEqual(request.headers.get('x-avatar-bootstrap-authorized'), 'yes')) return bad('Unauthorized', 401);
    const body = await readJson(request); const company = companyId(body.companyId); const name = displayName(body.companyName || company); const owners = this.db.prepare("SELECT COUNT(*) AS count FROM native_users WHERE company_id=? AND role='owner'").get(company);
    if (Number(owners?.count || 0)) return bad('An owner account already exists for this company', 409);
    const at = nowIso(); const user = { user_id: crypto.randomUUID(), company_id: company, email: email(body.email), display_name: displayName(body.name), role: 'owner', status: 'active', mfa_enabled: 0, created_at: at };
    const digest = await passwordHash(body.password);
    this.db.transaction(() => { const existing = this.db.prepare('SELECT status FROM native_companies WHERE company_id=?').get(company); if (existing?.status === 'disabled') fail('Company workspace is disabled', 403); if (!existing) this.db.prepare('INSERT INTO native_companies (company_id,display_name,status,created_at,updated_at) VALUES (?,?,?,?,?)').run(company, name, 'active', at, at); this.db.prepare('INSERT INTO native_users (user_id,company_id,email,display_name,password_hash,password_salt,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(user.user_id, company, user.email, user.display_name, digest.hash, digest.salt, user.role, user.status, at, at); this.audit('native_owner_bootstrapped', company, user.user_id); })();
    const session = await this.createSession(user, request, false); return json({ ok: true, user: publicUser(user), mfaEnrollmentRequired: true, csrfToken: session.csrf }, 201, { 'set-cookie': cookie(session.token, session.ttl) });
  }
  async resetOwnerPassword(request) {
    if (!constantTimeEqual(request.headers.get('x-avatar-bootstrap-authorized'), 'yes')) return bad('Unauthorized', 401);
    const body = await readJson(request);
    const company = companyId(body.companyId);
    if (!body.email) return bad('email is required', 400);
    const targetEmail = email(body.email);
    const owners = this.db.prepare("SELECT user_id,email,role FROM native_users WHERE company_id=? AND email=? AND status='active'").all(company, targetEmail);
    if (!owners.length) return bad('No active account with that email exists for this company', 404);
    const digest = await passwordHash(body.newPassword);
    const at = nowIso();
    this.db.transaction(() => {
      for (const owner of owners) {
        this.db.prepare('UPDATE native_users SET password_hash=?,password_salt=?,updated_at=? WHERE user_id=?').run(digest.hash, digest.salt, at, owner.user_id);
        this.db.prepare('DELETE FROM native_sessions WHERE user_id=?').run(owner.user_id);
      }
    })();
    this.audit('native_owner_password_reset', company, owners[0].user_id, { count: owners.length });
    return json({ ok: true, userIds: owners.map((o) => o.user_id), emails: owners.map((o) => o.email), roles: owners.map((o) => o.role) });
  }
  async clearLoginLockouts(request) {
    if (!constantTimeEqual(request.headers.get('x-avatar-bootstrap-authorized'), 'yes')) return bad('Unauthorized', 401);
    const cleared = this.db.prepare('DELETE FROM native_login_attempts').run();
    return json({ ok: true, cleared: cleared.changes });
  }
  async login(request) {
    const body = await readJson(request);
    if ((typeof body.mfaCode === 'string' && body.mfaCode.length > 0) || (typeof body.client === 'string' && body.client.length > 0)) return this.mobileLogin(body, request);
    const byCompany = String(body.companyId || '').trim() !== '';
    const mail = email(body.email); const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    let company = byCompany ? companyId(body.companyId) : '*';
    const key = await sha256(`${mail}:${company}:${ip}`);
    if (await this.lockout(key)) return bad('Too many login attempts. Try again later.', 429);
    let user = null; let valid = false;
    const candidates = byCompany
      ? [this.db.prepare("SELECT * FROM native_users WHERE company_id=? AND email=? AND status='active'").get(company, mail)].filter(Boolean)
      : this.db.prepare("SELECT * FROM native_users WHERE email=? AND status='active' ORDER BY coalesce(last_login_at, '') DESC, created_at DESC").all(mail);
    for (const candidate of candidates) {
      if (await passwordMatches(body.password, candidate.password_hash, candidate.password_salt)) { user = candidate; valid = true; break; }
    }
    if (user) company = user.company_id;
    this.recordLogin(key, valid);
    if (!valid) { this.audit('native_login_failed', company, null, { email: mail, ipHash: await sha256(ip) }); return bad('Invalid email or password', 401); }
    if (user.service_role && !['owner', 'admin'].includes(user.role) && !this.resolveLegacyIdentity(user.email)) return bad('This login is for the Service Centre phone app. Sign in there.', 403);
    const session = await this.createSession(user, request, user.mfa_exempt ? true : !user.mfa_enabled); this.db.prepare('UPDATE native_users SET last_login_at=?,updated_at=? WHERE user_id=?').run(nowIso(), nowIso(), user.user_id); this.audit('native_login', company, user.user_id, { mfaRequired: !!user.mfa_enabled && !user.mfa_exempt }); return json({ ok: true, user: publicUser(user), mfaRequired: user.mfa_exempt ? false : !!user.mfa_enabled, mfaEnrollmentRequired: user.mfa_exempt ? false : !user.mfa_enabled, csrfToken: session.csrf }, 200, { 'set-cookie': cookie(session.token, session.ttl) });
  }
  async mobileLogin(body, request) {
    const firmGiven = String(body.firm || body.companyId || '').trim() !== '';
    let company = firmGiven ? companyId(body.firm || body.companyId) : '*';
    const mail = email(body.username || body.email);
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const key = await sha256(`mobile:${mail}:${company}:${ip}`);
    if (await this.lockout(key)) return bad('Too many login attempts. Try again later.', 429);
    let user = null;
    let validPassword = false;
    if (firmGiven) {
      user = this.db.prepare("SELECT * FROM native_users WHERE company_id=? AND email=? AND status='active'").get(company, mail)
        || this.db.prepare("SELECT * FROM native_users WHERE replacement_company=? AND replacement_role IS NOT NULL AND email=? AND status='active'").get(company, mail);
      validPassword = !!user && await passwordMatches(body.password, user.password_hash, user.password_salt);
    } else {
      for (const candidate of this.db.prepare("SELECT * FROM native_users WHERE email=? AND status='active' ORDER BY coalesce(last_login_at, '') DESC, created_at DESC").all(mail)) {
        if (await passwordMatches(body.password, candidate.password_hash, candidate.password_salt)) { user = candidate; validPassword = true; break; }
      }
      if (user) company = user.company_id;
    }
    if (!validPassword) { this.recordLogin(key, false); this.audit('native_mobile_login_failed', company, null, { email: mail, reason: 'invalid_credentials', ipHash: await sha256(ip) }); return bad('Invalid username or password', 401); }
    if (!user.mfa_exempt && !user.replacement_role && !user.service_role) {
      if (!user.mfa_enabled || !user.mfa_secret_ciphertext) { this.recordLogin(key, false); this.audit('native_mobile_login_failed', company, user.user_id, { reason: 'mfa_not_enrolled' }); return bad('Multi-factor authentication is required. Complete MFA enrollment through the web app before signing in on mobile.', 401); }
      const validMfa = await validTotp(await open(user.mfa_secret_ciphertext, this.env.NATIVE_IDENTITY_ENCRYPTION_SECRET, `totp:${user.user_id}`), body.mfaCode);
      this.recordLogin(key, validMfa);
      if (!validMfa) { this.audit('native_mobile_login_failed', company, user.user_id, { reason: 'invalid_mfa' }); return bad('Invalid username, password, or verification code', 401); }
    } else {
      this.recordLogin(key, true);
    }
    const session = await this.createSession(user, request, true);
    const refreshToken = randomToken();
    this.db.prepare('INSERT INTO native_mobile_refresh_tokens (token_hash,user_id,company_id,session_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)').run(await sha256(refreshToken), user.user_id, company, await sha256(session.token), nowIso(), nowSeconds() + MOBILE_REFRESH_SECONDS);
    this.db.prepare('UPDATE native_users SET last_login_at=?,updated_at=? WHERE user_id=?').run(nowIso(), nowIso(), user.user_id);
    this.audit('native_mobile_login', company, user.user_id, { client: String(body.client || '').slice(0, 64) });
    const mobileRole = String(body.client || '') === 'replacement-android'
      ? (user.role === 'owner' || user.role === 'admin' ? 'ADMIN' : (user.replacement_role || 'VIEWER'))
      : user.role;
    return json({
      mfaComplete: true,
      accessToken: session.token,
      refreshToken,
      firm: company,
      user: { id: user.user_id, username: user.email, name: user.display_name, role: mobileRole },
      permissions: mobilePermissionsForRole(user.role),
      expiresAt: (nowSeconds() + session.ttl) * 1000,
    }, 200);
  }
  async refreshMobileSession(request) {
    const body = await readJson(request);
    const company = companyId(body.firm);
    const presented = String(body.refreshToken || '');
    if (!presented) return bad('refreshToken is required', 400);
    const row = this.db.prepare('SELECT * FROM native_mobile_refresh_tokens WHERE token_hash=?').get(await sha256(presented));
    if (!row || row.company_id !== company || Number(row.expires_at) <= nowSeconds()) { if (row?.token_hash) this.db.prepare('DELETE FROM native_mobile_refresh_tokens WHERE token_hash=?').run(row.token_hash); return bad('Refresh token is invalid or expired', 401); }
    const user = this.db.prepare("SELECT * FROM native_users WHERE user_id=? AND status='active'").get(row.user_id);
    if (!user || (user.company_id !== company && user.replacement_company !== company)) { this.db.prepare('DELETE FROM native_mobile_refresh_tokens WHERE token_hash=?').run(row.token_hash); return bad('Refresh token is invalid or expired', 401); }
    this.db.prepare('DELETE FROM native_mobile_refresh_tokens WHERE token_hash=?').run(row.token_hash);
    this.db.prepare('DELETE FROM native_sessions WHERE session_hash=?').run(row.session_hash);
    const session = await this.createSession(user, request, true);
    const refreshToken = randomToken();
    this.db.prepare('INSERT INTO native_mobile_refresh_tokens (token_hash,user_id,company_id,session_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)').run(await sha256(refreshToken), user.user_id, company, await sha256(session.token), nowIso(), nowSeconds() + MOBILE_REFRESH_SECONDS);
    this.audit('native_mobile_refresh', company, user.user_id, {});
    return json({ mfaComplete: true, accessToken: session.token, refreshToken, firm: company, expiresAt: (nowSeconds() + session.ttl) * 1000 }, 200);
  }
  async mfaSetup(request) {
    const ctx = await this.context(request, { mfa: false, mutate: true }); if (!ctx) return bad('Authentication required', 401); const user = this.db.prepare('SELECT mfa_enabled AS enabled FROM native_users WHERE user_id=?').get(ctx.user_id); if (user?.enabled) return bad('Multi-factor authentication is already enabled', 409);
    const secret = base32(crypto.getRandomValues(new Uint8Array(20))); this.db.prepare('UPDATE native_users SET mfa_pending_ciphertext=?,updated_at=? WHERE user_id=?').run(await seal(secret, this.env.NATIVE_IDENTITY_ENCRYPTION_SECRET, `totp:${ctx.user_id}`), nowIso(), ctx.user_id); const label = encodeURIComponent(`Avatar BI:${ctx.email}`); return json({ ok: true, secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=Avatar%20BI&algorithm=SHA1&digits=6&period=30` });
  }
  async mfaConfirm(request) {
    const ctx = await this.context(request, { mfa: false, mutate: true }); if (!ctx) return bad('Authentication required', 401); const body = await readJson(request); const user = this.db.prepare('SELECT mfa_enabled AS enabled,mfa_pending_ciphertext AS pending FROM native_users WHERE user_id=?').get(ctx.user_id); if (!user?.pending || user.enabled) return bad('No pending MFA enrollment', 409); if (!await validTotp(await open(user.pending, this.env.NATIVE_IDENTITY_ENCRYPTION_SECRET, `totp:${ctx.user_id}`), body.code)) return bad('Invalid verification code', 401);
    const confirmTtl = Number(this.env?.NATIVE_SESSION_TTL_SECONDS) || SESSION_SECONDS;
    this.db.transaction(() => { this.db.prepare('UPDATE native_users SET mfa_enabled=1,mfa_secret_ciphertext=mfa_pending_ciphertext,mfa_pending_ciphertext=NULL,updated_at=? WHERE user_id=?').run(nowIso(), ctx.user_id); this.db.prepare('UPDATE native_sessions SET mfa_verified=1,expires_at=?,last_seen_at=? WHERE session_hash=?').run(nowSeconds() + confirmTtl, nowIso(), ctx.session_hash); this.audit('native_mfa_enabled', ctx.company_id, ctx.user_id); })(); return json({ ok: true, csrfToken: ctx.csrf_token }, 200, { 'set-cookie': cookie(readCookie(request), confirmTtl) });
  }
  async mfaVerify(request) {
    const ctx = await this.context(request, { mfa: false, mutate: true }); if (!ctx) return bad('Authentication required', 401); const body = await readJson(request); const user = this.db.prepare('SELECT mfa_enabled AS enabled,mfa_secret_ciphertext AS secret FROM native_users WHERE user_id=?').get(ctx.user_id); if (!user?.enabled || !user.secret) return bad('MFA is not configured', 409); if (!await validTotp(await open(user.secret, this.env.NATIVE_IDENTITY_ENCRYPTION_SECRET, `totp:${ctx.user_id}`), body.code)) return bad('Invalid verification code', 401); this.db.prepare('UPDATE native_sessions SET mfa_verified=1,expires_at=?,last_seen_at=? WHERE session_hash=?').run(nowSeconds() + SESSION_SECONDS, nowIso(), ctx.session_hash); this.audit('native_mfa_verified', ctx.company_id, ctx.user_id); return json({ ok: true, csrfToken: ctx.csrf_token }, 200, { 'set-cookie': cookie(readCookie(request), SESSION_SECONDS) });
  }
  async session(request) { const ctx = await this.context(request); if (!ctx) return bad('Authentication required', 401); return json({ ok: true, user: publicUser(ctx), csrfToken: ctx.csrf_token, permissions: mobilePermissionsForRole(ctx.role), expiresAt: Number(ctx.expires_at) * 1000, security: { mfa: true, companyScoped: true, deviceApproval: true, tallyWrites: 'dry-run-only-until-owner-approval', ai: 'local-only' } }); }
  async logout(request) {
    const token = readBearer(request) || readCookie(request);
    if (token) {
      const ctx = await this.context(request, { mfa: false, mutate: true });
      if (ctx) {
        this.db.prepare('DELETE FROM native_sessions WHERE session_hash=?').run(ctx.session_hash);
        this.db.prepare('DELETE FROM native_mobile_refresh_tokens WHERE session_hash=?').run(ctx.session_hash);
      }
    }
    return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  }
  async legacyLogin(request) {
    const body = await readJson(request);
    const username = String(body?.username || '').trim();
    const password = String(body?.password || '');
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const key = await sha256(`legacy-login:${username}:${ip}`);
    if (!username || !password) return bad('Invalid username or password', 401);
    if (await this.lockout(key)) return bad('Too many login attempts. Try again later.', 429);
    const { legacy, candidates } = withScopedMetaDb(this.db, () => {
      const row = Iam.getUserByUsername(username);
      if (!row || !row.active) return { legacy: null, candidates: [] };
      return { legacy: row, candidates: this.db.prepare("SELECT * FROM native_users WHERE email=? AND status='active'").all(row.email) };
    });
    if (!legacy) { this.recordLogin(key, false); return bad('Invalid username or password', 401); }
    if (candidates.length === 0) { this.recordLogin(key, false); return bad('Invalid username or password', 401); }
    if (candidates.length > 1) return bad('This account is linked to multiple companies. Please sign in through the native app.', 409);
    const user = candidates[0];
    const valid = await passwordMatches(password, user.password_hash, user.password_salt);
    this.recordLogin(key, valid);
    if (!valid) { this.audit('native_login_failed', user.company_id, null, { username, legacyFacade: true, ipHash: await sha256(ip) }); return bad('Invalid username or password', 401); }
    if (user.mfa_enabled) { this.audit('native_login_failed', user.company_id, user.user_id, { legacyFacade: true, reason: 'mfa_required' }); return bad('Multi-factor authentication is required. Please sign in through the native app.', 401); }
    const session = await this.createSession(user, request, true);
    this.db.prepare('UPDATE native_users SET last_login_at=?,updated_at=? WHERE user_id=?').run(nowIso(), nowIso(), user.user_id);
    this.audit('native_login', user.company_id, user.user_id, { legacyFacade: true });
    return json({ ok: true, token: session.token, expiresAt: new Date(nowSeconds() * 1000 + session.ttl * 1000).toISOString(), csrfToken: session.csrf, mfaRequired: false, mfaEnrollmentRequired: true, user: { id: user.user_id, name: user.display_name, email: user.email, username, role: user.role, active: true, seniorSalesmanId: null, firmAccess: [user.company_id], createdAt: user.created_at, updatedAt: user.updated_at, lastLoginAt: user.last_login_at || null } }, 200, { 'set-cookie': cookie(session.token, session.ttl) });
  }
  async legacyLogout(request) {
    const header = request.headers.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (token) {
      const hash = await sha256(token);
      this.db.prepare('DELETE FROM native_sessions WHERE session_hash=?').run(hash);
    }
    return json({ ok: true });
  }
  isAuthorizedForCompany(ctx, user, requested) {
    if (requested === ctx.company_id) return true;
    if (requested !== '__combined__' && this.withNewerBooks([ctx.company_id]).includes(requested)) return true;
    if (requested === '__combined__') return !!user.legacy?.combinedEligible;
    if (user.replacementRole && user.replacementCompany && requested === user.replacementCompany) return true;
    return (user.legacy?.openableCompanyIds || user.legacy?.firmAccess || []).includes(requested);
  }
  async authorize(request) { const ctx = await this.context(request); if (!ctx) return bad('Authentication required', 401); const body = await readJson(request); const requested = companyId(body.companyId); const user = this.enrichedUser(ctx); if (!this.isAuthorizedForCompany(ctx, user, requested)) return bad('Company scope mismatch', 403); return json({ ok: true, user, companyId: requested, csrfToken: ctx.csrf_token }); }

  async authorizeMutation(request) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) return bad('Authentication required', 401);
    const body = await readJson(request);
    const requested = companyId(body.companyId);
    const user = this.enrichedUser(ctx);
    if (!this.isAuthorizedForCompany(ctx, user, requested)) return bad('Company scope mismatch', 403);
    return json({ ok: true, user, companyId: requested, csrfToken: ctx.csrf_token });
  }

  async authorizeAction(request) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) return bad('Authentication required', 401);
    const body = await readJson(request);
    const requested = companyId(body.companyId);
    const user = this.enrichedUser(ctx);
    if (!this.isAuthorizedForCompany(ctx, user, requested)) return bad('Company scope mismatch', 403);
    const targetDeviceId = safeSegment(body.targetDeviceId, 'target device id');
    const device = this.db.prepare("SELECT device_id FROM native_devices WHERE device_id=? AND company_id=? AND status='active'").get(targetDeviceId, requested);
    if (!device) return bad('Target device is not active for this company', 403);
    return json({ ok: true, user, companyId: requested, targetDeviceId, csrfToken: ctx.csrf_token });
  }

  async authorizeDevice(request) {
    const MAX_DEVICE_AUTH_BODY_BYTES = 1.9 * 1024 * 1024;
    const declared = Number(request.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > MAX_DEVICE_AUTH_BODY_BYTES) fail('Device authorization request is too large', 413);
    const rawBody = await request.text();
    if (encoder.encode(rawBody).byteLength > MAX_DEVICE_AUTH_BODY_BYTES) fail('Device authorization request is too large', 413);
    let body;
    try { body = JSON.parse(rawBody || '{}'); } catch { return bad('Invalid device authorization JSON'); }
    const company = companyId(body.companyId);
    const deviceId = safeSegment(body.deviceId, 'device id');
    const method = String(request.headers.get('x-avatar-original-method') || '');
    const path = String(request.headers.get('x-avatar-original-path') || '');
    if (method !== 'POST' || !/^\/api\/native\/companion\/(?:poll|jobs\/[A-Za-z0-9._-]{1,128}\/complete)$/.test(path)) return bad('Device authorization path is invalid', 403);
    const device = this.db.prepare("SELECT * FROM native_devices WHERE device_id=? AND company_id=? AND status='active'").get(deviceId, company);
    if (!device) return bad('Active device not found', 401);
    const credential = await open(device.secret_ciphertext, this.env.NATIVE_IDENTITY_ENCRYPTION_SECRET, `device:${deviceId}`);
    const nonce = String(request.headers.get('x-avatar-nonce') || '');
    const valid = await verifyBridgeSignature({
      secret: credential,
      method,
      path,
      timestamp: request.headers.get('x-avatar-timestamp') || '',
      nonce,
      rawBody,
      suppliedSignature: request.headers.get('x-avatar-signature') || '',
    });
    if (!valid) return bad('Invalid enrolled-device signature', 401);
    const claimed = this.db.prepare('INSERT INTO native_device_replay_nonces (nonce,device_id,created_at) VALUES (?,?,?) ON CONFLICT(nonce) DO NOTHING RETURNING nonce').get(nonce, deviceId, nowIso());
    if (!claimed?.nonce) return bad('Enrolled-device request was already processed', 409);
    this.db.prepare("DELETE FROM native_device_replay_nonces WHERE created_at<?").run(new Date(Date.now() - (15 * 60 * 1000)).toISOString());
    this.db.prepare('UPDATE native_devices SET last_heartbeat_at=?,updated_at=? WHERE device_id=?').run(nowIso(), nowIso(), deviceId);
    return json({ ok: true, companyId: company, device: { id: deviceId, name: device.display_name, status: device.status } });
  }

  async users(request) {
    const ctx = await this.context(request);
    requireRole(ctx, 'owner', 'admin');
    const firm = new URL(request.url).searchParams.get('firm');
    let companies = [ctx.company_id];
    if (firm && firm !== ctx.company_id) {
      const user = this.enrichedUser(ctx);
      if (firm === '__combined__') {
        const openable = user.legacy?.openableCompanyIds || user.legacy?.firmAccess || [];
        companies = [...new Set([ctx.company_id, ...openable])].filter((id) => this.isAuthorizedForCompany(ctx, user, id));
      } else {
        let requested;
        try { requested = companyId(firm); } catch { return bad('Firm scope mismatch', 403); }
        if (!this.isAuthorizedForCompany(ctx, user, requested)) return bad('Firm scope mismatch', 403);
        companies = [requested];
      }
    }
    const list = this.db.prepare('SELECT user_id,company_id,email,display_name,mobile,role,status,mfa_enabled,mfa_exempt,replacement_role,replacement_company,service_role,service_centre_id,created_at,last_login_at FROM native_users WHERE company_id=? ORDER BY role,display_name');
    return json({ ok: true, users: companies.flatMap((id) => list.all(id)).map(publicUser) });
  }

  managedUser(ctx, id, columns = 'user_id,role,company_id') {
    const row = this.db.prepare(`SELECT ${columns} FROM native_users WHERE user_id=?`).get(id);
    if (!row) return null;
    if (row.company_id === ctx.company_id) return row;
    return this.isAuthorizedForCompany(ctx, this.enrichedUser(ctx), row.company_id) ? row : null;
  }
  async invite(request) { const ctx = await this.context(request, { mutate: true }); requireRole(ctx, 'owner', 'admin'); const body = await readJson(request); const role = String(body.role || 'member'); if (!ROLES.has(role) || role === 'owner') return bad('Invalid invitation role'); const code = randomToken(); const invite = { id: crypto.randomUUID(), company: ctx.company_id, mail: email(body.email), expires: nowSeconds() + INVITE_SECONDS }; this.db.prepare('INSERT INTO native_invites (invite_id,company_id,email,role,token_hash,created_by_user_id,status,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(invite.id, invite.company, invite.mail, role, await sha256(code), ctx.user_id, 'open', invite.expires, nowIso()); this.audit('native_invite_created', ctx.company_id, ctx.user_id, { inviteId: invite.id, role }); return json({ ok: true, invitation: { id: invite.id, email: invite.mail, role, expiresAt: invite.expires, code } }, 201); }
  async acceptInvite(request) { const body = await readJson(request); const code = String(body.code || ''); if (!/^[A-Za-z0-9_-]{32,160}$/.test(code)) return bad('Invalid invitation code', 401); const invite = this.db.prepare("SELECT * FROM native_invites WHERE token_hash=? AND status='open'").get(await sha256(code)); if (!invite || Number(invite.expires_at) <= nowSeconds()) return bad('Invitation is invalid or expired', 401); const mail = email(body.email); if (!constantTimeEqual(mail, invite.email)) return bad('Invitation email does not match', 401); if (this.db.prepare('SELECT user_id FROM native_users WHERE company_id=? AND email=?').get(invite.company_id, mail)) return bad('A user with this email already exists', 409); const at = nowIso(); const user = { user_id: crypto.randomUUID(), company_id: invite.company_id, email: mail, display_name: displayName(body.name), role: invite.role, status: 'active', mfa_enabled: 0, created_at: at }; const digest = await passwordHash(body.password); this.db.transaction(() => { this.db.prepare('INSERT INTO native_users (user_id,company_id,email,display_name,password_hash,password_salt,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(user.user_id, user.company_id, user.email, user.display_name, digest.hash, digest.salt, user.role, user.status, at, at); this.db.prepare("UPDATE native_invites SET status='accepted',accepted_at=? WHERE invite_id=? AND status='open'").run(at, invite.invite_id); this.audit('native_invite_accepted', user.company_id, user.user_id, { inviteId: invite.invite_id }); })(); const session = await this.createSession(user, request, false); return json({ ok: true, user: publicUser(user), mfaEnrollmentRequired: true, csrfToken: session.csrf }, 201, { 'set-cookie': cookie(session.token, session.ttl) }); }
  async createStaffUser(request) {
    const ctx = await this.context(request, { mutate: true });
    requireRole(ctx, 'owner', 'admin');
    const body = await readJson(request);
    let homeCompany = ctx.company_id;
    if (body.firm != null && String(body.firm) !== ctx.company_id) {
      let requested;
      try { requested = companyId(body.firm); } catch { return bad('Firm scope mismatch', 403); }
      if (requested === '__combined__' || !this.isAuthorizedForCompany(ctx, this.enrichedUser(ctx), requested)) return bad('Firm scope mismatch', 403);
      homeCompany = requested;
    }
    const role = String(body.role || '');
    if (!ROLES.has(role) || role === 'owner') return bad('Invalid role', 400);
    const mail = email(body.userId ?? body.email);
    if (this.db.prepare('SELECT user_id FROM native_users WHERE company_id=? AND email=?').get(homeCompany, mail)) return bad('A user with this identity already exists', 409);
    const password = String(body.password || '');
    if (password.length < 6) return bad('Password must be at least 6 characters', 400);
    let replacementRole = null;
    if (body.replacementRole) {
      const value = String(body.replacementRole).toUpperCase();
      if (!['ADMIN', 'PICKUP', 'OFFICE', 'VIEWER'].includes(value)) return bad('Invalid replacement role', 400);
      replacementRole = value;
    }
    let serviceRole = null;
    try { serviceRole = this.serviceRoleValue(body.serviceRole); } catch (error) { return bad(error.message, error.status || 400); }
    const serviceCentreId = serviceRole && Number(body.serviceCentreId) > 0 ? Math.trunc(Number(body.serviceCentreId)) : null;
    const mfaExempt = (body.mfaExempt === true || replacementRole || serviceRole) ? 1 : 0;
    let replacementCompany = null;
    try { replacementCompany = replacementRole ? this.replacementCompanyValue(body.replacementCompany) : null; } catch (error) { return bad(error.message, error.status || 400); }
    const at = nowIso();
    const user = { user_id: crypto.randomUUID(), company_id: homeCompany, email: mail, display_name: displayName(body.name || mail), mobile: body.mobile ? String(body.mobile).slice(0, 40) : null, role, status: 'active', mfa_exempt: mfaExempt, replacement_role: replacementRole, replacement_company: replacementCompany, service_role: serviceRole, service_centre_id: serviceCentreId, created_at: at };
    const digest = await passwordHash(password);
    this.db.prepare('INSERT INTO native_users (user_id,company_id,email,display_name,mobile,password_hash,password_salt,role,status,mfa_exempt,replacement_role,replacement_company,service_role,service_centre_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(user.user_id, user.company_id, user.email, user.display_name, user.mobile, digest.hash, digest.salt, user.role, user.status, user.mfa_exempt, user.replacement_role, user.replacement_company, user.service_role, user.service_centre_id, at, at);
    this.audit('native_user_created_direct', homeCompany, ctx.user_id, { targetUserId: user.user_id, role, mfaExempt: !!mfaExempt, createdFrom: ctx.company_id });
    return json({ ok: true, user: publicUser(user) }, 201);
  }
  async resetStaffPassword(request, targetId) {
    const ctx = await this.context(request, { mutate: true });
    requireRole(ctx, 'owner', 'admin');
    const id = safeSegment(targetId, 'user id');
    const target = this.managedUser(ctx, id);
    if (!target) return bad('User not found', 404);
    if (target.role === 'owner') return bad('The owner account\'s password cannot be reset here', 403);
    const body = await readJson(request);
    const password = String(body.newPassword || '');
    if (password.length < 6) return bad('Password must be at least 6 characters', 400);
    const digest = await passwordHash(password);
    this.db.prepare('UPDATE native_users SET password_hash=?,password_salt=?,updated_at=? WHERE user_id=?').run(digest.hash, digest.salt, nowIso(), id);
    this.audit('native_user_password_reset', target.company_id, ctx.user_id, { targetUserId: id });
    return json({ ok: true });
  }
  async updateStaffUser(request, targetId) {
    const ctx = await this.context(request, { mutate: true });
    requireRole(ctx, 'owner', 'admin');
    const id = safeSegment(targetId, 'user id');
    const target = this.managedUser(ctx, id, '*');
    if (!target) return bad('User not found', 404);
    const body = await readJson(request);
    if (target.role === 'owner') return bad('The owner account cannot be edited from this screen', 403);
    const fields = {};
    if (body.name != null) fields.display_name = displayName(body.name);
    if (body.email != null) {
      const mail = email(body.email);
      const clash = this.db.prepare('SELECT user_id FROM native_users WHERE company_id=? AND email=? AND user_id!=?').get(target.company_id, mail, id);
      if (clash) return bad('A user with this email already exists', 409);
      fields.email = mail;
    }
    if (body.mobile != null) fields.mobile = String(body.mobile).slice(0, 40) || null;
    if (body.role != null) {
      const role = String(body.role);
      if (!ROLES.has(role) || role === 'owner') return bad('Invalid role', 400);
      fields.role = role;
    }
    if (body.mfaExempt != null) fields.mfa_exempt = body.mfaExempt ? 1 : 0;
    if (body.replacementRole !== undefined) {
      const value = body.replacementRole ? String(body.replacementRole).toUpperCase() : null;
      if (value !== null && !['ADMIN', 'PICKUP', 'OFFICE', 'VIEWER'].includes(value)) return bad('Invalid replacement role', 400);
      fields.replacement_role = value;
      if (value) fields.mfa_exempt = 1;
    }
    if (body.replacementCompany !== undefined) {
      try { fields.replacement_company = this.replacementCompanyValue(body.replacementCompany); } catch (error) { return bad(error.message, error.status || 400); }
    }
    if (body.serviceRole !== undefined) {
      try { fields.service_role = this.serviceRoleValue(body.serviceRole); } catch (error) { return bad(error.message, error.status || 400); }
      if (fields.service_role) fields.mfa_exempt = 1;
      if (!fields.service_role) fields.service_centre_id = null;
    }
    if (body.serviceCentreId !== undefined && (fields.service_role ?? target.service_role)) fields.service_centre_id = Number(body.serviceCentreId) > 0 ? Math.trunc(Number(body.serviceCentreId)) : null;
    if (!Object.keys(fields).length) return bad('Nothing to update', 400);
    const ts = nowIso();
    this.db.prepare(`UPDATE native_users SET ${Object.keys(fields).map((k) => `${k}=@${k}`).join(',')},updated_at=@ts WHERE user_id=@id`).run({ ...fields, ts, id });
    this.audit('native_user_updated', target.company_id, ctx.user_id, { targetUserId: id, fields: Object.keys(fields) });
    const updated = this.db.prepare('SELECT * FROM native_users WHERE user_id=?').get(id);
    const replacementAccountChanged = (fields.display_name !== undefined && fields.display_name !== target.display_name)
      || (fields.replacement_company !== undefined && fields.replacement_company !== (target.replacement_company || null));
    return json({ ok: true, user: publicUser(updated), replacementAccountChanged });
  }
  async deleteStaffUser(request, targetId) {
    const ctx = await this.context(request, { mutate: true });
    requireRole(ctx, 'owner', 'admin');
    const id = safeSegment(targetId, 'user id');
    const target = this.managedUser(ctx, id);
    if (!target) return bad('User not found', 404);
    if (target.role === 'owner') return bad('The owner account cannot be deleted', 403);
    if (target.user_id === ctx.user_id) return bad('You cannot delete your own account', 409);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM native_sessions WHERE user_id=?').run(id);
      this.db.prepare('DELETE FROM native_users WHERE user_id=?').run(id);
    })();
    this.audit('native_user_deleted', target.company_id, ctx.user_id, { targetUserId: id, role: target.role });
    return json({ ok: true, userId: id });
  }
  async changeOwnPassword(request) {
    const ctx = await this.context(request, { mutate: true });
    if (!ctx) return bad('Authentication required', 401);
    const body = await readJson(request);
    const user = this.db.prepare('SELECT password_hash,password_salt FROM native_users WHERE user_id=?').get(ctx.user_id);
    if (!user || !await passwordMatches(body.currentPassword, user.password_hash, user.password_salt)) return bad('Current password is incorrect', 401);
    const next = String(body.newPassword || '');
    if (next.length < 6) return bad('New password must be at least 6 characters', 400);
    const digest = await passwordHash(next);
    this.db.prepare('UPDATE native_users SET password_hash=?,password_salt=?,updated_at=? WHERE user_id=?').run(digest.hash, digest.salt, nowIso(), ctx.user_id);
    this.audit('native_user_changed_own_password', ctx.company_id, ctx.user_id, {});
    return json({ ok: true });
  }
  async devices(request) {
    const ctx = await this.context(request);
    requireRole(ctx, 'owner', 'admin');
    const devices = this.db.prepare('SELECT device_id,company_id,display_name,status,created_at,updated_at,last_heartbeat_at FROM native_devices WHERE company_id=? ORDER BY created_at DESC').all(ctx.company_id).map((row) => ({ id: row.device_id, companyId: row.company_id, name: row.display_name, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at, lastHeartbeatAt: row.last_heartbeat_at || null }));
    return json({ ok: true, devices });
  }

  activeDevicesForCompany(url) {
    const company = companyId(url.searchParams.get('companyId'));
    const rows = this.db.prepare("SELECT device_id FROM native_devices WHERE company_id=? AND status='active' ORDER BY created_at ASC").all(company);
    return json({ ok: true, deviceIds: rows.map((row) => row.device_id) });
  }

  async firmAccessCheck(request) {
    const body = await readJson(request);
    const requested = companyId(body.companyId);
    const userId = safeSegment(body.userId, 'user id');
    const row = this.db.prepare('SELECT user_id,company_id,email,status FROM native_users WHERE user_id=?').get(userId);
    if (!row || row.status !== 'active') return json({ ok: true, allowed: false, reason: 'No such active user' });
    if (requested === row.company_id) return json({ ok: true, allowed: true, via: 'home company' });
    if (requested === '__combined__') return json({ ok: true, allowed: false, reason: 'Combined is a view, not a company' });
    const legacy = this.resolveLegacyIdentity(row.email);
    const allowed = (legacy.firmAccess || []).includes(requested);
    return json({ ok: true, allowed, via: allowed ? 'legacy firm access' : null, reason: allowed ? null : 'This account has no access to that firm' });
  }

  async createEnrollment(request) {
    const ctx = await this.context(request, { mutate: true });
    requireRole(ctx, 'owner', 'admin');
    const body = await readJson(request);
    const target = body.companyId ? companyId(body.companyId) : ctx.company_id;
    if (target === '__combined__') return bad('Choose a single firm for this device -- Combined is a view, not a company', 400);
    if (!this.isAuthorizedForCompany(ctx, this.enrichedUser(ctx), target)) return bad('Company scope mismatch', 403);
    const code = randomToken(24);
    const enrollment = { id: crypto.randomUUID(), expires: nowSeconds() + ENROLL_SECONDS, name: displayName(body.deviceName) };
    this.db.prepare('INSERT INTO native_device_enrollment_codes (enrollment_id,company_id,token_hash,display_name,created_by_user_id,status,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)').run(enrollment.id, target, await sha256(code), enrollment.name, ctx.user_id, 'open', enrollment.expires, nowIso());
    this.audit('native_device_enrollment_created', target, ctx.user_id, { enrollmentId: enrollment.id, deviceName: enrollment.name, requestedBy: ctx.company_id });
    return json({ ok: true, enrollment: { id: enrollment.id, deviceName: enrollment.name, companyId: target, expiresAt: enrollment.expires, code } }, 201);
  }

  async enrollDevice(request) {
    const body = await readJson(request);
    const code = String(body.code || '');
    if (!/^[A-Za-z0-9_-]{32,160}$/.test(code)) return bad('Invalid device enrollment code', 401);
    const enrollment = this.db.prepare("SELECT * FROM native_device_enrollment_codes WHERE token_hash=? AND status='open'").get(await sha256(code));
    if (!enrollment || Number(enrollment.expires_at) <= nowSeconds()) return bad('Device enrollment code is invalid or expired', 401);
    const id = safeSegment(body.deviceId || crypto.randomUUID(), 'device id');
    if (this.db.prepare('SELECT device_id FROM native_devices WHERE device_id=?').get(id)) return bad('Device identifier already registered', 409);
    const secret = randomToken();
    const ciphertext = await seal(secret, this.env.NATIVE_IDENTITY_ENCRYPTION_SECRET, `device:${id}`);
    const at = nowIso();
    const enrolled = this.db.transaction(() => {
      const used = this.db.prepare("UPDATE native_device_enrollment_codes SET status='used',used_at=?,used_by_device_id=? WHERE enrollment_id=? AND status='open' AND expires_at>?").run(at, id, enrollment.enrollment_id, nowSeconds());
      if (used.changes !== 1) return false;
      this.db.prepare('INSERT INTO native_devices (device_id,company_id,display_name,secret_ciphertext,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run(id, enrollment.company_id, enrollment.display_name, ciphertext, 'active', at, at);
      return true;
    })();
    if (!enrolled) return bad('Device enrollment code has already been used or expired', 409);
    this.audit('native_device_enrolled', enrollment.company_id, null, { enrollmentId: enrollment.enrollment_id, deviceId: id });
    return json({ ok: true, device: { id, companyId: enrollment.company_id, name: enrollment.display_name, credential: secret, credentialDelivery: 'one-time; store only in the local Avatar Sync encrypted credential store' } }, 201);
  }

  async revokeDevice(request, deviceId) {
    const ctx = await this.context(request, { mutate: true });
    requireRole(ctx, 'owner', 'admin');
    const id = safeSegment(deviceId, 'device id');
    const changed = this.db.prepare("UPDATE native_devices SET status='disabled',updated_at=? WHERE device_id=? AND company_id=? AND status='active'").run(nowIso(), id, ctx.company_id);
    if (changed.changes !== 1) return bad('Active device not found', 404);
    this.audit('native_device_revoked', ctx.company_id, ctx.user_id, { deviceId: id });
    return json({ ok: true, deviceId: id, status: 'disabled' });
  }

  async revokeUserSessions(request, userId) {
    const ctx = await this.context(request, { mutate: true });
    requireRole(ctx, 'owner', 'admin');
    const target = this.db.prepare('SELECT user_id,role FROM native_users WHERE user_id=? AND company_id=?').get(safeSegment(userId, 'user id'), ctx.company_id);
    if (!target) return bad('User not found', 404);
    if (target.user_id === ctx.user_id) return bad('Use sign out to end your own session', 409);
    if (ctx.role !== 'owner' && !['member', 'viewer'].includes(target.role)) return bad('Only an owner can revoke this user\'s sessions', 403);
    const removed = this.db.prepare('DELETE FROM native_sessions WHERE user_id=?').run(target.user_id);
    this.audit('native_user_sessions_revoked', ctx.company_id, ctx.user_id, { targetUserId: target.user_id, removed: removed.changes });
    return json({ ok: true, userId: target.user_id, sessionsRevoked: removed.changes });
  }

  async auditEvents(request) {
    const ctx = await this.context(request);
    requireRole(ctx, 'owner', 'admin');
    const events = this.db.prepare('SELECT event_id,company_id,user_id,event_type,detail_json,created_at FROM native_audit_events WHERE company_id=? ORDER BY created_at DESC LIMIT 200').all(ctx.company_id).map((row) => ({ id: row.event_id, companyId: row.company_id, userId: row.user_id || null, type: row.event_type, detail: JSON.parse(row.detail_json), createdAt: row.created_at }));
    return json({ ok: true, events });
  }

  async fetch(request) {
    try {
      this.assertEdge(request);
      this.ensureSchema();
      const path = new URL(request.url).pathname;
      const method = request.method;
      if (method === 'POST' && path === '/identity/bootstrap') return this.bootstrap(request);
      if (method === 'POST' && path === '/identity/reset-owner-password') return this.resetOwnerPassword(request);
      if (method === 'POST' && path === '/identity/clear-login-lockouts') return this.clearLoginLockouts(request);
      if (method === 'POST' && path === '/identity/login') return this.login(request);
      if (method === 'POST' && path === '/identity/refresh') return this.refreshMobileSession(request);
      if (method === 'POST' && path === '/identity/logout') return this.logout(request);
      if (method === 'POST' && path === '/identity/mfa/setup') return this.mfaSetup(request);
      if (method === 'POST' && path === '/identity/mfa/confirm') return this.mfaConfirm(request);
      if (method === 'POST' && path === '/identity/mfa/verify') return this.mfaVerify(request);
      if (method === 'GET' && path === '/identity/session') return this.session(request);
      if (method === 'POST' && path === '/identity/authorize') return this.authorize(request);
      if (method === 'POST' && path === '/identity/authorize-action') return this.authorizeAction(request);
      if (method === 'POST' && path === '/identity/authorize-mutation') return this.authorizeMutation(request);
      if (method === 'POST' && path === '/identity/authorize-device') return this.authorizeDevice(request);
      if (method === 'GET' && path === '/identity/users') return this.users(request);
      if (method === 'POST' && path === '/identity/invitations') return this.invite(request);
      if (method === 'POST' && path === '/identity/accept-invite') return this.acceptInvite(request);
      if (method === 'GET' && path === '/identity/devices') return this.devices(request);
      if (method === 'GET' && path === '/identity/devices/active-for-company') return this.activeDevicesForCompany(new URL(request.url));
      if (method === 'POST' && path === '/identity/firm-access') return await this.firmAccessCheck(request);
      if (method === 'POST' && path === '/identity/device-enrollments') return this.createEnrollment(request);
      if (method === 'POST' && path === '/identity/device-enroll') return this.enrollDevice(request);
      const device = path.match(/^\/identity\/devices\/([A-Za-z0-9_-]{1,160})\/revoke$/);
      if (method === 'POST' && device) return this.revokeDevice(request, device[1]);
      const userSessions = path.match(/^\/identity\/users\/([A-Za-z0-9_-]{1,160})\/sessions\/revoke$/);
      if (method === 'POST' && userSessions) return this.revokeUserSessions(request, userSessions[1]);
      if (method === 'POST' && path === '/identity/native-users') return this.createStaffUser(request);
      const resetPassword = path.match(/^\/identity\/native-users\/([A-Za-z0-9_-]{1,160})\/reset-password$/);
      if (method === 'POST' && resetPassword) return this.resetStaffPassword(request, resetPassword[1]);
      const updateUser = path.match(/^\/identity\/native-users\/([A-Za-z0-9_-]{1,160})$/);
      if (method === 'POST' && updateUser) return this.updateStaffUser(request, updateUser[1]);
      const deleteUser = path.match(/^\/identity\/native-users\/([A-Za-z0-9_-]{1,160})\/delete$/);
      if (method === 'POST' && deleteUser) return this.deleteStaffUser(request, deleteUser[1]);
      if (method === 'POST' && path === '/identity/change-password') return this.changeOwnPassword(request);
      if (method === 'GET' && path === '/identity/audit-events') return this.auditEvents(request);
      if (method === 'POST' && path === '/identity/legacy-sync/begin') return await this.legacySyncBegin(request);
      if (method === 'POST' && path === '/identity/legacy-sync/chunk') return await this.legacySyncChunk(request);
      if (method === 'POST' && path === '/identity/legacy-sync/commit') return await this.legacySyncCommit(request);
      if (method === 'GET' && path === '/identity/legacy-sync/state') return json({ ok: true, state: this.legacySyncState() });
      if (method === 'POST' && path === '/identity/lookups') return await this.lookups(request);
      if (method === 'POST' && path === '/identity/apply-queued-writes') return await this.applyQueuedWrites(request);
      if (method === 'POST' && path === '/identity/iam/read') return await this.iamGlobalRead(request);
      if (method === 'POST' && path === '/identity/application-metadata/read') return await this.applicationMetadataRead(request);
      if (method === 'POST' && path === '/identity/application-metadata/write') return await this.applicationMetadataWrite(request);
      if (method === 'POST' && path === '/api/product-intelligence/seed-brand-rules') return await this.productIntelligenceSeedBrandRules(request);
      if (method === 'POST' && path === '/identity/application-metadata/seed') return await this.seedApplicationMetadata(request);
      if (method === 'POST' && path === '/identity/hot-companies/register') return await this.registerHotCompany(request);
      if (method === 'POST' && path === '/identity/hot-companies/list') return await this.listHotCompanies(request);
      if (method === 'POST' && path === '/identity/company-lineage') return await this.setCompanyLineage(request);
      if (method === 'POST' && path === '/identity/hot-companies/shard-id') return await this.shardIdForCompany(request);
      if (method === 'POST' && path === '/identity/hot-companies/company-for-shard') return await this.companyForShard(request);
      if (method === 'POST' && path === '/identity/public-registry/register') return await this.registerPublicId(request);
      if (method === 'POST' && path === '/identity/public-registry/resolve') return await this.resolvePublicId(request);
      if (method === 'POST' && path === '/identity/combined/authorize') return await this.authorizeCombined(request);
      if (method === 'POST' && path === '/api/iam/users') return await this.identityCreateUser(request);
      if (method === 'POST' && path.match(/^\/api\/iam\/users\/(\d+)$/)) return await this.identityUpdateUser(request, Number(path.match(/^\/api\/iam\/users\/(\d+)$/)[1]));
      if (method === 'POST' && path.match(/^\/api\/iam\/permission-matrix\/([^/]+)$/)) return await this.identityPermissionMatrixWrite(request, decodeURIComponent(path.match(/^\/api\/iam\/permission-matrix\/([^/]+)$/)[1]));
      if (method === 'POST' && path.match(/^\/api\/iam\/page-access\/([^/]+)$/)) return await this.identityPageAccessWrite(request, decodeURIComponent(path.match(/^\/api\/iam\/page-access\/([^/]+)$/)[1]));
      if (method === 'POST' && path === '/api/iam/salesman-profiles') return await this.identitySalesmanProfileWrite(request);
      if (method === 'POST' && path === '/api/iam/senior-mappings') return await this.identitySeniorMappingWrite(request);
      if (method === 'POST' && path === '/api/iam/senior-mappings/delete') return await this.identitySeniorMappingDelete(request);
      if (method === 'POST' && path === '/api/iam/security-settings') return await this.identitySecuritySettingsWrite(request);
      if (method === 'POST' && path === '/identity/application-metadata/dump') return await this.dumpApplicationMetadata(request);
      if (method === 'GET' && isChatReadPath(path)) return await this.chatRead(request, new URL(request.url));
      const chatAttachmentWriteMatch = (path.match(/^\/api\/chat\/conversations\/\d+\/messages$/) || path.match(/^\/api\/chat\/conversations\/\d+\/payment$/)) && (request.headers.get('content-type') || '').startsWith('multipart/form-data');
      if (method === 'POST' && chatAttachmentWriteMatch) return await this.chatAttachmentWrite(request, path);
      const chatAttachmentDownloadMatch = path.match(/^\/api\/chat\/attachments\/(\d+)$/);
      if (method === 'GET' && chatAttachmentDownloadMatch) return await this.chatAttachmentDownload(request, Number(chatAttachmentDownloadMatch[1]));
      if (method === 'POST' && isChatWritePath(path)) return await this.chatWrite(request, path);
      if (method === 'POST' && PRICING_IMPORT_PATHS.has(path)) return await this.pricingImportRequest(request, path);
      if (method === 'POST' && path === '/api/public/account-confirmation/phone/otp/request') return await this.phonePortalOtpRequest(request);
      if (method === 'POST' && path === '/api/public/account-confirmation/phone/otp/verify') return await this.phonePortalOtpVerify(request);
      if (method === 'GET' && path === '/api/public/account-confirmation/phone/requests') return await this.phonePortalRequests(request, new URL(request.url));
      if (method === 'POST' && path === '/api/public/account-confirmation/phone/select') return await this.phonePortalSelect(request);
      if (method === 'POST' && path === '/api/auth/login') return await this.legacyLogin(request);
      if (method === 'POST' && path === '/api/auth/logout') return await this.legacyLogout(request);
      if ((method === 'GET' || method === 'POST') && (PRICING_METADATA_PATHS.has(path) || PRICING_WAREHOUSE_PATHS.has(path))) return await this.pricingRequest(request, new URL(request.url));
      if ((method === 'GET' || method === 'POST') && ACCOUNT_CONFIRMATION_METADATA_PATHS.has(path)) return await this.accountConfirmationMetadataRequest(request, new URL(request.url));
      return bad('Not found', 404);
    } catch (error) {
      return bad(String(error?.message || error), Number(error?.status) || 400);
    }
  }
}
