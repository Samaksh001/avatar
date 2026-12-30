import { settings, sqlNow, audit } from './db.mjs';
import * as R from './rules.mjs';

const clip = (s, n) => String(s ?? '').trim().slice(0, n);
const today = (now) => R.ymd(now);

// The table is made in db.mjs (migratePickup1125).

// The cover a hand line is checked against: the written date plus the product's longer cover.
function coverLeft(p, s, writtenOn, now) {
  const c = R.coverOf(p, s);
  if (!writtenOn || !c.months) return { months: c.months, kind: c.kind, endsOn: null, inCover: null };
  const endsOn = R.addMonths(writtenOn, c.months);
  return { months: c.months, kind: c.kind, endsOn, inCover: endsOn >= today(now) };
}

const shopUser = (user) => {
  if (!user || !R.SELLER_ROLES.includes(user.role)) throw R.httpErr(403, 'This is for %BRAND% shops.');
  if (user.status !== 'approved') throw R.httpErr(403, '%FIRM% has not approved your shop yet.');
  return user;
};

// Products a shop can replace: only those with a guarantee or a warranty (points-only items have none).
export function replaceableProducts(d, s = settings(d)) {
  const eff = R.effectiveAll(d);
  return d.prepare(`SELECT p.*, COALESCE(g.name, p.category) fam FROM products p LEFT JOIN product_groups g ON g.id=p.group_id
      WHERE p.active=1 AND p.in_app=1 ORDER BY fam, p.name`).all()
    .map((p) => { const e = eff(p); const c = R.coverOf(e, s); return { id: p.id, name: p.name, family: p.fam || '', itemCode: p.item_code || '', cover: c }; })
    .filter((p) => p.cover.months > 0);
}

// Units with no QR: the shop picks the products, how many of each, and the date written on them
// (one date for this lot, optional). All lines go in together, or none.
// otherBrand: the shop gave the customer another brand, ours being out of stock with it.
export const cleanBrand = (v) => clip(String(v ?? '').replace(/\s+/g, ' '), 60);
export function addHandLines(d, user, { items, writtenOn = '', note = '', otherBrand } = {}, { now = Date.now() } = {}) {
  shopUser(user);
  const s = settings(d);
  const list = Array.isArray(items) ? items : [];
  const other = cleanBrand(otherBrand);
  if (otherBrand != null && otherBrand !== false && !other) throw R.httpErr(400, 'Write which brand you gave.');
  if (!list.length) throw R.httpErr(400, 'Pick the products you replaced.');
  if (list.length > 40) throw R.httpErr(400, 'Up to 40 products at a time.');
  const w = clip(writtenOn, 10);
  if (w && !/^\d{4}-\d{2}-\d{2}$/.test(w)) throw R.httpErr(400, 'The date written on the product looks like 2026-08-15.');
  if (w && w > today(now)) throw R.httpErr(400, 'The date written on the product cannot be after today.');
  if (w && w < R.addMonths(today(now), -72)) throw R.httpErr(400, 'That date is more than 6 years ago. Check the date on the product.');
  const lines = list.map((it) => {
    const p = R.effective(d, d.prepare('SELECT * FROM products WHERE id=? AND active=1').get(Math.round(Number(it?.productId)) || 0));
    if (!p) throw R.httpErr(400, 'One of the products is not in the list now.');
    if (!R.coverOf(p, s).months) throw R.httpErr(400, `${p.name} has no guarantee or warranty, so there is nothing to replace.`);
    if (other && !R.coverOf(p, s).guarantee) throw R.httpErr(400, `${p.name} is repaired, not replaced. Send it for service.`);
    const n = Math.round(Number(it?.qty));
    if (!(n >= 1 && n <= 500)) throw R.httpErr(400, `How many ${p.name}: 1 to 500.`);
    return { p, n };
  });
  const add = d.prepare(`INSERT INTO repl_lines(retailer_id, shop_key, product_id, qty, how, written_on, note, other_brand, staff_id, created_at)
      VALUES (?,?,?,?, 'hand', ?,?,?,?,?)`);
  const ids = d.transaction(() => lines.map(({ p, n }) => add.run(user.id, user.shop_key || '', p.id, n, w || null, clip(note, 120), other, user.staff?.id ?? null, sqlNow(now)).lastInsertRowid))();
  audit(`user:${user.id}`, 'replacement.hand', { ids, units: lines.reduce((a, l) => a + l.n, 0), writtenOn: w || null, ...(other ? { otherBrand: other } : {}) });
  return { ok: true, ids, units: lines.reduce((a, l) => a + l.n, 0) };
}

// A QR replacement (sales.replace): one line, the faulty unit's code and the new one.
export function addQrLine(d, { retailerId, shopKey = '', productId, oldCode, newCode = null, otherBrand = '', staffId = null, now = Date.now() }) {
  d.prepare(`INSERT INTO repl_lines(retailer_id, shop_key, product_id, qty, how, old_code, new_code, other_brand, staff_id, created_at)
    VALUES (?,?,?,1,'qr',?,?,?,?,?)`).run(retailerId, shopKey || '', productId, oldCode, newCode, otherBrand, staffId, sqlNow(now));
}

// A faulty piece with no QR, named by the NEW piece the shop scanned in its place (sales.recordGiven).
// It is a hand line (the faulty piece has only a written date) that also keeps the new piece's code.
export function addGivenLine(d, { retailerId, shopKey = '', productId, newCode, writtenOn = null, staffId = null, now = Date.now() }) {
  return d.prepare(`INSERT INTO repl_lines(retailer_id, shop_key, product_id, qty, how, new_code, written_on, staff_id, created_at)
    VALUES (?,?,?,1,'hand',?,?,?,?)`).run(retailerId, shopKey || '', productId, newCode, writtenOn, staffId, sqlNow(now)).lastInsertRowid;
}

export function removeLine(d, user, id) {
  shopUser(user);
  const l = d.prepare('SELECT * FROM repl_lines WHERE id=? AND retailer_id=?').get(Math.round(Number(id)) || 0, user.id);
  if (!l) throw R.httpErr(404, 'No such replacement.');
  if (l.status !== 'waiting') throw R.httpErr(400, '%FIRM% has already collected this one.');
  if (l.how !== 'hand') throw R.httpErr(400, 'A replacement made by QR stays on the record. Call %FIRM% if it was wrong.');
  d.transaction(() => {
    d.prepare("UPDATE repl_lines SET status='removed' WHERE id=?").run(l.id);
    if (l.new_code) d.prepare("DELETE FROM warranties WHERE code=? AND retailer_id=? AND replaces='NO-QR' AND status='active'").run(l.new_code, user.id);
  })();
  audit(`user:${user.id}`, 'replacement.removed', { id: l.id, ...(l.new_code ? { freed: l.new_code } : {}) });
  return { ok: true };
}

function lineView(d, l, s, now) {
  const p = R.effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(l.product_id));
  const c = l.how === 'hand' ? coverLeft(p, s, l.written_on, now) : null;
  return {
    id: l.id, how: l.how, qty: l.qty, product: { id: l.product_id, name: p?.name || 'Product', itemCode: p?.item_code || '' },
    oldCode: l.old_code || null, newCode: l.new_code || null, otherBrand: l.other_brand || null, writtenOn: l.written_on || null,
    inCover: c ? c.inCover : true, coverEndsOn: c?.endsOn || null, note: l.note || '',
    at: l.created_at, status: l.status, collectedAt: l.collected_at || null, cn: l.cn_no || null, parcel: l.parcel || null,
  };
}

// Totals by product: "1 Floodlight 50W, 20 Bulb 9W".
function byProduct(lines) {
  const m = new Map();
  for (const l of lines) {
    const k = l.product.id; const x = m.get(k) || { productId: k, name: l.product.name, itemCode: l.product.itemCode, qty: 0, outOfCover: 0, ids: [] };
    x.qty += l.qty; if (l.inCover === false) x.outOfCover += l.qty; x.ids.push(l.id); m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
}

export function myLines(d, user, { now = Date.now() } = {}) {
  shopUser(user);
  const s = settings(d);
  const waiting = d.prepare("SELECT * FROM repl_lines WHERE retailer_id=? AND status='waiting' ORDER BY id DESC").all(user.id).map((l) => lineView(d, l, s, now));
  const done = d.prepare("SELECT * FROM repl_lines WHERE retailer_id=? AND status='collected' ORDER BY collected_at DESC, id DESC LIMIT 40").all(user.id).map((l) => lineView(d, l, s, now));
  return { ok: true, waiting, summary: byProduct(waiting), units: waiting.reduce((a, l) => a + l.qty, 0), collected: done };
}

const WAITING_FOR = `FROM repl_lines l LEFT JOIN users u ON u.id=l.retailer_id
  WHERE l.status='waiting' AND (l.shop_key=@key OR (l.shop_key='' AND u.shop_key=@key))`;

export function waitingCounts(d) {
  const rows = d.prepare(`SELECT CASE WHEN l.shop_key<>'' THEN l.shop_key ELSE COALESCE(u.shop_key,'') END k, SUM(l.qty) units, COUNT(*) lines, MIN(l.created_at) since
    FROM repl_lines l LEFT JOIN users u ON u.id=l.retailer_id WHERE l.status='waiting' GROUP BY 1`).all();
  return { ok: true, shops: rows.filter((r) => r.k).map((r) => ({ key: r.k, units: r.units, lines: r.lines, since: r.since })) };
}

export function waitingFor(d, key, { now = Date.now() } = {}) {
  const k = clip(key, 200);
  if (!k.includes('|')) throw R.httpErr(400, 'Send the shop as firm|ledger.');
  const s = settings(d);
  const lines = d.prepare(`SELECT l.* ${WAITING_FOR} ORDER BY l.id`).all({ key: k }).map((l) => lineView(d, l, s, now));
  const shop = d.prepare("SELECT id, name, shop_name, town FROM users WHERE shop_key=? AND role IN ('retailer','partner') AND deleted_at IS NULL ORDER BY id LIMIT 1").get(k);
  const last = d.prepare("SELECT collected_at at, cn_no cn, parcel, SUM(qty) units FROM repl_lines WHERE shop_key=? AND status='collected' GROUP BY collected_at, cn_no, parcel ORDER BY collected_at DESC LIMIT 1").get(k) || null;
  return { ok: true, key: k, member: shop ? { name: shop.shop_name || shop.name, town: shop.town || '' } : null, units: lines.reduce((a, l) => a + l.qty, 0), summary: byProduct(lines), lines, lastPickup: last };
}

// The pickup took these lines: mark them collected with the CN number and the parcel code.
export function collect(d, { key, ids, cn, parcel = '', by = '', lat = null, lng = null, now = Date.now() } = {}) {
  const k = clip(key, 200);
  const cnNo = clip(cn, 40);
  if (!cnNo) throw R.httpErr(400, 'Type the CN number.');
  const want = [...new Set((Array.isArray(ids) ? ids : []).map((x) => Math.round(Number(x))).filter((x) => x > 0))];
  if (!want.length) throw R.httpErr(400, 'Nothing to collect.');
  const la = Number(lat), ln = Number(lng);
  const geo = Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && !(la === 0 && ln === 0) ? [la, ln] : [null, null];
  // Only this party's waiting lines: an id of another shop, or one already collected, is skipped.
  const open = new Map(d.prepare(`SELECT l.id, l.qty ${WAITING_FOR}`).all({ key: k }).map((r) => [r.id, r.qty]));
  const take = want.filter((id) => open.has(id));
  const t = sqlNow(now);
  const done = d.transaction(() => {
    const up = d.prepare("UPDATE repl_lines SET status='collected', collected_at=?, cn_no=?, parcel=?, collected_by=?, lat=?, lng=? WHERE id=? AND status='waiting'");
    return take.filter((id) => up.run(t, cnNo, clip(parcel, 40), clip(by, 60), geo[0], geo[1], id).changes === 1);
  })();
  const units = done.reduce((a, id) => a + open.get(id), 0);
  audit(clip(by, 60) || 'bridge', 'replacement.collected', { key: k, cn: cnNo, parcel: clip(parcel, 40), lines: done.length, units, skipped: want.length - done.length });
  return { ok: true, collected: done.length, units, skipped: want.length - done.length };
}
