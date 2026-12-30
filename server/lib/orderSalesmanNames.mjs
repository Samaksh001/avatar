import * as Iam from './iamDirectory.mjs';
import { normName } from './util.mjs';

const MONTHS = 'jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december';
const DAYS = 'mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday';
const FILLER = new RegExp(`^(${MONTHS}|${DAYS}|ji|sir|bhai|bhaiya|local|route|old|new|hills?|\\d+)$`, 'i');
export const NO_SALESMAN_LABEL = 'No salesman';
const NOBODY = /^\(?\s*(no salesman|unassigned|ungrouped|none|-)\s*\)?$/i;

export function salesmanBaseName(name) {
  const words = String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  return words.filter((w) => w.length > 1 && !FILLER.test(w)).join(' ');
}

export function withSalesmanLabels(rows) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  let byName, names, byBase;
  try {
    byName = Iam.salesmanProfileIndex();
    const users = Iam.listUsers() || [];
    names = new Map(users.map((u) => [Number(u.id), u.name]));
    byBase = new Map();
    const add = (key, uid) => { const b = salesmanBaseName(key); if (!b) return; const s = byBase.get(b) || new Set(); s.add(Number(uid)); byBase.set(b, s); };
    for (const [key, uid] of byName) add(key, uid);
    const linked = new Set([...byName.values()].map(Number));
    for (const u of users) if (linked.has(Number(u.id))) add(u.name, u.id);
  } catch { return rows; }
  for (const r of rows) {
    if (!r) continue;
    if (!r.salesman || NOBODY.test(String(r.salesman).trim())) { r.salesmanLabel = NO_SALESMAN_LABEL; continue; }
    let uid = byName.get(normName(r.salesman)) || null;
    if (!uid) { const s = byBase.get(salesmanBaseName(r.salesman)); if (s && s.size === 1) uid = [...s][0]; }
    const label = uid ? names.get(Number(uid)) : null;
    if (label) r.salesmanLabel = label;
  }
  return rows;
}
