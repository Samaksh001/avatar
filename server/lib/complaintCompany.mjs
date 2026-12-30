import { companyFamily } from './companyFamily.mjs';
import { normName } from './util.mjs';
import { isShop } from './warehouseRuntime.mjs';

export function tagCompany(rows, books) {
  if (!Array.isArray(rows)) return rows;
  return rows.map((r) => {
    const shop = normName(r.retailer_ledger_name || r.customer_name || '');
    const having = new Set();
    for (const wh of shop ? books || [] : []) {
      const l = wh?.ledgers?.get?.(shop);
      if (l && l.isCustomer !== false) having.add(companyFamily(wh.name));
    }
    return { ...r, company_family: having.size === 1 ? [...having][0] : companyFamily(r.company || '') };
  });
}

export function companyNameOf(row, books) {
  const shop = normName(row?.retailer_ledger_name || row?.customer_name || '');
  const having = new Set();
  for (const wh of shop ? books || [] : []) {
    const l = wh?.ledgers?.get?.(shop);
    if (l && l.isCustomer !== false && wh.name) having.add(wh.name);
  }
  return having.size === 1 ? [...having][0] : String(row?.company || '');
}

export function ofShop(rows, { firm, ledger } = {}, books = null) {
  const mine = normName(ledger || ''), family = companyFamily(firm);
  if (!mine || !family || !Array.isArray(rows)) return [];
  const same = isShop(firm, ledger);
  const named = rows.filter((r) => same(r.retailer_ledger_name || r.customer_name || ''));
  return tagCompany(named, books).filter((r) => r.company_family === family);
}
