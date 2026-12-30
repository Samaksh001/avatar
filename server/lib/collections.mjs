import { normName, round2 } from './util.mjs';
import { ownFirmTest, isShopLedger } from './ownParties.mjs';

const inRange = (d, range) => !range || ((!range.from || d >= range.from) && (!range.to || d <= range.to));

const partsCache = new WeakMap();
function receiptParts(wh, isOwnFirm) {
  const hit = partsCache.get(wh);
  if (hit && hit.isOwnFirm === isOwnFirm) return hit;
  const byVoucher = new Map();
  for (const e of wh.ledgerEntries || []) {
    if (e.cls !== 'RECEIPT') continue;
    const norm = normName(e.ledger);
    let p = byVoucher.get(e.voucherId);
    if (!p) { p = { shops: [], date: e.date || '' }; byVoucher.set(e.voucherId, p); }
    const led = wh.ledgers?.get?.(norm);
    if (!isShopLedger(wh, led) || isOwnFirm(e.ledger) || isOwnFirm(led.name || '')) continue;
    const same = p.shops.find((s) => s.partyNorm === norm);
    if (same) same.mag += Number(e.amount) || 0;
    else p.shops.push({ party: e.ledger, partyNorm: norm, mag: Number(e.amount) || 0, shop: led });
  }
  const out = { isOwnFirm, byVoucher, hasLines: (wh.ledgerEntries || []).length > 0 };
  partsCache.set(wh, out);
  return out;
}

export function receiptShopShares(wh, v, isOwnFirm = ownFirmTest()) {
  if (v?.cls !== 'RECEIPT') return [];
  const parts = receiptParts(wh, isOwnFirm);
  const p = parts.hasLines ? parts.byVoucher.get(v.id) : null;
  if (p) return p.shops;
  const led = wh.ledgers?.get?.(v.partyNorm || normName(v.party));
  if (!isShopLedger(wh, led) || isOwnFirm(v.party || '') || isOwnFirm(led.name || '')) return [];
  return [{ party: v.party, partyNorm: v.partyNorm || normName(v.party), mag: Number(v.mag) || 0, shop: led }];
}

export function collectionLines(whs, range, { isOwnFirm = ownFirmTest() } = {}) {
  const out = [];
  const push = (wh, v, id, date, s) => out.push({ wh, voucher: v, voucherId: id, date, party: s.party, partyNorm: s.partyNorm, shop: s.shop, amount: s.mag });
  for (const wh of whs || []) {
    for (const v of wh.vouchers || []) {
      if (v.cls !== 'RECEIPT' || !inRange(v.date, range)) continue;
      for (const s of receiptShopShares(wh, v, isOwnFirm)) push(wh, v, v.id, v.date, s);
    }
    const parts = receiptParts(wh, isOwnFirm);
    if (!parts.hasLines) continue;
    const listed = new Set((wh.vouchers || []).map((v) => v.id));
    for (const [id, p] of parts.byVoucher) {
      if (listed.has(id) || wh.voucherById?.has?.(id) || !inRange(p.date, range)) continue;
      for (const s of p.shops) push(wh, null, id, p.date, s);
    }
  }
  return out;
}

export function collectionTotals(whs, range, { isOwnFirm = ownFirmTest() } = {}) {
  let amount = 0, count = 0, other = 0, otherCount = 0, ownFirm = 0;
  for (const wh of whs || []) for (const v of wh.vouchers || []) {
    if (v.cls !== 'RECEIPT' || !inRange(v.date, range)) continue;
    const shares = receiptShopShares(wh, v, isOwnFirm);
    const fromShops = shares.reduce((a, s) => a + s.mag, 0);
    if (shares.length) { amount += fromShops; count++; }
    const rest = (Number(v.mag) || 0) - fromShops;
    if (Math.abs(rest) >= 0.005) {
      other += rest; otherCount++;
      if (isOwnFirm(v.party || '')) ownFirm += rest;
    }
  }
  return { amount: round2(amount), count, other: { amount: round2(other), count: otherCount, ownFirm: round2(ownFirm), label: OTHER_MONEY_LABEL } };
}

export const OTHER_MONEY_LABEL = 'Other money received';
export const COLLECTIONS_BASIS = 'Receipts from shops (customer ledgers) only. Staff hand-overs, bank moves, supplier refunds and payments between our own firms are shown apart as "Other money received".';
