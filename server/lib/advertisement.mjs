import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { buildRetailerIndex } from './retailer360FactsCore.mjs';
import { loadProductIntel } from './marketIntelligence.mjs';
import * as RetailerStore from './retailerStore.mjs';
import { isShop, resolveWarehouses, todayShop } from './warehouseRuntime.mjs';
import { normName, todayIndiaYmd } from './util.mjs';
import { loadLocationMaster } from './geoMarket/locationMaster.mjs';
import { loadOverridesByFirm } from './geoMarket/geoStore.mjs';
import { resolveShopTown } from './townOfShop.mjs';
import * as Iam from './iamDirectory.mjs';
import { isRealDay } from './dispatchProgress.mjs';

const DEFAULT_ITEM_TYPES = ['Board', 'Shirt', 'Pen', 'Gift', 'Display material'];
export const STATUSES = ['Requested', 'Approved', 'Rejected', 'Hold', 'Issued', 'Completed'];

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ad_item_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ad_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      salesman TEXT,
      requested_by_user_id INTEGER,
      requested_by_name TEXT,
      item_type TEXT NOT NULL,
      reason TEXT,
      expected_benefit TEXT,
      photo_note TEXT,
      salesman_note TEXT,
      status TEXT NOT NULL DEFAULT 'Requested',
      admin_decision_note TEXT,
      cost REAL,
      date_issued TEXT,
      decided_by TEXT,
      decided_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_adreq_firm ON ad_requests(firm);
    CREATE INDEX IF NOT EXISTS idx_adreq_status ON ad_requests(status);
    CREATE INDEX IF NOT EXISTS idx_adreq_salesman ON ad_requests(salesman);

    CREATE TABLE IF NOT EXISTS ad_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      action TEXT NOT NULL,
      entity_id INTEGER,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
  `);
  for (const col of [
    ['dispatch_status', 'TEXT'],   
    ['dispatch_note', 'TEXT'],     
    ['dispatch_order', 'TEXT'],    
    ['dispatch_by', 'TEXT'],
    ['dispatch_at', 'TEXT'],
    ['shop_message', 'TEXT'],      
  ]) {
    try { db.prepare(`ALTER TABLE ad_requests ADD COLUMN ${col[0]} ${col[1]}`).run(); } catch {  }
  }
  const count = db.prepare('SELECT COUNT(*) c FROM ad_item_types').get().c;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO ad_item_types (name, active, created_at) VALUES (?,1,?)');
    for (const name of DEFAULT_ITEM_TYPES) ins.run(name, new Date().toISOString());
  }
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
const now = () => new Date().toISOString();

function audit(entry) {
  db().prepare('INSERT INTO ad_audit_log (firm, action, entity_id, note, author, created_at) VALUES (?,?,?,?,?,?)')
    .run(entry.firm || null, entry.action, entry.entityId || null, entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM ad_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

export function listItemTypes() { return db().prepare('SELECT * FROM ad_item_types WHERE active = 1 ORDER BY name').all(); }
const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
function text(value, label, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' && typeof value !== 'number') refuse(`${label} must be plain text.`);
  const s = String(value).trim();
  if (s.length > max) refuse(`${label} is too long. Use ${max} letters or less.`);
  return s;
}
function costOf(value, saved) {
  if (value === undefined || value === null || value === '') return saved;
  const n = ['number', 'string'].includes(typeof value) && String(value).trim() !== '' ? Number(String(value).replace(/[,\s₹]/g, '') || NaN) : NaN;
  if (!Number.isFinite(n) || n < 0 || n >= 1e7) refuse('Cost must be an amount in rupees, 0 or more.');
  return Math.round(n * 100) / 100;
}
export function addItemType(given, author) {
  const name = text(given, 'The item name', 40);
  if (!name) refuse('Type a name for the item.');
  db().prepare('INSERT OR IGNORE INTO ad_item_types (name, active, created_at) VALUES (?,1,?)').run(name, now());
  audit({ action: `Item type added: ${name}`, author });
  return listItemTypes();
}

function checkedRequest(given) {
  const firm = text(given.firm, 'The company', 200);
  if (!firm || firm === '__combined__') refuse('Pick the company of this shop first.');
  const shop = text(given.retailerLedgerName, 'The shop name', 200);
  if (!shop) refuse('Pick the shop.');
  const wh = resolveWarehouses(firm)[0];
  const ledger = wh?.ledgerByName?.get(normName(shop));
  if (!ledger || ledger.isCustomer === false) refuse('This shop is not in the books of this company.');
  const itemType = text(given.itemType, 'The item', 40);
  if (!itemType) refuse('Pick what the shop needs.');
  const type = listItemTypes().find((t) => normName(t.name) === normName(itemType));
  if (!type) refuse('Pick the item from the list.');
  return {
    ...given, firm: wh.name || firm, retailerLedgerName: ledger.name || shop, itemType: type.name,
    reason: text(given.reason, 'The reason', 500), expectedBenefit: text(given.expectedBenefit, 'The expected benefit', 500),
    photoNote: text(given.photoNote, 'The photo note', 500), salesmanNote: text(given.salesmanNote, 'The note', 500),
  };
}

export function createRequest(given) {
  const input = checkedRequest(given || {});
  const ts = now();
  const r = db().prepare(`INSERT INTO ad_requests (firm, retailer_ledger_name, salesman, requested_by_user_id, requested_by_name,
    item_type, reason, expected_benefit, photo_note, salesman_note, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,'Requested',?,?)`)
    .run(input.firm, input.retailerLedgerName, input.salesman || null, input.requestedByUserId || null, input.requestedByName || null,
      input.itemType, input.reason || null, input.expectedBenefit || null, input.photoNote || null, input.salesmanNote || null, ts, ts);
  const row = getRequest(r.lastInsertRowid);
  audit({ firm: input.firm, action: `Requested ${input.itemType} for ${input.retailerLedgerName}`, entityId: row.id, author: input.requestedByName });
  try { Iam.notify({ roleTarget: 'Admin', firm: input.firm, title: 'New advertisement request', message: `${input.requestedByName || input.salesman}: ${input.itemType} for ${input.retailerLedgerName}`, module: 'Advertisement', entityType: 'ad_request', entityId: row.id, priority: 'Normal' }); } catch {  }
  return row;
}
export function getRequest(id) { return db().prepare('SELECT * FROM ad_requests WHERE id = ?').get(id) || null; }
export function listRequests({ firm, status, salesman, retailer } = {}) {
  let rows = db().prepare('SELECT * FROM ad_requests ORDER BY created_at DESC').all();
  if (firm && firm !== '__combined__') rows = rows.filter((r) => r.firm === firm);
  if (status) rows = rows.filter((r) => r.status === status);
  if (salesman) rows = rows.filter((r) => r.salesman === salesman);
  if (retailer) { const mine = isShop(firm, retailer); rows = rows.filter((r) => mine(r.retailer_ledger_name)); }
  return rows;
}

export function getDecisionContext(id) {
  const req = getRequest(id);
  if (!req) return null;
  const mine = isShop(req.firm, req.retailer_ledger_name);
  const r = buildRetailerIndex(resolveWarehouses(req.firm), null, { loadProductIntel, now: () => new Date() })
    .find((row) => row.firm === req.firm && mine(row.ledgerName));
  if (!r) return { request: req, retailer: null };
  const profile = RetailerStore.getProfile(req.firm, req.retailer_ledger_name);
  return {
    request: req,
    retailer: {
      importanceLevel: profile?.importance_level || 'Normal', creditBehavior: profile?.credit_behavior || 'Unknown', totalSales: r.totalSales,
      avatarSales: r.avatarSales, avatarPenetration: r.avatarPenetration, outstanding: r.outstanding ?? null,
      state: r.state, lastSaleDate: r.lastSaleDate,
    },
  };
}

export function decide(id, { status, note: givenNote, cost: givenCost, author, shopMessage: givenMessage } = {}) {
  const cur = getRequest(id);
  if (!cur) return { ok: false, error: 'This request was not found.' };
  if (!['Approved', 'Rejected', 'Hold'].includes(status)) refuse('Pick Approve, Hold or Reject.');
  if (cur.status === 'Issued' || cur.status === 'Completed') return { ok: false, error: `This request is already ${cur.status.toLowerCase()}.` };
  const cost = costOf(givenCost, cur.cost);
  const note = text(givenNote, 'The decision note', 500);
  const shopMessage = text(givenMessage, 'The message for the shop', 600);
  db().prepare('UPDATE ad_requests SET status=?, admin_decision_note=?, shop_message=?, cost=?, decided_by=?, decided_at=?, updated_at=? WHERE id=?')
    .run(status, note || null, shopMessage || null, cost, author || null, now(), now(), id);
  const next = getRequest(id);
  audit({ firm: cur.firm, action: `${status}: ${cur.item_type} for ${cur.retailer_ledger_name}`, entityId: id, note, author });
  if (cur.requested_by_user_id) {
    try { Iam.notify({ userId: cur.requested_by_user_id, firm: cur.firm, title: `Advertisement request ${status.toLowerCase()}`, message: `${cur.item_type} for ${cur.retailer_ledger_name}: ${status}${note ? ` — ${note}` : ''}`, module: 'Advertisement', entityType: 'ad_request', entityId: id, priority: 'Normal' }); } catch {  }
  }
  return { ok: true, request: next };
}
export function markIssued(id, { cost: givenCost, dateIssued: givenDate, author } = {}) {
  const cur = getRequest(id);
  if (!cur) return { ok: false, error: 'This request was not found.' };
  if (cur.status !== 'Approved') return { ok: false, error: 'Approve this request first, then mark it issued.' };
  const cost = costOf(givenCost, cur.cost);
  if (givenDate && !isRealDay(givenDate)) refuse('Pick a real issue date.');
  const dateIssued = givenDate ? String(givenDate).replace(/-/g, '') : '';
  db().prepare('UPDATE ad_requests SET status=?, cost=?, date_issued=?, updated_at=? WHERE id=?')
    .run('Issued', cost, dateIssued || todayIndiaYmd(), now(), id);
  audit({ firm: cur.firm, action: `Issued: ${cur.item_type} for ${cur.retailer_ledger_name}`, entityId: id, author });
  return { ok: true, request: getRequest(id) };
}
export function pendingForRetailer({ firm, retailerLedgerName } = {}) {
  if (!retailerLedgerName) return [];
  const mine = isShop(firm, retailerLedgerName);
  const rows = db().prepare(
    "SELECT * FROM ad_requests WHERE status = 'Approved' AND (dispatch_status IS NULL OR dispatch_status = '')"
  ).all();
  return rows.filter((r) =>
    mine(r.retailer_ledger_name)
    && (!firm || firm === '__combined__' || r.firm === firm));
}

export function dispatchDecision(id, { packed, reason, orderNumber: givenOrder, author } = {}) {
  const orderNumber = text(givenOrder, 'The order number', 80);
  const cur = getRequest(id);
  if (!cur) return { ok: false, error: 'request not found' };
  if (cur.status !== 'Approved') return { ok: false, error: 'only an Approved advertisement can be packed with a dispatch' };
  const t = now();
  if (packed) {
    db().prepare(`UPDATE ad_requests SET status='Issued', dispatch_status='Packed', dispatch_order=?, dispatch_by=?, dispatch_at=?, date_issued=?, updated_at=? WHERE id=?`)
      .run(orderNumber || null, author || null, t, todayIndiaYmd(), t, id);
    audit({ firm: cur.firm, action: `Packed with dispatch${orderNumber ? ` ${orderNumber}` : ''}: ${cur.item_type} for ${cur.retailer_ledger_name}`, entityId: id, author });
    notifyAdParties(cur, `Advertisement packed`, `${cur.item_type} for ${cur.retailer_ledger_name} was packed with the dispatch${orderNumber ? ` (${orderNumber})` : ''}.`, 'Normal');
  } else {
    const why = text(reason, 'The reason', 500);
    if (!why) return { ok: false, error: 'a reason is required when not packing the advertisement' };
    db().prepare(`UPDATE ad_requests SET dispatch_status='Not Packed', dispatch_note=?, dispatch_order=?, dispatch_by=?, dispatch_at=?, updated_at=? WHERE id=?`)
      .run(why, orderNumber || null, author || null, t, t, id);
    audit({ firm: cur.firm, action: `NOT packed: ${cur.item_type} for ${cur.retailer_ledger_name}`, entityId: id, note: why, author });
    notifyAdParties(cur, `Advertisement NOT packed`, `${cur.item_type} for ${cur.retailer_ledger_name} was not packed: ${why}`, 'High');
  }
  return { ok: true, request: getRequest(id) };
}

function notifyAdParties(req, title, message, priority) {
  try { if (req.requested_by_user_id) Iam.notify({ userId: req.requested_by_user_id, firm: req.firm, title, message, module: 'Advertisement', entityType: 'ad_request', entityId: req.id, priority }); } catch {  }
  try { Iam.notify({ roleTarget: 'Admin', firm: req.firm, title, message, module: 'Advertisement', entityType: 'ad_request', entityId: req.id, priority }); } catch {  }
}

export function markCompleted(id, { author } = {}) {
  const cur = getRequest(id);
  if (!cur) return { ok: false, error: 'request not found' };
  if (cur.status !== 'Issued') return { ok: false, error: 'only Issued requests can be completed' };
  db().prepare('UPDATE ad_requests SET status=?, updated_at=? WHERE id=?').run('Completed', now(), id);
  audit({ firm: cur.firm, action: `Completed: ${cur.item_type} for ${cur.retailer_ledger_name}`, entityId: id, author });
  return { ok: true, request: getRequest(id) };
}

/** `keepRows` cuts the list to the shops this login may see. */
export function getOverview({ firm, keepRows = null } = {}) {
  const rows = keepRows ? keepRows(listRequests({ firm })) : listRequests({ firm });
  const cards = {
    totalRequests: rows.length,
    pending: rows.filter((r) => r.status === 'Requested').length,
    approved: rows.filter((r) => r.status === 'Approved').length,
    rejected: rows.filter((r) => r.status === 'Rejected').length,
    hold: rows.filter((r) => r.status === 'Hold').length,
    issued: rows.filter((r) => r.status === 'Issued').length,
    completed: rows.filter((r) => r.status === 'Completed').length,
    totalCost: Math.round(rows.reduce((s, r) => s + (r.cost || 0), 0)),
  };
  return { cards, rows };
}

function cityOf(firm, ledgerName) {
  const whs = resolveWarehouses(firm);
  const wh = whs.find((w) => w.name === firm) || whs[0];
  if (!wh) return '(Unknown)';
  const ledger = wh.ledgerByName.get(normName(ledgerName));
  if (!ledger) return '(Unknown)';
  const master = loadLocationMaster();
  const loc = resolveShopTown(ledger, master, loadOverridesByFirm().get(firm)?.get(normName(ledger.name)));
  return loc.city || loc.district || '(Unknown)';
}

export function getReports({ firm, keepRows = null } = {}) {
  const rows = keepRows ? keepRows(listRequests({ firm })) : listRequests({ firm });
  const ids = new Set(rows.map((r) => r.id));
  const bySalesman = new Map(), byRetailer = new Map(), byCity = new Map();
  for (const r of rows) {
    const sk = r.salesman || r.requested_by_name || '(Unassigned)';
    let s = bySalesman.get(sk); if (!s) { s = { salesman: sk, requests: 0, approved: 0, rejected: 0, cost: 0 }; bySalesman.set(sk, s); }
    s.requests++; if (r.status === 'Approved' || r.status === 'Issued' || r.status === 'Completed') s.approved++; if (r.status === 'Rejected') s.rejected++; s.cost += r.cost || 0;

    const shop = todayShop(r.firm, r.retailer_ledger_name);
    let rt = byRetailer.get(shop); if (!rt) { rt = { retailer: shop, requests: 0, cost: 0 }; byRetailer.set(shop, rt); }
    rt.requests++; rt.cost += r.cost || 0;

    const city = cityOf(r.firm, r.retailer_ledger_name);
    let c = byCity.get(city); if (!c) { c = { city, requests: 0, cost: 0 }; byCity.set(city, c); }
    c.requests++; c.cost += r.cost || 0;
  }
  return {
    all: rows,
    approved: rows.filter((r) => ['Approved', 'Issued', 'Completed'].includes(r.status)),
    rejected: rows.filter((r) => r.status === 'Rejected'),
    pending: rows.filter((r) => r.status === 'Requested'),
    salesmanWise: [...bySalesman.values()].sort((a, b) => b.requests - a.requests),
    retailerWise: [...byRetailer.values()].sort((a, b) => b.requests - a.requests),
    cityWise: [...byCity.values()].sort((a, b) => b.requests - a.requests),
    costReport: rows.filter((r) => r.cost).map((r) => ({ id: r.id, retailer: r.retailer_ledger_name, item: r.item_type, cost: r.cost, dateIssued: r.date_issued })),
    approvalLog: listAudit(200).filter((a) => /^(Approved|Rejected|Hold):/.test(a.action) && (!keepRows || ids.has(a.entity_id))),
  };
}
