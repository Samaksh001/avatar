import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { normName } from './util.mjs';
import { isShop } from './warehouseRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schemes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      firm TEXT NOT NULL,
      product_filter_type TEXT NOT NULL DEFAULT 'item',
      product_filter_value TEXT NOT NULL,
      quantity_target REAL DEFAULT 0,
      ratio_condition TEXT,
      incentive_amount REAL DEFAULT 0,
      rank_multiplier TEXT,
      retailer_gift_condition TEXT,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      applicable_salesman TEXT,
      applicable_retailer_group TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_schemes_firm ON schemes(firm);
    CREATE INDEX IF NOT EXISTS idx_schemes_status ON schemes(status);

    CREATE TABLE IF NOT EXISTS scheme_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scheme_id INTEGER NOT NULL,
      firm TEXT NOT NULL,
      external_key TEXT NOT NULL UNIQUE,
      voucher_no TEXT,
      voucher_date TEXT,
      item_name TEXT,
      retailer_ledger_name TEXT,
      salesman TEXT,
      qty REAL DEFAULT 0,
      amount REAL DEFAULT 0,
      accountant_approved INTEGER DEFAULT 0,
      accountant_dispatched INTEGER DEFAULT 0,
      accountant_qty_confirmed REAL,
      accountant_verified_by TEXT,
      accountant_verified_at TEXT,
      salesman_received INTEGER,
      salesman_explained INTEGER DEFAULT 0,
      salesman_accepted INTEGER DEFAULT 0,
      salesman_followup_done INTEGER DEFAULT 0,
      salesman_verified_by TEXT,
      salesman_verified_at TEXT,
      dispute_reason TEXT,
      returned INTEGER DEFAULT 0,
      returned_reason TEXT,
      rejected INTEGER DEFAULT 0,
      rejected_reason TEXT,
      status TEXT NOT NULL DEFAULT 'Billed',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_si_scheme ON scheme_items(scheme_id);
    CREATE INDEX IF NOT EXISTS idx_si_salesman ON scheme_items(salesman);
    CREATE INDEX IF NOT EXISTS idx_si_status ON scheme_items(status);

    CREATE TABLE IF NOT EXISTS scheme_notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scheme_id INTEGER,
      firm TEXT,
      title TEXT NOT NULL,
      description TEXT,
      file_name TEXT,
      file_path TEXT,
      file_mime TEXT,
      file_size INTEGER,
      posted_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notices_firm ON scheme_notices(firm);
    CREATE INDEX IF NOT EXISTS idx_notices_scheme ON scheme_notices(scheme_id);

    CREATE TABLE IF NOT EXISTS scheme_notice_acks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notice_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      role TEXT,
      acknowledged_at TEXT NOT NULL,
      UNIQUE(notice_id, user_name)
    );
    CREATE INDEX IF NOT EXISTS idx_acks_notice ON scheme_notice_acks(notice_id);

    CREATE TABLE IF NOT EXISTS scheme_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      module TEXT NOT NULL DEFAULT 'Scheme',
      action TEXT NOT NULL,
      entity TEXT,
      entity_id INTEGER,
      before_json TEXT,
      after_json TEXT,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
  `);
  for (const t of ['schemes', 'scheme_notices']) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    if (!cols.includes('for_users')) db.exec(`ALTER TABLE ${t} ADD COLUMN for_users TEXT`);
  }
}

export function cleanAudience(list) {
  const arr = Array.isArray(list) ? list : (() => { try { return JSON.parse(list || '[]'); } catch { return []; } })();
  const out = [...new Set((arr || []).map((x) => String(x).trim()).filter((x) => /^u:\d+$/.test(x) || /^role:[A-Za-z ]+$/.test(x)))];
  return out.length ? JSON.stringify(out) : null;
}
export function audienceIncludes(forUsers, user, canSeeAll = false) {
  if (canSeeAll || !forUsers) return true;
  let arr = [];
  try { arr = JSON.parse(forUsers) || []; } catch { return true; }
  if (!arr.length) return true;
  if (!user) return false;
  return arr.includes(`u:${user.id}`) || arr.includes(`role:${user.role}`);
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
const now = () => new Date().toISOString();

export function audit(entry) {
  db().prepare(`INSERT INTO scheme_audit_log (firm, module, action, entity, entity_id, before_json, after_json, note, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    entry.firm || null, entry.module || 'Scheme', entry.action, entry.entity || null, entry.entityId || null,
    entry.before ? JSON.stringify(entry.before) : null, entry.after ? JSON.stringify(entry.after) : null,
    entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM scheme_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

export function createScheme(input) {
  const ts = now();
  const r = db().prepare(`INSERT INTO schemes (name, firm, product_filter_type, product_filter_value, quantity_target, ratio_condition,
    incentive_amount, rank_multiplier, retailer_gift_condition, start_date, end_date, applicable_salesman, applicable_retailer_group,
    notes, status, created_by, created_at, updated_at, for_users)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    input.name, input.firm, input.productFilterType || 'item', input.productFilterValue,
    input.quantityTarget || 0, input.ratioCondition || null, input.incentiveAmount || 0,
    input.rankMultiplier ? JSON.stringify(input.rankMultiplier) : null, input.retailerGiftCondition || null,
    input.startDate, input.endDate, input.applicableSalesman ? JSON.stringify(input.applicableSalesman) : null,
    input.applicableRetailerGroup || null, input.notes || null, 'Active', input.createdBy || 'admin', ts, ts, cleanAudience(input.forUsers));
  const row = getScheme(r.lastInsertRowid);
  audit({ firm: input.firm, action: 'Scheme created', entity: 'scheme', entityId: row.id, after: { name: input.name }, author: input.createdBy });
  return row;
}
export function updateScheme(id, patch, author) {
  const cur = getScheme(id);
  if (!cur) return null;
  const allowed = ['name', 'quantity_target', 'ratio_condition', 'incentive_amount', 'rank_multiplier', 'retailer_gift_condition',
    'start_date', 'end_date', 'applicable_salesman', 'applicable_retailer_group', 'notes', 'status'];
  const f = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)));
  if (Object.keys(f).length) {
    db().prepare(`UPDATE schemes SET ${Object.keys(f).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`)
      .run({ ...f, ts: now(), id });
    audit({ firm: cur.firm, action: 'Scheme updated', entity: 'scheme', entityId: id, before: cur, after: f, author });
  }
  return getScheme(id);
}
export function getScheme(id) { return db().prepare('SELECT * FROM schemes WHERE id = ?').get(id) || null; }
export function listSchemes({ firm, status, user, canSeeAll = true } = {}) {
  let rows = db().prepare('SELECT * FROM schemes ORDER BY created_at DESC').all().filter((s) => audienceIncludes(s.for_users, user, canSeeAll));
  if (firm && firm !== '__combined__') rows = rows.filter((s) => s.firm === firm || s.firm === '__combined__');
  if (status) rows = rows.filter((s) => s.status === status);
  return rows;
}

export function upsertSchemeItemFromSale(schemeId, sale) {
  const existing = db().prepare('SELECT * FROM scheme_items WHERE external_key = ?').get(sale.externalKey);
  if (existing) {
    db().prepare('UPDATE scheme_items SET qty = ?, amount = ?, updated_at = ? WHERE id = ?')
      .run(sale.qty, sale.amount, now(), existing.id);
    return { row: getSchemeItem(existing.id), created: false };
  }
  const ts = now();
  const r = db().prepare(`INSERT INTO scheme_items (scheme_id, firm, external_key, voucher_no, voucher_date, item_name,
    retailer_ledger_name, salesman, qty, amount, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,'Billed',?,?)`)
    .run(schemeId, sale.firm, sale.externalKey, sale.voucherNo, sale.date, sale.itemName, sale.party, sale.salesman || null,
      sale.qty, sale.amount, ts, ts);
  return { row: getSchemeItem(r.lastInsertRowid), created: true };
}
export function getSchemeItem(id) { return db().prepare('SELECT * FROM scheme_items WHERE id = ?').get(id) || null; }
export function listSchemeItems({ schemeId, salesman, status, retailer, firm } = {}) {
  let rows = schemeId
    ? db().prepare('SELECT * FROM scheme_items WHERE scheme_id = ? ORDER BY voucher_date DESC').all(schemeId)
    : db().prepare('SELECT * FROM scheme_items ORDER BY voucher_date DESC').all();
  if (salesman) rows = rows.filter((r) => r.salesman === salesman);
  if (status) rows = rows.filter((r) => r.status === status);
  if (firm && firm !== '__combined__') rows = rows.filter((r) => r.firm === firm);
  if (retailer) { const mine = isShop(firm, retailer); rows = rows.filter((r) => mine(r.retailer_ledger_name)); }
  return rows;
}
export function updateSchemeItemFields(id, fields) {
  const allowed = ['accountant_approved', 'accountant_dispatched', 'accountant_qty_confirmed', 'accountant_verified_by', 'accountant_verified_at',
    'salesman_received', 'salesman_explained', 'salesman_accepted', 'salesman_followup_done', 'salesman_verified_by', 'salesman_verified_at',
    'dispute_reason', 'returned', 'returned_reason', 'rejected', 'rejected_reason', 'status'];
  const f = Object.fromEntries(Object.entries(fields || {}).filter(([k]) => allowed.includes(k)));
  if (!Object.keys(f).length) return getSchemeItem(id);
  db().prepare(`UPDATE scheme_items SET ${Object.keys(f).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`)
    .run({ ...f, ts: now(), id });
  return getSchemeItem(id);
}

export function createNotice(input) {
  const ts = now();
  const r = db().prepare(`INSERT INTO scheme_notices (scheme_id, firm, title, description, file_name, file_path, file_mime, file_size, posted_by, created_at, for_users)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
    input.schemeId || null, input.firm || null, input.title, input.description || null,
    input.fileName || null, input.filePath || null, input.fileMime || null, input.fileSize || null,
    input.postedBy, ts, cleanAudience(input.forUsers));
  const row = getNotice(r.lastInsertRowid);
  audit({ firm: input.firm, action: 'Notice posted', entity: 'scheme_notice', entityId: row.id, after: { title: input.title }, author: input.postedBy });
  return row;
}
export function getNotice(id) { return db().prepare('SELECT * FROM scheme_notices WHERE id = ?').get(id) || null; }
export function listNotices({ firm, userName, user, canSeeAll = true } = {}) {
  let rows = db().prepare('SELECT * FROM scheme_notices ORDER BY created_at DESC').all().filter((n) => audienceIncludes(n.for_users, user, canSeeAll));
  if (firm && firm !== '__combined__') rows = rows.filter((n) => !n.firm || n.firm === firm || n.firm === '__combined__');
  return rows.map((n) => {
    const ackCount = db().prepare('SELECT COUNT(*) c FROM scheme_notice_acks WHERE notice_id = ?').get(n.id).c;
    const ackedByMe = userName ? !!db().prepare('SELECT 1 FROM scheme_notice_acks WHERE notice_id = ? AND user_name = ?').get(n.id, userName) : false;
    return { ...n, ackCount, ackedByMe };
  });
}
export function acknowledgeNotice(noticeId, userName, role) {
  db().prepare('INSERT OR IGNORE INTO scheme_notice_acks (notice_id, user_name, role, acknowledged_at) VALUES (?,?,?,?)').run(noticeId, userName, role || null, now());
  audit({ action: 'Notice acknowledged', entity: 'scheme_notice', entityId: noticeId, author: userName });
  return { ok: true };
}
export function listAcks(noticeId) {
  return db().prepare('SELECT * FROM scheme_notice_acks WHERE notice_id = ? ORDER BY acknowledged_at DESC').all(noticeId);
}
export function deleteNotice(id, author) {
  const n = getNotice(id);
  if (!n) return { ok: false };
  db().prepare('DELETE FROM scheme_notice_acks WHERE notice_id = ?').run(id);
  db().prepare('DELETE FROM scheme_notices WHERE id = ?').run(id);
  audit({ firm: n.firm, action: 'Notice deleted', entity: 'scheme_notice', entityId: id, before: { title: n.title }, author });
  return { ok: true, filePath: n.file_path };
}
