import * as Iam from './iamStore.mjs';
import * as Perm from './permissions.mjs';
import { filterRowsBySalesmanScope } from './retailerAssignment.mjs';
import { normName } from './util.mjs';

const SALES_ROLES = new Set(['Salesman', 'Senior Salesman']);

export function isCollector(identity) {
  return !!identity && identity.nativeRole !== 'admin' && !identity.replacementRole && !identity.serviceRole
    && SALES_ROLES.has(String(identity.officeRole || ''));
}

export function collectorIds(identity) {
  const user = Iam.getUser(identity?.officeUserId);
  if (!user || !SALES_ROLES.has(user.role)) return [];
  return Perm.visibleSalesmanUserIds(user);
}

export function myParties(parties, ids) {
  if (ids === null) return parties || [];
  const rows = (parties || []).map((p) => ({ firm: p.firm, ledgerName: p.ledger, salesman: p.salesman, directLedgerGroup: p.directLedgerGroup, party: p }));
  return filterRowsBySalesmanScope(rows, ids || []).map((r) => r.party);
}

export const shopNames = (parties) => new Set((parties || []).map((p) => normName(p.ledger)).filter(Boolean));

export function keepMine(rows, { shops, phoneId }) {
  const me = String(phoneId ?? '');
  return (rows || []).filter((r) => (me && String(r.picked_by_uid || '') === me) || shops.has(normName(r.party_name)));
}

const NEW_PARCEL_STATUSES = new Set(['', 'PICKED', 'PACKED', 'AT_RETAILER', 'WITH_PICKUP', 'AT_TRANSPORT', 'AT_OFFICE']);

export function checkCollectorBatch(items, { shops, phoneId, bundleOwnerOf }) {
  const list = Array.isArray(items) ? items : [];
  const newUids = new Set();
  for (const it of list) {
    const p = it?.payload || {};
    if (it?.entityType === 'replacement_bundle') {
      const owner = bundleOwnerOf(p.code);
      if (owner !== undefined && String(owner ?? '') !== String(phoneId ?? '')) return 'Collect pieces adds new parcels only. Ask the office to change this one.';
      if (!NEW_PARCEL_STATUSES.has(String(p.status || '').toUpperCase())) return 'Only the office marks a parcel received.';
      if (!shops.has(normName(p.party_ledger || p.party_name))) return 'Pick one of your shops from the list.';
      if (p.uid) newUids.add(String(p.uid));
    } else if (it?.entityType === 'replacement_bundle_item') {
      if (!newUids.has(String(p.bundle_uid || ''))) return 'Collect pieces adds items only to a new parcel.';
    } else {
      return 'Collect pieces adds new parcels only.';
    }
  }
  return null;
}
