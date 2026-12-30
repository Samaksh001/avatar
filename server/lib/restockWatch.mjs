import { inOneSave, openMetaDb } from './metaDbRuntime.mjs';
import { normName, round2 } from './util.mjs';

export const WINDOW_DAYS = 30;
export const STALE_MS = 24 * 3600_000;
export const REPEAT_MS = 7 * 24 * 3600_000;
const OPEN = new Set(['Shortage Pending', 'Follow-up Required']);

let ready = false;
function db() {
  const d = openMetaDb();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS restock_item_seen (
      firm TEXT NOT NULL, item_norm TEXT NOT NULL, qty REAL NOT NULL, at TEXT NOT NULL,
      PRIMARY KEY (firm, item_norm))`);
    d.exec(`CREATE TABLE IF NOT EXISTS restock_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL, order_number TEXT NOT NULL, item_name TEXT NOT NULL,
      stock_qty REAL, notified_at TEXT NOT NULL, notified_ms INTEGER NOT NULL,
      UNIQUE (firm, order_number, item_name, notified_ms))`);
    ready = true;
  }
  return d;
}

const ymd = (v) => String(v || '').replace(/\D/g, '').slice(0, 8);
function istYmd(ms) { return new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10).replace(/-/g, ''); }
function ymdMinusDays(ymdStr, days) {
  const d = new Date(Date.UTC(+ymdStr.slice(0, 4), +ymdStr.slice(4, 6) - 1, +ymdStr.slice(6, 8)) - days * 86_400_000);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}
const qtyText = (q) => String(round2(Number(q) || 0)).replace(/\.0+$/, '');

export function arrivedTimes() {
  return new Map(db().prepare('SELECT firm, order_number o, item_name i, MAX(notified_at) at FROM restock_alerts GROUP BY 1,2,3').all().map((r) => [`${r.firm}::${r.o}::${r.i}`, r.at]));
}
const waiting = (r) => Number(r.leftQty ?? r.shortageQty) || 0; 
const billName = (r) => r.orderVoucherNo || '';

export function runRestockWatch({ firm, now = Date.now(), deps }) {
  const wh = deps.warehouse;
  if (!wh || !Array.isArray(wh.stockSummary)) return { skipped: 'no_book' };
  const syncedMs = Date.parse(wh.lastSyncedAt || '');
  if (!Number.isFinite(syncedMs) || now - syncedMs > STALE_MS) return { skipped: 'stale_tally' };

  const from = ymdMinusDays(istYmd(now), WINDOW_DAYS);
  const lines = (deps.shortages || []).filter((r) => OPEN.has(r.recoveryStatus || 'Shortage Pending')
    && waiting(r) > 0.001 && ymd(r.orderDate) >= from);
  if (!lines.length) return { checked: 0, alerts: 0 };

  const stockOf = new Map();
  for (const s of wh.stockSummary) stockOf.set(normName(s.name), s);
  const byItem = new Map();
  for (const r of lines) {
    const k = normName(r.itemName);
    if (!byItem.has(k)) byItem.set(k, []);
    byItem.get(k).push(r);
  }

  const d = db();
  const getSeen = d.prepare('SELECT qty FROM restock_item_seen WHERE firm=? AND item_norm=?');
  const putSeen = d.prepare('INSERT INTO restock_item_seen (firm,item_norm,qty,at) VALUES (?,?,?,?) ON CONFLICT(firm,item_norm) DO UPDATE SET qty=excluded.qty, at=excluded.at');
  const lastAlert = d.prepare('SELECT MAX(notified_ms) m FROM restock_alerts WHERE firm=? AND order_number=? AND item_name=?');
  const addAlert = d.prepare('INSERT OR IGNORE INTO restock_alerts (firm,order_number,item_name,stock_qty,notified_at,notified_ms) VALUES (?,?,?,?,?,?)');
  const at = new Date(now).toISOString();
  let alerts = 0; let notFound = 0; let baselined = 0;

  const risen = [];
  inOneSave(d, () => {
    for (const [key, rows] of byItem) {
      const stock = stockOf.get(key);
      if (!stock) { notFound += 1; continue; } 
      const qty = round2(deps.sellable(wh, stock.name, stock.closingQty));
      const seen = getSeen.get(firm, key);
      const was = Number(seen?.qty) || 0;
      if (seen && qty > 0 && qty > was) { risen.push({ key, rows, stock, qty, was }); continue; }
      putSeen.run(firm, key, qty, at);
      if (!seen) baselined += 1; 
    }
  });

  for (const { key, rows, stock, qty, was } of risen) {
    putSeen.run(firm, key, qty, at);

    const due = rows.filter((r) => was <= 0 || (was < waiting(r) && qty >= waiting(r))).sort((a, b) => (ymd(a.orderDate) < ymd(b.orderDate) ? -1 : 1))
      .filter((r) => { const m = lastAlert.get(firm, r.orderNumber, r.itemName)?.m; return !m || now - m >= REPEAT_MS; });
    if (!due.length) continue;

    const byUser = new Map();
    for (const r of due) {
      let ids = [];
      try { ids = deps.usersFor(firm, r.retailer, r.salesman) || []; } catch { ids = []; }
      for (const id of (ids.length ? ids : ['Admin'])) {
        if (!byUser.has(id)) byUser.set(id, []);
        byUser.get(id).push(r);
      }
    }
    for (const [userId, mine] of byUser) {
      const shops = mine.map((r) => `${r.retailer} (${qtyText(waiting(r))}${billName(r) ? `, bill ${billName(r)}` : ''})`);
      const list = shops.slice(0, 5).join(', ') + (shops.length > 5 ? ` +${shops.length - 5} more` : '');
      const message = `${stock.name}: ${qtyText(qty)} now in stock. Short for ${mine.length === 1 ? 'your shop' : `${mine.length} of your shops`}: ${list}. Get the bill completed.`;
      const n = { module: 'Dispatch', title: `Back in stock: ${stock.name}`, message, entityType: 'shortage', entityId: `${firm}::${mine[0].orderNumber}::${mine[0].itemName}`, priority: 'Normal', firm, party: mine.length === 1 ? mine[0].retailer : undefined };
      try { deps.notify(userId === 'Admin' ? { ...n, roleTarget: 'Admin' } : { ...n, userId }); } catch {  }
    }
    {
      const all = due.map((r) => `${r.retailer} (${qtyText(waiting(r))}${billName(r) ? `, bill ${billName(r)}` : ''})`);
      const total = qtyText(due.reduce((a, r) => a + waiting(r), 0));
      const message = `${stock.name}: ${qtyText(qty)} now in stock, ${total} waiting for ${due.length === 1 ? 'this shop' : `${due.length} short bills`}: ${all.slice(0, 8).join(', ')}${all.length > 8 ? ` +${all.length - 8} more` : ''}. Complete the ${due.length === 1 ? 'bill' : 'bills'}.`;
      try { deps.notify({ module: 'Dispatch', title: `Back in stock, to bill: ${stock.name}`, message, entityType: 'shortage', entityId: `${firm}::${due[0].orderNumber}::${due[0].itemName}`, priority: 'Normal', firm, party: due.length === 1 ? due[0].retailer : undefined, roleTarget: 'Accountant' }); } catch {  }
    }
    for (const r of due) addAlert.run(firm, r.orderNumber, r.itemName, qty, at, now);
    alerts += due.length;
  }
  return { checked: byItem.size, alerts, notFound, baselined };
}

export function listRestockAlerts(limit = 50) {
  return db().prepare('SELECT * FROM restock_alerts ORDER BY id DESC LIMIT ?').all(limit);
}
