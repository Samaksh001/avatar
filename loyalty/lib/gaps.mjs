import { settings, sqlNow, audit } from './db.mjs';
import * as R from './rules.mjs';
import * as S from './sales.mjs';
import { PRESETS as LABEL_PRESETS, DEFAULT_PRESET as LABEL_DEFAULT } from './labels.mjs';

const clip = (v, n = 80) => String(v ?? '').trim().slice(0, n);
const err = R.httpErr;
const DAY = 86400000;
export const STAFF_MAX = 10;

export function actingUser(d, s) {
  if (!s || s.role !== 'staff') return s;
  const o = s.parent_id && d.prepare('SELECT * FROM users WHERE id=? AND deleted_at IS NULL').get(s.parent_id);
  if (!o || !R.SHOP_ROLES.includes(o.role) || o.status !== 'approved' || s.status !== 'approved') return { ...s, staffOf: null };
  return { ...o, staff: { id: s.id, name: s.name, phone: s.phone } };
}
const STAFF_OK = [
  'GET /api/me', 'POST /api/logout', 'POST /api/scan', 'POST /api/sale/check', 'POST /api/sale', 'POST /api/replace', 'POST /api/replace/other', 'POST /api/stock',
  'GET /api/warranty-check', 'GET /api/my/warranties', 'GET /api/my/dashboard', 'GET /api/my/stock', 'GET /api/my/banners', 'GET /api/my/notices',
  'POST /api/my/notices/read', 'GET /api/my/catalogue', 'GET /api/distributors',
  'GET /api/my/replacements', 'GET /api/my/replacements/products', 'POST /api/my/replacements',
  'POST /api/my/replacements/given/check', 'POST /api/my/replacements/given',
];
export const staffMay = (method, p) => STAFF_OK.includes(`${method} ${p}`) || (method === 'GET' && /^\/api\/(my\/catalogue\/\d+\/file|banner\/\d+\/image|product(\/\d+)?)$/.test(p))
  || (method === 'POST' && /^\/api\/my\/replacements\/\d+\/remove$/.test(p));

const ownerOnly = (owner) => {
  if (!owner || !R.SHOP_ROLES.includes(owner.role)) throw err(403, 'Only a shop owner adds staff.');
  if (owner.staff) throw err(403, 'Only the shop owner can do this.');
  if (owner.status !== 'approved') throw err(403, '%FIRM% has not approved your shop yet.');
};
const staffRow = (d, owner, id) => {
  const s = d.prepare("SELECT * FROM users WHERE id=? AND role='staff' AND parent_id=? AND deleted_at IS NULL").get(+id, owner.id);
  if (!s) throw err(404, 'No such staff member.');
  return s;
};
export function listStaff(d, ownerId, { removed = false } = {}) {
  return d.prepare(`SELECT s.id, s.name, s.phone, s.created_at added, s.deleted_at removed,
      (SELECT COUNT(*) FROM warranties w WHERE w.staff_id=s.id) sales, (SELECT MAX(sold_at) FROM warranties w WHERE w.staff_id=s.id) last_sale,
      (SELECT MAX(created_at) FROM sessions x WHERE x.user_id=s.id) last_login
    FROM users s WHERE s.role='staff' AND s.parent_id=? ${removed ? '' : 'AND s.deleted_at IS NULL'} ORDER BY s.deleted_at IS NOT NULL, s.id`).all(ownerId)
    .map((r) => ({ id: r.id, name: r.name, phone: /^\d{10}$/.test(r.phone) ? r.phone : '', added: r.added, removed: r.removed, sales: r.sales, lastSale: r.last_sale, lastLogin: r.last_login }));
}
// Step 1: check the number (the caller then sends the OTP to the staff phone).
export function checkNewStaff(d, owner, { name, phone }) {
  ownerOnly(owner);
  const p = S.cleanMobile(phone);
  if (!clip(name)) throw err(400, 'Type the staff member\'s name.');
  if (!p) throw err(400, 'Type a 10-digit mobile number (it starts with 6, 7, 8 or 9).');
  if (p === owner.phone) throw err(400, 'That is your own number. Type the staff member\'s number.');
  const was = d.prepare("SELECT * FROM users WHERE role='staff' AND phone=?").get(p);
  if (was && !was.deleted_at) throw err(409, was.parent_id === owner.id ? 'This number is already on your staff.' : 'This number is staff at another shop. They must be removed there first.');
  if (d.prepare("SELECT COUNT(*) n FROM users WHERE role='staff' AND parent_id=? AND deleted_at IS NULL").get(owner.id).n >= STAFF_MAX) throw err(400, `A shop can have up to ${STAFF_MAX} staff.`);
  return p;
}
// Step 2: the OTP was right (checked by the caller): add, or bring back a removed row.
export function addStaff(d, owner, { name, phone }, now = Date.now()) {
  const p = checkNewStaff(d, owner, { name, phone });
  const was = d.prepare("SELECT id FROM users WHERE role='staff' AND phone=?").get(p);
  const by = `user:${owner.id}`;
  const id = was
    ? (d.prepare("UPDATE users SET name=?, parent_id=?, status='approved', deleted_at=NULL, approved_by=?, approved_at=?, shop_name=?, town=? WHERE id=?").run(clip(name, 60), owner.id, by, sqlNow(now), owner.shop_name || '', owner.town || '', was.id), was.id)
    : d.prepare("INSERT INTO users(role, phone, name, status, parent_id, approved_by, approved_at, shop_name, town) VALUES ('staff',?,?,'approved',?,?,?,?,?)")
      .run(p, clip(name, 60), owner.id, by, sqlNow(now), owner.shop_name || '', owner.town || '').lastInsertRowid;
  audit(by, 'staff.add', { staffId: id, phone: S.maskPhone(p) });
  return { ok: true, id: Number(id), staff: listStaff(d, owner.id) };
}
export function renameStaff(d, owner, id, name) {
  ownerOnly(owner); const s = staffRow(d, owner, id);
  if (!clip(name)) throw err(400, 'Type a name.');
  d.prepare('UPDATE users SET name=? WHERE id=?').run(clip(name, 60), s.id);
  audit(`user:${owner.id}`, 'staff.rename', { staffId: s.id, from: s.name, to: clip(name, 60) });
  return { ok: true, staff: listStaff(d, owner.id) };
}
// Removed staff can't sign in; their past sales keep their name.
export function removeStaff(d, owner, id, now = Date.now()) {
  ownerOnly(owner); const s = staffRow(d, owner, id);
  d.transaction(() => {
    d.prepare('UPDATE users SET deleted_at=? WHERE id=?').run(sqlNow(now), s.id);
    d.prepare('DELETE FROM sessions WHERE user_id=?').run(s.id);
  })();
  audit(`user:${owner.id}`, 'staff.remove', { staffId: s.id, name: s.name });
  return { ok: true, staff: listStaff(d, owner.id) };
}

// ---------- 7. distributors ----------
const distView = (r) => ({ id: r.id, name: r.name, code: r.code, town: r.town, district: r.district, state: r.state, phone: r.phone, active: !!r.active, members: r.members ?? undefined });
export function listDistributors(d, { all = false } = {}) {
  return d.prepare(`SELECT x.*, (SELECT COUNT(*) FROM member_distributors md JOIN users u ON u.id=md.user_id AND u.deleted_at IS NULL WHERE md.distributor_id=x.id) members
    FROM distributors x ${all ? '' : 'WHERE x.active=1'} ORDER BY x.active DESC, x.name COLLATE NOCASE`).all().map(distView);
}
export function saveDistributor(d, b, by) {
  const name = clip(b.name, 80);
  if (!name) throw err(400, 'Type the distributor\'s name.');
  const v = [name, clip(b.code, 30), clip(b.town, 40), clip(b.district, 40), clip(b.state, 40), clip(b.phone, 15).replace(/\D/g, '').slice(-10), b.active === false || b.active === 0 ? 0 : 1];
  const dupe = d.prepare('SELECT id FROM distributors WHERE lower(name)=lower(?) AND code=? AND id<>?').get(v[0], v[1], +b.id || 0);
  if (dupe) throw err(409, 'This distributor is already on the list.');
  let id = +b.id || null;
  if (id) {
    if (!d.prepare('SELECT 1 FROM distributors WHERE id=?').get(id)) throw err(404, 'No such distributor.');
    d.prepare('UPDATE distributors SET name=?, code=?, town=?, district=?, state=?, phone=?, active=? WHERE id=?').run(...v, id);
  } else id = Number(d.prepare('INSERT INTO distributors(name, code, town, district, state, phone, active) VALUES (?,?,?,?,?,?,?)').run(...v).lastInsertRowid);
  audit(by, b.id ? 'distributor.edit' : 'distributor.add', { id, name, code: v[1] });
  return { ok: true, id };
}
export function distributorMembers(d, id) {
  return d.prepare(`SELECT u.id, u.role, u.status, COALESCE(NULLIF(u.shop_name,''), u.name) name, u.town, md.created_at linked
    FROM member_distributors md JOIN users u ON u.id=md.user_id WHERE md.distributor_id=? AND u.deleted_at IS NULL ORDER BY name COLLATE NOCASE`).all(+id);
}
export function memberDistributors(d, userId) {
  return d.prepare('SELECT x.* FROM member_distributors md JOIN distributors x ON x.id=md.distributor_id WHERE md.user_id=? ORDER BY md.created_at, x.name').all(userId).map(distView);
}
// Replace the member's set (1-5 picks; [] clears). Only shops buy from distributors.
export function setMemberDistributors(d, user, ids, by) {
  if (!R.SHOP_ROLES.includes(user.role)) throw err(400, 'Only shops pick distributors.');
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (list.length > 5) throw err(400, 'Pick at most 5 distributors.');
  for (const id of list) if (!d.prepare('SELECT 1 FROM distributors WHERE id=? AND active=1').get(id)) throw err(400, 'Pick distributors from the list.');
  const before = memberDistributors(d, user.id).map((x) => x.id);
  d.transaction(() => {
    d.prepare(`DELETE FROM member_distributors WHERE user_id=? AND distributor_id NOT IN (${list.map(() => '?').join(',') || 'NULL'})`).run(user.id, ...list);
    for (const id of list) d.prepare('INSERT OR IGNORE INTO member_distributors(user_id, distributor_id, by) VALUES (?,?,?)').run(user.id, id, by);
  })();
  if (before.join() !== list.join()) audit(by, 'distributors.set', { userId: user.id, from: before, to: list });
  return { ok: true, distributors: memberDistributors(d, user.id) };
}

export function receiveStock(d, user, raw, { now = Date.now() } = {}) {
  if (!user || user.role !== 'stockist') throw err(403, 'Only a stockist receives stock.');
  if (user.status !== 'approved') throw err(403, '%FIRM% has not approved your account yet.');
  const codes = (Array.isArray(raw) ? raw : [raw]).filter((x) => x != null && x !== '');
  if (!codes.length) throw err(400, 'Scan the product first.');
  if (codes.length > 50) throw err(400, 'At most 50 units at a time.');
  const s = settings(d);
  const pct = Number(s.stockistPointsPct) || 0;
  const out = d.transaction(() => codes.map((x) => {
    const code = R.resolveCode(d, x);
    const row = d.prepare('SELECT * FROM codes WHERE code=?').get(code);
    if (!row) throw err(404, `Code ${String(x).slice(0, 20)} is not one we made.`);
    const product = R.effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(row.product_id));
    const fresh = d.prepare('INSERT OR IGNORE INTO stock_receipts(code, user_id, staff_id, at) VALUES (?,?,?,?)').run(code, user.id, user.staff?.id ?? null, sqlNow(now)).changes > 0;
    let points = 0;
    if (fresh && pct > 0 && Number(s.claimMode) !== 1) {
      const amount = Math.round((R.pointsFor(product, s).retailer * pct) / 100);
      const p = R.addPoints(d, { userId: user.id, code, role: 'stockist', part: 'now', amount, status: 'pending', releaseAt: sqlNow(now + s.holdDays * DAY) });
      points = p && d.prepare("SELECT user_id FROM points WHERE code=? AND role='stockist' AND part='now'").get(code)?.user_id === user.id ? amount : 0;
      if (points) d.prepare('UPDATE stock_receipts SET points=? WHERE code=? AND user_id=?').run(points, code, user.id);
    }
    d.prepare('INSERT INTO scans(code, known, user_id, role, result, at, staff_id) VALUES (?,1,?,?,?,?,?)').run(code, user.id, 'stockist', fresh ? 'stock_in' : 'already', sqlNow(now), user.staff?.id ?? null);
    return { code, name: product.name, fresh, points };
  }))();
  audit(`user:${user.id}`, 'stock.in', { codes: out.map((x) => x.code), ...(user.staff ? { staff: user.staff.id } : {}) });
  return { ok: true, units: out, received: out.filter((x) => x.fresh).length, total: out.reduce((n, x) => n + x.points, 0) };
}
export function myStock(d, user, now = Date.now()) {
  if (!user || user.role !== 'stockist') throw err(403, 'This is for stockists.');
  const month = R.ymd(now).slice(0, 7);
  const n = d.prepare("SELECT COUNT(*) n FROM stock_receipts WHERE user_id=? AND substr(datetime(at, '+330 minutes'),1,7)=?").get(user.id, month).n;
  const rows = d.prepare(`SELECT sr.code, sr.at, sr.points, p.name, st.name staff FROM stock_receipts sr JOIN codes c ON c.code=sr.code JOIN products p ON p.id=c.product_id
    LEFT JOIN users st ON st.id=sr.staff_id WHERE sr.user_id=? ORDER BY sr.id DESC LIMIT 50`).all(user.id);
  return { ok: true, month, thisMonth: n, total: d.prepare('SELECT COUNT(*) n FROM stock_receipts WHERE user_id=?').get(user.id).n, rows };
}

// ---------- 9. banners and the bell ----------
const rolesOf = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter((x) => R.EARNER_ROLES.includes(x));
const dayOk = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const bannerView = (b) => ({ id: b.id, title: b.title, link: b.link, roles: b.roles ? b.roles.split(',') : [], startsOn: b.starts_on, endsOn: b.ends_on, sort: b.sort, active: !!b.active, hasImage: !!b.image, image: b.image ? `/api/banner/${b.id}/image?v=${encodeURIComponent(b.image.slice(-12))}` : null, created: b.created_at });
export function listBanners(d) { return d.prepare('SELECT * FROM banners ORDER BY active DESC, sort, id').all().map(bannerView); }
export function saveBanner(d, b, by) {
  const link = clip(b.link, 300);
  if (link && !/^(https:\/\/|\/(?!\/))/.test(link)) throw err(400, 'A link starts with https:// or / (a page in this app).');
  const v = [clip(b.title, 80), link, rolesOf(b.roles).join(','), dayOk(b.startsOn), dayOk(b.endsOn), Math.round(Number(b.sort) || 0), b.active === false || b.active === 0 ? 0 : 1];
  if (v[3] && v[4] && v[4] < v[3]) throw err(400, 'The end date is before the start date.');
  let id = +b.id || null;
  if (id) {
    if (!d.prepare('SELECT 1 FROM banners WHERE id=?').get(id)) throw err(404, 'No such banner.');
    d.prepare('UPDATE banners SET title=?, link=?, roles=?, starts_on=?, ends_on=?, sort=?, active=? WHERE id=?').run(...v, id);
  } else id = Number(d.prepare('INSERT INTO banners(title, link, roles, starts_on, ends_on, sort, active, by) VALUES (?,?,?,?,?,?,?,?)').run(...v, by).lastInsertRowid);
  audit(by, b.id ? 'banner.edit' : 'banner.add', { id, title: v[0] });
  return { ok: true, id };
}
export function setBannerImage(d, id, name, by) {
  if (!d.prepare('SELECT 1 FROM banners WHERE id=?').get(+id)) throw err(404, 'No such banner.');
  d.prepare('UPDATE banners SET image=? WHERE id=?').run(name, +id);
  audit(by, 'banner.image', { id: +id });
  return { ok: true };
}
export function myBanners(d, user, now = Date.now()) {
  const today = R.ymd(now);
  return d.prepare(`SELECT * FROM banners WHERE active=1 AND image<>'' AND (starts_on IS NULL OR starts_on<=?) AND (ends_on IS NULL OR ends_on>=?)
      AND (roles='' OR ','||roles||',' LIKE ?) ORDER BY sort, id LIMIT 8`).all(today, today, `%,${user.role},%`).map(bannerView)
    .map(({ id, title, link, image }) => ({ id, title, link, image }));
}

const profOf = (u) => { try { return JSON.parse(u.profile || '{}') || {}; } catch { return {}; } };
function visibleSql() {
  return `n.active=1 AND (n.user_id=@id OR (n.user_id IS NULL
    AND (n.roles='' OR ','||n.roles||',' LIKE @role)
    AND (trim(n.state)='' OR lower(trim(n.state))=lower(trim(@state))) AND (trim(n.district)='' OR lower(trim(n.district))=lower(trim(@district)))
    AND n.created_at >= @since))`;
}
const who = (u, now) => {
  const p = profOf(u);
  const since = [sqlNow(now - 60 * DAY), sqlNow(Date.parse(String(u.created_at || '').replace(' ', 'T') + 'Z') - 7 * DAY || 0)].sort().pop();
  return { id: u.id, role: `%,${u.role},%`, state: p.state || '', district: p.district || '', since };
};
export function myNotices(d, user, now = Date.now()) {
  const rows = d.prepare(`SELECT n.id, n.title, n.body, n.kind, n.created_at, r.read_at FROM notices n LEFT JOIN notice_reads r ON r.notice_id=n.id AND r.user_id=@id
    WHERE ${visibleSql()} ORDER BY n.id DESC LIMIT 50`).all(who(user, now));
  return { ok: true, unread: rows.filter((r) => !r.read_at).length, rows: rows.map((r) => ({ id: r.id, title: r.title, body: r.body, kind: r.kind, at: r.created_at, read: !!r.read_at })) };
}
export function unreadCount(d, user, now = Date.now()) {
  return d.prepare(`SELECT COUNT(*) n FROM notices n WHERE ${visibleSql()} AND NOT EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id=n.id AND r.user_id=@id)`).get(who(user, now)).n;
}
export function markRead(d, user, ids, now = Date.now()) {
  const mine = new Set(myNotices(d, user, now).rows.map((r) => r.id));
  const list = ids === 'all' ? [...mine] : (Array.isArray(ids) ? ids : [ids]).map(Number).filter((n) => mine.has(n));
  const ins = d.prepare('INSERT OR IGNORE INTO notice_reads(notice_id, user_id, read_at) VALUES (?,?,?)');
  d.transaction(() => { for (const id of list) ins.run(id, user.id, sqlNow(now)); })();
  return { ok: true, marked: list.length, unread: unreadCount(d, user, now) };
}
export function postNotice(d, b, by) {
  const title = clip(b.title, 100), body = clip(b.body, 1000);
  if (!title) throw err(400, 'Type a title.');
  const id = Number(d.prepare('INSERT INTO notices(title, body, roles, state, district, by) VALUES (?,?,?,?,?,?)')
    .run(title, body, rolesOf(b.roles).join(','), clip(b.state, 40), clip(b.district, 40), by).lastInsertRowid);
  audit(by, 'notice.post', { id, title });
  return { ok: true, id, audience: audience(d, d.prepare('SELECT * FROM notices WHERE id=?').get(id)) };
}
export function personalNotice(d, userId, kind, title, body = '', by = '%FIRM%') {
  d.prepare('INSERT INTO notices(title, body, user_id, kind, by) VALUES (?,?,?,?,?)').run(clip(title, 100), clip(body, 1000), userId, kind, by);
}
export function withdrawNotice(d, id, by) {
  if (!d.prepare('UPDATE notices SET active=0 WHERE id=?').run(+id).changes) throw err(404, 'No such announcement.');
  audit(by, 'notice.withdraw', { id: +id });
  return { ok: true };
}
// How many members the announcement is for (approved, not staff), and how many opened it.
function audience(d, n) {
  const roles = n.roles ? n.roles.split(',') : R.EARNER_ROLES;
  const P = (k) => `COALESCE(json_extract(CASE WHEN json_valid(u.profile) THEN u.profile END, '$.${k}'), '')`;
  return d.prepare(`SELECT COUNT(*) n FROM users u WHERE u.deleted_at IS NULL AND u.status='approved' AND u.role IN (${roles.map(() => '?').join(',')})
    AND (trim(?)='' OR lower(trim(${P('state')}))=lower(trim(?))) AND (trim(?)='' OR lower(trim(${P('district')}))=lower(trim(?)))`).get(...roles, n.state, n.state, n.district, n.district).n;
}
export function noticeReach(d, q = {}) {
  const roles = rolesOf(q.roles);
  const state = clip(q.state, 40), district = clip(q.district, 40);
  const draft = { roles: roles.join(','), state, district };
  const list = roles.length ? roles : R.EARNER_ROLES;
  const P = (k) => `trim(COALESCE(json_extract(CASE WHEN json_valid(u.profile) THEN u.profile END, '$.${k}'), ''))`;
  const base = `FROM users u WHERE u.deleted_at IS NULL AND u.status='approved' AND u.role IN (${list.map(() => '?').join(',')})`;
  const facet = (k, where = '', args = []) => d.prepare(`SELECT MIN(${P(k)}) v, COUNT(*) n ${base} AND ${P(k)} != '' ${where} GROUP BY lower(${P(k)}) ORDER BY n DESC, v LIMIT 300`).all(...list, ...args);
  return {
    ok: true, audience: audience(d, draft), roles: list,
    states: facet('state'),
    districts: facet('district', state ? `AND lower(${P('state')})=lower(?)` : '', state ? [state] : []),
  };
}
export function adminNotices(d) {
  return d.prepare("SELECT n.*, (SELECT COUNT(*) FROM notice_reads r WHERE r.notice_id=n.id) reads FROM notices n WHERE n.user_id IS NULL ORDER BY n.id DESC LIMIT 200").all()
    .map((n) => ({ id: n.id, title: n.title, body: n.body, roles: n.roles ? n.roles.split(',') : [], state: n.state, district: n.district, active: !!n.active, by: n.by, at: n.created_at, reads: n.reads, audience: audience(d, n) }));
}

// ---------- 10. pending approval: fix and resend ----------
export function resubmit(d, user, b, now = Date.now()) {
  if (!user || !R.EARNER_ROLES.includes(user.role) || user.staff) throw err(403, 'This is for members.');
  if (!['pending', 'rejected'].includes(user.status)) throw err(400, 'Your account is already approved.');
  const name = clip(b.name, 60);
  if (!name) throw err(400, 'Fill in your name first.');
  const pin = clip(b.pin, 6);
  if (pin && !/^\d{6}$/.test(pin)) throw err(400, 'A pin code has 6 digits.');
  const p = profOf(user);
  if (b.gstin !== undefined) p.gstin = clip(b.gstin, 20).toUpperCase();
  d.transaction(() => {
    d.prepare("UPDATE users SET name=?, shop_name=?, town=?, pin=?, profile=?, status='pending', note='' WHERE id=?")
      .run(name, b.shopName !== undefined ? clip(b.shopName, 80) : user.shop_name, b.town !== undefined ? clip(b.town, 40) : user.town, b.pin !== undefined ? pin : user.pin, JSON.stringify(p), user.id);
    if (b.distributors !== undefined && R.SHOP_ROLES.includes(user.role)) setMemberDistributors(d, user, b.distributors, `user:${user.id}`);
  })();
  audit(`user:${user.id}`, user.status === 'rejected' ? 'resubmit' : 'details.edit', { role: user.role });
  return { ok: true, user: d.prepare('SELECT * FROM users WHERE id=?').get(user.id) };
}

const CAL_KEY = '_labelCalibration';
const CAL_NUM = ['paperW', 'paperH', 'cols', 'rows', 'labelW', 'labelH', 'pitchX', 'pitchY', 'left', 'top', 'qr', 'pad'];
const clampCal = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 10) / 10)) : 0; };
function cleanCalibration(b = {}) {
  const preset = LABEL_PRESETS[b.preset] ? b.preset : null;
  if (!preset) throw err(400, 'Pick one of the label sheets.');
  const fine = {};
  for (const [p, vals] of Object.entries(b.fine && typeof b.fine === 'object' ? b.fine : {})) {
    if (!LABEL_PRESETS[p] || !vals || typeof vals !== 'object') continue;
    const o = {};
    for (const k of CAL_NUM) {
      const v = vals[k]; if (v === undefined || v === null || v === '') continue;
      const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1000) throw err(400, `${k} must be a size in mm between 0 and 1000.`);
      o[k] = Math.round(n * 100) / 100;
    }
    if (Object.keys(o).length) fine[p] = o;
  }
  return { preset, fine, dx: clampCal(b.dx, -10, 10), dy: clampCal(b.dy, -10, 10) };
}
export function labelCalibration(d) {
  const r = d.prepare('SELECT value FROM settings WHERE key=?').get(CAL_KEY);
  let c = null; try { c = r ? JSON.parse(r.value) : null; } catch { c = null; }
  return { ok: true, calibration: c, presets: Object.keys(LABEL_PRESETS), defaultPreset: LABEL_DEFAULT };
}
export function saveLabelCalibration(d, b, by, now = Date.now()) {
  const c = { ...cleanCalibration(b || {}), by: clip(by, 60), at: sqlNow(now) };
  d.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(CAL_KEY, JSON.stringify(c));
  audit(by, 'labels.calibration', { preset: c.preset, dx: c.dx, dy: c.dy });
  return { ok: true, calibration: c };
}
export function withLabelCalibration(d, query = {}) {
  if (query.preset !== undefined && query.preset !== '') return query;
  const c = labelCalibration(d).calibration;
  if (!c || !LABEL_PRESETS[c.preset]) return query;
  return { preset: c.preset, dx: c.dx, dy: c.dy, ...(c.fine?.[c.preset] || {}), ...query };
}
