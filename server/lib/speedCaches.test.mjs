import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import './metaDb.mjs';
import { ageingOnce } from './creditControl.mjs';
import { refreshRetailerIndex } from './retailer360FactsCore.mjs';
import { holdLine, noteRan } from './heldLog.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-'));
const file = path.join(dir, 'book.db');
const writer = new Database(file);
writer.exec(`CREATE TABLE bill_references (party_name, voucher_date, bill_name, bill_type, amount, credit_period, voucher_type, voucher_external_key);
  INSERT INTO bill_references VALUES ('Shop A', '20261101', 'B1', 'New Ref', -1000, '', 'Sales', 'k1')`);
const db = new Database(file, { readonly: true });
const wh = () => ({ name: 'Firm', ledgersArr: [], ledgers: new Map(), classOf: () => 'SALES' });
const book = wh(); const settings = { default_overdue_days: 30 }; const own = () => false;
const ask = (over = {}) => { const o = { whs: [book], settings, asOf: '20261224', own, ...over }; return ageingOnce('Firm', [{ firm: 'Firm', db }], o.whs, o.settings, o.asOf, o.own); };

const first = ask();
assert.equal(first.get('Firm::' + [...first.keys()][0].split('::')[1]).openTotal, 1000);
assert.equal(ask(), first, 'nothing changed: the same answer');
writer.exec(`INSERT INTO bill_references VALUES ('Shop A', '20261110', 'B2', 'New Ref', -500, '', 'Sales', 'k2')`);
const second = ask();
assert.notEqual(second, first, 'Sync wrote to the book: read again');
assert.equal([...second.values()][0].openTotal, 1500);
assert.equal(ask(), second);
const later = ask({ asOf: '20261225' });
assert.notEqual(later, second, 'a new day: aged again');
assert.notEqual(ask({ asOf: '20261225', settings: { default_overdue_days: 45 } }), later, 'new settings: aged again');
const now = ask();
assert.notEqual(ask({ own: () => false }), now, 'another own-firm test: aged again');
assert.notEqual(ask({ whs: [wh()] }), now, 'newly loaded books: aged again');

const statuses = new Map([['x', 'dead']]);
const old = [{ id: 1, lastSaleDate: '20261220', inactiveDays: 4, totalSales: 10, _statusByKey: new Map() }, { id: 2, lastSaleDate: '', inactiveDays: null, _statusByKey: new Map() }];
const fresh = refreshRetailerIndex(old, { loadProductIntel: () => ({ statusByKey: statuses }), now: () => new Date(2026, 11, 26, 9) });
assert.deepEqual(fresh.map((r) => r.inactiveDays), [6, null]);
assert.equal(fresh[0]._statusByKey, statuses); assert.equal(fresh[0].totalSales, 10);
assert.equal(old[0].inactiveDays, 4, 'rows already handed out are not changed');

noteRan('x', 10); 
assert.match(holdLine(3000, [{ what: 'job: books taken over from the worker: Firm', ms: 2900 }], []), /books taken over from the worker: Firm \(2\.9 s\)/);

db.close(); writer.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log('speedCaches: all passed');
