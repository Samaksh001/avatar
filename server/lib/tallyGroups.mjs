import { normName } from './util.mjs';

export const PRIMARY_ORDER = [
  'Capital Account', 'Loans (Liability)', 'Current Liabilities', 'Fixed Assets', 'Investments',
  'Current Assets', 'Branch / Divisions', 'Misc. Expenses (ASSET)', 'Suspense A/c',
  'Sales Accounts', 'Purchase Accounts', 'Direct Incomes', 'Direct Expenses', 'Indirect Incomes', 'Indirect Expenses',
];
const PRIMARY = new Map(PRIMARY_ORDER.map((name) => [normName(name), name]));

const RESERVED_PARENT = new Map(Object.entries({
  'bank accounts': 'Current Assets', 'cash-in-hand': 'Current Assets', 'cash in hand': 'Current Assets',
  'deposits (asset)': 'Current Assets', 'loans & advances (asset)': 'Current Assets',
  'stock-in-hand': 'Current Assets', 'stock in hand': 'Current Assets', 'sundry debtors': 'Current Assets',
  'duties & taxes': 'Current Liabilities', 'provisions': 'Current Liabilities', 'sundry creditors': 'Current Liabilities',
  'bank od a/c': 'Loans (Liability)', 'bank occ a/c': 'Loans (Liability)', 'secured loans': 'Loans (Liability)', 'unsecured loans': 'Loans (Liability)',
  'reserves & surplus': 'Capital Account', 'retained earnings': 'Capital Account',
}));

export const PL_PRIMARIES = ['Sales Accounts', 'Direct Incomes', 'Purchase Accounts', 'Direct Expenses', 'Indirect Incomes', 'Indirect Expenses'];
const PL_SET = new Set(PL_PRIMARIES.map(normName));
export const isRevenuePrimary = (name) => PL_SET.has(normName(name));
export const isPrimaryGroup = (name) => PRIMARY.has(normName(name));

export function makeTopGroupOf(rows = []) {
  const parent = new Map();
  const display = new Map();
  for (const r of rows) {
    const key = normName(r?.name);
    if (!key || parent.has(key)) continue;
    parent.set(key, normName(r.parent));
    display.set(key, String(r.name).trim());
  }
  const cache = new Map();
  return function topOf(groupName) {
    const start = normName(groupName);
    if (!start || start === 'primary') return '';
    if (cache.has(start)) return cache.get(start);
    let key = start;
    let top = '';
    let known = String(groupName).trim();
    const seen = new Set();
    while (key && !seen.has(key)) {
      seen.add(key);
      if (PRIMARY.has(key)) { top = PRIMARY.get(key); break; }
      if (RESERVED_PARENT.has(key)) { top = RESERVED_PARENT.get(key); break; }
      if (display.has(key)) known = display.get(key);
      const up = parent.get(key);
      if (!up || up === 'primary' || seen.has(up)) { top = known; break; }
      key = up;
    }
    if (!top) top = known;
    cache.set(start, top);
    return top;
  };
}
