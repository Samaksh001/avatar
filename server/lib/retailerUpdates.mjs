import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { normName, round2, indiaYmdOf } from './util.mjs';
import { shopNames } from './warehouseRuntime.mjs';

export const KINDS = { order: 'Order', billed: 'Billed', dispatched: 'Dispatched', payment: 'Payment received', replacement: 'Replacement', note: 'Note' };

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS retailer_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      ledger TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT,
      ref TEXT,
      event_date TEXT,
      source TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_retailer_updates_shop ON retailer_updates(firm, ledger);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const ymdOf = (v) => String(v || '').slice(0, 10).replace(/-/g, '');

export function postUpdate(u, { source = 'staff', by } = {}) {
  const firm = clean(u.firm, 120); const ledger = clean(u.ledger, 200);
  const kind = KINDS[u.kind] ? u.kind : null;
  const title = clean(u.title, 100); const body = clean(u.body, 600);
  if (!firm || !ledger) return { ok: false, status: 400, error: 'firm and ledger are required' };
  if (!kind) return { ok: false, status: 400, error: `kind must be one of ${Object.keys(KINDS).join(', ')}` };
  if (!title) return { ok: false, status: 400, error: 'title is required' };
  const date = ymdOf(u.date) || indiaYmdOf();
  const r = db().prepare('INSERT INTO retailer_updates (firm, ledger, kind, title, body, ref, event_date, source, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(firm, ledger, kind, title, body || null, clean(u.ref, 80) || null, date, source, by || null, new Date().toISOString());
  return { ok: true, id: Number(r.lastInsertRowid) };
}
export function postedFor(firms, ledger) {
  const set = firms instanceof Set ? firms : new Set([firms]);
  const q = db().prepare('SELECT * FROM retailer_updates WHERE ledger = ? COLLATE NOCASE ORDER BY event_date DESC, id DESC LIMIT 200');
  const names = [...new Set([...set].flatMap((f) => shopNames(f, ledger)))];
  return names.flatMap((n) => q.all(n)).filter((r) => set.has(r.firm));
}
export function postedToday(source) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  return db().prepare('SELECT COUNT(*) n FROM retailer_updates WHERE source = ? AND created_at >= ?').get(source, start.toISOString()).n;
}

export const money = (n) => { const v = round2(Math.abs(Number(n) || 0)); return `₹${v.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`; };
const itemCount = (n) => `${n} ${n === 1 ? 'item' : 'items'}`;

export function buildFeed({ orders = [], bills = [], dispatch = [], receipts = [], replacements = [], complaints = [], posted = [] }, { sinceYmd } = {}) {
  const out = [];
  const push = (e) => { if (!sinceYmd || (e.date || '') >= sinceYmd) out.push(e); };
  for (const o of orders) {
    if (o.stage === 'Draft') continue;
    const stage = o.orderStage || o.stage;
    push({ kind: 'order', date: ymdOf(o.date), title: `Order ${o.number || ''} ${stage === 'Under review' ? 'received' : stage.toLowerCase()}`.replace(/\s+/g, ' ').trim(), body: [`${itemCount(o.items?.length || 0)} · ${money(o.total)}`, o.placedBy, stage === 'Cancelled' && o.reason ? `Reason: ${o.reason}` : ''].filter(Boolean).join(' · '), ref: o.number, status: stage });
  }
  for (const b of bills) push({ kind: 'billed', date: ymdOf(b.date), title: `Billed: ${b.no}`, body: money(b.amount), ref: b.no, billId: b.id });
  for (const d of dispatch) {
    const date = ymdOf(d.lastSentAt || d.dispatchedAt || d.transportDate || d.orderDate);
    const how = [d.transporterName && `by ${d.transporterName}`, d.lrNumber && `LR ${d.lrNumber}`, d.vehicleNumber && `vehicle ${d.vehicleNumber}`].filter(Boolean).join(' · ');
    const part = (d.dispatchedQty || 0) > 0 && (d.pendingQty || 0) > 0;
    const toCome = part ? toComeText(d) : '';
    const no = d.orderVoucherNo || d.orderNumber;
    const exp = ymdOf(d.expectedDeliveryDate);
    const expected = exp && (!date || exp >= date) ? d.expectedDeliveryDate : null;
    if (d.status === 'Delivery Issue') push({ kind: 'dispatched', date: d.updatedAt ? indiaYmdOf(d.updatedAt) : date, title: `Delivery problem: ${no}`, body: ['The office is sorting it out', how, toCome && `Still to come: ${toCome}`].filter(Boolean).join(' · '), ref: no });
    else if (d.status === 'Delivered') push({ kind: 'dispatched', date: ymdOf(d.deliveredAt) || date, title: part ? `Delivered in part: ${no}` : `Delivered: ${no}`, body: [how, toCome && `Still to come: ${toCome}`].filter(Boolean).join(' · ') || null, ref: no });
    else if (/dispatch|transport/i.test(d.status || '') && (d.transporterName || d.lrNumber || d.dispatchedAt)) push({ kind: 'dispatched', date, title: part ? `Part sent: ${no}` : `Dispatched: ${no}`, body: [part && d.statusLine, how, toCome && `Still to come: ${toCome}`].filter(Boolean).join(' · ') || null, ref: no, lr: d.lrNumber || null, transporter: d.transporterName || null, expected });
  }
  for (const r of receipts) push({ kind: 'payment', date: r.date, title: `Payment received: ${money(r.amount)}`, body: r.no ? `Receipt ${r.no}` : null, ref: r.no });
  for (const c of replacements) push({ kind: 'replacement', date: ymdOf(c.updated_at || c.created_at), title: `Replacement ${c.reference}: ${String(c.status || '').toLowerCase()}`, body: c.requested_item_name || c.product_name || null, ref: c.reference, status: c.status });
  for (const c of complaints) {
    const closed = ['Resolved', 'Not accepted', 'Cancelled'].includes(c.stage);
    const by = [c.centre, c.technician].filter(Boolean).join(', ');
    push({ kind: 'complaint', date: ymdOf(closed ? c.closedOn || c.updated : c.updated || c.date), title: `Complaint ${c.reference}: ${String(c.stage || '').toLowerCase()}`, body: [c.product, closed ? c.closingNote : by && `with ${by}`].filter(Boolean).join(' · ') || null, ref: c.reference, status: c.stage });
  }
  for (const p of posted) push({ kind: p.kind, date: p.event_date, title: p.title, body: p.body, ref: p.ref, posted: true });
  return out.sort((a, b) => (b.date || '').localeCompare(a.date || '') || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)).slice(0, 150);
}
const KIND_ORDER = ['payment', 'dispatched', 'billed', 'order', 'complaint', 'replacement', 'note'];
function toComeText(d) {
  const items = Array.isArray(d.items) ? d.items : [];
  const owed = items.filter((x) => (x.leftQty || 0) > 0);
  if (!owed.length) return d.leftText || '';
  return owed.slice(0, 4).map((x) => `${x.leftQty}${x.unit ? ` ${x.unit}` : ''} ${x.name}`).join(', ') + (owed.length > 4 ? ` and ${owed.length - 4} more` : '');
}
