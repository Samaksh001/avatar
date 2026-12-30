import { listFirmDbs } from './sourceDbRuntime.mjs';
import { normName, round2 } from './util.mjs';
import { shopNames } from './warehouseRuntime.mjs';

const TTL_MS = 60_000;
const WINDOW_DAYS = 120; 
const cache = new Map(); 

const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).replace(/-/g, '');
const minusDays = (ymd, n) => {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) - n * 86_400_000);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
};

function paymentsIndex(firm, sinceYmd) {
  const windowStart = minusDays(istToday(), WINDOW_DAYS);
  const loadFrom = sinceYmd < windowStart ? sinceYmd : windowStart;
  const hit = cache.get(firm);
  if (hit && Date.now() - hit.at < TTL_MS && hit.since <= loadFrom) return hit.byParty;
  const byParty = new Map();
  for (const { db } of listFirmDbs(firm)) {
    let rows = [];
    try {
      rows = db.prepare(`SELECT party_name, voucher_date, voucher_type, amount FROM bill_references
        WHERE bill_type IN ('Agst Ref','On Account','Advance') AND voucher_date >= ?
          AND (voucher_type LIKE '%receipt%' OR voucher_type LIKE '%boun%')`).all(loadFrom);
    } catch { continue; } 
    for (const r of rows) {
      const k = normName(r.party_name);
      (byParty.get(k) || byParty.set(k, []).get(k)).push(r);
    }
  }
  cache.set(firm, { at: Date.now(), since: loadFrom, byParty });
  return byParty;
}

export function paidSince(firm, ledgerName, sinceYmd) {
  const index = paymentsIndex(firm, sinceYmd);
  const rows = [...new Set(shopNames(firm, ledgerName).map(normName))].flatMap((k) => index.get(k) || []);
  let total = 0;
  let firstDate = null;
  for (const r of rows) {
    const date = String(r.voucher_date || '');
    if (date < sinceYmd) continue;
    const type = String(r.voucher_type || '');
    const amount = Number(String(r.amount ?? '').replace(/,/g, '')) || 0;
    if (/cheque\s*boun/i.test(type)) total -= Math.abs(amount);
    else if (/receipt/i.test(type) && amount > 0) {
      total += amount;
      if (!firstDate || date < firstDate) firstDate = date;
    }
  }
  return { amount: round2(Math.max(0, total)), firstDate };
}

export function clearPaymentsCache() { cache.clear(); }
