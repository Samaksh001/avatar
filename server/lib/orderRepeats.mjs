import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS order_requests (
      request_key TEXT PRIMARY KEY,
      order_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

export function requestKey({ requestId, createdBy }) {
  const id = String(requestId || '');
  return /^[A-Za-z0-9_-]{8,80}$/.test(id) ? `${createdBy || ''}|${id}` : null;
}
export function contentOf({ firm, retailerLedgerName, items }) {
  const lines = (items || []).map((it) => [String(it.stockItemName || ''), Number(it.quantity) || 0, Number(it.rate) || 0]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  return JSON.stringify([firm, retailerLedgerName, lines]);
}
export function firstRequest(key) {
  if (!key) return null;
  return db().prepare('SELECT order_id, content FROM order_requests WHERE request_key = ?').get(key) || null;
}
export function rememberRequest(orderDb, key, orderId, content) {
  if (key) orderDb.prepare('INSERT OR REPLACE INTO order_requests (request_key, order_id, content, created_at) VALUES (?,?,?,?)').run(key, orderId, content, new Date().toISOString());
}

export const TWIN_HOURS = 24;
const WAITING = ['Draft', 'Submitted', 'Payment Hold', 'Shortage Pending'];
const same = (r) => `${r.firm}\u0001${r.retailer_ledger_name}`;

export function attachTwins(rows) {
  const open = (rows || []).filter((r) => r && !r.readOnly && typeof r.id === 'number' && WAITING.includes(r.status) && Date.parse(r.created_at));
  if (!open.length) return rows;
  const span = TWIN_HOURS * 36e5;
  const from = new Date(Math.min(...open.map((r) => Date.parse(r.created_at))) - span).toISOString();
  const others = db().prepare(`SELECT id, order_number, firm, retailer_ledger_name, status, created_at FROM orders
    WHERE created_at >= ? AND status NOT IN ('Rejected','Cancelled') ORDER BY created_at`).all(from);
  const byShop = new Map();
  for (const o of others) { const k = same(o); if (!byShop.has(k)) byShop.set(k, []); byShop.get(k).push(o); }
  const lines = db().prepare('SELECT stock_item_name AS n, ordered_qty AS q FROM order_items WHERE order_id = ?');
  const seen = new Map();
  const linesOf = (id) => {
    if (!seen.has(id)) seen.set(id, JSON.stringify(lines.all(id).map((l) => `${l.n}\u0001${Number(l.q)}`).sort()));
    return seen.get(id);
  };
  for (const r of open) {
    const at = Date.parse(r.created_at);
    const hit = (byShop.get(same(r)) || [])
      .filter((o) => o.id !== r.id && Math.abs(Date.parse(o.created_at) - at) <= span && linesOf(o.id) !== '[]' && linesOf(o.id) === linesOf(r.id))
      .sort((a, b) => Math.abs(Date.parse(a.created_at) - at) - Math.abs(Date.parse(b.created_at) - at))[0];
    if (hit) r.twin = { id: hit.id, orderNumber: hit.order_number, status: hit.status, minutesApart: Math.round(Math.abs(Date.parse(hit.created_at) - at) / 6e4) };
  }
  return rows;
}
