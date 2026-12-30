import { firmTag } from '../companyProfileCore.mjs';
import { discoverCompanies, getDb } from '../db.mjs';
import { loadSettings } from '../../config.mjs';
import { combinedCompanyNames } from '../companySuccession.mjs';
import { companyFamily } from '../companyFamily.mjs';
import { cleanStaffName, kindForGroup, isPersonLedger, typicalMonthly, assignTourLedgers, mainTourLedger } from './engine.mjs';

const lastMonths = (today, n) => {
  let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const out = [];
  for (let i = 0; i < n; i++) { m--; if (m === 0) { m = 12; y--; } out.push(`${y}${String(m).padStart(2, '0')}`); }
  return out;
};

export function staffFromBook(db, company, today) {
  const months = lastMonths(today, 3);
  const from = `${months[months.length - 1]}01`;
  const ledgers = db.prepare(`SELECT ledger_name, parent_group FROM ledgers
    WHERE is_deleted = 0 AND (parent_group LIKE '%Staff Salary%' OR ledger_name LIKE '%tour exp%' OR parent_group LIKE '%tour exp%')`).all();
  const salary = ledgers.filter((l) => /staff salary/i.test(l.parent_group || '') && !/tour/i.test(l.ledger_name) && isPersonLedger(l.ledger_name));
  const tourRows = ledgers.filter((l) => /tour/i.test(l.ledger_name) && !/^tour expenses?$/i.test(l.ledger_name.trim()));
  const tour = tourRows.map((l) => l.ledger_name);
  const names = [...new Set([...salary.map((l) => l.ledger_name), ...tour])];
  const paid = new Map(); 
  if (names.length) {
    const rows = db.prepare(`SELECT e.ledger_name AS l, substr(v.voucher_date, 1, 6) AS m, SUM(-CAST(e.amount AS REAL)) AS a
      FROM voucher_ledger_entries e JOIN vouchers v ON v.external_key = e.voucher_external_key
      WHERE e.ledger_name IN (${names.map(() => '?').join(',')}) AND v.voucher_date >= ? AND v.is_deleted = 0
        AND coalesce(v.is_cancelled, 'No') != 'Yes' AND coalesce(v.is_optional, 'No') != 'Yes'
      GROUP BY 1, 2`).all(...names, from);
    for (const r of rows) {
      const byM = paid.get(r.l) || {};
      byM[r.m] = Math.round(r.a || 0);
      paid.set(r.l, byM);
    }
  }
  const monthsOf = (ledger) => months.map((m) => (paid.get(ledger) || {})[m] || 0);
  const people = salary.map((l) => ({ key: l.ledger_name, name: cleanStaffName(l.ledger_name) || l.ledger_name, kind: kindForGroup(l.parent_group), group: l.parent_group }));
  const tourOf = assignTourLedgers(people, tourRows.map((l) => ({ ledger: l.ledger_name, group: l.parent_group })));
  return people.map((p) => {
    const tourLedgers = tourOf.get(p.key) || [];
    const salaryMonths = monthsOf(p.key);
    const tourMonths = months.map((_, i) => tourLedgers.reduce((n, t) => n + monthsOf(t)[i], 0));
    return {
      name: p.name,
      kind: p.kind,
      company,
      salaryLedger: p.key,
      tallyGroup: p.group,
      tourLedger: tourLedgers.find((t) => tourRows.some((r) => r.ledger_name === t && String(r.parent_group || '').toLowerCase() === t.toLowerCase())) || mainTourLedger(tourLedgers),
      tourLedgers,
      months: months.map((m) => `${m.slice(0, 4)}-${m.slice(4)}`),
      salaryPaid: salaryMonths,
      tourPaid: tourMonths,
      monthlySalary: typicalMonthly(salaryMonths),
      tourMonthly: averagePaid(tourMonths),
      paidRecently: salaryMonths.some((n) => n > 0),
    };
  }).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

export const averagePaid = (xs) => { const p = xs.filter((n) => n > 0); return p.length ? Math.round(p.reduce((a, b) => a + b, 0) / p.length / 100) * 100 : 0; };

export function currentBooks(companies, { current = null, newestOf = null } = {}) {
  const real = companies.filter((c) => !/\btesting\b/i.test(c.name) && !/\btesting\b/i.test(c.key));
  let cur = current;
  if (!cur) { try { cur = combinedCompanyNames(); } catch { cur = null; } }
  const set = new Set((cur || []).map((n) => String(n).toLowerCase()));
  const listed = real.filter((c) => set.has(String(c.name).toLowerCase()) || set.has(String(c.key).toLowerCase()));
  const pool = listed.length ? listed : real;
  const newest = newestOf || ((c) => { try { return String(getDb(c.dbPath).prepare('SELECT max(voucher_date) AS d FROM vouchers WHERE is_deleted = 0').get()?.d || ''); } catch { return ''; } });
  const best = new Map();
  for (const c of pool) {
    const fam = companyFamily(c.name);
    const d = newest(c);
    const have = best.get(fam);
    if (!have || d > have.d) best.set(fam, { c, d });
  }
  return [...best.values()].map((x) => x.c);
}

let cache = null; 
export function tallyStaff(today, { fresh = false } = {}) {
  if (!fresh && cache && cache.today === today && Date.now() - cache.at < 60 * 60 * 1000) return cache.rows;
  const { companies } = discoverCompanies(loadSettings().dataPath);
  const rows = [];
  const books = [];
  for (const c of currentBooks(companies || [])) {
    try {
      rows.push(...staffFromBook(getDb(c.dbPath), companyShort(c.name), today));
      books.push(c.name);
    } catch (e) { console.warn('[attendance] could not read staff from', c.name, e?.message || e); }
  }
  cache = { at: Date.now(), today, rows: { books, people: rows } };
  return cache.rows;
}

export const companyShort = (name) => firmTag(name);
