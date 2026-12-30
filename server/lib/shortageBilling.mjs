import { normName, round2 } from './util.mjs';

export const BILLED_STATES = ['Billed', 'Not billed', 'Not needed', 'Lost'];
const CLOSED = { 'Lost Permanently': 'Lost', 'Cancelled By Retailer': 'Not needed', Recovered: 'Billed' };
const EPS = 0.001;
const ymd = (v) => String(v || '').replace(/\D/g, '').slice(0, 8);

const salesIndex = new WeakMap();
function salesOf(wh, keyOf) {
  let idx = salesIndex.get(wh);
  if (idx) return idx;
  const names = new Map();
  const shop = (n) => { if (!names.has(n)) names.set(n, keyOf(n)); return names.get(n); };
  const lines = new Map();
  const onBill = new Map(); 
  for (const it of wh.items || []) {
    const qty = Number(it.qty) || 0;
    if (it.cls !== 'SALES' || !(qty > 0)) continue;
    const k = `${shop(it.party)}|${normName(it.name)}`;
    if (!lines.has(k)) lines.set(k, new Map());
    const byBill = lines.get(k);
    const cur = byBill.get(it.voucherId) || { id: it.voucherId, no: it.voucherNo || '', date: ymd(it.date), qty: 0 };
    cur.qty += qty;
    byBill.set(it.voucherId, cur);
    onBill.set(`${it.voucherId}|${normName(it.name)}`, cur);
  }
  idx = { lines, onBill, billId: new Map((wh.vouchers || []).map((v) => [v.externalKey, v.id])), stock: new Map((wh.stockSummary || []).map((s) => [normName(s.name), s])) };
  salesIndex.set(wh, idx);
  return idx;
}

export function attachBilling(rows, books) {
  const groups = new Map();
  const found = new Map(); 
  for (const r of rows) {
    const b = books.get(r.firm);
    if (!b?.wh) continue;
    const k = `${r.firm}|${b.keyOf(r.retailer)}|${normName(r.itemName)}`;
    if (!groups.has(k)) groups.set(k, { b, key: k.slice(r.firm.length + 1), rows: [] });
    groups.get(k).rows.push(r);
  }
  for (const { b, key, rows: mine } of groups.values()) {
    const idx = salesOf(b.wh, b.keyOf);
    const pool = [...(idx.lines.get(key)?.values() || [])].map((x) => ({ ...x })).sort((a, c) => (a.date < c.date ? -1 : a.date > c.date ? 1 : 0));
    const order = mine.slice().sort((a, c) => (ymd(a.orderDate) < ymd(c.orderDate) ? -1 : 1));
    const need = new Map(order.map((r) => [r, Number(r.shortageQty) || 0]));
    const take = (r, x, same) => {
      const q = Math.min(need.get(r), x.qty);
      if (!(q > EPS)) return;
      x.qty -= q; need.set(r, need.get(r) - q);
      if (!found.has(r)) found.set(r, []);
      found.get(r).push({ no: x.no, date: x.date, qty: round2(q), same });
    };
    for (const r of order) {
      if (r.source === 'app') continue;
      const id = idx.billId.get(r.orderNumber);
      let own = pool.find((x) => x.id === id);
      if (!own) { const moved = idx.onBill.get(`${id}|${normName(r.itemName)}`); if (moved) own = { ...moved }; }
      if (!own) continue;
      own.qty = Math.max(0, own.qty - (Number(r.billedQty) || 0));
      take(r, own, true);
      own.qty = 0; 
    }
    for (const r of order) {
      if (r.source !== 'app') continue;
      let sent = Number(r.billedQty) || 0;
      for (const x of pool) { if (x.date < ymd(r.orderDate)) continue; const q = Math.min(sent, x.qty); x.qty -= q; sent -= q; if (sent <= EPS) break; }
    }
    for (const r of order) {
      if (['Lost Permanently', 'Cancelled By Retailer'].includes(r.recoveryStatus)) continue;
      for (const x of pool) {
        if (need.get(r) <= EPS) break;
        if (r.source === 'app' ? x.date >= ymd(r.orderDate) : x.date > ymd(r.orderDate)) take(r, x, false);
      }
    }
  }
  return rows.map((r) => {
    const b = books.get(r.firm);
    const bills = found.get(r) || [];
    const got = round2(bills.reduce((a, x) => a + x.qty, 0));
    const short = Number(r.shortageQty) || 0;
    const auto = got >= short - EPS && got > 0 ? 'Billed' : got > EPS ? 'Part billed' : 'Not billed';
    const mark = r.billedMark || null;
    const billedState = mark || CLOSED[r.recoveryStatus] || auto;
    const done = !['Not billed', 'Part billed'].includes(billedState);
    const byTally = !mark && !CLOSED[r.recoveryStatus] && auto === 'Billed';
    const s = b?.wh && !b.old ? salesOf(b.wh, b.keyOf).stock.get(normName(r.itemName)) : null;
    return {
      ...r,
      recoveryStatus: byTally ? 'Recovered' : r.recoveryStatus,
      billedState,
      billedBy: byTally || (!mark && auto === 'Part billed') ? 'Tally' : mark ? r.billedMarkBy || null : null,
      laterBills: bills,
      leftQty: done ? 0 : round2(Math.max(0, short - (mark === 'Not billed' ? 0 : got))),
      stockNow: s ? round2(Math.max(0, b.sellable(b.wh, s.name, s.closingQty))) : null, 
      arrivedAt: b?.arrivedAt?.(r) || null,
    };
  });
}

export function billedPatch(patch, line, current) {
  const p = { ...(patch || {}) };
  if (!('billed_state' in p)) {
    if (p.recovery_status && p.recovery_status !== current) p.billed_state = null;
    return p;
  }
  const s = p.billed_state;
  if (s !== null && !BILLED_STATES.includes(s)) throw Object.assign(new Error('Choose Billed, Not billed, Not needed or Lost.'), { status: 400 });
  p.billed_bill_no = s === 'Billed' ? String(p.billed_bill_no || '').trim().slice(0, 60) || null : null;
  const zero = { recovered_qty: 0, recovered_value: 0, lost_qty: 0, lost_value: 0 };
  const qty = line?.shortageQty || 0; const value = line?.shortageValue || 0;
  if (s === 'Billed') Object.assign(p, zero, { recovery_status: 'Recovered', recovered_qty: qty, recovered_value: value });
  else if (s === 'Lost') Object.assign(p, zero, { recovery_status: 'Lost Permanently', lost_qty: qty, lost_value: value });
  else if (s === 'Not needed') Object.assign(p, zero, { recovery_status: 'Cancelled By Retailer' });
  else Object.assign(p, zero, CLOSED[current] || !current ? { recovery_status: 'Shortage Pending' } : {});
  return p;
}
