import Database from 'better-sqlite3';
import { listCompanies } from './warehouseRuntime.mjs';
import { successionOf, isTestingCompany } from './companyFamily.mjs';

const TTL_MS = 10 * 60 * 1000;
let cached = { at: 0, map: new Map() };

function datesOf(dbPath) {
  if (!dbPath) return { first: '', last: '' };
  let db;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const r = db.prepare('SELECT min(voucher_date) first, max(voucher_date) last FROM vouchers').get() || {};
    return { first: String(r.first || ''), last: String(r.last || '') };
  } catch { return { first: '', last: '' }; }
  finally { try { db?.close(); } catch {  } }
}

export function succession({ now = Date.now() } = {}) {
  if (now - cached.at < TTL_MS && cached.map.size) return cached.map;
  let companies = [];
  try { companies = listCompanies().companies || []; } catch { companies = []; }
  const rows = companies.map((c) => ({ name: c.name, key: c.key, ...(String(c.dbPath || '').startsWith('durable-object') ? { first: '', last: '' } : datesOf(c.dbPath)) }));
  const map = successionOf(rows);
  for (const r of rows) Object.assign(map.get(r.name), { key: r.key, first: r.first, last: r.last });
  cached = { at: now, map };
  return map;
}

export function forgetSuccession() { cached = { at: 0, map: new Map() }; }

export function retiredPairs() {
  return [...succession().values()].filter((e) => e.retired && e.successor).map((e) => ({ from: e.name, to: e.successor }));
}

const entryOf = (name) => { const map = succession(); return map.get(name) || [...map.values()].find((e) => e.key === name) || null; };
export const isRetired = (name) => !!entryOf(name)?.retired;
export const successorOf = (name) => entryOf(name)?.successor || null;

export function combinedCompanyNames() {
  const all = [...succession().values()];
  const real = all.filter((e) => !e.retired && !isTestingCompany(e.name));
  return (real.length ? real : all).map((e) => e.name);
}

export function carryAccessToSuccessors({ listUsers, updateUser, author = 'New company (automatic)', once = null }) {
  const map = succession();
  const successor = new Map([...map.values()].filter((e) => e.retired && e.successor).map((e) => [e.name, e.successor]));
  if (!successor.size) return [];
  const changed = [];
  for (const u of listUsers() || []) {
    const firms = (u.firmAccess || []).filter((f) => f && f !== '__combined__');
    const pairs = firms.map((f) => [f, successor.get(f)]).filter(([, s]) => s);
    for (const [f, s] of pairs) if (firms.includes(s)) once?.mark(u.id, f, s);
    const due = pairs.filter(([f, s]) => !firms.includes(s) && !once?.was(u.id, f, s));
    const add = [...new Set(due.map(([, s]) => s))];
    if (!add.length) continue;
    const r = updateUser(u.id, { firmAccess: [...add, ...firms], author });
    if (r?.ok) { changed.push({ id: u.id, username: u.username, added: add }); for (const [f, s] of due) once?.mark(u.id, f, s); }
  }
  return changed;
}
