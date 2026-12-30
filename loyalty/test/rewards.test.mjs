// Gifts, badges, the leaderboard and the points calculator (lib/rewards.mjs),
// on a throwaway database.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-rewards-'));
process.env.SCAN_DATA = dir;
const { open, close, setSetting } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs');
const G = await import('../lib/rewards.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const d = open(path.join(dir, 't.db'));
setSetting('kycForPayout', 0, d); // KYC gate is tested in kyc.test.mjs
const oldRules = (db) => { for (const [k, v] of [['retailerPctOfRlp', 0.5], ['electricianPctOfRlp', 1.25], ['electricianNowPct', 70]]) db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)); };
oldRules(d);

const DAY = 86400000;
const now = Date.UTC(2026, 10, 21, 6, 0, 0);

const user = (role, phone, name, status = 'approved') => {
  const id = d.prepare('INSERT INTO users(role, phone, name, status, town) VALUES (?,?,?,?,?)').run(role, phone, name, status, 'Indore').lastInsertRowid;
  return d.prepare('SELECT * FROM users WHERE id=?').get(id);
};
const pts = (u, code, amount, status = 'available', part = 'now', at = now) =>
  d.prepare('INSERT INTO points(user_id, code, role, part, amount, status, created_at) VALUES (?,?,?,?,?,?,?)').run(u.id, code, u.role, part, amount, status, new Date(at).toISOString().replace('T', ' ').slice(0, 19));
const sum = (u, status) => d.prepare('SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND status=?').get(u.id, status).n;
const ele = user('electrician', '9876543210', 'Ramesh Kumar');
const ret = user('retailer', '9000000001', 'Sample');
const pend = user('electrician', '9000000009', 'New', 'pending');
const cust = user('customer', '9000000005', 'Asha');

// ---------- gift catalogue ----------
check('a gift needs a name', throws(() => G.saveGift(d, { name: '', points: 100, stock: 1 }), /name/));
check('gift points must be a whole number above 0', throws(() => G.saveGift(d, { name: 'Torch', points: 0, stock: 1 }), /Points/));
check('a gift needs no stock (stock is ignored)', (() => { const id = G.saveGift(d, { name: 'No-stock gift', points: 10, stock: -1, active: false }).id; d.prepare('DELETE FROM gifts WHERE id=?').run(id); return id > 0; })());
check('a photo from another site is refused', throws(() => G.saveGift(d, { name: 'Torch', points: 10, stock: 1, photo: 'https://evil.example/x.jpg' }), /uploaded/));
check('a protocol-relative photo is refused', throws(() => G.saveGift(d, { name: 'Torch', points: 10, stock: 1, photo: '//evil.example/x.jpg' }), /uploaded/));
const kettle = G.saveGift(d, { name: 'Electric kettle', points: 500, stock: 1, photo: '/photos/kettle.jpg' }).id;
const torch = G.saveGift(d, { name: 'LED torch', points: 120, stock: 5 }).id;
const off = G.saveGift(d, { name: 'Old gift', points: 50, stock: 5, active: false }).id;
check('members see only active gifts', G.listGifts(d).map((g) => g.id).join() === [torch, kettle].join());
check('admin sees all gifts', G.listGifts(d, { all: true }).length === 3);
G.saveGift(d, { id: torch, points: 150 });
check('editing one field keeps the rest', (() => { const g = G.listGifts(d).find((x) => x.id === torch); return g.points === 150 && g.name === 'LED torch' && g.active; })());

const ship = { shipName: 'Ramesh', shipPhone: '98765 43210', address: '12 Civil Lines, near the temple, Indore', pin: '440001', now };
pts(ele, 'A1', 300); pts(ele, 'A2', 250); pts(ele, 'A3', 100, 'pending');
check('a customer cannot ask for a gift', throws(() => G.requestGift(d, cust, { giftId: torch, ...ship }), /retailers and electricians/));
check('a pending member cannot ask for a gift', throws(() => G.requestGift(d, pend, { giftId: torch, ...ship }), /approval/));
check('an inactive gift cannot be asked for', throws(() => G.requestGift(d, ele, { giftId: off, ...ship }), /not in the catalogue/));
check('the address is needed', throws(() => G.requestGift(d, ele, { giftId: torch, ...ship, address: 'x' }), /address/));
check('a 6-digit pin code is needed', throws(() => G.requestGift(d, ele, { giftId: torch, ...ship, pin: '12' }), /pin/));
check('a mobile number is needed', throws(() => G.requestGift(d, ele, { giftId: torch, ...ship, shipPhone: '12345' }), /mobile/));
G.requestGift(d, ele, { giftId: kettle, ...ship });
const k = G.myGifts(d, ele.id)[0];
check('gift asked: cost comes from the catalogue', k?.gift === 'Electric kettle' && k.points === 500 && k.status === 'requested' && /^GF-\d{5}$/.test(k.reference), k);
check('points are held at request time', sum(ele, 'available') === 50 && sum(ele, 'gift') === 550 && sum(ele, 'pending') === 100);
check('the change comes back as one ready row', d.prepare("SELECT amount FROM points WHERE user_id=? AND part='change'").get(ele.id)?.amount === 50);
check('points on hold do not count for a gift', throws(() => G.requestGift(d, ele, { giftId: torch, ...ship }), /needs 150 points. You have 50 ready/));
pts(ele, 'A4', 600);
const k2 = G.requestGift(d, ele, { giftId: kettle, ...ship });
check('no stock limit: the same gift can be asked again', k2.ok && sum(ele, 'available') === 150);
G.decideGift(d, k2.id, { status: 'rejected', note: 'Asked twice', now });
check('…and rejecting it brings the points back', sum(ele, 'available') === 650);
check('the wallet shows only the ready points left', R.wallet(d, ele.id, now).available === 650);

// admin: approve, dispatch
check('a requested gift cannot jump to dispatched', throws(() => G.decideGift(d, k.id, { status: 'dispatched', courier: 'DTDC', tracking: 'D123456' }), /can't be marked/));
G.decideGift(d, k.id, { status: 'approved', by: 'owner', now });
check('dispatch needs the courier', throws(() => G.decideGift(d, k.id, { status: 'dispatched', courier: '', tracking: 'D123456' }), /courier/));
check('dispatch needs a tracking number', throws(() => G.decideGift(d, k.id, { status: 'dispatched', courier: 'DTDC', tracking: 'x' }), /tracking/));
G.decideGift(d, k.id, { status: 'dispatched', courier: 'DTDC', tracking: 'D 1234 5678', by: 'owner', now });
const kd = G.myGifts(d, ele.id).find((o) => o.id === k.id);
check('dispatched: member sees courier and tracking', kd.status === 'dispatched' && kd.courier === 'DTDC' && kd.tracking === 'D12345678' && kd.dispatchedAt, kd);
check('a dispatched gift cannot be rejected', throws(() => G.decideGift(d, k.id, { status: 'rejected', note: 'no' }), /can't be marked/));

// reject = refund
const t1 = G.requestGift(d, ele, { giftId: torch, ...ship });
check('second gift held', sum(ele, 'available') === 500 && t1.left === 500);
check('reject needs a reason', throws(() => G.decideGift(d, t1.id, { status: 'rejected', note: '' }), /why/));
const rj = G.decideGift(d, t1.id, { status: 'rejected', note: 'Torch model discontinued', by: 'owner', now });
check('reject refunds the points', rj.refunded === 150 && sum(ele, 'available') === 650);
check('a rejected gift cannot be rejected twice', throws(() => G.decideGift(d, t1.id, { status: 'rejected', note: 'again' }), /can't be marked/));
check('the member sees why', G.myGifts(d, ele.id).find((o) => o.id === t1.id)?.note === 'Torch model discontinued');
const t2 = G.requestGift(d, ele, { giftId: torch, ...ship });
G.decideGift(d, t2.id, { status: 'approved', now });
G.decideGift(d, t2.id, { status: 'rejected', note: 'Address not reachable', now });
check('an approved gift can still be rejected with a refund', sum(ele, 'available') === 650);
G.requestGift(d, ele, { giftId: torch, ...ship }); G.requestGift(d, ele, { giftId: torch, ...ship }); G.requestGift(d, ele, { giftId: torch, ...ship });
check('at most 3 gifts on the way', throws(() => G.requestGift(d, ele, { giftId: torch, ...ship }), /3 gifts/));
check('cash-out after gifts takes only what is left', (() => { d.prepare("UPDATE users SET upi='r@okaxis' WHERE id=?").run(ele.id); const p = R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(ele.id), now); return p.amount === 200 && sum(ele, 'available') === 0; })());
check('the gift rows never join a cash-out', d.prepare("SELECT COUNT(*) n FROM points WHERE user_id=? AND status='gift' AND payout_id IS NOT NULL").get(ele.id).n === 0);
check('wallet history names the change and refund rows', R.wallet(d, ele.id, now).history.some((h) => h.part === 'refund' && h.product === 'Gift: points back'));

let unit = 0;
const scan = (u, at, result = 'earned') => { const c = `BDG${++unit}`; const t = new Date(at).toISOString().replace('T', ' ').slice(0, 19);
  d.prepare('INSERT INTO scans(code, known, user_id, role, result, at) VALUES (?,?,?,?,?,?)').run(c, 1, u.id, u.role, result, t);
  if (['earned', 'held'].includes(result)) d.prepare("INSERT INTO points(user_id, code, role, part, amount, status, created_at) VALUES (?,?,?,'now',5,?,?)").run(u.id, c, u.role, result === 'held' ? 'held' : 'paid', t); };
const b0 = G.badges(d, ret);
check('no scans, no badges', b0.every((b) => !b.got) && b0.find((b) => b.id === 'first').have === 0);
scan(ret, now - 70 * DAY); scan(ret, now - 70 * DAY, 'already'); scan(ret, now - 70 * DAY, 'needs_approval');
check('first scan badge from a real earning scan only', (() => { const b = G.badges(d, ret); return b.find((x) => x.id === 'first').got && b.find((x) => x.id === 'scans10').have === 1; })());
for (let i = 0; i < 9; i++) scan(ret, now - 35 * DAY, i % 2 ? 'held' : 'earned');
const b1 = G.badges(d, ret);
check('10 scans badge (held scans count too)', b1.find((x) => x.id === 'scans10').got && b1.find((x) => x.id === 'scans10').on && !b1.find((x) => x.id === 'scans50').got);
check('progress is capped at the target', b1.find((x) => x.id === 'scans10').have === 10 && b1.find((x) => x.id === 'scans50').have === 10);
check('2 months active is not 3', !b1.find((x) => x.id === 'months3').got && b1.find((x) => x.id === 'months3').have === 2);
scan(ret, now);
check('3 months active', G.badges(d, ret).find((x) => x.id === 'months3').got);
check('retailers get a "units fitted" badge, electricians "verified installs"', G.badges(d, ret).some((x) => x.id === 'sold10') && G.badges(d, ele).some((x) => x.id === 'installs10'));

// ---------- leaderboard ----------
const lb0 = G.leaderboard(d, ele, now);
check('leaderboard: points earned this month only, no gift change or refunds', lb0.rows.length === 1 && lb0.rows[0].points === 1250 && lb0.rows[0].you, lb0.rows);
check('phone is masked', lb0.rows[0].phone === '98•••••210' && !JSON.stringify(lb0).includes('9876543210'));
check('name is shortened', lb0.rows[0].name === 'Ramesh K.');
const others = [];
for (let i = 0; i < 32; i++) { const u = user('electrician', `91000000${String(i).padStart(2, '0')}`, `E${i}`); others.push(u); pts(u, `L${i}`, 2000 + i, 'pending'); }
pts(others[0], 'OLD', 99999, 'paid', 'now', now - 40 * DAY);
pts(others[1], `OPENING-${others[1].id}`, 99999, 'available');
pts(others[2], 'VOID', 99999, 'void');
const lb = G.leaderboard(d, ele, now);
check('top 30 only', lb.rows.length === 30 && lb.rows[0].rank === 1 && lb.rows[29].rank === 30);
check('sorted by points, highest first', lb.rows[0].points === 2031 && lb.rows.every((r, i) => !i || lb.rows[i - 1].points >= r.points));
check('last month, opening balances and stopped points do not count', !lb.rows.some((r) => r.points > 50000));
check('you see your own place when outside the top 30', lb.you.rank === null && lb.you.points === 1250 && !lb.rows.some((r) => r.you));
check('role-specific: no retailers in the electricians\' list', !lb.rows.some((r) => r.name === 'Sample'));
pts(ret, 'R1', 40, 'pending');
check('retailers see the retailers\' list', G.leaderboard(d, ret, now).rows.map((r) => r.name).join() === 'Sample');
pts(user('electrician', '9200000000', 'Blocked Guy', 'blocked'), 'B1', 5000, 'pending');
check('blocked members are not listed', !G.leaderboard(d, ele, now).rows.some((r) => r.name.startsWith('Blocked')));
check('customers have no leaderboard', throws(() => G.leaderboard(d, cust, now), /retailers and electricians/));
check('next month starts from zero', G.leaderboard(d, ele, now + 15 * DAY).rows.length === 0);
check('the month turns at midnight India time', G.monthStart(Date.UTC(2026, 10, 30, 19, 0)) === '2026-11-30 18:30:00');

// ---------- calculator ----------
const p1 = d.prepare("INSERT INTO products(name, category, rlp) VALUES ('9W LED Bulb', 'LED', 400)").run().lastInsertRowid; // retailer 2, electrician 5
const p2 = d.prepare("INSERT INTO products(name, category, rlp, electrician_pts) VALUES ('Fan', 'Fans', 2000, 40)").run().lastInsertRowid;
const p0 = d.prepare("INSERT INTO products(name, category) VALUES ('No price', 'X')").run().lastInsertRowid;
const cp = G.calcProducts(d, 'electrician');
check('calculator lists products with points only', cp.some((p) => p.id === p1 && p.rate === 5) && !cp.some((p) => p.id === p0));
const c = G.calculate(d, 'electrician', [{ productId: p1, qty: 10, rate: 999 }, { productId: p2, qty: 2, points: 1e6 }]);
check('calculator uses the server rates, not the phone\'s', c.total === 10 * 5 + 2 * 40 && c.lines[0].rate === 5, c);
check('calculator splits now and later (70%)', c.now === 10 * 4 + 2 * 28 && c.later === c.total - c.now && c.nowPct === 70, c);
check('retailer rates differ', G.calculate(d, 'retailer', [{ productId: p1, qty: 10 }]).total === 20);
check('a bad quantity is refused', throws(() => G.calculate(d, 'electrician', [{ productId: p1, qty: 0 }]), /Quantity/));
check('an unknown product is refused', throws(() => G.calculate(d, 'electrician', [{ productId: 999, qty: 1 }]), /not in the list/));
check('an empty list is refused', throws(() => G.calculate(d, 'electrician', []), /Pick/));
check('customers have no calculator', throws(() => G.calculate(d, 'customer', [{ productId: p1, qty: 1 }]), /retailers and electricians/));
setSetting('claimMode', 1, d);
check('claim mode: an approved claim pays it all at once', (() => { const r = G.calculate(d, 'electrician', [{ productId: p1, qty: 10 }]); return r.now === 50 && r.later === 0 && r.claimMode === 1; })());
setSetting('claimMode', 0, d);

close();
rmSync(dir, { recursive: true, force: true });
console.log(`rewards: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
