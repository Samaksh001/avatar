import { fill } from './brand.mjs';
import { open, settings, sqlNow, addDays, audit, ADJUST_MAX } from './db.mjs';
import { normalize, isWellFormed, newCode } from './codes.mjs';
import { metres, box } from './geo.mjs';
import { randomBytes } from 'node:crypto';
import * as K from './kyc.mjs';
import * as S from './sales.mjs';
import * as B from './boosts.mjs';

export const RESULT = {
  BAD: 'bad_code',              // not a code at all (typo): nothing flagged
  UNKNOWN: 'unknown',           // a well-formed code we never made: counterfeit map
  GENUINE: 'genuine',           // guest: genuine + product
  EARNED: 'earned',             // points added (pending)
  HELD: 'held',                 // points added but held (inside a shop, over the daily cap)
  ALREADY: 'already',           // this role's points for this code were already taken
  NEEDS_APPROVAL: 'needs_approval',
  SALE_READY: 'sale_ready',
  SOLD: 'sold',                 // retailer: this unit's sale is already recorded
  DISPATCHED: 'dispatched',
  CLAIM_MODE: 'claim_mode',     // claimMode 1: a retailer/electrician scan checks the product; points come from claims
  BLOCKED: 'blocked',
};

const ymd = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10); // India's date
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

export function pointsFor(product, s = settings()) {
  const rlp = Number(product.rlp) || 0;
  const rule = (pct) => (rlp > 0 && Number(pct) > 0 ? Math.max(1, Math.round((rlp * Number(pct)) / 100)) : 0);
  return { retailer: product.retailer_pts ?? rule(s.retailerPctOfRlp), electrician: product.electrician_pts ?? rule(s.electricianPctOfRlp) };
}

// A product with its group defaults filled in: the product's own value wins,
// then its sub-group's, then its group's (then settings, in pointsFor / warranty).
export function effective(d, p) {
  if (!p || (p.group_id == null && p.sub_group_id == null)) return p;
  const g = (id) => (id == null ? null : d.prepare('SELECT warranty_months, guarantee_months, retailer_pts, electrician_pts, name FROM product_groups WHERE id=?').get(id));
  return withGroups(p, g(p.sub_group_id), g(p.group_id));
}
function withGroups(p, sub, grp) {
  const pickN = (k) => p[k] ?? sub?.[k] ?? grp?.[k] ?? null;
  return { ...p, warranty_months: pickN('warranty_months'), guarantee_months: pickN('guarantee_months'), retailer_pts: pickN('retailer_pts'), electrician_pts: pickN('electrician_pts'), group_name: grp?.name || '', sub_group_name: sub?.name || '' };
}
// effective() for a whole list: the groups are read once. Every list a member sees uses it, so a
// list shows exactly what a scan of that product pays.
export function effectiveAll(d) {
  const gs = new Map(d.prepare('SELECT id, warranty_months, guarantee_months, retailer_pts, electrician_pts, name FROM product_groups').all().map((g) => [g.id, g]));
  return (p) => (!p || (p.group_id == null && p.sub_group_id == null) ? p : withGroups(p, gs.get(p.sub_group_id), gs.get(p.group_id)));
}
export const warrantyMonthsOf = (p, s) => Math.max(0, Number(p?.warranty_months ?? s.defaultWarrantyMonths) || 0);
export const guaranteeMonthsOf = (p, s) => Math.max(0, Number(p?.guarantee_months ?? s.defaultGuaranteeMonths) || 0);
// months = the whole cover (the longer one); kind: guarantee / warranty / both / none.
export function coverOf(p, s) {
  const guarantee = guaranteeMonthsOf(p, s), warranty = warrantyMonthsOf(p, s);
  return { guarantee, warranty, months: Math.max(guarantee, warranty), kind: guarantee && warranty ? 'both' : guarantee ? 'guarantee' : warranty ? 'warranty' : 'none' };
}

export function productView(d, productId) {
  const p = effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(productId));
  if (!p) return null;
  const s = settings(d);
  return {
    id: p.id, name: p.name, itemCode: p.item_code, category: p.category, section: p.section, unit: p.unit,
    rlp: p.rlp, photo: p.photo, howTo: p.how_to, video: p.video_url,
    warrantyMonths: warrantyMonthsOf(p, s), guaranteeMonths: guaranteeMonthsOf(p, s), cover: coverOf(p, s), points: pointsFor(p, s),
  };
}

const lastFullPass = new WeakMap();
export function releaseDue(d = open(), now = Date.now(), opts = {}) {
  const t = sqlNow(now);
  const scoped = Object.prototype.hasOwnProperty.call(opts || {}, 'userId');
  const run = (uid) => {
    const w = uid === undefined ? '' : ' AND user_id=?', args = uid === undefined ? [] : [uid];
    const a = d.prepare(`UPDATE points SET status='available' WHERE status='pending' AND release_at <= ?${w}`).run(t, ...args).changes;
    const b = d.prepare(`UPDATE points SET status='pending', release_at=?, reason=reason || ' · released after ${settings(d).heldAutoReleaseDays} days' WHERE status='held' AND release_at IS NOT NULL AND release_at <= ? AND part='now'${w}`).run(t, t, ...args).changes;
    return a + b;
  };
  if (!scoped) { lastFullPass.set(d, now); return run(undefined); }
  let n = opts.userId == null ? 0 : run(opts.userId);
  if (Math.abs(now - (lastFullPass.get(d) ?? -Infinity)) >= 60e3) { lastFullPass.set(d, now); n += run(undefined); }
  return n;
}

export const SELLER_ROLES = ['retailer', 'partner'];
export const SHOP_ROLES = ['retailer', 'partner', 'stockist'];
export const EARNER_ROLES = ['retailer', 'electrician', 'partner', 'stockist'];
export const sellerPoints = (pts, role, s) => (role === 'partner' ? Math.round((pts * Number(s.partnerPointsPct ?? 100)) / 100) : pts);

export function addPoints(d, { userId, code, role, part, amount, status, releaseAt = null, reason = '', flagId = null }) {
  if (!amount) return null;
  d.prepare(`INSERT OR IGNORE INTO points(user_id, code, role, part, amount, status, release_at, reason, flag_id)
             VALUES (?,?,?,?,?,?,?,?,?)`).run(userId, code, role, part, amount, status, releaseAt, reason, flagId);
  return { part, amount, status };
}

// One flag per kind, member, code and day ('' = not tied to a day). Returns its id.
export function flag(d, kind, { userId = null, code = null, reason, day = '' }) {
  d.prepare('INSERT OR IGNORE INTO flags(kind, user_id, code, reason, day) VALUES (?,?,?,?,?)').run(kind, userId, code, reason, day);
  return d.prepare("SELECT id FROM flags WHERE kind=? AND IFNULL(user_id,0)=IFNULL(?,0) AND IFNULL(code,'')=IFNULL(?,'') AND day=?").get(kind, userId, code, day)?.id ?? null;
}

export const holdsOn = (s) => Number(s?.holdPoints) === 1;
// Points just earned: ready at once (holdDays 0, the default) or after the hold.
export const freshStatus = (now, s) => (Number(s.holdDays) > 0 ? { status: 'pending', releaseAt: sqlNow(addDays(now, Number(s.holdDays))) } : { status: 'available', releaseAt: sqlNow(now) });
export function holdFor(d, flagId, where, args, why) {
  if (!holdsOn(settings(d))) {
    const t = d.prepare(`UPDATE points SET flag_id=? WHERE ${where} AND status IN ('waiting','pending','held','available') AND reopened_at IS NULL`).run(flagId, ...args).changes;
    if (t) reopenFlag(d, flagId);
    return 0;
  }
  const n = d.prepare(`UPDATE points SET status='held', release_at=NULL, flag_id=?, reason=? WHERE ${where}
    AND status IN ('waiting','pending','held','available') AND reopened_at IS NULL`).run(flagId, why, ...args).changes;
  if (n) reopenFlag(d, flagId);
  return n;
}
// New points held under a flag an admin already decided: it goes back on the list.
export function reopenFlag(d, flagId) {
  if (flagId) d.prepare("UPDATE flags SET status='open', decided_by='' WHERE id=? AND status!='open'").run(flagId);
}

export function samePersonCheck(d, code) {
  const w = d.prepare('SELECT retailer_id, customer_phone FROM warranties WHERE code=?').get(code);
  if (!w) return null;
  const el = d.prepare("SELECT DISTINCT p.user_id id FROM points p WHERE p.code=? AND p.role='electrician' AND p.reopened_at IS NULL").get(code);
  if (!el) return null;
  const e = d.prepare('SELECT id, name, phone, pan FROM users WHERE id=?').get(el.id);
  const shop = w.retailer_id ? d.prepare('SELECT id, name, shop_name, phone, pan FROM users WHERE id=?').get(w.retailer_id) : null;
  if (!e || !shop || e.id === shop.id) return null;
  const panOf = (u) => String(u.pan || d.prepare('SELECT pan FROM kyc WHERE user_id=?').get(u.id)?.pan || '').trim().toUpperCase();
  const staffPhones = d.prepare("SELECT phone FROM users WHERE parent_id=? AND deleted_at IS NULL").all(shop.id).map((r) => r.phone);
  let why = '';
  if (w.customer_phone && w.customer_phone === e.phone) why = `sold to ${e.name || 'an electrician'}'s own number`;
  else if (e.phone && (e.phone === shop.phone || staffPhones.includes(e.phone))) why = 'the shop and the electrician use the same mobile';
  else if (panOf(e) && panOf(e) === panOf(shop)) why = 'the shop and the electrician have the same PAN';
  if (!why) return null;
  const id = flag(d, 'same_person', { userId: e.id, code, reason: `${shop.shop_name || shop.name} → ${e.name || e.phone} on ${code}: ${why}` });
  if (d.prepare('SELECT status FROM flags WHERE id=?').get(id)?.status !== 'open') return why;
  holdFor(d, id, 'code=? AND user_id IN (?,?)', [code, e.id, shop.id], `held for a check: ${why}`);
  return why;
}

// "Proof it really sold": an electrician scan or the recorded sale.
export function wakeRetailerLater(d, code, now, s) {
  const f = freshStatus(now, s);
  d.prepare("UPDATE points SET status=?, release_at=? WHERE code=? AND role='retailer' AND part='later' AND status='waiting'").run(f.status, f.releaseAt, code);
}

// Earning scans on the India day of `now` (the rows scans and sales really write:
// 'earned' / 'held' from a scan, 'sale' from a recorded sale).
function scansToday(d, userId, now) {
  const start = new Date(ymd(now) + 'T00:00:00+05:30').getTime();
  return d.prepare("SELECT COUNT(*) n FROM scans WHERE user_id=? AND at >= ? AND at < ? AND result IN ('earned','held','sale')").get(userId, sqlNow(start), sqlNow(start + 864e5)).n;
}
// The daily-limit hold: one flag per member and day, the held points tied to it.
function capHold(d, user, code, role, nowPart, cap, day, now, s) {
  const id = flag(d, 'cap', { userId: user.id, code: null, day, reason: `${user.shop_name || user.name}: more than ${cap} scans on ${day}` });
  reopenFlag(d, id);
  if (!holdsOn(s)) { const f = freshStatus(now, s); return addPoints(d, { userId: user.id, code, role, part: 'now', amount: nowPart, status: f.status, releaseAt: f.releaseAt, flagId: id }); }
  return addPoints(d, { userId: user.id, code, role, part: 'now', amount: nowPart, status: 'held', reason: `over the ${cap} a day limit`, flagId: id });
}

function nearAShop(d, geo, s, code) {
  if (geo?.lat == null) return null;
  // Where a retailer scanned this very unit…
  for (const r of d.prepare("SELECT lat, lng FROM scans WHERE code=? AND role='retailer' AND lat IS NOT NULL").all(code)) {
    const m = metres(geo, r); if (m != null && m <= s.shopRadiusM) return 'where the retailer scanned it';
  }
  // …or any approved retailer's shop.
  const b = box(geo, s.shopRadiusM);
  for (const r of d.prepare("SELECT shop_name, name, lat, lng FROM users WHERE role='retailer' AND status='approved' AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?").all(b.minLat, b.maxLat, b.minLng, b.maxLng)) {
    const m = metres(geo, r); if (m != null && m <= s.shopRadiusM) return `inside ${r.shop_name || r.name}'s shop`;
  }
  return null;
}

export function awardRetailer(d, user, code, product, geo, now, s, { late = false } = {}) {
  const taken = d.prepare("SELECT user_id FROM points WHERE code=? AND role='retailer' AND reopened_at IS NULL LIMIT 1").get(code);
  if (taken) return { result: RESULT.ALREADY, mine: taken.user_id === user.id };
  // A channel partner sells like a shop and earns partnerPointsPct % of the shop's points (Rules).
  const pts = sellerPoints(pointsFor(product, s).retailer, user.role, s);
  const nowPart = Math.round((pts * s.retailerNowPct) / 100);
  const capped = !late && scansToday(d, user.id, now) >= s.retailerDailyCap;
  const proof = d.prepare("SELECT 1 FROM warranties WHERE code=? UNION SELECT 1 FROM points WHERE code=? AND role='electrician'").get(code, code);
  const f = freshStatus(now, s);
  const out = [];
  if (capped) out.push(capHold(d, user, code, 'retailer', nowPart, s.retailerDailyCap, ymd(now), now, s));
  else out.push(addPoints(d, { userId: user.id, code, role: 'retailer', part: 'now', amount: nowPart, status: f.status, releaseAt: f.releaseAt }));
  out.push(addPoints(d, { userId: user.id, code, role: 'retailer', part: 'later', amount: pts - nowPart, status: proof ? f.status : 'waiting', releaseAt: proof ? f.releaseAt : null, reason: proof ? '' : 'paid when an electrician scans this unit' }));
  const held = capped && holdsOn(s);
  // Boosts: paid like the shop's own points (not on a late count at approval).
  const bonus = late ? null : B.payBonus(d, { role: 'retailer', user, code, product, base: pts, when: now, status: held ? 'held' : f.status, releaseAt: held ? null : f.releaseAt, flagId: held ? out[0]?.flagId ?? null : null });
  if (bonus) out.push(bonus);
  return { result: held ? RESULT.HELD : RESULT.EARNED, points: out.filter(Boolean), total: pts + (bonus?.amount || 0), ...(bonus ? { bonus: bonus.amount, boosts: bonus.boosts } : {}) };
}

function awardElectrician(d, user, code, product, geo, now, s, { late = false, credit = false, capDay = null } = {}) {
  const taken = d.prepare("SELECT user_id FROM points WHERE code=? AND role='electrician' AND reopened_at IS NULL LIMIT 1").get(code);
  if (taken) return { result: RESULT.ALREADY, mine: taken.user_id === user.id };
  const repl = d.prepare('SELECT replaces FROM warranties WHERE code=? AND replaces IS NOT NULL').get(code);
  if (repl) return { result: RESULT.EARNED, points: [], total: 0, replacement: repl.replaces };
  const pts = pointsFor(product, s).electrician;
  const nowPart = Math.round((pts * s.electricianNowPct) / 100);
  const warranty = d.prepare('SELECT code FROM warranties WHERE code=?').get(code);
  const capOn = capDay ?? now;
  const capped = !credit && scansToday(d, user.id, capOn) >= s.electricianDailyCap;
  const inside = warranty || credit ? null : nearAShop(d, geo, s, code);
  const acc = geo?.acc == null || geo.acc === '' ? null : Number(geo.acc);
  const rough = !warranty && !credit && !inside && (geo?.lat == null || geo?.lng == null || (acc != null && Number.isFinite(acc) && acc > Number(s.gpsAccuracyM)));
  const f = freshStatus(now, s);
  const hold = holdsOn(s);
  const out = [];
  let result = RESULT.EARNED, why = '', flagId = null;
  if (capped) {
    if (hold) { result = RESULT.HELD; why = `over the ${s.electricianDailyCap} a day limit`; }
    out.push(capHold(d, user, code, 'electrician', nowPart, s.electricianDailyCap, ymd(capOn), now, s));
  } else if (inside || rough) {
    const where = inside ? `scanned ${inside}` : geo?.lat == null || geo?.lng == null ? 'scanned with no location' : `location only accurate to ${Math.round(acc)} m`;
    flagId = flag(d, inside ? 'inside_shop' : 'no_location', { userId: user.id, code, reason: `${user.name} ${inside ? `scanned ${code} ${inside}` : `${code}: ${where}`}` });
    if (hold) {
      result = RESULT.HELD; why = `${where}: paid when the shop records the sale, or in ${s.heldAutoReleaseDays} days`;
      out.push(addPoints(d, { userId: user.id, code, role: 'electrician', part: 'now', amount: nowPart, status: 'held', releaseAt: sqlNow(addDays(now, s.heldAutoReleaseDays)), reason: why, flagId }));
    } else out.push(addPoints(d, { userId: user.id, code, role: 'electrician', part: 'now', amount: nowPart, status: f.status, releaseAt: f.releaseAt, flagId }));
  } else out.push(addPoints(d, { userId: user.id, code, role: 'electrician', part: 'now', amount: nowPart, status: f.status, releaseAt: f.releaseAt }));
  out.push(addPoints(d, { userId: user.id, code, role: 'electrician', part: 'handshake', amount: pts - nowPart, status: warranty ? f.status : 'waiting', releaseAt: warranty ? f.releaseAt : null, reason: warranty ? '' : 'paid when the shop records the sale' }));
  const heldNow = result === RESULT.HELD;
  const bonus = credit ? null : B.payBonus(d, { role: 'electrician', user, code, product, base: pts, when: late && capDay ? capDay : now, status: heldNow ? 'held' : f.status, releaseAt: heldNow ? null : f.releaseAt, flagId: heldNow ? flagId : null });
  if (bonus) out.push(bonus);
  if (warranty) d.prepare('UPDATE warranties SET electrician_id=COALESCE(electrician_id, ?) WHERE code=?').run(user.id, code);
  wakeRetailerLater(d, code, now, s);
  if (warranty) {
    const same = samePersonCheck(d, code);
    // With holds off the points stay paid (holdFor only ties them to the flag), so never say "held".
    if (same && hold) { result = RESULT.HELD; why = `held for a check: ${same}`; }
  }
  return { result, why, points: out.filter(Boolean), total: pts + (bonus?.amount || 0), ...(bonus ? { bonus: bonus.amount, boosts: bonus.boosts } : {}) };
}

export function resolveLegacy(d, raw) {
  let s = String(raw || '').trim();
  const m = s.match(/\/q\/([^?#\s]+)/);
  if (m) { try { s = decodeURIComponent(m[1]); } catch { s = m[1]; } }
  s = s.replace(/\s/g, '');
  if (s.length < 6 || s.length > 40) return null;
  return d.prepare('SELECT legacy, code FROM legacy_codes WHERE legacy=?').get(s)
    || d.prepare('SELECT legacy, code FROM legacy_codes WHERE legacy_upper=?').get(s.toUpperCase()) || null;
}
export const resolveCode = (d, raw) => resolveLegacy(d, raw)?.code || normalize(raw);

export function scan(d, { raw, user = null, geo = null, pin = '', ua = '', ip = '', now = Date.now() }) {
  const s = settings(d);
  releaseDue(d, now, { userId: user?.id ?? null });
  const legacy = resolveLegacy(d, raw);
  const code = legacy ? legacy.code : normalize(raw);
  const role = user ? user.role : 'guest';
  const log = (result, known) => d.prepare('INSERT INTO scans(code, known, user_id, role, result, at, lat, lng, acc, pin, ua, ip) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(code, known ? 1 : 0, user?.id ?? null, role, result, sqlNow(now), geo?.lat ?? null, geo?.lng ?? null, geo?.acc ?? null, String(pin || '').slice(0, 6), String(ua).slice(0, 200), String(ip).slice(0, 64));

  if (!isWellFormed(code)) { log(RESULT.BAD, false); return { result: RESULT.BAD, code }; }
  const row = d.prepare('SELECT * FROM codes WHERE code=?').get(code);
  if (!row) {
    log(RESULT.UNKNOWN, false);
    flag(d, 'counterfeit', { code, reason: `Code ${code} is not one we made${pin ? ` (pin ${pin})` : ''}` });
    return { result: RESULT.UNKNOWN, code };
  }
  const product = effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(row.product_id));
  const view = productView(d, row.product_id);
  const base = { code, product: view, dispatched: !!row.dispatched_at, ...(legacy ? { printed: legacy.legacy } : {}) };

  // A known code scanned far apart by different people: maybe a copied code.
  if (geo?.lat != null && role !== 'godown' && role !== 'admin') {
    const far = d.prepare("SELECT lat, lng FROM scans WHERE code=? AND lat IS NOT NULL AND role NOT IN ('godown','admin') AND IFNULL(user_id,-1) != IFNULL(?,-2)").all(code, user?.id ?? null)
      .some((r) => (metres(geo, r) || 0) > 100000);
    if (far) flag(d, 'two_cities', { code, reason: `Code ${code} scanned more than 100 km apart: possible copy` });
  }

  const tx = d.transaction(() => {
    if (user && user.status === 'blocked') { log(RESULT.BLOCKED, true); return { ...base, result: RESULT.BLOCKED }; }
    const sold = d.prepare('SELECT retailer_id FROM warranties WHERE code=?').get(code);
    if ((SELLER_ROLES.includes(role) || role === 'electrician') && Number(s.claimMode) === 1) {
      log(RESULT.CLAIM_MODE, true);
      return { ...base, result: RESULT.CLAIM_MODE, registered: !!sold, ...(SELLER_ROLES.includes(role) ? { canSell: !sold, sale: sold ? S.saleView(d, code) : null } : {}) };
    }
    if (SELLER_ROLES.includes(role) || role === 'electrician') {
      if (user.status !== 'approved') { log(RESULT.NEEDS_APPROVAL, true); return { ...base, result: RESULT.NEEDS_APPROVAL }; }
      if (SELLER_ROLES.includes(role)) {
        if (sold) { log(RESULT.SOLD, true); return { ...base, result: RESULT.SOLD, mine: sold.retailer_id === user.id, sale: sold.retailer_id === user.id ? S.saleView(d, code) : S.publicSale(d, code) }; }
        const taken = d.prepare("SELECT 1 FROM points WHERE code=? AND role='retailer' AND reopened_at IS NULL").get(code);
        log(RESULT.SALE_READY, true);
        return { ...base, result: RESULT.SALE_READY, points: taken ? 0 : sellerPoints(pointsFor(product, s).retailer, role, s), pointsTaken: !!taken, saleDate: ymd(now), backdateDays: s.saleBackdateDays };
      }
      const out = awardElectrician(d, user, code, product, geo, now, s);
      log(out.result, true);
      return { ...base, ...out, ...(out.result === RESULT.ALREADY && sold ? { sale: S.publicSale(d, code) } : {}) };
    }
    log(RESULT.GENUINE, true);
    return { ...base, result: RESULT.GENUINE, registered: !!sold, sale: sold ? S.publicSale(d, code) : null };
  });
  return tx();
}

// ---------- warranty ----------
export function addMonths(dateStr, months) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < day) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
export { ymd };

// ---------- accounts ----------
export function newReferralCode(d) {
  const A = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  for (;;) {
    const c = [...randomBytes(6)].map((b) => A[b % A.length]).join('');
    if (!d.prepare('SELECT 1 FROM users WHERE referral_code=?').get(c)) return c;
  }
}

export function approve(d, userId, by, { shopKey = null, now = Date.now() } = {}) {
  const s = settings(d);
  const u = d.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!u) throw httpErr(404, 'No such person.');
  if (!['retailer', 'electrician', 'godown', 'admin', 'stockist', 'partner'].includes(u.role)) throw httpErr(400, 'Customers do not need approval.');
  return d.transaction(() => {
    if (SHOP_ROLES.includes(u.role) && shopKey) {
      const shop = d.prepare('SELECT * FROM shops WHERE key=?').get(shopKey);
      if (!shop) throw httpErr(400, 'Pick the shop from the Tally list.');
      d.prepare('UPDATE users SET shop_key=?, shop_name=COALESCE(NULLIF(shop_name,\'\'), ?) WHERE id=?').run(shopKey, shop.ledger, userId);
    }
    d.prepare("UPDATE users SET status='approved', approved_by=?, approved_at=? WHERE id=?").run(by, sqlNow(now), userId);
    audit(by, 'approve', { userId, role: u.role, shopKey });
    let counted = 0;
    // A retailer's scan before approval had no customer mobile, so it is not a sale: only electricians' count.
    if (u.role === 'electrician' && Number(s.claimMode) !== 1) {
      const fresh = d.prepare('SELECT * FROM users WHERE id=?').get(userId);
      const since = sqlNow(addDays(now, -s.approveLateScanDays));
      for (const sc of d.prepare("SELECT * FROM scans WHERE user_id=? AND result='needs_approval' AND at >= ? ORDER BY at").all(userId, since)) {
        const row = d.prepare('SELECT * FROM codes WHERE code=?').get(sc.code);
        if (!row) continue;
        const product = effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(row.product_id));
        const geo = sc.lat != null ? { lat: sc.lat, lng: sc.lng, acc: sc.acc } : null;
        const scannedAt = Date.parse(String(sc.at).replace(' ', 'T') + 'Z');
        const out = awardElectrician(d, fresh, sc.code, product, geo, now, s, { late: true, capDay: Number.isFinite(scannedAt) ? scannedAt : now });
        if (out.result !== RESULT.ALREADY) { counted++; d.prepare('UPDATE scans SET result=? WHERE id=?').run(out.result, sc.id); }
      }
    }
    return { ok: true, counted };
  })();
}

// ---------- wallet ----------
export function wallet(d, userId, now = Date.now()) {
  releaseDue(d, now, { userId });
  const sum = {};
  for (const r of d.prepare("SELECT status, SUM(amount) n FROM points WHERE user_id=? AND NOT (part='adjust' AND status='pending' AND release_at IS NULL) GROUP BY status").all(userId)) sum[r.status] = r.n;
  const u = d.prepare('SELECT role FROM users WHERE id=?').get(userId);
  const verified = u?.role === 'electrician'
    ? d.prepare("SELECT COUNT(*) n FROM warranties WHERE electrician_id=? AND created_at >= ?").get(userId, sqlNow(addDays(now, -90))).n : 0;
  const level = verified >= 80 ? 'Platinum' : verified >= 30 ? 'Gold' : verified >= 10 ? 'Silver' : 'Bronze';
  const next = verified >= 80 ? null : verified >= 30 ? { level: 'Platinum', at: 80 } : verified >= 10 ? { level: 'Gold', at: 30 } : { level: 'Silver', at: 10 };
  const history = d.prepare(`SELECT p.code, p.part, p.amount, p.status, p.release_at, p.reason, p.created_at, COALESCE(pr.name, CASE WHEN p.part='claim' THEN 'Purchase claim' WHEN p.part='change' THEN 'Gift: points left over' WHEN p.part='refund' THEN 'Gift: points back' ELSE 'Opening balance' END) product
    FROM points p LEFT JOIN codes c ON c.code=p.code LEFT JOIN products pr ON pr.id=c.product_id WHERE p.user_id=? ORDER BY p.id DESC LIMIT 60`).all(userId);
  const payouts = d.prepare('SELECT id, kind, amount, tds, tds_due, tds_carry, upi AS dest, status, ref, hold_reason, utr, paid_on, created_at, decided_at FROM payouts WHERE user_id=? ORDER BY id DESC LIMIT 20').all(userId);
  return {
    available: sum.available || 0, pending: sum.pending || 0, waiting: sum.waiting || 0, held: sum.held || 0,
    requested: sum.requested || 0, paid: sum.paid || 0,
    verifiedInstalls90: verified, level, next, history, payouts,
  };
}

function fyStart(now) { const d = new Date(now + 5.5 * 3600e3); const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; return `${y}-04-01`; }

// how: 'money' = UPI or bank, anything else = a credit on the next Tally bill. A shop picks; an
// electrician is always paid money.
export function requestPayout(d, user, now = Date.now(), { how = '' } = {}) {
  const s = settings(d);
  releaseDue(d, now, { userId: user.id });
  if (user.status !== 'approved') throw httpErr(403, 'Your account is waiting for approval.');
  const avail = d.prepare("SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND status='available'").get(user.id).n;
  if (avail < s.minPayout) throw httpErr(400, `You can cash out from ₹${s.minPayout}. You have ₹${avail} ready.`);
  const blocked = K.payoutBlock(d, user, s);
  if (blocked) throw httpErr(403, blocked);
  const k = K.rowOf(d, user.id);
  const bank = bankReady(k, s);
  const kind = user.role !== 'electrician' && how !== 'money' ? 'bill_credit' : bank ? 'bank' : 'upi';
  if (kind !== 'bill_credit' && k?.bank_check === 'INVALID') throw httpErr(400, `The bank says this ${kind === 'bank' ? 'account' : 'UPI ID'} is not right. Check your UPI or bank details.`);
  if (kind === 'upi' && !user.upi) throw httpErr(400, 'Add your UPI ID first (Profile).');
  const dest = kind === 'bank' ? `${k.bank_name || 'Bank'} A/c ${K.maskTail(k.account_no)} · ${k.ifsc}` : user.upi || '';
  const fyPaid = d.prepare("SELECT COALESCE(SUM(amount),0) n FROM payouts WHERE user_id=? AND status IN ('requested','approved','on_hold','paid') AND created_at >= ?").get(user.id, fyStart(now)).n;
  const crosses = fyPaid + avail > s.tdsThreshold;
  if (crosses && !user.pan) throw httpErr(400, `Your rewards this year pass ₹${s.tdsThreshold.toLocaleString('en-IN')}. Add your PAN (Profile) so we can cash out with TDS.`);
  const due = crosses ? Math.round(((fyPaid > s.tdsThreshold ? avail : fyPaid + avail) * 10) / 100) : 0;
  const owed = d.prepare("SELECT COALESCE(SUM(tds_due),0) - COALESCE(SUM(tds),0) n FROM payouts WHERE user_id=? AND status IN ('requested','approved','on_hold','paid') AND created_at >= ?").get(user.id, fyStart(now)).n;
  const carry = Math.max(0, owed);
  const tds = Math.min(due + carry, avail);
  return d.transaction(() => {
    const id = d.prepare('INSERT INTO payouts(user_id, kind, amount, tds, tds_due, tds_carry, upi) VALUES (?,?,?,?,?,?,?)').run(user.id, kind, avail, tds, due, carry, dest).lastInsertRowid;
    d.prepare("UPDATE points SET status='requested', payout_id=? WHERE user_id=? AND status='available'").run(id, user.id);
    return { ok: true, id, amount: avail, tds, tdsDue: due, tdsCarried: carry, tdsLeft: due + carry - tds };
  })();
}

const bankReady = (k, s) => !!(k?.pref === 'bank' && k.account_no && k.ifsc && (k.status === 'approved' || Number(s.kycForPayout) !== 1));

function payoutDest(d, user, kind) {
  const k = K.rowOf(d, user.id);
  if (kind === 'bank') return bankReady(k, settings(d)) ? `${k.bank_name || 'Bank'} A/c ${K.maskTail(k.account_no)} · ${k.ifsc}` : null;
  if (kind === 'upi') return user.upi || null;
  return null;
}

export function checkPayable(d, p, status = 'paid') {
  const m = d.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
  if (!m || m.deleted_at) throw httpErr(409, 'This member is gone. Reject the payout.');
  if (m.status === 'blocked') throw httpErr(409, 'This member is blocked. Reject or hold the payout.');
  const blocked = K.payoutBlock(d, m, settings(d));
  if (blocked) throw httpErr(409, `KYC is not approved now, so this can't be ${status}: ${blocked}`);
  if (p.kind === 'upi' || p.kind === 'bank') {
    const dest = payoutDest(d, m, p.kind);
    if (!dest || dest !== p.upi) throw httpErr(409, `The member's payout details changed after they asked (asked to: ${p.upi || 'none'}; now: ${dest || 'none'}). Reject it so he can ask again.`);
  }
}
// The payout service (RazorpayX) says the money went: the bank's word, so nothing here may refuse it.
export function settlePaid(d, id, { utr, by, now = Date.now() }) {
  const p = d.prepare('SELECT * FROM payouts WHERE id=?').get(id);
  d.prepare("UPDATE payouts SET status='paid', ref=?, utr=?, paid_on=?, hold_reason='', decided_by=?, decided_at=? WHERE id=?").run(utr, utr, ymd(now), by, sqlNow(now), id);
  d.prepare("UPDATE points SET status='paid' WHERE payout_id=?").run(id);
  audit(by, 'payout paid', { id, userId: p.user_id, utr, paidOn: ymd(now) });
}
export function unsettle(d, id, { reason, by, now = Date.now() }) {
  const p = d.prepare('SELECT * FROM payouts WHERE id=?').get(id);
  d.prepare("UPDATE payouts SET status='on_hold', ref=?, utr='', paid_on=NULL, hold_reason=?, decided_by=?, decided_at=? WHERE id=?").run(reason.slice(0, 80), reason.slice(0, 200), by, sqlNow(now), id);
  d.prepare("UPDATE points SET status='requested' WHERE payout_id=?").run(id);
  audit(by, 'payout on_hold', { id, userId: p.user_id, reason });
}
// With RazorpayX right now: nobody may also pay it by hand, or give the points back.
const withBank = (d, id) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE name='payout_sends'").get()
  && !!d.prepare("SELECT 1 FROM payout_sends WHERE payout_id=? AND mode='live' AND status IN ('sending','unknown','pending','review')").get(id);

// Marking a payout paid needs the transaction ID (UTR, or the bill number for
// a credit) and the day the money went: the member sees both in Wallet.
export function decidePayout(d, id, { status, ref = '', reason = '', utr = '', paidOn = '', by, now = Date.now() }) {
  const p = d.prepare('SELECT * FROM payouts WHERE id=?').get(id);
  if (!p) throw httpErr(404, 'No such payout.');
  const allowed = { requested: ['approved', 'rejected', 'on_hold'], approved: ['paid', 'rejected', 'on_hold'], on_hold: ['approved', 'rejected'] }[p.status] || [];
  if (!allowed.includes(status)) throw httpErr(400, `A ${p.status.replace('_', ' ')} payout can't be marked ${String(status).replace('_', ' ')}.`);
  if (withBank(d, id)) throw httpErr(409, "This payment is with RazorpayX. Wait for its answer first.");
  const holdWhy = String(reason || ref || '').trim();
  if (status === 'on_hold' && holdWhy.length < 3) throw httpErr(400, 'Say why the payout is on hold: the member sees this.');
  if (status === 'approved' || status === 'paid') {
    checkPayable(d, p, status);
  }
  let txn = '', day = null;
  if (status === 'paid') {
    txn = String(utr || ref || '').trim().replace(/\s+/g, '');
    if (!txn) throw httpErr(400, p.kind !== 'bill_credit' ? 'Type the UTR (transaction ID) from your bank app.' : 'Type the bill number the credit went on.');
    if (!/^[A-Za-z0-9/-]{4,30}$/.test(txn)) throw httpErr(400, 'The UTR is 4 to 30 letters or numbers, no spaces.');
    day = String(paidOn || '').trim() || ymd(now);
    const t = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day + 'T00:00:00Z') : NaN;
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== day) throw httpErr(400, 'Pick the transfer date.');
    if (day > ymd(now)) throw httpErr(400, 'The transfer date cannot be in the future.');
    if (day < String(p.created_at).slice(0, 10)) throw httpErr(400, 'The transfer date is before the cash-out was asked.');
    const dup = d.prepare("SELECT id FROM payouts WHERE id != ? AND status='paid' AND UPPER(utr)=UPPER(?) LIMIT 1").get(id, txn);
    if (dup) throw httpErr(409, `This ${p.kind !== 'bill_credit' ? 'UTR' : 'bill number'} is already on payout #${dup.id}. Check the transaction ID.`);
  }
  return d.transaction(() => {
    const keepRef = status === 'paid' ? txn : status === 'on_hold' ? holdWhy.slice(0, 80) : String(ref || '').slice(0, 80);
    const holdReason = status === 'on_hold' ? holdWhy.slice(0, 200) : p.hold_reason || '';
    d.prepare('UPDATE payouts SET status=?, ref=?, utr=?, paid_on=?, hold_reason=?, decided_by=?, decided_at=? WHERE id=?').run(status, keepRef, txn, day, holdReason, by, sqlNow(now), id);
    if (status === 'paid') d.prepare("UPDATE points SET status='paid' WHERE payout_id=?").run(id);
    if (status === 'rejected') d.prepare("UPDATE points SET status='available', payout_id=NULL WHERE payout_id=?").run(id);
    audit(by, `payout ${status}`, { id, userId: p.user_id, utr: txn, paidOn: day, ...(status === 'on_hold' || status === 'rejected' ? { reason: keepRef } : {}) });
    return { ok: true };
  })();
}

// ---------- purchase claims (claimMode 1) ----------
export const claimRef = (id) => `CL-${String(id).padStart(5, '0')}`;
// Points per unit for this member's role: the same server-side rate a scan uses.
export const claimRate = (product, role, s) => (role === 'retailer' || role === 'electrician' ? pointsFor(product, s)[role] : 0);

export function claimProducts(d, role, s = settings(d)) {
  const eff = effectiveAll(d);
  return d.prepare('SELECT * FROM products WHERE active=1 AND in_app=1 ORDER BY category, name').all()
    .map((p) => ({ id: p.id, name: p.name, category: p.category, itemCode: p.item_code, rate: claimRate(eff(p), role, s) }))
    .filter((p) => p.rate > 0);
}

export function submitClaim(d, user, { productId, qty, shop = '', billNo = '', photoHash = '', savePhoto = null, now = Date.now() }) {
  const s = settings(d);
  if (Number(s.claimMode) !== 1) throw httpErr(403, 'Claims are off. Scan the code on the product instead.');
  if (!user || !['retailer', 'electrician'].includes(user.role)) throw httpErr(403, 'Claims are for retailers and electricians.');
  if (user.status !== 'approved') throw httpErr(403, 'Your account is waiting for approval.');
  const p = effective(d, d.prepare('SELECT * FROM products WHERE id=? AND active=1').get(Math.round(Number(productId)) || 0));
  if (!p) throw httpErr(400, 'Pick the product.');
  if (!claimRate(p, user.role, s)) throw httpErr(400, 'This product has no points yet.');
  const n = Math.round(Number(qty));
  if (!(n >= 1 && n <= s.claimMaxQty)) throw httpErr(400, `Quantity: 1 to ${s.claimMaxQty}.`);
  const shopName = String(shop || '').trim().slice(0, 80);
  if (shopName.length < 2) throw httpErr(400, 'Type the shop you bought from.');
  if (!photoHash || !savePhoto) throw httpErr(400, 'Add a photo of the bill.');
  if (photoHash && d.prepare("SELECT 1 FROM claims WHERE photo_hash=? AND status!='rejected'").get(photoHash)) throw httpErr(409, 'This bill photo was already sent with another claim.');
  const today = sqlNow(new Date(ymd(now) + 'T00:00:00+05:30').getTime());
  const sent = d.prepare("SELECT COUNT(*) n FROM claims WHERE user_id=? AND created_at >= ? AND status!='rejected'").get(user.id, today).n;
  if (sent >= s.claimDailyMax) throw httpErr(429, `You can send ${s.claimDailyMax} claims a day. Send the rest tomorrow.`);
  const photo = savePhoto();
  const id = d.prepare('INSERT INTO claims(user_id, role, product_id, qty, shop, bill_no, bill_photo, photo_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(user.id, user.role, p.id, n, shopName, String(billNo || '').trim().slice(0, 40), photo, photoHash, sqlNow(now)).lastInsertRowid;
  return { ok: true, id, reference: claimRef(id) };
}

// Approve (points = the product's rate now × the units the admin accepts, never
// a number from the phone) or reject. Approved points wait the usual hold.
export function decideClaim(d, id, { status, qty, note = '', by, now = Date.now() }) {
  const s = settings(d);
  const c = d.prepare('SELECT * FROM claims WHERE id=?').get(id);
  if (!c) throw httpErr(404, 'No such claim.');
  if (c.status !== 'pending') throw httpErr(400, `This claim is already ${c.status}.`);
  if (!['approved', 'rejected'].includes(status)) throw httpErr(400, 'Approve or reject.');
  const why = String(note || '').trim().slice(0, 200);
  if (status === 'rejected') {
    if (why.length < 3) throw httpErr(400, 'Say why, in a few words. The member sees it.');
    d.prepare("UPDATE claims SET status='rejected', note=?, decided_by=?, decided_at=? WHERE id=?").run(why, by, sqlNow(now), id);
    audit(by, 'claim rejected', { id });
    return { ok: true };
  }
  const n = qty === undefined || qty === null || qty === '' ? c.qty : Math.round(Number(qty));
  if (!(n >= 1 && n <= c.qty)) throw httpErr(400, `Approve between 1 and ${c.qty} units.`);
  const p = d.prepare('SELECT * FROM products WHERE id=?').get(c.product_id);
  const rate = claimRate(p, c.role, s);
  if (!rate) throw httpErr(400, 'This product has no points. Set its points first.');
  const pts = rate * n;
  return d.transaction(() => {
    d.prepare("UPDATE claims SET status='approved', approved_qty=?, rate=?, points=?, note=?, decided_by=?, decided_at=? WHERE id=?").run(n, rate, pts, why, by, sqlNow(now), id);
    const f = freshStatus(now, s);
    addPoints(d, { userId: c.user_id, code: claimRef(id), role: c.role, part: 'claim', amount: pts, status: f.status, releaseAt: f.releaseAt, reason: `${n} × ${p.name} from ${c.shop}` });
    audit(by, 'claim approved', { id, qty: n, rate, points: pts });
    return { ok: true, points: pts, rate, qty: n };
  })();
}

export function myClaims(d, userId) {
  return d.prepare(`SELECT c.id, c.qty, c.approved_qty, c.points, c.shop, c.bill_no, c.status, c.note, c.created_at, c.decided_at, p.name product
    FROM claims c JOIN products p ON p.id=c.product_id WHERE c.user_id=? ORDER BY c.id DESC LIMIT 30`).all(userId).map((c) => ({ ...c, reference: claimRef(c.id) }));
}

// ---------- codes and dispatch ----------
export function makeBatch(d, { productId, qty, supplier = '', batchNo = '', madeOn = '', note = '', by = '' }) {
  const n = Math.round(Number(qty));
  if (!(n >= 1 && n <= 50000)) throw httpErr(400, 'Make between 1 and 50,000 codes at a time.');
  if (!d.prepare('SELECT 1 FROM products WHERE id=?').get(productId)) throw httpErr(400, 'Pick a product.');
  return d.transaction(() => {
    const id = d.prepare('INSERT INTO batches(product_id, qty, supplier, batch_no, made_on, note, created_by) VALUES (?,?,?,?,?,?,?)')
      .run(productId, n, supplier, batchNo, madeOn, note, by).lastInsertRowid;
    const ins = d.prepare('INSERT OR IGNORE INTO codes(code, product_id, batch_id) VALUES (?,?,?)');
    let made = 0;
    while (made < n) made += ins.run(newCode(), productId, id).changes;
    audit(by, 'make codes', { batch: id, productId, qty: n });
    return { ok: true, batchId: id, qty: n };
  })();
}

export function dispatch(d, { codes, shopKey, billNo, by, now = Date.now() }) {
  const shop = d.prepare('SELECT * FROM shops WHERE key=?').get(shopKey);
  if (!shop) throw httpErr(400, 'Pick the shop.');
  if (!String(billNo || '').trim()) throw httpErr(400, 'Type the Tally bill number.');
  const out = { done: [], already: [], unknown: [] };
  d.transaction(() => {
    for (const raw of codes || []) {
      const code = resolveCode(d, raw);
      const row = d.prepare('SELECT dispatched_at, bill_no, shop_ledger FROM codes WHERE code=?').get(code);
      if (!row) { out.unknown.push(code); continue; }
      if (row.dispatched_at) { out.already.push({ code, bill: row.bill_no, shop: row.shop_ledger }); continue; }
      d.prepare('UPDATE codes SET dispatched_at=?, bill_no=?, shop_ledger=?, shop_firm=?, dispatched_by=? WHERE code=?')
        .run(sqlNow(now), String(billNo).trim().slice(0, 40), shop.ledger, shop.firm, by, code);
      out.done.push(code);
    }
  })();
  return out;
}

export function adjustPoints(d, userId, { amount, reason, allowNegative = false, proof = '', by, byId = null, now = Date.now() }) {
  const u = d.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!u || u.deleted_at) throw httpErr(404, 'No such member.');
  if (!EARNER_ROLES.includes(u.role)) throw httpErr(400, 'Only members who earn have points.');
  const n = Math.trunc(Number(amount));
  if (!Number.isFinite(n) || n === 0) throw httpErr(400, 'Type the points to add (+) or take off (−).');
  if (Math.abs(n) > ADJUST_MAX) throw httpErr(400, `A hand adjustment can be at most ${ADJUST_MAX.toLocaleString('en-IN')} points. Split it or check the number.`);
  const s = settings(d);
  const needsSecond = Math.abs(n) > Number(s.adjustApproveAbove);
  const why = String(reason || '').trim().slice(0, 300);
  if (why.length < 5) throw httpErr(400, 'Say why, in at least 5 letters. It shows in the ledger.');
  releaseDue(d, now, { userId });
  const avail = d.prepare("SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND status='available'").get(userId).n;
  if (n < 0 && avail + n < 0 && !allowNegative) throw httpErr(400, `This takes the ready balance below 0 (it has ${avail}). Tick "allow negative" if that is right.`);
  return d.transaction(() => {
    const seq = d.prepare("SELECT COUNT(*) n FROM points WHERE part='adjust'").get().n + 1;
    let code = `ADJ-${seq}`;
    while (d.prepare('SELECT 1 FROM points WHERE code=?').get(code)) code = `ADJ-${seq}-${randomBytes(2).toString('hex')}`;
    const id = d.prepare("INSERT INTO points(user_id, code, role, part, amount, status, reason, proof, created_at, made_by) VALUES (?,?,?,'adjust',?,?,?,?,?,?)")
      .run(userId, code, u.role, n, needsSecond ? 'pending' : 'available', why, proof || '', sqlNow(now), String(byId ?? by ?? '')).lastInsertRowid;
    audit(by, needsSecond ? 'points.adjust.asked' : 'points.adjust', { id: userId, pointsId: id, code, amount: n, reason: why, before: avail, after: needsSecond ? avail : avail + n, allowNegative: !!(allowNegative && avail + n < 0), proof: proof || '', ...(needsSecond ? { waits: 'second owner' } : {}) });
    return needsSecond
      ? { ok: true, code, amount: n, pointsId: id, pending: true, available: avail, note: `Above ${Number(s.adjustApproveAbove).toLocaleString('en-IN')} points: it waits for a second owner to approve it.` }
      : { ok: true, code, amount: n, pointsId: id, available: avail + n };
  })();
}

export function decideAdjustment(d, pointsId, { status, by, byId, allowNegative = false, now = Date.now() }) {
  const p = d.prepare("SELECT * FROM points WHERE id=? AND part='adjust'").get(pointsId);
  if (!p) throw httpErr(404, 'No such adjustment.');
  if (p.status !== 'pending' || p.release_at != null) throw httpErr(400, `This adjustment is already ${p.status}.`);
  if (!['approved', 'rejected'].includes(status)) throw httpErr(400, 'Approve or reject.');
  const owners = d.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND admin_level='owner' AND status='approved' AND deleted_at IS NULL").get().n;
  const own = p.made_by !== '' && p.made_by === String(byId ?? by ?? '');
  if (own && owners > 1) throw httpErr(403, 'Another owner must approve this: you made it.');
  if (status === 'approved' && p.amount < 0) {
    const avail = d.prepare("SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND status='available'").get(p.user_id).n;
    if (avail + p.amount < 0 && !allowNegative) throw httpErr(400, `This takes the ready balance below 0 (it has ${avail}). Tick "allow negative" if that is right.`);
  }
  return d.transaction(() => {
    d.prepare('UPDATE points SET status=? WHERE id=?').run(status === 'approved' ? 'available' : 'void', p.id);
    audit(by, `points.adjust.${status === 'approved' ? 'approve' : 'reject'}`, { id: p.user_id, pointsId: p.id, code: p.code, amount: p.amount, madeBy: p.made_by, ...(own ? { soleOwner: true } : {}) });
    return { ok: true, status: status === 'approved' ? 'available' : 'void' };
  })();
}

export function creditCode(d, userId, raw, { by, reason = '', now = Date.now() }) {
  const s = settings(d);
  const u = d.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!u || u.deleted_at) throw httpErr(404, 'No such member.');
  if (![...SELLER_ROLES, 'electrician'].includes(u.role)) throw httpErr(400, 'Only retailers and electricians earn from codes.');
  if (u.status !== 'approved') throw httpErr(400, 'Approve the member first.');
  const legacy = resolveLegacy(d, raw);
  const code = legacy ? legacy.code : normalize(raw);
  if (!isWellFormed(code)) throw httpErr(400, 'That is not a %BRAND% code.');
  const row = d.prepare('SELECT * FROM codes WHERE code=?').get(code);
  if (!row) throw httpErr(404, 'We never made this code.');
  const taken = d.prepare('SELECT p.user_id, u.name, u.shop_name FROM points p JOIN users u ON u.id=p.user_id WHERE p.code=? AND p.role=? AND p.reopened_at IS NULL LIMIT 1').get(code, u.role);
  if (taken) throw httpErr(409, taken.user_id === u.id ? 'This member already earned from this code.' : `This code was already earned by ${taken.shop_name || taken.name || 'another member'} (${u.role}). Reopen it first if that was wrong.`);
  const product = effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(row.product_id));
  return d.transaction(() => {
    const out = SELLER_ROLES.includes(u.role) ? awardRetailer(d, u, code, product, null, now, s, { late: true }) : awardElectrician(d, u, code, product, null, now, s, { credit: true });
    d.prepare('INSERT INTO scans(code, known, user_id, role, result, at, ua) VALUES (?,1,?,?,?,?,?)').run(code, u.id, u.role, out.result, sqlNow(now), `credited by admin ${by}`.slice(0, 200));
    audit(by, 'points.credit_code', { id: userId, code, legacy: legacy?.legacy || '', total: out.total || 0, reason: String(reason || '').slice(0, 200) });
    return { ok: true, code, ...out };
  })();
}

// Reopen: the points one role earned from a code are voided, so the code can be earned again.
export function reopenCode(d, raw, { role, reason, by, now = Date.now() }) {
  if (!['retailer', 'electrician'].includes(role)) throw httpErr(400, 'Reopen for a retailer or an electrician.');
  const why = String(reason || '').trim().slice(0, 200);
  if (why.length < 5) throw httpErr(400, `Say why, in at least 5 letters (you typed ${why.length}).`);
  const legacy = resolveLegacy(d, raw);
  const code = legacy ? legacy.code : normalize(raw);
  const rows = d.prepare('SELECT * FROM points WHERE code=? AND role=? AND reopened_at IS NULL').all(code, role);
  if (!rows.length) throw httpErr(404, `No ${role} has earned from this code.`);
  const spent = rows.find((r) => ['requested', 'paid', 'gift'].includes(r.status));
  if (spent) throw httpErr(409, `These points were already ${spent.status === 'gift' ? 'spent on a gift' : spent.status === 'paid' ? 'paid out' : 'asked as a cash-out'}. Adjust the points instead.`);
  return d.transaction(() => {
    const t = sqlNow(now);
    for (const r of rows) d.prepare("UPDATE points SET status='void', part=part || '~' || id, reopened_at=?, reason=? WHERE id=?").run(t, `reopened by ${by}: ${why}`, r.id);
    // A wrong sale goes with the retailer's points, so the right shop can record it (the audit keeps it).
    const sale = role === 'retailer' ? d.prepare("SELECT * FROM warranties WHERE code=? AND retailer_id=? AND status='active' AND replaces IS NULL").get(code, rows[0].user_id) : null;
    if (sale) d.prepare('DELETE FROM warranties WHERE code=?').run(code);
    audit(by, 'points.reopen', { id: rows[0].user_id, code, role, voided: rows.length, amount: rows.reduce((n, r) => n + r.amount, 0), reason: why, ...(sale ? { sale: { phone: sale.customer_phone, name: sale.customer_name, on: sale.started_on } } : {}) });
    return { ok: true, code, voided: rows.length, userId: rows[0].user_id, warrantyDeleted: !!sale, ...(sale ? { note: `The sale and its warranty (customer ${S.maskPhone(sale.customer_phone)}, sold ${sale.started_on}) were deleted, so the right shop can record it.` } : {}) };
  })();
}

const CODE_KINDS = ['inside_shop', 'no_location'];
export function decideFlag(d, id, { status, by, now = Date.now() }) {
  const s = settings(d);
  const f = d.prepare('SELECT * FROM flags WHERE id=?').get(id);
  if (!f) throw httpErr(404, 'No such flag.');
  // 'cleared' (Release: it was fine) pays the held points; 'confirmed' (Stop: it was wrong) voids them.
  if (!['cleared', 'confirmed', 'released', 'stopped'].includes(status)) throw httpErr(400, 'Clear, confirm, release or stop.');
  const act = status === 'confirmed' || status === 'stopped' ? 'stop' : 'release';
  const which = CODE_KINDS.includes(f.kind) && f.code
    ? { sql: "user_id=? AND code=? AND (flag_id IS NULL OR flag_id=?) AND part NOT LIKE '%~%'", args: [f.user_id, f.code, f.id] }
    : { sql: 'flag_id=?', args: [f.id] };
  return d.transaction(() => {
    let moved = 0;
    if (f.user_id != null && act === 'release') {
      const noProof = `((role='retailer' AND part='later' AND NOT EXISTS (SELECT 1 FROM points e WHERE e.code=points.code AND e.role='electrician' AND e.reopened_at IS NULL))
        OR (role='electrician' AND part='handshake' AND NOT EXISTS (SELECT 1 FROM warranties w WHERE w.code=points.code)))`;
      moved = d.prepare(`UPDATE points SET status=CASE WHEN ${noProof} THEN 'waiting' ELSE 'pending' END,
          release_at=CASE WHEN ${noProof} THEN NULL ELSE MAX(?, datetime(created_at, ?)) END,
          reason=CASE WHEN ${noProof} THEN (CASE WHEN role='retailer' THEN 'paid when an electrician scans this unit' ELSE 'paid when the shop records the sale' END) ELSE ? END
        WHERE ${which.sql} AND status='held'`)
        .run(sqlNow(now), `+${Math.max(0, Number(s.holdDays) || 0)} days`, `released by ${by}`, ...which.args).changes;
    }
    if (f.user_id != null && act === 'stop') {
      moved = d.prepare(`UPDATE points SET status='void', reason=? WHERE ${which.sql} AND status IN ('held','waiting','pending','available')`)
        .run(`stopped by ${by}: ${f.kind}`, ...which.args).changes;
    }
    const keep = act === 'release' ? 'cleared' : 'confirmed';
    d.prepare('UPDATE flags SET status=?, decided_by=? WHERE id=?').run(keep, by, id);
    audit(by, `flag ${status}`, { id, kind: f.kind, userId: f.user_id, code: f.code, day: f.day || '', moved });
    return { ok: true, status: keep, moved };
  })();
}

export function httpErr(status, message) { return Object.assign(new Error(fill(message)), { status }); }
