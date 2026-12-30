import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import * as CV from './centreVisits.mjs';

const db = new Database(':memory:');
const FIRM = 'Alpha Electricals Testing';
const DAY = 86_400_000;
const NOW = Date.parse('2026-11-20T06:00:00Z');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };

withScopedMetaDb(db, () => {
  CustomerOps.initialize();
  CV.ensureCentreVisitSchema(db);

  const centre = (name) => { const r = CustomerOps.createServiceCentre({ firm: FIRM, ledgerName: name, ledgerKey: name.toLowerCase(), author: 't' }); assert.ok(r.ok, r.error); return r.id; };
  const spare = (name, value) => { const r = CustomerOps.upsertSpare({ firm: FIRM, itemName: name, unitValue: value }); assert.ok(r.ok, r.error); return db.prepare('SELECT id FROM service_spares WHERE item_name=?').get(name).id; };
  const stock = (c, s, fresh, used) => db.prepare('INSERT INTO service_centre_stock (service_centre_id, spare_id, quantity, reserved_quantity, defective_quantity, used_quantity, updated_at) VALUES (?,?,?,0,0,?,?)').run(c, s, fresh, used, new Date(NOW).toISOString());
  const usedOnJob = (c, s, q, daysAgo, bucket = 'fresh') => db.prepare("INSERT INTO service_spare_reservations (firm, service_centre_id, spare_id, complaint_id, quantity, status, note, created_by, created_at, updated_at, stock_bucket) VALUES (?,?,?,0,?,'Consumed',?,'t',?,?,?)")
    .run(FIRM, c, s, q, bucket === 'used' ? 'Used spare' : null, new Date(NOW - daysAgo * DAY).toISOString(), new Date(NOW - daysAgo * DAY).toISOString(), bucket);
  const office = (s, bucket = 'fresh') => Number(db.prepare(`SELECT coalesce(sum(${bucket === 'used' ? 'used_quantity' : 'quantity'}),0) n FROM service_warehouse_stock WHERE firm=? AND spare_id=?`).get(FIRM, s).n);
  const at = (c, s) => db.prepare('SELECT quantity fresh, used_quantity used FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(c, s);

  const gupta = centre('Gupta Service Centre');
  const bettara = centre('Bettara Repair Point');
  db.prepare('UPDATE service_centres SET created_at=?').run(new Date(NOW - 200 * DAY).toISOString());
  const driver = spare('LED Driver 9W', 40);
  const cap = spare('Fan Capacitor 2.5uF', 15);

  eq(CV.setCentreVisitSettings(db, FIRM, { centreId: gupta, company: 'Alpha Electricals' }), { ok: true });
  eq(CV.setCentreVisitSettings(db, FIRM, { centreId: bettara, company: 'betademo2', visitEveryDays: 45 }), { ok: true });
  eq(CV.setCentreVisitSettings(db, FIRM, { centreId: gupta, company: 'Acme' }).ok, false, 'only Alpha or BETA');
  eq(CV.setCentreVisitSettings(db, FIRM, { centreId: gupta, visitEveryDays: 3 }).ok, false, 'a visit gap under a week is refused');
  eq(CV.centreHealth(db, FIRM, { company: 'alphademo2', now: NOW }).map((c) => c.name), ['Gupta Service Centre'], 'Alpha sees only its centre');
  eq(CV.centreHealth(db, FIRM, { company: 'betademo2', now: NOW }).map((c) => c.name), ['Bettara Repair Point'], 'BETA sees only its centre');
  const unset = centre('No Company Yet');
  ok(CV.centreHealth(db, FIRM, { company: 'betademo2', now: NOW }).some((c) => c.id === unset && c.company === null), 'a centre with no company yet shows for both, marked');
  eq(CV.centreHealth(db, FIRM, { company: 'betademo2', centreId: gupta, now: NOW }), [], "BETA cannot open Alpha's centre");

  const k = CV.centreHealth(db, FIRM, { centreId: bettara, now: NOW })[0];
  eq(k.visitEveryDays, 45);
  ok(k.overdue && k.daysToVisit === -155, `made 200 days ago, every 45 days: overdue (${k.daysToVisit})`);

  for (let d = 10; d <= 60; d += 10) usedOnJob(gupta, driver, 1, d);
  usedOnJob(gupta, driver, 5, 20, 'used'); 
  stock(gupta, driver, 4, 2);
  stock(gupta, cap, 3, 0);
  db.prepare('UPDATE service_centres SET last_visit_at=? WHERE id=?').run(new Date(NOW).toISOString(), gupta);
  const g = CV.centreHealth(db, FIRM, { centreId: gupta, now: NOW })[0];
  const d0 = g.spares.find((s) => s.spareId === driver);
  eq(d0.perMonth, 1, 'six fresh in 180 days = one a month (used spares fitted are not counted)');
  eq(d0.fresh, 4); eq(d0.used, 2);
  ok(!d0.short, 'four fresh cover 60 days to the visit + 15 days at one a month');
  for (let d = 1; d <= 30; d += 2) usedOnJob(gupta, driver, 1, d); 
  const d1 = CV.centreHealth(db, FIRM, { centreId: gupta, now: NOW })[0].spares.find((s) => s.spareId === driver);
  ok(d1.short && !d1.out, `now ${d1.perMonth} a month: 4 fresh will not last to the visit`);
  ok(d1.runsOutInDays < 60, 'and it says when it runs out');
  ok(d1.suggestGive > 0, 'and how many to bring');
  ok(!CV.centreHealth(db, FIRM, { centreId: gupta, now: NOW })[0].spares.find((s) => s.spareId === cap).short, 'an unused spare is never short');
  const alerts = CV.centreShortages(db, FIRM, { company: 'alphademo2', now: NOW });
  eq(alerts.map((a) => [a.centre, a.spare]), [['Gupta Service Centre', 'LED Driver 9W']], 'the office alert lists it');
  ok(/runs out in about/.test(alerts[0].message), alerts[0].message);
  eq(CV.centreShortages(db, FIRM, { company: 'betademo2', now: NOW }), [], "BETA's alerts do not carry Alpha's centres");

  db.prepare("INSERT INTO service_warehouse_stock (firm, spare_id, godown_name, quantity, used_quantity, updated_at) VALUES (?,?,?,?,0,?)").run(FIRM, driver, 'Central godown', 10, new Date(NOW).toISOString());
  const charged = [];
  const charge = (...a) => { charged.push(a); return CustomerOps.chargeCentreForSpares(...a); };
  const v = CV.recordCentreVisit(db, FIRM, { centreId: gupta, lines: [{ spareId: driver, usedCollected: 2, freshGiven: 5 }], note: 'Monthly round', author: 'Ramesh', company: 'alphademo2', chargeCentre: charge, now: NOW + DAY });
  ok(v.ok, v.error);
  eq(at(gupta, driver), { fresh: 9, used: 0 }, 'centre: used gone, fresh up');
  eq(office(driver), 5, 'office: fresh out');
  eq(office(driver, 'used'), 2, 'office: used in');
  eq(charged.length, 1); eq(charged[0][4], 3, 'only the 3 beyond the 2 swapped are charged');
  eq(v.charged, 120, '3 x 40');
  const ledger = db.prepare("SELECT sum(amount) a FROM service_centre_ledger_entries WHERE service_centre_id=? AND entry_type='debit'").get(gupta).a;
  eq(ledger, 120, "on the centre's account");
  const after = CV.centreHealth(db, FIRM, { centreId: gupta, now: NOW + DAY })[0];
  ok(after.lastVisit && after.lastVisit.usedCollected === 2 && after.lastVisit.freshGiven === 5, 'the visit is on the centre');
  eq(after.daysToVisit, 60, 'next visit 60 days on');
  eq(CV.listCentreVisits(db, FIRM, gupta)[0].lines, [{ spareId: driver, name: 'LED Driver 9W', usedCollected: 2, freshGiven: 5 }]);

  const short = CV.recordCentreVisit(db, FIRM, { centreId: gupta, lines: [{ spareId: driver, usedCollected: 0, freshGiven: 8 }], author: 'Ramesh', company: 'alphademo2', now: NOW + 2 * DAY });
  ok(short.ok, short.error);
  eq(short.officeShort, [{ spareId: driver, name: 'LED Driver 9W', missing: 3 }], 'the 3 the office books did not have are noted');
  eq(office(driver), 0, 'office never below zero');

  eq(CV.recordCentreVisit(db, FIRM, { centreId: gupta, lines: [{ spareId: driver, usedCollected: 1, freshGiven: 1 }], company: 'betademo2', now: NOW }).ok, false);
  eq(CV.recordCentreVisit(db, FIRM, { centreId: gupta, lines: [], company: 'alphademo2', now: NOW }).ok, false);
  eq(CV.recordCentreVisit(db, FIRM, { centreId: gupta, lines: [{ spareId: driver, usedCollected: -1, freshGiven: 0 }], now: NOW }).ok, false);

  const wh = { key: 'Alpha Electricals', items: [
    { party: 'Gupta Service Centre', cls: 'SALES', name: 'LED Driver 9W', qty: 10, date: '2026-10-01', voucherId: 1 },
    { party: 'GUPTA SERVICE CENTRE', cls: 'DELIVERY_NOTE', name: 'Fan Capacitor 2.5uF', qty: 4, date: '2026-10-05', voucherId: 2 },
    { party: 'Gupta Service Centre', cls: 'CREDIT_NOTE', name: 'LED Driver 9W', qty: 2, date: '2026-11-01', voucherId: 3 },
    { party: 'Gupta Service Centre', cls: 'RECEIPT', name: 'x', qty: 1, date: '2026-11-02', voucherId: 4 },
    { party: 'Someone Else', cls: 'SALES', name: 'LED Driver 9W', qty: 99, date: '2026-10-01', voucherId: 5 },
    { party: 'Gupta Service Centre', cls: 'SALES', name: 'Ceiling Fan 1200', qty: 1, date: '2026-10-09', voucherId: 6 },
  ], vouchers: [{ party: 'Gupta Service Centre' }, { party: 'Bettara Repair Point' }, { party: 'Someone Else' }] };
  const spares = db.prepare('SELECT id, item_name, item_code FROM service_spares').all();
  const t = CV.tallyGivenToCentre([wh], 'Gupta Service Centre', spares);
  eq(t.bills, 4, 'four bills to this ledger (the receipt is money, not goods)');
  eq(t.lines.find((l) => l.item === 'LED Driver 9W'), { item: 'LED Driver 9W', given: 10, returned: 2, net: 8, lastAt: '2026-11-01', spareId: driver, spare: 'LED Driver 9W' });
  ok(t.lines.find((l) => l.item === 'Ceiling Fan 1200').spareId === null, 'an item that is not a spare is shown, unmatched');
  eq(CV.tallyGivenToCentre([wh], '', spares).ok, false, 'no ledger, no guess');
  eq(CV.tallyLedgerSearch([wh], 'bettar').map((r) => r.name), ['Bettara Repair Point']);
  eq(CV.tallyCompaniesFor([{ name: 'Alpha Electricals' }, { name: 'Alpha Electricals From 15-Sep' }, { name: 'Alpha Electricals Testing' }, { name: 'Beta Pipes' }], { company: 'alphademo2' }),
    ['Alpha Electricals', 'Alpha Electricals From 15-Sep'], "a Alpha centre reads Alpha's real books, not the Testing copy or BETA's");
  eq(CV.tallyCompaniesFor([{ name: 'Alpha Electricals' }, { name: 'Beta Pipes' }], { company: 'betademo2', tallyFirm: 'Beta Pipes' }), ['Beta Pipes']);
  eq(CV.tallyCompaniesFor([{ key: 'alpha-2627', name: 'Alpha Electricals From 1-Apr' }, { key: 'beta', name: 'Beta Pipes' }], { company: 'alphademo2' }), ['alpha-2627'], 'the key comes back, not the name');
  eq(CV.tallyCompaniesFor([{ key: 'alpha-2627', name: 'Alpha Electricals From 1-Apr' }], { company: 'betademo2', tallyFirm: 'alpha-2627' }), ['alpha-2627'], 'a ledger chosen from a book reads that book');

  const fresh = new Database(':memory:');
  withScopedMetaDb(fresh, () => {
    fresh.exec("CREATE TABLE service_spare_reservations (id INTEGER PRIMARY KEY, firm TEXT, service_centre_id INTEGER, spare_id INTEGER, complaint_id INTEGER, quantity REAL, status TEXT, note TEXT, created_by TEXT, created_at TEXT, updated_at TEXT)");
    fresh.prepare("INSERT INTO service_spare_reservations (status, note) VALUES ('Consumed','Used spare'), ('Consumed','Changed capacitor'), ('Reserved','Used spare')").run();
    CustomerOps.initialize();
    eq(fresh.prepare('SELECT status, stock_bucket b FROM service_spare_reservations ORDER BY id').all(), [{ status: 'Consumed', b: 'used' }, { status: 'Consumed', b: 'fresh' }, { status: 'Reserved', b: 'fresh' }], 'old used-spare lines become "used" once');
  });
});
console.log(JSON.stringify({ ok: true, checks }));
