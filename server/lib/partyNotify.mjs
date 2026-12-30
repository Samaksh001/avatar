import * as Iam from './iamDirectory.mjs';
import { getWarehouse } from './warehouseRuntime.mjs';
import { normName } from './util.mjs';
import { todayNorm } from './ledgerIdentity.mjs';

export function shopOwnerResolver(firm) {
  const byGroup = new Map();
  const add = (group, id) => { const k = normName(group || ''); if (!k || !id) return; if (!byGroup.has(k)) byGroup.set(k, new Set()); byGroup.get(k).add(Number(id)); };
  try {
    for (const p of Iam.listSalesmanProfiles()) {
      if (!p.active || !p.userId) continue;
      for (const g of [p.linkedLedgerGroup, p.linkedRoute, p.linkedTallyName, p.salesmanName]) add(g, p.userId);
    }
  } catch {  }
  let wh = null;
  try { wh = firm ? getWarehouse(firm) : null; } catch { wh = null; }
  const manual = new Map();
  try {
    for (const m of Iam.listRetailerMappings(firm)) {
      if (m.source === 'manual_override' && m.assigned_salesman_user_id) manual.set(todayNorm(wh, m.retailer_ledger_name), Number(m.assigned_salesman_user_id));
    }
  } catch {  }
  return (party, salesmanHint) => {
    const key = party ? todayNorm(wh, party) : '';
    if (key && manual.has(key)) return [manual.get(key)];
    const groups = [];
    if (key && wh) {
      let g = null;
      try { g = typeof wh.ledgerGroupOf === 'function' ? wh.ledgerGroupOf(party) : null; } catch { g = null; }
      if (!g) {
        const led = wh.ledgersArr?.find((l) => l.norm === key || normName(l.name) === key);
        if (led) g = { direct: led.directLedgerGroup, path: led.ledgerGroupPath, salesmen: led.salesmen };
      }
      if (g) {
        groups.push(g.direct, ...String(g.path || '').split(' / ').reverse(), g.parent, g.salesmen);
      }
    }
    groups.push(salesmanHint);
    for (const group of groups) {
      const ids = byGroup.get(normName(group || ''));
      if (ids?.size) return [...ids];
    }
    return [];
  };
}

export function salesmanUserIdsFor(firm, party, salesmanHint) {
  try { return shopOwnerResolver(firm)(party, salesmanHint); } catch { return []; }
}

export function notifyPartySalesman({ firm, party, salesman, once = false, ...rest }) {
  try {
    const users = salesmanUserIdsFor(firm, party, salesman);
    const to = users.length ? users.map((userId) => ({ userId })) : [{ roleTarget: 'Admin' }];
    for (const who of to) if (!once || !Iam.alreadyTold({ ...rest, ...who, firm })) Iam.notify({ ...rest, ...who, firm, party });
  } catch {  }
}
