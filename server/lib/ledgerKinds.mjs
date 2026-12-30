import { normName } from './util.mjs';

const RULES = [
  ['cash-in-hand', 'cash'], ['cash in hand', 'cash'],
  ['bank accounts', 'bank'],
  ['bank od a/c', 'bankOd'], ['bank occ a/c', 'bankOd'], ['bank od', 'bankOd'],
  ['secured loans', 'loan'], ['unsecured loans', 'loan'], ['loans (liability)', 'loan'],
  ['sundry debtors', 'debtor'],
  ['sundry creditors', 'creditor'],
];
const EXPENSE_GROUPS = new Set(['purchase accounts', 'direct expenses', 'indirect expenses']);
const INCOME_GROUPS = new Set(['sales accounts', 'direct incomes', 'indirect incomes']);
export const LEDGER_KINDS = ['cash', 'bank', 'bankOd', 'loan', 'debtor', 'creditor', 'expense', 'income', 'orphan', ''];
const cache = new WeakMap(); 

function kindOfChain(chain, isRevenue) {
  const names = chain.map((g) => normName(g));
  for (const [group, kind] of RULES) if (names.includes(group)) return kind;
  if (names.some((g) => INCOME_GROUPS.has(g))) return 'income';
  if (isRevenue || names.some((g) => EXPENSE_GROUPS.has(g))) return 'expense';
  return '';
}

export function ledgerKind(wh, ledger) {
  if (!wh || !ledger) return '';
  const led = typeof ledger === 'string' ? wh.ledgers?.get?.(normName(ledger)) : ledger;
  if (!led) return '';
  let byName = cache.get(wh);
  if (!byName) { byName = new Map(); cache.set(wh, byName); }
  const key = led.norm || normName(led.name);
  if (byName.has(key)) return byName.get(key);
  const direct = led.directLedgerGroup || led.group || '';
  let chain = [];
  try { chain = wh.ledgerHier?.chain ? wh.ledgerHier.chain(direct) : [direct]; } catch { chain = [direct]; }
  if (!chain.length) chain = [direct];
  let kind = kindOfChain(chain, led.isRevenue);
  const hier = wh.ledgerHier;
  if (!kind && direct && direct !== '(Ungrouped)' && typeof hier?.hasGroup === 'function' && hier.parent?.size && !hier.hasGroup(direct)) kind = 'orphan';
  byName.set(key, kind);
  return kind;
}

export const PL_KINDS = new Set(['expense', 'income']);
export const CASH_BANK_KINDS = new Set(['cash', 'bank', 'bankOd']);
export const isCashBankLedger = (wh, ledger) => CASH_BANK_KINDS.has(ledgerKind(wh, ledger));
