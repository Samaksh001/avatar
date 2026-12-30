import { listRetailers } from './retailer360.mjs';
import * as Store from './iamDirectory.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { normName } from './util.mjs';

export function salesmanProfileIndex() { return Store.salesmanProfileIndex(); }

export function resolveAssignments({ firm } = {}) {
  const { rows: retailers } = listRetailers({ firm: firm || '__combined__', limit: 5000 });
  const byGroup = salesmanProfileIndex();
  const storedMappings = new Map(Store.listRetailerMappings(firm).map((m) => [`${m.firm}::${normName(m.retailer_ledger_name)}`, m]));

  return retailers.map((r) => {
    const key = `${r.firm}::${normName(r.ledgerName)}`;
    const stored = storedMappings.get(key);
    const tallyGroupUserId = r.salesman ? byGroup.get(normName(r.salesman)) : undefined;
    const tallyResolved = tallyGroupUserId != null;

    let assignedUserId = null, source = 'unknown', confidence = null;
    if (stored && stored.source === 'manual_override' && stored.assigned_salesman_user_id) {
      assignedUserId = stored.assigned_salesman_user_id; source = 'manual_override'; confidence = 'High';
    } else if (stored && stored.source === 'imported_mapping' && stored.assigned_salesman_user_id) {
      assignedUserId = stored.assigned_salesman_user_id; source = 'imported_mapping'; confidence = stored.confidence || 'Medium';
    } else if (tallyResolved) {
      assignedUserId = tallyGroupUserId; source = 'tally_ledger_group'; confidence = 'High';
    } else {
      source = 'unknown'; confidence = null;
    }

    const conflicting = !!(stored && stored.source !== 'manual_override' && stored.assigned_salesman_user_id
      && tallyResolved && Number(stored.assigned_salesman_user_id) !== Number(tallyGroupUserId));

    return {
      firm: r.firm, retailerLedgerName: r.ledgerName, retailerId: r.id,
      tallyGroup: r.salesman || '', tallyGroupResolved: tallyResolved,
      assignedSalesmanUserId: assignedUserId, source, confidence, conflicting,
    };
  });
}

export function getDiagnostics({ firm } = {}) {
  const rows = resolveAssignments({ firm });
  const total = rows.length;
  const assigned = rows.filter((r) => r.assignedSalesmanUserId != null);
  const unassigned = rows.filter((r) => r.assignedSalesmanUserId == null);
  const byTallyGroup = rows.filter((r) => r.source === 'tally_ledger_group');
  const manual = rows.filter((r) => r.source === 'manual_override');
  const imported = rows.filter((r) => r.source === 'imported_mapping');
  const conflicting = rows.filter((r) => r.conflicting);
  const unknownWithGroup = unassigned.filter((r) => r.tallyGroup && !r.tallyGroupResolved);
  const unknownNoGroup = unassigned.filter((r) => !r.tallyGroup);
  return {
    summary: {
      total, assignedCount: assigned.length, unassignedCount: unassigned.length,
      byTallyGroupCount: byTallyGroup.length, manualCount: manual.length, importedCount: imported.length,
      conflictingCount: conflicting.length,
      unknownWithUnlinkedGroupCount: unknownWithGroup.length, unknownNoGroupCount: unknownNoGroup.length,
    },
    conflicting, unassigned: unassigned.slice(0, 1000),
    unlinkedGroups: [...new Map(unknownWithGroup.map((r) => [r.tallyGroup, r])).values()]
      .map((r) => ({ tallyGroup: r.tallyGroup, retailerCount: unknownWithGroup.filter((x) => x.tallyGroup === r.tallyGroup).length }))
      .sort((a, b) => b.retailerCount - a.retailerCount),
  };
}

const SHOP_NAME_FIELDS = ['ledgerName', 'retailerLedgerName', 'retailer_ledger_name', 'party', 'partyName', 'party_name', 'retailer'];
export function shopNameOfRow(r) {
  for (const f of SHOP_NAME_FIELDS) { const v = r?.[f]; if (typeof v === 'string' && v.trim()) return v; }
  return '';
}
const firmOfRow = (r) => String(r?.firm || r?.tally_company_name || '');

export function ownerKeysOfProfile(p) {
  const linked = [p?.linkedLedgerGroup, p?.linkedTallyName, p?.linkedRoute].filter((k) => normName(k));
  return linked.length ? linked : [p?.salesmanName].filter((k) => normName(k));
}

export function groupOwnersIndex() {
  const byGroup = new Map();
  let profiles = [];
  try { profiles = Store.listSalesmanProfiles() || []; } catch { profiles = []; }
  for (const p of profiles) {
    if (p.active === false) continue;
    for (const key of ownerKeysOfProfile(p)) {
      const k = normName(key);
      if (!k) continue;
      if (!byGroup.has(k)) byGroup.set(k, new Set());
      byGroup.get(k).add(Number(p.userId));
    }
  }
  if (!byGroup.size) for (const [k, uid] of salesmanProfileIndex()) if (uid != null) byGroup.set(k, new Set([Number(uid)]));
  return byGroup;
}

export function manualOwnerLookup() {
  const byFirm = new Map();
  let anyFirm = null;
  const add = (m, row) => {
    if (!row || !row.assigned_salesman_user_id) return;
    if (row.source !== 'manual_override' && row.source !== 'imported_mapping') return;
    const k = normName(row.retailer_ledger_name);
    if (!k) return;
    if (!m.has(k)) m.set(k, new Set());
    m.get(k).add(Number(row.assigned_salesman_user_id));
  };
  const forFirm = (firm) => {
    if (!byFirm.has(firm)) {
      const m = new Map();
      try { for (const row of Store.listRetailerMappings(firm)) add(m, row); } catch {  }
      byFirm.set(firm, m);
    }
    return byFirm.get(firm);
  };
  const anywhere = () => {
    if (!anyFirm) {
      anyFirm = new Map();
      try { for (const row of Store.listRetailerMappings()) add(anyFirm, row); } catch {  }
    }
    return anyFirm;
  };
  return (firm, name) => {
    const k = normName(name);
    if (!k) return undefined;
    const m = firm && firm !== '__combined__' ? forFirm(firm) : anywhere();
    const ids = m.get(k);
    return ids ? [...ids] : undefined;
  };
}

export const PARENT_LOGIN_SEES_LINKED_SUBGROUPS = true;

const CHAIN_SKIP = new Set(['sundry debtors', 'sundry creditors', 'primary', '(ungrouped)']);
export function groupChainLookup(whsGiven) {
  let whs = whsGiven;
  if (!whs) { try { whs = resolveWarehouses('__combined__') || []; } catch (e) { if (e?.code === 'BOOKS_LOADING') throw e; whs = []; } }
  const cache = new Map();
  return (firm, group) => {
    const g = normName(group);
    if (!g) return [];
    const ck = `${firm || ''}::${g}`;
    let hit = cache.get(ck);
    if (hit) return hit;
    const out = new Set([g]);
    for (const wh of whs || []) {
      if (firm && firm !== '__combined__' && wh?.key !== firm && wh?.name !== firm) continue;
      const h = wh?.ledgerHier;
      if (!h || typeof h.chain !== 'function') continue;
      if (typeof h.hasGroup === 'function' && !h.hasGroup(group)) continue;
      try { for (const n of h.chain(group)) { const k = normName(n); if (k && !CHAIN_SKIP.has(k)) out.add(k); } } catch {  }
    }
    hit = [...out];
    cache.set(ck, hit);
    return hit;
  };
}

export function rowOwnerIds(r, ctx, salesmanFieldOf = (x) => x.salesman) {
  const out = new Set();
  const direct = Number(r?.salesman_user_id ?? r?.salesmanUserId);
  if (Number.isInteger(direct) && direct > 0) out.add(direct);
  const name = shopNameOfRow(r);
  const manual = name ? ctx.manualOf(firmOfRow(r), name) : undefined;
  if (manual && firmOfRow(r)) { for (const id of manual) out.add(id); return [...out]; }
  if (manual) for (const id of manual) out.add(id);
  const parentToo = ctx.parentSeesSubgroups ?? PARENT_LOGIN_SEES_LINKED_SUBGROUPS;
  for (const grp of [r?.directLedgerGroup, salesmanFieldOf(r)]) {
    if (!grp) continue;
    let found = false;
    for (const k of ctx.chainOf ? ctx.chainOf(firmOfRow(r), grp) : [normName(grp)]) {
      const owners = ctx.byGroup.get(k);
      if (!owners?.size) continue;
      for (const id of owners) out.add(id);
      found = true;
      if (!parentToo) break;
    }
    if (found && !parentToo) break;
  }
  return [...out];
}
export function scopeContext() { return { byGroup: groupOwnersIndex(), manualOf: manualOwnerLookup(), chainOf: groupChainLookup() }; }

export function filterRowsBySalesmanScope(rows, visibleIds, salesmanFieldOf = (r) => r.salesman) {
  if (visibleIds === null) return rows;
  const idSet = new Set(visibleIds.map(Number));
  if (!Array.isArray(rows)) return rows;
  if (!idSet.size || !rows.length) return [];
  const ctx = scopeContext();
  return rows.filter((r) => rowOwnerIds(r, ctx, salesmanFieldOf).some((id) => idSet.has(id)));
}

export function shopNamesInScope(visibleIds, firm) {
  if (visibleIds === null) return null;
  const { rows } = listRetailers({ firm: firm || '__combined__', limit: 100000, offset: 0 });
  return [...new Set(filterRowsBySalesmanScope(rows || [], visibleIds).map((r) => r.ledgerName))];
}

export function teamOwnerOf(r, visibleIds, ctx, viewerId) {
  const allowed = new Set((visibleIds || []).map(Number));
  const ids = rowOwnerIds(r, ctx).filter((id) => allowed.has(id));
  if (!ids.length) return null;
  return ids.find((id) => id !== Number(viewerId)) ?? ids[0];
}

export function listAssignments({ firm, source, search }) {
  let rows = resolveAssignments({ firm });
  if (source) rows = rows.filter((r) => r.source === source);
  if (search) { const q = search.toLowerCase(); rows = rows.filter((r) => r.retailerLedgerName.toLowerCase().includes(q) || r.tallyGroup.toLowerCase().includes(q)); }
  return { rows };
}

export function setManualAssignment({ firm, retailerLedgerName, assignedSalesmanUserId, author }) {
  if (!firm || !retailerLedgerName) return { ok: false, error: 'firm and retailerLedgerName required' };
  const before = Store.getRetailerMapping(firm, retailerLedgerName);
  Store.upsertRetailerMapping({
    firm, retailerLedgerName, assignedSalesmanUserId: assignedSalesmanUserId || null,
    source: assignedSalesmanUserId ? 'manual_override' : 'unknown', confidence: assignedSalesmanUserId ? 'High' : null,
  }, { keepManual: false });
  Store.audit({ userName: author, module: 'Assignment', action: 'Retailer assignment changed', entityType: 'retailer', entityId: retailerLedgerName, firm, before, after: { assignedSalesmanUserId } });
  return { ok: true };
}

export function bulkSetManualAssignment({ firm, retailerLedgerNames, assignedSalesmanUserId, author }) {
  if (!firm || !Array.isArray(retailerLedgerNames) || !retailerLedgerNames.length) return { ok: false, error: 'firm and a non-empty retailerLedgerNames array are required' };
  let count = 0;
  for (const retailerLedgerName of retailerLedgerNames) {
    const res = setManualAssignment({ firm, retailerLedgerName, assignedSalesmanUserId, author });
    if (res.ok) count++;
  }
  return { ok: true, count };
}

export function refreshFromTally({ firm, author }) {
  const rows = resolveAssignments({ firm });
  let updated = 0;
  for (const r of rows) {
    if (r.source !== 'tally_ledger_group') continue;
    const res = Store.upsertRetailerMapping({
      firm: r.firm, retailerLedgerName: r.retailerLedgerName, assignedSalesmanUserId: r.assignedSalesmanUserId,
      assignedSeniorSalesmanUserId: null, source: 'tally_ledger_group', confidence: r.confidence,
    });
    if (res.ok && !res.skipped) updated++;
  }
  Store.audit({ userName: author, module: 'Assignment', action: 'Refreshed retailer assignments from Tally', firm, note: `${updated} rows` });
  return { ok: true, updated };
}
