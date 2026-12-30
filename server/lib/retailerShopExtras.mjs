import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { openMetaDb } from './metaDbRuntime.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import * as CreditStore from './creditControlStore.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { ofShop } from './complaintCompany.mjs';
import { shopCancelReason, shopProblem, shopClosingNote } from './shopReads.mjs';
import { businessDetailsFor } from './invoiceLetterhead.mjs';
import { getWarehouse, isShop } from './warehouseRuntime.mjs';
import { PHOTO_DIR } from './retailerPhotos.mjs';
import { normName, round2, indiaIsoDate, todayIndiaYmd } from './util.mjs';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(round2(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
const titleName = (s) => String(s || '').split(/[-(]/)[0].trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

const OFFICE_NAMES = /^(admin|administrator|avatar|diag-script|system)$/i;
export function orderExtras(id) {
  const o = OrderStore.getOrder(id);
  if (!o) return { placedBy: '', reason: '' };
  const by = String(o.created_by || '').trim();
  let placedBy = '';
  if (by && !/^retailer/i.test(by)) {
    const salesman = titleName(o.salesman);
    if (salesman && normName(titleName(by)) === normName(salesman)) placedBy = `Placed by your salesman ${salesman}`;
    else if (OFFICE_NAMES.test(by)) placedBy = salesman ? `Placed by Avatar for salesman ${salesman}` : 'Placed by Avatar';
    else placedBy = `Placed by ${titleName(by) || 'Avatar'}`;
  }
  const cancelled = /reject|cancel/i.test(String(o.status || ''));
  const reason = cancelled ? shopCancelReason(o) : '';
  return { placedBy, reason, changedAt: o.updated_at || o.created_at || '' };
}

let complaintSchemaReady = false;
export function shopComplaints(acc, stageOf, extrasFor = null, books = null) {
  if (!complaintSchemaReady) { try { CustomerOps.listComplaintEvents(SERVICE_COMMON_FIRM, 0); complaintSchemaReady = true; } catch { return []; } }
  const d = openMetaDb();
  const rows = ofShop(d.prepare(`SELECT c.*, s.ledger_name AS centre_name, s.contact_name AS centre_contact, s.phone AS centre_phone, s.city AS centre_city
    FROM service_complaints c LEFT JOIN service_centres s ON s.id = c.service_centre_id
    WHERE c.firm = ? AND c.archived_at IS NULL ORDER BY c.updated_at DESC`).all(SERVICE_COMMON_FIRM).filter((c) => c.retailer_ledger_name), acc, books);
  if (!rows.length) return [];
  let extra = () => ({});
  if (typeof extrasFor === 'function') { try { extra = extrasFor(rows) || extra; } catch {  } }
  const events = new Map();
  const ids = rows.map((c) => c.id);
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400);
    for (const e of d.prepare(`SELECT complaint_id, event_type, to_status, actor_name, created_at FROM complaint_events WHERE complaint_id IN (${part.map(() => '?').join(',')}) ORDER BY created_at, id`).all(...part)) {
      if (!events.has(e.complaint_id)) events.set(e.complaint_id, []);
      events.get(e.complaint_id).push(e);
    }
  }
  return rows.map((c) => {
    const warranty = /^Warranty claim:\s*/.test(c.issue_text || '');
    const stage = stageOf(c.status);
    const evs = events.get(c.id) || [];
    const closed = ['Resolved', 'Not accepted', 'Cancelled'].includes(stage);
    const createdBy = evs.find((e) => e.event_type === 'created')?.actor_name;
    const steps = [];
    for (const e of evs) {
      const on = indiaIsoDate(e.created_at);
      if (e.event_type === 'created') steps.push({ on, text: 'Received by Avatar' });
      else if (e.event_type === 'centre_assigned') steps.push({ on, text: c.centre_name ? `Given to ${c.centre_name}` : 'Given to a service centre' });
      else if (e.event_type === 'completed') steps.push({ on, text: 'Closed by the service centre' });
      else if (e.to_status && /status|visit/.test(e.event_type)) {
        const st = stageOf(e.to_status);
        if (st && st !== steps[steps.length - 1]?.stage) steps.push({ on, text: st, stage: st });
      }
    }
    return {
      ...extra(c),
      reference: c.reference, kind: warranty ? 'warranty' : 'complaint', product: c.product_name || '',
      problem: shopProblem(c, createdBy), billNo: c.invoice_number || '',
      stage, date: indiaIsoDate(c.created_at), updated: indiaIsoDate(c.updated_at),
      centre: c.centre_name || '', centrePhone: c.centre_phone || '', centreCity: c.centre_city || '', centreContact: c.centre_contact || '',
      technician: c.assigned_technician || '',
      visitOn: indiaIsoDate(c.visit_scheduled_at), dueBy: closed ? '' : indiaIsoDate(c.sla_due_at),
      closedOn: closed ? indiaIsoDate(c.closed_at || c.completed_at || c.resolved_at || c.updated_at) : '',
      closingNote: closed ? shopClosingNote(c) : '',
      steps: steps.map(({ on, text }) => ({ on, text })),
    };
  });
}

let marksReady = false;
function marksDb() {
  const d = openMetaDb();
  if (!marksReady) {
    d.exec(`CREATE TABLE IF NOT EXISTS retailer_news_marks (
      account_id INTEGER NOT NULL, item TEXT NOT NULL, state TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (account_id, item))`);
    marksReady = true;
  }
  return d;
}
const lastNewsRun = new Map(); 
const ORDER_NEWS = {
  Confirmed: (o) => o.partConfirmed ? [`Order ${o.number}: part confirmed`, `${o.partConfirmed.got} of ${o.partConfirmed.asked} pieces · ${inr(o.total)}${o.plusGst ? ' + GST' : ''}. Avatar has confirmed only this part and will bill and send it.`] : [`Order ${o.number} confirmed`, `${itemsText(o)}. Avatar has confirmed it and will bill and send it.`],
  Dispatched: (o) => [`Order ${o.number} sent`, `${itemsText(o)}. It is on its way. See Orders > Updates for the transport.`],
  Problem: (o) => [`Order ${o.number}: delivery problem`, `${itemsText(o)}. The office is sorting it out.`],
  Delivered: (o) => [`Order ${o.number} delivered`, `${itemsText(o)}.`],
  Cancelled: (o) => [`Order ${o.number} cancelled`, o.reason ? `Reason: ${o.reason}` : 'Avatar cancelled this order. Chat with Avatar to know more.'],
};
const itemsText = (o) => `${o.items?.length || 0} ${(o.items?.length || 0) === 1 ? 'item' : 'items'} · ${inr(o.total)}${o.plusGst ? ' + GST' : ''}`;
const COMPLAINT_NEWS = {
  'Being worked on': (c) => [`Complaint ${c.reference}: being worked on`, c.centre ? `${c.centre}${c.centrePhone ? ` (${c.centrePhone})` : ''} is handling it.` : `Avatar is working on your ${c.product || 'complaint'}.`],
  'Visit planned': (c) => [`Complaint ${c.reference}: visit planned`, c.visitOn ? `The service centre will come on ${c.visitOn.split('-').reverse().join('-')}.` : 'The service centre will visit your shop.'],
  'Waiting for a part': (c) => [`Complaint ${c.reference}: waiting for a part`, `${c.product || 'Your product'}: the part is being arranged.`],
  'Replacement being arranged': (c) => [`Complaint ${c.reference}: replacement being arranged`, `${c.product || 'Your product'} will be replaced.`],
  Resolved: (c) => [`Complaint ${c.reference} resolved`, c.closingNote || `${c.product || 'Your complaint'} is settled.`],
  'Not accepted': (c) => [`Complaint ${c.reference} not accepted`, c.closingNote || 'Chat with Avatar to know why.'],
};
export function refreshShopNews(acc, { orders, complaints, notify }) {
  const t = Date.now();
  if (t - (lastNewsRun.get(acc.id) || 0) < 60_000) return 0;
  lastNewsRun.set(acc.id, t);
  const d = marksDb();
  orders = typeof orders === 'function' ? orders() : orders;
  complaints = typeof complaints === 'function' ? complaints() : complaints;
  const marks = new Map(d.prepare('SELECT item, state FROM retailer_news_marks WHERE account_id = ?').all(acc.id).map((r) => [r.item, r.state]));
  const firstLook = marks.size === 0;
  const recent = (iso) => iso && t - new Date(iso).getTime() < 2 * 864e5;
  const news = [];
  const seen = [];
  for (const o of orders || []) {
    const key = `order:${o.id}`;
    const was = marks.get(key);
    if (was === o.stage) continue;
    seen.push([key, o.stage]);
    const make = o.stage === 'Dispatched' && o.dispatch?.status === 'Delivery Issue' ? ORDER_NEWS.Problem : ORDER_NEWS[o.stage];
    if (was == null && !firstLook && o.stage === 'Under review') news.push({ at: o.changedAt, title: `Order ${o.number} received`, body: `${itemsText(o)}${o.placedBy ? ` · ${o.placedBy}` : ''}. Avatar will check and confirm it.`, link: '/r/orders?tab=orders' });
    else if (make && (!firstLook || recent(o.changedAt))) { const [title, body] = make(o); news.push({ at: o.changedAt, title, body, link: '/r/orders?tab=orders' }); }
  }
  for (const c of complaints || []) {
    const key = `complaint:${c.reference}`;
    const was = marks.get(key);
    if (was === c.stage) continue;
    seen.push([key, c.stage]);
    const make = COMPLAINT_NEWS[c.stage];
    if (make && was != null) { const [title, body] = make(c); news.push({ title, body, link: '/r/help' }); }
    else if (make && firstLook && c.stage === 'Resolved' && recent(`${c.closedOn}T12:00:00+05:30`)) { const [title, body] = make(c); news.push({ title, body, link: '/r/help' }); }
  }
  if (!seen.length) return 0;
  const at = new Date().toISOString();
  const put = d.prepare('INSERT INTO retailer_news_marks (account_id, item, state, updated_at) VALUES (?,?,?,?) ON CONFLICT(account_id, item) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at');
  d.transaction(() => { for (const [k, s] of seen) put.run(acc.id, k, s, at); })();
  const send = firstLook ? news.slice(0, 3) : news.slice(0, 10);
  for (const n of send) { try { notify(n.title, n.body, n.link); } catch {  } }
  return send.length;
}

export function withPaidState(acc, rows, owed) {
  let wh = null;
  try { wh = getWarehouse(acc.firm); } catch { return rows; }
  const mine = normName(acc.ledger);
  const mineBills = (wh?.vouchers || []).filter((v) => v.cls === 'SALES' && v.partyNorm === mine)
    .sort((a, b) => (a.date === b.date ? Number(b.id) - Number(a.id) : a.date < b.date ? 1 : -1));
  let left = Math.max(0, round2(Number(owed) || 0));
  const due = new Map();
  for (const v of mineBills) {
    const amt = round2(Math.abs(Number(v.mag) || 0));
    const d = Math.min(amt, left);
    due.set(v.id, round2(d));
    left = round2(left - d);
  }
  return rows.map((b) => ({ ...b, due: due.has(b.id) ? due.get(b.id) : 0 }));
}

const decodeNote = (s) => String(s || '').replace(/&#13;|&#10;/g, ' ');
export function entryKind(narration, type = '') {
  const n = `${decodeNote(narration)} ${type}`;
  if (/scheme|coupon/i.test(n)) return 'scheme';
  if (/transfer/i.test(n)) return 'transfer';
  if (/freight|tempo|cartage|transport/i.test(n)) return 'freight';
  if (/\bcd\b|cash discount|discount/i.test(n)) return 'discount';
  if (/diff|old list|\brate\b|\bnet\b|\brlp\b|\blp\b/i.test(n)) return 'rate';
  return '';
}
export function markStatement(st, whs) {
  if (!st?.lines) return st;
  const byName = new Map((whs || []).map((w) => [w.name, w]));
  for (const l of st.lines) {
    const v = byName.get(l.firm)?.voucherById?.get(l.voucherId);
    const kind = v ? entryKind(v.narration, l.voucherType) : '';
    if (kind) l.kind = kind;
  }
  return st;
}

export const UPI_MAX = 100000;
export async function payInfo(acc, { company, shop, balance, amount, asOf }) {
  let biz = {};
  try { biz = businessDetailsFor(getWarehouse(acc.firm)); } catch { biz = {}; }
  const want = Number(amount);
  const asked = round2(Number.isFinite(want) && want > 0 ? want : Math.max(0, Number(balance) || 0));
  const amt = Math.min(asked, UPI_MAX);
  const payee = biz.payee || company || '';
  let upi = null;
  if (biz.upi) {
    const enc = encodeURIComponent;
    const link = `upi://pay?pa=${biz.upi}&pn=${enc(payee.slice(0, 50))}${amt > 0 ? `&am=${amt.toFixed(2)}` : ''}&cu=INR&tn=${enc(`Payment from ${shop}`.slice(0, 50))}`;
    let qr = '';
    try { qr = await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 1, width: 260 }); } catch { qr = ''; }
    upi = { id: biz.upi, payee, link, qr };
  }
  const bank = biz.account && biz.ifsc ? { payee, bankName: biz.bankName || '', account: biz.account, ifsc: biz.ifsc } : null;
  return {
    ok: true, amount: amt, balance: round2(Number(balance) || 0), company,
    upiMax: UPI_MAX, capped: asked > UPI_MAX ? asked : 0,
    asOf: asOf || '',
    upi, bank,
    contact: { phone: biz.phone || '', mobile: biz.mobile || '', email: biz.email || '', whatsapp: biz.whatsapp || '' },
  };
}
export function officeWhatsApp(acc, fromSettings) {
  const set = String(fromSettings || '').replace(/\D/g, '');
  if (set) return set;
  try { return String(businessDetailsFor(getWarehouse(acc.firm)).whatsapp || '').replace(/\D/g, ''); } catch { return ''; }
}

export function shopPromises(acc) {
  const mine = normName(acc.ledger);
  const today = todayIndiaYmd();
  const same = isShop(acc.firm, acc.ledger); 
  return (CreditStore.listPromises(acc.firm) || []).filter((p) => same(p.retailer_ledger_name)).slice(0, 40).map((p) => {
    const fromApp = /^retailer:/.test(String(p.requested_by || ''));
    const due = String(p.promise_date || '').slice(0, 10);
    const paid = round2(Number(p.fulfilled_amount) || 0);
    let status = 'Waiting';
    if (/reject/i.test(p.approval_status || '')) status = 'Not accepted';
    else if (p.promise_status === 'Fulfilled') status = 'Kept';
    else if (p.promise_status === 'Partially Fulfilled') status = `Part paid (${inr(paid)})`;
    else if (p.promise_status === 'Failed') status = 'Not kept';
    else if (/cancel/i.test(p.promise_status || '')) status = 'Cancelled';
    else if (due && due.replace(/-/g, '') < today) status = 'Date passed';
    return {
      id: p.id, amount: round2(Number(p.promise_amount) || 0), date: due, status, paid,
      madeBy: fromApp ? 'you' : 'your salesman', made: indiaIsoDate(p.created_at),
      note: fromApp ? String(p.promise_note || '').replace(/^From the retailer app:?\s*/, '') : '',
    };
  });
}

export function resolveOurItem(text, names) {
  const typed = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!typed) return { item: '', words: '' };
  const list = [...names];
  if (list.includes(typed)) return { item: typed, words: '' };
  const n = normName(typed);
  const same = list.find((x) => normName(x) === n);
  if (same) return { item: same, words: '' };
  const words = n.split(/[^a-z0-9.]+/).filter(Boolean);
  const hits = words.length ? list.filter((x) => { const h = normName(x); return words.every((w) => h.includes(w)); }) : [];
  return hits.length === 1 ? { item: hits[0], words: '' } : { item: '', words: typed };
}

const FILES = path.join(PHOTO_DIR, 'files');
const exists = new Map(); 
export function livePhoto(src) {
  if (!src || typeof src !== 'string' || !src.startsWith('/rp/')) return src || null;
  const hit = exists.get(src);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.ok ? src : null;
  let ok = false;
  try { ok = fs.statSync(path.join(FILES, decodeURIComponent(src.slice(4).split('?')[0]))).isFile(); } catch { ok = false; }
  exists.set(src, { ok, at: Date.now() });
  if (exists.size > 20000) exists.clear();
  return ok ? src : null;
}
let learnCache = { src: null, body: null };
export function learnForShop(pack) {
  if (!pack) return pack;
  if (learnCache.src === pack && learnCache.at && Date.now() - learnCache.at < 10 * 60_000) return learnCache.body;
  const fams = (pack.families || []).map((f) => ({
    ...f, image: livePhoto(f.image), gallery: (Array.isArray(f.gallery) ? f.gallery : []).filter((g) => livePhoto(g)),
  }));
  const body = { ...pack, families: fams };
  learnCache = { src: pack, body, at: Date.now() };
  return body;
}
