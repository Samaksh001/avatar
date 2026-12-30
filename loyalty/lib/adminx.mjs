import { audit, sqlNow, addDays } from './db.mjs';
import { RESULT, httpErr, makeBatch, pointsFor, effective, effectiveAll, coverOf } from './rules.mjs';
import { settings } from './db.mjs';
import { picFor } from './looks.mjs';

const MEMBER = "COALESCE(NULLIF(u.name,''), NULLIF(u.shop_name,''), 'Member')";
const DISTRICT = (u = 'u') => `COALESCE(json_extract(CASE WHEN json_valid(${u}.profile) THEN ${u}.profile END, '$.district'), '')`;
const shown = (p) => (/^(bi-|deleted-)/.test(p || '') ? '' : p || '');
import { RESULT_LABEL } from './resultLabels.mjs';
export { RESULT_LABEL };

// ---------- schema (new admin-only bits; safe to run every start) ----------
export function ensure(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS label_jobs (
    id INTEGER PRIMARY KEY,
    items TEXT NOT NULL,                 -- JSON [{productId, product, qty, batchId}] in print order
    total INTEGER NOT NULL,
    supplier TEXT NOT NULL DEFAULT '', batch_no TEXT NOT NULL DEFAULT '', made_on TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  const addCol = (t, c, def) => { if (!d.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
  addCol('complaints', 'assigned_to', "TEXT NOT NULL DEFAULT ''"); // optional: which admin looks after it
  addCol('complaints', 'admin_seen_at', 'TEXT');                   // unread dot: member wrote after this
}

// ---------- label jobs: many products, each its own batch, one PDF ----------
export const JOB_MAX_ROWS = 40, JOB_MAX_LABELS = 10000;
export function makeLabelJob(d, { items, supplier = '', batchNo = '', madeOn = '', by = 'admin' }) {
  if (!Array.isArray(items) || !items.length) throw httpErr(400, 'Add at least one product.');
  if (items.length > JOB_MAX_ROWS) throw httpErr(400, `Up to ${JOB_MAX_ROWS} products in one job.`);
  const rows = items.map((it, i) => {
    const productId = Math.round(Number(it?.productId)) || 0, qty = Math.round(Number(it?.qty));
    const p = d.prepare('SELECT id, name FROM products WHERE id=?').get(productId);
    if (!p) throw httpErr(400, `Row ${i + 1}: pick a product.`);
    if (!(qty >= 1 && qty <= JOB_MAX_LABELS)) throw httpErr(400, `Row ${i + 1}: type how many labels (1 to ${JOB_MAX_LABELS.toLocaleString('en-IN')}).`);
    return { productId, product: p.name, qty };
  });
  const total = rows.reduce((a, r) => a + r.qty, 0);
  if (total > JOB_MAX_LABELS) throw httpErr(400, `One job prints up to ${JOB_MAX_LABELS.toLocaleString('en-IN')} labels. This one has ${total.toLocaleString('en-IN')}; split it.`);
  return d.transaction(() => {
    for (const r of rows) r.batchId = makeBatch(d, { productId: r.productId, qty: r.qty, supplier, batchNo, madeOn, note: 'label job', by }).batchId;
    const id = d.prepare('INSERT INTO label_jobs(items, total, supplier, batch_no, made_on, created_by) VALUES (?,?,?,?,?,?)')
      .run(JSON.stringify(rows), total, supplier, batchNo, madeOn, by).lastInsertRowid;
    audit(by, 'label job', { id, total, batches: rows.map((r) => r.batchId) });
    return { ok: true, id, total, items: rows };
  })();
}
const jobView = (j) => ({ id: j.id, items: JSON.parse(j.items || '[]'), total: j.total, supplier: j.supplier, batchNo: j.batch_no, madeOn: j.made_on, by: j.created_by, at: j.created_at });
export const listLabelJobs = (d, limit = 50) => d.prepare('SELECT * FROM label_jobs ORDER BY id DESC LIMIT ?').all(limit).map(jobView);
export function labelJob(d, id) {
  const j = d.prepare('SELECT * FROM label_jobs WHERE id=?').get(Math.round(Number(id)) || 0);
  if (!j) throw httpErr(404, 'No such label job.');
  return jobView(j);
}
// The codes of a job, batch by batch in the job's order: [{ product, codes: [code…] }].
export function jobGroups(d, job) {
  const q = d.prepare('SELECT code FROM codes WHERE batch_id=? ORDER BY rowid');
  return job.items.map((it) => ({ product: it.product, batchId: it.batchId, codes: q.all(it.batchId).map((r) => r.code) }));
}
export const batchJob = (d, batchId) => d.prepare("SELECT j.id FROM label_jobs j, json_each(j.items) e WHERE json_extract(e.value,'$.batchId')=? LIMIT 1").get(batchId)?.id || null;

// Type-ahead over all products: name, item code, family.
export function productSearch(d, q, limit = 20) {
  const s = String(q || '').trim().slice(0, 60);
  const cols = 'p.id, p.name, p.item_code, p.category, p.active, p.in_app, p.photo, p.section, p.short_name, p.tally_name, p.tally_group, p.rlp, p.retailer_pts, p.electrician_pts, p.warranty_months, p.guarantee_months, p.group_id, p.sub_group_id, g.name group_name, sg.name sub_group';
  const from = 'FROM products p LEFT JOIN product_groups g ON g.id=p.group_id LEFT JOIN product_groups sg ON sg.id=p.sub_group_id';
  // Each product's points per scan, as a scan pays them (own, else group), so a label job shows what its codes will pay.
  const st = settings(d), eff = effectiveAll(d);
  // own = typed on the product (null = follows its group); inherit = what the group gives.
  const view = (r) => {
    const e = eff(r), g = eff({ ...r, retailer_pts: null, electrician_pts: null, warranty_months: null, guarantee_months: null }) || {};
    const gc = coverOf(g, st);
    return { id: r.id, name: r.name, item_code: r.item_code, active: r.active, inApp: r.in_app, category: r.sub_group || r.group_name || r.category, pic: picFor(r, r.group_name), points: pointsFor(e, st), cover: coverOf(e, st),
      own: { retailer: r.retailer_pts, electrician: r.electrician_pts, warranty: r.warranty_months, guarantee: r.guarantee_months },
      inherit: { ...pointsFor(g, st), warranty: gc.warranty, guarantee: gc.guarantee } };
  };
  if (!s) return d.prepare(`SELECT ${cols} ${from} WHERE p.active=1 ORDER BY p.updated_at DESC, p.id DESC LIMIT ?`).all(limit).map(view);
  const words = s.split(/\s+/).slice(0, 5);
  const where = words.map(() => "(p.name LIKE ? OR COALESCE(p.item_code,'') LIKE ? OR COALESCE(p.category,'') LIKE ? OR p.short_name LIKE ? OR p.tally_name LIKE ? OR COALESCE(sg.name,'') LIKE ?)").join(' AND ');
  const args = words.flatMap((w) => Array(6).fill(`%${w}%`));
  return d.prepare(`SELECT ${cols} ${from} WHERE ${where}
    ORDER BY p.active DESC, CASE WHEN p.name LIKE ? THEN 0 WHEN COALESCE(p.item_code,'') LIKE ? THEN 1 ELSE 2 END, p.name LIMIT ?`).all(...args, `${s}%`, `${s}%`, limit).map(view);
}

// ---------- the code page: everything that happened to one code ----------
export function codePage(d, raw) {
  const code = String(raw || '').trim().toUpperCase().replace(/[^0-9A-Z-]/g, '').slice(0, 40);
  const c = d.prepare(`SELECT c.*, p.name product, p.item_code, p.category, b.batch_no, b.supplier, b.created_at made_at FROM codes c
    JOIN products p ON p.id=c.product_id LEFT JOIN batches b ON b.id=c.batch_id WHERE c.code=?`).get(code);
  const scans = d.prepare(`SELECT s.id, s.at, s.role, s.result, s.pin, s.lat, s.lng, s.acc, s.user_id, ${MEMBER} name, u.phone, u.town, ${DISTRICT()} district
    FROM scans s LEFT JOIN users u ON u.id=s.user_id WHERE s.code=? ORDER BY s.id`).all(code).map((s) => ({ ...s, phone: shown(s.phone), name: s.user_id ? s.name : 'Guest', resultName: RESULT_LABEL[s.result] || s.result }));
  if (!c && !scans.length) throw httpErr(404, 'No such code: it was never printed or scanned.');
  const points = d.prepare(`SELECT p.id, p.created_at at, p.user_id, ${MEMBER} name, p.role, p.part, p.amount, p.status, p.reason, p.release_at FROM points p JOIN users u ON u.id=p.user_id WHERE p.code=? ORDER BY p.id`).all(code);
  const w = d.prepare(`SELECT w.*, COALESCE(NULLIF(w.customer_name,''), u.name, '') customer, COALESCE(NULLIF(w.customer_phone,''), u.phone) phone, COALESCE(NULLIF(r.town,''), u.town, '') town,
      COALESCE(NULLIF(r.shop_name,''), r.name, '') shop, e.name electrician
    FROM warranties w LEFT JOIN users u ON u.id=w.customer_id LEFT JOIN users r ON r.id=w.retailer_id LEFT JOIN users e ON e.id=w.electrician_id WHERE w.code=?`).get(code);
  const flags = d.prepare(`SELECT f.*, ${MEMBER} name FROM flags f LEFT JOIN users u ON u.id=f.user_id WHERE f.code=? ORDER BY f.id`).all(code);
  const tickets = d.prepare("SELECT id, kind, status, problem, created_at FROM complaints WHERE code=? ORDER BY id").all(code);
  const shop = c?.shop_ledger ? d.prepare('SELECT key, ledger, firm, town FROM shops WHERE ledger=? AND (firm=? OR ? IS NULL) LIMIT 1').get(c.shop_ledger, c.shop_firm, c.shop_firm) : null;
  return {
    code, known: !!c,
    product: c ? { id: c.product_id, name: c.product, itemCode: c.item_code, category: c.category } : null,
    batch: c ? { id: c.batch_id, batchNo: c.batch_no, supplier: c.supplier, madeAt: c.made_at, job: c.batch_id ? batchJob(d, c.batch_id) : null } : null,
    dispatch: c?.dispatched_at ? { at: c.dispatched_at, bill: c.bill_no, shop: c.shop_ledger, firm: c.shop_firm, shopKey: shop?.key || null, town: shop?.town || '', by: c.dispatched_by } : null,
    scans, points, flags, tickets,
    warranty: w ? { customerId: w.customer_id, customer: w.customer, phone: shown(w.phone), town: w.town, shop: w.shop, retailerId: w.retailer_id, startedOn: w.started_on, endsOn: w.ends_on, status: w.status, replaces: w.replaces, replacedBy: w.replaced_by, remarks: w.remarks, months: w.base_months, electricianId: w.electrician_id, electrician: w.electrician, rating: w.rating, pin: w.pin, billPhoto: !!w.bill_photo, createdAt: w.created_at } : null,
    earned: points.filter((p) => p.amount > 0 && p.status !== 'void' && !['change', 'refund'].includes(p.part)).reduce((a, p) => a + p.amount, 0),
  };
}

// ---------- product page ----------
export function productPage(d, id) {
  const p = d.prepare('SELECT * FROM products WHERE id=?').get(Math.round(Number(id)) || 0);
  if (!p) throw httpErr(404, 'No such product.');
  const s = settings(d);
  const one = (sql, ...a) => d.prepare(sql).get(...a);
  const counts = {
    codes: one('SELECT COUNT(*) n FROM codes WHERE product_id=?', p.id).n,
    dispatched: one('SELECT COUNT(*) n FROM codes WHERE product_id=? AND dispatched_at IS NOT NULL', p.id).n,
    scanned: one('SELECT COUNT(DISTINCT s.code) n FROM scans s JOIN codes c ON c.code=s.code WHERE c.product_id=?', p.id).n,
    registered: one('SELECT COUNT(*) n FROM warranties w JOIN codes c ON c.code=w.code WHERE c.product_id=?', p.id).n,
    scans: one('SELECT COUNT(*) n FROM scans s JOIN codes c ON c.code=s.code WHERE c.product_id=?', p.id).n,
  };
  const batches = d.prepare(`SELECT b.id, b.qty, b.batch_no, b.supplier, b.created_at,
      (SELECT COUNT(*) FROM codes c WHERE c.batch_id=b.id AND c.dispatched_at IS NOT NULL) dispatched,
      (SELECT COUNT(DISTINCT s.code) FROM scans s JOIN codes c ON c.code=s.code WHERE c.batch_id=b.id) scanned
    FROM batches b WHERE b.product_id=? ORDER BY b.id DESC LIMIT 100`).all(p.id);
  const top = d.prepare(`SELECT u.id, ${MEMBER} name, u.role, u.town, COUNT(*) scans, MAX(s.at) last FROM scans s JOIN codes c ON c.code=s.code JOIN users u ON u.id=s.user_id
    WHERE c.product_id=? GROUP BY u.id ORDER BY scans DESC LIMIT 10`).all(p.id);
  const e = effective(d, p);
  return { product: { ...p, points: pointsFor(e, s), warranty: e.warranty_months ?? s.defaultWarrantyMonths }, counts, batches, top };
}

// ---------- batch page ----------
export function batchPage(d, id) {
  const b = d.prepare('SELECT b.*, p.name product, p.item_code FROM batches b JOIN products p ON p.id=b.product_id WHERE b.id=?').get(Math.round(Number(id)) || 0);
  if (!b) throw httpErr(404, 'No such batch.');
  const one = (sql, ...a) => d.prepare(sql).get(...a).n;
  const counts = {
    codes: b.qty, dispatched: one('SELECT COUNT(*) n FROM codes WHERE batch_id=? AND dispatched_at IS NOT NULL', b.id),
    scanned: one('SELECT COUNT(DISTINCT s.code) n FROM scans s JOIN codes c ON c.code=s.code WHERE c.batch_id=?', b.id),
    registered: one('SELECT COUNT(*) n FROM warranties w JOIN codes c ON c.code=w.code WHERE c.batch_id=?', b.id),
  };
  const shops = d.prepare(`SELECT shop_ledger shop, shop_firm firm, bill_no bill, COUNT(*) n, MIN(dispatched_at) at FROM codes WHERE batch_id=? AND dispatched_at IS NOT NULL
    GROUP BY shop_ledger, shop_firm, bill_no ORDER BY at DESC LIMIT 100`).all(b.id);
  return { batch: { id: b.id, productId: b.product_id, product: b.product, itemCode: b.item_code, qty: b.qty, batchNo: b.batch_no, supplier: b.supplier, madeOn: b.made_on, note: b.note, by: b.created_by, at: b.created_at, job: batchJob(d, b.id) }, counts, shops };
}

// ---------- shop page (a Tally ledger) ----------
export function shopPage(d, key) {
  const s = d.prepare('SELECT * FROM shops WHERE key=?').get(String(key || ''));
  if (!s) throw httpErr(404, 'No such shop in the Tally list.');
  const members = d.prepare(`SELECT id, ${MEMBER.replace(/u\./g, '')} name, role, status, phone FROM users WHERE shop_key=? AND deleted_at IS NULL ORDER BY id`).all(s.key).map((m) => ({ ...m, phone: shown(m.phone) }));
  const one = (sql, ...a) => d.prepare(sql).get(...a).n;
  const W = 'c.shop_ledger=? AND COALESCE(c.shop_firm,\'\')=?';
  const args = [s.ledger, s.firm || ''];
  const counts = {
    dispatched: one(`SELECT COUNT(*) n FROM codes c WHERE ${W}`, ...args),
    shopScanned: one(`SELECT COUNT(*) n FROM codes c WHERE ${W} AND EXISTS (SELECT 1 FROM points p WHERE p.code=c.code AND p.role='retailer')`, ...args),
    installed: one(`SELECT COUNT(*) n FROM codes c WHERE ${W} AND (EXISTS (SELECT 1 FROM points p WHERE p.code=c.code AND p.role='electrician') OR EXISTS (SELECT 1 FROM warranties w WHERE w.code=c.code))`, ...args),
  };
  const bills = d.prepare(`SELECT c.bill_no bill, MIN(c.dispatched_at) at, COUNT(*) n, GROUP_CONCAT(DISTINCT p.name) products FROM codes c JOIN products p ON p.id=c.product_id WHERE ${W} GROUP BY c.bill_no ORDER BY at DESC LIMIT 50`).all(...args);
  return { shop: { key: s.key, ledger: s.ledger, firm: s.firm, town: s.town, address: s.address, mobile: s.mobile, gstin: s.gstin }, members, counts, bills };
}

// ---------- approvals: what you need to decide ----------
const ROLE_TABS = ['electrician', 'retailer', 'stockist', 'partner']; // no customer accounts any more
export function approvals(d) {
  const rows = d.prepare(`SELECT u.*, ${DISTRICT()} district, r.id ref_id, COALESCE(NULLIF(r.name,''), r.shop_name) ref_name, r.role ref_role, k.status kyc_status,
      (SELECT COUNT(*) FROM scans s WHERE s.user_id=u.id) scans, (SELECT MAX(at) FROM scans s WHERE s.user_id=u.id) last_scan
    FROM users u LEFT JOIN users r ON r.id=u.referred_by LEFT JOIN kyc k ON k.user_id=u.id
    WHERE u.status='pending' AND u.deleted_at IS NULL AND u.role<>'customer' ORDER BY u.id`).all();
  const samePhone = d.prepare("SELECT id, role, status, COALESCE(NULLIF(name,''), shop_name) name FROM users WHERE phone=? AND id<>? AND deleted_at IS NULL");
  const sameShop = d.prepare("SELECT id, role, status, COALESCE(NULLIF(name,''), shop_name) name FROM users WHERE id<>? AND deleted_at IS NULL AND role='retailer' AND ((shop_name<>'' AND lower(shop_name)=lower(?)) OR (shop_key IS NOT NULL AND shop_key=?)) LIMIT 5");
  const out = rows.map((u) => {
    let profile = {}; try { profile = JSON.parse(u.profile || '{}') || {}; } catch { }
    const warn = [];
    for (const x of samePhone.all(u.phone, u.id)) warn.push({ kind: 'phone', text: `Same mobile is also a ${x.role} (${x.status})`, id: x.id, name: x.name });
    if (u.role === 'retailer') for (const x of sameShop.all(u.id, u.shop_name || '', u.shop_key)) warn.push({ kind: 'shop', text: `Same shop as ${x.name || 'another retailer'} (${x.status})`, id: x.id, name: x.name });
    return {
      id: u.id, role: u.role, name: u.name, phone: shown(u.phone), town: u.town, pin: u.pin, district: u.district, state: profile.state || '', shopName: u.shop_name, shopKey: u.shop_key,
      hasLocation: u.lat != null, gstin: profile.gstin || '', years: profile.years || '', jobs: profile.jobs || [], areas: profile.areas || '',
      created: u.created_at, referredBy: u.ref_id ? { id: u.ref_id, name: u.ref_name, role: u.ref_role } : null,
      kyc: u.kyc_status || 'none', scans: u.scans, lastScan: u.last_scan, warn,
      suggest: ['retailer', 'stockist', 'partner'].includes(u.role) ? suggestShops(d, u) : [],
    };
  });
  const counts = Object.fromEntries(ROLE_TABS.map((r) => [r, out.filter((x) => x.role === r).length]));
  return { rows: out, counts };
}
// Best Tally matches for a new retailer: shop name words, then phone, then town.
export function suggestShops(d, u) {
  const name = String(u.shop_name || u.name || '').replace(/[^a-z0-9 ]/gi, ' ').split(/\s+/).filter((w) => w.length >= 3 && !/^(the|and|shop|store|electricals?|electric|traders?|enterprises?)$/i.test(w)).slice(0, 3);
  const found = new Map();
  const add = (list, why) => { for (const s of list) if (!found.has(s.key) && found.size < 4) found.set(s.key, { ...s, why }); };
  if (u.phone && !/^bi-/.test(u.phone)) add(d.prepare('SELECT key, ledger, firm, town FROM shops WHERE mobile LIKE ? LIMIT 2').all(`%${String(u.phone).slice(-10)}%`), 'same mobile');
  if (name.length) add(d.prepare(`SELECT key, ledger, firm, town FROM shops WHERE ${name.map(() => 'ledger LIKE ?').join(' AND ')} ORDER BY (town LIKE ?) DESC LIMIT 4`).all(...name.map((w) => `%${w}%`), `%${u.town || '~'}%`), 'name');
  if (name.length && found.size < 2) add(d.prepare('SELECT key, ledger, firm, town FROM shops WHERE ledger LIKE ? ORDER BY (town LIKE ?) DESC LIMIT 3').all(`%${name[0]}%`, `%${u.town || '~'}%`), 'part of the name');
  return [...found.values()];
}

// ---------- overview: what needs you, plain numbers, two lists ----------
export function home(d, now = Date.now()) {
  const n = (sql, ...a) => d.prepare(sql).get(...a)?.n || 0;
  const pend = Object.fromEntries(d.prepare("SELECT role, COUNT(*) n FROM users WHERE status='pending' AND deleted_at IS NULL GROUP BY role").all().map((r) => [r.role, r.n]));
  const needs = [
    { go: 'approvals?tab=electrician', label: 'Electricians to approve', n: pend.electrician || 0 },
    { go: 'approvals?tab=retailer', label: 'Retailers to approve', n: pend.retailer || 0 },
    { go: 'kyc', label: 'KYC waiting', n: n("SELECT COUNT(*) n FROM kyc WHERE status='submitted'") },
    { go: 'payouts', label: 'Cash-outs to pay', n: n("SELECT COUNT(*) n FROM payouts WHERE status IN ('requested','approved','on_hold')") },
    { go: 'gifts', label: 'Gifts to send', n: n("SELECT COUNT(*) n FROM gift_orders WHERE status IN ('requested','approved')") },
    { go: 'complaints', label: 'Help tickets open', n: n("SELECT COUNT(*) n FROM complaints WHERE status='new'") },
    { go: 'flags', label: 'Checks (flags)', n: n("SELECT COUNT(*) n FROM flags WHERE status='open'") },
  ];
  const roles = Object.fromEntries(d.prepare("SELECT role, COUNT(*) n FROM users WHERE deleted_at IS NULL AND status='approved' GROUP BY role").all().map((r) => [r.role, r.n]));
  const owed = d.prepare("SELECT COALESCE(SUM(CASE WHEN status='available' THEN amount END),0) ready, COALESCE(SUM(CASE WHEN status IN ('waiting','pending','held','requested') THEN amount END),0) later FROM points WHERE amount > 0 AND NOT (part='adjust' AND status='pending' AND release_at IS NULL)").get();
  const since = (days) => sqlNow(addDays(now, -days));
  const nums = {
    members: { retailer: roles.retailer || 0, electrician: roles.electrician || 0 },
    sales30: n('SELECT COUNT(*) n FROM warranties WHERE replaces IS NULL AND sold_at >= ?', since(30)),
    scans7: n('SELECT COUNT(*) n FROM scans WHERE at >= ?', since(7)), scans30: n('SELECT COUNT(*) n FROM scans WHERE at >= ?', since(30)),
    owedReady: owed.ready, owedLater: owed.later,
    printed: n('SELECT COUNT(*) n FROM codes'), scanned: n('SELECT COUNT(DISTINCT s.code) n FROM scans s JOIN codes c ON c.code=s.code'),
    lastScan: d.prepare('SELECT MAX(at) t FROM scans').get().t,
  };
  const latest = d.prepare(`SELECT s.id, s.at, s.code, s.role, s.result, s.pin, s.user_id, CASE WHEN u.id IS NULL THEN 'Guest' ELSE ${MEMBER} END name, u.town, ${DISTRICT()} district, p.id product_id, p.name product
    FROM scans s LEFT JOIN users u ON u.id=s.user_id LEFT JOIN codes c ON c.code=s.code LEFT JOIN products p ON p.id=c.product_id ORDER BY s.at DESC, s.id DESC LIMIT 10`).all()
    .map((s) => ({ ...s, resultName: RESULT_LABEL[s.result] || s.result }));
  const month = `${new Date(now + 5.5 * 3600e3).toISOString().slice(0, 7)}-01`;
  const top = d.prepare(`SELECT u.id, ${MEMBER} name, u.role, u.town, COUNT(*) scans,
      (SELECT COALESCE(SUM(amount),0) FROM points p WHERE p.user_id=u.id AND p.amount > 0 AND p.status!='void' AND p.part NOT IN ('change','refund') AND datetime(p.created_at,'+330 minutes') >= ?) points
    FROM scans s JOIN users u ON u.id=s.user_id WHERE datetime(s.at,'+330 minutes') >= ? AND u.role IN ('retailer','electrician') GROUP BY u.id ORDER BY scans DESC LIMIT 10`).all(month, month);
  // Scans per week, last 12 weeks (oldest first).
  const weeks = [];
  for (let i = 11; i >= 0; i--) {
    const to = addDays(now, -7 * i), from = addDays(to, -7);
    weeks.push({ to: new Date(to + 5.5 * 3600e3).toISOString().slice(0, 10), n: n('SELECT COUNT(*) n FROM scans WHERE at >= ? AND at < ?', sqlNow(from), sqlNow(to)) });
  }
  return { needs, nums, latest, top, weeks, month };
}

// ---------- help desk inbox ----------
const BOX = { open: "k.status='new'", answered: "k.status IN ('answered','sent_to_service')", closed: "k.status='closed'" };
const LAST_THEM = "MAX(k.created_at, COALESCE((SELECT MAX(r.created_at) FROM complaint_replies r WHERE r.complaint_id=k.id AND r.from_admin=0), k.created_at))";
export function inbox(d, { box = 'open', q = '', kind = '', topic = '', from = '', to = '' } = {}) {
  const where = [], args = [];
  if (kind === 'service' || kind === 'ticket') { where.push('k.kind=?'); args.push(kind); }
  if (topic) { where.push('k.topic=?'); args.push(String(topic).slice(0, 40)); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) { where.push("substr(datetime(k.created_at,'+330 minutes'),1,10) >= ?"); args.push(from); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) { where.push("substr(datetime(k.created_at,'+330 minutes'),1,10) <= ?"); args.push(to); }
  const s = String(q || '').trim().slice(0, 60);
  if (s) { where.push(`(k.problem LIKE ? OR u.name LIKE ? OR u.shop_name LIKE ? OR u.phone LIKE ? OR COALESCE(k.code,'') LIKE ? OR CAST(k.id AS TEXT)=?)`); args.push(...Array(5).fill(`%${s}%`), s.replace(/\D/g, '').replace(/^0+/, '')); }
  const base = `FROM complaints k JOIN users u ON u.id=k.customer_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
  const counts = Object.fromEntries(Object.entries(BOX).map(([b, w]) => [b, d.prepare(`SELECT COUNT(*) n ${base} ${where.length ? 'AND' : 'WHERE'} ${w}`).get(...args).n]));
  const B = BOX[box] ? box : 'open';
  const rows = d.prepare(`SELECT k.id, k.kind, k.topic, k.status, k.problem, k.code, k.photo, k.created_at, k.updated_at, k.assigned_to, k.admin_seen_at, k.customer_id user_id, ${MEMBER} name, u.role, u.town, u.phone,
      ${LAST_THEM} last_them, (SELECT COUNT(*) FROM complaint_replies r WHERE r.complaint_id=k.id) replies
    ${base} ${where.length ? 'AND' : 'WHERE'} ${BOX[B]} ORDER BY last_them DESC LIMIT 300`).all(...args)
    .map((r) => ({ ...r, phone: shown(r.phone), unread: !r.admin_seen_at || r.last_them > r.admin_seen_at, ref: `${r.kind === 'ticket' ? 'HD' : 'SC'}-${String(r.id).padStart(5, '0')}`, photo: !!r.photo }));
  return { rows, counts, box: B };
}
export const markSeen = (d, id, now = Date.now()) => d.prepare('UPDATE complaints SET admin_seen_at=? WHERE id=?').run(sqlNow(now), Math.round(Number(id)) || 0);
export function assign(d, id, who, by) {
  const r = d.prepare('UPDATE complaints SET assigned_to=? WHERE id=?').run(String(who || '').slice(0, 40), Math.round(Number(id)) || 0);
  if (!r.changes) throw httpErr(404, 'No such request.');
  audit(by, 'ticket assigned', { id: +id, to: who });
  return { ok: true };
}
export { RESULT };
