import { listRetailers } from './retailer360.mjs';
import { ledgerLocationIndex } from './geoMarket/engine.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { normName, round2 } from './util.mjs';

export const QUIET_FROM_DAYS = 45;
export const QUIET_TO_DAYS = 120;

const ymdToDate = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
const dayStr = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const daysSince = (s) => (!s || s.length < 8 ? null : Math.floor((Date.now() - ymdToDate(s).getTime()) / 86_400_000));

export function getGoneQuietShops({ firm, scopeRows } = {}) {
  const full = listRetailers({ firm: firm || '__combined__', shopsOnly: true, sort: 'totalSales', limit: 100000, offset: 0 });
  let list = full.rows || [];
  if (typeof scopeRows === 'function') list = scopeRows(list);
  const quiet = [];
  for (const r of list) {
    const d = daysSince(r.lastSaleDate);
    if (d != null && d > QUIET_FROM_DAYS && d <= QUIET_TO_DAYS) quiet.push({ r, d });
  }

  const whs = resolveWarehouses(firm || '__combined__');
  const whByFirm = new Map(whs.map((w) => [w.firm, w]));
  const want = new Map(); 
  for (const { r } of quiet) {
    if (!want.has(r.firm)) want.set(r.firm, new Map());
    const since = dayStr(new Date(ymdToDate(r.lastSaleDate).getTime() - 365 * 86_400_000));
    want.get(r.firm).set(normName(r.ledgerName), { since, sales: 0, bills: new Set(), groups: new Map() });
  }
  for (const wh of whs) {
    const m = want.get(wh.firm);
    if (!m) continue;
    for (const it of wh.items || []) {
      if (it.cls !== 'SALES' && it.cls !== 'CREDIT_NOTE') continue;
      const acc = m.get(normName(it.party));
      if (!acc || it.date < acc.since) continue;
      const amt = it.cls === 'CREDIT_NOTE' ? -(it.mag || 0) : (it.mag || 0);
      acc.sales += amt;
      if (it.cls === 'SALES') acc.bills.add(it.voucherId);
      const g = it.parentStockGroup || it.category || '';
      if (g && g !== 'Not Applicable') acc.groups.set(g, (acc.groups.get(g) || 0) + amt);
    }
  }

  const rows = quiet.map(({ r, d }) => {
    const wh = whByFirm.get(r.firm);
    const loc = wh ? ledgerLocationIndex(wh).get(normName(r.ledgerName)) : null;
    const led = wh?.ledgerByName?.get(normName(r.ledgerName));
    const acc = want.get(r.firm)?.get(normName(r.ledgerName));
    const topGroups = acc ? [...acc.groups.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([g]) => g) : [];
    return {
      firm: r.firm, shop: r.ledgerName,
      town: loc?.city || loc?.district || '', district: loc?.district || '',
      salesman: r.salesman || '',
      phone: String(led?.mobile || led?.phone || r.mobile || ''),
      lastBill: r.lastSaleDate, daysQuiet: d,
      usedToBuy: round2(acc ? acc.sales : 0), bills: acc ? acc.bills.size : 0,
      topGroups,
    };
  }).sort((a, b) => b.usedToBuy - a.usedToBuy || a.daysQuiet - b.daysQuiet);

  return {
    rows, total: rows.length, fromDays: QUIET_FROM_DAYS, toDays: QUIET_TO_DAYS,
    note: `Shops whose last bill is ${QUIET_FROM_DAYS} to ${QUIET_TO_DAYS} days old. "Used to buy" is what the shop bought in the 12 months up to its last bill, after returns.`,
  };
}
