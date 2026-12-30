import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { addActivity } from './retailerStore.mjs';
import * as Iam from './iamDirectory.mjs';
import { notifyPartySalesman } from './partyNotify.mjs';
import { bellDispatched } from './orderBells.mjs';

function notifyEvent({ firm, retailer, salesman, title, message, priority = 'Normal', entityId }) {
  try {
    notifyPartySalesman({ firm, party: retailer, salesman, title, message, module: 'Dispatch', entityType: 'dispatch', entityId, priority });
    if (priority === 'High') Iam.notify({ roleTarget: 'Accountant', firm, title, message, module: 'Dispatch', entityType: 'dispatch', entityId, priority, party: retailer });
  } catch {  }
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dispatches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      order_number TEXT NOT NULL,
      order_voucher_no TEXT,
      retailer_ledger_name TEXT,
      salesman TEXT,
      source TEXT NOT NULL DEFAULT 'tally',
      status TEXT NOT NULL DEFAULT 'Packing Pending',
      dispatcher TEXT,
      packing_started_at TEXT,
      packed_at TEXT,
      dispatched_at TEXT,
      delivered_at TEXT,
      transporter_name TEXT,
      lr_number TEXT,
      bilty_number TEXT,
      vehicle_number TEXT,
      driver_name TEXT,
      transport_date TEXT,
      expected_delivery_date TEXT,
      delivery_note TEXT,
      issue_reason TEXT,
      total_qty REAL DEFAULT 0,
      packed_qty REAL DEFAULT 0,
      dispatched_qty REAL DEFAULT 0,
      pending_qty REAL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, order_number)
    );
    CREATE INDEX IF NOT EXISTS idx_disp_firm ON dispatches(firm);

    CREATE TABLE IF NOT EXISTS shortage_status (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      order_number TEXT NOT NULL,
      item_name TEXT NOT NULL,
      recovery_status TEXT NOT NULL DEFAULT 'Shortage Pending',
      expected_restock_date TEXT,
      follow_up_date TEXT,
      assigned_to TEXT,
      reason_lost TEXT,
      recovered_qty REAL DEFAULT 0,
      recovered_value REAL DEFAULT 0,
      lost_qty REAL DEFAULT 0,
      lost_value REAL DEFAULT 0,
      note TEXT,
      updated_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, order_number, item_name)
    );
    CREATE INDEX IF NOT EXISTS idx_ss_firm ON shortage_status(firm);

    CREATE TABLE IF NOT EXISTS dispatch_shortage_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      module TEXT NOT NULL,
      action TEXT NOT NULL,
      entity TEXT,
      entity_key TEXT,
      before_json TEXT,
      after_json TEXT,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dsal_created ON dispatch_shortage_audit_log(created_at);
  `);

  const dispCols = db.prepare('PRAGMA table_info(dispatches)').all().map((c) => c.name);
  for (const [col, ddl] of [['total_qty', 'REAL DEFAULT 0'], ['packed_qty', 'REAL DEFAULT 0'], ['dispatched_qty', 'REAL DEFAULT 0'], ['pending_qty', 'REAL DEFAULT 0'], ['source', "TEXT NOT NULL DEFAULT 'tally'"],
    ['nag', 'INTEGER'], ['freight_amount', 'REAL'], ['freight_payer', 'TEXT'], ['freight_rate', 'REAL'], ['freight_station', 'TEXT'], ['freight_bilty', 'REAL'],
    ['city', 'TEXT'], ['last_by', 'TEXT']]) {
    if (!dispCols.includes(col)) db.exec(`ALTER TABLE dispatches ADD COLUMN ${col} ${ddl}`);
  }
  const shortCols = db.prepare('PRAGMA table_info(shortage_status)').all().map((c) => c.name);
  if (!shortCols.includes('assigned_to')) db.exec('ALTER TABLE shortage_status ADD COLUMN assigned_to TEXT');
  for (const col of ['billed_state', 'billed_bill_no']) if (!shortCols.includes(col)) db.exec(`ALTER TABLE shortage_status ADD COLUMN ${col} TEXT`);
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
const now = () => new Date().toISOString();

export function audit(entry) {
  db().prepare(`INSERT INTO dispatch_shortage_audit_log (firm, module, action, entity, entity_key, before_json, after_json, note, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    entry.firm || null, entry.module, entry.action, entry.entity || null, entry.entityKey || null,
    entry.before ? JSON.stringify(entry.before) : null, entry.after ? JSON.stringify(entry.after) : null,
    entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM dispatch_shortage_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

export function getDispatch(firm, orderNumber) {
  return db().prepare('SELECT * FROM dispatches WHERE firm = ? AND order_number = ?').get(firm, orderNumber) || null;
}
export function listDispatches(firm) {
  return firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM dispatches WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM dispatches').all();
}
export function getOrCreateDispatch(firm, orderNumber, seed) {
  let d = getDispatch(firm, orderNumber);
  if (d) return d;
  const ts = now();
  db().prepare(`INSERT INTO dispatches (firm, order_number, order_voucher_no, retailer_ledger_name, salesman, source, status, total_qty, pending_qty, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(firm, orderNumber, seed?.orderVoucherNo || '', seed?.retailer || '', seed?.salesman || '', seed?.source || 'tally', seed?.status || 'Packing Pending', seed?.totalQty || 0, seed?.totalQty || 0, ts, ts);
  return getDispatch(firm, orderNumber);
}
const DISPATCH_ALERT_STATUSES = { 'Delivery Issue': 'High', Returned: 'High', Delivered: 'Normal', 'Not Sent': 'Normal' };
export function updateDispatch(firm, orderNumber, patch, seed) {
  const cur = getOrCreateDispatch(firm, orderNumber, seed);
  const ALLOWED = ['status', 'dispatcher', 'packing_started_at', 'packed_at', 'dispatched_at', 'delivered_at', 'transporter_name', 'lr_number', 'bilty_number', 'vehicle_number', 'driver_name', 'transport_date', 'expected_delivery_date', 'delivery_note', 'issue_reason', 'nag', 'freight_amount', 'freight_payer', 'freight_rate', 'freight_station', 'freight_bilty', 'city'];
  const fields = {};
  for (const [k, v] of Object.entries(patch || {})) if (ALLOWED.includes(k)) fields[k] = v;
  const STATUS_TIMESTAMPS = { Packed: 'packed_at', Dispatched: 'dispatched_at', Delivered: 'delivered_at' };
  if (fields.status && STATUS_TIMESTAMPS[fields.status] && !fields[STATUS_TIMESTAMPS[fields.status]]) fields[STATUS_TIMESTAMPS[fields.status]] = now();
  if (fields.status === 'Packing Pending' && !cur.packing_started_at) fields.packing_started_at = now();
  if (Object.keys(fields).length === 0) return { ok: true, dispatch: cur };
  if (patch.author) fields.last_by = patch.author; // named to anybody who saves over it later
  db().prepare(`UPDATE dispatches SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...fields, ts: now(), id: cur.id });
  const next = getDispatch(firm, orderNumber);
  audit({ firm, module: 'Dispatch', action: fields.status ? `Status → ${fields.status}` : 'Updated', entity: 'dispatch', entityKey: orderNumber, before: { status: cur.status }, after: fields, author: patch.author });
  const retailer = cur.retailer_ledger_name || seed?.retailer;
  if (retailer) {
    try { addActivity(firm, retailer, { eventDate: (fields.transport_date || '').replace(/-/g, '') || undefined, module: 'Dispatch', action: fields.status ? `Dispatch ${fields.status}` : 'Dispatch updated', status: fields.status || cur.status, note: fields.delivery_note || fields.issue_reason, author: patch.author }); } catch {}
  }
  if (fields.status && DISPATCH_ALERT_STATUSES[fields.status]) {
    notifyEvent({
      firm, retailer, salesman: cur.salesman, entityId: orderNumber,
      title: `Order ${fields.status}`, message: `${orderNumber} · ${retailer || ''} → ${fields.status}${fields.issue_reason ? `: ${fields.issue_reason}` : ''}`,
      priority: DISPATCH_ALERT_STATUSES[fields.status],
    });
  }
  bellGoodsLeft(cur, next, retailer);
  return { ok: true, dispatch: next };
}

const GONE = new Set(['In Transport', 'Partially Dispatched', 'Dispatched']);
function bellGoodsLeft(cur, next, retailer) {
  try {
    if (!next || !GONE.has(next.status) || next.status === cur.status) return;
    const total = Number(next.total_qty) || 0;
    const sent = Number(next.dispatched_qty) || 0;
    const status = next.status === 'In Transport' && sent > 0 && total > 0 && sent < total ? 'Partially Dispatched' : next.status;
    bellDispatched({
      firm: next.firm, orderNumber: next.order_number, party: retailer || next.retailer_ledger_name, salesman: next.salesman,
      status, dispatchedQty: sent, totalQty: total, lr: next.lr_number || next.bilty_number || null, onTheRoad: next.status === 'In Transport',
    });
  } catch {  }
}

const BILL_UNDO_FIELDS = ['status', 'dispatcher', 'packed_at', 'dispatched_at', 'delivered_at', 'issue_reason', 'transporter_name', 'lr_number', 'bilty_number', 'vehicle_number', 'driver_name',
  'transport_date', 'expected_delivery_date', 'delivery_note', 'nag', 'freight_amount', 'freight_payer', 'freight_rate', 'freight_station', 'freight_bilty', 'city'];
/** Remember how a Tally bill stood before a mark, so the mark can be undone. `before` is the row before it, or null. */
export function rememberBillMark(firm, orderNumber, before, author) {
  const cur = getDispatch(firm, orderNumber);
  if (!cur) return;
  if (!('prev_json' in cur)) db().exec('ALTER TABLE dispatches ADD COLUMN prev_json TEXT');
  const pick = (r) => Object.fromEntries(BILL_UNDO_FIELDS.map((k) => [k, r ? r[k] ?? null : null]));
  // A second press that changed nothing is not a step of its own, or Undo would seem to do nothing.
  if (before && BILL_UNDO_FIELDS.every((k) => k === 'dispatcher' || (before[k] ?? '') === (cur[k] ?? ''))) return;
  // `set` is how the mark left the bill. Earlier marks stay in `prev`, so undo can go back step by step.
  const prev = before ? billSnap(before) : null;
  for (let s = prev, i = 1; s; s = s.prev, i++) if (i >= BILL_UNDO_STEPS - 1) s.prev = null;
  db().prepare('UPDATE dispatches SET prev_json = ? WHERE id = ?').run(JSON.stringify({ kind: 'bill', by: author || '', after: cur.updated_at, row: pick(before), set: pick(cur), prev }), cur.id);
}
const BILL_UNDO_STEPS = 10;
function billSnap(row) {
  try { const s = JSON.parse(row.prev_json || 'null'); return s?.kind === 'bill' ? s : null; } catch { return null; }
}
const BILL_MARK_FIELDS = ['status', 'packed_at', 'dispatched_at', 'delivered_at', 'issue_reason'];
const BILL_SENT = ['Dispatched', 'In Transport', 'Partially Dispatched', 'Delivered'];
/** Put a Tally bill back as it stood before the last mark. With nothing remembered it goes back to "to send". */
export function undoBillMark(firm, orderNumber, author) {
  const cur = getDispatch(firm, orderNumber);
  if (!cur) return { ok: false, error: 'There is nothing to undo on this bill.' };
  const snap = billSnap(cur);
  if (!snap && ![...BILL_SENT, 'Not Sent', 'Packed'].includes(cur.status)) return { ok: false, error: 'There is nothing to undo on this bill.' };
  let fields = snap ? { ...snap.row } : { status: 'Packing Pending', packed_at: null, dispatched_at: null, delivered_at: null, issue_reason: '' };
  // Nothing remembered: goods that did not go have no transport or freight either.
  if (!snap && BILL_SENT.includes(cur.status)) for (const k of BILL_UNDO_FIELDS) if (!(k in fields)) fields[k] = null;
  // Someone changed the transport after the mark: keep what they typed, undo the rest.
  const theirs = (k) => (snap.set ? (cur[k] ?? null) !== (snap.set[k] ?? null) : snap.after !== cur.updated_at);
  if (snap) fields = Object.fromEntries(Object.entries(fields).filter(([k]) => BILL_MARK_FIELDS.includes(k) || !theirs(k)));
  fields.status = fields.status || 'Packing Pending';
  if ('prev_json' in cur) fields.prev_json = snap?.prev ? JSON.stringify(snap.prev) : null;
  const undone = Object.fromEntries(Object.keys(fields).filter((k) => k !== 'prev_json' && (cur[k] ?? null) !== (fields[k] ?? null)).map((k) => [k, cur[k]]));
  db().prepare(`UPDATE dispatches SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...fields, ts: now(), id: cur.id });
  audit({ firm, module: 'Dispatch', action: `Undo → ${fields.status}`, entity: 'dispatch', entityKey: orderNumber, before: { ...undone, status: cur.status }, after: { status: fields.status }, author });
  if (cur.retailer_ledger_name) {
    try { addActivity(firm, cur.retailer_ledger_name, { module: 'Dispatch', action: 'Dispatch mark undone', status: fields.status, author }); } catch {  }
  }
  return { ok: true, dispatch: getDispatch(firm, orderNumber) };
}

export function updatePacking(firm, orderNumber, { packedQty, dispatchedQty, author }, seed) {
  const cur = getOrCreateDispatch(firm, orderNumber, seed);
  const totalQty = cur.total_qty || seed?.totalQty || 0;
  const fields = {};
  if (packedQty != null) fields.packed_qty = Math.max(0, Number(packedQty));
  if (dispatchedQty != null) {
    const d = Math.max(0, Math.min(Number(dispatchedQty), totalQty || Number(dispatchedQty)));
    fields.dispatched_qty = d;
    fields.pending_qty = Math.max(0, round2(totalQty - d));
    fields.status = d <= 0 ? cur.status : (totalQty > 0 && d >= totalQty ? 'Dispatched' : 'Partially Dispatched');
    const STATUS_TIMESTAMPS = { Dispatched: 'dispatched_at' };
    if (STATUS_TIMESTAMPS[fields.status] && !cur[STATUS_TIMESTAMPS[fields.status]]) fields[STATUS_TIMESTAMPS[fields.status]] = now();
  }
  if (Object.keys(fields).length === 0) return { ok: true, dispatch: cur };
  db().prepare(`UPDATE dispatches SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...fields, ts: now(), id: cur.id });
  const next = getDispatch(firm, orderNumber);
  audit({ firm, module: 'Dispatch', action: `Packing updated${fields.status ? ` → ${fields.status}` : ''}`, entity: 'dispatch', entityKey: orderNumber, before: { packed: cur.packed_qty, dispatched: cur.dispatched_qty }, after: fields, author });
  bellGoodsLeft(cur, next, cur.retailer_ledger_name || seed?.retailer);
  return { ok: true, dispatch: next };
}
function round2(n) { return Math.round(n * 100) / 100; }

export function getShortageStatus(firm, orderNumber, itemName) {
  return db().prepare('SELECT * FROM shortage_status WHERE firm = ? AND order_number = ? AND item_name = ?').get(firm, orderNumber, itemName) || null;
}
export function listShortageStatuses(firm) {
  return firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM shortage_status WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM shortage_status').all();
}
const SHORTAGE_ALERT = {
  Restocked: { priority: 'Normal', title: 'Back in stock, to bill', bothRoles: true },
  'Lost Permanently': { priority: 'High', title: 'Shortage lost permanently', adminOnly: true },
};
export function upsertShortageStatus(firm, orderNumber, itemName, patch, seed) {
  const ts = now();
  const cur = getShortageStatus(firm, orderNumber, itemName);
  const ALLOWED = ['recovery_status', 'expected_restock_date', 'follow_up_date', 'assigned_to', 'reason_lost', 'recovered_qty', 'recovered_value', 'lost_qty', 'lost_value', 'note', 'billed_state', 'billed_bill_no'];
  const fields = {};
  for (const [k, v] of Object.entries(patch || {})) if (ALLOWED.includes(k)) fields[k] = v;
  if (cur) {
    if (Object.keys(fields).length === 0) return { ok: true, status: cur };
    db().prepare(`UPDATE shortage_status SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_by = @by, updated_at = @ts WHERE id = @id`)
      .run({ ...fields, by: patch.author || 'admin', ts, id: cur.id });
  } else {
    const merged = { recovery_status: 'Shortage Pending', expected_restock_date: null, follow_up_date: null, assigned_to: null, reason_lost: null, recovered_qty: 0, recovered_value: 0, lost_qty: 0, lost_value: 0, note: null, billed_state: null, billed_bill_no: null, ...fields };
    const cols = Object.keys(merged);
    db().prepare(`INSERT INTO shortage_status (firm, order_number, item_name, ${cols.join(', ')}, updated_by, created_at, updated_at)
      VALUES (@firm,@order_number,@item_name,${cols.map((c) => `@${c}`).join(', ')},@by,@ts,@ts)`)
      .run({ firm, order_number: orderNumber, item_name: itemName, ...merged, by: patch.author || 'admin', ts });
  }
  const next = getShortageStatus(firm, orderNumber, itemName);
  audit({ firm, module: 'Shortage', action: fields.billed_state ? `Marked ${fields.billed_state}` : fields.recovery_status ? `Status → ${fields.recovery_status}` : 'Updated', entity: 'shortage', entityKey: `${orderNumber}::${itemName}`, before: cur ? { status: cur.recovery_status } : null, after: fields, author: patch.author });
  if (seed?.retailer) {
    try { addActivity(firm, seed.retailer, { module: 'Shortage', action: `${itemName}: ${fields.recovery_status || next.recovery_status}`, quantity: fields.recovered_qty || fields.lost_qty, note: fields.note, author: patch.author }); } catch {}
  }
  if (fields.recovery_status && SHORTAGE_ALERT[fields.recovery_status]) {
    const alert = SHORTAGE_ALERT[fields.recovery_status];
    const message = fields.recovery_status === 'Restocked' ? `${itemName} has arrived for ${seed?.retailer || orderNumber}. Complete the bill.` : `${itemName} · ${seed?.retailer || orderNumber} → ${fields.recovery_status}`;
    try {
      if (alert.adminOnly) Iam.notify({ roleTarget: 'Admin', firm, title: alert.title, message, module: 'Shortage', entityType: 'shortage', entityId: `${orderNumber}::${itemName}`, priority: alert.priority, party: seed?.retailer });
      else {
        notifyPartySalesman({ firm, party: seed?.retailer, title: alert.title, message, module: 'Shortage', entityType: 'shortage', entityId: `${orderNumber}::${itemName}`, priority: alert.priority });
        if (alert.bothRoles) Iam.notify({ roleTarget: 'Accountant', firm, title: alert.title, message, module: 'Shortage', entityType: 'shortage', entityId: `${orderNumber}::${itemName}`, priority: alert.priority, party: seed?.retailer });
      }
    } catch {  }
  }
  return { ok: true, status: next };
}
