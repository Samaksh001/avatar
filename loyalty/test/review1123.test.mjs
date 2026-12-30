import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-review-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111' });
const { open, close, setSetting, sqlNow, dedupeProducts } = await import('../lib/db.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 400)); } };
const throwsS = (fn, status, re) => { try { fn(); return false; } catch (e) { return (status == null || e.status === status) && (!re || re.test(e.message)); } };
const DAY = 864e5;

{
  const file = path.join(dir, 'old.db');
  let m = open(file);
  m.exec(`DROP INDEX IF EXISTS flags_once_day; DROP INDEX IF EXISTS points_flag; DROP INDEX IF EXISTS codes_product;
    DROP INDEX IF EXISTS points_status_release; DROP INDEX IF EXISTS points_payout; DROP INDEX IF EXISTS payouts_user;
    DROP INDEX IF EXISTS payouts_utr; DROP INDEX IF EXISTS warranties_phone_sold;
    ALTER TABLE flags DROP COLUMN day; ALTER TABLE points DROP COLUMN flag_id; ALTER TABLE points DROP COLUMN made_by;
    ALTER TABLE users DROP COLUMN admin_level;
    ALTER TABLE payouts DROP COLUMN tds_due; ALTER TABLE payouts DROP COLUMN tds_carry; ALTER TABLE payouts DROP COLUMN hold_reason;
    CREATE UNIQUE INDEX flags_once ON flags(kind, IFNULL(user_id,0), IFNULL(code,''));`);
  const ins = (sql, ...a) => m.prepare(sql).run(...a).lastInsertRowid;
  const a1 = ins("INSERT INTO users(role, phone, name) VALUES ('admin','9800000001','Old Boss')");
  const a2 = ins("INSERT INTO users(role, phone, name) VALUES ('admin','9800000002','Old Clerk')");
  const el = ins("INSERT INTO users(role, phone, name) VALUES ('electrician','9800000003','Ramu')");
  const capF = ins("INSERT INTO flags(kind, user_id, code, reason, created_at) VALUES ('cap', ?, NULL, 'Ramu: more than 40 scans', '2026-11-20 20:00:00')", el);
  const inF = ins("INSERT INTO flags(kind, user_id, code, reason) VALUES ('inside_shop', ?, 'OLDCODE01', 'Ramu scanned inside a shop')", el);
  check('M: the old shape allows one daily-limit flag per member, ever', throwsS(() => m.prepare("INSERT INTO flags(kind, user_id, code, reason) VALUES ('cap', ?, NULL, 'again')").run(el)));
  const pCap = ins("INSERT INTO points(user_id, code, role, part, amount, status, release_at, reason) VALUES (?, 'OLDCODE02', 'electrician', 'now', 5, 'held', NULL, 'over the 40 a day limit')", el);
  const pIn = ins("INSERT INTO points(user_id, code, role, part, amount, status, release_at, reason) VALUES (?, 'OLDCODE01', 'electrician', 'now', 5, 'held', '2026-12-20 00:00:00', 'scanned inside a shop')", el);
  const pay1 = ins("INSERT INTO payouts(user_id, kind, amount, tds, upi, status, ref) VALUES (?, 'upi', 500, 0, 'ramu@upi', 'on_hold', 'name does not match')", el);
  const pay2 = ins("INSERT INTO payouts(user_id, kind, amount, tds, upi, status, ref) VALUES (?, 'upi', 30000, 2500, 'ramu@upi', 'paid', 'UTR123456')", el);
  m.pragma('foreign_keys = OFF');
  ins("INSERT INTO points(user_id, code, role, part, amount, status) VALUES (424242, 'ORPHAN01', 'electrician', 'now', 1, 'void')");
  m.pragma('foreign_keys = ON');
  close();

  let opened = true;
  try { m = open(file); } catch (e) { opened = false; console.log(e); }
  check('E61: a database with an old broken link still opens', opened);
  const idx = (n) => !!m.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(n);
  const snap = () => ({
    capDay: m.prepare('SELECT day FROM flags WHERE id=?').get(capF).day,
    levels: m.prepare("SELECT admin_level l FROM users WHERE id IN (?,?) ORDER BY id").all(a1, a2).map((r) => r.l).join(','),
    capTie: m.prepare('SELECT flag_id f FROM points WHERE id=?').get(pCap).f, inTie: m.prepare('SELECT flag_id f FROM points WHERE id=?').get(pIn).f,
    hold1: m.prepare('SELECT hold_reason h FROM payouts WHERE id=?').get(pay1).h, hold2: m.prepare('SELECT hold_reason h FROM payouts WHERE id=?').get(pay2).h,
    due2: m.prepare('SELECT tds_due, tds_carry FROM payouts WHERE id=?').get(pay2),
  });
  const s1 = snap();
  check('M: the one-per-member index is replaced by one per member and day', !idx('flags_once') && idx('flags_once_day'));
  check('M: an old daily-limit flag gets its India day', s1.capDay === '2026-11-21', s1);
  m.prepare("INSERT INTO flags(kind, user_id, code, reason, day) VALUES ('cap', ?, NULL, 'next day', '2026-11-22')").run(el);
  check('M: a second day now gets its own daily-limit flag', m.prepare("SELECT COUNT(*) n FROM flags WHERE kind='cap' AND user_id=?").get(el).n === 2);
  check('M: the same day twice is still one flag', throwsS(() => m.prepare("INSERT INTO flags(kind, user_id, code, reason, day) VALUES ('cap', ?, NULL, 'x', '2026-11-22')").run(el)));
  check('M: every admin there before becomes an owner (A11)', s1.levels === 'owner,owner', s1);
  check('M: held points are tied to the flag that holds them (A7)', s1.capTie === capF && s1.inTie === inF, s1);
  check('M: the Hold reason moves to its own column (D42)', s1.hold1 === 'name does not match' && s1.hold2 === '', s1);
  check('M: old payouts keep their TDS as owed, nothing carried (A10)', s1.due2.tds_due === 2500 && s1.due2.tds_carry === 0, s1);
  check('M: the new indexes are made (E58, E59)', ['codes_product', 'points_status_release', 'points_payout', 'points_flag', 'payouts_user', 'payouts_utr', 'warranties_phone_sold'].every(idx));
  close();
  m = open(file);
  check('M: running it again changes nothing', JSON.stringify(snap()) === JSON.stringify(s1) && m.prepare("SELECT COUNT(*) n FROM flags WHERE kind='cap'").get().n === 2);
  const a3 = m.prepare("INSERT INTO users(role, phone, name) VALUES ('admin','9800000004','New Clerk')").run().lastInsertRowid;
  check('M: an admin added after it is staff', m.prepare('SELECT admin_level l FROM users WHERE id=?').get(a3).l === 'staff');
  close();
}

// ---------- the server's own throwaway database ----------
const { app } = await import('../server.mjs');
const R = await import('../lib/rules.mjs');
const S = await import('../lib/sales.mjs');
const K = await import('../lib/kyc.mjs');
const T = await import('../lib/tables.mjs');
const d = open();
setSetting('kycForPayout', 0, d);
const oldRules = (db) => { for (const [k, v] of [['retailerPctOfRlp', 0.5], ['electricianPctOfRlp', 1.25], ['electricianNowPct', 70], ['retailerNowPct', 50], ['holdDays', 7], ['holdPoints', 1], ['defaultWarrantyMonths', 12]]) db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)); };
oldRules(d);

const now = Date.now();
const today = R.ymd(now);
const far = { lat: 21.39, lng: 79.46, acc: 20 };
const row = (id) => d.prepare('SELECT * FROM users WHERE id=?').get(id);
const mk = (role, phone, x = {}) => row(d.prepare('INSERT INTO users(role, phone, name, status, shop_key, shop_name, pan, upi, lat, lng) VALUES (?,?,?,?,?,?,?,?,?,?)')
  .run(role, phone, x.name || role, x.status || 'approved', x.shopKey ?? null, x.shopName || '', x.pan || '', x.upi || '', x.lat ?? null, x.lng ?? null).lastInsertRowid);
const pid = d.prepare("INSERT INTO products(name, category, rlp) VALUES ('Review Fan', 'APPLIANCES', 4000)").run().lastInsertRowid;
const mkCodes = (n) => { const b = R.makeBatch(d, { productId: pid, qty: n, by: 'test' }); return d.prepare('SELECT code FROM codes WHERE batch_id=? ORDER BY rowid').all(b.batchId).map((r) => r.code); };
const ship = (codes, key) => R.dispatch(d, { codes, shopKey: key, billNo: 'RV/1', by: 'godown', now });
const sell = (u, codes, phone, name = '') => S.recordSale(d, row(u.id), { codes, phone, name }, { now });
const escan = (u, code, geo) => R.scan(d, { raw: code, user: row(u.id), geo, now });
const pts = (code, role) => Object.fromEntries(d.prepare('SELECT part, status FROM points WHERE code=? AND role=? AND reopened_at IS NULL').all(code, role).map((x) => [x.part, x.status]));
const lastScan = (code) => d.prepare('SELECT result FROM scans WHERE code=? ORDER BY id DESC LIMIT 1').get(code)?.result;
const flagOf = (kind, userId, code = null) => d.prepare("SELECT * FROM flags WHERE kind=? AND user_id=? AND IFNULL(code,'')=IFNULL(?,'') ORDER BY id DESC LIMIT 1").get(kind, userId, code);
const G = 'Beta Pipes|Sample Electricals', V = 'Beta Pipes|Verma Traders';
d.prepare(`INSERT INTO shops(key, ledger, firm, town, mobile) VALUES ('${G}','Sample Electricals','Beta Pipes','Indore',''), ('${V}','Verma Traders','Beta Pipes','Indore',''),
  ('Kanishk|Sample Electricals','Sample Electricals','Kanishk','Indore',''), ('Beta Pipes|Big Distributor','Big Distributor','Beta Pipes','Indore',''),
  ('Beta Pipes|Sharma Lights','Sharma Lights','Beta Pipes','Tonk','9877700001'), ('Beta Pipes|Khan Electric','Khan Electric','Beta Pipes','Tonk','9877700002')`).run();
const ret = mk('retailer', '9700000001', { name: 'Sample', shopKey: G, shopName: 'Sample Electricals' });
const ret2 = mk('retailer', '9700000002', { name: 'Verma', shopKey: V, shopName: 'Verma Traders' });
const retNoKey = mk('retailer', '9700000003', { name: 'No Ledger' });
const retPend = mk('retailer', '9700000004', { name: 'Waiting', status: 'pending', shopKey: G });
mk('stockist', '9700000005', { name: 'Big', shopKey: 'Beta Pipes|Big Distributor' });
const ele = mk('electrician', '9700000011', { name: 'Ramesh' });

const [g1, g2, g3, g4, g5, g6, v1, k1, b1, n1] = mkCodes(10);
ship([g1, g2, g3, g4, g5, g6], G); ship([v1], V); ship([k1], 'Kanishk|Sample Electricals'); ship([b1], 'Beta Pipes|Big Distributor');
check('A3: a unit billed to another shop is refused at the check', throwsS(() => S.checkUnit(d, row(ret.id), v1), 409, /billed by Avatar to another shop/));
check('A3: ...and at the sale, with nothing saved', throwsS(() => sell(ret, [v1], '9123400101'), 409, /another shop/) && !d.prepare('SELECT 1 FROM warranties WHERE code=?').get(v1));
const okSale = sell(ret, [g1], '9123400101', 'Anita Sharma');
check('A3: a unit billed to this shop sells as before', okSale.ok && !okSale.held && lastScan(g1) === 'sale' && pts(g1, 'retailer').now === 'pending', { okSale, p: pts(g1, 'retailer') });
const ck = S.checkUnit(d, row(ret.id), n1);
check('A3: a unit billed to nobody can be checked and says it will be reviewed', ck.ok && /checks this unit/.test(ck.review || ''), ck);
const nd = sell(ret, [n1], '9123400102');
const ndFlag = flagOf('not_dispatched', ret.id);
const ndHeld = d.prepare("SELECT COUNT(*) n FROM points WHERE code=? AND role='retailer' AND status='held' AND flag_id=?").get(n1, ndFlag?.id ?? -1).n;
check("A3: a unit billed to nobody sells, but the shop's points wait for an admin", nd.ok && nd.held && nd.units[0].review && ndFlag?.status === 'open' && ndFlag.day === today && ndHeld >= 1 && lastScan(n1) === 'held', { nd, ndFlag, ndHeld });
check('A3: the warranty still starts', !!d.prepare('SELECT 1 FROM warranties WHERE code=?').get(n1));
const ndRel = R.decideFlag(d, ndFlag.id, { status: 'cleared', by: 'test', now });
const ndP = pts(n1, 'retailer');
check("A3: Release puts the 'now' part back on its normal wait and 'later' back to waiting for the electrician", ndRel.moved >= 1 && ndP.now === 'pending' && (ndP.later === undefined || ndP.later === 'waiting'), ndP);
sell(ret, [k1], '9123400103');
check('A3: billed to the same ledger in the other firm: held', flagOf('other_firm', ret.id)?.status === 'open' && pts(k1, 'retailer').now === 'held');
sell(ret, [b1], '9123400104');
check('A3: billed to a distributor: held', flagOf('via_distributor', ret.id)?.status === 'open' && pts(b1, 'retailer').now === 'held');
sell(retNoKey, [g2], '9123400105');
check('A3: a shop with no Tally ledger yet: held', flagOf('shop_unmatched', retNoKey.id)?.status === 'open' && pts(g2, 'retailer').now === 'held');
// The per-customer daily limit (customerDailySales).
setSetting('customerDailySales', 3, d);
const lim1 = sell(ret, [g3, g4], '9123400199');
const limErr = (() => { try { sell(ret, [g5, g6], '9123400199'); return null; } catch (e) { return e; } })();
check('A3: one customer number gets at most N units a day', lim1.ok && limErr?.status === 400 && /at most 3 units a day/.test(limErr.message) && !d.prepare('SELECT 1 FROM warranties WHERE code=?').get(g5), limErr?.message);
check('A3: going over the limit is flagged for review', flagOf('customer_limit', ret.id)?.day === today);
check('A3: up to the limit still sells', sell(ret, [g5], '9123400199').ok);
setSetting('customerDailySales', 10, d);

{
  const vs = mkCodes(3); ship(vs, V);
  setSetting('retailerDailyCap', 2, d);
  vs.forEach((c, i) => sell(ret2, [c], `912340020${i}`));
  const capRow = d.prepare("SELECT status, reason, flag_id FROM points WHERE code=? AND role='retailer' AND part='now'").get(vs[2]);
  const capF = flagOf('cap', ret2.id);
  check("A8: a shop's sales count toward its daily limit", pts(vs[0], 'retailer').now === 'pending' && pts(vs[1], 'retailer').now === 'pending' && capRow?.status === 'held' && /over the 2 a day limit/.test(capRow.reason) && capF?.day === today && capRow.flag_id === capF.id, { capRow, capF });
  setSetting('retailerDailyCap', 200, d);
}

{
  const [vv] = mkCodes(1); ship([vv], V);
  sell(ret2, [vv], '9123400101', 'Anita Sharma');
  const mine = S.lookup(d, row(ret.id), { code: g1 });
  check("A2: the selling shop sees its own customer's name", mine.sale.customerName === 'Anita Sharma', mine.sale);
  check("A2: ...and not another shop's sales to that number", !mine.others.some((o) => o.code === vv) && mine.others.every((o) => o.retailerId === ret.id));
  const theirs = S.lookup(d, row(ret2.id), { code: g1 });
  check("A2: another shop sees the customer as first name + initial", theirs.sale.customerName === 'Anita S.' && theirs.others.length === 1 && theirs.others[0].code === vv, theirs);
  const byPhone = S.lookup(d, row(ret2.id), { phone: '9123400101' });
  check("A2: a phone search shows only this shop's sales", byPhone.items.length === 1 && byPhone.items[0].code === vv, byPhone.items.map((x) => x.code));
  check('A2: a shop not approved yet cannot look up', throwsS(() => S.lookup(d, row(retPend.id), { code: g1 }), 403));
  check('A2: Avatar sees every sale', S.lookup(d, { id: 0, role: 'admin', status: 'approved' }, { phone: '9123400101' }).items.length === 2);
}

check('A6: another shop cannot replace a unit it did not sell', throwsS(() => S.replace(d, row(ret2.id), { old: g1, neu: g6 }), 403, /Only the shop that sold/));
check('A6: the selling shop replaces it', S.replace(d, row(ret.id), { old: g1, neu: g6 }).ok);

{
  const [r1] = mkCodes(1); ship([r1], G); sell(ret, [r1], '9123400501');
  check('D52: a short reopen reason says how many letters were typed', throwsS(() => R.reopenCode(d, r1, { role: 'retailer', reason: 'bad', by: 'test' }), 400, /at least 5 letters \(you typed 3\)/));
  const ro = R.reopenCode(d, r1, { role: 'retailer', reason: 'wrong shop sold it', by: 'test' });
  check('D52: the reopen says the warranty was deleted', ro.warrantyDeleted === true && /deleted/.test(ro.note || '') && !d.prepare('SELECT 1 FROM warranties WHERE code=?').get(r1), ro);
}

{
  const [l1, l2, l3, l4] = mkCodes(4); ship([l1], G);
  const nl = escan(ele, l1, null);
  const nlRow = d.prepare("SELECT status, release_at, flag_id FROM points WHERE code=? AND role='electrician' AND part='now'").get(l1);
  check('A4: a scan with no location is held like an in-shop scan', nl.result === 'held' && /no location/.test(nl.why) && nlRow.status === 'held' && nlRow.release_at && nlRow.flag_id === flagOf('no_location', ele.id, l1)?.id, { nl, nlRow });
  const rough = escan(ele, l2, { ...far, acc: 500 });
  check('A4: a location worse than 150 m is held', rough.result === 'held' && /accurate to 500 m/.test(rough.why), rough);
  const good = escan(ele, l3, far);
  check('A4: a scan with a good location earns as before', good.result === 'earned' && pts(l3, 'electrician').now === 'pending', good);
  setSetting('gpsAccuracyM', 600, d);
  check('A4: the accuracy limit is a setting', escan(ele, l4, { ...far, acc: 500 }).result === 'earned');
  setSetting('gpsAccuracyM', 150, d);
  sell(ret, [l1], '9123400601');
  check('A4: when the shop records the sale, the held scan goes on as usual', pts(l1, 'electrician').now === 'pending', pts(l1, 'electrician'));
}

{
  const ele2 = mk('electrician', '9700000012', { name: 'Suresh' });
  const [s1, s2] = mkCodes(2); ship([s1, s2], G);
  escan(ele2, s1, far);
  const sp = sell(ret, [s1], ele2.phone);
  const spf = flagOf('same_person', ele2.id, s1);
  const rows = d.prepare('SELECT role, status, flag_id FROM points WHERE code=?').all(s1);
  check("A5: a shop selling to a registered electrician's number who scanned it: flagged, both sides held", sp.held && spf?.status === 'open' && rows.length >= 3 && rows.every((r) => r.status === 'held' && r.flag_id === spf.id) && lastScan(s1) === 'held', { sp, spf, rows });
  sell(ret, [s2], ele2.phone);
  const late = escan(ele2, s2, far);
  check('A5: ...and the other way round (sold first, then he scans)', late.result === 'held' && flagOf('same_person', ele2.id, s2)?.status === 'open', late);
  const rel = R.decideFlag(d, spf.id, { status: 'cleared', by: 'test', now });
  check('A5: Release on it frees exactly the points it held', rel.moved === rows.length && d.prepare("SELECT COUNT(*) n FROM points WHERE code=? AND status='pending'").get(s1).n === rows.length, rel);
  // Same PAN on a shop and an electrician.
  const ret3 = mk('retailer', '9700000006', { name: 'Khan', shopKey: 'Beta Pipes|Khan Electric', shopName: 'Khan Electric', pan: 'ABCDE1234F' });
  const ele3 = mk('electrician', '9700000013', { name: 'Imran' });
  const [p1] = mkCodes(1); ship([p1], 'Beta Pipes|Khan Electric');
  escan(ele3, p1, far); sell(ret3, [p1], '9123400301');
  check('A5: different PANs: nothing held', pts(p1, 'electrician').now === 'pending');
  d.prepare("UPDATE users SET pan='ABCDE1234F' WHERE id=?").run(ele3.id);
  const n = K.samePanCheck(d, ele3.id);
  const pf = flagOf('same_pan', ele3.id);
  check('A5: the same PAN on a shop and an electrician is flagged; their units are held, nothing blocked', n >= 2 && pf?.status === 'open' && d.prepare("SELECT COUNT(*) n FROM points WHERE code=? AND status='held' AND flag_id=?").get(p1, pf.id).n === n && row(ele3.id).status === 'approved', { n, pf });
  d.prepare("INSERT INTO kyc(user_id, pan, status) VALUES (?, 'ABCDE1234F', 'approved')").run(ret3.id);
  const kt = JSON.stringify(T.queryTable(d, 'kyc', {}));
  check('A12: the KYC table shows only the last 4 of the PAN', kt.includes('••••••234F') && !kt.includes('ABCDE1234F'));
  check('A12: ...and so does its CSV', !JSON.stringify(T.exportCsv(d, 'kyc', {})).includes('ABCDE1234F'));
  const rv = K.reveal(d, ret3.id, 'Boss', 'pan');
  const ra = d.prepare("SELECT detail FROM audit WHERE what='kyc.reveal' ORDER BY id DESC LIMIT 1").get();
  check('A12: the full PAN is behind Reveal, which is logged', rv.pan === 'ABCDE1234F' && /"field":"pan"/.test(ra?.detail || ''), ra);
}

{
  mk('retailer', '9700000007', { name: 'Pal', shopName: 'Pal Electricals', lat: 21.3670, lng: 79.4304 });
  const ele5 = mk('electrician', '9700000015', { name: 'Mohan' });
  setSetting('electricianDailyCap', 2, d);
  const [q1, q2, q3] = mkCodes(3);
  const inShop = escan(ele5, q1, { lat: 21.3670, lng: 79.4304, acc: 10 });
  escan(ele5, q2, far);
  const capped = escan(ele5, q3, far);
  const capF = flagOf('cap', ele5.id), inF = flagOf('inside_shop', ele5.id, q1);
  check('A7: an in-shop hold and a daily-limit hold on the same day', inShop.result === 'held' && capped.result === 'held' && capF?.day === today && !!inF, { inShop, capped, capF, inF });
  const rel = R.decideFlag(d, capF.id, { status: 'cleared', by: 'test', now });
  check("A7: Release on the daily limit moves only that day's over-limit points, never the in-shop hold", rel.moved === 1 && pts(q3, 'electrician').now === 'pending' && pts(q1, 'electrician').now === 'held', { rel, q1: pts(q1, 'electrician') });
  R.decideFlag(d, inF.id, { status: 'confirmed', by: 'test', now });
  check('A7: Stop on the in-shop flag voids only that code', pts(q1, 'electrician').now === 'void' && pts(q2, 'electrician').now === 'pending' && pts(q3, 'electrician').now === 'pending');
  setSetting('electricianDailyCap', 40, d);
}

{
  const eleP = mk('electrician', '9700000016', { name: 'Late', status: 'pending' });
  setSetting('electricianDailyCap', 2, d);
  const day1 = R.ymd(now - 2 * DAY), t1 = new Date(day1 + 'T10:00:00+05:30').getTime();
  mkCodes(3).forEach((c, i) => d.prepare("INSERT INTO scans(code, known, user_id, role, result, at, lat, lng, acc) VALUES (?,1,?,'electrician','needs_approval',?,?,?,20)").run(c, eleP.id, sqlNow(t1 + i * 60e3), far.lat, far.lng));
  const ap = R.approve(d, eleP.id, 'test', { now });
  const held = d.prepare("SELECT COUNT(*) n FROM points WHERE user_id=? AND status='held'").get(eleP.id).n;
  check('A9: three scans on one earlier day, limit 2: the third is held, on that day', ap.counted === 3 && held === 1 && flagOf('cap', eleP.id)?.day === day1, { ap, held, f: flagOf('cap', eleP.id) });
  setSetting('electricianDailyCap', 40, d);
}

const eleT = mk('electrician', '9700000017', { name: 'Tax', upi: 'tax@upi', pan: 'TAXPA1234X' });
const give = (n, code) => d.prepare("INSERT INTO points(user_id, code, role, part, amount, status) VALUES (?,?,'electrician','now',?,'available')").run(eleT.id, code, n);
give(19000, 'TDS-1'); const p1 = R.requestPayout(d, row(eleT.id), now);
give(1500, 'TDS-2'); const p2 = R.requestPayout(d, row(eleT.id), now);
give(1000, 'TDS-3'); const p3 = R.requestPayout(d, row(eleT.id), now);
check('A10: no TDS below ₹20,000 in the year', p1.tds === 0 && p1.tdsDue === 0, p1);
check('A10: TDS is capped at the payout; the shortfall is carried', p2.amount === 1500 && p2.tdsDue === 2050 && p2.tds === 1500 && p2.tdsLeft === 550, p2);
check("A10: the next payout takes its own 10% plus what was carried", p3.tdsDue === 100 && p3.tdsCarried === 550 && p3.tds === 650 && p3.tdsLeft === 0, p3);
const p3row = d.prepare('SELECT tds, tds_due, tds_carry FROM payouts WHERE id=?').get(p3.id);
check('A10: stored on the payout', p3row.tds === 650 && p3row.tds_due === 100 && p3row.tds_carry === 550, p3row);
check('A10: shown in the wallet', R.wallet(d, eleT.id, now).payouts.some((p) => p.id === p2.id && p.tds_due === 2050 && p.tds === 1500));

setSetting('kycForPayout', 1, d);
check('D42: KYC is checked again at approval', throwsS(() => R.decidePayout(d, p1.id, { status: 'approved', by: 'test' }), 409, /KYC/));
setSetting('kycForPayout', 0, d);
d.prepare("UPDATE users SET upi='other@upi' WHERE id=?").run(eleT.id);
check('D42: a payout whose UPI changed after the ask is refused', throwsS(() => R.decidePayout(d, p1.id, { status: 'approved', by: 'test' }), 409, /changed after they asked/));
d.prepare("UPDATE users SET upi='tax@upi' WHERE id=?").run(eleT.id);
R.decidePayout(d, p1.id, { status: 'approved', by: 'test' });
R.decidePayout(d, p1.id, { status: 'paid', utr: 'UTR55501', by: 'test', now });
R.decidePayout(d, p2.id, { status: 'approved', by: 'test' });
check('D42: the same UTR on two payouts is refused', throwsS(() => R.decidePayout(d, p2.id, { status: 'paid', utr: 'utr55501', by: 'test', now }), 409, /already on payout/));
R.decidePayout(d, p3.id, { status: 'on_hold', reason: 'name does not match the bank', by: 'test' });
check('D42: the Hold reason has its own column', d.prepare('SELECT hold_reason FROM payouts WHERE id=?').get(p3.id).hold_reason === 'name does not match the bank');

d.prepare("INSERT INTO kyc(user_id, upi, pref, status) VALUES (?, 'tax@upi', 'upi', 'approved')").run(eleT.id);
K.adminEdit(d, eleT.id, { upi: 'tax2@okaxis' }, 'Boss');
check('A11: a UPI change on an approved KYC goes back to review', K.rowOf(d, eleT.id).status === 'submitted', K.rowOf(d, eleT.id)?.status);

const bossId = d.prepare("SELECT id FROM users WHERE role='admin' AND phone='9811111111'").get().id;
const own2 = mk('admin', '9811111112', { name: 'Partner' });
d.prepare("UPDATE users SET admin_level='owner' WHERE id=?").run(own2.id);
const pRow = (id) => d.prepare('SELECT status, release_at FROM points WHERE id=?').get(id);
check('A13: above 1,00,000 is refused', throwsS(() => R.adjustPoints(d, eleT.id, { amount: 100001, reason: 'too big a bonus', by: 'Boss', byId: bossId }), 400, /at most 1,00,000/));
const small = R.adjustPoints(d, eleT.id, { amount: 4000, reason: 'small bonus', by: 'Boss', byId: bossId });
check('A13: up to 5,000 goes straight in', !small.pending && pRow(small.pointsId).status === 'available');
const big = R.adjustPoints(d, eleT.id, { amount: 6000, reason: 'big bonus', by: 'Boss', byId: bossId });
check('A13: above 5,000 waits for a second owner', big.pending && pRow(big.pointsId).status === 'pending' && pRow(big.pointsId).release_at === null);
check('A13: the owner who made it cannot approve it while there is another owner', throwsS(() => R.decideAdjustment(d, big.pointsId, { status: 'approved', by: 'Boss', byId: bossId }), 403));
check('A13: a second owner approves it', R.decideAdjustment(d, big.pointsId, { status: 'approved', by: 'Partner', byId: own2.id }).status === 'available' && pRow(big.pointsId).status === 'available');
d.prepare("UPDATE users SET admin_level='staff' WHERE id=?").run(own2.id);
const big2 = R.adjustPoints(d, eleT.id, { amount: 7000, reason: 'another big bonus', by: 'Boss', byId: bossId });
const sole = R.decideAdjustment(d, big2.pointsId, { status: 'rejected', by: 'Boss', byId: bossId });
check('A13: with one owner he may decide his own, and the log says so', sole.status === 'void' && /"soleOwner":true/.test(d.prepare("SELECT detail FROM audit WHERE what='points.adjust.reject' ORDER BY id DESC LIMIT 1").get()?.detail || ''));
const big3 = R.adjustPoints(d, eleT.id, { amount: 8000, reason: 'waits for approval', by: 'Boss', byId: bossId });

{
  const dup = (c) => d.prepare("INSERT INTO products(name, category, rlp, item_code) VALUES (?, 'WIRE', 100, ?)").run(`Dup ${c}`, c).lastInsertRowid;
  dup('RV-1'); dup('RV-1'); const x1 = dup('RV-2'), x2 = dup('RV-2');
  d.exec(`CREATE TRIGGER rv_no_delete BEFORE DELETE ON products WHEN old.id IN (${x1}, ${x2}) BEGIN SELECT RAISE(ABORT, 'test: this copy cannot go'); END`);
  console.log('  (the next "[db] duplicate" line is expected)');
  const dd = dedupeProducts(d, { who: 'test' });
  d.exec('DROP TRIGGER rv_no_delete');
  const nOf = (c) => d.prepare('SELECT COUNT(*) n FROM products WHERE item_code=?').get(c).n;
  check('E61: a duplicate group that fails is rolled back and logged; the others still merge', dd.skipped?.includes('rv-2') && nOf('RV-1') === 1 && nOf('RV-2') === 2, dd);
}

check('D56: a CSV cell starting with = + - @ gets a leading quote', T.csvCell('=HYPERLINK("x")') === `"'=HYPERLINK(""x"")"` && T.csvCell('+91 98') === `"'+91 98"` && T.csvCell('@x') === `"'@x"` && T.csvCell('Sample') === 'Sample' && T.csvCell(-5) === '-5');

// ---------- the routes ----------
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
function client() {
  let cookie = '';
  const call = async (p, body) => {
    const res = await fetch(base + p, { method: body !== undefined ? 'POST' : 'GET', redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, json: type.includes('json') ? await res.json() : null, text: type.includes('json') ? '' : await res.text() };
  };
  const login = async (phone, role) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json?.devOtp, role }); };
  return { call, login };
}
const boss = client();
await boss.login('9811111111');
check('A11: the first admin is an owner, and /api/me says so', (await boss.call('/api/me')).json?.user?.adminLevel === 'owner');
const add = await boss.call('/api/admin/people', { phone: '9822200009', name: 'Clerk', role: 'admin' });
const clerkRow = d.prepare("SELECT id, admin_level FROM users WHERE role='admin' AND phone='9822200009'").get();
check('A11: an owner adds an admin, who starts as staff', add.json?.ok && clerkRow?.admin_level === 'staff', add.json);
const clerk = client(); await clerk.login('9822200009');
check('A11: /api/me tells a staff admin', (await clerk.call('/api/me')).json?.user?.adminLevel === 'staff');
check('A11: staff cannot change Rules or the KYC gate', (await clerk.call('/api/admin/settings', { holdDays: 5 })).status === 403 && (await clerk.call('/api/admin/settings', { kycForPayout: 1 })).status === 403);
check('A11: staff cannot approve or pay a payout', (await clerk.call(`/api/admin/payouts/${p2.id}`, { status: 'paid', utr: 'UTR77777' })).status === 403);
check('A11: staff cannot adjust points or approve a big adjustment', (await clerk.call(`/api/admin/member/${eleT.id}/adjust`, { amount: 10, reason: 'tiny bonus' })).status === 403 && (await clerk.call(`/api/admin/adjustments/${big3.pointsId}`, { status: 'approved' })).status === 403);
check('A11: staff cannot add or change an admin', (await clerk.call('/api/admin/people', { phone: '9822200010', name: 'X', role: 'admin' })).status === 403 && (await clerk.call(`/api/admin/people/${bossId}/block`, {})).status === 403);
check('A11: staff still see the payout list', (await clerk.call('/api/admin/payouts')).status === 200);
const lvl = await boss.call(`/api/admin/people/${clerkRow.id}/level`, { level: 'owner' });
check('A11: an owner makes another admin an owner', lvl.json?.adminLevel === 'owner' && (await clerk.call('/api/me')).json?.user?.adminLevel === 'owner');
await boss.call(`/api/admin/people/${clerkRow.id}/level`, { level: 'staff' });
const adjList = await boss.call('/api/admin/adjustments');
check('A13: the big adjustment waits in the list for approval', adjList.json?.rows?.some((r) => r.id === big3.pointsId && r.amount === 8000));

const bad = await boss.call('/api/admin/settings', { holdDays: 999 });
check('D45: a setting out of its range is refused, with the range', bad.status === 400 && /holdDays: 0 to 90/.test(bad.json?.error || ''), bad.json);
check('D45: a bad value saves nothing', (await boss.call('/api/admin/settings', { gpsAccuracyM: 300, look: 9 })).status === 400 && d.prepare("SELECT 1 FROM settings WHERE key='gpsAccuracyM' AND value='300'").get() === undefined);
const goodSet = await boss.call('/api/admin/settings', { gpsAccuracyM: 200, holdDays: 7 });
const au = d.prepare("SELECT detail FROM audit WHERE what='settings' ORDER BY id DESC LIMIT 1").get();
check('D45: the audit keeps the old and the new value', goodSet.json?.changed?.includes('gpsAccuracyM') && !goodSet.json.changed.includes('holdDays') && /"key":"gpsAccuracyM","from":150,"to":200/.test(au?.detail || ''), { goodSet: goodSet.json?.changed, au });
await boss.call('/api/admin/settings', { gpsAccuracyM: 150 });

const pg = await boss.call('/api/admin/payouts?limit=1&page=2');
check('D42: the payout list comes in pages', pg.json?.rows?.length === 1 && pg.json.page === 2 && pg.json.limit === 1 && pg.json.total >= 3 && pg.json.pages === pg.json.total, { ...pg.json, rows: pg.json?.rows?.length });

{
  const ub = mk('retailer', '9877700001', { name: 'Sharma', status: 'blocked' });
  d.prepare('UPDATE users SET approved_at=? WHERE id=?').run(sqlNow(now - 9 * DAY), ub.id);
  const r = await boss.call(`/api/admin/people/${ub.id}/unblock`, {});
  check('D51: Unblock approves the same way (the Tally shop with the same mobile is matched)', r.json?.ok && row(ub.id).status === 'approved' && row(ub.id).shop_key === 'Beta Pipes|Sharma Lights', r.json);
  const pm = mk('retailer', '9877700002', { name: 'Khan Two', status: 'pending' });
  const e = await boss.call(`/api/admin/member/${pm.id}/edit`, { changes: { status: 'approved' }, reason: 'checked the shop' });
  check('D41: approving on the Member page matches the Tally shop too', e.json?.ok && row(pm.id).status === 'approved' && row(pm.id).shop_key === 'Beta Pipes|Khan Electric', e.json);
}

mk('electrician', '9700000099', { name: '=2+5' });
const slp = await boss.call('/api/admin/sleeping.csv');
check('D56: sleeping.csv defuses a name that starts with =', slp.status === 200 && slp.text.includes(`"'=2+5"`) && !/(^|,)=2\+5/m.test(slp.text));

d.prepare("UPDATE users SET upi='sample@upi', pan='GUPTA1234G', referral_code='GUPTA1' WHERE id=?").run(ret.id);
d.prepare("INSERT INTO users(role, phone, name, status, parent_id, approved_at) VALUES ('staff','9833300009','Sonu','approved',?,?)").run(ret.id, sqlNow());
const sonu = client(); await sonu.login('9833300009');
const sm = (await sonu.call('/api/me')).json?.user;
check("D57: staff act for the shop but /api/me has none of the owner's details", sm?.staff?.name === 'Sonu' && sm.id === ret.id && sm.phone === '9833300009' && sm.upi === '' && sm.hasPan === false && sm.referralCode === null && !JSON.stringify(sm).includes('sample@upi') && !JSON.stringify(sm).includes('9700000001'), sm);

{
  const guest = client(); const st = [];
  for (let i = 0; i < 61; i++) st.push((await guest.call('/api/scan', { code: g3 })).status);
  check('E63: a guest gets 60 scans a minute, then has to wait', st.slice(0, 60).every((s) => s === 200) && st[60] === 429, st.slice(55));
  check('E63: a signed-in member is not held by it', (await boss.call('/api/scan', { code: g3 })).status === 200);
}

{
  const eX = mk('electrician', '9700000018'), eY = mk('electrician', '9700000019');
  const T0 = now + 400 * DAY;
  R.releaseDue(d, T0);
  for (const [u, c] of [[eX, 'E59-X'], [eY, 'E59-Y']]) d.prepare("INSERT INTO points(user_id, code, role, part, amount, status, release_at) VALUES (?,?,'electrician','now',5,'pending',?)").run(u.id, c, sqlNow(T0 - 1000));
  const st = (c) => d.prepare('SELECT status FROM points WHERE code=?').get(c).status;
  R.releaseDue(d, T0 + 1000, { userId: eX.id });
  check("E59: opening one member releases that member's due points", st('E59-X') === 'available' && st('E59-Y') === 'pending');
  R.releaseDue(d, T0 + 61e3, { userId: eX.id });
  check('E59: everyone else is released by a full pass at most once a minute', st('E59-Y') === 'available');
  check('A13: a big adjustment waiting for approval never releases by itself', pRow(big3.pointsId).status === 'pending');
}

server.close();
close();
rmSync(dir, { recursive: true, force: true });
console.log(`review 23 Nov: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
