import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

// Under the test runner the data folder is already chosen, so this test points that folder's settings at its own companies.
const root = process.env.AVATAR_UNDER_TEST ? process.env.AVATAR_DATA_ROOT : fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-looks-'));
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-looks-books-'));
process.env.AVATAR_DATA_ROOT = root;
let pass = 0; const fails = [];
const check = (name, ok, extra) => { if (ok) { pass++; console.log(`  PASS ${name}`); } else { fails.push(name); console.log(`  FAIL ${name}`, extra ?? ''); } };
const rate = (level, n) => ({ PRICELEVEL: level, DATE: '20260401', 'PRICELEVELLIST.LIST': { RATE: `${n}.00/pcs` } });
function company(key, items) {
  fs.mkdirSync(path.join(data, key), { recursive: true });
  fs.writeFileSync(path.join(data, key, 'company.json'), JSON.stringify({ companyName: `${key} Co` }));
  const db = new Database(path.join(data, key, 'avatar-sync.db'));
  db.exec('CREATE TABLE price_levels (price_level_name TEXT); CREATE TABLE stock_items (item_name TEXT, raw_json TEXT, is_deleted INTEGER DEFAULT 0)');
  db.prepare('INSERT INTO price_levels VALUES (?)').run('Shop');
  for (let i = 0; i < items; i++) db.prepare('INSERT INTO stock_items (item_name, raw_json) VALUES (?, ?)').run(`Item ${i}`, JSON.stringify({ 'FULLPRICELIST.LIST': [rate('Shop', i + 1)] }));
  db.close();
}
company('A', 300); company('B', 1);
const settingsFile = path.join(root, 'settings.json');
const settingsWere = fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile) : null;
fs.writeFileSync(settingsFile, JSON.stringify({ dataPath: data }));
process.on('exit', () => { if (settingsWere) fs.writeFileSync(settingsFile, settingsWere); });

let calls = 0;
for (const name of ['readdirSync', 'existsSync', 'readFileSync', 'statSync']) { const was = fs[name]; fs[name] = function counted(...args) { if (String(args[0]).startsWith(data)) calls++; return was.apply(this, args); }; }
const count = (fn) => { calls = 0; const out = fn(); return { out, calls }; };
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

const { loadSettings } = await import('../config.mjs');
check('this test reads its own folder', loadSettings().dataPath === data, loadSettings());
const Warehouse = await import('./warehouse.mjs');
const names = () => Warehouse.listCompanies().companies.map((c) => c.name).sort().join(', ');

console.log('\n--- scripts and tests: every call looks ---');
check('a company added now is there at once', names() === 'A Co, B Co' && (company('C', 1), names() === 'A Co, B Co, C Co'), names());

console.log('\n--- the server: one look a second ---');
Warehouse.setBackgroundFirstLoad(true);
await wait(1100);
const first = count(names);
const many = count(() => { let last; for (let i = 0; i < 200; i++) last = names(); return last; });
check('200 more calls read the folder at most once more', first.calls > 0 && many.calls <= first.calls && many.out === first.out, { first: first.calls, many: many.calls });
Warehouse.listCompanies().companies[0].name = 'changed by a caller';
check('a caller cannot change the list for the others', names() === 'A Co, B Co, C Co', names());
company('D', 1);
await wait(1100);
check('a new company shows within about a second', names() === 'A Co, B Co, C Co, D Co', names());

console.log('\n--- price levels, item by item ---');
const Prices = await import('./pricing/priceLevels.mjs');
check('the rates are read', Prices.getItemPriceAtLevel({ firm: 'A', itemName: 'Item 4', priceLevel: 'shop' })?.rate === 5);
const each = count(() => Array.from({ length: 300 }, (_, i) => Prices.getItemPriceAtLevel({ firm: 'A', itemName: `Item ${i}`, priceLevel: 'Shop' })?.rate));
check('300 items: right rates, the folder read at most once more', each.out.every((r, i) => r === i + 1) && each.calls <= 20, each.calls);
const reader = Prices.itemPricesReader('A');
check('the list reader gives the same rates', Array.from({ length: 300 }, (_, i) => i).every((i) => reader(`Item ${i}`)[0].rate === Prices.itemPrices({ firm: 'A', itemName: `Item ${i}` })[0].rate));
check('another company has its own rates', Prices.itemPrices({ firm: 'B', itemName: 'Item 0' })[0].rate === 1 && Prices.itemPrices({ firm: 'B', itemName: 'Item 4' }).length === 0);

console.log(`\ncompanyFolderLooks: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
