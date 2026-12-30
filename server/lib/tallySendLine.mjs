import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openMetaDb } from './metaDbRuntime.mjs';
import * as Store from './orderManagementStore.mjs';
import { recordTallyExport } from './orderManagement.mjs';
import * as TallyExport from './tallyExport.mjs';
import * as Attempts from './tallyExportAttempts.mjs';
import { discoverSyncBridge } from './syncControl.mjs';
import { loadSettings } from '../config.mjs';

const PUSHABLE_STATUSES = ['Approved', 'Partially Approved', 'Sent to Dispatch'];
export const LINE = {
  tickMs: 15_000,          
  officeDownMs: 10_000,    
  freshMs: 30 * 60_000,    
  windowDays: 14,          
  resendEveryMs: 5 * 60_000, 
  maxAutoTries: 12,        
  quickMs: 10 * 60_000,    
  quickAgainMs: 90_000,    
};
export const AUTO_AUTHOR = 'Auto send';

const TRANSIENT = /not reachable|not running|could not be (started|located)|did not become ready|busy with another Tally job|Cannot start .+ while .+ is running|Bridge call failed|has not answered|did not answer|no answer|tunnel|office PC|Tally is disconnected|Not sent yet|aborted|ECONN|ETIMEDOUT|socket hang up|fetch failed|cut off|re-check/i;

function meta() { return openMetaDb(); }

function lastAttempts(orderId) {
  return Attempts.listAttempts(orderId, 50);
}

function mirrorsPath() {
  try { const p = loadSettings()?.dataPath; if (p) return p; } catch {  }
  return process.env.AVATAR_DATA_PATH || '';
}
let mirrorOverride = null; 
export function _setMirrorForTests(fn) { mirrorOverride = fn || null; }
function mirrorDbFor(company) {
  if (mirrorOverride) return mirrorOverride(company);
  const root = mirrorsPath();
  if (!root || !company) return null;
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const dbPath = path.join(root, e.name, 'avatar-sync.db');
      if (!fs.existsSync(dbPath)) continue;
      let name = e.name;
      try { name = JSON.parse(fs.readFileSync(path.join(root, e.name, 'company.json'), 'utf-8')).companyName || name; } catch {  }
      if (name === company) return dbPath;
    }
  } catch {  }
  return null;
}

const ymd8 = (v) => String(v || '').replace(/[^0-9]/g, '').slice(0, 8);

export function handTypedCheck(order) {
  const company = order.tally_company_name || order.firm || '';
  const dbPath = mirrorDbFor(company);
  if (!dbPath) return { clear: false, wait: `No copy of ${company || 'this company'}'s Tally books on the server to check against.` };
  let db;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const synced = db.prepare("SELECT MAX(last_successful_sync_at) m FROM sync_state WHERE entity_type LIKE 'vouchers%'").get()?.m || null;
    const approvedAt = Date.parse(order.approved_at || order.updated_at || '');
    if (!synced || !(Date.parse(synced) > approvedAt)) {
      return { clear: false, wait: `Tally copy last synced ${synced || 'never'}, before the approval; waiting for a newer sync so a bill typed since is not missed.` };
    }
    const from = ymd8(order.order_date) || ymd8(order.approved_at);
    const rows = db.prepare(`
      SELECT voucher_type, voucher_number, voucher_date, amount, narration
      FROM vouchers
      WHERE party_ledger_name = ? AND voucher_date >= ?
        AND IFNULL(is_deleted, 0) = 0 AND IFNULL(is_cancelled, 'No') <> 'Yes'
        AND voucher_type LIKE '%sale%'
      ORDER BY voucher_date`).all(order.retailer_ledger_name || '', from);
    const marker = `Avatar source order: ${order.source_order_id || order.order_number}`;
    const ours = rows.find((r) => String(r.narration || '').includes(marker));
    if (ours) return { clear: false, ours: ours.voucher_number || null };
    const bill = rows.find((r) => !/return|credit|cn\b/i.test(r.voucher_type));
    if (bill) {
      const d = String(bill.voucher_date || '');
      const when = d.length === 8 ? `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}` : d;
      return { clear: false, hold: `Not sent automatically: Tally already has ${bill.voucher_type} ${bill.voucher_number || ''} for this shop dated ${when} (Rs ${Math.abs(Number(bill.amount) || 0).toLocaleString('en-IN')}). If that bill is this order, leave it; if not, press Send.`.replace(/\s+/g, ' '), voucher: bill };
    }
    return { clear: true };
  } catch (e) {
    return { clear: false, wait: `Could not read the Tally copy (${String(e.message || e)}).` };
  } finally {
    try { db?.close(); } catch {  }
  }
}

export function pickWork(now = Date.now()) {
  const marks = PUSHABLE_STATUSES.map(() => '?').join(',');
  const since = new Date(now - LINE.windowDays * 86_400_000).toISOString();
  const rows = meta().prepare(`
    SELECT * FROM orders
    WHERE status IN (${marks}) AND IFNULL(tally_export_status, '') <> 'Exported'
      AND IFNULL(approved_at, updated_at) >= ?
    ORDER BY IFNULL(approved_at, updated_at) ASC`).all(...PUSHABLE_STATUSES, since);
  const out = [];
  for (const order of rows) {
    const tries = lastAttempts(order.id);
    const last = tries[0] || null;
    const approvedMs = Date.parse(order.approved_at || order.updated_at || '');
    if (!tries.length && order.tally_export_status !== 'Queued') continue;
    let first = !tries.length && Number.isFinite(approvedMs) && now - approvedMs <= LINE.freshMs;
    const quick = tries.length > 0 && Number.isFinite(approvedMs) && now - approvedMs <= LINE.quickMs && tries.every((t) => t.status === 'failed' && Date.parse(t.created_at) >= approvedMs && TRANSIENT.test(String(t.error_message || '')));
    if (quick) first = true;
    if (last) {
      if (last.status === 'pending' || last.status === 'uncertain') {
        if (now - Date.parse(last.created_at) < 15 * 60_000) continue;
      } else if (last.status === 'failed') {
        if (!TRANSIENT.test(String(last.error_message || ''))) continue; 
        if (now - Date.parse(last.created_at) < (quick ? LINE.quickAgainMs : LINE.resendEveryMs)) continue;
        if (tries.filter((t) => t.author === AUTO_AUTHOR && now - Date.parse(t.created_at) < 86_400_000).length >= LINE.maxAutoTries) continue;
      } else if (last.status === 'success') {
        continue; 
      }
    }
    out.push({ order, first });
  }
  return out;
}

let timer = null;
let running = false;
let again = false;
let officeDownUntil = 0;
const heldOnce = new Set(); 
let offSince = null;
let lastReport = { at: null, sent: 0, held: 0, waiting: 0, officeDown: false };
export function sendLineState() { return { ...lastReport, offSince, running: !!timer }; }

async function officeIsThere() {
  try { const b = await discoverSyncBridge({ patient: true }); return !!b?.running && !b.tallyWait; } catch { return false; }
}

export async function runOnce(now = Date.now(), { push = TallyExport.pushOrder, office = officeIsThere } = {}) {
  if (running) { again = true; return lastReport; }
  running = true;
  const report = { at: new Date(now).toISOString(), sent: 0, held: 0, waiting: 0, officeDown: false };
  try {
    if (now < officeDownUntil) { report.officeDown = true; return report; }
    const work = pickWork(now);
    if (!work.length) return report;
    if (!(await office())) { officeDownUntil = now + LINE.officeDownMs; report.officeDown = true; report.waiting = work.length; return report; }
    for (const { order, first } of work) {
      if (!first) {
        const check = handTypedCheck(order);
        if (check.ours !== undefined) {
          recordTallyExport(order.id, { status: 'Exported', voucherNumber: check.ours || undefined, author: AUTO_AUTHOR });
          report.sent++;
          continue;
        } else if (check.hold) {
          if (!heldOnce.has(order.id)) {
            heldOnce.add(order.id);
            recordTallyExport(order.id, { status: 'Failed', author: AUTO_AUTHOR, reason: check.hold });
            try {
              meta().prepare(`INSERT INTO tally_export_attempts (order_id, idempotency_key, source_order_id, stage, status, error_message, author, created_at, resolved_at)
                VALUES (?, ?, ?, 'auto-check', 'failed', ?, ?, ?, ?)`).run(order.id, `auto-check-${order.id}-${now}`, order.source_order_id || order.order_number || `BI-${order.id}`, check.hold, AUTO_AUTHOR, new Date(now).toISOString(), new Date(now).toISOString());
            } catch {  }
          }
          report.held++;
          continue;
        } else if (!check.clear) { report.waiting++; continue; }
      }
      const r = await push(order.id, { author: AUTO_AUTHOR });
      const body = r?.body || {};
      if (body.bridgeStopped || /not reachable|could not be started/i.test(String(body.error || ''))) {
        officeDownUntil = Date.now() + LINE.officeDownMs; report.officeDown = true; break;
      }
      report.sent++;
    }
    return report;
  } finally {
    offSince = report.officeDown ? offSince || report.at : null;
    lastReport = report;
    running = false;
    if (again) { again = false; kick(); }
  }
}

export function enqueue(orderId, { author } = {}) {
  const order = Store.getOrder(Number(orderId));
  if (!order) return { status: 404, body: { ok: false, error: 'order not found' } };
  if (order.tally_export_status !== 'Exported') recordTallyExport(order.id, { status: 'Queued', author });
  kick();
  return { status: 202, body: { ok: true, pending: true, recorded: 'Queued', orderNumber: order.order_number, message: 'In the send line for Tally; the order updates by itself when it is in.' } };
}

let kickTimer = null;
export function kick() {
  if (!timer || kickTimer) return;
  officeDownUntil = 0;
  kickTimer = setTimeout(() => { kickTimer = null; runOnce().catch((e) => console.error(`Tally send line: ${e?.message || e}`)); }, 200);
}

export function startSendLine() {
  if (timer || process.env.NODE_ENV === 'test') return;
  timer = setInterval(() => { runOnce().catch((e) => console.error(`Tally send line: ${e?.message || e}`)); }, LINE.tickMs);
  timer.unref?.();
}
export function stopSendLine() { if (timer) clearInterval(timer); timer = null; }
