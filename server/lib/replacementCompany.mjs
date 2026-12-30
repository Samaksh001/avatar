import { openMetaDb } from './metaDbRuntime.mjs';
import { replacementOwnerLookups, ensureBundleOwnerSchema } from '../../cloud/native/src/mobileSyncAdapter.mjs';
import { DEFAULT_FIRM_MAP } from './nativePhoneApi.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { companyFamily as familyOfName } from './companyFamily.mjs';
import { firmTag } from './companyProfile.mjs';

export function companyFamily(name) {
  const raw = String(name || '').trim();
  const office = Object.prototype.hasOwnProperty.call(DEFAULT_FIRM_MAP, raw) ? DEFAULT_FIRM_MAP[raw] : raw;
  return familyOfName(office);
}

export function pageFamily(firm) {
  const f = String(firm || '').trim();
  return !f || f === '__combined__' ? null : companyFamily(f);
}

export function ownerIdFor(firm) {
  const family = companyFamily(firm);
  const key = Object.keys(DEFAULT_FIRM_MAP).find((k) => /demo2$/.test(k) && companyFamily(k) === family);
  return key || firmTag(firm);
}

function lookups(db) {
  ensureBundleOwnerSchema(db);
  return replacementOwnerLookups(db, SERVICE_COMMON_FIRM);
}

/** Who owns each case and parcel: { bundle(id), caseOf(id) }. */
export const companyOwners = (db = openMetaDb()) => lookups(db);

export function keepCompany(rows, firm, kind, db = openMetaDb()) {
  if (!Array.isArray(rows)) return rows;
  const family = pageFamily(firm);
  const own = lookups(db);
  const of = kind === 'case' ? (r) => own.caseOf(r.id) : kind === 'followUp' ? (r) => own.bundle(r.bundle_id) : (r) => own.bundle(r.id);
  const tagged = rows.map((r) => ({ ...r, company_family: companyFamily(of(r)) }));
  return family ? tagged.filter((r) => r.company_family === family) : tagged;
}

export function companyOfCase(caseId, db = openMetaDb()) {
  return lookups(db).caseOf(caseId);
}

export function setCaseCompany(caseId, firm, db = openMetaDb()) {
  ensureBundleOwnerSchema(db);
  const owner = ownerIdFor(firm);
  const t = new Date().toISOString();
  db.prepare('INSERT OR REPLACE INTO _replacement_case_owners (case_id, company_id, set_at) VALUES (?, ?, ?)').run(Number(caseId), owner, t);
  for (const b of db.prepare('SELECT id FROM replacement_bundles WHERE replacement_id = ?').all(Number(caseId))) {
    db.prepare('INSERT OR REPLACE INTO _replacement_bundle_owners (bundle_id, company_id, set_at) VALUES (?, ?, ?)').run(Number(b.id), owner, t);
  }
  return owner;
}
/** For parcel codes, which are unique inside one company: is this parcel in another company than `firm`? */
export function notInCompany(firm, db = openMetaDb()) {
  const family = pageFamily(firm);
  if (!family) return () => false;
  const own = lookups(db);
  return (bundleId) => companyFamily(own.bundle(bundleId)) !== family;
}
/** A code of this case's parcels that the other company already uses, or null. */
export function codeUsedIn(caseId, firm, db = openMetaDb()) {
  const outside = notInCompany(firm, db);
  return db.prepare('SELECT o.id, m.code FROM replacement_bundles m JOIN replacement_bundles o ON lower(o.code)=lower(m.code) AND o.replacement_id<>m.replacement_id WHERE m.replacement_id=?')
    .all(Number(caseId)).find((r) => !outside(r.id))?.code || null;
}
export function setBundleCompany(bundleId, firm, db = openMetaDb()) {
  ensureBundleOwnerSchema(db);
  db.prepare('INSERT OR REPLACE INTO _replacement_bundle_owners (bundle_id, company_id, set_at) VALUES (?, ?, ?)').run(Number(bundleId), ownerIdFor(firm), new Date().toISOString());
}
