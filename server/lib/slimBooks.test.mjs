import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { copyWithoutRaw, heavyColumn } from './slimBooksCore.mjs';

process.env.AVATAR_SLIM_BOOKS = '1';
const { slimCopyFor, makeSlimCopy, slimFilesFor } = await import('./slimBooks.mjs');

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } };

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'slim-books-'));
const dir = path.join(root, 'mirrors', 'Alpha Electricals 15');
fs.mkdirSync(dir, { recursive: true });
const source = path.join(dir, 'avatar-sync.db');
const db = new Database(source);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE vouchers (id INTEGER PRIMARY KEY, voucher_date TEXT, voucher_number TEXT, amount REAL, raw_json TEXT, external_key TEXT, big INTEGER);
  CREATE INDEX idx_v_date ON vouchers(voucher_date);
  CREATE TABLE sync_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT, details_json TEXT);
  CREATE TABLE tally_entity_snapshots (id INTEGER PRIMARY KEY, entity_type TEXT, raw_xml TEXT, parsed_json TEXT, raw_count INTEGER);
  CREATE TABLE notes (k TEXT PRIMARY KEY, v BLOB) WITHOUT ROWID;
`);
const ins = db.prepare('INSERT INTO vouchers (voucher_date, voucher_number, amount, raw_json, external_key, big) VALUES (?,?,?,?,?,?)');
db.transaction(() => { for (let i = 0; i < 5000; i++) ins.run(`2025${String(1 + (i % 12)).padStart(2, '0')}01`, `SE/${i}`, i * 1.5, 'x'.repeat(2000), `ek-${i}`, i === 7 ? 9007199254740993n : i); })();
db.prepare('INSERT INTO sync_runs (status, details_json) VALUES (?, ?)').run('completed', '{"vouchers":5000}');
db.prepare('INSERT INTO tally_entity_snapshots (entity_type, raw_xml, parsed_json, raw_count) VALUES (?,?,?,?)').run('vouchers', '<ENVELOPE/>'.repeat(500), '{}', 5000);
db.prepare('INSERT INTO notes (k, v) VALUES (?, ?)').run('a', Buffer.from([1, 2, 3]));
db.close();

check('raw_json and stored Tally answers are left out; details_json stays', heavyColumn('vouchers', 'raw_json') && heavyColumn('tally_entity_snapshots', 'raw_xml') && !heavyColumn('sync_runs', 'details_json') && !heavyColumn('vouchers', 'external_key'));

const dest = path.join(root, 'copy.db');
const r = copyWithoutRaw(source, dest, { batch: 700 });
const c = new Database(dest, { readonly: true });
check('every row is copied', r.tables.vouchers === 5000 && c.prepare('SELECT count(*) n FROM vouchers').get().n === 5000, r.tables);
check('raw_json is empty in the copy', c.prepare('SELECT count(*) n FROM vouchers WHERE raw_json IS NOT NULL').get().n === 0);
const v = c.prepare("SELECT voucher_date, voucher_number, amount, external_key FROM vouchers WHERE voucher_number = 'SE/4321'").get();
check('every other value is the same', v && v.voucher_date === '20250201' && v.amount === 4321 * 1.5 && v.external_key === 'ek-4321', v);
check('a number past 2^53 is copied exactly', c.prepare('SELECT big FROM vouchers WHERE voucher_number = ?').safeIntegers(true).get('SE/7').big === 9007199254740993n);
check('the sync run keeps its details', c.prepare('SELECT details_json d FROM sync_runs').get().d === '{"vouchers":5000}');
const snap = c.prepare('SELECT raw_xml, parsed_json, raw_count FROM tally_entity_snapshots').get();
check('stored Tally answers are emptied, their counts kept', snap.raw_xml === null && snap.parsed_json === null && snap.raw_count === 5000, snap);
check('blobs and WITHOUT ROWID tables come across', Buffer.compare(c.prepare("SELECT v FROM notes WHERE k = 'a'").get().v, Buffer.from([1, 2, 3])) === 0);
check('the indexes are made again', !!c.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_v_date'").get());
check('the copy is much smaller than the mirror', r.slimSize < fs.statSync(source).size / 3, { slim: r.slimSize, source: fs.statSync(source).size });
c.close();
check('nothing is left half-written', !fs.existsSync(`${dest}.part`));

const meta = { key: 'Alpha Electricals 15', name: 'Alpha Electricals 15', dbPath: source };
check('no copy yet: the mirror is read', slimCopyFor(meta) === null);
const m = await makeSlimCopy(meta);
const files = slimFilesFor(meta);
check('the copy sits in the hidden folder beside the mirrors', files.dir === path.join(root, 'mirrors', '.slim-books') && fs.existsSync(files.db) && fs.existsSync(files.manifest));
check('the manifest records the mirror it came from', m.source.size === fs.statSync(source).size && m.rows === 5003 && m.company === 'Alpha Electricals 15', m);
check('the same mirror: built from the copy', slimCopyFor(meta) === files.db);
const later = new Date(Date.now() + 60_000);
fs.utimesSync(source, later, later);
check('a changed mirror: the mirror is read again', slimCopyFor(meta) === null);
process.env.AVATAR_SLIM_BOOKS = '0';
check('switched off: never used', slimCopyFor(meta) === null);

fs.rmSync(root, { recursive: true, force: true });
console.log(`\nslimBooks: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
