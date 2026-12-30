import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { loadSettings } from '../config.mjs';
import { dispatchStateFor } from './billFlow.mjs';

export const LINK = { daysAfter: 20, minShare: 0.5, sureShare: 0.8, lookbackDays: 45, everyMs: 10 * 60_000, minGapMs: 30_000, settleMs: 3_000, watchMs: 5_000 };
const LINKABLE = ['Approved', 'Partially Approved', 'Sent to Dispatch', 'Dispatched', 'Delivered'];

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS order_bill_links (
    order_id INTEGER NOT NULL,
    company TEXT NOT NULL,
    bill_key TEXT NOT NULL,
    bill_no TEXT,
    bill_date TEXT,
    bill_amount REAL,
    items_matched INTEGER,
    items_in_order INTEGER,
    main INTEGER NOT NULL DEFAULT 0,
    sure TEXT NOT NULL,
    linked_at TEXT NOT NULL,
    first_linked_at TEXT,
    PRIMARY KEY (order_id, bill_key)
  );
  CREATE INDEX IF NOT EXISTS idx_order_bill_links_order ON order_bill_links(order_id);`);
  const cols = db.prepare('PRAGMA table_info(order_bill_links)').all().map((c) => c.name);
  if (!cols.includes('first_linked_at')) db.exec('ALTER TABLE order_bill_links ADD COLUMN first_linked_at TEXT');
}
function meta() { const db = openMetaDb(); ensureSchemaOnce(db, ensureSchema); return db; }

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ymd8 = (v) => String(v || '').replace(/[^0-9]/g, '').slice(0, 8);
function addDays8(d8, n) {
  const t = Date.UTC(+d8.slice(0, 4), +d8.slice(4, 6) - 1, +d8.slice(6, 8)) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
}

export function matchBills(orderItems, bills) {
  const want = new Set(orderItems.map(norm).filter(Boolean));
  if (!want.size || !bills.length) return null;
  const scored = bills.map((b) => {
    let hit = 0; for (const w of want) if (b.items.has(w)) hit++;
    const onlyOurs = b.items.size > 0 && [...b.items].every((i) => want.has(i));
    return { ...b, hit, onlyOurs };
  }).filter((b) => b.hit > 0);
  const main = scored.filter((b) => b.hit / want.size >= LINK.minShare)
    .sort((a, b) => b.hit - a.hit || String(a.date).localeCompare(String(b.date)))[0];
  if (!main) return null;
  const extra = scored.filter((b) => b !== main && b.onlyOurs);
  const covered = new Set();
  for (const b of [main, ...extra]) for (const w of want) if (b.items.has(w)) covered.add(w);
  const share = covered.size / want.size;
  return { main, extra, matched: covered.size, of: want.size, sure: share >= LINK.sureShare ? 'sure' : 'likely' };
}

let mirrorOverride = null; 
export function _setMirrorForTests(fn) { mirrorOverride = fn || null; }
export function mirrorPaths() {
  if (mirrorOverride) return null;
  let root = '';
  try { root = loadSettings()?.dataPath || ''; } catch {  }
  root ||= process.env.AVATAR_DATA_PATH || '';
  const out = new Map();
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = path.join(root, e.name, 'avatar-sync.db');
      if (!fs.existsSync(p)) continue;
      let name = e.name;
      try { name = JSON.parse(fs.readFileSync(path.join(root, e.name, 'company.json'), 'utf-8')).companyName || name; } catch {  }
      out.set(name, p);
    }
  } catch {  }
  return out;
}

function shopBills(db, party, from8) {
  const rows = db.prepare(`
    SELECT id, external_key, voucher_number, voucher_date, abs(amount) amount
    FROM vouchers
    WHERE party_ledger_name = ? AND voucher_date >= ? AND voucher_date <= ?
      AND voucher_type LIKE '%sale%' AND voucher_type NOT LIKE '%order%'
      AND voucher_type NOT LIKE '%return%' AND voucher_type NOT LIKE '%credit%'
      AND IFNULL(is_deleted, 0) = 0 AND IFNULL(is_cancelled, 'No') <> 'Yes' AND IFNULL(is_optional, 'No') <> 'Yes'
      AND external_key IS NOT NULL`).all(party, from8, addDays8(from8, LINK.daysAfter));
  const itemsOf = db.prepare('SELECT item_name FROM voucher_items WHERE voucher_id = ?');
  return rows.map((r) => ({ key: r.external_key, no: r.voucher_number, date: r.voucher_date, amount: r.amount, items: new Set(itemsOf.all(r.id).map((x) => norm(x.item_name))) }));
}

const companyOf = (o) => o.tally_company_name || o.firm || '';

export function computeLinks({ now = Date.now(), metaDb = null, companies = null } = {}) {
  const m = metaDb || meta();
  const since = new Date(now - LINK.lookbackDays * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
  const marks = LINKABLE.map(() => '?').join(',');
  const only = companies ? new Set(companies) : null;
  const orders = m.prepare(`SELECT id, order_number, firm, tally_company_name, retailer_ledger_name, order_date FROM orders
    WHERE status IN (${marks}) AND REPLACE(order_date, '-', '') >= ? ORDER BY order_date, id`).all(...LINKABLE, since)
    .filter((o) => !only || only.has(companyOf(o)));
  const paths = mirrorPaths();
  const open = new Map();
  const dbFor = (company) => {
    if (open.has(company)) return open.get(company);
    const p = mirrorOverride ? mirrorOverride(company) : paths.get(company);
    let db = null;
    try { if (p) db = new Database(p, { readonly: true, fileMustExist: true }); } catch { db = null; }
    open.set(company, db);
    return db;
  };
  const itemsOf = m.prepare('SELECT stock_item_name, ordered_qty, approved_qty FROM order_items WHERE order_id = ?');
  const report = { orders: orders.length, linked: 0, sure: 0, likely: 0, noBill: 0, noCopy: 0 };
  const results = [];
  try {
    const claims = new Map(); 
    for (const o of orders) {
      const company = companyOf(o);
      const db = dbFor(company);
      if (!db) { report.noCopy++; continue; }
      const all = itemsOf.all(o.id);
      const anyApproved = all.some((i) => Number(i.approved_qty) > 0);
      const lines = all.filter((i) => Number(anyApproved ? i.approved_qty : i.ordered_qty) > 0).map((i) => i.stock_item_name);
      const bills = shopBills(db, o.retailer_ledger_name || '', ymd8(o.order_date));
      results.push({ o, company, lines, bills });
    }
    for (const r of results) {
      r.match = matchBills(r.lines, r.bills);
      if (!r.match) continue;
      const c = claims.get(r.match.main.key);
      if (!c || r.match.main.hit > c.hit) claims.set(r.match.main.key, { orderId: r.o.id, hit: r.match.main.hit });
    }
    const takenByOther = (key, orderId) => claims.has(key) && claims.get(key).orderId !== orderId;
    for (const r of results) {
      if (!r.match) continue;
      if (takenByOther(r.match.main.key, r.o.id)) {
        r.match = matchBills(r.lines, r.bills.filter((b) => !takenByOther(b.key, r.o.id)));
        if (r.match) claims.set(r.match.main.key, { orderId: r.o.id, hit: r.match.main.hit });
      }
    }
    for (const r of results) if (r.match) r.match.extra = r.match.extra.filter((b) => !takenByOther(b.key, r.o.id));
    for (const r of results) { if (!r.match) report.noBill++; else { report.linked++; report[r.match.sure]++; } }
  } finally {
    for (const db of open.values()) try { db?.close(); } catch {  }
  }
  return { report, results };
}

export function refreshLinks(now = Date.now(), { companies = null } = {}) {
  const { report, results } = computeLinks({ now, companies });
  const m = meta();
  {
    const at = new Date(now).toISOString();
    const old = m.prepare('SELECT bill_key, first_linked_at, linked_at FROM order_bill_links WHERE order_id = ?');
    const del = m.prepare('DELETE FROM order_bill_links WHERE order_id = ?');
    const ins = m.prepare(`INSERT INTO order_bill_links (order_id, company, bill_key, bill_no, bill_date, bill_amount, items_matched, items_in_order, main, sure, linked_at, first_linked_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    m.transaction(() => {
      for (const r of results) {
        const first = new Map(old.all(r.o.id).map((x) => [x.bill_key, x.first_linked_at || x.linked_at]));
        del.run(r.o.id);
        if (!r.match) continue;
        for (const b of [r.match.main, ...r.match.extra]) {
          ins.run(r.o.id, r.company, b.key, b.no, b.date, b.amount, r.match.matched, r.match.of, b === r.match.main ? 1 : 0, r.match.sure, at, first.get(b.key) || at);
        }
      }
    })();
  }
  return report;
}

export function linksFor(orderIds) {
  const ids = [...new Set(orderIds.map(Number).filter(Number.isFinite))];
  const out = new Map();
  if (!ids.length) return out;
  const rows = meta().prepare(`SELECT * FROM order_bill_links WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY main DESC, bill_date`).all(...ids);
  for (const r of rows) { const l = out.get(r.order_id) || []; l.push(r); out.set(r.order_id, l); }
  return out;
}

const AFTER_APPROVAL = ['Approved', 'Partially Approved', 'Sent to Dispatch', 'Dispatched', 'Delivered'];
const STEP = { approved: 1, in_tally: 2, billed: 3, packed: 4, sent: 5, delivered: 6 };

export function progressOf(order, links, stateOf) {
  const status = String(order.status || '');
  if (!AFTER_APPROVAL.includes(status)) return null;
  const main = (links || []).find((l) => l.main) || null;
  if (main) {
    const st = stateOf(main.company)({ externalKey: main.bill_key, date: main.bill_date });
    const bill = { no: main.bill_no, date: main.bill_date, amount: main.bill_amount, more: (links.length - 1) || 0 };
    const sure = main.sure;
    const base = { bill, sure, transporter: st.transporterName || '', lr: st.lrNumber || '', vehicle: st.vehicleNumber || '' };
    const record = st.markedBy ? st : null;
    if (st.status === 'sent' && st.delivered) return { ...base, step: STEP.delivered, key: 'delivered', label: 'Delivered' };
    if (st.status === 'sent') return { ...base, step: STEP.sent, key: 'sent', label: st.assumed ? 'Sent (not marked by dispatch)' : 'Sent', marked: !!record };
    if (st.status === 'not_sent') return { ...base, step: STEP.billed, key: 'not_sent', label: `Bill made, not sent yet${st.reason ? ` (${st.reason})` : ''}` };
    if (st.packed) return { ...base, step: STEP.packed, key: 'packed', label: 'Packed' };
    return { ...base, step: STEP.billed, key: 'billed', label: 'Bill made' };
  }
  if (order.tally_export_status === 'Exported') return { step: STEP.in_tally, key: 'in_tally', label: 'In Tally', voucher: order.tally_voucher_number || '' };
  if (order.tally_export_status === 'Queued') return { step: STEP.approved, key: 'sending', label: 'Approved, sending to Tally' };
  if (order.tally_export_status === 'Failed') return { step: STEP.approved, key: 'approved', label: 'Approved, office is entering it in Tally' };
  return { step: STEP.approved, key: 'approved', label: 'Approved' };
}

export function progressForOrders(orders, asOf = new Date()) {
  const links = linksFor(orders.map((o) => o.id));
  const states = new Map();
  const stateOf = (company) => {
    if (!states.has(company)) {
      const f = dispatchStateFor({ name: company }, asOf);
      states.set(company, (bill) => {
        const s = f({ externalKey: bill.externalKey, date: bill.date });
        return { ...s, delivered: s.status === 'sent' && s.rawStatus === 'Delivered' };
      });
    }
    return states.get(company);
  };
  const out = new Map();
  for (const o of orders) {
    try { out.set(o.id, progressOf(o, links.get(o.id), stateOf)); } catch { out.set(o.id, null); }
  }
  return out;
}

export const WAITING_KEYS = ['approved', 'sending', 'in_tally'];
export function progressRows(orders) {
  const list = (orders || []).filter(Boolean);
  if (!list.length) return [];
  const prog = progressForOrders(list);
  return list.map((o) => ({ id: o.id, status: o.status, progress: prog.get(o.id) || null }));
}
export function idsFrom(q) {
  return [...new Set(String(q || '').split(',').map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
}

export function createRelinker({ run, minGapMs = LINK.minGapMs, settleMs = LINK.settleMs, now = () => Date.now(),
  setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (t) => clearTimeout(t),
  onError = (e) => console.error(`order bill links: ${e?.message || e}`) } = {}) {
  const pending = new Set();
  let all = false; let timer = null; let running = false; let lastStart = -Infinity; let runs = 0;
  function schedule() {
    if (timer || running || (!all && !pending.size)) return;
    const wait = Math.max(settleMs, lastStart + minGapMs - now());
    timer = setTimer(fire, wait);
    timer?.unref?.();
  }
  async function fire() {
    timer = null;
    if (running) return;
    const companies = all ? null : [...pending];
    all = false; pending.clear();
    running = true; lastStart = now(); runs++;
    try { await run(companies); } catch (e) { onError(e); } finally { running = false; }
    schedule();
  }
  return {
    touch(company) { if (company) { pending.add(company); schedule(); } },
    touchAll() { all = true; schedule(); },
    stop() { if (timer) clearTimer(timer); timer = null; pending.clear(); all = false; },
    get state() { return { running, waiting: !!timer, pending: all ? null : [...pending], runs, lastStart }; },
  };
}

export function createCopyWatcher({ list = mirrorPaths, statFn = (p) => fs.statSync(p), onChange, relistMs = 60_000 } = {}) {
  const seen = new Map();
  let names = null; let listedAt = -Infinity;
  const sigOf = (p) => {
    let main = 'none'; let wal = 'none';
    try { const s = statFn(p); main = `${s.mtimeMs}:${s.size}`; } catch {  }
    try { const s = statFn(`${p}-wal`); if (s.size > 0) wal = `${s.mtimeMs}:${s.size}`; } catch {  }
    return `${main}|${wal}`;
  };
  return {
    check(nowMs = Date.now()) {
      if (!names || nowMs - listedAt >= relistMs) { names = list() || new Map(); listedAt = nowMs; }
      for (const [company, p] of names) {
        const sig = sigOf(p);
        const before = seen.get(p);
        seen.set(p, sig);
        if (before !== undefined && before !== sig) onChange(company);
      }
    },
  };
}

let timer = null;
export function startLinker() {
  if (timer || process.env.NODE_ENV === 'test') return;
  const relinker = createRelinker({
    run: (companies) => {
      const t0 = Date.now();
      const r = refreshLinks(Date.now(), { companies });
      const ms = Date.now() - t0;
      if (ms > 5_000) console.warn(`order bill links: ${companies ? companies.join(', ') : 'all companies'} took ${ms} ms (${r.orders} orders)`);
    },
  });
  const watcher = createCopyWatcher({ onChange: (company) => relinker.touch(company) });
  setTimeout(() => relinker.touchAll(), 60_000).unref?.();
  timer = setInterval(() => relinker.touchAll(), LINK.everyMs);
  timer.unref?.();
  const look = () => { try { watcher.check(Date.now()); } catch (e) { console.error(`order bill links watch: ${e?.message || e}`); } };
  look();
  setInterval(look, LINK.watchMs).unref?.();
}
