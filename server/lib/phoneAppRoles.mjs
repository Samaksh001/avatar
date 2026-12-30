import * as Iam from './iamDirectory.mjs';
import * as NativePhone from './nativePhoneApi.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { ownerIdFor, companyFamily } from './replacementCompany.mjs';
import { firmList } from './companyProfileCore.mjs';

export const REPLACEMENT_ROLES = ['PICKUP', 'OFFICE', 'ADMIN', 'VIEWER'];
export const SERVICE_ROLES = ['REGISTRAR', 'SERVICE_CENTRE', 'ADMIN'];

const centres = (db) => new Map(db.prepare('SELECT id, ledger_name, active FROM service_centres WHERE firm = ?').all(SERVICE_COMMON_FIRM).map((c) => [Number(c.id), c]));

/** The companies of this business, each with the id its parcels are saved under: the demo id for the two demo firms, else the firm's own key. */
function replacementFirms() {
  const demo = Object.keys(NativePhone.DEFAULT_FIRM_MAP).filter((k) => /demo2$/.test(k)).map((id) => ({ id, family: companyFamily(id) }));
  const mine = firmList().filter((f) => !f.hidden).map((f) => { const family = companyFamily(f.name); return demo.find((d) => d.family === family) || { id: f.key, family }; });
  return mine.length ? mine : demo;
}
export const replacementFamilies = () => [...new Set(replacementFirms().map((f) => f.family))];
export const askedFamilies = (phoneApps) => [...new Set((Array.isArray(phoneApps.replacementCompanies) ? phoneApps.replacementCompanies : [phoneApps.replacementCompany]).map((c) => String(c || '').trim()).filter(Boolean).map(companyFamily))];
function storedCompany(phoneApps) {
  const asked = askedFamilies(phoneApps);
  return replacementFamilies().every((f) => asked.includes(f)) ? null : (replacementFirms().find((f) => f.family === asked[0])?.id || ownerIdFor(asked[0]));
}

export function phoneAppsOf(userId, db = Iam.db(), centreMap = centres(db)) {
  const p = NativePhone.phoneProfileOf(userId, db);
  if (!p || (!p.replacement_role && !p.service_role)) return null;
  const centre = p.service_centre_id ? centreMap.get(Number(p.service_centre_id)) : null;
  return {
    replacementRole: p.replacement_role || null,
    replacementCompany: p.replacement_company ? companyFamily(p.replacement_company) : null,
    replacementCompanies: !p.replacement_role ? [] : p.replacement_company ? [companyFamily(p.replacement_company)] : replacementFamilies(),
    serviceRole: p.service_role || null,
    serviceCentreId: p.service_centre_id ?? null,
    serviceCentreName: centre?.ledger_name || null,
    serviceOnly: NativePhone.isServiceOnlyLogin(Number(userId), { db }),
  };
}

export function withPhoneApps(result) {
  const list = Array.isArray(result) ? result : result?.users || result?.rows;
  if (!Array.isArray(list)) return result;
  const db = Iam.db();
  const map = centres(db);
  const out = list.map((u) => ({ ...u, phoneApps: phoneAppsOf(u.id, db, map) }));
  if (Array.isArray(result)) return out;
  return result.users ? { ...result, users: out } : { ...result, rows: out };
}

const up = (v) => String(v ?? '').trim().toUpperCase();
export function checkPhoneApps(phoneApps, db = Iam.db()) {
  if (!phoneApps || typeof phoneApps !== 'object') return null;
  const rRole = up(phoneApps.replacementRole) || null;
  const sRole = up(phoneApps.serviceRole) || null;
  if (rRole && !REPLACEMENT_ROLES.includes(rRole)) return 'Choose a Replacement app role.';
  if (sRole && !SERVICE_ROLES.includes(sRole)) return 'Choose a Service app role.';
  if (rRole && !askedFamilies(phoneApps).length) return 'Choose which company this person handles replacements for.';
  if (rRole) {
    const known = replacementFamilies(); const asked = askedFamilies(phoneApps);
    if (asked.some((f) => !known.includes(f))) return 'Choose a company from the list.';
    if (asked.length > 1 && asked.length < known.length) return 'Tick one company, or all of them.';
  }
  if (sRole === 'SERVICE_CENTRE') { const c = centres(db).get(Number(phoneApps.serviceCentreId)); if (!c || !c.active) return 'Choose the service centre this login works for.'; }
  return null;
}

export function savePhoneApps(userId, phoneApps, author) {
  if (!phoneApps || typeof phoneApps !== 'object') return { ok: true, unchanged: true };
  const db = Iam.db();
  const bad = checkPhoneApps(phoneApps, db);
  if (bad) return { ok: false, error: bad };
  const id = Number(userId);
  const rRole = up(phoneApps.replacementRole) || null;
  const sRole = up(phoneApps.serviceRole) || null;
  const company = rRole ? storedCompany(phoneApps) : null;
  const centreId = sRole === 'SERVICE_CENTRE' ? Number(phoneApps.serviceCentreId) : null;
  const now = NativePhone.phoneProfileOf(id, db) || {};
  NativePhone.setPhoneProfile(db, id, {
    nativeRole: now.native_role ?? null,
    replacementRole: rRole,
    replacementCompany: company,
    serviceRole: sRole,
    serviceCentreId: centreId,
  });
  Iam.audit({ userName: author, module: 'User Management', action: 'Phone app roles changed', entityType: 'user', entityId: id, after: { replacementRole: rRole, replacementCompany: rRole ? company || 'every company' : null, serviceRole: sRole, serviceCentreId: centreId } });
  return { ok: true };
}

export function listCentresForLogins() {
  return { ok: true, rows: [...centres(Iam.db()).values()].filter((c) => c.active).map((c) => ({ id: Number(c.id), name: c.ledger_name })).sort((a, b) => a.name.localeCompare(b.name)) };
}
