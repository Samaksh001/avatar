import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import * as Store from './billLifecycleStore.mjs';
import * as Engine from './billLifecycle.mjs';
import * as Plan from './dispatchPlanStore.mjs';
import { billSnapshotJob, readBillsInWorker } from './billSnapshotJob.mjs';
import { readBillsNow } from './billMirrorRead.mjs';
import { inTurns } from './slices.mjs';
import * as Iam from './iamDirectory.mjs';

let pass = 0; let fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, got === undefined ? '' : JSON.stringify(got)); } };
Iam._useDb(new Database(':memory:'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bill-snapshot-'));
const F = 'Book A';
const mirror = new Database(path.join(dir, 'mirror.db'));
mirror.exec(`CREATE TABLE vouchers (voucher_number TEXT, voucher_type TEXT, voucher_date TEXT, party_ledger_name TEXT, external_key TEXT PRIMARY KEY, alter_id TEXT, is_optional TEXT, is_cancelled TEXT);
  CREATE TABLE voucher_items (company_name TEXT, voucher_external_key TEXT, item_name TEXT, quantity TEXT, amount TEXT);`);
const bill = (i, optional = 'Yes', cancelled = 'No', qty = 10) => {
  mirror.prepare('DELETE FROM voucher_items WHERE voucher_external_key=?').run(`K${i}`);
  mirror.prepare('INSERT OR REPLACE INTO vouchers VALUES (?,?,?,?,?,?,?,?)').run(`B/${i}`, 'Sales', '20260901', `Shop ${i % 7}`, `K${i}`, String(qty), optional, cancelled);
  mirror.prepare('INSERT INTO voucher_items VALUES (?,?,?,?,?)').run(F, `K${i}`, 'Fan', String(qty), String(qty * 100));
};
const reset = () => { mirror.exec('DELETE FROM vouchers; DELETE FROM voucher_items'); for (let i = 0; i < 250; i++) bill(i); };
const change = () => { for (let i = 0; i < 40; i++) bill(i, 'No', 'No', 6); for (let i = 40; i < 50; i++) bill(i, 'Yes', 'Yes'); mirror.exec("DELETE FROM vouchers WHERE external_key IN ('K50','K51')"); bill(900); };
Engine._setFirmDbsForTest(() => [{ firm: F, db: mirror }]);
const books = () => { const s = new Database(':memory:'); const p = new Database(':memory:'); Store._useDb(s); Plan._useDb(p); return { s, p }; };
const TABLES = { s: ['bill_snapshots', 'bill_confirmations', 'bill_lifecycle_audit_log'], p: ['bill_dispatch_plan', 'bill_dispatch_events'] };
const saved = (b) => JSON.stringify(Object.entries(TABLES).flatMap(([k, ts]) => ts.map((t) => b[k].prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()))).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T');
const runJob = (over = {}) => billSnapshotJob({ companies: () => [{ key: F }], restock: () => ({ warehouse: null }), ...over });

reset(); const one = books(); Engine.syncBillLifecycle(F); change(); Engine.syncBillLifecycle(F); const want = saved(one);
reset(); const two = books(); let job = runJob(); await job(); change(); await job();
check('worker + turns saves exactly what one go saves', saved(two) === want);
check('the 40 confirmed bills are there, with what went short', Store.listConfirmations(F).length === 40 && Store.listConfirmations(F)[0].finalItems[0].qty === 6);
check('the worker reads what this thread reads', JSON.stringify([...(await readBillsInWorker(mirror, ['K60', 'K0'])).states]) === JSON.stringify([...readBillsNow(mirror, ['K60', 'K0']).states]));

const file = path.join(dir, 'meta.db'); const wal = new Database(file); wal.pragma('journal_mode = WAL'); Store._useDb(wal); Plan._useDb(wal); Iam._useDb(wal);
wal.pragma('wal_autocheckpoint = 777'); reset(); await runJob()(); change(); await runJob()();
check('the same on a real file', saved({ s: wal, p: wal }) === want);
check("the connection's own setting is put back", wal.pragma('wal_autocheckpoint', { simple: true }) === 777);
check('the log is copied into the file', wal.pragma('wal_checkpoint(PASSIVE)')[0].log === wal.pragma('wal_checkpoint(PASSIVE)')[0].checkpointed);
books(); Iam._useDb(new Database(':memory:')); wal.close();

let reads = 0; let open; const gate = new Promise((r) => { open = r; });
job = runJob({ read: async (db, keys) => { reads++; await gate; return readBillsNow(db, keys); } });
const first = job(); const second = await job();
check('a second run is skipped while one is going', second === false && reads === 1); open(); await first;
check('and the next one runs again', (await job()) === true && reads === 2);

books(); reset(); Engine.syncBillLifecycle(F, { asOf: '20260901' });
const steps = Plan.rollForwardSteps(F, { asOf: '20260910' }); const moved = steps.next().value;
const left = Plan.listPlans(F).filter((p) => p.planned_dispatch_date < '20260910');
Plan.reschedulePlan({ firm: F, externalKey: left[0].external_key, toDate: '20260925', author: 'staff' });
Plan.markDispatched({ firm: F, externalKey: left[1].external_key, actualDate: '20260910' });
for (const _ of steps) {  }
check('the first batch moved 100 bills', moved.length === 100, moved.length);
check('a bill staff moved in the pause keeps their date', Plan.getPlan(F, left[0].external_key).planned_dispatch_date === '20260925');
check('a bill sent in the pause is not rolled', Plan.getPlan(F, left[1].external_key).roll_count === 0);
check('every other bill is carried forward', Plan.listPlans(F).filter((p) => p.planned_dispatch_date === '20260911').length === 248);

{
  const few = () => { mirror.exec('DELETE FROM vouchers; DELETE FROM voucher_items'); for (let i = 0; i < 12; i++) bill(i); };
  let d = null; const use = (buf) => { d = new Database(buf); Store._useDb(d); Plan._useDb(d); Iam._useDb(d); };
  const all = () => JSON.stringify(['bill_snapshots', 'bill_confirmations', 'bill_lifecycle_audit_log', 'bill_dispatch_plan', 'bill_dispatch_events', 'notifications'].map((x) => d.prepare(`SELECT * FROM ${x} ORDER BY rowid`).all())).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T');
  few(); use(':memory:'); Engine.syncBillLifecycle(F, { asOf: '20260901' }); const start = d.serialize();
  bill(0, 'No', 'No', 6); bill(1, 'No'); bill(2, 'Yes', 'Yes'); bill(20); bill(21);
  const proto = d.prepare('SELECT 1').constructor.prototype; const run = proto.run; const shots = []; let on = true;
  use(start); proto.run = function (...a) { const r = run.apply(this, a); if (on && this.database === d && !d.inTransaction) shots.push(d.serialize()); return r; };
  Engine.syncBillLifecycle(F, { asOf: '20260910' }); on = false; proto.run = run; const unbroken = all(); const told = d.prepare("SELECT COUNT(*) n FROM notifications WHERE entity_type = 'bill_confirmation'").get().n;
  const wrong = shots.filter((buf) => { use(buf); Engine.syncBillLifecycle(F, { asOf: '20260910' }); return all() !== unbroken; }).length;
  check('stopped after any save, the next run ends the same', shots.length >= 9 && wrong === 0, { points: shots.length, wrong });
  check('each confirmed bill told once', told === 2, told);
  books(); reset();
}

const warn = console.warn; const said = []; console.warn = (m) => said.push(String(m));
const bad = await readBillsInWorker(mirror, ['K60'], { url: new URL('./no-such-worker.mjs', import.meta.url) });
check('a broken reader thread: read here instead', bad.optional.length > 0 && said.some((m) => /reading here/.test(m)));
const hang = path.join(dir, 'hang.mjs'); fs.writeFileSync(hang, 'setInterval(() => {}, 1000);');
let late = ''; try { await readBillsInWorker(mirror, [], { url: new URL(`file:///${hang.replace(/\\/g, '/')}`), limitMs: 300 }); } catch (e) { late = e.message; }
check('a stuck reader thread is stopped and does not hold the website', /next run/.test(late), late);
let looked = 0; job = runJob({ companies: () => [{ key: F }, { key: 'B' }], read: async () => { throw new Error('x'); }, restock: () => { looked++; return { warehouse: null }; } }); await job();
check('one company failing does not stop the others, and the job runs again', looked === 2 && (await job()) === true);
console.warn = warn;

let ticks = 0; const tick = setInterval(() => { ticks++; }, 1);
await inTurns('test', (function* () { for (let i = 0; i < 20; i++) { const t = Date.now(); while (Date.now() - t < 10); yield; } })(), { turnMs: 10 });
clearInterval(tick);
check('others get in between the turns', ticks >= 10, ticks);

mirror.close(); fs.rmSync(dir, { recursive: true, force: true });
console.log(`\nbillSnapshotJob: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
