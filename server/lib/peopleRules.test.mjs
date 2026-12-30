/** Rules for visits, tasks, points, gifts, electrician meets, attendance and logins. Run: node server/lib/peopleRules.test.mjs */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-people-rules-'));
await import('./metaDb.mjs');
const Iam = await import('./iamStore.mjs');
const Tasks = await import('./taskEngine.mjs');
const Points = await import('./pointsLedger.mjs');
const Gifts = await import('./giftStore.mjs');
const Field = await import('./fieldForce.mjs');
const Retailers = await import('./retailerStore.mjs');
const Meet = await import('./meet/store.mjs');
const { siteKey, dashboard } = await import('./meet/engine.mjs');
const Att = await import('./attendance/store.mjs');
const { summariseMonth } = await import('./attendance/engine.mjs');
const { taskStatusRefusal } = await import('./securityRules.mjs');
const { endVisitRefusal } = await import('./visitScope.mjs');

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; } else { fails.push(name); console.log('FAIL', name, detail === undefined ? '' : `-> ${JSON.stringify(detail)}`); } };
const refused = (fn, words) => { try { fn(); return false; } catch (e) { return !words || words.test(e.message); } };

const FIRM = 'Alpha Electricals';
const mk = (name, username, role = 'Salesman') => Iam.createUser({ name, username, password: 'Test-pass-1234', role, firmAccess: [FIRM] });
const ravi = mk('Ravi', 'ravi.test').id, jay = mk('Jay', 'jay.test').id, sam = mk('Sam', 'sam.test', 'Senior Salesman').id;

// Logins
check('a blank name is refused', mk('   ', 'blank1').ok === false);
check('a username that differs only by capitals is refused', mk('Other', 'RAVI.test').ok === false);
check('a username that differs only by a space is refused', mk('Other', 'ravi.test ').ok === false);
check('a wrong mobile is refused', Iam.createUser({ name: 'X', username: 'x1', password: 'Test-pass-1234', role: 'Salesman', mobile: '12ab' }).ok === false);
check('a username change is refused, not ignored', Iam.updateUser(ravi, { username: 'ravi2' }).ok === false);

// Visits
const at = (lat, lng, more = {}) => ({ firm: FIRM, retailerLedgerName: 'Metro Electricals', userId: ravi, userName: 'Ravi', lat, lng, accuracy: 10, ...more });
check('an impossible location is refused', Field.startVisit(at(999, -5000)).ok === false);
check('a shop cannot be saved at an impossible location', Retailers.upsertProfile(FIRM, 'Metro Electricals', { gps_latitude: 999, gps_longitude: 75 }).ok === false);
Retailers.upsertProfile(FIRM, 'Metro Electricals', { gps_latitude: 26.45, gps_longitude: 74.64, gps_source: 'admin_verified' });
const far = Field.startVisit(at(28.6, 77.2));
check('a visit far from the shop keeps its distance', far.ok && far.farFromShop === true && far.distanceFromRetailerM > 100000, far);
check('and the shop stays where it was', Retailers.getProfile(FIRM, 'Metro Electricals').gps_latitude === 26.45);
check('a second visit while one runs is refused', Field.startVisit(at(26.45, 74.64, { retailerLedgerName: 'Second Shop' })).status === 409);
const ended = Field.endVisit(far.id, { orderCreated: true });
check('the far visit is flagged for the office', /Location Mismatch/.test(ended.visit.review_flag || ''), ended.visit.review_flag);
check('only his own visit can be ended by a salesman', endVisitRefusal({ id: jay, role: 'Salesman' }, { user_id: ravi })?.status === 403);
for (const [k, v] of [['work_start', 'banana'], ['max_distance_m', -5], ['min_visit_minutes', 'abc']]) check(`the setting ${k} = ${v} is refused`, Field.saveSettings({ [k]: v }).ok === false);

// Tasks and points
const task = (more = {}) => Tasks.createTask({ title: 'Show the new fan', taskType: 'Promote new launch', firm: FIRM, assignedToUserId: jay, dueDate: '2027-01-15', points: 25, createdBy: 'Office', ...more });
const good = task();
check('a normal task is saved', good.ok !== false && !!good.id, good);
check('a due date in words is refused', task({ dueDate: 'garbage' }).ok === false);
check('a day that does not exist is refused', task({ dueDate: '2027-02-31' }).ok === false);
check('an unknown task type is refused', task({ taskType: 'Nonsense' }).ok === false);
check('a person who does not exist is refused', task({ assignedToUserId: 4242 }).ok === false);
const id = good.task?.id ?? good.id;
Tasks.markManualStatus(id, { status: 'Completed', userId: jay, role: 'Salesman', author: 'Jay' });
check('his points wait for a check', Points.getBalance(jay) === 0);
Tasks.reviewTask(id, { decision: 'accept', author: 'Office', role: 'Admin' });
check('accepted: the points are his', Points.getBalance(jay) === 25);
check('he cannot reopen a checked task himself', Tasks.markManualStatus(id, { status: 'Failed', userId: jay, role: 'Salesman' }).ok === false);
Tasks.markManualStatus(id, { status: 'Failed', role: 'Admin', author: 'Office' });
check('not done after all: the points go back', Points.getBalance(jay) === 0, Points.getBalance(jay));
Tasks.markManualStatus(id, { status: 'Completed', role: 'Admin', author: 'Office' });
check('done again: the points come once', Points.getBalance(jay) === 25, Points.getBalance(jay));
Tasks.deleteTask(id, 'Office');
check('deleted: the points go back', Points.getBalance(jay) === 0, Points.getBalance(jay));
const own = task({ assignedToUserId: sam, points: 5000 });
Tasks.markManualStatus(own.task?.id ?? own.id, { status: 'Completed', userId: sam, role: 'Senior Salesman', byOffice: true });
check('a senior\'s own task waits for someone else', Points.getBalance(sam) === 0, Points.getBalance(sam));
check('and he cannot check it himself', Tasks.reviewTask(own.task?.id ?? own.id, { decision: 'accept', userId: sam, role: 'Senior Salesman' }).ok === false);
const other = Tasks.getTask(task({ assignedToUserId: ravi }).task?.id ?? 0) || { assigned_to_user_id: ravi };
check('a senior cannot change another team\'s task', taskStatusRefusal({ user: { id: sam, role: 'Senior Salesman' }, task: other, canCreateTasks: true, team: [sam, jay] })?.status === 403);

const { resolveWarehouses } = await import('./warehouseRuntime.mjs');
let books = []; try { books = resolveWarehouses(FIRM); } catch { /* this run has no books */ }
const realShop = books.length ? [...books[0].ledgers.keys()][0] : 'Metro Electricals';
check('a payment task without a shop is refused', task({ taskType: 'Collect payment' }).ok === false && !!task({ taskType: 'Collect payment', targetRetailerLedgerName: realShop }).id);
check('a payment task for a shop that is not in the books is refused', !books.length || task({ taskType: 'Collect payment', targetRetailerLedgerName: 'No Such Shop' }).ok === false);
check('a visit to a shop with a saved card is allowed before it is in the books', !!task({ taskType: 'Visit retailer', targetRetailerLedgerName: 'Metro Electricals' }).id, task({ taskType: 'Visit retailer', targetRetailerLedgerName: 'Metro Electricals' }));
check('a task without a company is refused', task({ firm: '', assignedToUserId: null }).ok === false);

// Targets
const { targetNameProblem } = await import('./salesTargets.mjs');
for (const firm of ['', undefined, '__combined__']) check(`a target for the company "${firm}" is refused`, !!targetNameProblem({ firm, scopeType: 'salesman', scopeValue: 'Ravi' }));

// A senior who becomes something else
const { listSeniorMappings, db: iamDb } = await import('./iamDirectory.mjs');
Iam.updateUser(jay, { seniorSalesmanId: sam });
const step = Iam.updateUser(sam, { role: 'Accountant' });
check('his salesmen are named, and both links are gone', step.orphanedJuniors.includes(jay) && Iam.listUsers().find((u) => u.id === jay).seniorSalesmanId == null && !listSeniorMappings().length, step);
Iam.updateUser(sam, { role: 'Senior Salesman' });
check('making him senior again does not bring them back', !listSeniorMappings().length && Iam.listUsers().find((u) => u.id === jay).seniorSalesmanId == null);
void iamDb;

// Points by hand, gifts, leaderboard
check('points for a login that does not exist are refused', Points.adjustPoints({ userId: 99999, points: 10, reason: 'x', firm: FIRM, sourceId: 'a1' }).ok === false);
check('a very large adjustment is refused', Points.adjustPoints({ userId: ravi, points: 1e15, reason: 'x', firm: FIRM, sourceId: 'a2' }).ok === false);
const add = Points.adjustPoints({ userId: ravi, points: 100, reason: 'Good work', firm: FIRM, sourceId: 'a3', author: 'Office' });
const wrong = Points.adjustPoints({ userId: ravi, points: 9000, reason: 'Mistake', firm: FIRM, sourceId: 'a4', author: 'Office' });
Points.undoEntry(wrong.entry.id, { reason: 'Mistake', author: 'Office' });
check('undone points do not count as earned', add.ok && Points.getBalance(ravi) === 100, Points.getBalance(ravi));
const board = Points.getLeaderboard({ firm: FIRM });
const mine = (board.rows || board).find((r) => Number(r.userId ?? r.user_id) === Number(ravi));
check('the leaderboard shows 100 earned', mine && Number(mine.pointsEarned ?? mine.earned) === 100, mine);
for (const cost of [-500, 0, 1.5, 'abc']) check(`a gift for ${cost} points is refused`, Gifts.createGift({ firm: FIRM, name: 'Mixer', pointsCost: cost, rewardType: 'single_product', items: ['Mixer'] }).ok === false);
const gift = Gifts.createGift({ firm: FIRM, name: 'Kettle', pointsCost: 80, rewardType: 'single_product', items: ['Kettle'] }).gift;
check('a gift cannot be edited to minus points', Gifts.updateGift(gift.id, { pointsCost: -500 }).ok === false);
const ask = Gifts.requestRedemption({ giftId: gift.id, userId: ravi, firm: FIRM });
const cut = (Points.listLedger({ userId: ravi }).rows || Points.listLedger({ userId: ravi })).find((e) => e.source_type === 'gift_redemption');
check('the gift takes 80 points', ask.ok && Points.getBalance(ravi) === 20);
check('the points of a gift are not undone on their own', Points.undoEntry(cut.id, {}).ok === false && Points.getBalance(ravi) === 20);

// Electrician meets
const TODAY = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
check('Hindi site names stay different', new Set(['शर्मा जी का घर', 'गुप्ता निवास', 'वर्मा भवन'].map((n) => siteKey({ siteName: n, town: 'Agra' }))).size === 3);
check('an unknown state is refused', refused(() => Meet.saveStaff({ name: 'Mohan', kind: 'meet', grp: 'switches', region: 'ZZ' })));
const staff = Meet.saveStaff({ name: 'Mohan Meet', kind: 'meet', region: 'MP', grp: 'switches' });
check('any Indian state is kept as picked', staff.region === 'MP', staff);
check('a meet on 31 February is refused', refused(() => Meet.savePlan({ staffId: staff.id, city: 'Agra', meetDate: '2027-02-31', visitDays: 1 })));
const p1 = Meet.savePlan({ staffId: staff.id, city: 'Agra', meetDate: '2027-01-20', visitDays: 1 });
Meet.setPlanStatus(p1.id, 'cancelled');
check('a cancelled meet takes no electricians', refused(() => Meet.registerElectrician({ phone: '9000000001', name: 'Test One', planId: p1.id, sites: [{ siteName: 'House', groups: [] }] }, { staffId: staff.id }), /cancelled/));
const p2 = Meet.savePlan({ staffId: staff.id, city: 'Mathura', meetDate: '2027-01-20', visitDays: 1 });
check('restoring the cancelled meet cannot double-book him', refused(() => Meet.setPlanStatus(p1.id, 'planned'), /Mathura/));
const reg = Meet.registerElectrician({ phone: '9000000002', name: 'Test Two', planId: p2.id, sites: ['शर्मा जी का घर', 'गुप्ता निवास', 'वर्मा भवन'].map((siteName) => ({ siteName, stage: 'wiring', groups: ['switches'] })) }, { staffId: staff.id });
check('all three Hindi sites are saved', reg.added === 3 && reg.skipped === 0, reg);
const site = reg.sites[0];
const group = (await import('./meet/engine.mjs')).GROUPS;
const g = Array.isArray(group) ? (group[0].key || group[0]) : Object.keys(group)[0];
check('a bad follow-up date saves no sale', refused(() => Meet.saleWithCall(site.id, { outcome: 'converted', groups: [g], followUp: 'someday' }, { today: TODAY })) && Meet.salesOf(site.id).length === 0);
check('a sale before the site existed is refused', refused(() => Meet.addSale(site.id, { groups: [g], saleDate: '2020-01-01' }, { today: TODAY })));
const sale = Meet.saleWithCall(site.id, { outcome: 'converted', groups: [g] }, { today: TODAY });
check('a good call saves the sale', Meet.salesOf(site.id).length === 1);
check('a meet with a sale cannot be cancelled', refused(() => Meet.setPlanStatus(p2.id, 'cancelled'), /1 sale/) && refused(() => Meet.savePlan({ id: p2.id, staffId: staff.id, city: 'Mathura', meetDate: '2027-01-20', visitDays: 1, status: 'cancelled' }), /1 sale/));
Meet.removeSale(sale.id, { today: TODAY });
const back = Meet.getSite(site.id);
check('after removing the sale the site is back for calling', back.callStatus !== 'converted' && !!back.followUp, back);
const before = Meet.queueSites({}).length;
Meet.setPlanStatus(p2.id, 'cancelled');
check('without the sale it can, and its sites leave the calling list', before > 0 && Meet.queueSites({}).length === 0, before);
check('a call on a cancelled meet is refused', refused(() => Meet.logCall(site.id, { outcome: 'no_answer' }, { today: TODAY }), /cancelled/));
Meet.setPlanStatus(p2.id, 'planned');
check('restored: the sites are back', Meet.queueSites({}).length === before);
const cancelled = dashboard({ plans: [], sites: [{ id: 1, meetStatus: 'cancelled', groups: [] }], sales: [], staff: [] });
check('sites of a cancelled meet are not counted', !JSON.stringify(cancelled).includes('"sites":1'), cancelled);

// Attendance
const person = Att.saveStaff({ name: 'Mohan', company: FIRM, monthlySalary: 31000, userId: ravi });
check('the same login cannot be two people', refused(() => Att.saveStaff({ name: 'Sohan', company: FIRM, userId: ravi })));
check('the same name twice is refused', refused(() => Att.saveStaff({ name: 'mohan', company: FIRM })));
check('leaving before joining is refused', refused(() => Att.saveStaff({ name: 'Gita', joinDate: '2026-05-01', leaveDate: '2026-04-01' })));
check('31 November is refused', refused(() => Att.saveMarks([{ staffId: person.id, date: '2026-11-31', status: 'P' }])));
check('a day still to come cannot be marked present', refused(() => Att.saveMarks([{ staffId: person.id, date: '2027-05-01', status: 'P' }], { today: '2026-12-29' })));
check('out before in is refused', refused(() => Att.saveMarks([{ staffId: person.id, date: '2026-12-01', status: 'P', inTime: '18:00', outTime: '09:00' }], { today: '2026-12-29' })));
const marks = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0).map((date) => ({ date, status: 'P' }));
const pay = (rules, list = marks) => summariseMonth({ staff: { monthlySalary: 31000 }, marks: list, month: '2026-11', rules, today: '2026-12-29' }).salaryPayable;
check('a full month by 26 with unpaid Sundays is the full salary', Math.round(pay({ dayBasis: '26', sundayPaid: false })) === 31000, pay({ dayBasis: '26', sundayPaid: false }));
check('one day absent takes one 26th', Math.round(pay({ dayBasis: '26', sundayPaid: false }, [{ date: marks[0].date, status: 'A' }, ...marks.slice(1)])) === Math.round(31000 - 31000 / 26));

{ // 26 day month: a late start is cut like absent days
  const month = (from, absent = []) => summariseMonth({ staff: { monthlySalary: 26000, joinDate: from }, marks: marks.filter((m) => !from || m.date >= from).map((m) => (absent === 'all' || absent.includes(m.date) ? { ...m, status: 'A' } : m)), month: '2026-11', rules: { dayBasis: '26', sundayPaid: false }, today: '2026-12-29' }).salaryPayable;
  check('joined on the 5th: 23,000 of 26,000', Math.round(month('2026-11-05')) === 23000, month('2026-11-05'));
  check('the same as being absent on those days', Math.round(month(null, ['2026-11-02', '2026-11-03', '2026-11-04'])) === 23000);
  check('absent the whole month: nothing', month(null, 'all') === 0, month(null, 'all'));
  check('here for the last two days only: two days', Math.round(month('2026-11-28')) === 2000, month('2026-11-28'));
}

console.log(`peopleRules: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
