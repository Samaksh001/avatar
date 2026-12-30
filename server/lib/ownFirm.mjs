import { normName } from './util.mjs';

export function firmCore(name) {
  return normName(String(name || '')
    .replace(/\btesting\b/ig, ' ')
    .replace(/\bfrom\s+\d{1,2}[-\s]?[a-z]{3,9}\b/ig, ' ')
    .replace(/\b\d{1,4}\b/g, ' ')
    .replace(/[^\p{L}\p{M} ]+/gu, ' '));
}

export const OWN_FIRM_CORES = ['alpha electricals', 'beta pipes'];

const nameKey = (s) => normName(String(s || '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' '));
const initials = (core) => { const w = core.split(' ').filter(Boolean); return w.length >= 3 ? w.map((x) => x[0]).join('') : ''; };

export function makeOwnFirmTest(companyNames = [], extraParties = []) {
  const cores = new Set(OWN_FIRM_CORES);
  for (const n of companyNames) { const c = firmCore(n); if (c.length >= 6) cores.add(c); }
  const aliases = new Set([...cores].map(initials).filter(Boolean));
  const extra = new Set((extraParties || []).map(nameKey).filter(Boolean));
  const seen = new Map();
  return (party) => {
    let v = seen.get(party);
    if (v === undefined) {
      const raw = String(party || ''), p = nameKey(raw.replace(/\s*\([^()]*\)+\s*$/, ''));
      const c = firmCore(p); 
      v = !!p && (cores.has(c) || aliases.has(c) || extra.has(p) || extra.has(nameKey(raw)));
      seen.set(party, v);
    }
    return v;
  };
}

export const isOwnFirmName = makeOwnFirmTest();
