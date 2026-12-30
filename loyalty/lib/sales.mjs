import { brand } from './brand.mjs';
import { settings, sqlNow, audit } from './db.mjs';
import { isWellFormed } from './codes.mjs';
import * as R from './rules.mjs';
import { notify } from './smsPhone.mjs';
import { addQrLine, addGivenLine, cleanBrand } from './pickup.mjs';

const DAY = 86400000;
export const cleanMobile = (p) => {
  const digits = String(p ?? '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
};
export const maskPhone = (p) => (/^\d{10}$/.test(String(p || '')) ? `${p.slice(0, 2)}•••••${p.slice(-3)}` : '');
const dmy = (ymd) => (ymd ? ymd.split('-').reverse().join('-') : '');
const dayMs = (ymd) => new Date(ymd + 'T00:00:00Z').getTime();
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

// What a warranty looks like today: status, days left, "8 months 20 days".
export function warrantyState(w, today) {
  if (w.status === 'claimed') return { status: 'claimed', inWarranty: false, daysLeft: 0 };
  if (!w.base_months) return { status: 'none', inWarranty: false, daysLeft: 0 };
  const left = Math.round((dayMs(w.ends_on) - dayMs(today)) / DAY);
  if (left < 0) return { status: 'expired', inWarranty: false, daysLeft: 0 };
  return { status: left <= 30 ? 'expiring' : 'active', inWarranty: true, daysLeft: left };
}
export function remainingText(today, endsOn) {
  if (!endsOn || endsOn < today) return '';
  let m = 0;
  while (R.addMonths(today, m + 1) <= endsOn) m++;
  const days = Math.round((dayMs(endsOn) - dayMs(R.addMonths(today, m))) / DAY);
  return [m ? `${m} month${m > 1 ? 's' : ''}` : '', days || !m ? `${days} day${days === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ');
}

const SALE_SQL = `SELECT w.*, c.product_id, COALESCE(NULLIF(sh.ledger,''), NULLIF(r.shop_name,''), NULLIF(r.name,''), '') shop, COALESCE(NULLIF(sh.town,''), r.town, '') shop_town,
    COALESCE(NULLIF(cu.name,''), '') old_customer, e.name electrician, stf.name staff_name
  FROM warranties w JOIN codes c ON c.code=w.code LEFT JOIN users r ON r.id=w.retailer_id LEFT JOIN shops sh ON sh.key=COALESCE(NULLIF(w.shop_key,''), r.shop_key)
  LEFT JOIN users cu ON cu.id=w.customer_id LEFT JOIN users e ON e.id=w.electrician_id LEFT JOIN users stf ON stf.id=w.staff_id`;

function view(d, w, { full = false, now = Date.now() } = {}) {
  const today = R.ymd(now);
  const st = warrantyState(w, today);
  return {
    code: w.code, product: R.productView(d, w.product_id),
    soldOn: w.started_on, soldAt: w.sold_at, endsOn: w.ends_on, months: w.base_months,
    ...st, remaining: st.inWarranty ? remainingText(today, w.ends_on) : '',
    ...coverView(w, today),
    shop: w.shop || (w.customer_id ? 'Registered by the customer' : ''), shopTown: w.shop_town || '', retailerId: w.retailer_id,
    phone: full ? w.customer_phone : maskPhone(w.customer_phone), phoneMasked: maskPhone(w.customer_phone),
    customerName: w.customer_name || w.old_customer || '', remarks: w.remarks || '',
    replaces: w.replaces || null, replacedBy: w.replaced_by || null, otherBrand: w.other_brand || null, claimedAt: w.claimed_at || null, electrician: w.electrician || null, staffName: w.staff_name || null,
  };
}
function coverView(w, today) {
  const gm = Number(w.guarantee_months) || 0, wm = w.warranty_months == null ? Number(w.base_months) || 0 : Number(w.warranty_months) || 0;
  const gEnds = gm ? w.guarantee_ends || R.addMonths(w.started_on, gm) : null, wEnds = wm ? R.addMonths(w.started_on, wm) : null;
  const live = (e) => !!e && w.status !== 'claimed' && e >= today;
  return {
    kind: gm && wm ? 'both' : gm ? 'guarantee' : wm ? 'warranty' : 'none',
    guarantee: gm ? { months: gm, endsOn: gEnds, on: live(gEnds) } : null,
    warranty: wm ? { months: wm, endsOn: wEnds, on: live(wEnds) } : null,
  };
}
export function saleView(d, code, opts = {}) {
  const w = d.prepare(`${SALE_SQL} WHERE w.code=?`).get(code);
  return w ? view(d, w, opts) : null;
}
// What a plain phone camera sees: dates and status, the number masked.
export function publicSale(d, code, now = Date.now()) {
  const v = saleView(d, code, { now });
  return v && { soldOn: v.soldOn, endsOn: v.endsOn, months: v.months, kind: v.kind, guarantee: v.guarantee, warranty: v.warranty, status: v.status, inWarranty: v.inWarranty, daysLeft: v.daysLeft, remaining: v.remaining, phone: v.phoneMasked, shop: v.shop };
}

// ---------- the sale ----------
function sellable(d, raw) {
  const code = R.resolveCode(d, raw);
  if (!isWellFormed(code)) throw R.httpErr(400, `${String(raw || '').slice(0, 20) || 'That'} is not a %BRAND% code.`);
  const row = d.prepare('SELECT * FROM codes WHERE code=?').get(code);
  if (!row) throw R.httpErr(404, `Code ${code} is not one we made.`);
  return { code, row, product: R.effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(row.product_id)) };
}
export function dispatchState(d, row, user) {
  if (!row.dispatched_at || !row.shop_ledger) return { hold: 'not_dispatched', why: 'not billed to any shop yet' };
  const mine = user.shop_key ? d.prepare('SELECT ledger, firm FROM shops WHERE key=?').get(user.shop_key) || (() => { const [firm, ...l] = String(user.shop_key).split('|'); return { firm, ledger: l.join('|') }; })() : null;
  if (!mine) return { hold: 'shop_unmatched', why: 'your shop is not matched to its Tally ledger yet' };
  if (mine.ledger === row.shop_ledger && String(mine.firm || '') === String(row.shop_firm || '')) return { ok: true };
  if (mine.ledger === row.shop_ledger) return { hold: 'other_firm', why: `billed to your ledger in the other firm (${row.shop_firm || '?'})` };
  const key = `${row.shop_firm || ''}|${row.shop_ledger}`;
  const viaStock = d.prepare('SELECT 1 FROM stock_receipts WHERE code=? LIMIT 1').get(row.code)
    || d.prepare("SELECT 1 FROM users WHERE shop_key=? AND role IN ('stockist','partner') AND deleted_at IS NULL LIMIT 1").get(key);
  if (viaStock) return { hold: 'via_distributor', why: 'billed to a distributor, not to your shop' };
  return { refuse: `Code ${row.code} was billed by %FIRM% to another shop, so only that shop can record its sale. If you bought it from them, call %FIRM%.` };
}
// "Anita Sharma" -> "Anita S." (another shop's customer).
export const maskName = (n) => { const w = String(n || '').trim().split(/\s+/).filter(Boolean); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0].toUpperCase()}.` : w[0] || ''; };

const soldMsg = (v) => v.status === 'claimed'
  ? `Code ${v.code} was replaced under warranty on ${dmy((v.claimedAt || '').slice(0, 10))}. It cannot be sold again.`
  : v.replaces ? `Code ${v.code} was given as a replacement${v.shop ? ` by ${v.shop}` : ''} on ${dmy(String(v.soldAt || '').slice(0, 10))}. It cannot be sold again.`
  : `Code ${v.code} was already sold${v.shop ? ` by ${v.shop}` : ''} on ${dmy(v.soldOn)}.`;

/** Check one unit for the multi-scan list (no points, nothing saved). */
export function checkUnit(d, user, raw, now = Date.now()) {
  if (!user || !R.SELLER_ROLES.includes(user.role)) throw R.httpErr(403, 'Only a shop records a sale.');
  const u = sellable(d, raw);
  const sold = saleView(d, u.code, { now });
  if (sold) throw R.httpErr(409, soldMsg(sold));
  const ds = dispatchState(d, u.row, user);
  if (ds.refuse) throw R.httpErr(409, ds.refuse);
  const s = settings(d);
  const taken = d.prepare("SELECT 1 FROM points WHERE code=? AND role='retailer' AND reopened_at IS NULL").get(u.code);
  const cover = R.coverOf(u.product, s);
  return { ok: true, code: u.code, product: R.productView(d, u.row.product_id), months: cover.months, cover, points: taken || Number(s.claimMode) === 1 ? 0 : R.sellerPoints(R.pointsFor(u.product, s).retailer, user.role, s),
    ...(ds.hold ? { review: `%FIRM% checks this unit's points first: ${ds.why}.` } : {}) };
}

/**
 * Records the sale of one or more units to one customer.
 * b = { codes[], phone, phone2?, name?, saleDate?, remarks?, geo? }
 */
export function recordSale(d, user, b, { ua = '', ip = '', now = Date.now() } = {}) {
  if (!user || !R.SELLER_ROLES.includes(user.role)) throw R.httpErr(403, 'Only a shop records a sale.');
  if (user.status !== 'approved') throw R.httpErr(403, '%FIRM% has not approved your shop yet.');
  const s = settings(d);
  const today = R.ymd(now);
  const saleDate = b.saleDate ? String(b.saleDate) : today;
  const earliest = R.ymd(now - s.saleBackdateDays * DAY);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(saleDate) || saleDate > today) throw R.httpErr(400, 'The date of sale cannot be after today.');
  if (saleDate < earliest) throw R.httpErr(400, `The date of sale can go back at most ${s.saleBackdateDays} days (to ${dmy(earliest)}).`);
  const raw = (Array.isArray(b.codes) ? b.codes : [b.code]).filter((x) => x != null && x !== '');
  if (!raw.length) throw R.httpErr(400, 'Scan the product first.');
  if (raw.length > 50) throw R.httpErr(400, 'At most 50 units in one sale.');
  const seen = new Set();
  const units = raw.map((x) => sellable(d, x)).filter((u) => !seen.has(u.code) && seen.add(u.code));
  for (const u of units) u.cover = R.coverOf(u.product, s);
  const needPhone = units.some((u) => u.cover.months > 0);
  const typed = String(b.phone ?? '').trim();
  const phone = typed ? cleanMobile(b.phone) : '';
  if (needPhone && !typed) throw R.httpErr(400, "Type the customer's number: it keeps the guarantee / warranty.");
  if (typed && !phone) throw R.httpErr(400, 'Type the customer\'s 10-digit mobile number (it starts with 6, 7, 8 or 9).');
  if (phone && b.phone2 !== undefined && cleanMobile(b.phone2) !== phone) throw R.httpErr(400, 'The two numbers are not the same. Type the number again.');
  if (phone && (phone === user.phone || phone === user.staff?.phone)) throw R.httpErr(400, "Type the customer's number, not your own.");
  for (const u of units) {
    const was = saleView(d, u.code, { now });
    if (!was) continue;
    if (was.retailerId === user.id && was.status === 'active' && phone && maskPhone(phone) === was.phoneMasked && units.length === 1) return { ok: true, repeat: true, units: [{ code: u.code, name: was.product?.name, months: was.months, endsOn: was.endsOn, points: 0 }], total: 0, sms: null };
    R.flag(d, 'sold_twice', { userId: user.id, code: u.code, reason: `${user.shop_name || user.name} tried to sell ${u.code} again: ${soldMsg(was)}` });
    throw R.httpErr(409, soldMsg(was));
  }
  for (const u of units) { u.ds = dispatchState(d, u.row, user); if (u.ds.refuse) throw R.httpErr(409, u.ds.refuse); }
  const dayStart = new Date(today + 'T00:00:00+05:30').getTime();
  const already = phone ? d.prepare('SELECT COUNT(*) n FROM warranties WHERE customer_phone=? AND sold_at >= ? AND sold_at < ? AND replaces IS NULL').get(phone, sqlNow(dayStart), sqlNow(dayStart + DAY)).n : 0;
  const lim = Math.max(1, Number(s.customerDailySales) || 10);
  if (phone && already + units.length > lim) {
    R.flag(d, 'customer_limit', { userId: user.id, day: today, reason: `${user.shop_name || user.name}: tried to sell ${units.length} unit(s) to ${maskPhone(phone)} on ${today}, which already had ${already} (limit ${lim} a day)` });
    throw R.httpErr(400, `One customer number can get at most ${lim} units a day${already ? ` and this one already has ${already} today` : ''}. For a real bulk sale, call %FIRM%.`);
  }
  const name = clip(b.name, 60), remarks = clip(b.remarks, 200), geo = b.geo || null;
  const claimMode = Number(s.claimMode) === 1;
  const out = d.transaction(() => {
    const done = [];
    for (const u of units) {
      const c = u.cover, months = c.months;
      const el = d.prepare("SELECT user_id FROM points WHERE code=? AND role='electrician' AND reopened_at IS NULL LIMIT 1").get(u.code);
      d.prepare(`INSERT INTO warranties(code, customer_phone, customer_name, retailer_id, shop_key, sold_at, started_on, base_months, ends_on, guarantee_months, guarantee_ends, warranty_months, remarks, electrician_id, lat, lng, pin, staff_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(u.code, phone, name, user.id, user.shop_key || '', sqlNow(now), saleDate, months, R.addMonths(saleDate, months),
        c.guarantee, c.guarantee ? R.addMonths(saleDate, c.guarantee) : null, c.warranty, remarks, el?.user_id ?? null, geo?.lat ?? null, geo?.lng ?? null, String(user.pin || '').slice(0, 6), user.staff?.id ?? null);
      // The handshake: an electrician who already fitted it is now proven.
      const fr = R.freshStatus(now, s);
      d.prepare("UPDATE points SET status=?, release_at=?, reason='' WHERE code=? AND role='electrician' AND (status='waiting' OR (status='held' AND release_at IS NOT NULL))").run(fr.status, fr.releaseAt, u.code);
      const award = claimMode ? { result: 'sale', total: 0, points: [] } : R.awardRetailer(d, user, u.code, u.product, geo, now, s);
      let held = award.result === R.RESULT.HELD;
      if (!claimMode && award.result !== R.RESULT.ALREADY && u.ds.hold) {
        const fid = R.flag(d, u.ds.hold, { userId: user.id, day: today, reason: `${user.shop_name || user.name}: sold units ${u.ds.why} (${today})` });
        if (R.holdFor(d, fid, "code=? AND user_id=? AND role='retailer'", [u.code, user.id], `held for a check: ${u.ds.why}`)) held = true;
      }
      if (!claimMode && R.samePersonCheck(d, u.code)) held = true;
      const result = held ? 'held' : 'sale';
      d.prepare('INSERT INTO scans(code, known, user_id, role, result, at, lat, lng, acc, ua, ip, staff_id) VALUES (?,1,?,?,?,?,?,?,?,?,?,?)')
        .run(u.code, user.id, user.role, result, sqlNow(now), geo?.lat ?? null, geo?.lng ?? null, geo?.acc ?? null, String(ua).slice(0, 200), String(ip).slice(0, 64), user.staff?.id ?? null);
      done.push({ code: u.code, name: u.product.name, months, kind: c.kind, guarantee: c.guarantee, warranty: c.warranty, endsOn: R.addMonths(saleDate, months), points: award.result === R.RESULT.ALREADY ? 0 : award.total || 0, ...(award.bonus ? { bonus: award.bonus, boosts: award.boosts } : {}), held, ...(u.ds.hold ? { review: u.ds.why } : {}) });
    }
    return done;
  })();
  const total = out.reduce((n, x) => n + x.points, 0);
  audit(`user:${user.id}`, 'sale', { codes: out.map((x) => x.code), phone: maskPhone(phone), saleDate, points: total, ...(user.staff ? { staff: user.staff.id, staffName: user.staff.name } : {}) });
  const withWarranty = out.filter((x) => x.months > 0);
  let sms = null;
  if (phone && withWarranty.length) {
    const ends = withWarranty.map((x) => x.endsOn).sort().pop();
    const what = withWarranty.length === 1 ? shortName(withWarranty[0].name) : `${withWarranty.length} products`;
    // "guarantee" when every unit is replaced piece to piece, else "warranty".
    const word = withWarranty.every((x) => x.guarantee >= x.warranty && x.guarantee > 0) ? ['guarantee', 'गारंटी'] : ['warranty', 'वारंटी'];
    sms = sendSms(d, phone, `${smsName()}: ${word[0]} on ${what} started ${dmy(saleDate)}, valid till ${dmy(ends)}. Shop: ${shopShort(user)}. Keep this SMS. ${word[1]} शुरू।`, now);
  }
  return { ok: true, units: out, total, held: out.some((x) => x.held), saleDate, phone: phone ? maskPhone(phone) : '', sms };
}
const shortName = (n) => { const t = String(n || 'your product').replace(/\s+/g, ' ').trim(); return t.length > 30 ? t.slice(0, 29).trim() + '…' : t; };
const smsName = () => brand().firm.slice(0, 24).trim(); // short, so the SMS stays one message
const isOurs = (name) => [brand().brand, brand().firm, ...brand().brandWords].some((w) => w.length > 2 && String(name).toLowerCase().includes(w.toLowerCase()));
const shopShort = (u) => { const t = String(u.shop_name || u.name || 'our shop').trim(); return t.length > 26 ? t.slice(0, 25).trim() + '…' : t; };
function sendSms(d, to, body, now) {
  try { const r = notify(d, { to, body, kind: 'warranty' }, now); return { to: maskPhone(to), status: r.status }; }
  catch (e) { return { to: maskPhone(to), status: 'failed', error: e.message }; }
}

// ---------- the warranty check (a return) ----------
export function lookup(d, viewer, { code, phone } = {}, now = Date.now()) {
  if (!viewer || ![...R.SELLER_ROLES, 'admin'].includes(viewer.role)) throw R.httpErr(403, 'This is for shops and %FIRM%.');
  const full = viewer.role === 'admin';
  if (!full && viewer.status !== 'approved') throw R.httpErr(403, '%FIRM% has not approved your shop yet.');
  const own = (w) => full || w.retailer_id === viewer.id;
  const shown = (w, opts) => { const v = view(d, w, opts); if (!own(w)) v.customerName = maskName(v.customerName); return v; };
  const onlyMine = full ? '' : ' AND w.retailer_id=?', mineArg = full ? [] : [viewer.id];
  if (code) {
    const c = R.resolveCode(d, code);
    const row = isWellFormed(c) && d.prepare('SELECT product_id FROM codes WHERE code=?').get(c);
    if (!row) throw R.httpErr(404, 'This is not a %BRAND% code we made.');
    const w0 = d.prepare(`${SALE_SQL} WHERE w.code=?`).get(c);
    if (!w0) return { ok: true, code: c, sold: false, product: R.productView(d, row.product_id) };
    const sale = shown(w0, { full, now });
    const raw = w0.customer_phone;
    const others = raw ? d.prepare(`${SALE_SQL} WHERE w.customer_phone=? AND w.code<>?${onlyMine} ORDER BY w.started_on DESC LIMIT 50`).all(raw, c, ...mineArg).map((w) => shown(w, { full, now })) : [];
    return { ok: true, code: c, sold: true, sale, others };
  }
  const p = cleanMobile(phone);
  if (!p) throw R.httpErr(400, "Type the customer's 10-digit mobile number.");
  const items = d.prepare(`${SALE_SQL} WHERE w.customer_phone=?${onlyMine} ORDER BY w.started_on DESC, w.sold_at DESC LIMIT 100`).all(p, ...mineArg).map((w) => view(d, w, { full: true, now }));
  return { ok: true, phone: p, items };
}

// ---------- replacement under warranty ----------
export function replace(d, user, { old, neu, remarks = '' }, { now = Date.now() } = {}) {
  if (!user || ![...R.SELLER_ROLES, 'admin'].includes(user.role)) throw R.httpErr(403, 'Only a shop or %FIRM% replaces a unit.');
  if (user.role !== 'admin' && user.status !== 'approved') throw R.httpErr(403, '%FIRM% has not approved your shop yet.');
  const a = sellable(d, old), b = sellable(d, neu);
  if (a.code === b.code) throw R.httpErr(400, 'Scan the new unit, not the old one again.');
  const was = saleView(d, a.code, { now });
  if (!was) throw R.httpErr(400, 'The old unit was never sold through a shop, so it has no warranty to carry over.');
  if (user.role !== 'admin' && was.retailerId !== user.id) throw R.httpErr(403, 'Only the shop that sold this unit, or %FIRM%, can replace it. Send the customer to that shop, or call %FIRM%.');
  if (was.status === 'claimed') throw R.httpErr(409, soldMsg(was));
  if (!was.inWarranty) throw R.httpErr(400, `The old unit's ${was.kind === 'guarantee' ? 'guarantee' : 'warranty'} ${was.status === 'none' ? 'does not exist (this product has no guarantee or warranty)' : `ended on ${dmy(was.endsOn)}`}.`);
  if (user.role !== 'admin' && a.row.product_id !== b.row.product_id) throw R.httpErr(400, `Scan a new ${shortName(a.product.name)}: a replacement must be the same product. For a different one, call %FIRM%.`);
  const nw = saleView(d, b.code, { now });
  if (nw) throw R.httpErr(409, `The new unit cannot be used: ${soldMsg(nw)}`);
  const w = d.prepare('SELECT * FROM warranties WHERE code=?').get(a.code);
  d.transaction(() => {
    d.prepare(`INSERT INTO warranties(code, customer_phone, customer_name, retailer_id, shop_key, sold_at, started_on, base_months, ends_on, guarantee_months, guarantee_ends, warranty_months, remarks, replaces, pin)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.code, w.customer_phone, w.customer_name, user.role !== 'admin' ? user.id : w.retailer_id, user.role !== 'admin' ? user.shop_key || '' : w.shop_key,
      sqlNow(now), w.started_on, w.base_months, w.ends_on, Number(w.guarantee_months) || 0, w.guarantee_ends || null, w.warranty_months ?? w.base_months, clip(remarks, 200), a.code, w.pin);
    d.prepare("UPDATE warranties SET status='claimed', claimed_at=?, replaced_by=? WHERE code=?").run(sqlNow(now), b.code, a.code);
    d.prepare('INSERT INTO scans(code, known, user_id, role, result, at, ua) VALUES (?,1,?,?,?,?,?)').run(b.code, user.id, user.role, 'replacement', sqlNow(now), `replaces ${a.code}`);
    const shopId = user.role !== 'admin' ? user.id : w.retailer_id;
    if (shopId) addQrLine(d, { retailerId: shopId, shopKey: user.role !== 'admin' ? user.shop_key || '' : w.shop_key || '', productId: a.row.product_id, oldCode: a.code, newCode: b.code, staffId: user.staff?.id ?? null, now });
  })();
  audit(user.role === 'admin' ? user.name || 'admin' : `user:${user.id}`, 'warranty.replace', { old: a.code, new: b.code, endsOn: w.ends_on, phone: maskPhone(w.customer_phone) });
  const sms = w.customer_phone ? sendSms(d, w.customer_phone, `${smsName()}: replacement for ${shortName(b.product.name)} registered, ${was.kind === 'guarantee' ? 'guarantee' : 'warranty'} till ${dmy(w.ends_on)}. Shop: ${shopShort(user.role !== 'admin' ? user : { shop_name: was.shop })}. Keep this SMS. बदला गया, वारंटी जारी।`, now) : null;
  return { ok: true, old: saleView(d, a.code, { now }), new: saleView(d, b.code, { now }), sms };
}

export function replaceOther(d, user, { old, brand, remarks = '' } = {}, { now = Date.now() } = {}) {
  shopOnly(user);
  const given = cleanBrand(brand);
  if (!given) throw R.httpErr(400, 'Write which brand you gave.');
  if (isOurs(given)) throw R.httpErr(400, 'For a %BRAND% product, scan the new piece: it keeps the old one\'s guarantee.');
  const a = sellable(d, old);
  const was = saleView(d, a.code, { now });
  if (!was) throw R.httpErr(400, 'This unit has no sale recorded, so it has no guarantee to settle.');
  if (was.retailerId !== user.id) throw R.httpErr(403, 'Only the shop that sold this unit, or %FIRM%, can replace it. Send the customer to that shop, or call %FIRM%.');
  if (was.status === 'claimed') throw R.httpErr(409, soldMsg(was));
  const word = was.kind === 'warranty' ? 'warranty' : 'guarantee';
  if (!was.inWarranty) throw R.httpErr(400, `This unit's ${word} ${was.status === 'none' ? 'does not exist (this product has no guarantee or warranty)' : `ended on ${dmy(was.endsOn)}`}.`);
  if (was.kind === 'warranty') throw R.httpErr(400, 'This product is repaired, not replaced. Send it for service.');
  if (!was.guarantee?.on) throw R.httpErr(400, `The replacement guarantee ended on ${dmy(was.guarantee?.endsOn)}. Send it for service.`);
  d.transaction(() => {
    const n = d.prepare("UPDATE warranties SET status='claimed', claimed_at=?, other_brand=?, remarks=CASE WHEN ?<>'' THEN ? ELSE remarks END WHERE code=? AND status='active'")
      .run(sqlNow(now), given, clip(remarks, 200), clip(remarks, 200), a.code).changes;
    if (n !== 1) throw R.httpErr(409, 'This unit was just replaced.');
    addQrLine(d, { retailerId: user.id, shopKey: user.shop_key || '', productId: a.row.product_id, oldCode: a.code, otherBrand: given, staffId: user.staff?.id ?? null, now });
  })();
  audit(`user:${user.id}`, 'warranty.other_brand', { old: a.code, brand: given, ...(user.staff ? { staff: user.staff.id } : {}) });
  return { ok: true, old: saleView(d, a.code, { now }), points: 0 };
}

export const NO_QR = 'NO-QR';
const shopOnly = (user) => {
  if (!user || !R.SELLER_ROLES.includes(user.role)) throw R.httpErr(403, 'This is for %BRAND% shops.');
  if (user.status !== 'approved') throw R.httpErr(403, '%FIRM% has not approved your shop yet.');
};
function givenUnit(d, raw, s, now) {
  const u = sellable(d, raw);
  const sold = saleView(d, u.code, { now });
  if (sold) throw R.httpErr(409, soldMsg(sold));
  if (d.prepare("SELECT 1 FROM points WHERE code=? AND role='retailer' AND reopened_at IS NULL").get(u.code)) throw R.httpErr(409, `Code ${u.code} already earned a shop its points. A replacement must be a new piece.`);
  u.cover = R.coverOf(u.product, s);
  if (!u.cover.months) throw R.httpErr(400, `${u.product.name} has no guarantee or warranty, so it is not a replacement. Record it as a sale.`);
  return u;
}

/** One new piece for the list (nothing saved). */
export function checkGiven(d, user, raw, now = Date.now()) {
  shopOnly(user);
  const u = givenUnit(d, raw, settings(d), now);
  return { ok: true, code: u.code, product: R.productView(d, u.row.product_id), cover: u.cover, points: 0 };
}

/** Saves the new pieces: no points, and one faulty piece each waiting for the pickup. b = { codes[], writtenOn?, note? } */
export function recordGiven(d, user, b = {}, { now = Date.now() } = {}) {
  shopOnly(user);
  const s = settings(d);
  const today = R.ymd(now);
  const raw = (Array.isArray(b.codes) ? b.codes : []).filter((x) => x != null && x !== '');
  if (!raw.length) throw R.httpErr(400, 'Scan the new pieces you gave.');
  if (raw.length > 50) throw R.httpErr(400, 'At most 50 pieces at a time.');
  const w = clip(b.writtenOn, 10);
  if (w && !/^\d{4}-\d{2}-\d{2}$/.test(w)) throw R.httpErr(400, 'The date written on the product looks like 2026-08-15.');
  if (w && w > today) throw R.httpErr(400, 'The date written on the product cannot be after today.');
  if (w && w < R.addMonths(today, -72)) throw R.httpErr(400, 'That date is more than 6 years ago. Check the date on the product.');
  const seen = new Set();
  const units = raw.map((x) => givenUnit(d, x, s, now)).filter((u) => !seen.has(u.code) && seen.add(u.code));
  // The new piece carries on the faulty one's cover: from the date written on it, else from today.
  const from = w || today;
  const remarks = clip(b.note, 120) || 'Replacement for a piece with no QR';
  const ids = d.transaction(() => units.map((u) => {
    const c = u.cover;
    d.prepare(`INSERT INTO warranties(code, customer_phone, customer_name, retailer_id, shop_key, sold_at, started_on, base_months, ends_on, guarantee_months, guarantee_ends, warranty_months, remarks, replaces, pin, staff_id)
      VALUES (?, '', '', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(u.code, user.id, user.shop_key || '', sqlNow(now), from, c.months, R.addMonths(from, c.months),
      c.guarantee, c.guarantee ? R.addMonths(from, c.guarantee) : null, c.warranty, remarks, NO_QR, String(user.pin || '').slice(0, 6), user.staff?.id ?? null);
    d.prepare('INSERT INTO scans(code, known, user_id, role, result, at, ua, staff_id) VALUES (?,1,?,?,?,?,?,?)').run(u.code, user.id, user.role, 'replacement', sqlNow(now), 'replaces a piece with no QR', user.staff?.id ?? null);
    return addGivenLine(d, { retailerId: user.id, shopKey: user.shop_key || '', productId: u.row.product_id, newCode: u.code, writtenOn: w || null, staffId: user.staff?.id ?? null, now });
  }))();
  audit(`user:${user.id}`, 'replacement.given', { codes: units.map((u) => u.code), writtenOn: w || null, ...(user.staff ? { staff: user.staff.id } : {}) });
  return { ok: true, units: units.length, points: 0, ids, items: units.map((u) => ({ code: u.code, name: u.product.name })) };
}

// ---------- the retailer's own warranties ----------
const STATUS_SQL = (today) => `CASE WHEN w.status='claimed' THEN 'claimed' WHEN w.base_months=0 THEN 'none' WHEN w.ends_on < '${today}' THEN 'expired'
  WHEN w.ends_on <= date('${today}', '+30 days') THEN 'expiring' ELSE 'active' END`;
export function history(d, user, q = {}, now = Date.now()) {
  if (!user || !R.SHOP_ROLES.includes(user.role)) throw R.httpErr(403, 'This is for shops.');
  const today = R.ymd(now);
  const where = ['w.retailer_id=?'], args = [user.id];
  const st = STATUS_SQL(today);
  const text = clip(q.q, 40);
  if (text) { where.push('(pr.name LIKE ? OR pr.item_code LIKE ? OR pr.short_name LIKE ? OR w.code LIKE ? OR w.customer_phone LIKE ?)'); args.push(`%${text}%`, `%${text}%`, `%${text}%`, `%${text.toUpperCase()}%`, `%${text.replace(/\D/g, '') || '~'}%`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) { where.push('w.started_on >= ?'); args.push(q.from); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) { where.push('w.started_on <= ?'); args.push(q.to); }
  const from0 = `FROM warranties w JOIN codes c ON c.code=w.code JOIN products pr ON pr.id=c.product_id WHERE ${where.join(' AND ')}`;
  // The chips count every status (search and dates apply); the list keeps only the picked one.
  const counts = Object.fromEntries(d.prepare(`SELECT ${st} s, COUNT(*) n ${from0} GROUP BY 1`).all(...args).map((r) => [r.s, r.n]));
  if (['active', 'expiring', 'expired', 'claimed'].includes(q.status)) where.push(q.status === 'active' ? `${st} IN ('active','expiring')` : `${st}=?`), q.status !== 'active' && args.push(q.status);
  const from = `FROM warranties w JOIN codes c ON c.code=w.code JOIN products pr ON pr.id=c.product_id WHERE ${where.join(' AND ')}`;
  if (q.view === 'summary') {
    const rows = d.prepare(`SELECT pr.id, pr.name, pr.item_code, COUNT(*) units, SUM(${st} IN ('active','expiring')) active, SUM(${st}='expiring') expiring, SUM(${st}='expired') expired, SUM(${st}='claimed') claimed
      ${from} GROUP BY pr.id ORDER BY units DESC, pr.name LIMIT 300`).all(...args);
    return { ok: true, view: 'summary', counts, rows };
  }
  const rows = d.prepare(`SELECT w.code ${from} ORDER BY w.started_on DESC, w.sold_at DESC LIMIT 300`).all(...args).map((r) => saleView(d, r.code, { full: true, now }));
  return { ok: true, view: 'detail', counts, rows };
}

// Month numbers for the retailer home: units sold, points, replacements, expiring soon.
export function dashboard(d, user, month, now = Date.now()) {
  if (!user || !R.SHOP_ROLES.includes(user.role)) throw R.httpErr(403, 'This is for shops.');
  const today = R.ymd(now);
  const m = /^\d{4}-\d{2}$/.test(month || '') ? month : today.slice(0, 7);
  const start = `${m}-01`, end = R.addMonths(start, 1);
  // sold_at is UTC: the month in India time.
  const ist = "date(w.sold_at, '+330 minutes')";
  const one = (sql, ...a) => d.prepare(sql).get(...a)?.n || 0;
  const units = one(`SELECT COUNT(*) n FROM warranties w WHERE w.retailer_id=? AND w.replaces IS NULL AND ${ist} >= ? AND ${ist} < ?`, user.id, start, end);
  const customers = one(`SELECT COUNT(DISTINCT NULLIF(w.customer_phone,'')) n FROM warranties w WHERE w.retailer_id=? AND w.replaces IS NULL AND ${ist} >= ? AND ${ist} < ?`, user.id, start, end);
  const claims = one(`SELECT COUNT(*) n FROM warranties w WHERE w.retailer_id=? AND w.replaces IS NOT NULL AND ${ist} >= ? AND ${ist} < ?`, user.id, start, end);
  const other = one(`SELECT COUNT(*) n FROM warranties w WHERE w.retailer_id=? AND w.other_brand<>'' AND date(w.claimed_at, '+330 minutes') >= ? AND date(w.claimed_at, '+330 minutes') < ?`, user.id, start, end);
  const points = one(`SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND role='retailer' AND amount > 0 AND status != 'void' AND part IN ('now','later') AND date(created_at, '+330 minutes') >= ? AND date(created_at, '+330 minutes') < ?`, user.id, start, end);
  const expiring = one(`SELECT COUNT(*) n FROM warranties w WHERE w.retailer_id=? AND w.status='active' AND w.base_months > 0 AND w.ends_on >= ? AND w.ends_on <= date(?, '+30 days')`, user.id, today, today);
  const active = one(`SELECT COUNT(*) n FROM warranties w WHERE w.retailer_id=? AND w.status='active' AND w.base_months > 0 AND w.ends_on >= ?`, user.id, today);
  const first = d.prepare("SELECT MIN(date(sold_at, '+330 minutes')) t FROM warranties WHERE retailer_id=?").get(user.id).t;
  return { ok: true, month: m, units, customers, claims: claims + other, points, expiring, active, firstMonth: first ? first.slice(0, 7) : m };
}
