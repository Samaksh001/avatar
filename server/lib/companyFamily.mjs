import { firmShort, withoutBookYear } from './companyProfileCore.mjs';
import { SERVICE_COMMON_FIRM, codeFirm } from './serviceFirm.mjs';


export function companyFamily(name) {
  return withoutBookYear(codeFirm(String(name || '')).toLowerCase()
    .replace(/\btesting\b/g, ' ')
    .replace(/\s+from\s+(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s'-]*\d).*$/, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

export const isTestingCompany = (name) => /\btesting\b/i.test(String(name || ''));

export function companyTag(name) {
  const f = String(name || '').trim();
  if (!f || f === '__combined__') return '';
  return isTestingCompany(f) ? `${firmShort(f)} Testing` : firmShort(f);
}

export function homeCompanies(rows) {
  const votes = new Map();
  for (const r of rows || []) {
    const tag = companyTag(r?.firm);
    if (!tag || r.user_id == null) continue;
    const mine = votes.get(Number(r.user_id)) || new Map();
    mine.set(tag, (mine.get(tag) || 0) + 1);
    votes.set(Number(r.user_id), mine);
  }
  const best = (m) => [...m].sort((a, b) => (isTestingCompany(a[0]) - isTestingCompany(b[0])) || b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  return new Map([...votes].map(([id, m]) => [id, best(m)]));
}

export function sameBusiness(a, b) {
  if (!a || !b || a === SERVICE_COMMON_FIRM || b === SERVICE_COMMON_FIRM || isTestingCompany(a) || isTestingCompany(b)) return false;
  const fa = companyFamily(a);
  return !!fa && fa === companyFamily(b);
}

function dayBefore(ymd) {
  const s = String(ymd || '');
  if (s.length < 8) return '';
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8) - 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}
export function bookWindows(rows) {
  const out = new Map();
  const byFamily = new Map();
  for (const r of rows || []) {
    if (!r?.name) continue;
    const first = String(r.first || '').replace(/-/g, '').slice(0, 8);
    out.set(r.name, { from: '', to: '', family: companyFamily(r.name), newest: r.name, older: [] });
    if (isTestingCompany(r.name) || first.length < 8) continue;
    const f = companyFamily(r.name);
    if (!byFamily.has(f)) byFamily.set(f, []);
    byFamily.get(f).push({ name: r.name, first });
  }
  for (const members of byFamily.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => a.first.localeCompare(b.first) || a.name.localeCompare(b.name));
    const newest = members[members.length - 1].name;
    members.forEach((m, i) => {
      const next = members.slice(i + 1).find((x) => x.first > m.first);
      Object.assign(out.get(m.name), {
        from: i === 0 ? '' : m.first,
        to: next ? dayBefore(next.first) : '',
        newest,
        older: members.slice(0, i).map((x) => x.name),
      });
    });
  }
  return out;
}

export function successionOf(rows) {
  const out = new Map();
  const byFamily = new Map();
  for (const r of rows || []) {
    out.set(r.name, { name: r.name, family: companyFamily(r.name), retired: false, successor: null });
    if (isTestingCompany(r.name) || !r.first) continue;
    const f = companyFamily(r.name);
    if (!byFamily.has(f)) byFamily.set(f, []);
    byFamily.get(f).push(r);
  }
  for (const members of byFamily.values()) {
    if (members.length < 2) continue;
    const current = members.reduce((best, r) => (String(r.first) > String(best.first) || (String(r.first) === String(best.first) && String(r.last) > String(best.last)) ? r : best));
    for (const r of members) if (r !== current) Object.assign(out.get(r.name), { retired: true, successor: current.name });
  }
  return out;
}
