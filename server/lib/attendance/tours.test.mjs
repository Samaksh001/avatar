import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import '../metaDb.mjs';
import { normTown, dayKind, fareFor, townOfDay, tourMonth, toursWorkbook } from './toursEngine.mjs';
import * as Tours from './toursStore.mjs';
import * as Store from './store.mjs';
import { useProfile, resetProfile } from '../companyProfileCore.mjs';

let pass = 0;
const t = (name, fn) => { fn(); pass++; };

const fares = [
  { town: 'DEOLI', ta: 375, da: 100, hotel: 0 },
  { town: 'LOCAL', ta: 100, da: 0, hotel: 0 },
  { town: 'MALPURA', ta: 189, da: 100, hotel: 0 },
  { town: 'AJR', ta: 63, da: 0, hotel: 0 },
  { town: 'NASIRABAD', ta: 216, da: 100, hotel: 0 },
  { town: 'BUNDI', ta: 450, da: 250, hotel: 450 },
];

t('town words', () => {
  assert.equal(normTown('  off. '), 'OFF');
  assert.equal(dayKind('OFF.'), 'off');
  assert.equal(dayKind('OFFICE'), 'office');
  assert.equal(dayKind('GANDHI JAYANTI'), 'holiday');
  assert.equal(dayKind('A'), 'absent');
  assert.equal(dayKind('LOCAL'), 'local');
  assert.equal(dayKind('MALPURA'), 'tour');
  assert.equal(dayKind(''), 'blank');
});
t('fare: the sheet\'s short names, from the company settings', () => {
  assert.equal(fareFor(fares, 'Ajmer'), null, 'no short names are fixed in the code');
  assert.equal(useProfile({ field: { townShorts: { AJR: 'Ajmer', ksg: 'Kishangarh' } } }).ok, true);
  assert.equal(fareFor(fares, 'Ajmer').ta, 63);
  assert.equal(fareFor([{ town: 'KSG', ta: 243, da: 100, hotel: 0 }], 'Kishangarh').ta, 243);
  assert.equal(fareFor([{ town: 'KSG', ta: 243, da: 100, hotel: 0 }], 'Beawar'), null);
  resetProfile();
});
t('fare: exact, combined day pays the dearest part, none for unknown', () => {
  assert.equal(fareFor(fares, 'malpura').ta, 189);
  assert.equal(fareFor(fares, 'AJR/NASIRABAD').town, 'NASIRABAD');
  assert.equal(fareFor(fares, 'Bundi hills').town, 'BUNDI');
  assert.equal(fareFor(fares, 'JAIPUR'), null);
});
t('day town: the town most shops are in, in the sheet words', () => {
  const d = townOfDay([{ town: 'Malpura', candidates: [] }, { town: 'Malpura', candidates: [] }, { town: 'Jaipur', candidates: [] }], fares);
  assert.equal(d.town, 'MALPURA'); assert.equal(d.shops, 2); assert.deepEqual(d.others, ['JAIPUR']);
  assert.equal(townOfDay([{ town: 'Tonk', candidates: ['DEOLI'] }], fares).town, 'DEOLI');
  assert.equal(townOfDay([], fares), null);
});
t('month: office entry beats visits, Sunday off, fare money, totals', () => {
  const visits = new Map([['2026-10-01', { town: 'DEOLI', shops: 3, others: [] }], ['2026-10-02', { town: 'MALPURA', shops: 1, others: [] }]]);
  const m = tourMonth({
    month: '2026-10', fares, visits, weeklyOff: [0], today: '2026-10-31',
    tours: [{ date: '2026-10-02', town: 'LOCAL' }, { date: '2026-10-03', town: 'OFFICE' }, { date: '2026-10-06', town: 'BUNDI', hotel: 0 }],
    holidays: [{ date: '2026-10-20', name: 'Diwali' }],
  });
  const row = (d) => m.rows.find((r) => r.date === d);
  assert.equal(row('2026-10-01').town, 'DEOLI'); assert.equal(row('2026-10-01').total, 475); assert.equal(row('2026-10-01').source, 'visits');
  assert.equal(row('2026-10-02').town, 'LOCAL'); assert.equal(row('2026-10-02').total, 100);
  assert.equal(row('2026-10-03').total, 0);
  assert.equal(row('2026-10-04').town, 'OFF.'); assert.equal(row('2026-10-04').kind, 'off');
  assert.equal(row('2026-10-06').hotel, 0); assert.equal(row('2026-10-06').total, 700); 
  assert.equal(row('2026-10-20').kind, 'holiday');
  assert.equal(m.totals.total, 475 + 100 + 700);
  assert.equal(m.totals.tourDays, 2); assert.equal(m.totals.localDays, 1); assert.equal(m.totals.officeDays, 1);
  assert.equal(m.rows.length, 31);
});
t('unknown town is flagged, never priced as 0 silently', () => {
  const m = tourMonth({ month: '2026-10', fares, tours: [{ date: '2026-10-01', town: 'NEWTOWN' }], today: '2026-10-31' });
  assert.equal(m.rows[0].unpriced, true); assert.equal(m.totals.unpriced, 1);
});
t('excel: office layout, TOTAL row, HOTEL only when used, summary', () => {
  const a = tourMonth({ month: '2026-10', fares, tours: [{ date: '2026-10-01', town: 'DEOLI' }], today: '2026-10-31' });
  const b = tourMonth({ month: '2026-10', fares, tours: [{ date: '2026-10-01', town: 'BUNDI' }], today: '2026-10-31' });
  const wb = toursWorkbook({ month: '2026-10', people: [{ name: 'Karan', ...a }, { name: 'Nitin', ...b }] });
  assert.deepEqual(wb.map((s) => s.name), ['Summary', 'KARAN', 'NITIN']);
  assert.deepEqual(wb[1].columns.map((c) => c.header), ['DATE', 'DAYS', 'TOUR', 'T.A.', 'D.A.', 'TOTAL']);
  assert.deepEqual(wb[2].columns.map((c) => c.header), ['DATE', 'DAYS', 'TOUR', 'T.A.', 'HOTEL', 'D.A.', 'TOTAL']);
  assert.equal(wb[1].rows[0].days, 'THU'); assert.equal(wb[1].rows.at(-1).date, 'TOTAL'); assert.equal(wb[1].rows.at(-1).total, 475);
  assert.equal(wb[0].rows.at(-1).total, 475 + 1150);
});

const d = new DatabaseSync(':memory:');
d.transaction = (fn) => () => { d.exec('BEGIN'); try { const r = fn(); d.exec('COMMIT'); return r; } catch (e) { d.exec('ROLLBACK'); throw e; } };
Store._useDb(d); Tours._useDb(d);
d.exec(`CREATE TABLE retailer_visits (firm TEXT, retailer_ledger_name TEXT, user_id INTEGER, visit_date TEXT);
  CREATE TABLE orders (firm TEXT, retailer_ledger_name TEXT, salesman_user_id INTEGER, created_at TEXT, status TEXT);`);
const s = Store.saveStaff({ name: 'Mohan', kind: 'sales' });
t('fares: saved, replaced, money checked, no doubles', () => {
  assert.equal(Tours.saveFares(s.id, [{ town: 'dausa', ta: 100, da: 0 }, { town: 'LOCAL', ta: 300 }]).saved, 2);
  assert.equal(Tours.saveFares(s.id, [{ town: 'DAUSA', ta: 100 }]).fares.length, 1);
  assert.throws(() => Tours.saveFares(s.id, [{ town: 'A', ta: -1 }]), /rupees/);
  assert.throws(() => Tours.saveFares(s.id, [{ town: 'X' }, { town: 'x' }]), /twice/);
  assert.throws(() => Tours.saveFares(999, []), /not on the Attendance/);
});
t('day entries: save, change, blank removes, blank money = fare list', () => {
  Tours.saveTours([{ staffId: s.id, date: '2026-10-02', town: 'Dausa' }]);
  Tours.saveTours([{ staffId: s.id, date: '2026-10-02', town: 'Dausa', ta: 120 }]);
  let l = Tours.toursForMonth('2026-10');
  assert.equal(l.length, 1); assert.equal(l[0].ta, 120); assert.equal(l[0].da, null);
  assert.equal(Tours.saveTours([{ staffId: s.id, date: '2026-10-02', town: '' }]).removed, 1);
  assert.equal(Tours.toursForMonth('2026-10').length, 0);
  assert.throws(() => Tours.saveTours([{ staffId: s.id, date: '2026-13-01', town: 'X' }]), /date/);
});
t('route group names the town', () => {
  assert.equal(Tours.townFromRouteGroup('Mohan Friday Dausa', 'Mohan'), 'DAUSA');
  assert.equal(Tours.townFromRouteGroup('KARAN MONDAY MALPURA', 'Karan'), 'MALPURA');
  assert.equal(Tours.townFromRouteGroup('FRIDAY TONK KARAN', 'Karan'), 'TONK');
  assert.equal(Tours.townFromRouteGroup('Sundry Debtors', 'Karan'), '');
});
t('visits and orders -> day town (India day for orders)', () => {
  d.prepare('INSERT INTO retailer_visits VALUES (?,?,?,?)').run('Alpha', 'Shop A', 7, '20261005');
  d.prepare('INSERT INTO retailer_visits VALUES (?,?,?,?)').run('Alpha', 'Shop B', 7, '20261005');
  d.prepare('INSERT INTO orders VALUES (?,?,?,?,?)').run('Alpha', 'Shop C', 7, '2026-10-05T20:00:00.000Z', 'Submitted'); 
  d.prepare('INSERT INTO orders VALUES (?,?,?,?,?)').run('Alpha', 'Shop D', 7, '2026-10-07T05:00:00.000Z', 'Cancelled');
  const info = { 'Shop A': { town: 'Tonk', group: 'Mohan Friday Dausa' }, 'Shop B': { town: 'Dausa', group: '' }, 'Shop C': { town: 'Sikar', group: '' } };
  const m = Tours.visitTownsForMonth({ name: 'Mohan', user_id: 7 }, '2026-10', [{ town: 'DAUSA', ta: 100, da: 0, hotel: 0 }], { shopInfo: (f, p) => info[p] });
  assert.equal(m.get('2026-10-05').town, 'DAUSA'); assert.equal(m.get('2026-10-05').shops, 2);
  assert.equal(m.get('2026-10-06').town, 'SIKAR');
  assert.equal(m.has('2026-10-07'), false);
  assert.equal(Tours.visitTownsForMonth({ name: 'X', user_id: null }, '2026-10', [], { shopInfo: () => null }).size, 0);
});

console.log(`tours: ${pass} passed`);
