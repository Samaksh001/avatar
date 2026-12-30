import { can } from '../permissions.mjs';
import { resolveRetailerPriceLevel } from './retailerPricingCore.mjs';

export function mayPickAnyLevel(user) {
  if (!user) return true;
  if (user.role === 'Admin') return true;
  return can(user, 'approveOrders') || can(user, 'managePricing');
}

export function allowedLevels(user, { firm, retailer } = {}) {
  if (mayPickAnyLevel(user)) return null;
  if (!retailer || !firm || firm === '__combined__') return [];
  let r = null;
  try { r = resolveRetailerPriceLevel({ firm, retailerLedgerName: retailer }); } catch { r = null; }
  return r?.status === 'assigned' && r.priceLevel ? [r.priceLevel] : [];
}

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export function levelsFor(user, rows, { firm, retailer } = {}) {
  const allowed = allowedLevels(user, { firm, retailer });
  if (!allowed) return { rows };
  return { rows: (rows || []).filter((r) => allowed.some((a) => same(a, r.name))), limited: true };
}

export function levelRefusal(user, { firm, retailer, level } = {}) {
  const allowed = allowedLevels(user, { firm, retailer });
  if (!allowed || allowed.some((a) => same(a, level))) return null;
  return allowed.length
    ? `You can bill this shop only at its own price level (${allowed[0]}). Ask the accountant to use another.`
    : 'You can bill this shop only at the standard price. Ask the accountant to use a price level.';
}


export function orderLinesFor(user, { firm, retailerLedgerName, items } = {}, priceItems) {
  if (mayPickAnyLevel(user) || !Array.isArray(items) || typeof priceItems !== 'function') return items;
  return priceItems({ firm, retailerLedgerName, items });
}

export function lineRateRefusal(user, { rate, currentRate } = {}) {
  if (mayPickAnyLevel(user) || rate == null || rate === '') return null;
  if (Math.abs((Number(rate) || 0) - (Number(currentRate) || 0)) < 0.005) return null;
  return 'The rate is the shop\'s own rate, so you can\'t change it here. Ask the accountant to change it.';
}
