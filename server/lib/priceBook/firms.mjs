import * as Store from './store.mjs';
import { resolveWarehouses, listCompanies } from '../warehouseRuntime.mjs';
import { makeOwnFirmTest } from '../ownFirm.mjs';
import { firmChoice, firmList, firmTag, withoutBookYear } from '../companyProfileCore.mjs';

/** A firm's lasting key in lower case, so "Quasar Traders 1" and "Quasar Traders 2" stay two companies here too. */
export const firmCore = (name) => firmTag(name).toLowerCase();
/** The company's own name, as in Tally, without the year of its books. */
let firms = { at: 0, rows: [] }; // asked once per bill line, so the list is kept for a moment
export const firmLabel = (core) => {
  if (Date.now() - firms.at > 2000 || !firms.rows.length) firms = { at: Date.now(), rows: firmList() };
  const f = firms.rows.find((x) => x.key.toLowerCase() === core);
  if (f) return withoutBookYear(f.name.replace(/\btesting\b/ig, ' ').replace(/\s+from\s+(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s'-]*\d).*$/i, '')).replace(/\s+/g, ' ').trim() || f.name;
  return core.replace(/(^|\s)(\p{L})/gu, (m, gap, c) => gap + c.toUpperCase());
};

export function allWarehouses() {
  try { return resolveWarehouses('__combined__'); } catch { return []; }
}

/** A page sends a firm key; the price book compares lower-case names. 'all' means every firm. An unknown firm is refused. */
export function priceFirm(asked) {
  const names = allWarehouses().map((w) => w.name);
  const core = String(asked ?? '').trim().toLowerCase();
  if (core && names.some((n) => firmCore(n) === core)) return core;
  const key = firmChoice(asked);
  if (!key) return 'all';
  return firmCore(names.find((n) => firmTag(n) === key) || asked);
}

let made = null;
export function interCompanyTest() {
  const now = Date.now();
  if (made && now - made.at < 5000) return made.test;
  const names = allWarehouses().map((w) => w.name);
  const listed = [];
  try { for (const c of listCompanies().companies || []) listed.push(c.name); } catch {  }
  let extra = [];
  try { extra = Store.getSetting('interCompanyParties', []) || []; } catch { extra = []; }
  const key = JSON.stringify([names, listed, extra]);
  if (made?.key !== key) made = { key, at: now, test: makeOwnFirmTest([...names, ...listed], extra) };
  else made.at = now;
  return made.test;
}
