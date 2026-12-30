import * as Perm from './permissions.mjs';
import * as Assignment from './retailerAssignment.mjs';
import * as VisitAccess from './visitAccess.mjs';
import { FIELD_ROLES } from './readAccess.mjs';

const NOT_YOURS = { ok: false, error: 'This order is not one of your parties.' };
const fieldIds = (user) => (user && FIELD_ROLES.has(user.role) ? Perm.visibleSalesmanUserIds(user) : null);

export function ownOrderOnly(user, detail) {
  const ids = fieldIds(user);
  if (ids === null || !detail || detail.ok === false) return detail;
  const mine = (row) => Assignment.filterRowsBySalesmanScope([row], ids).length > 0 || !!VisitAccess.accessTo(user, row.firm, row.retailer);
  if (!mine(detail)) return { ...NOT_YOURS };
  const also = (detail.alsoMatching || []).filter((r) => mine({ firm: detail.firm, ...r }));
  const { alsoMatching: _all, ...rest } = detail;
  return also.length ? { ...rest, alsoMatching: also } : rest;
}

export function orderLinesOf(user, wh, { key = '', no = '' } = {}) {
  const items = (wh?.soItems || []).filter((si) => (key ? si.sales_order_external_key === key : si.order_number === no));
  const ids = fieldIds(user);
  if (ids === null) return { items };
  const heads = (wh?.salesOrders || []).filter((o) => (key ? o.key === key : o.no === no));
  const mine = heads.filter((o) => o.party && !!VisitAccess.accessTo(user, o.firm || wh?.name, o.party));
  if (!mine.length) return { refused: { ...NOT_YOURS } };
  if (mine.length === heads.length) return { items };
  if (mine.some((o) => !o.key)) return { refused: { ...NOT_YOURS } };
  const keys = new Set(mine.map((o) => o.key));
  return { items: items.filter((si) => keys.has(si.sales_order_external_key || '')) };
}
