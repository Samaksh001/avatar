import { settings, sqlNow, audit } from './db.mjs';
import { releaseDue, httpErr, claimRate, effective, effectiveAll } from './rules.mjs';
import { picFor } from './looks.mjs';

const ymd = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10); // India's date
const MEMBER = ['retailer', 'electrician', 'partner', 'stockist'];
export const giftRef = (id) => `GF-${String(id).padStart(5, '0')}`;
// The points parts that only move points around for a gift (not earnings).
const GIFT_PARTS = ['change', 'refund'];

// ---------- gift catalogue ----------
const giftView = (g) => ({ id: g.id, name: g.name, photo: g.photo, points: g.points, stock: g.stock, active: !!g.active, note: g.note });

// A photo is a same-site path (an upload saved under /photos/), never another site:
// the page's security policy shows only our own images.
export function cleanPhoto(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (!/^\/[A-Za-z0-9._\-/]{1,200}$/.test(s) || s.startsWith('//') || s.includes('..')) throw httpErr(400, 'The photo must be one uploaded here (a link that starts with /photos/).');
  return s;
}

export function listGifts(d, { all = false } = {}) {
  return d.prepare(`SELECT * FROM gifts ${all ? '' : 'WHERE active=1'} ORDER BY active DESC, points, name`).all().map(giftView);
}

export function saveGift(d, { id = null, name, photo, points, active, note }, by = 'admin') {
  const old = id ? d.prepare('SELECT * FROM gifts WHERE id=?').get(id) : null;
  if (id && !old) throw httpErr(404, 'No such gift.');
  const nm = name === undefined && old ? old.name : String(name ?? '').trim().slice(0, 80);
  if (nm.length < 2) throw httpErr(400, 'Type the gift name.');
  const int = (v, keep, label, min) => {
    if (v === undefined && old) return keep;
    const n = Number(v);
    if (v === '' || v === null || !Number.isInteger(n) || n < min || n > 10000000) throw httpErr(400, `${label}: a whole number from ${min}.`);
    return n;
  };
  const pts = int(points, old?.points, 'Points', 1);
  const stk = old?.stock ?? 0; // stock is ignored now (kept in the table, never checked)
  const ph = photo === undefined && old ? old.photo : cleanPhoto(photo);
  const act = active === undefined ? (old ? old.active : 1) : (active ? 1 : 0);
  const nt = note === undefined && old ? old.note : String(note ?? '').trim().slice(0, 200);
  if (old) {
    d.prepare("UPDATE gifts SET name=?, photo=?, points=?, stock=?, active=?, note=?, updated_at=datetime('now') WHERE id=?").run(nm, ph, pts, stk, act, nt, id);
    audit(by, 'edit gift', { id, name: nm, points: pts, active: act });
    return { ok: true, id };
  }
  const nid = d.prepare('INSERT INTO gifts(name, photo, points, stock, active, note) VALUES (?,?,?,?,?,?)').run(nm, ph, pts, stk, act, nt).lastInsertRowid;
  audit(by, 'add gift', { id: nid, name: nm, points: pts });
  return { ok: true, id: nid };
}

const available = (d, userId) => d.prepare("SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND status='available'").get(userId).n;

export function requestGift(d, user, { giftId, shipName, shipPhone, address, pin, now = Date.now() }) {
  if (!user || !MEMBER.includes(user.role)) throw httpErr(403, 'Gifts are for retailers and electricians.');
  if (user.status !== 'approved') throw httpErr(403, 'Your account is waiting for approval.');
  const g = d.prepare('SELECT * FROM gifts WHERE id=? AND active=1').get(Math.round(Number(giftId)) || 0);
  if (!g) throw httpErr(404, 'This gift is not in the catalogue now.');
  const name = String(shipName ?? '').trim().slice(0, 60);
  const phone = String(shipPhone ?? '').replace(/\D/g, '').slice(-10);
  const addr = String(address ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
  const pc = String(pin ?? '').trim();
  if (name.length < 2) throw httpErr(400, 'Type the name to send it to.');
  if (!/^[6-9]\d{9}$/.test(phone)) throw httpErr(400, 'Type a 10-digit mobile number for the courier.');
  if (addr.length < 10) throw httpErr(400, 'Type the full address: house, street, town.');
  if (!/^[1-9]\d{5}$/.test(pc)) throw httpErr(400, 'Type the 6-digit pin code.');
  releaseDue(d, now);
  const open = d.prepare("SELECT COUNT(*) n FROM gift_orders WHERE user_id=? AND status IN ('requested','approved')").get(user.id).n;
  if (open >= 3) throw httpErr(429, 'You have 3 gifts on the way. Ask for more once they arrive.');
  return d.transaction(() => {
    const have = available(d, user.id);
    if (have < g.points) throw httpErr(400, `This gift needs ${g.points} points. You have ${have} ready.`);
    const id = d.prepare('INSERT INTO gift_orders(user_id, role, gift_id, gift_name, points, ship_name, ship_phone, address, pin, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(user.id, user.role, g.id, g.name, g.points, name, phone, addr, pc, sqlNow(now)).lastInsertRowid;
    let taken = 0;
    const mark = d.prepare("UPDATE points SET status='gift', gift_id=? WHERE id=?");
    for (const r of d.prepare("SELECT id, amount FROM points WHERE user_id=? AND status='available' ORDER BY id").all(user.id)) {
      if (taken >= g.points) break;
      mark.run(id, r.id); taken += r.amount;
    }
    const change = taken - g.points;
    if (change > 0) {
      d.prepare("INSERT INTO points(user_id, code, role, part, amount, status, reason, gift_id, created_at) VALUES (?,?,?,'change',?,'available',?,?,?)")
        .run(user.id, giftRef(id), user.role, change, `left over after ${g.name}`, id, sqlNow(now));
    }
    audit(`user:${user.id}`, 'gift requested', { id, gift: g.id, points: g.points });
    return { ok: true, id, reference: giftRef(id), points: g.points, left: have - g.points };
  })();
}

/**
 * Admin: requested -> approved -> dispatched (courier + tracking), or rejected
 * (from requested or approved) with a reason: the points come back as one
 * ready row.
 */
export function decideGift(d, id, { status, courier = '', tracking = '', note = '', by = 'admin', now = Date.now() }) {
  const o = d.prepare('SELECT * FROM gift_orders WHERE id=?').get(id);
  if (!o) throw httpErr(404, 'No such gift request.');
  const allowed = { requested: ['approved', 'rejected'], approved: ['dispatched', 'rejected'] }[o.status] || [];
  if (!allowed.includes(status)) throw httpErr(400, `A ${o.status} gift can't be marked ${status}.`);
  const why = String(note ?? '').trim().slice(0, 200);
  const t = sqlNow(now);
  if (status === 'dispatched') {
    const c = String(courier ?? '').trim().slice(0, 40);
    const tr = String(tracking ?? '').trim().replace(/\s+/g, '');
    if (c.length < 2) throw httpErr(400, 'Type the courier name.');
    if (!/^[A-Za-z0-9/-]{3,40}$/.test(tr)) throw httpErr(400, 'Type the tracking number (3 to 40 letters or numbers).');
    d.prepare("UPDATE gift_orders SET status='dispatched', courier=?, tracking=?, note=?, decided_by=?, dispatched_at=? WHERE id=?").run(c, tr, why, by, t, id);
    audit(by, 'gift dispatched', { id, courier: c, tracking: tr });
    return { ok: true };
  }
  if (status === 'approved') {
    d.prepare("UPDATE gift_orders SET status='approved', decided_by=?, decided_at=? WHERE id=?").run(by, t, id);
    audit(by, 'gift approved', { id });
    return { ok: true };
  }
  if (why.length < 3) throw httpErr(400, 'Say why, in a few words. The member sees it.');
  return d.transaction(() => {
    d.prepare("UPDATE gift_orders SET status='rejected', note=?, decided_by=?, decided_at=? WHERE id=?").run(why, by, t, id);
    d.prepare("INSERT OR IGNORE INTO points(user_id, code, role, part, amount, status, reason, gift_id, created_at) VALUES (?,?,?,'refund',?,'available',?,?,?)")
      .run(o.user_id, giftRef(id), o.role, o.points, `${o.gift_name} not sent: ${why}`, id, t);
    audit(by, 'gift rejected', { id, refund: o.points });
    return { ok: true, refunded: o.points };
  })();
}

const orderView = (o) => ({ id: o.id, reference: giftRef(o.id), gift: o.gift_name, points: o.points, status: o.status, courier: o.courier, tracking: o.tracking, note: o.note, createdAt: o.created_at, decidedAt: o.decided_at, dispatchedAt: o.dispatched_at });
export function myGifts(d, userId) {
  return d.prepare('SELECT * FROM gift_orders WHERE user_id=? ORDER BY id DESC LIMIT 30').all(userId).map(orderView);
}
export function adminGiftOrders(d) {
  return d.prepare(`SELECT o.*, u.name, u.phone, u.shop_name, u.town, g.photo FROM gift_orders o JOIN users u ON u.id=o.user_id JOIN gifts g ON g.id=o.gift_id
    ORDER BY CASE o.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, o.id DESC LIMIT 300`).all()
    .map((o) => ({ ...orderView(o), userId: o.user_id, role: o.role, name: o.name, phone: o.phone, shopName: o.shop_name, town: o.town, shipName: o.ship_name, shipPhone: o.ship_phone, address: o.address, pin: o.pin }));
}

// ---------- badges ----------
// Real activity only: scans that earned (or were held), plus approved purchase
// claims when the company runs claim mode. Opening balances never count.
function activity(d, userId) {
  return d.prepare(`SELECT substr(datetime(MIN(created_at), '+330 minutes'), 1, 7) m, MIN(created_at) at FROM points WHERE user_id=? AND code!='' AND part='now' AND amount>0 AND status!='void' AND reopened_at IS NULL GROUP BY code
    UNION ALL SELECT substr(datetime(created_at, '+330 minutes'), 1, 7), created_at FROM claims WHERE user_id=? AND status='approved'
    ORDER BY 2`).all(userId, userId);
}
export function badges(d, user) {
  const acts = activity(d, user.id);
  const n = acts.length;
  const months = [...new Set(acts.map((a) => a.m))];
  const at = (k) => (n >= k ? acts[k - 1].at : null);
  const out = [
    { id: 'first', name: 'First scan', hi: 'पहला स्कैन', need: 1, have: n, on: at(1) },
    { id: 'scans10', name: '10 scans', hi: '10 स्कैन', need: 10, have: n, on: at(10) },
    { id: 'scans50', name: '50 scans', hi: '50 स्कैन', need: 50, have: n, on: at(50) },
    { id: 'scans100', name: '100 scans', hi: '100 स्कैन', need: 100, have: n, on: at(100) },
    { id: 'months3', name: '3 months active', hi: '3 महीने लगातार काम', need: 3, have: months.length, on: null, unit: 'months' },
  ];
  if (user.role === 'electrician') {
    const v = d.prepare('SELECT COUNT(*) n FROM warranties WHERE electrician_id=?').get(user.id).n;
    out.push({ id: 'installs10', name: '10 verified installs', hi: '10 पक्की फिटिंग', need: 10, have: v, on: null, unit: 'installs' });
  } else {
    const v = d.prepare('SELECT COUNT(*) n FROM warranties WHERE retailer_id=? AND electrician_id IS NOT NULL').get(user.id).n;
    out.push({ id: 'sold10', name: '10 units fitted', hi: '10 सामान लगे', need: 10, have: v, on: null, unit: 'units' });
  }
  return out.map((b) => ({ ...b, have: Math.min(b.have, b.need), got: b.have >= b.need }));
}

// ---------- leaderboard ----------
export function maskPhone(p) {
  const s = String(p || '').replace(/\D/g, '');
  return s.length >= 10 ? `${s.slice(0, 2)}${'•'.repeat(s.length - 5)}${s.slice(-3)}` : '••••••';
}
const shortName = (u) => {
  const w = String(u.name || '').trim().split(/\s+/).filter(Boolean);
  return w.length ? (w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0]) : 'Member';
};
export function monthStart(now = Date.now()) { return sqlNow(Date.parse(`${ymd(now).slice(0, 7)}-01T00:00:00+05:30`)); }

/** Top 30 of one role by points earned this month (India time). Phones are masked; names shortened. */
export function leaderboard(d, viewer, now = Date.now()) {
  if (!viewer || !MEMBER.includes(viewer.role)) throw httpErr(403, 'The leaderboard is for retailers and electricians.');
  const rows = d.prepare(`SELECT u.id, u.name, u.phone, u.town, SUM(p.amount) pts FROM points p JOIN users u ON u.id=p.user_id
    WHERE u.role=? AND u.status='approved' AND u.deleted_at IS NULL AND p.role=u.role AND p.amount > 0 AND p.status != 'void'
      AND p.part NOT IN (${GIFT_PARTS.map(() => '?').join(',')}) AND p.code NOT LIKE 'OPENING-%' AND p.created_at >= ?
    GROUP BY u.id ORDER BY pts DESC, MIN(p.id) LIMIT 30`).all(viewer.role, ...GIFT_PARTS, monthStart(now));
  const top = rows.map((r, i) => ({ rank: i + 1, name: shortName(r), phone: maskPhone(r.phone), town: r.town || '', points: r.pts, you: r.id === viewer.id }));
  let you = top.find((r) => r.you) || null;
  if (!you) {
    const mine = d.prepare(`SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND role=? AND amount > 0 AND status != 'void' AND part NOT IN ('change','refund') AND code NOT LIKE 'OPENING-%' AND created_at >= ?`).get(viewer.id, viewer.role, monthStart(now)).n;
    you = { rank: null, points: mine, you: true };
  }
  return { ok: true, month: ymd(now).slice(0, 7), role: viewer.role, rows: top, you };
}

// ---------- points calculator ----------
// The Points list: every product that pays this role, with its photo, its family and its item
// code for the search. Points as a scan pays them (the product's own, else its group's).
export function calcProducts(d, role, s = settings(d)) {
  const eff = effectiveAll(d);
  return d.prepare(`SELECT p.*, COALESCE(g.name, p.category) fam, sg.name sub FROM products p LEFT JOIN product_groups g ON g.id=p.group_id
    LEFT JOIN product_groups sg ON sg.id=p.sub_group_id WHERE p.active=1 AND p.in_app=1 ORDER BY fam, p.name`).all()
    .map((p) => ({ id: p.id, name: p.name, category: p.fam || p.category, family: p.sub || p.fam || p.category || '', itemCode: p.item_code || '', pic: picFor(p, p.fam), rate: claimRate(eff(p), role, s) }))
    .filter((p) => p.rate > 0);
}
/** Points for a list of { productId, qty }, at the server's rates for this role. */
export function calculate(d, role, items, s = settings(d)) {
  if (!MEMBER.includes(role)) throw httpErr(403, 'The calculator is for retailers and electricians.');
  if (!Array.isArray(items) || !items.length) throw httpErr(400, 'Pick a product.');
  if (items.length > 30) throw httpErr(400, 'Up to 30 products at a time.');
  const nowPct = role === 'retailer' ? s.retailerNowPct : s.electricianNowPct;
  const lines = items.map((it) => {
    const p = effective(d, d.prepare('SELECT * FROM products WHERE id=? AND active=1').get(Math.round(Number(it?.productId)) || 0));
    if (!p) throw httpErr(400, 'One of the products is not in the list now.');
    const qty = Math.round(Number(it?.qty));
    if (!(qty >= 1 && qty <= 9999)) throw httpErr(400, 'Quantity: 1 to 9999.');
    const rate = claimRate(p, role, s);
    return { productId: p.id, name: p.name, qty, rate, points: rate * qty };
  });
  const total = lines.reduce((a, l) => a + l.points, 0);
  const claim = Number(s.claimMode) === 1;
  // A scan pays part now and part later (see the split in Rules); an approved claim pays all of it.
  const now = claim ? total : lines.reduce((a, l) => a + Math.round((l.rate * nowPct) / 100) * l.qty, 0);
  return { ok: true, lines, total, now, later: total - now, nowPct: claim ? 100 : nowPct, claimMode: claim ? 1 : 0 };
}
