
const CLOSED = ['Rejected', 'Cancelled'];
const NEEDS_APPROVAL = ['Submitted', 'Shortage Pending'];
const BEFORE_DISPATCH = ['Submitted', 'Payment Hold', 'Shortage Pending', 'Approved', 'Partially Approved'];
const AFTER_APPROVAL = ['Approved', 'Partially Approved', 'Sent to Dispatch', 'Dispatched', 'Delivered'];

export const WORKLIST_KEYS = Object.freeze(['approve', 'hold', 'tally', 'today']);

export function indiaDay(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '');
}

export function isHeld(order) {
  if (!order || CLOSED.includes(order.status)) return false;
  if (order.status === 'Payment Hold') return true;
  return !!order.hold && BEFORE_DISPATCH.includes(order.status);
}

const tallyState = (o) => String(o?.tally_export_status || '');

/** Approved here and not in Tally: queued, refused, or never sent. Once a bill is made, or it has left, there is nothing to send. */
export function notInTally(order) {
  if (!order || !AFTER_APPROVAL.includes(order.status)) return false;
  if (['Queued', 'Failed'].includes(tallyState(order))) return true;
  if (tallyState(order) === 'Exported' || ['Dispatched', 'Delivered'].includes(order.status)) return false;
  return !order.billMade && !['billed', 'packed', 'not_sent', 'sent', 'delivered'].includes(order.progress?.key);
}
export function worklistOf(order, todayYmd = indiaDay(new Date())) {
  if (!order || order.readOnly || CLOSED.includes(order.status)) return [];
  const out = [];
  if (isHeld(order)) out.push('hold');
  else if (NEEDS_APPROVAL.includes(order.status)) out.push('approve');
  else if (notInTally(order)) out.push('tally');
  if (AFTER_APPROVAL.includes(order.status) && order.approved_at && indiaDay(order.approved_at) === todayYmd) out.push('today');
  return out;
}

export function worklistCounts(rows, todayYmd = indiaDay(new Date())) {
  const out = { approve: 0, hold: 0, tally: 0, today: 0 };
  for (const r of rows || []) for (const k of worklistOf(r, todayYmd)) out[k] += 1;
  return out;
}

const isToMatch = (it) => String(it?.stock_item_name || '').startsWith('To match: ');
export function lineChecks(items) {
  const out = { lines: 0, noProduct: 0, noRate: 0, short: 0, doubleCheck: 0 };
  const asked = new Map();
  for (const it of items || []) asked.set(it.stock_item_name, (asked.get(it.stock_item_name) || 0) + (Number(it.ordered_qty) || 0));
  for (const it of items || []) {
    out.lines += 1;
    if (isToMatch(it)) out.noProduct += 1;
    else if (!(Number(it.rate) > 0)) out.noRate += 1;
    if (it.available_stock != null && asked.get(it.stock_item_name) > Number(it.available_stock)) out.short += 1;
    if (/Check: |AI checker: not sure|AI checker: this line was missing/.test(String(it.note || ''))) out.doubleCheck += 1;
  }
  return out;
}

export function lineCheckWords(c) {
  if (!c) return [];
  const n = (k, one, many) => (c[k] ? `${c[k]} ${c[k] === 1 ? one : many}` : '');
  return [n('noProduct', 'no product', 'no product'), n('noRate', 'no rate', 'no rate'), n('short', 'short', 'short'), n('doubleCheck', 'to double-check', 'to double-check')].filter(Boolean);
}

export function plainStatus(order) {
  if (!order) return { text: '', tone: 'ink' };
  const s = String(order.status || '');
  const t = tallyState(order);
  if (order.readOnly) return { text: 'Typed in Tally', tone: 'ink' };
  if (s === 'Rejected') return { text: 'Rejected', tone: 'ink' };
  if (s === 'Cancelled') return { text: 'Cancelled', tone: 'ink' };
  if (isHeld(order)) return { text: order.hold?.kind === 'shop' ? 'Shop on payment hold' : 'On payment hold', tone: 'bad' };
  if (s === 'Draft') return { text: 'Draft, not sent for approval', tone: 'ink' };
  if (s === 'Submitted') return { text: 'Waiting for approval', tone: 'accent' };
  if (s === 'Shortage Pending') return { text: 'Short in stock, waiting', tone: 'warn' };
  if (t === 'Failed') return { text: 'Tally refused it', tone: 'bad' };
  if (t === 'Queued') return { text: 'Sending to Tally', tone: 'warn' };
  const p = order.progress;
  if (p && p.key && p.key !== 'approved') {
    const words = { sending: 'Sending to Tally', in_tally: 'In Tally', billed: 'Bill made', packed: 'Packed', not_sent: 'Bill made, not sent', sent: 'Sent', delivered: 'Delivered' };
    return { text: words[p.key] || p.label || s, tone: p.key === 'not_sent' ? 'warn' : 'ok' };
  }
  if (t === 'Exported') return { text: 'In Tally', tone: 'ok' };
  if (s === 'Dispatched') return { text: 'Sent', tone: 'ok' };
  if (s === 'Delivered') return { text: 'Delivered', tone: 'ok' };
  const part = s === 'Partially Approved' ? 'Part approved' : 'Approved';
  return { text: `${part}, not in Tally yet`, tone: 'ok' };
}

export function twinGap(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m < 1) return 'under a minute';
  if (m < 90) return `${m} minute${m === 1 ? '' : 's'}`;
  return `${Math.round(m / 60)} hours`;
}

export function nextStep(order, { canApprove = true } = {}) {
  if (!order || order.readOnly || CLOSED.includes(order.status)) return '';
  const s = String(order.status || '');
  const t = tallyState(order);
  if (isHeld(order)) return canApprove && (s === 'Payment Hold' || order.hold?.kind === 'order') ? 'Release hold' : 'Wait for payment';
  if (s === 'Draft') return 'Send for approval';
  if (!canApprove) return '';
  if (s === 'Submitted') return 'Approve';
  if (s === 'Shortage Pending') return 'Approve when stock comes';
  if (t === 'Failed') return 'Send to Tally again';
  if (t === 'Queued') return 'Wait for Tally';
  if (notInTally(order)) return 'Send to Tally';
  return '';
}
