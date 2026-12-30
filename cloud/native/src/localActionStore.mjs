import { DurableObject } from 'cloudflare:workers';
import { constantTimeEqual, safeSegment } from '../../shared/bridgeProtocol.mjs';
import { createDoSqliteCompat } from '../../shared/doSqliteCompat.mjs';
import { callIdentity } from './iamCrossDoBridge.mjs';
import {

  LOCAL_ACTION_IDLE_POLL_SECONDS,
  LOCAL_ACTION_LEASE_SECONDS,
  LOCAL_ACTION_TERMINAL_STATUSES,
  actionStatus,
  canonicalActionJson,
  canListLocalActions,
  normalizeLocalActionCreate,
  normalizeLocalActionResult,
} from './localActionPolicy.mjs';

const encoder = new TextEncoder();
const MAX_COMPLETE_BODY_BYTES = 1.9 * 1024 * 1024;
const nowIso = () => new Date().toISOString();
const nowMs = () => Date.now();
const LOCAL_ACTION_ACTIVE_WINDOW_MS = 2 * 60 * 1000; 
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const terminal = (status) => LOCAL_ACTION_TERMINAL_STATUSES.has(String(status || ''));

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

async function readJson(request, maximum = 64 * 1024) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maximum) fail('Local action request is too large', 413);
  const raw = await request.text();
  if (encoder.encode(raw).byteLength > maximum) fail('Local action request is too large', 413);
  try { return JSON.parse(raw || '{}'); } catch { fail('Invalid local action JSON'); }
}

function actorFrom(request) {
  const userId = safeSegment(request.headers.get('x-avatar-user-id'), 'user id');
  const companyId = safeSegment(request.headers.get('x-avatar-company-id'), 'company id');
  const role = String(request.headers.get('x-avatar-user-role') || '');
  const name = String(request.headers.get('x-avatar-user-name') || '').trim();
  if (!['owner', 'admin', 'member', 'viewer'].includes(role) || !name || name.length > 120) fail('Invalid authenticated action context', 401);
  const declared = request.headers.get('x-avatar-authorized-company-id');
  const actingFor = declared ? safeSegment(declared, 'authorized company id') : companyId;
  return Object.freeze({ userId, companyId, role, name, actingFor });
}

async function assertActorMayActFor(env, actor, requestedCompanyId) {
  if (requestedCompanyId === actor.companyId) return;
  let verdict = null;
  try {
    verdict = await callIdentity(env, '/identity/firm-access', { userId: actor.userId, companyId: requestedCompanyId });
  } catch (error) {
    fail('Could not verify firm access: ' + String(error?.message || error), 503);
  }
  if (!verdict?.allowed) fail(String(verdict?.reason || 'Company scope mismatch'), 403);
}

function deviceFrom(request) {
  return Object.freeze({
    companyId: safeSegment(request.headers.get('x-avatar-device-company-id'), 'device company id'),
    deviceId: safeSegment(request.headers.get('x-avatar-device-id'), 'device id'),
  });
}

function publicJob(row, { includePayload = false } = {}) {
  const output = {
    id: row.job_id,
    companyId: row.company_id,
    type: row.action_type,
    version: Number(row.action_version),
    targetDeviceId: row.target_device_id,
    createdBy: { id: row.created_by_user_id, name: row.created_by_name, role: row.created_by_role },
    idempotencyKey: row.idempotency_key,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: new Date(Number(row.expires_at)).toISOString(),
    leasedAt: row.leased_at || null,
    leaseExpiresAt: row.lease_expires_at ? new Date(Number(row.lease_expires_at)).toISOString() : null,
    completedAt: row.completed_at || null,
    attempts: Number(row.attempts || 0),
    error: row.error_message || null,
    result: row.result_json ? JSON.parse(row.result_json) : null,
  };
  if (includePayload) output.payload = JSON.parse(row.payload_json);
  return output;
}

export class AvatarCompanyLocalActionStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.db = createDoSqliteCompat(ctx.storage);
  }

  assertEdge(request) {
    if (!this.env.NATIVE_EDGE_SHARED_SECRET || !constantTimeEqual(request.headers.get('x-avatar-edge-authorization'), this.env.NATIVE_EDGE_SHARED_SECRET)) fail('Internal authorization failed', 401);
  }

  ensureSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS local_action_jobs (
        job_id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        action_type TEXT NOT NULL,
        action_version INTEGER NOT NULL,
        target_device_id TEXT NOT NULL,
        created_by_user_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_by_role TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('queued','leased','succeeded','failed','uncertain','cancelled','expired')),
        created_at TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        leased_at TEXT,
        lease_expires_at INTEGER,
        completed_at TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        result_json TEXT,
        error_message TEXT,
        UNIQUE(company_id, idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS idx_local_action_jobs_device ON local_action_jobs(target_device_id,status,created_at);
      CREATE INDEX IF NOT EXISTS idx_local_action_jobs_status ON local_action_jobs(status,expires_at);
      CREATE TABLE IF NOT EXISTS local_action_events (
        event_id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        actor_kind TEXT NOT NULL,
        actor_id TEXT,
        detail_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_local_action_events_job ON local_action_events(job_id,created_at);
    `);
  }

  event(jobId, type, actorKind, actorId, detail = {}) {
    this.db.prepare('INSERT INTO local_action_events (event_id,job_id,event_type,actor_kind,actor_id,detail_json,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(crypto.randomUUID(), jobId, type, actorKind, actorId || null, canonicalActionJson(detail), nowIso());
  }

  expireAndRecoverLeases() {
    const now = nowMs();
    this.db.transaction(() => {
      this.db.prepare("UPDATE local_action_jobs SET status='expired',completed_at=?,error_message='Action expired before completion',lease_expires_at=NULL WHERE status IN ('queued','leased') AND expires_at<=?")
        .run(nowIso(), now);
      this.db.prepare("UPDATE local_action_jobs SET status='queued',leased_at=NULL,lease_expires_at=NULL WHERE status='leased' AND lease_expires_at<=? AND expires_at>?")
        .run(now, now);
    })();
  }

  async create(request) {
    const actor = actorFrom(request);
    const body = await readJson(request, MAX_COMPLETE_BODY_BYTES);
    const action = normalizeLocalActionCreate(body, actor, { gate3Approved: this.env?.NATIVE_TALLY_GATE3_APPROVED === 'true' });
    if (action.companyId !== actor.actingFor) fail('Company scope mismatch', 403);
    await assertActorMayActFor(this.env, actor, action.companyId);
    const requestHash = await crypto.subtle.digest('SHA-256', encoder.encode(canonicalActionJson({ type: action.type, version: action.version, targetDeviceId: action.targetDeviceId, payload: action.payload, expiresInSeconds: action.expiresInSeconds })));
    const requestHashHex = Array.from(new Uint8Array(requestHash), (value) => value.toString(16).padStart(2, '0')).join('');
    const existing = this.db.prepare('SELECT * FROM local_action_jobs WHERE company_id=? AND idempotency_key=?').get(action.companyId, action.idempotencyKey);
    if (existing) {
      if (existing.company_id !== action.companyId || existing.request_hash !== requestHashHex) fail('Action idempotency key conflicts with a different request', 409);
      return json({ ok: true, idempotent: true, job: publicJob(existing) });
    }
    const job = {
      id: crypto.randomUUID(),
      createdAt: nowIso(),
      expiresAt: nowMs() + (action.expiresInSeconds * 1000),
    };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO local_action_jobs (job_id,company_id,action_type,action_version,target_device_id,created_by_user_id,created_by_name,created_by_role,idempotency_key,request_hash,payload_json,status,created_at,expires_at,attempts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)')
        .run(job.id, action.companyId, action.type, action.version, action.targetDeviceId, actor.userId, actor.name, actor.role, action.idempotencyKey, requestHashHex, canonicalActionJson(action.payload), 'queued', job.createdAt, job.expiresAt);
      this.event(job.id, 'created', 'user', actor.userId, { type: action.type, targetDeviceId: action.targetDeviceId, expiresInSeconds: action.expiresInSeconds });
    })();
    return json({ ok: true, idempotent: false, job: publicJob(this.db.prepare('SELECT * FROM local_action_jobs WHERE job_id=?').get(job.id)) }, 201);
  }

  async list(request, url) {
    const actor = actorFrom(request);
    if (!canListLocalActions(actor.role)) fail('Your role cannot inspect local action jobs', 403);
    this.expireAndRecoverLeases();
    const status = String(url.searchParams.get('status') || '');
    if (status && !['queued', 'leased', ...LOCAL_ACTION_TERMINAL_STATUSES].includes(status)) fail('Invalid local action status filter');
    const parsed = Math.trunc(Number(url.searchParams.get('limit') || 50));
    const limit = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 100) : 50;
    const keyPrefix = String(url.searchParams.get('keyPrefix') || '');
    if (keyPrefix && !/^[A-Za-z0-9][A-Za-z0-9.:-]{0,190}$/.test(keyPrefix)) fail('Invalid key prefix filter');
    const where = ['company_id=?', ...(status ? ['status=?'] : []), ...(keyPrefix ? ['substr(idempotency_key, 1, ?)=?'] : [])];
    const args = [actor.actingFor, ...(status ? [status] : []), ...(keyPrefix ? [keyPrefix.length, keyPrefix] : [])];
    const rows = this.db.prepare(`SELECT * FROM local_action_jobs WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`)
      .all(...args, limit);
    return json({ ok: true, jobs: rows.map((row) => publicJob(row)) });
  }

  async poll(request) {
    const device = deviceFrom(request);
    const body = await readJson(request, 8 * 1024);
    if (safeSegment(body.companyId, 'company id') !== device.companyId || safeSegment(body.deviceId, 'device id') !== device.deviceId) fail('Device scope mismatch', 403);
    this.expireAndRecoverLeases();

    const leaseAt = nowIso();
    const leaseUntil = nowMs() + (LOCAL_ACTION_LEASE_SECONDS * 1000);
    let job = null;
    this.db.transaction(() => {
      const candidate = this.db.prepare("SELECT * FROM local_action_jobs WHERE company_id=? AND target_device_id=? AND status='queued' ORDER BY created_at ASC LIMIT 1")
        .get(device.companyId, device.deviceId);
      if (!candidate) return;
      const claimed = this.db.prepare("UPDATE local_action_jobs SET status='leased',leased_at=?,lease_expires_at=?,attempts=attempts+1 WHERE job_id=? AND status='queued' RETURNING job_id")
        .get(leaseAt, leaseUntil, candidate.job_id);
      if (!claimed?.job_id) return;
      job = this.db.prepare('SELECT * FROM local_action_jobs WHERE job_id=?').get(candidate.job_id);
      this.event(candidate.job_id, 'leased', 'device', device.deviceId, { attempt: Number(job.attempts), leaseSeconds: LOCAL_ACTION_LEASE_SECONDS });
    })();
    return json({ ok: true, jobs: job ? [publicJob(job, { includePayload: true })] : [], retryAfterSeconds: job || this.recentlyAskedOf(device) ? 1 : LOCAL_ACTION_IDLE_POLL_SECONDS });
  }

  recentlyAskedOf(device) {
    const latest = this.db.prepare('SELECT MAX(created_at) AS at FROM local_action_jobs WHERE target_device_id=? AND company_id=?').get(device.deviceId, device.companyId)?.at;
    return !!latest && nowMs() - Date.parse(latest) < LOCAL_ACTION_ACTIVE_WINDOW_MS;
  }

  async complete(request, jobId) {
    const device = deviceFrom(request);
    const body = await readJson(request, MAX_COMPLETE_BODY_BYTES);
    if (safeSegment(body.companyId, 'company id') !== device.companyId || safeSegment(body.deviceId, 'device id') !== device.deviceId) fail('Device scope mismatch', 403);
    const id = safeSegment(jobId, 'job id');
    const status = actionStatus(body.status);
    const result = normalizeLocalActionResult(body.result);
    const row = this.db.prepare('SELECT * FROM local_action_jobs WHERE job_id=?').get(id);
    if (!row || row.company_id !== device.companyId || row.target_device_id !== device.deviceId) fail('Local action job not found', 404);
    if (terminal(row.status)) return json({ ok: true, idempotent: true, job: publicJob(row) });
    if (row.status !== 'leased' || Number(row.lease_expires_at || 0) < nowMs()) fail('Local action job lease is no longer active', 409);
    const error = status === 'succeeded' ? null : String(result.error || result.message || `Companion reported ${status}`).slice(0, 1000);
    this.db.transaction(() => {
      this.db.prepare('UPDATE local_action_jobs SET status=?,completed_at=?,lease_expires_at=NULL,result_json=?,error_message=? WHERE job_id=? AND status=\'leased\'')
        .run(status, nowIso(), canonicalActionJson(result), error, id);
      this.event(id, `completed:${status}`, 'device', device.deviceId, { resultKeys: Object.keys(result).sort() });
    })();
    return json({ ok: true, idempotent: false, job: publicJob(this.db.prepare('SELECT * FROM local_action_jobs WHERE job_id=?').get(id)) });
  }

  async fetch(request) {
    try {
      this.assertEdge(request);
      this.ensureSchema();
      const url = new URL(request.url);
      if (request.method === 'POST' && url.pathname === '/actions/create') return this.create(request);
      if (request.method === 'GET' && url.pathname === '/actions/list') return this.list(request, url);
      if (request.method === 'POST' && url.pathname === '/actions/poll') return this.poll(request);
      const complete = url.pathname.match(/^\/actions\/jobs\/([A-Za-z0-9._-]{1,128})\/complete$/);
      if (request.method === 'POST' && complete) return this.complete(request, complete[1]);
      return json({ ok: false, error: 'Not found' }, 404);
    } catch (error) {
      return json({ ok: false, error: String(error?.message || error) }, Number(error?.status) || 400);
    }
  }
}