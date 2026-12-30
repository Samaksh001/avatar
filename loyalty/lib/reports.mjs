import { open, sqlNow, addDays } from './db.mjs';

const count = (d, sql, ...a) => d.prepare(sql).get(...a)?.n || 0;

export function overview(d = open(), now = Date.now()) {
  const made = count(d, 'SELECT COUNT(*) n FROM codes');
  const dispatched = count(d, 'SELECT COUNT(*) n FROM codes WHERE dispatched_at IS NOT NULL');
  const byRetailer = count(d, "SELECT COUNT(DISTINCT code) n FROM points WHERE role='retailer' AND part NOT IN ('change','refund')");
  const byElectrician = count(d, "SELECT COUNT(DISTINCT code) n FROM points WHERE role='electrician' AND part NOT IN ('change','refund')");
  const registered = count(d, 'SELECT COUNT(*) n FROM warranties');
  const handshakes = count(d, 'SELECT COUNT(*) n FROM warranties WHERE electrician_id IS NOT NULL');
  const since = sqlNow(addDays(now, -1));
  const today = Object.fromEntries(d.prepare('SELECT role, COUNT(*) n FROM scans WHERE at >= ? GROUP BY role').all(since).map((r) => [r.role, r.n]));
  const people = {};
  for (const r of d.prepare('SELECT role, status, COUNT(*) n FROM users WHERE deleted_at IS NULL GROUP BY role, status').all()) (people[r.role] ||= {})[r.status] = r.n;
  const owed = Object.fromEntries(d.prepare("SELECT status, SUM(amount) n FROM points WHERE status IN ('waiting','pending','held','available','requested') GROUP BY status").all().map((r) => [r.status, r.n]));
  const pct = (a) => (dispatched ? Math.round((a / dispatched) * 1000) / 10 : null);
  return {
    made, dispatched, byRetailer, byElectrician, registered, handshakes,
    rates: { retailer: pct(byRetailer), electrician: pct(byElectrician), customer: pct(registered) },
    today, people, owed,
    waiting: { approvals: count(d, "SELECT COUNT(*) n FROM users WHERE status='pending' AND deleted_at IS NULL"), payouts: count(d, "SELECT COUNT(*) n FROM payouts WHERE status IN ('requested','approved','on_hold')"), flags: count(d, "SELECT COUNT(*) n FROM flags WHERE status='open'"), complaints: count(d, "SELECT COUNT(*) n FROM complaints WHERE status='new'"), claims: count(d, "SELECT COUNT(*) n FROM claims WHERE status='pending'"), gifts: count(d, "SELECT COUNT(*) n FROM gift_orders WHERE status IN ('requested','approved')"), kyc: count(d, "SELECT COUNT(*) n FROM kyc k JOIN users u ON u.id=k.user_id WHERE k.status='submitted' AND u.deleted_at IS NULL") },
    counterfeitScans: count(d, "SELECT COUNT(*) n FROM scans WHERE result='unknown'"),
  };
}

export function realSales(d = open()) {
  const byPin = d.prepare(`SELECT w.pin, COUNT(*) installs, COUNT(DISTINCT COALESCE(NULLIF(w.customer_phone,''), w.customer_id)) homes,
      SUM(CASE WHEN w.electrician_id IS NOT NULL THEN 1 ELSE 0 END) withElectrician
    FROM warranties w WHERE w.pin != '' GROUP BY w.pin ORDER BY installs DESC LIMIT 200`).all();
  const dots = d.prepare(`SELECT lat, lng, 'customer' kind FROM warranties WHERE lat IS NOT NULL
    UNION ALL SELECT s.lat, s.lng, 'electrician' FROM scans s WHERE s.role='electrician' AND s.result IN ('earned','held') AND s.lat IS NOT NULL
    LIMIT 5000`).all();
  return { byPin, dots };
}

// Of what we dispatched to each shop: how much the shop scanned, how much got
// installed, and how fast.
export function sellThrough(d = open()) {
  return d.prepare(`SELECT c.shop_ledger shop, c.shop_firm firm, COUNT(*) dispatched,
      SUM(CASE WHEN EXISTS (SELECT 1 FROM points p WHERE p.code=c.code AND p.role='retailer') THEN 1 ELSE 0 END) shopScanned,
      SUM(CASE WHEN EXISTS (SELECT 1 FROM points p WHERE p.code=c.code AND p.role='electrician') OR EXISTS (SELECT 1 FROM warranties w WHERE w.code=c.code) THEN 1 ELSE 0 END) installed,
      ROUND(AVG((SELECT julianday(MIN(s.at)) FROM scans s WHERE s.code=c.code AND s.role IN ('electrician','customer') AND s.result NOT IN ('needs_approval','bad_code')) - julianday(c.dispatched_at)), 1) daysToInstall
    FROM codes c WHERE c.dispatched_at IS NOT NULL GROUP BY c.shop_ledger, c.shop_firm ORDER BY dispatched DESC LIMIT 300`).all()
    .map((r) => ({ ...r, sellThroughPct: r.dispatched ? Math.round((r.installed / r.dispatched) * 100) : 0 }));
}

// Units billed to one shop and scanned by another retailer.
export function movedBetweenShops(d = open()) {
  return d.prepare(`SELECT c.code, pr.name product, c.shop_ledger billedTo, u.shop_name scannedBy, sh.ledger scannedLedger, MIN(p.created_at) at
    FROM points p JOIN users u ON u.id=p.user_id JOIN codes c ON c.code=p.code JOIN products pr ON pr.id=c.product_id
    LEFT JOIN shops sh ON sh.key=u.shop_key
    WHERE p.role='retailer' AND c.shop_ledger IS NOT NULL AND (sh.ledger IS NULL OR sh.ledger != c.shop_ledger)
    GROUP BY c.code ORDER BY at DESC LIMIT 300`).all();
}

export function electricians(d = open(), now = Date.now()) {
  const since = sqlNow(addDays(now, -90));
  const rows = d.prepare(`SELECT u.id, u.name, u.phone, u.town, u.pin, u.status,
      (SELECT COUNT(DISTINCT code) FROM points WHERE user_id=u.id AND part NOT IN ('change','refund')) scans,
      (SELECT COUNT(DISTINCT code) FROM points WHERE user_id=u.id AND part NOT IN ('change','refund') AND created_at >= ?) scans90,
      (SELECT COUNT(*) FROM warranties WHERE electrician_id=u.id) verified,
      (SELECT ROUND(AVG(rating),1) FROM warranties WHERE electrician_id=u.id AND rating IS NOT NULL) rating,
      (SELECT COALESCE(SUM(amount),0) FROM points WHERE user_id=u.id AND status='paid') paid
    FROM users u WHERE u.role='electrician' AND u.deleted_at IS NULL ORDER BY scans90 DESC, scans DESC LIMIT 200`).all(since);
  const shopsOf = d.prepare(`SELECT COALESCE(c.shop_ledger, '(not dispatched)') shop, COUNT(*) n FROM points p JOIN codes c ON c.code=p.code
    WHERE p.user_id=? AND p.part='now' GROUP BY shop ORDER BY n DESC LIMIT 3`);
  return rows.map((r) => ({ ...r, shops: shopsOf.all(r.id) }));
}

// Complaints per registered unit, by batch and supplier.
export function failures(d = open()) {
  return d.prepare(`SELECT b.id batch, b.batch_no batchNo, b.supplier, pr.name product, b.qty made,
      (SELECT COUNT(*) FROM warranties w JOIN codes c ON c.code=w.code WHERE c.batch_id=b.id) registered,
      (SELECT COUNT(*) FROM complaints k JOIN codes c ON c.code=k.code WHERE c.batch_id=b.id) complaints,
      (SELECT ROUND(AVG(julianday(k.created_at) - julianday(w.started_on)),0) FROM complaints k JOIN warranties w ON w.code=k.code JOIN codes c ON c.code=k.code WHERE c.batch_id=b.id) daysToFail
    FROM batches b JOIN products pr ON pr.id=b.product_id ORDER BY complaints DESC, b.id DESC LIMIT 200`).all()
    .map((r) => ({ ...r, per1000: r.registered ? Math.round((r.complaints / r.registered) * 1000) : null }));
}

export function counterfeits(d = open()) {
  return d.prepare(`SELECT code, COUNT(*) scans, GROUP_CONCAT(DISTINCT NULLIF(pin,'')) pins, MIN(at) first, MAX(at) last
    FROM scans WHERE result='unknown' GROUP BY code ORDER BY scans DESC, last DESC LIMIT 200`).all();
}

export function households(d = open()) {
  const mask = (p) => (/^\d{10}$/.test(p || '') ? `${p.slice(0, 2)}•••••${p.slice(-3)}` : '');
  const rows = d.prepare(`SELECT w.customer_phone phone, MAX(w.customer_name) name, MAX(COALESCE(NULLIF(r.town,''),'')) town, MAX(w.pin) pin, COUNT(w.code) products,
      MIN(w.started_on) first, MAX(w.started_on) last, GROUP_CONCAT(pr.category, ' · ') cats
    FROM warranties w JOIN codes c ON c.code=w.code JOIN products pr ON pr.id=c.product_id LEFT JOIN users r ON r.id=w.retailer_id
    WHERE w.customer_phone != '' AND w.replaces IS NULL GROUP BY w.customer_phone HAVING products >= 2 ORDER BY products DESC LIMIT 200`).all()
    .map((r, i) => ({ id: i + 1, ...r, name: r.name || mask(r.phone), phone: mask(r.phone) }));
  // What a home buys next: category pairs in time order.
  const pairs = {};
  const seq = {};
  for (const r of d.prepare(`SELECT w.customer_phone id, pr.category cat FROM warranties w JOIN codes c ON c.code=w.code JOIN products pr ON pr.id=c.product_id
      WHERE w.customer_phone != '' AND w.replaces IS NULL ORDER BY w.customer_phone, w.started_on, w.sold_at`).all()) (seq[r.id] ||= []).push(r.cat);
  for (const cats of Object.values(seq)) for (let i = 1; i < cats.length; i++) if (cats[i] !== cats[i - 1]) { const k = `${cats[i - 1]} → ${cats[i]}`; pairs[k] = (pairs[k] || 0) + 1; }
  return { homes: rows, nextBuy: Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => ({ k, n })) };
}

export function sites(d = open()) {
  return d.prepare(`SELECT s.*, u.name electrician, u.phone FROM sites s JOIN users u ON u.id=s.electrician_id ORDER BY s.id DESC LIMIT 300`).all();
}
