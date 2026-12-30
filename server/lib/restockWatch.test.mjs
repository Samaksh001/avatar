import fs from 'node:fs';
import path from 'node:path';
import './metaDb.mjs';
import { DATA_ROOT } from '../appPaths.mjs';
import { underTest } from './testRun.mjs';
import { runRestockWatch, listRestockAlerts, arrivedTimes } from './restockWatch.mjs';
import { sellableQty } from './orderManagement.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass += 1; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } };
check('the run is a test on a throw-away data root', underTest() === true && fs.existsSync(path.join(DATA_ROOT, '.avatar-test-root-marker.json')), DATA_ROOT);
if (fails.length) process.exit(1);

const H = 3600_000; const DAY = 24 * H;
const NOW = Date.UTC(2026, 11, 17, 10, 0); 
const stock = new Map([['Bulb 10W', 0], ['Fan 48', 0], ['Wire 1mm', 4]]);
const book = (syncedAgoMs = H, at = NOW) => ({
  lastSyncedAt: new Date(at - syncedAgoMs).toISOString(),
  godownSource: null,
  stockSummary: [...stock].map(([name, q]) => ({ name, closingQty: q })),
});
const line = (o) => ({ firm: 'BETA', recoveryStatus: 'Shortage Pending', shortageQty: 2, orderDate: '20261210', salesman: 'RAM', ...o });
const shortages = [
  line({ orderNumber: 'B1', itemName: 'Bulb 10W', retailer: 'Arora Elec', orderDate: '20261212', shortageQty: 5 }),
  line({ orderNumber: 'B2', itemName: 'Bulb 10W', retailer: 'Bansal Store', orderDate: '20261205', shortageQty: 3 }),
  line({ orderNumber: 'B3', itemName: 'Bulb 10W', retailer: 'Chand Traders', salesman: 'SHYAM' }),
  line({ orderNumber: 'B4', itemName: 'Bulb 10W', retailer: 'Old Shop', orderDate: '20261101' }), 
  line({ orderNumber: 'B5', itemName: 'Bulb 10W', retailer: 'Done Shop', recoveryStatus: 'Recovered' }),
  line({ orderNumber: 'B6', itemName: 'Fan 48', retailer: 'No Login Shop', salesman: 'NOBODY' }),
  line({ orderNumber: 'B7', itemName: 'Wire 1mm', retailer: 'Arora Elec' }),
  line({ orderNumber: 'B9', orderVoucherNo: 'BEL/9', itemName: 'Wire 1mm', retailer: 'Dutt Elec', shortageQty: 8 }), 
  line({ orderNumber: 'B10', itemName: 'Bulb 10W', retailer: 'Billed Shop', recoveryStatus: 'Recovered', leftQty: 0 }),
  line({ orderNumber: 'B8', itemName: 'Ghost Item', retailer: 'Arora Elec' }),
];
const toAcc = (list) => list.filter((n) => n.roleTarget === 'Accountant');
const toMen = (list) => list.filter((n) => n.roleTarget !== 'Accountant');
const users = { RAM: [11], SHYAM: [12, 13], NOBODY: [] };
let sent = [];
const deps = (wh = book()) => ({ warehouse: wh, shortages, sellable: sellableQty, usersFor: (f, p, sm) => users[sm] || [], notify: (n) => sent.push(n) });
const run = (t, wh) => runRestockWatch({ firm: "BETA", now: t, deps: deps(wh || book(H, t)) });

console.log('\nFirst look records stock only');
let r = run(NOW);
check('first run sends nothing (no flood of old shortages)', sent.length === 0 && r.baselined === 3, r);
check('an item missing from the stock list is not read as 0', r.notFound === 1, r);

console.log('\nStock rises from nothing');
stock.set('Bulb 10W', 12); stock.set('Wire 1mm', 9);
r = run(NOW + 5 * 60_000);
const ram = sent.find((n) => n.userId === 11);
check('salesman RAM gets ONE notice for his 2 shops', sent.filter((n) => n.userId === 11 && /Bulb/.test(n.title)).length === 1 && /2 of your shops/.test(ram?.message), ram);
check('oldest bill first, with the qty each shop was short', /Bansal Store \(3\), Arora Elec \(5\)/.test(ram?.message || ''), ram?.message);
check('the notice says how much is in stock now', /Bulb 10W: 12 now in stock/.test(ram?.message || ''), ram?.message);
check('both of SHYAM\'s logins hear about Chand Traders', sent.filter((n) => n.userId === 12 || n.userId === 13).length === 2 && toMen(sent).every((n) => !/Chand/.test(n.message) || /your shop:/.test(n.message)));
check('old (over 30 days) and already-recovered lines are left out', !sent.some((n) => /Old Shop|Done Shop/.test(n.message)));
check('stock that was already enough (Wire 4 -> 9, 2 short) sends nothing', !sent.some((n) => /Arora Elec/.test(n.message) && /Wire/.test(n.message)));
check('stock that was too little and now covers the shop (Wire 4 -> 9, 8 short) does tell', toMen(sent).some((n) => n.userId === 11 && /Wire 1mm: 9 now in stock/.test(n.message) && /Dutt Elec \(8, bill BEL\/9\)/.test(n.message)));
const acc = toAcc(sent).find((n) => /Bulb/.test(n.title));
check('the accountant gets ONE notice per item with every waiting shop', toAcc(sent).filter((n) => /Bulb/.test(n.title)).length === 1 && /12 now in stock, 10 waiting for 3 short bills: Bansal Store \(3\)/.test(acc.message) && /Chand Traders/.test(acc.message) && /Complete the bills\.$/.test(acc.message), acc);
check('the accountant notice names the company and opens the shortage list', acc.firm === 'BETA' && acc.entityType === 'shortage' && !acc.userId);
check('the salesman is told to get the bill completed', /Get the bill completed\.$/.test(ram.message), ram.message);
check('a line already billed tells nobody', !sent.some((n) => /Billed Shop/.test(n.message)));
check('it opens the Dispatch screen on the phone and the shop when single', ram.module === 'Dispatch' && ram.entityType === 'shortage' && sent.find((n) => n.userId === 12)?.party === 'Chand Traders');
check('4 lines recorded as told', r.alerts === 4 && listRestockAlerts(10).length === 4, r);
check('and each line knows when it arrived', arrivedTimes().get('BETA::B2::Bulb 10W') === new Date(NOW + 5 * 60_000).toISOString());

console.log('\nNo repeats');
let before = sent.length;
run(NOW + 10 * 60_000);
check('same stock again -> nothing', sent.length === before);
stock.set('Bulb 10W', 0); run(NOW + 15 * 60_000); stock.set('Bulb 10W', 6); run(NOW + 20 * 60_000);
check('0 -> 6 again within 7 days -> nothing', sent.length === before);
stock.set('Bulb 10W', 0); run(NOW + 8 * DAY); stock.set('Bulb 10W', 4); run(NOW + 8 * DAY + 5 * 60_000);
check('after 7 days a new rise tells again (line still open)', sent.length === before + 4 && toAcc(sent.slice(before)).length === 1, sent.length - before);

console.log('\nShop with no salesman login, stale Tally');
before = sent.length;
stock.set('Fan 48', 3);
r = run(NOW + 9 * DAY, book(30 * H, NOW + 9 * DAY));
check('Tally data over a day old -> skipped, nothing sent', r.skipped === 'stale_tally' && sent.length === before, r);
r = run(NOW + 9 * DAY, book(H, NOW + 9 * DAY));
const adm = toMen(sent.slice(before));
check('no salesman login -> the Admin bell instead', adm.length === 1 && adm[0].roleTarget === 'Admin' && /No Login Shop/.test(adm[0].message), adm);

console.log('\nReplacement godown is not stock for sale');
before = sent.length;
const whG = { ...book(H, NOW + 20 * DAY), godownSource: 'tally', godownStock: new Map([['bulb 10w', new Map([['Replacement Godown', 50]])]]) };
stock.set('Bulb 10W', 0); run(NOW + 20 * DAY, book(H, NOW + 20 * DAY)); stock.set('Bulb 10W', 50);
r = runRestockWatch({ firm: 'BETA', now: NOW + 20 * DAY + 5 * 60_000, deps: { ...deps(whG), warehouse: { ...whG, stockSummary: book(H, NOW + 20 * DAY).stockSummary } } });
check('50 pieces only in the Replacement godown -> nothing', sent.length === before, sent.slice(before));

console.log(`\nrestockWatch: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
process.exit(0);
