import { round2, num } from './util.mjs';
import { windowFor, salesmanLookup, matchesSearch, qtyOf, addDays, MIN_AMOUNT, WINDOW_DAYS } from './optionalOrders.mjs';
import * as Store from './dispatchShortageStore.mjs';
import { SHOP_PROBLEM_LINE, plainNumber, transportProblem } from './dispatchProgress.mjs';
import { rateAndFreight } from './transportExpenses.mjs';
import { cityOfParty } from './geoMarket/engine.mjs';
import { dispatchHoldStop, holdForParty, holdIndex } from './orderHolds.mjs';

const cityKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
export function cityHints(whs, { party = '' } = {}) {
  const counts = new Map(); let last = null;
  const p = cityKey(party);
  for (const wh of whs) {
    for (const d of Store.listDispatches(wh.name)) {
      const c = String(d.city || '').trim(); if (!c) continue;
      const k = cityKey(c); const cur = counts.get(k) || { name: c, n: 0 }; cur.n++; counts.set(k, cur);
      if (p && cityKey(d.retailer_ledger_name) === p && (!last || String(d.updated_at) > String(last.at))) last = { city: c, at: d.updated_at };
    }
  }
  let suggested = last?.city || ''; let from = suggested ? 'last' : '';
  if (!suggested && party) for (const wh of whs) { const c = cityOfParty(wh, party); if (c) { suggested = c; from = 'address'; break; } }
  const cities = [...counts.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 60).map((x) => x.name);
  return { ok: true, cities, suggested, from };
}

export const NOT_SENT_REASONS = Object.freeze([
  { code: 'stock_pending', label: 'Stock not ready' },
  { code: 'no_vehicle', label: 'No vehicle / transport' },
  { code: 'party_wait', label: 'Party asked to wait' },
  { code: 'payment_pending', label: 'Payment pending' },
  { code: 'other', label: 'Other' },
]);
const REASON_LABEL = new Map(NOT_SENT_REASONS.map((r) => [r.code, r.label]));

const SENT = new Set(['Dispatched', 'In Transport', 'Delivered', 'Partially Dispatched']);
const NOT_SENT = new Set(['Not Sent', 'Delivery Issue', 'Returned']);
const isMark = (record) => !!record && (SENT.has(record.status) || NOT_SENT.has(record.status));

export const SEND_DAYS = 3;
const sendFrom = (today) => addDays(today, -(SEND_DAYS - 1));

function statusOf(date, record, today) {
  if (record && SENT.has(record.status)) return { status: 'sent', assumed: false };
  if (record && NOT_SENT.has(record.status)) return { status: 'not_sent', assumed: false, reason: record.issue_reason || record.status };
  return date >= sendFrom(today) ? { status: 'to_send', assumed: false } : { status: 'sent', assumed: true };
}

export function shopHeldFor(record) {
  if (record?.status === 'Delivery Issue') return SHOP_PROBLEM_LINE;
  if (record?.status !== 'Not Sent') return record?.status || '';
  const picked = NOT_SENT_REASONS.find((r) => r.code !== 'other' && (record.issue_reason === r.label || String(record.issue_reason || '').startsWith(`${r.label}:`)));
  return picked?.label || '';
}

export function dispatchStateFor(wh, asOf) {
  const { today } = windowFor(asOf);
  const records = new Map(Store.listDispatches(wh.name).map((d) => [d.order_number, d]));
  return (v) => {
    const record = records.get(v.externalKey) || null;
    const state = statusOf(v.date, record, today);
    return { ...state, ...marks(record), heldFor: state.status === 'not_sent' ? shopHeldFor(record) : '' };
  };
}

function marks(record) {
  return {
    packed: record?.status === 'Packed', delivered: record?.status === 'Delivered',
    canUndo: isMark(record) || record?.status === 'Packed',
    rawStatus: record?.status || '',
    vehicleNumber: record?.vehicle_number || '', transporterName: record?.transporter_name || '', lrNumber: record?.lr_number || '',
    nag: record?.nag ?? null, freightAmount: record?.freight_amount ?? null, freightPayer: record?.freight_payer || '', station: record?.freight_station || '',
    city: record?.city || '',
    note: record?.delivery_note || '', markedBy: isMark(record) ? (record.dispatcher || '') : '', markedAt: isMark(record) ? record.updated_at : '',
  };
}

function itemsByVoucher(wh, ids) {
  const out = new Map();
  if (!ids.size) return out;
  for (const it of wh.items) {
    if (!ids.has(it.voucherId)) continue;
    const list = out.get(it.voucherId) || [];
    list.push({ name: it.name, qty: round2(Math.abs(num(it.qty))), unit: it.unit || '', amount: round2(it.amountGross ?? it.mag ?? 0) });
    out.set(it.voucherId, list);
  }
  return out;
}

const isBill = (v) => v.cls === 'SALES' && !!v.externalKey && v.mag >= MIN_AMOUNT && !!v.date;

export function listBills(whs, { asOf, search = '', status = '', from: fromDay = '', to: toDay = '' } = {}) {
  const { today, from: windowFrom } = windowFor(asOf);
  const day = (x) => (/^\d{4}-?\d{2}-?\d{2}$/.test(String(x || '')) ? String(x).replace(/-/g, '') : '');
  const from = day(fromDay) || windowFrom;
  const until = day(toDay) && day(toDay) < today ? day(toDay) : today;
  const salesmanOf = salesmanLookup(whs);
  const rows = [];
  for (const wh of whs) {
    const records = new Map(Store.listDispatches(wh.name).map((d) => [d.order_number, d]));
    const holds = holdIndex(wh.name);
    const held = (v) => NOT_SENT.has(records.get(v.externalKey)?.status);
    const picked = wh.vouchers.filter((v) => isBill(v) && ((v.date >= from && v.date <= until) || held(v)) && matchesSearch(search, v.party, v.no, v.type));
    const lines = itemsByVoucher(wh, new Set(picked.map((v) => v.id)));
    for (const v of picked) {
      const record = records.get(v.externalKey) || null;
      const state = statusOf(v.date, record, today);
      const items = lines.get(v.id) || [];
      const hold = state.status === 'sent' ? null : holdForParty(wh.name, v.party, v.no, holds);
      rows.push({
        firm: wh.name, key: v.externalKey, no: v.no, type: v.type, date: v.date, party: v.party, narration: v.narration || '',
        salesman: salesmanOf(wh.name, v.party), amount: round2(v.mag), itemCount: items.length, qty: qtyOf(items),
        ...state, ...marks(record),
        sentOn: state.status === 'sent' && !state.assumed ? indiaYmd(record?.dispatched_at || (record?.status === 'Delivered' ? '' : record?.updated_at)) : '',
        ...(hold ? { paymentHold: hold } : {}),
        items: state.status === 'sent' ? undefined : items,
      });
    }
  }
  rows.sort((a, b) => (a.date === b.date ? a.party.localeCompare(b.party) : a.date < b.date ? 1 : -1));
  return withRows({ today, from, sendFrom: sendFrom(today), sendDays: SEND_DAYS, windowDays: WINDOW_DAYS, reasons: NOT_SENT_REASONS }, rows, status);
}

/** Tally bills with transport typed on them, for the Transport list. */
export function transportBills(whs, { asOf } = {}) {
  const { today } = windowFor(asOf);
  const salesmanOf = salesmanLookup(whs);
  const rows = [];
  for (const wh of whs) {
    const records = new Map(Store.listDispatches(wh.name).filter((d) => d.transporter_name || d.lr_number || d.bilty_number || d.vehicle_number).map((d) => [d.order_number, d]));
    if (!records.size) continue;
    for (const v of wh.vouchers) {
      const d = isBill(v) ? records.get(v.externalKey) : null;
      if (!d) continue;
      const sent = statusOf(v.date, d, today).status === 'sent';
      rows.push({
        source: 'tally', bill: true, firm: wh.name, orderNumber: v.externalKey, orderVoucherNo: v.no, orderDate: v.date,
        retailer: v.party, salesman: salesmanOf(wh.name, v.party), status: sent && !SENT.has(d.status) ? 'Dispatched' : d.status,
        transporterName: d.transporter_name || '', station: d.freight_station || '', city: d.city || '', nag: d.nag ?? null,
        lrNumber: d.lr_number || '', biltyNumber: d.bilty_number || '', vehicleNumber: d.vehicle_number || '',
        transportDate: d.transport_date || '', expectedDeliveryDate: d.expected_delivery_date || '',
        dispatchedAt: d.dispatched_at || '', lastSentAt: '', deliveredAt: d.delivered_at || '',
      });
    }
  }
  return rows.sort((a, b) => (a.orderDate < b.orderDate ? 1 : -1));
}

export function withRows(base, rows, status = '') {
  const today = base.today;
  const of = (s) => rows.filter((r) => r.status === s);
  const money = (list) => round2(list.reduce((a, r) => a + r.amount, 0));
  const toSend = of('to_send'); const notSent = of('not_sent'); const sent = of('sent');
  const sentToday = sent.filter((r) => r.sentOn === today);
  return {
    ...base,
    counts: {
      toSend: toSend.length, toSendValue: money(toSend),
      notSent: notSent.length, notSentValue: money(notSent),
      sent: sent.length, sentValue: money(sent), sentAssumed: sent.filter((r) => r.assumed).length,
      sentToday: sentToday.length, sentTodayValue: money(sentToday),
      packed: toSend.filter((r) => r.packed).length,
    },
    rows: status ? rows.filter((r) => r.status === status) : rows,
  };
}

function indiaYmd(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)).replace(/-/g, '');
}

function findBill(whs, key) {
  for (const wh of whs) {
    for (const v of wh.vouchers) if (v.externalKey === key && isBill(v)) return { wh, bill: v, kind: 'bill' };
    for (const b of (wh.optionalBills || [])) if (b.externalKey === key) return { wh, bill: b, kind: 'order' };
  }
  return null;
}

export function billDetail(whs, { key, asOf } = {}) {
  if (!key) return { ok: false, error: 'Which bill? A bill key is required.' };
  const found = findBill(whs, key);
  if (!found) return { ok: false, error: 'This bill is no longer in Tally.' };
  const { wh, bill, kind } = found;
  const items = kind === 'order' ? bill.items : (itemsByVoucher(wh, new Set([bill.id])).get(bill.id) || []);
  const base = {
    ok: true, kind, firm: wh.name, key, no: bill.no, type: bill.type, date: bill.date, party: bill.party,
    salesman: salesmanLookup(whs)(wh.name, bill.party),
    amount: round2(kind === 'order' ? bill.amount : bill.mag), itemCount: items.length, qty: qtyOf(items), items,
  };
  if (kind === 'order') return base;
  const record = Store.getDispatch(wh.name, key);
  const state = statusOf(bill.date, record, windowFor(asOf).today);
  const hold = state.status === 'sent' ? null : holdForParty(wh.name, bill.party, bill.no);
  return { ...base, ...state, ...marks(record), ...(hold ? { paymentHold: hold } : {}) };
}

/** Transport typed on a bill. A missing field is left alone; an empty one clears what is saved. */
function typedTransport({ vehicleNumber, transporterName, station, city, lrNumber, nag, freightAmount, freightPayer, note }, now) {
  const given = {};
  const put = (field, value, read) => {
    if (value === undefined) return;
    const empty = String(value ?? '').trim() === '';
    if (!empty) given[field] = read(value);
    else if (String(now?.[field] ?? '') !== '') given[field] = null;
  };
  const words = (max) => (v) => String(v).trim().slice(0, max);
  put('vehicle_number', vehicleNumber, (v) => words(40)(v).toUpperCase());
  put('transporter_name', transporterName, words(120));
  put('freight_station', station, words(80));
  put('city', city, words(80));
  put('lr_number', lrNumber, words(60));
  put('delivery_note', note, words(500));
  put('nag', nag, (v) => Math.round(plainNumber(v)) || null);
  put('freight_amount', freightAmount, (v) => round2(plainNumber(v)));
  put('freight_payer', freightPayer, words(20));
  if (given.freight_station && !given.city && !now?.city) given.city = given.freight_station;
  return given;
}

export function markBill(whs, { key, sent, packed, reasonCode, note, vehicleNumber, transporterName, station, city, lrNumber, nag, freightAmount, freightPayer, author, asOf, role, overrideReason } = {}) {
  if (!key) return { ok: false, error: 'Which bill? A bill key is required.' };
  const found = findBill(whs, key);
  if (!found || found.kind !== 'bill') return { ok: false, error: 'Only a regular bill in Tally can be marked sent or not sent.' };
  const { wh, bill } = found;
  const items = itemsByVoucher(wh, new Set([bill.id])).get(bill.id) || [];
  const seed = { orderVoucherNo: bill.no, retailer: bill.party, salesman: salesmanLookup(whs)(wh.name, bill.party), totalQty: qtyOf(items), source: 'tally' };
  const clean = (value, max) => String(value || '').trim().slice(0, max);
  const now = Store.getDispatch(wh.name, key);
  const delivered = now?.status === 'Delivered';
  const bad = transportProblem({ vehicle_number: vehicleNumber, transporter_name: transporterName, freight_station: station, city, lr_number: lrNumber, nag, freight_amount: freightAmount, freight_payer: freightPayer, delivery_note: note });
  if (bad) return { ok: false, badInput: true, error: bad };
  const given = typedTransport({ vehicleNumber, transporterName, station, city, lrNumber, nag, freightAmount, freightPayer, note }, now);
  if (delivered && !(sent && Object.keys(given).length)) return { ok: false, badInput: true, error: 'This bill is marked delivered. Undo that first.' };
  if ((packed || sent) && statusOf(bill.date, now, windowFor(asOf).today).status !== 'sent') {
    const stop = dispatchHoldStop({ firm: wh.name, orderNumber: bill.no, party: bill.party, role, author, overrideReason, action: 'pack or send it' });
    if (stop) return stop;
  }
  let result;
  if (packed && !sent) {
    if (now && SENT.has(now.status)) return { ok: false, error: 'This bill is already marked sent.' };
    result = Store.updateDispatch(wh.name, key, { status: 'Packed', dispatcher: clean(author, 160), issue_reason: '', author }, seed);
  } else if (sent) {
    if (['transporter_name', 'freight_station', 'nag', 'freight_amount', 'freight_payer'].some((k) => k in given)) {
      const all = { ...now, ...given };
      const rf = all.transporter_name ? rateAndFreight(all.transporter_name, all.nag, all.freight_amount ?? null, all.freight_payer, all.freight_station || '', wh.name, bill.party) : {};
      if (rf.rate != null) { given.freight_rate = rf.rate; given.freight_bilty = rf.bilty || 0; }
      else if ('transporter_name' in given && now?.freight_rate != null) { given.freight_rate = null; given.freight_bilty = null; }
      if (all.freight_amount == null && rf.freight != null && !('freight_amount' in given)) given.freight_amount = rf.freight;
    }
    result = Store.updateDispatch(wh.name, key, {
      ...(delivered ? {} : { status: 'Dispatched', dispatcher: clean(author, 160), issue_reason: '' }),
      // Adding transport to a bill already sent must not move the day it went.
      ...(!delivered && now && SENT.has(now.status) ? { dispatched_at: now.dispatched_at || now.updated_at } : {}),
      ...given,
      author,
    }, seed);
  } else {
    if (!REASON_LABEL.has(reasonCode)) return { ok: false, error: 'Pick why it did not go.' };
    if (reasonCode === 'other' && !clean(note, 400)) return { ok: false, error: 'Write what held it back.' };
    const reason = [REASON_LABEL.get(reasonCode), clean(note, 400)].filter(Boolean).join(': ');
    result = Store.updateDispatch(wh.name, key, { status: 'Not Sent', dispatcher: clean(author, 160), issue_reason: reason, delivery_note: '', author }, seed);
  }
  if (!result?.ok) return result || { ok: false, error: 'That did not save. Try again.' };
  Store.rememberBillMark(wh.name, key, now, clean(author, 160));
  return billDetail(whs, { key, asOf });
}

/** Undo the last mark on a Tally bill (sent, not sent, packed or delivered). */
export function undoMark(whs, { key, author, asOf } = {}) {
  if (!key) return { ok: false, error: 'Which bill? A bill key is required.' };
  const found = findBill(whs, key);
  if (!found || found.kind !== 'bill') return { ok: false, error: 'This bill is no longer in Tally.' };
  const result = Store.undoBillMark(found.wh.name, key, String(author || '').slice(0, 160));
  return result.ok ? billDetail(whs, { key, asOf }) : result;
}
