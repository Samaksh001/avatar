import { sqlNow, audit } from './db.mjs';

const IST = 5.5 * 3600e3;
export const istParts = (ms) => { const t = new Date(ms + IST); return { day: t.toISOString().slice(0, 10), hour: t.getUTCHours(), dow: t.getUTCDay() }; };
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const districtOf = (u) => { try { return JSON.parse(u?.profile || '{}')?.district || ''; } catch { return ''; } };
const err = (status, message) => Object.assign(new Error(message), { status });
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const inHours = (b, hour) => (b.from_hour == null || b.to_hour == null ? true
  : b.from_hour < b.to_hour ? hour >= b.from_hour && hour < b.to_hour : hour >= b.from_hour || hour < b.to_hour); // past midnight
const onDay = (b, dow) => !b.days || String(b.days).split(',').map(Number).includes(dow);
// Who and where (not when, not which product).
function forMember(b, role, user) {
  if (b.roles && !String(b.roles).split(',').includes(role)) return false;
  if (b.user_id != null && b.user_id !== user?.id) return false;
  if (b.place) { const p = norm(b.place); if (p !== norm(user?.town) && p !== norm(districtOf(user))) return false; }
  return true;
}
function forProduct(b, product) {
  if (b.product_id != null && b.product_id !== product?.id) return false;
  if (b.group_id != null && b.group_id !== product?.group_id && b.group_id !== product?.sub_group_id) return false;
  return true;
}
export function matches(b, { role, user, product, when }) {
  if (!b.active) return false;
  const t = istParts(when);
  return t.day >= b.starts_on && t.day <= b.ends_on && inHours(b, t.hour) && onDay(b, t.dow) && forMember(b, role, user) && forProduct(b, product);
}
const paidSoFar = (d, id) => d.prepare('SELECT COALESCE(SUM(amount),0) n FROM boost_paid WHERE boost_id=?').get(id).n;
const hasTable = (d) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='boosts'").get();

/** The extra a scan earns right now: { amount, boosts: [{ id, name, amount }] }. base = the scan's own points. */
export function bonusFor(d, { role, user, product, base, when = Date.now() }) {
  if (!hasTable(d)) return { amount: 0, boosts: [] };
  const day = istParts(when).day;
  const out = [];
  for (const b of d.prepare('SELECT * FROM boosts WHERE active=1 AND starts_on <= ? AND ends_on >= ? ORDER BY id').all(day, day)) {
    if (!matches(b, { role, user, product, when })) continue;
    // A flat boost pays on products that already pay points, unless it names its product or group.
    let amt = b.kind === 'pct' ? Math.round((Math.max(0, base) * b.value) / 100) : (base > 0 || b.product_id != null || b.group_id != null ? b.value : 0);
    if (amt > 0 && b.budget > 0) amt = Math.min(amt, Math.max(0, b.budget - paidSoFar(d, b.id)));
    if (amt > 0) out.push({ id: b.id, name: b.name, amount: amt });
  }
  return { amount: out.reduce((n, x) => n + x.amount, 0), boosts: out };
}

/** Adds the bonus row for one scan (once per code and role). Returns { part, amount, status, boosts } or null. */
export function payBonus(d, { role, user, code, product, base, when = Date.now(), status, releaseAt = null, flagId = null }) {
  const b = bonusFor(d, { role, user, product, base, when });
  if (!b.amount) return null;
  const reason = `Bonus: ${b.boosts.map((x) => x.name).join(' + ')}`.slice(0, 200);
  const r = d.prepare(`INSERT OR IGNORE INTO points(user_id, code, role, part, amount, status, release_at, reason, flag_id)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(user.id, code, role, 'bonus', b.amount, status, releaseAt, reason, flagId);
  if (!r.changes) return null;
  const log = d.prepare('INSERT OR IGNORE INTO boost_paid(boost_id, code, role, user_id, amount, at) VALUES (?,?,?,?,?,?)');
  for (const x of b.boosts) log.run(x.id, code, role, user.id, x.amount, sqlNow(when));
  return { part: 'bonus', amount: b.amount, status, boosts: b.boosts.map((x) => x.name) };
}

// ---------- what a member sees: boosts on now, later today, or in the next days ----------
const hourText = (h) => { const x = ((h % 24) + 24) % 24; return `${x % 12 || 12} ${x < 12 ? 'am' : 'pm'}`; };
export function describe(b, names = {}) {
  const what = b.kind === 'pct' ? (b.value === 100 ? 'Double points' : `${b.value}% more points`) : `₹${b.value} extra a unit`;
  const on = b.product_id != null ? names.product || 'one product' : b.group_id != null ? names.group || 'some products' : 'every product with points';
  const hours = b.from_hour != null && b.to_hour != null ? `${hourText(b.from_hour)} to ${hourText(b.to_hour)}` : '';
  const days = b.days ? String(b.days).split(',').map((n) => DAY_NAMES[Number(n)]).filter(Boolean).join(', ') : '';
  return { what, on, hours, days };
}
export function forMemberNow(d, user, now = Date.now()) {
  if (!user || !hasTable(d)) return [];
  const role = ['retailer', 'partner'].includes(user.role) ? 'retailer' : user.role === 'electrician' ? 'electrician' : null;
  if (!role) return [];
  const t = istParts(now);
  const until = istParts(now + 7 * 864e5).day;
  const rows = d.prepare('SELECT b.*, p.name product_name, g.name group_name FROM boosts b LEFT JOIN products p ON p.id=b.product_id LEFT JOIN product_groups g ON g.id=b.group_id WHERE b.active=1 AND b.ends_on >= ? AND b.starts_on <= ? ORDER BY b.starts_on, b.id').all(t.day, until);
  return rows.filter((b) => forMember(b, role, user) && !(b.budget > 0 && paidSoFar(d, b.id) >= b.budget)).map((b) => {
    const live = t.day >= b.starts_on && inHours(b, t.hour) && onDay(b, t.dow);
    const x = describe(b, { product: b.product_name, group: b.group_name });
    return { id: b.id, name: b.name, kind: b.kind, value: b.value, live, startsOn: b.starts_on, endsOn: b.ends_on, ...x };
  }).slice(0, 6);
}

// ---------- the admin ----------
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v) => (v === '' || v == null ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);
export function list(d, now = Date.now()) {
  const today = istParts(now).day;
  return d.prepare(`SELECT b.*, p.name product_name, g.name group_name, COALESCE(NULLIF(u.shop_name,''), u.name) member_name, u.role member_role,
      (SELECT COALESCE(SUM(amount),0) FROM boost_paid x WHERE x.boost_id=b.id) paid, (SELECT COUNT(*) FROM boost_paid x WHERE x.boost_id=b.id) scans
    FROM boosts b LEFT JOIN products p ON p.id=b.product_id LEFT JOIN product_groups g ON g.id=b.group_id LEFT JOIN users u ON u.id=b.user_id
    ORDER BY (b.active=1 AND b.ends_on >= ?) DESC, b.starts_on DESC, b.id DESC LIMIT 300`).all(today).map((b) => ({
    ...b, state: !b.active ? 'off' : b.ends_on < today ? 'ended' : b.starts_on > today ? 'later' : b.budget > 0 && b.paid >= b.budget ? 'spent' : 'on',
    ...describe(b, { product: b.product_name, group: b.group_name }),
  }));
}
export function save(d, body, { by = 'admin', now = Date.now() } = {}) {
  const b = body || {};
  const id = b.id == null || b.id === '' ? null : Number(b.id);
  const name = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (name.length < 2) throw err(400, 'Give the boost a name, e.g. "Happy hour" or "Nagpur week".');
  const kind = b.kind === 'flat' ? 'flat' : 'pct';
  const value = int(b.value);
  if (!(value >= 1) || value > (kind === 'pct' ? 500 : 10000)) throw err(400, kind === 'pct' ? 'Type the extra % (1 to 500; 100 = double points).' : 'Type the extra rupees a unit (1 to 10,000).');
  const roles = ['retailer', 'electrician'].includes(b.roles) ? b.roles : '';
  const place = String(b.place ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const userId = int(b.userId), groupId = int(b.groupId), productId = int(b.productId);
  if ([userId, groupId, productId].some((v) => Number.isNaN(v))) throw err(400, 'Pick the member, group or product from the list.');
  if (userId != null && !d.prepare("SELECT 1 FROM users WHERE id=? AND role IN ('retailer','partner','electrician') AND deleted_at IS NULL").get(userId)) throw err(400, 'No such shop or electrician.');
  if (groupId != null && productId != null) throw err(400, 'Pick a group or one product, not both.');
  if (groupId != null && !d.prepare('SELECT 1 FROM product_groups WHERE id=?').get(groupId)) throw err(400, 'No such group.');
  if (productId != null && !d.prepare('SELECT 1 FROM products WHERE id=?').get(productId)) throw err(400, 'No such product.');
  const startsOn = String(b.startsOn ?? ''), endsOn = String(b.endsOn ?? '');
  if (!DATE.test(startsOn) || !DATE.test(endsOn)) throw err(400, 'Pick the first and the last day.');
  if (endsOn < startsOn) throw err(400, 'The last day cannot be before the first day.');
  let fromHour = int(b.fromHour), toHour = int(b.toHour);
  if (fromHour == null !== (toHour == null)) throw err(400, 'Give both hours (from and to), or neither for all day.');
  if (fromHour != null && (!(fromHour >= 0 && fromHour <= 23) || !(toHour >= 0 && toHour <= 24) || fromHour === toHour % 24)) throw err(400, 'Hours are 0 to 24, and "from" and "to" must differ.');
  if (toHour === 24) toHour = 0;
  const days = [...new Set(String(b.days ?? '').split(',').filter((x) => x !== '').map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).sort().join(',');
  const budget = int(b.budget) ?? 0;
  if (!(budget >= 0) || budget > 10000000) throw err(400, 'The budget is in rupees (0 = no limit).');
  const active = b.active === false || b.active === 0 || b.active === '0' ? 0 : 1;
  const row = [name, kind, value, roles, place, userId, groupId, productId, startsOn, endsOn, fromHour, toHour, days, budget, active];
  let out;
  if (id) {
    if (!d.prepare('SELECT 1 FROM boosts WHERE id=?').get(id)) throw err(404, 'No such boost.');
    d.prepare(`UPDATE boosts SET name=?, kind=?, value=?, roles=?, place=?, user_id=?, group_id=?, product_id=?, starts_on=?, ends_on=?, from_hour=?, to_hour=?, days=?, budget=?, active=? WHERE id=?`).run(...row, id);
    out = id;
  } else out = Number(d.prepare(`INSERT INTO boosts(name, kind, value, roles, place, user_id, group_id, product_id, starts_on, ends_on, from_hour, to_hour, days, budget, active, made_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...row, by).lastInsertRowid);
  audit(by, id ? 'boost.edit' : 'boost.add', { id: out, name, kind, value, roles, place, userId, groupId, productId, startsOn, endsOn, fromHour, toHour, days, budget, active }, d);
  return { ok: true, id: out, at: sqlNow(now) };
}
export function setActive(d, id, on, by = 'admin') {
  const n = d.prepare('UPDATE boosts SET active=? WHERE id=?').run(on ? 1 : 0, Number(id)).changes;
  if (!n) throw err(404, 'No such boost.');
  audit(by, on ? 'boost.on' : 'boost.off', { id: Number(id) }, d);
  return { ok: true };
}
