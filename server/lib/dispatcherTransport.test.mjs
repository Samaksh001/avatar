import fs from 'node:fs';
import { transportForDispatcher } from './dispatcherMoney.mjs';

let pass = 0; const fails = [];
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify({ a, b })); } };
const D = { role: 'Dispatcher' };

const list = {
  totals: { bills: 2, pending: 1, done: 1, nag: 6, freight: 450, value: 90000, pendingValue: 40000, doneValue: 50000, pct: 0.9 },
  rows: [
    { key: 'a', party: 'Shop A', nag: 6, freight: 450, value: 50000, pct: 0.9, status: 'done' },
    { key: 'b', party: 'Shop B', nag: 0, freight: null, value: 40000, pct: null, status: 'pending' },
  ],
};
const his = transportForDispatcher(D, list);
eq('he sees bills, packages, freight and status', his.rows.map((r) => [r.party, r.nag, r.freight, r.status]), [['Shop A', 6, 450, 'done'], ['Shop B', 0, null, 'pending']]);
eq('never the bill value or freight % (null, not 0)', his.rows.map((r) => [r.value, r.pct]), [[null, null], [null, null]]);
eq('totals keep counts and freight only', his.totals, { bills: 2, pending: 1, done: 1, nag: 6, freight: 450 });
eq('a saved row too', transportForDispatcher(D, { ok: true, row: list.rows[0] }).row.value, null);
eq('the owner and the accountant see it all', [transportForDispatcher({ role: 'Admin' }, list), transportForDispatcher({ role: 'Accountant' }, list)], [list, list]);

const nav = fs.readFileSync(new URL('../../src/app/nav.ts', import.meta.url), 'utf8');
const navLine = (k) => nav.split('\n').find((l) => l.includes(`to: '/transport-expenses/${k}'`)) || '';
eq('both pages list the Dispatcher role (and Admin)', ['purchase', 'sales'].map((k) => /roles: \[[^\]]*'Admin'[^\]]*'Dispatcher'/.test(navLine(k))), [true, true]);
const idx = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const route = (start) => idx.split('\n').find((l) => l.startsWith(start)) || '';
const get = route("app.get('/api/transport-expenses',"); const save = route("app.post('/api/transport-expenses/save',");
eq('list: managePricing or manageDispatch, money hidden', get.includes("requireAnyPerm('managePricing', 'manageDispatch')") && get.includes('DispatcherMoney.transportForDispatcher(req.user'), true);
eq('save: managePricing or manageDispatch, money hidden', save.includes("requireAnyPerm('managePricing', 'manageDispatch')") && save.includes('hidePurchaseMoney(req'), true);
eq('the rate card stays the office\'s to change', route("app.post('/api/transport-rates/save',").includes("requirePerm('managePricing')"), true);

console.log(`\ndispatcherTransport: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
