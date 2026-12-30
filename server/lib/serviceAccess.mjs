import { openMetaDb } from './metaDbRuntime.mjs';
import { listCompanies, getWarehouse } from './warehouseRuntime.mjs';
import { isRetired } from './companySuccession.mjs';
import { isTestingCompany } from './companyFamily.mjs';
import * as Perm from './permissions.mjs';
import * as Assignment from './retailerAssignment.mjs';
import { NOT_OPEN, FIELD_ROLES, normalPath } from './readAccess.mjs';
import { normName } from './util.mjs';

export const SERVICE_PAGES = ['/customer-operations', '/service-centres', '/replacement-management'];
export const SERVICE_PAGE_ROLES = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'];
export const NOT_YOUR_CASE = { status: 403, error: 'This one is not from one of your shops.' };

export function servicePageOpen(role, access = {}) {
  if (role === 'Admin') return true;
  return SERVICE_PAGES.some((p) => (typeof access?.[p] === 'boolean' ? access[p] : SERVICE_PAGE_ROLES.includes(role)));
}

export function readRefusal({ user, method, path: asked, access }) {
  const path = normalPath(asked);
  const reads = ['GET', 'HEAD'].includes(String(method || 'GET').toUpperCase()) || path === '/documents/generate';
  if (!user || !reads || /^\/voice-calls(\/|$)/.test(path)) return null;
  return servicePageOpen(user.role, access) ? null : NOT_OPEN;
}

const scopeIds = (user) => (user && FIELD_ROLES.has(user.role) ? Perm.visibleSalesmanUserIds(user) : null);
export const isCutToShops = (user) => scopeIds(user) !== null;

export function booksFor(user, pageFirm = '') {
  const open = (listCompanies().companies || []).filter((c) => Perm.canViewFirm(user, c.name) && !isRetired(c.name));
  const real = open.filter((c) => !isTestingCompany(c.name));
  const picked = isTestingCompany(pageFirm) || !real.length ? open : real;
  return picked.map((c) => getWarehouse(c.key)); 
}

export function allBooks(pageFirm = '') {
  try { return booksFor({ role: 'Admin' }, pageFirm); } catch (e) { if (e?.code === 'BOOKS_LOADING') return null; throw e; }
}

const namesOn = (r) => [r?.retailer_ledger_name, r?.party_name, r?.retailer_ledger_name ? '' : r?.customer_name].filter(Boolean);

function ownShops(names, ids, books) {
  const shops = [];
  for (const key of new Set(names.map((n) => normName(n)))) {
    for (const wh of books) {
      const l = wh?.ledgers?.get?.(key);
      if (l && l.isCustomer !== false) shops.push({ key, firm: wh.name, ledgerName: l.name, salesman: l.salesmen || '', directLedgerGroup: l.directLedgerGroup || '' });
    }
  }
  return new Set(Assignment.filterRowsBySalesmanScope(shops, ids).map((s) => s.key));
}

export function keepOwn(user, rows, { pageFirm = '', books = null } = {}) {
  const ids = scopeIds(user);
  if (ids === null || !Array.isArray(rows) || !rows.length) return rows;
  const mine = ownShops(rows.flatMap(namesOn), ids, books || booksFor(user, pageFirm));
  return rows.filter((r) => namesOn(r).some((n) => mine.has(normName(n))) || wroteIt(r, ids));
}
/** A walk-in customer has no shop, so the complaint belongs to the salesman who wrote it. */
const wroteIt = (r, ids) => !r?.retailer_ledger_name && Number(r?.created_by_id) > 0 && ids.map(Number).includes(Number(r.created_by_id));

export function keepWhereOwn(user, rows, field, parents, opts) {
  if (!isCutToShops(user) || !Array.isArray(rows)) return rows;
  const mine = new Set(keepOwn(user, parents, opts).map((p) => Number(p.id)));
  return rows.filter((r) => r?.[field] != null && mine.has(Number(r[field])));
}

const CASE_SQL = {
  complaint: 'SELECT retailer_ledger_name, customer_name, created_by_id FROM service_complaints WHERE id = ?',
  complaintFile: 'SELECT c.retailer_ledger_name, c.customer_name, c.created_by_id FROM service_attachments a JOIN service_complaints c ON c.id = a.complaint_id WHERE a.id = ?',
  case: 'SELECT retailer_ledger_name, customer_name FROM replacement_cases WHERE id = ?',
  caseFile: 'SELECT r.retailer_ledger_name, r.customer_name FROM replacement_attachments a JOIN replacement_cases r ON r.id = a.replacement_id WHERE a.id = ?',
  bundle: 'SELECT r.retailer_ledger_name, b.party_name, r.customer_name FROM replacement_bundles b LEFT JOIN replacement_cases r ON r.id = b.replacement_id WHERE b.id = ?',
  spareRequest: 'SELECT c.retailer_ledger_name, c.customer_name, c.created_by_id FROM service_spare_requests s JOIN service_complaints c ON c.id = s.complaint_id WHERE s.id = ?',
  document: 'SELECT entity_type, entity_id FROM customer_operation_documents WHERE id = ?',
};
const CASE_PATHS = { complaints: 'complaint', attachments: 'complaintFile', replacements: 'case', 'replacement-attachments': 'caseFile', 'replacement-bundles': 'bundle', documents: 'document', 'spare-requests': 'spareRequest' };

export function caseAsked({ user, method, path: asked, body = {} }) {
  if (!isCutToShops(user)) return null;
  const path = normalPath(asked);
  if (String(method).toUpperCase() === 'POST' && /^\/replacements\/[^/]+\/attachments$/.test(path)) return null;
  if (path === '/documents/generate') return { kind: String(body?.kind || '').startsWith('replacement') ? 'case' : 'complaint', id: Number(body?.entityId) };
  const [, list, no] = path.split('/');
  const kind = Object.prototype.hasOwnProperty.call(CASE_PATHS, list) ? CASE_PATHS[list] : null;
  return kind && no && Number.isFinite(Number(no)) ? { kind, id: Number(no) } : null;
}

export function caseRefusal(user, asked, { pageFirm = '', books = null, db = openMetaDb() } = {}) {
  if (!asked) return null;
  let row = null;
  try { row = db.prepare(CASE_SQL[asked.kind]).get(asked.id) || null; } catch { row = null; }
  if (asked.kind === 'document') return row ? caseRefusal(user, { kind: /replacement/.test(row.entity_type) ? 'case' : 'complaint', id: Number(row.entity_id) }, { pageFirm, books, db }) : NOT_YOUR_CASE;
  return row && keepOwn(user, [row], { pageFirm, books }).length ? null : NOT_YOUR_CASE;
}
