import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tally_export_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      source_order_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      bridge_running INTEGER,
      tally_open INTEGER,
      request_summary_json TEXT,
      response_status INTEGER,
      response_body_json TEXT,
      voucher_number TEXT,
      error_message TEXT,
      force_re_export INTEGER DEFAULT 0,
      force_reason TEXT,
      author TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tally_export_attempts_order ON tally_export_attempts(order_id, created_at);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
function now() { return new Date().toISOString(); }

const sendingNow = new Map();
export function isSending(orderId) { return (sendingNow.get(Number(orderId)) || 0) > 0; }
export async function whileSending(orderId, run) {
  const id = Number(orderId);
  sendingNow.set(id, (sendingNow.get(id) || 0) + 1);
  try { return await run(); } finally {
    const left = (sendingNow.get(id) || 1) - 1;
    if (left > 0) sendingNow.set(id, left); else sendingNow.delete(id);
  }
}

export function listAttempts(orderId, limit = 50) {
  return db().prepare('SELECT * FROM tally_export_attempts WHERE order_id = ? ORDER BY id DESC LIMIT ?').all(Number(orderId), limit);
}
export function getAttempt(id) { return db().prepare('SELECT * FROM tally_export_attempts WHERE id = ?').get(id) || null; }
export function latestAttempt(orderId) {
  return db().prepare('SELECT * FROM tally_export_attempts WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(Number(orderId)) || null;
}
export function latestPushAttempt(orderId) {
  return db().prepare("SELECT * FROM tally_export_attempts WHERE order_id = ? AND stage = 'push' ORDER BY id DESC LIMIT 1").get(Number(orderId)) || null;
}
export function listAllAttempts({ limit = 200, status } = {}) {
  const clauses = []; const params = {};
  if (status) { clauses.push('status = @status'); params.status = status; }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.limit = Math.min(1000, Number(limit) || 200);
  return db().prepare(`SELECT * FROM tally_export_attempts ${where} ORDER BY id DESC LIMIT @limit`).all(params);
}

export function beginAttempt({ orderId, sourceOrderId, stage, bridgeRunning, tallyOpen, requestSummary, forceReExport, forceReason, author }) {
  const idempotencyKey = crypto.randomUUID();
  const info = db().prepare(`INSERT INTO tally_export_attempts
    (order_id, idempotency_key, source_order_id, stage, status, bridge_running, tally_open, request_summary_json, force_re_export, force_reason, author, created_at)
    VALUES (?,?,?,?,'pending',?,?,?,?,?,?,?)`)
    .run(Number(orderId), idempotencyKey, sourceOrderId, stage, bridgeRunning ? 1 : 0, tallyOpen ? 1 : 0, JSON.stringify(requestSummary || null), forceReExport ? 1 : 0, forceReason || null, author || null, now());
  return getAttempt(info.lastInsertRowid);
}

export function resolveAttempt(id, { status, responseStatus, responseBody, voucherNumber, errorMessage }) {
  db().prepare(`UPDATE tally_export_attempts SET status=?, response_status=?, response_body_json=?, voucher_number=?, error_message=?, resolved_at=? WHERE id=?`)
    .run(status, responseStatus ?? null, responseBody !== undefined ? JSON.stringify(responseBody) : null, voucherNumber || null, errorMessage || null, now(), id);
  return getAttempt(id);
}

export function checkIdempotency(orderId, { forceReExport, stalePendingMs } = {}) {
  const last = latestPushAttempt(orderId);
  if (!last) return { block: false };
  if (last.status === 'success' && !forceReExport) {
    return { block: true, reason: `This order was already exported to Tally (voucher ${last.voucher_number || 'unknown'}). Use "Force re-export" with a reason if this is intentional.`, attempt: last };
  }
  const age = Date.now() - Date.parse(last.created_at || '');
  if (last.status === 'pending' && stalePendingMs && Number.isFinite(age) && age > stalePendingMs) {
    return { block: false, recheck: last };
  }
  if (last.status === 'pending') {
    return { block: true, reason: 'An export attempt for this order is already in progress. Please wait for it to finish before retrying.', attempt: last };
  }
  if (last.status === 'uncertain') {
    return { block: false, recheck: last };
  }
  return { block: false };
}
