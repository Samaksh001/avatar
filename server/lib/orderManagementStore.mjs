import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { addActivity } from './retailerStore.mjs';
import { isShop } from './warehouseRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT UNIQUE,
      firm TEXT NOT NULL,
      tally_company_name TEXT,
      retailer_ledger_name TEXT NOT NULL,
      salesman TEXT,
      salesman_user_id INTEGER,
      senior_salesman_user_id INTEGER,
      order_date TEXT NOT NULL,
      expected_dispatch_date TEXT,
      status TEXT NOT NULL DEFAULT 'Draft',
      subtotal REAL DEFAULT 0,
      total_qty REAL DEFAULT 0,
      total_amount REAL DEFAULT 0,
      payment_status TEXT DEFAULT 'OK',
      outstanding_amount REAL DEFAULT 0,
      stock_check_status TEXT DEFAULT 'Pending',
      approval_status TEXT DEFAULT 'Pending',
      approved_by TEXT,
      approved_at TEXT,
      rejected_by TEXT,
      rejected_at TEXT,
      rejection_reason TEXT,
      payment_hold_reason TEXT,
      linked_hold_id INTEGER,
      shortage_reason TEXT,
      tally_export_status TEXT DEFAULT 'Not Exported',
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_firm ON orders(firm);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(firm, status);
    CREATE INDEX IF NOT EXISTS idx_orders_salesman ON orders(salesman);
    CREATE INDEX IF NOT EXISTS idx_orders_retailer ON orders(firm, retailer_ledger_name);

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      stock_item_name TEXT NOT NULL,
      display_product_name TEXT,
      product_code TEXT,
      stock_group_path TEXT,
      classification TEXT,
      product_status_json TEXT,
      ordered_qty REAL NOT NULL,
      approved_qty REAL DEFAULT 0,
      shortage_qty REAL DEFAULT 0,
      unit TEXT,
      rate REAL NOT NULL,
      amount REAL NOT NULL,
      available_stock REAL,
      item_status TEXT NOT NULL DEFAULT 'Ordered',
      note TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_oi_order ON order_items(order_id);

    CREATE TABLE IF NOT EXISTS order_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      changed_by TEXT,
      role TEXT,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_osh_order ON order_status_history(order_id);

    CREATE TABLE IF NOT EXISTS order_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      module TEXT NOT NULL DEFAULT 'Orders',
      action TEXT NOT NULL,
      entity TEXT,
      entity_id INTEGER,
      before_json TEXT,
      after_json TEXT,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_oal_created ON order_audit_log(created_at);
  `);
  try { db.prepare('ALTER TABLE orders ADD COLUMN pre_hold_status TEXT').run(); } catch {  }
  try { db.prepare('ALTER TABLE orders ADD COLUMN tally_voucher_number TEXT').run(); } catch {  }
  try { db.prepare('ALTER TABLE orders ADD COLUMN source_channel TEXT').run(); } catch {  }
  try { db.prepare('ALTER TABLE orders ADD COLUMN shop_message TEXT').run(); } catch {  } // what the shop reads when the order is rejected or cancelled
  try { db.prepare('ALTER TABLE orders ADD COLUMN taken_at TEXT').run(); } catch {  } // when it was taken on the phone, if it was sent later
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export const metaDb = () => db();
const now = () => new Date().toISOString();

export function audit(entry) {
  db().prepare(`INSERT INTO order_audit_log (firm, module, action, entity, entity_id, before_json, after_json, note, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    entry.firm || null, entry.module || 'Orders', entry.action, entry.entity || null, entry.entityId || null,
    entry.before ? JSON.stringify(entry.before) : null, entry.after ? JSON.stringify(entry.after) : null,
    entry.note || null, entry.author || 'admin', now());
}
export function listAudit({ orderId, limit = 300 } = {}) {
  if (orderId) return db().prepare("SELECT * FROM order_audit_log WHERE entity = 'order' AND entity_id = ? ORDER BY created_at DESC").all(orderId);
  return db().prepare('SELECT * FROM order_audit_log ORDER BY created_at DESC LIMIT ?').all(limit);
}

function addStatusHistory(orderId, { from, to, changedBy, role, note }) {
  db().prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, role, note, created_at)
    VALUES (?,?,?,?,?,?,?)`).run(orderId, from || null, to, changedBy || 'admin', role || null, note || null, now());
}
export function addNote(orderId, { author, role, note }) {
  const cur = getOrder(orderId);
  if (!cur || !note) return;
  addStatusHistory(orderId, { from: cur.status, to: cur.status, changedBy: author, role, note: String(note).slice(0, 500) });
}
export function listStatusHistory(orderId) {
  return db().prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC').all(orderId);
}

export function listOrders({ firm, status, salesman, retailerLedgerName, search } = {}) {
  let rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM orders WHERE firm = ? ORDER BY created_at DESC').all(firm)
    : db().prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  if (status) rows = rows.filter((r) => r.status === status);
  if (salesman) rows = rows.filter((r) => r.salesman === salesman);
  if (retailerLedgerName) { const mine = isShop(firm, retailerLedgerName); rows = rows.filter((r) => mine(r.retailer_ledger_name)); }
  if (search) { const s = search.toLowerCase(); rows = rows.filter((r) => r.order_number?.toLowerCase().includes(s) || r.retailer_ledger_name.toLowerCase().includes(s)); }
  return rows;
}
export function getOrder(id) { return db().prepare('SELECT * FROM orders WHERE id = ?').get(id) || null; }
export function getOrderItems(orderId) { return db().prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId); }
export function itemChecksFor(orderIds) {
  const ids = [...new Set((orderIds || []).map(Number).filter(Number.isFinite))];
  const out = [];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    out.push(...db().prepare(`SELECT order_id, stock_item_name, rate, ordered_qty, available_stock, note FROM order_items WHERE order_id IN (${part.map(() => '?').join(',')})`).all(...part));
  }
  return out;
}

export function createOrder(o) {
  if (!o.firm || !o.retailerLedgerName || !Array.isArray(o.items) || !o.items.length) {
    return { ok: false, error: 'firm, retailerLedgerName, and at least one item are required' };
  }
  const ts = now();
  const subtotal = o.items.reduce((a, it) => a + Number(it.amount || 0), 0);
  const totalQty = o.items.reduce((a, it) => a + Number(it.quantity || 0), 0);
  const insertOrder = db().prepare(`INSERT INTO orders
    (order_number, firm, tally_company_name, retailer_ledger_name, salesman, salesman_user_id, senior_salesman_user_id,
     order_date, expected_dispatch_date, status, subtotal, total_qty, total_amount, outstanding_amount,
     created_by, created_at, updated_at)
    VALUES (NULL,@firm,@tallyCompanyName,@retailerLedgerName,@salesman,@salesmanUserId,@seniorSalesmanUserId,
     @orderDate,@expectedDispatchDate,'Draft',@subtotal,@totalQty,@totalAmount,@outstandingAmount,
     @createdBy,@ts,@ts)`);
  const { id, orderNumber } = db().transaction(() => {
    const result = insertOrder.run({
      firm: o.firm, tallyCompanyName: o.tallyCompanyName || o.firm, retailerLedgerName: o.retailerLedgerName,
      salesman: o.salesman || null, salesmanUserId: o.salesmanUserId || null, seniorSalesmanUserId: o.seniorSalesmanUserId || null,
      orderDate: o.orderDate, expectedDispatchDate: o.expectedDispatchDate || null,
      subtotal, totalQty, totalAmount: subtotal, outstandingAmount: o.outstandingAmount || 0,
      createdBy: o.createdBy || 'admin', ts,
    });
    const id = result.lastInsertRowid;
    const orderNumber = `SO-${String(id).padStart(6, '0')}`;
    db().prepare('UPDATE orders SET order_number = ? WHERE id = ?').run(orderNumber, id);

    const insertItem = db().prepare(`INSERT INTO order_items
      (order_id, stock_item_name, display_product_name, product_code, stock_group_path, classification, product_status_json,
       ordered_qty, approved_qty, shortage_qty, unit, rate, amount, available_stock, item_status, note)
      VALUES (@orderId,@stockItemName,@displayProductName,@productCode,@stockGroupPath,@classification,@productStatusJson,
       @orderedQty,0,0,@unit,@rate,@amount,@availableStock,'Ordered',@note)`);
    for (const it of o.items) {
      insertItem.run({
        orderId: id, stockItemName: it.stockItemName, displayProductName: it.displayProductName || it.stockItemName,
        productCode: it.productCode || null, stockGroupPath: it.stockGroupPath || null, classification: it.classification || null,
        productStatusJson: it.productStatus ? JSON.stringify(it.productStatus) : null,
        orderedQty: Number(it.quantity), unit: it.unit || null, rate: Number(it.rate), amount: Number(it.amount),
        availableStock: it.availableStock != null ? Number(it.availableStock) : null, note: it.note || null,
      });
    }
    addStatusHistory(id, { from: null, to: 'Draft', changedBy: o.createdBy, role: o.role, note: o.createdNote || 'Order created' });
    audit({ firm: o.firm, action: 'Order created', entity: 'order', entityId: id, after: { orderNumber, retailer: o.retailerLedgerName, totalAmount: subtotal }, author: o.createdBy });
    if (o.alsoSave) o.alsoSave(db(), id);
    return { id, orderNumber };
  })();
  try { addActivity(o.firm, o.retailerLedgerName, { eventDate: o.orderDate, module: 'Orders', action: `Order ${orderNumber} created`, amount: subtotal, status: 'Draft', author: o.createdBy }); } catch {}
  return { ok: true, id, orderNumber };
}

const ORDER_FIELDS_ALLOWED = [
  'status', 'stock_check_status', 'payment_status', 'approval_status', 'approved_by', 'approved_at',
  'rejected_by', 'rejected_at', 'rejection_reason', 'payment_hold_reason', 'linked_hold_id', 'shortage_reason',
  'tally_export_status', 'tally_voucher_number', 'expected_dispatch_date', 'pre_hold_status', 'subtotal', 'total_qty', 'total_amount',
  'source_channel', 'taken_at', 'shop_message',
];
export function addItem(orderId, it) {
  return db().prepare(`INSERT INTO order_items
    (order_id, stock_item_name, display_product_name, product_code, stock_group_path, classification, product_status_json,
     ordered_qty, approved_qty, shortage_qty, unit, rate, amount, available_stock, item_status, note)
    VALUES (?,?,?,?,?,?,'[]',?,0,0,?,?,?,?,'Ordered',?)`)
    .run(orderId, it.stockItemName, it.stockItemName, it.productCode || null, it.stockGroupPath || null, it.classification || null,
      Number(it.orderedQty) || 0, it.unit || null, Number(it.rate) || 0, Number(it.amount) || 0, it.availableStock ?? null, it.note || null).lastInsertRowid;
}
export function updateOrderFields(id, fields) {
  const f = Object.fromEntries(Object.entries(fields || {}).filter(([k]) => ORDER_FIELDS_ALLOWED.includes(k)));
  if (!Object.keys(f).length) return;
  db().prepare(`UPDATE orders SET ${Object.keys(f).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...f, ts: now(), id });
}

export function updateItemFields(itemId, fields) {
  const ALLOWED = ['approved_qty', 'shortage_qty', 'item_status', 'note', 'ordered_qty', 'unit', 'rate', 'amount', 'stock_item_name', 'display_product_name', 'available_stock'];
  const f = Object.fromEntries(Object.entries(fields || {}).filter(([k]) => ALLOWED.includes(k)));
  if (!Object.keys(f).length) return;
  db().prepare(`UPDATE order_items SET ${Object.keys(f).map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...f, id: itemId });
}

export function transitionStatus(id, toStatus, { author, role, note, before, after } = {}) {
  const cur = getOrder(id);
  if (!cur) return { ok: false, error: 'order not found' };
  updateOrderFields(id, { status: toStatus });
  addStatusHistory(id, { from: cur.status, to: toStatus, changedBy: author, role, note });
  audit({ firm: cur.firm, action: `Order ${toStatus}`, entity: 'order', entityId: id, before: before || { status: cur.status }, after: after || { status: toStatus }, note, author });
  try { addActivity(cur.firm, cur.retailer_ledger_name, { module: 'Orders', action: `Order ${cur.order_number} → ${toStatus}`, amount: cur.total_amount, status: toStatus, note, author }); } catch {}
  return { ok: true, order: getOrder(id) };
}
