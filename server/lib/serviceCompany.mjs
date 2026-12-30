// The service book is one book for all companies. This keeps each complaint, replacement and parcel with its own company:
// a login that opens only some companies never lists, opens or changes a record of another one.
import { openMetaDb } from './metaDbRuntime.mjs';
import { companyFamily, companyOwners } from './replacementCompany.mjs';
import { normalPath } from './readAccess.mjs';

export const OTHER_COMPANY = Object.freeze({ status: 403, error: 'This one belongs to a company your login does not open.' });

/** The businesses a login may open, or null when it opens every one of them. */
export function openFamilies(companies, opens) {
  const all = new Set(), mine = new Set();
  for (const c of companies || []) {
    const family = companyFamily(c.name || c.key);
    all.add(family);
    if (opens(c.name) || opens(c.key)) mine.add(family);
  }
  return mine.size === all.size ? null : mine;
}

/** kind: complaint, case or bundle. A complaint with no company on it is shared; a replacement with none is only for logins that open all. */
function familyReader(db) {
  let own = null, complaint = null;
  return (kind, id) => {
    if (kind === 'complaint') {
      complaint ??= db.prepare('SELECT company FROM service_complaints WHERE id = ?');
      return companyFamily(complaint.get(Number(id))?.company || '') || null;
    }
    own ??= companyOwners(db);
    return companyFamily(kind === 'case' ? own.caseOf(id) : own.bundle(id));
  };
}
const isOpen = (families, family) => family === null || families.has(family);

/** Rows of open companies only. idOf says which record a row belongs to. */
export function keepOpen(rows, families, kind, idOf = (r) => r.id, db = openMetaDb()) {
  if (!families || !Array.isArray(rows)) return rows;
  const read = familyReader(db);
  return rows.filter((r) => idOf(r) == null || isOpen(families, read(kind, idOf(r))));
}

const PATHS = {
  complaints: ['complaint'], replacements: ['case'], 'replacement-bundles': ['bundle'],
  attachments: ['complaint', 'SELECT complaint_id id FROM service_attachments WHERE id = ?'],
  'replacement-attachments': ['case', 'SELECT replacement_id id FROM replacement_attachments WHERE id = ?'],
  'service-visits': ['complaint', 'SELECT complaint_id id FROM service_visit_records WHERE id = ?'],
  'spare-requests': ['complaint', 'SELECT complaint_id id FROM service_spare_requests WHERE id = ?'],
  'spare-reservations': ['complaint', 'SELECT complaint_id id FROM service_spare_reservations WHERE id = ?'],
};
/** Every record a request names, in its path or its fields: [[kind, id]]. */
export function recordsAsked({ path: asked, body = {}, query = {} }, db = openMetaDb()) {
  const [, list, no] = normalPath(asked).split('/');
  const out = [];
  const add = (kind, id) => { if (id != null && id !== '' && Number.isFinite(Number(id))) out.push([kind, Number(id)]); };
  const rule = Object.prototype.hasOwnProperty.call(PATHS, list) ? PATHS[list] : null;
  if (rule && no && Number.isFinite(Number(no))) add(rule[0], rule[1] ? db.prepare(rule[1]).get(Number(no))?.id : no);
  if (list === 'documents' && no === 'generate') add(String(body?.kind || '').startsWith('replacement') ? 'case' : 'complaint', body?.entityId);
  else if (list === 'documents' && Number.isFinite(Number(no))) {
    const doc = db.prepare('SELECT entity_type, entity_id FROM customer_operation_documents WHERE id = ?').get(Number(no));
    if (doc) add(/replacement/.test(doc.entity_type) ? 'case' : 'complaint', doc.entity_id);
  }
  for (const from of [body, query]) for (const [key, kind] of [['complaintId', 'complaint'], ['replacementId', 'case'], ['bundleId', 'bundle']]) add(kind, from?.[key]);
  return out;
}

/** 403 when a request names a record of a company this login does not open. */
export function companyRefusal(ask, families, db = openMetaDb()) {
  if (!families) return null;
  const read = familyReader(db);
  let records;
  try { records = recordsAsked(ask, db); } catch (e) { if (/no such table/i.test(String(e?.message))) return null; throw e; }
  // A number that is in no table is answered by the page itself ("not found").
  const exists = (kind, id) => !!db.prepare(`SELECT 1 FROM ${{ complaint: 'service_complaints', case: 'replacement_cases', bundle: 'replacement_bundles' }[kind]} WHERE id = ?`).get(id);
  return records.some(([kind, id]) => exists(kind, id) && !isOpen(families, read(kind, id))) ? OTHER_COMPANY : null;
}

