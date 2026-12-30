import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { checkSettings } from './settingsCheck.mjs';
import { addActivity } from './retailerStore.mjs';
import { promiseProblem, todayIndiaYmd } from './promiseRules.mjs';
import { normName } from './util.mjs';
import { sharedShopNames, shopNames, todayShop } from './warehouseRuntime.mjs';

const byName = new WeakMap(); 
export function contactPreference(rows, firm, retailer) {
  let index = byName.get(rows);
  if (!index) { index = new Map(); for (const p of rows) { const k = normName(p.retailer_ledger_name); (index.get(k) || index.set(k, []).get(k)).push(p); } byName.set(rows, index); }
  const under = (names) => [...new Set(names.map(normName))].flatMap((k) => index.get(k) || []);
  const at = (p) => String(p.updated_at || '');
  const mine = under(shopNames(firm, retailer)).sort((a, b) => at(b).localeCompare(at(a)));
  const last = mine[0], today = normName(todayShop(firm, retailer));
  const cleared = mine.filter((p) => !p.do_not_call).map(at).sort().pop() || '';
  const stop = under([retailer, ...shopNames(firm, retailer), ...sharedShopNames(firm, retailer)])
    .some((p) => p.do_not_call && (normName(p.retailer_ledger_name) === today || at(p) > cleared));
  return stop ? { ...last, do_not_call: 1 } : last ? { ...last, do_not_call: 0 } : null;
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS collection_promises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      salesman TEXT,
      related_order TEXT,
      outstanding_amount REAL DEFAULT 0,
      overdue_amount REAL DEFAULT 0,
      promise_amount REAL NOT NULL,
      promise_date TEXT NOT NULL,
      promise_note TEXT,
      requested_by TEXT DEFAULT 'admin',
      approved_by TEXT,
      approval_status TEXT NOT NULL DEFAULT 'Pending',
      promise_status TEXT NOT NULL DEFAULT 'Open',
      fulfilled_amount REAL DEFAULT 0,
      fulfilled_date TEXT,
      failure_reason TEXT,
      escalation_level INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cp_firm ON collection_promises(firm);
    CREATE INDEX IF NOT EXISTS idx_cp_led ON collection_promises(firm, retailer_ledger_name);

    CREATE TABLE IF NOT EXISTS payment_holds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      order_ref TEXT,
      retailer_ledger_name TEXT NOT NULL,
      salesman TEXT,
      hold_reason TEXT,
      outstanding_amount REAL DEFAULT 0,
      required_promise_amount REAL DEFAULT 0,
      hold_status TEXT NOT NULL DEFAULT 'Active',
      released_by TEXT,
      released_at TEXT,
      linked_promise_id INTEGER,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ph_firm ON payment_holds(firm);
    CREATE INDEX IF NOT EXISTS idx_ph_led ON payment_holds(firm, retailer_ledger_name);

    CREATE TABLE IF NOT EXISTS credit_control_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      default_overdue_days INTEGER DEFAULT 30,
      high_outstanding_threshold REAL DEFAULT 100000,
      require_promise_threshold REAL DEFAULT 50000,
      allow_salesman_release INTEGER DEFAULT 0,
      require_accountant_approval INTEGER DEFAULT 1,
      require_admin_for_risky INTEGER DEFAULT 1,
      auto_detect_fulfillment INTEGER DEFAULT 1,
      reminder_days INTEGER DEFAULT 2,
      escalation_days INTEGER DEFAULT 3,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS collection_targets (
      firm TEXT NOT NULL,
      year_month TEXT NOT NULL,
      target_amount REAL NOT NULL,
      set_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (firm, year_month)
    );

    CREATE TABLE IF NOT EXISTS credit_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      module TEXT NOT NULL DEFAULT 'Credit Control',
      action TEXT NOT NULL,
      entity TEXT,
      entity_id INTEGER,
      before_json TEXT,
      after_json TEXT,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cal_created ON credit_audit_log(created_at);
  `);
  const s = db.prepare('SELECT id FROM credit_control_settings WHERE id = 1').get();
  if (!s) db.prepare('INSERT INTO credit_control_settings (id, updated_at) VALUES (1, ?)').run(new Date().toISOString());

  const holdCols = db.prepare('PRAGMA table_info(payment_holds)').all().map((c) => c.name);
  if (!holdCols.includes('salesman')) db.exec('ALTER TABLE payment_holds ADD COLUMN salesman TEXT');

  const promiseCols = db.prepare('PRAGMA table_info(collection_promises)').all().map((c) => c.name);
  if (!promiseCols.includes('last_reminder_at')) db.exec('ALTER TABLE collection_promises ADD COLUMN last_reminder_at TEXT');
  if (!promiseCols.includes('salesman_user_id')) db.exec('ALTER TABLE collection_promises ADD COLUMN salesman_user_id INTEGER');
  for (const [col, type] of [['requested_by_user_id', 'INTEGER'], ['over_balance_reason', 'TEXT'], ['cancel_reason', 'TEXT'], ['cancelled_by', 'TEXT'], ['cancelled_at', 'TEXT'], ['received_before', 'REAL']]) {
    if (!promiseCols.includes(col)) db.exec(`ALTER TABLE collection_promises ADD COLUMN ${col} ${type}`);
  }
  if (!holdCols.includes('created_by')) db.exec('ALTER TABLE payment_holds ADD COLUMN created_by TEXT');
  if (!holdCols.includes('shop_reason')) db.exec('ALTER TABLE payment_holds ADD COLUMN shop_reason TEXT');
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
const now = () => new Date().toISOString();

export function audit(entry) {
  db().prepare(`INSERT INTO credit_audit_log (firm, module, action, entity, entity_id, before_json, after_json, note, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    entry.firm || null, entry.module || 'Credit Control', entry.action, entry.entity || null, entry.entityId || null,
    entry.before ? JSON.stringify(entry.before) : null, entry.after ? JSON.stringify(entry.after) : null,
    entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 200) {
  return db().prepare('SELECT * FROM credit_audit_log ORDER BY created_at DESC LIMIT ?').all(limit);
}

export function getSettings() { return db().prepare('SELECT * FROM credit_control_settings WHERE id = 1').get(); }
const flag = (label) => ({ label, type: 'flag', asNumber: true });
const SETTING_RULES = {
  default_overdue_days: { label: 'Overdue days', type: 'int', min: 0, max: 365 },
  high_outstanding_threshold: { label: 'High outstanding amount', type: 'number', min: 0, max: 1e10 },
  require_promise_threshold: { label: 'Promise needed above', type: 'number', min: 0, max: 1e10 },
  allow_salesman_release: flag('Salesman may release'), require_accountant_approval: flag('Accountant approval'),
  require_admin_for_risky: flag('Admin for risky shops'), auto_detect_fulfillment: flag('Find paid promises'),
  reminder_days: { label: 'Reminder days', type: 'int', min: 0, max: 365 },
  escalation_days: { label: 'Escalation days', type: 'int', min: 0, max: 365 },
};
export function saveSettings(patch) {
  const f = checkSettings(patch, SETTING_RULES);
  if (Object.keys(f).length) {
    db().prepare(`UPDATE credit_control_settings SET ${Object.keys(f).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @updated_at WHERE id = 1`).run({ ...f, updated_at: now() });
    audit({ action: 'Settings updated', entity: 'settings', after: f, author: patch?.author });
  }
  return { ok: true, settings: getSettings() };
}

export function getCollectionTarget({ firm, yearMonth }) {
  return db().prepare('SELECT * FROM collection_targets WHERE firm = ? AND year_month = ?').get(firm, yearMonth) || null;
}
export function setCollectionTarget({ firm, yearMonth, targetAmount, author }) {
  const amount = Number(targetAmount);
  if (!firm) return { ok: false, error: 'firm is required' };
  if (!/^\d{6}$/.test(String(yearMonth || ''))) return { ok: false, error: 'yearMonth must be YYYYMM' };
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: 'targetAmount must be a non-negative number' };
  const before = getCollectionTarget({ firm, yearMonth });
  db().prepare(`INSERT INTO collection_targets (firm, year_month, target_amount, set_by, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(firm, year_month) DO UPDATE SET target_amount = excluded.target_amount, set_by = excluded.set_by, updated_at = excluded.updated_at`)
    .run(firm, yearMonth, amount, author || null, now());
  const after = getCollectionTarget({ firm, yearMonth });
  audit({ firm, action: 'Collection target set', entity: 'collection_target', entityId: null, before, after, author });
  return { ok: true, target: after };
}

export function listPromises(firm, status) {
  let rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM collection_promises WHERE firm = ? ORDER BY promise_date DESC').all(firm)
    : db().prepare('SELECT * FROM collection_promises ORDER BY promise_date DESC').all();
  if (status) rows = rows.filter((r) => r.promise_status === status || r.approval_status === status);
  return rows;
}
export function getPromise(id) { return db().prepare('SELECT * FROM collection_promises WHERE id = ?').get(id) || null; }
export function createPromise(p, { takenAt = null } = {}) {
  if (!p.firm || !p.retailerLedgerName || !p.promiseAmount || !p.promiseDate) return { ok: false, error: 'firm, retailer, promiseAmount, promiseDate required' };
  const balance = p.balance != null ? p.balance : (Number(p.outstandingAmount) > 0 ? Number(p.outstandingAmount) : null);
  const ts = now();
  const created = takenAt && takenAt < ts ? new Date(takenAt).toISOString() : ts;
  const bad = promiseProblem({ promiseDate: p.promiseDate, promiseAmount: p.promiseAmount, balance, confirmOver: p.confirmOver === true, overReason: p.overReason, recordedOn: p.recordedOn, takenOn: created === ts ? null : todayIndiaYmd(new Date(created)) });
  if (bad) return bad;
  const over = balance != null && Number(p.promiseAmount) > Number(balance) + 0.5;
  const r = db().prepare(`INSERT INTO collection_promises
    (firm, retailer_ledger_name, salesman, salesman_user_id, related_order, outstanding_amount, overdue_amount, promise_amount, promise_date, promise_note, requested_by, requested_by_user_id, over_balance_reason, approval_status, promise_status, created_at, updated_at)
    VALUES (@firm,@retailer,@salesman,@salesmanUserId,@order,@outstanding,@overdue,@amount,@date,@note,@by,@byId,@overReason,'Pending','Open',@created,@ts)`).run({
    firm: p.firm, retailer: p.retailerLedgerName, salesman: p.salesman || null, salesmanUserId: Number.isInteger(Number(p.salesmanUserId)) && Number(p.salesmanUserId) > 0 ? Number(p.salesmanUserId) : null, order: p.relatedOrder || null,
    outstanding: (p.balance != null ? p.balance : p.outstandingAmount) || 0, overdue: p.overdueAmount || 0, amount: Number(p.promiseAmount), date: String(p.promiseDate).slice(0, 10),
    note: p.promiseNote || null, by: p.requestedBy || 'admin', byId: Number(p.requestedByUserId) || null,
    overReason: over ? String(p.overReason || '').trim().slice(0, 300) : null, ts, created,
  });
  if (created === ts) {
    try {
      const before = receivedAlready?.(p.firm, p.retailerLedgerName, todayIndiaYmd(new Date(created)));
      if (before != null) db().prepare('UPDATE collection_promises SET received_before = ? WHERE id = ?').run(before, r.lastInsertRowid);
    } catch {  }
  }
  audit({ firm: p.firm, action: 'Promise created', entity: 'promise', entityId: r.lastInsertRowid, after: { retailer: p.retailerLedgerName, amount: p.promiseAmount, date: p.promiseDate, ...(over ? { overBalance: true, reason: p.overReason } : {}) }, author: p.requestedBy });
  try { addActivity(p.firm, p.retailerLedgerName, { eventDate: p.promiseDate.replace(/-/g, ''), module: 'Credit', action: 'Collection promise created', amount: Number(p.promiseAmount), status: 'Pending', note: p.promiseNote, author: p.requestedBy }); } catch {}
  try { promiseSaved?.(getPromise(r.lastInsertRowid)); } catch {  }
  return { ok: true, id: r.lastInsertRowid };
}
let promiseSaved = null;
let receivedAlready = null;
/** Tells how much the books already hold from a shop on the day it makes a promise, so that money is not taken as keeping it. */
export function onReceivedAlready(fn) { receivedAlready = fn; }
export function onPromiseSaved(fn) { promiseSaved = typeof fn === 'function' ? fn : null; }
export function updatePromiseStatus(id, patch) {
  const cur = getPromise(id);
  if (!cur) return { ok: false, error: 'promise not found' };
  const fields = {};
  const ALLOWED = ['approval_status', 'promise_status', 'fulfilled_amount', 'fulfilled_date', 'failure_reason', 'approved_by', 'escalation_level', 'last_reminder_at', 'cancel_reason', 'cancelled_by', 'cancelled_at'];
  for (const [k, v] of Object.entries(patch || {})) if (ALLOWED.includes(k)) fields[k] = v;
  if (Object.keys(fields).length === 0) return { ok: true, promise: cur };
  db().prepare(`UPDATE collection_promises SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...fields, ts: now(), id });
  const next = getPromise(id);
  audit({ firm: cur.firm, action: `Promise ${fields.promise_status || fields.approval_status || 'updated'}`, entity: 'promise', entityId: id, before: { approval: cur.approval_status, status: cur.promise_status }, after: fields, author: patch.author });
  const evStatus = fields.promise_status || fields.approval_status;
  if (evStatus) { try { addActivity(cur.firm, cur.retailer_ledger_name, { module: 'Credit', action: `Promise ${evStatus}`, amount: fields.fulfilled_amount ?? cur.promise_amount, status: evStatus, note: fields.failure_reason, author: patch.author }); } catch {} }
  return { ok: true, promise: next };
}

export function listHolds(firm, status) {
  let rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM payment_holds WHERE firm = ? ORDER BY created_at DESC').all(firm)
    : db().prepare('SELECT * FROM payment_holds ORDER BY created_at DESC').all();
  if (status) rows = rows.filter((r) => r.hold_status === status);
  return rows;
}
export function createHold(h) {
  if (!h.firm || !h.retailerLedgerName) return { ok: false, error: 'firm, retailer required' };
  const active = db().prepare('SELECT id FROM payment_holds WHERE firm = ? AND retailer_ledger_name = ? AND IFNULL(order_ref,\'\') = IFNULL(?,\'\') AND hold_status = \'Active\'');
  const existing = shopNames(h.firm, h.retailerLedgerName).map((n) => active.get(h.firm, n, h.orderRef || null)).find(Boolean);
  if (existing) return { ok: true, id: existing.id, alreadyActive: true };
  const ts = now();
  const r = db().prepare(`INSERT INTO payment_holds (firm, order_ref, retailer_ledger_name, salesman, hold_reason, outstanding_amount, required_promise_amount, hold_status, note, created_by, created_at, updated_at)
    VALUES (@firm,@order,@retailer,@salesman,@reason,@outstanding,@required,'Active',@note,@by,@ts,@ts)`).run({
    firm: h.firm, order: h.orderRef || null, retailer: h.retailerLedgerName, salesman: h.salesman || null, reason: h.holdReason || 'High outstanding',
    outstanding: h.outstandingAmount || 0, required: h.requiredPromiseAmount || 0, note: h.note || null, by: h.author || null, ts });
  audit({ firm: h.firm, action: 'Payment hold created', entity: 'hold', entityId: r.lastInsertRowid, after: { retailer: h.retailerLedgerName, order: h.orderRef, reason: h.holdReason }, author: h.author });
  try { addActivity(h.firm, h.retailerLedgerName, { module: 'Credit', action: 'Payment hold placed', amount: h.outstandingAmount, status: 'Active', note: h.holdReason, author: h.author }); } catch {}
  return { ok: true, id: r.lastInsertRowid };
}
export function setHoldShopReason(id, reason) {
  const text = String(reason || '').trim().slice(0, 300);
  if (id && text) db().prepare('UPDATE payment_holds SET shop_reason = ? WHERE id = ?').run(text, Number(id));
}
export function holdShopReason(id) {
  return id ? String(db().prepare('SELECT shop_reason FROM payment_holds WHERE id = ?').get(Number(id))?.shop_reason || '') : '';
}
export function updateHold(id, patch) {
  const cur = db().prepare('SELECT * FROM payment_holds WHERE id = ?').get(id);
  if (!cur) return { ok: false, error: 'hold not found' };
  const fields = {};
  for (const [k, v] of Object.entries(patch || {})) if (['hold_status', 'released_by', 'released_at', 'linked_promise_id', 'note'].includes(k)) fields[k] = v;
  if (patch.hold_status === 'Released' && !fields.released_at) { fields.released_at = now(); fields.released_by = patch.author || 'admin'; }
  if (Object.keys(fields).length === 0) return { ok: true };
  db().prepare(`UPDATE payment_holds SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...fields, ts: now(), id });
  audit({ firm: cur.firm, action: `Payment hold ${fields.hold_status || 'updated'}`, entity: 'hold', entityId: id, before: { status: cur.hold_status }, after: fields, author: patch.author });
  if (fields.hold_status) { try { addActivity(cur.firm, cur.retailer_ledger_name, { module: 'Credit', action: `Payment hold ${fields.hold_status.toLowerCase()}`, status: fields.hold_status, note: fields.note, author: patch.author }); } catch {} }
  return { ok: true };
}
