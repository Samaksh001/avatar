import { normName } from './util.mjs';

const asked = (filters) => (filters || []).filter((f) => f && f.field && Array.isArray(f.values) && f.values.length);

export function unsupportedFilters(filters, allowed) {
  const ok = new Set(allowed || []);
  return [...new Set(asked(filters).map((f) => f.field).filter((field) => !ok.has(field)))];
}

const LABEL = { salesmen: 'salesman', ledgerGroupAny: 'salesman group', rootStockGroup: 'brand', ledger: 'shop' };
export function filterRefusal(page, fields) {
  const what = fields.map((f) => LABEL[f] || f).join(', ');
  return `${page} shows the whole firm and cannot be narrowed by ${what}. Open Reports or Salesman Distribution for one salesman.`;
}

export function salesmanRows(filters) {
  const f = asked(filters).find((x) => x.field === 'salesmen');
  if (!f) return null;
  const want = new Set(f.values.map(normName));
  return (rows) => rows.filter((r) => want.has(normName(r.salesman)));
}
