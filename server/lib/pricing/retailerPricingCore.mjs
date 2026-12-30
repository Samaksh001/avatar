import { resolveWarehouses, tallyLevelRate } from '../warehouseRuntime.mjs';
import { normName, round2 } from '../util.mjs';
import { slabFor } from './levelRate.mjs';
import { lastBilledRate, lastBilledRateAny } from '../lastBilledRate.mjs';
import * as DefaultPricing from './engine.mjs';

function warehouseFor(firm) {
  if (!firm || firm === '__combined__') return null;
  const whs = resolveWarehouses(firm);
  return whs.find((w) => w.name === firm || w.firm === firm) || (whs.length === 1 ? whs[0] : null);
}

function findLedger(firm, retailerLedgerName) {
  if (!retailerLedgerName) return null;
  return warehouseFor(firm)?.ledgers.get(normName(retailerLedgerName)) || null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (ymd) => { const d = String(ymd || ''); return d.length === 8 ? `${Number(d.slice(6))} ${MONTHS[Number(d.slice(4, 6)) - 1]} ${d.slice(0, 4)}` : d; };
const rupees = (n) => `Rs ${Math.round(n * 100) / 100}`;

export function resolveRetailerPriceLevel({ firm, retailerLedgerName } = {}) {
  const ledger = findLedger(firm, retailerLedgerName);
  if (!ledger) {
    return {
      ok: false, status: 'retailer_not_found', firm: firm || null, retailer: retailerLedgerName || null,
      priceLevel: null, source: null, reason: 'Retailer ledger was not found in this firm.',
    };
  }
  const level = String(ledger.priceLevel || '').trim();
  if (!level) {
    return {
      ok: true, status: 'no_level_assigned', firm, retailer: ledger.name,
      priceLevel: null, source: 'tally_ledger_price_level',
      reason: 'Tally has no price level assigned to this retailer; the firm-wide default price list applies.',
    };
  }
  return { ok: true, status: 'assigned', firm, retailer: ledger.name, priceLevel: level, source: 'tally_ledger_price_level', reason: null };
}

export function getItemPriceAtLevelFromWarehouse(firm, { itemName, priceLevel }) {
  if (!firm || firm === '__combined__' || !itemName || !priceLevel) return null;
  const whs = resolveWarehouses(firm);
  const wh = whs.find((w) => w.name === firm) || whs[0];
  if (!wh) return null;
  return wh.itemPriceLevelRate?.get(`${normName(itemName)}::${priceLevel.toLowerCase().trim()}`) || null;
}

function levelRateOf(firm, itemName, priceLevel) {
  let own;
  try { own = tallyLevelRate({ firm: warehouseFor(firm)?.key || firm, itemName, priceLevel }); } catch { own = undefined; }
  return own === undefined ? getItemPriceAtLevelFromWarehouse(firm, { itemName, priceLevel }) : own;
}


export function getRetailerItemPrice({ firm, retailerLedgerName, itemName, quantity, unit } = {}) {
  const asOf = new Date().toISOString();
  const base = { firm: firm || null, retailer: retailerLedgerName || null, quantity: quantity ?? null, unit: unit ?? null, asOf };
  if (!itemName || !String(itemName).trim()) {
    return { ...base, ok: false, status: 'invalid_item', rate: null, priceLevel: null, source: null, reason: 'No item specified.' };
  }

  const levelResult = resolveRetailerPriceLevel({ firm, retailerLedgerName });

  const wh = warehouseFor(firm);
  const own = wh && retailerLedgerName ? lastBilledRate(wh, retailerLedgerName, itemName) : null;
  if (levelResult.status === 'assigned') {
    let levelRate = null;
    try { levelRate = levelRateOf(firm, itemName, levelResult.priceLevel); } catch { levelRate = null; }
    levelRate = slabFor(levelRate, quantity);
    if (levelRate && levelRate.rate > 0) {
      return {
        ...base, ok: true, status: 'ok', rate: round2(levelRate.rate), priceLevel: levelResult.priceLevel,
        source: 'tally_price_level', asOfDate: levelRate.asOfDate, reason: null,
      };
    }
  }

  if (own && own.rate > 0) {
    return { ...base, ok: true, status: 'ok', rate: own.rate, priceLevel: null, source: 'last_billed_rate', asOfDate: own.date,
      reason: `This shop was last billed at ${rupees(own.rate)} on ${dayLabel(own.date)}.` };
  }

  let fallback = null;
  try { fallback = DefaultPricing.getPriceForItem({ itemName }); } catch { fallback = null; }
  if (fallback && fallback.sellingPrice > 0) {
    const gstText = fallback.listPriceWithGst > 0
      ? `Price list ${rupees(fallback.listPriceWithGst)} with GST, less ${fallback.gstRate}% GST${fallback.gstAssumed ? ' (GST rate assumed)' : ''}${fallback.sharedFrom ? `, as for ${fallback.sharedFrom} (the same product in another colour)` : ''}.`
      : null;
    return {
      ...base, ok: true, status: 'ok', rate: round2(fallback.sellingPrice), priceLevel: null,
      source: levelResult.status === 'assigned' ? 'default_price_list_no_level_rate' : 'default_price_list',
      listPriceWithGst: fallback.listPriceWithGst ?? null, gstRate: fallback.gstRate ?? null, gstAssumed: !!fallback.gstAssumed,
      reason: [levelResult.status === 'assigned'
        ? `Retailer's price level "${levelResult.priceLevel}" has no rate on record for this item; used the firm default price instead.`
        : null, gstText].filter(Boolean).join(' ') || null,
    };
  }

  const any = wh ? lastBilledRateAny(wh, itemName) : null;
  if (any && any.rate > 0) {
    return { ...base, ok: true, status: 'ok', rate: any.rate, priceLevel: null, source: 'recent_billed_rate', asOfDate: any.date,
      reason: `No price list rate; this item was last billed at ${rupees(any.rate)} on ${dayLabel(any.date)} to another shop -- check it.` };
  }

  if (!levelResult.ok) {
    return { ...base, ok: false, status: levelResult.status, rate: null, priceLevel: null, source: null, reason: levelResult.reason };
  }
  return {
    ...base, ok: false, status: 'price_unavailable', rate: null, priceLevel: levelResult.status === 'assigned' ? levelResult.priceLevel : null,
    source: null, reason: 'No price could be determined for this item — staff confirmation required.',
  };
}
