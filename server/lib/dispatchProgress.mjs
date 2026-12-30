import { round2 } from './util.mjs';

export const SENT_STATUSES = ['Partially Dispatched', 'Dispatched', 'In Transport', 'Delivered'];
const ON_ROAD = ['Dispatched', 'In Transport'];
const TRANSPORT_FIELDS = ['transporter_name', 'lr_number', 'bilty_number', 'vehicle_number', 'driver_name'];

const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export const APP_KEY_PREFIX = 'APP-';
export function appOrderNumber(key) {
  const s = String(key || '');
  return s.startsWith(APP_KEY_PREFIX) ? s.slice(APP_KEY_PREFIX.length) : '';
}
export function packedQtyOf(d) {
  return n(d?.packed_qty) || (d?.packed_at ? n(d.total_qty) || n(d.dispatched_qty) : 0);
}

export function unitWord(unit) {
  const s = String(unit || '').trim();
  if (!s) return '';
  if (/^(pcs?|pces?|pieces?|nos?|no\.?)$/i.test(s)) return 'pc';
  return s;
}
function fmtQty(q) { return Number.isInteger(q) ? q.toLocaleString('en-IN') : String(round2(q)); }

export function qtyText(lines, field) {
  const m = new Map();
  for (const l of lines || []) {
    const q = n(l[field]);
    if (q <= 0.0001) continue;
    const u = unitWord(l.unit);
    m.set(u, round2((m.get(u) || 0) + q));
  }
  if (!m.size) return '0';
  return [...m.entries()].map(([u, q]) => `${fmtQty(q)}${u ? ` ${u}` : ''}`).join(' + ');
}
const oneUnit = (lines) => new Set((lines || []).map((l) => unitWord(l.unit))).size <= 1;

export function mergeItems(orderItems, records, dispatch) {
  const byKey = new Map((records || []).map((r) => [String(r.item_key), r]));
  const byName = new Map((records || []).map((r) => [String(r.item_name), r]));
  const total = round2((orderItems || []).reduce((a, i) => a + n(i.orderedQty), 0));
  const d = dispatch || {};
  const sentTotal = n(d.dispatched_qty);
  const recorded = (records || []).reduce((a, r) => a + n(r.sent_qty), 0);
  let mode = 'records';
  if (sentTotal > recorded + 0.001) mode = sentTotal >= total - 0.001 ? 'all' : 'unknown';
  else if (!(records || []).length) mode = [...ON_ROAD, 'Delivered'].includes(d.status) ? 'all' : 'none';
  const only = mode === 'unknown' && (orderItems || []).length === 1;
  const items = (orderItems || []).map((it) => {
    const rec = mode === 'records' || mode === 'unknown' ? (byKey.get(String(it.key)) || byName.get(String(it.name))) : null;
    const orderedQty = round2(n(it.orderedQty));
    const sentQty = mode === 'all' ? orderedQty : only ? round2(Math.min(orderedQty, sentTotal)) : rec ? round2(Math.min(orderedQty, n(rec.sent_qty))) : 0;
    const shortQty = rec ? round2(Math.min(Math.max(0, orderedQty - sentQty), n(rec.short_qty))) : 0;
    return { key: String(it.key), name: it.name, unit: it.unit || '', orderedQty, sentQty, shortQty, leftQty: round2(Math.max(0, orderedQty - sentQty)), shortNote: rec?.short_note || '' };
  });
  return { items, itemsKnown: mode !== 'unknown' || only };
}

export function progressOf(items, d, itemsKnown = true) {
  const dispatch = d || {};
  const orderedQty = round2(items.reduce((a, i) => a + i.orderedQty, 0));
  const sentQty = itemsKnown ? round2(items.reduce((a, i) => a + i.sentQty, 0)) : round2(Math.min(orderedQty, n(dispatch.dispatched_qty)));
  const shortQty = round2(items.reduce((a, i) => a + i.shortQty, 0));
  const leftQty = round2(Math.max(0, orderedQty - sentQty));
  const leftLines = itemsKnown ? items.map((i) => ({ unit: i.unit, q: i.leftQty })) : [];
  const inTotal = (q) => qtyText([{ unit: oneUnit(items) ? items[0]?.unit : '', q }], 'q');
  const out = {
    orderedQty, sentQty, leftQty, shortQty, itemsKnown,
    orderedText: qtyText(items, 'orderedQty'),
    sentText: itemsKnown ? qtyText(items, 'sentQty') : inTotal(sentQty),
    leftText: itemsKnown ? qtyText(leftLines, 'q') : inTotal(leftQty),
    shortText: qtyText(items, 'shortQty'),
    shortItems: items.filter((i) => i.shortQty > 0).map((i) => ({ name: i.name, qty: i.shortQty, unit: unitWord(i.unit) })),
  };
  return { ...out, label: statusLine(dispatch.status || 'Packing Pending', out, dispatch, items) };
}

function partWords(p, items) {
  const single = oneUnit(items);
  const u = single ? unitWord(items[0]?.unit) : '';
  const allShort = p.shortQty > 0 && p.leftQty - p.shortQty <= 0.001;
  const tail = allShort ? `, ${p.shortText} short` : `, ${p.leftText} to come${p.shortQty > 0 ? ` (${p.shortText} short)` : ''}`;
  return single ? `${fmtQty(p.sentQty)} of ${fmtQty(p.orderedQty)}${u ? ` ${u}` : ''}${tail}` : `${p.sentText} sent${tail}`;
}

export function statusLine(status, p, d = {}, items = []) {
  const sentSome = p.sentQty > 0.001;
  const left = p.leftQty > 0.001;
  switch (status) {
    case 'Packing Pending': return p.shortQty > 0 ? `Being packed · ${p.shortText} short` : 'Being packed';
    case 'Packed': return p.shortQty > 0 ? `Packed · ${p.shortText} short` : 'Packed, waiting for transport';
    case 'Partially Dispatched':
    case 'Dispatched':
    case 'In Transport':
      if (sentSome && left) return `Part sent: ${partWords(p, items)}`;
      return 'On the way';
    case 'Delivered': return sentSome && left ? `Delivered: ${partWords(p, items)}` : 'Delivered';
    case 'Delivery Issue': return `Delivery problem${d.issue_reason ? `: ${d.issue_reason}` : ''}`;
    case 'Returned': return 'Returned';
    case 'Cancelled': return 'Cancelled';
    default: return status || 'Being packed';
  }
}

export const SHOP_PROBLEM_LINE = 'Delivery problem, the office is sorting it out';
export function shopStatusLine(status, line) {
  return status === 'Delivery Issue' ? SHOP_PROBLEM_LINE : line || status || '';
}

export function tallyProgress({ items, d, orderDate, today }) {
  const dispatch = d || {};
  const list = items || [];
  const sum = (field) => round2(list.reduce((a, i) => a + n(i[field]), 0));
  const orderedQty = sum('orderedQty');
  const billedQty = sum('billedQty');
  const shortage = sum('shortageQty');
  const part = shortage > 0.001;
  let status = dispatch.status || (String(orderDate) >= String(today) ? 'Packing Pending' : 'Dispatched');
  if (status === 'Dispatched' && part) status = 'Partially Dispatched';
  const dq = n(dispatch.dispatched_qty);
  const typed = dq > 0 && Math.abs(dq - billedQty) > 0.001;
  const gone = dq > 0 || SENT_STATUSES.includes(status);
  const byBill = !typed && gone; 
  const sentQty = typed ? round2(n(dispatch.dispatched_qty)) : byBill ? billedQty : 0;
  const leftQty = typed ? round2(Math.max(0, orderedQty - sentQty)) : byBill ? shortage : orderedQty;
  const p = {
    orderedQty, sentQty, leftQty, shortQty: 0, shortText: '0', itemsKnown: !typed,
    orderedText: qtyText(list, 'orderedQty'), billedText: qtyText(list, 'billedQty'),
    sentText: typed ? fmtQty(sentQty) : byBill ? qtyText(list, 'billedQty') : '0',
    leftText: typed ? fmtQty(leftQty) : byBill ? qtyText(list, 'shortageQty') : qtyText(list, 'orderedQty'),
  };
  const overBilled = list.some((i) => n(i.billedQty) > n(i.orderedQty) + 0.001);
  return { status, orderedQty, billedQty, hasShortage: part, oneUnit: oneUnit(list), overBilled, progress: p, label: statusLine(status, p, dispatch, list) };
}

export function trackerStage(status, p) {
  if (status === 'Delivered') return 'Delivered';
  if (status === 'Cancelled' || status === 'Returned') return 'Cancelled';
  if (status === 'Delivery Issue') return p && p.sentQty > 0 ? 'Dispatched' : 'Confirmed';
  if (SENT_STATUSES.includes(status) || (p && p.sentQty > 0)) return 'Dispatched';
  return 'Confirmed';
}

const ymdOf = (s) => String(s || '').slice(0, 10).replace(/-/g, '');
const hasTransport = (merged) => TRANSPORT_FIELDS.some((k) => String(merged[k] || '').trim()) || merged.freight_payer === 'own';

const TEXT_LIMITS = { transporter_name: ['Transporter', 120], lr_number: ['LR number', 60], bilty_number: ['Bilty number', 60], vehicle_number: ['Vehicle number', 40], driver_name: ['Driver', 80], delivery_note: ['Note', 500], freight_station: ['Station', 80], city: ['City', 80], issue_reason: ['Reason', 500] };
const NUMBER_LIMITS = { nag: ['Nag', 100000], freight_amount: ['Freight', 1e7], freight_rate: ['Rate per nag', 1e6], freight_bilty: ['Bilty charge', 1e6] };
const DATE_FIELDS = { transport_date: 'transport date', expected_delivery_date: 'expected delivery date' };
const PAYER_KEYS = ['we', 'party', 'own'];
export function isRealDay(value) {
  const s = String(value || '');
  if (!/^(\d{8}|\d{4}-\d{2}-\d{2})$/.test(s)) return false;
  const y = s.replace(/-/g, '');
  const d = new Date(Date.UTC(+y.slice(0, 4), +y.slice(4, 6) - 1, +y.slice(6, 8)));
  return +y.slice(0, 4) >= 2000 && +y.slice(0, 4) < 2100 && d.toISOString().slice(0, 10).replace(/-/g, '') === y;
}
/** 1,250 and 1250 are the same amount. */
export const plainNumber = (v) => Number(typeof v === 'string' ? v.replace(/,/g, '') : v);
/** The first thing wrong with typed transport details, in plain words, or ''. Values that are already saved are left alone. */
export function transportProblem(input, saved = {}) {
  for (const [k, v] of Object.entries(input || {})) {
    if (v === undefined || v === null || v === '') continue;
    const text = TEXT_LIMITS[k]; const number = NUMBER_LIMITS[k]; const date = DATE_FIELDS[k];
    if (!text && !number && !date && k !== 'freight_payer') continue;
    if (!['string', 'number'].includes(typeof v)) return `${text?.[0] || number?.[0] || (date ? `The ${date}` : 'Who pays')} must be plain ${number ? 'numbers' : 'text'}.`;
    if (String(v).trim() === '' || String(saved?.[k] ?? '') === String(v).trim()) continue;
    if (text && String(v).trim().length > text[1]) return `${text[0]} is too long. Use ${text[1]} letters or less.`;
    if (number) {
      const num = plainNumber(v);
      if (!Number.isFinite(num) || num < 0) return k === 'nag' ? 'Nag must be a number.' : `${number[0]} must be a number in rupees.`;
      if (k === 'nag' && !Number.isInteger(num)) return 'Nag must be a whole number.';
      if (num >= number[1]) return `${number[0]} is too big. Check the number.`;
    }
    if (date && !isRealDay(String(v).trim())) return `Pick a real ${date}.`;
    if (k === 'freight_payer' && !PAYER_KEYS.includes(String(v).trim())) return 'Pick who pays the freight from the list.';
  }
  return '';
}

export function planSave({ row, items, itemsKnown, cur, input, today, nowIso, author, columns }) {
  const d = cur || {};
  const fields = {};
  const fail = (error) => ({ ok: false, error });
  const allowed = new Set(columns || []);
  const curStatus = d.status || row.status || 'Packing Pending';
  const want = String(input.status || '').trim();

  const TRANSPORT_KEYS = ['transporter_name', 'lr_number', 'bilty_number', 'vehicle_number', 'driver_name', 'transport_date', 'expected_delivery_date', 'delivery_note',
    'nag', 'freight_amount', 'freight_payer', 'freight_rate', 'freight_station', 'freight_bilty', 'city'];
  const bad = transportProblem({ ...(input.transport || {}), ...(input.issueReason !== undefined ? { issue_reason: input.issueReason } : {}), ...(input.note !== undefined ? { delivery_note: input.note } : {}) }, d);
  if (bad) return { ...fail(bad), badInput: true };
  for (const [k, v] of Object.entries(input.transport || {})) {
    if (!TRANSPORT_KEYS.includes(k) || v === undefined) continue;
    if (allowed.size && !allowed.has(k)) continue;
    const val = v === null ? null : typeof v === 'string' ? v.trim() : v;
    if (['nag', 'freight_amount', 'freight_rate', 'freight_bilty'].includes(k)) {
      if (val === '' || val === null) { fields[k] = null; continue; }
      const num = plainNumber(val);
      if (!Number.isFinite(num) || num < 0) return fail(k === 'nag' ? 'Nag must be a number.' : 'Freight must be a number in rupees.');
      fields[k] = k === 'nag' ? Math.round(num) : round2(num);
      continue;
    }
    fields[k] = val;
  }
  if (input.issueReason !== undefined) fields.issue_reason = String(input.issueReason || '').trim();
  if (input.note !== undefined && fields.delivery_note === undefined) fields.delivery_note = String(input.note || '').trim();
  const merged = { ...d, ...fields };

  const exp = ymdOf(fields.expected_delivery_date);
  if (fields.expected_delivery_date && exp !== ymdOf(d.expected_delivery_date)) {
    if (!/^\d{8}$/.test(exp)) return fail('Pick a real expected delivery date.');
    const trn = ymdOf(merged.transport_date);
    if (trn && exp < trn) return fail('Expected delivery can’t be before the transport date.');
    const orderDay = ymdOf(row.orderDate);
    if (orderDay && exp < orderDay) return fail('Expected delivery can’t be before the order date.');
    if (!trn && today && exp < today) return fail('Expected delivery can’t be in the past. Pick today or a later day.');
  }

  const byKey = new Map(items.map((i) => [i.key, { ...i }]));
  let next = items.map((i) => ({ ...i }));
  let itemsTouched = false;
  let oldTotalAfter; 
  if (Array.isArray(input.items) && input.items.length) {
    const given = (v) => v !== undefined && v !== null && v !== '';
    let goingNow = 0;
    for (const patch of input.items) {
      const it = byKey.get(String(patch.key));
      if (!it) return fail('An item on this order has changed. Reload and try again.');
      const now = given(patch.nowQty) ? Number(patch.nowQty) : 0;
      if (!Number.isFinite(now) || now < 0) return fail(`Type a number of 0 or more for ${it.name}.`);
      goingNow = round2(goingNow + now);
      const sent = given(patch.nowQty) ? it.sentQty + now : given(patch.sentQty) ? Number(patch.sentQty) : it.sentQty;
      const short = patch.shortQty === undefined || patch.shortQty === '' ? it.shortQty : Number(patch.shortQty);
      if (!Number.isFinite(sent) || sent < 0 || !Number.isFinite(short) || short < 0) return fail(`Type a number of 0 or more for ${it.name}.`);
      const u = unitWord(it.unit);
      if (sent > it.orderedQty + 0.0001) return fail(`Only ${fmtQty(it.orderedQty)}${u ? ` ${u}` : ''} of ${it.name} were ordered.`);
      if (sent + short > it.orderedQty + 0.0001) return fail(`${it.name}: sent and short together can’t be more than the ${fmtQty(it.orderedQty)}${u ? ` ${u}` : ''} ordered.`);
      it.sentQty = round2(sent); it.shortQty = round2(short);
      if (patch.shortNote !== undefined) it.shortNote = String(patch.shortNote || '').trim();
      byKey.set(it.key, it);
    }
    next = items.map((i) => byKey.get(i.key));
    itemsTouched = true;
    if (!itemsKnown) {
      const sum = (list, field) => round2(list.reduce((a, i) => a + i[field], 0));
      const total = sum(items, 'orderedQty'), before = round2(Math.min(total, n(d.dispatched_qty)));
      const typed = sum(next, 'sentQty');
      const wentBefore = `${fmtQty(before)} of ${fmtQty(total)} went before, and which items was not recorded.`;
      if (goingNow > 0) oldTotalAfter = round2(before + goingNow);
      else if (next.some((i, k) => Math.abs(i.sentQty - items[k].sentQty) > 0.0001)) {
        if (typed < before - 0.0001) return fail(`${wentBefore} Type how much of every item has been sent so far, ${fmtQty(before)} or more in all.`);
        oldTotalAfter = typed;
      } else oldTotalAfter = before;
      const leftNow = round2(total - before);
      if (oldTotalAfter > total + 0.0001) return fail(`${wentBefore} Only ${fmtQty(leftNow)} in all are left to send.`);
      if (oldTotalAfter >= total - 0.0001) next = next.map((i) => ({ ...i, sentQty: i.orderedQty, shortQty: 0 }));
      else if (oldTotalAfter + sum(next, 'shortQty') > total + 0.0001) return fail(`${wentBefore} Only ${fmtQty(round2(total - oldTotalAfter))} in all can be short.`);
    }
  } else if (input.dispatchedQty !== undefined && input.dispatchedQty !== null && input.dispatchedQty !== '') {
    const total = round2(items.reduce((a, i) => a + i.orderedQty, 0));
    const dq = Number(input.dispatchedQty);
    if (!Number.isFinite(dq) || dq < 0) return fail('Type the quantity sent as a number of 0 or more.');
    if (total > 0 && dq > total + 0.0001) return fail(`Only ${fmtQty(total)} were ordered.`);
    if (dq <= 0.0001) { next = items.map((i) => ({ ...i, sentQty: 0, leftQty: i.orderedQty })); itemsTouched = true; }
    else if (total > 0 && dq >= total - 0.0001) { next = items.map((i) => ({ ...i, sentQty: i.orderedQty, shortQty: 0 })); itemsTouched = true; }
    else if (items.length === 1) { next = [{ ...items[0], sentQty: round2(dq), shortQty: Math.min(items[0].shortQty, round2(items[0].orderedQty - dq)) }]; itemsTouched = true; }
    else {
      fields.dispatched_qty = round2(dq);
      fields.pending_qty = round2(Math.max(0, total - dq));
    }
  }

  const sentBefore = itemsKnown ? round2(items.reduce((a, i) => a + i.sentQty, 0)) : round2(n(d.dispatched_qty));
  const sendStatuses = ['Dispatched', 'In Transport', ...(hasTransport(merged) || ON_ROAD.includes(curStatus) ? ['Delivered'] : [])];
  if ((input.sendAll || (sendStatuses.includes(want) && !itemsTouched && sentBefore <= 0.0001 && fields.dispatched_qty === undefined))) {
    next = next.map((i) => ({ ...i, sentQty: round2(Math.max(i.sentQty, i.orderedQty - i.shortQty)) }));
    itemsTouched = true;
    oldTotalAfter = itemsKnown ? undefined : Math.max(sentBefore, round2(next.reduce((a, i) => a + i.sentQty, 0)));
  }
  next = next.map((i) => ({ ...i, leftQty: round2(Math.max(0, i.orderedQty - i.sentQty)), shortQty: round2(Math.min(i.shortQty, Math.max(0, i.orderedQty - i.sentQty))) }));
  const ordered = round2(next.reduce((a, i) => a + i.orderedQty, 0));
  const sentAfter = fields.dispatched_qty !== undefined ? fields.dispatched_qty : oldTotalAfter !== undefined ? oldTotalAfter : itemsTouched ? round2(next.reduce((a, i) => a + i.sentQty, 0)) : sentBefore;
  if (itemsTouched) { fields.dispatched_qty = sentAfter; fields.pending_qty = round2(Math.max(0, ordered - sentAfter)); }
  const left = round2(Math.max(0, ordered - sentAfter));

  let status = want || null;
  if (status === 'Dispatched' && sentAfter > 0 && left > 0.0001) status = 'Partially Dispatched';
  if (status === 'Partially Dispatched' && sentAfter <= 0.0001) return fail('Type how much of each item was sent first.');
  const onlyShortNoted = oldTotalAfter !== undefined && Math.abs(sentAfter - sentBefore) <= 0.0001;
  if (!status && !onlyShortNoted && (itemsTouched || fields.dispatched_qty !== undefined)) {
    if (sentAfter <= 0.0001) {
      if (['Partially Dispatched', 'Dispatched'].includes(curStatus)) status = d.packed_at ? 'Packed' : 'Packing Pending';
    } else if (!['In Transport', 'Delivered', 'Delivery Issue'].includes(curStatus)) {
      status = left > 0.0001 ? 'Partially Dispatched' : 'Dispatched';
    }
  }
  if (status) {
    const VALID = ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport', 'Delivered', 'Returned', 'Delivery Issue', 'Cancelled'];
    if (!VALID.includes(status)) return fail('That status is not one the dispatch list knows.');
    if (['Packing Pending', 'Packed'].includes(status) && status !== curStatus && sentAfter > 0.0001 && left <= 0.0001) {
      return { ...fail('All of this order has gone. If that is wrong press Undo, or set the sent quantity to 0. If the goods came back choose Returned.'), badInput: true };
    }
    if (['Partially Dispatched', 'Dispatched', 'In Transport'].includes(status) && status !== curStatus && !hasTransport(merged)) {
      return fail('Add the transporter, vehicle or LR / bilty number before marking it sent.');
    }
    if (status === 'Delivered' && sentAfter <= 0.0001) return fail('Nothing on this order was sent yet. Add transport details first.');
    if (status === 'Delivery Issue' && !String(merged.issue_reason || '').trim()) {
      if (String(fields.delivery_note || '').trim()) fields.issue_reason = fields.delivery_note;
      else return fail('Say what went wrong, so the office and the salesman know.');
    }
  }

  if (status && status !== curStatus) fields.status = status;
  const finalStatus = fields.status || curStatus;
  if (finalStatus === 'Packed' && !d.packed_at) fields.packed_at = nowIso;
  if (finalStatus === 'Packing Pending' && curStatus !== 'Packing Pending') { fields.packed_at = null; if (!d.packing_started_at) fields.packing_started_at = nowIso; }
  if (sentAfter > sentBefore + 0.0001) {
    fields.last_sent_at = nowIso;
    if (!d.dispatched_at) fields.dispatched_at = nowIso;
    if (!d.packed_at && !fields.packed_at) fields.packed_at = nowIso;
  }
  if (input.packedQty === undefined || input.packedQty === null || input.packedQty === '') {
    if (fields.packed_at === null) fields.packed_qty = 0;
    else if (fields.packed_at || (d.packed_at && itemsTouched)) fields.packed_qty = round2(Math.max(sentAfter, ordered - next.reduce((a, i) => a + i.shortQty, 0)));
  }
  if (sentAfter <= 0.0001 && sentBefore > 0.0001) { fields.dispatched_at = null; fields.last_sent_at = null; }
  if (finalStatus === 'Delivered' && !d.delivered_at) fields.delivered_at = nowIso;
  if (finalStatus !== 'Delivered' && d.delivered_at && fields.status) fields.delivered_at = null;
  if (finalStatus !== 'Delivery Issue' && curStatus === 'Delivery Issue' && fields.status && fields.issue_reason === undefined) fields.issue_reason = '';
  const movedOn = fields.status && ['Packed', 'Partially Dispatched', 'Dispatched', 'In Transport', 'Delivered'].includes(fields.status);
  if (author && (movedOn || sentAfter > sentBefore + 0.0001)) fields.dispatcher = author;
  if (author) fields.last_by = author;

  const before = new Map(items.map((i) => [i.key, i]));
  const shortAdded = itemsTouched ? next.filter((i) => i.shortQty > (before.get(i.key)?.shortQty || 0) + 0.0001).map((i) => ({ name: i.name, qty: i.shortQty, unit: unitWord(i.unit), note: i.shortNote })) : [];
  return { ok: true, fields, itemWrites: itemsTouched ? next : null, nextItems: next, sentBefore, sentAfter, ordered, shortAdded };
}
