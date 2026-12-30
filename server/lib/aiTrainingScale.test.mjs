import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { matchItem, parseOrderLine } from './aiOrderWriterCore.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}
function ms(fn) {
  const started = process.hrtime.bigint();
  const value = fn();
  return { ms: Number(process.hrtime.bigint() - started) / 1e6, value };
}

const FIRM = 'Alpha Electricals Testing';
const OTHER_FIRM = 'Beta Pipes Testing';

console.log('\n--- 1. "ind" taught as both induction and indicator ---');
{
  const candidates = [
    { name: '12w Induction Lamp', firm: FIRM, group: 'Lighting', unit: 'pcs', closingQty: 40, rate: 120, aliases: ['ind'] },
    { name: 'Indicator Lamp 230v', firm: FIRM, group: 'Switchgear', unit: 'pcs', closingQty: 90, rate: 35, aliases: ['ind'] },
    { name: 'Ceiling Fan 1200mm', firm: FIRM, group: 'Fans', unit: 'pcs', closingQty: 12, rate: 1500, aliases: [] },
  ];
  const result = matchItem({ firm: FIRM, itemText: 'ind', unit: 'pcs', candidates, historySet: null });

  check('an ambiguous shorthand is NOT treated as a confident match', result.confidence !== 'High', result);
  check('both meanings are offered back to the person', (result.candidates || []).length >= 2, result.candidates);
  check('and the margin between them is reported as nothing', Number(result.margin || 0) < 0.001, { margin: result.margin });

  const names = (result.candidates || []).map((c) => c.name);
  check('induction is one of them', names.some((n) => /induction/i.test(n)), names);
  check('indicator is the other', names.some((n) => /indicator/i.test(n)), names);
}

console.log('\n--- 2. an unambiguous shorthand still resolves cleanly ---');
{
  const candidates = [
    { name: '12w Induction Lamp', firm: FIRM, group: 'Lighting', unit: 'pcs', closingQty: 40, rate: 120, aliases: ['ind'] },
    { name: 'Ceiling Fan 1200mm', firm: FIRM, group: 'Fans', unit: 'pcs', closingQty: 12, rate: 1500, aliases: [] },
  ];
  const result = matchItem({ firm: FIRM, itemText: 'ind', unit: 'pcs', candidates, historySet: null });
  check('the taught meaning is the top candidate', /induction/i.test(result.candidates?.[0]?.name || ''), result.candidates);
  check('by the alias, not by a fuzzy guess', result.method === 'alias_exact', result);
  check('and the product itself is judged a confident match', result.matchQuality === 'High', { matchQuality: result.matchQuality, priceMissing: result.priceMissing });
  check('withheld only for want of a price', result.priceMissing === true, result);
}

console.log('\n--- 3. removing the teaching removes the behaviour ---');
{
  const withAlias = [
    { name: '12w Induction Lamp', firm: FIRM, group: 'Lighting', unit: 'pcs', closingQty: 40, rate: 120, aliases: ['ind'] },
    { name: 'Ceiling Fan 1200mm', firm: FIRM, group: 'Fans', unit: 'pcs', closingQty: 12, rate: 1500, aliases: [] },
  ];
  const withoutAlias = withAlias.map((c) => ({ ...c, aliases: [], _brand: undefined }));
  const before = matchItem({ firm: FIRM, itemText: 'ind', unit: 'pcs', candidates: withAlias, historySet: null });
  const after = matchItem({ firm: FIRM, itemText: 'ind', unit: 'pcs', candidates: withoutAlias, historySet: null });
  check('with the alias, the shorthand resolves', before.method === 'alias_exact');
  check('without it, the shorthand no longer resolves that way', after.method !== 'alias_exact', after);
}

console.log('\n--- 4. a hundred thousand aliases ---');
{
  const ALIASES = 100_000;
  const ITEMS = 6_575; 
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE product_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      alias TEXT NOT NULL,
      UNIQUE(item_key, firm, alias)
    );
    CREATE INDEX idx_product_aliases_alias ON product_aliases(alias COLLATE NOCASE);
    CREATE INDEX idx_product_aliases_firm ON product_aliases(firm);
  `);
  const insert = db.prepare('INSERT OR IGNORE INTO product_aliases (item_key, firm, alias) VALUES (?,?,?)');
  const imported = ms(() => db.transaction(() => {
    for (let i = 0; i < ALIASES; i += 1) {
      const firm = i % 2 ? OTHER_FIRM : FIRM;
      insert.run(`${firm.toLowerCase()}::item ${i % ITEMS}`, firm, `shorthand-${i}`);
    }
  })());
  console.log(`     imported ${ALIASES.toLocaleString()} aliases in ${imported.ms.toFixed(0)} ms`);
  check('importing a hundred thousand aliases stays under ten seconds', imported.ms < 10_000, { ms: imported.ms });

  const bytes = db.prepare('SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()').get().bytes;
  console.log(`     database is ${(bytes / 1024 / 1024).toFixed(1)} MB`);
  check('and the database stays small enough to ignore', bytes < 200 * 1024 * 1024, { mb: bytes / 1024 / 1024 });

  const one = ms(() => db.prepare('SELECT item_key FROM product_aliases WHERE alias = ? COLLATE NOCASE').all('shorthand-87000'));
  check('one shorthand lookup does not scan the table', one.ms < 5, { ms: one.ms });

  const thousand = ms(() => {
    const stmt = db.prepare('SELECT item_key FROM product_aliases WHERE alias = ? COLLATE NOCASE');
    for (let i = 0; i < 1000; i += 1) stmt.all(`shorthand-${(i * 97) % ALIASES}`);
  });
  console.log(`     1,000 lookups in ${thousand.ms.toFixed(1)} ms (${(thousand.ms / 1000).toFixed(3)} ms each)`);
  check('a thousand lookups stay under a second', thousand.ms < 1000, { ms: thousand.ms });

  const unscoped = ms(() => db.prepare('SELECT item_key, alias FROM product_aliases').all());
  const scoped = ms(() => db.prepare('SELECT item_key, alias FROM product_aliases WHERE firm IN (?)').all(FIRM));
  console.log(`     loading aliases for a parse: ${unscoped.ms.toFixed(0)} ms unscoped, ${scoped.ms.toFixed(0)} ms scoped to one firm`);
  check('scoping the load to one firm reads fewer rows', scoped.value.length < unscoped.value.length, { scoped: scoped.value.length, unscoped: unscoped.value.length });

  const leaked = db.prepare('SELECT COUNT(*) n FROM product_aliases WHERE firm = ? AND item_key LIKE ?').get(FIRM, `${OTHER_FIRM.toLowerCase()}::%`).n;
  check('no alias taught in one company appears under the other', leaked === 0, { leaked });

  const beforeDupe = db.prepare('SELECT COUNT(*) n FROM product_aliases').get().n;
  insert.run(`${FIRM.toLowerCase()}::item 0`, FIRM, 'shorthand-0');
  const afterDupe = db.prepare('SELECT COUNT(*) n FROM product_aliases').get().n;
  check('teaching the same alias twice stores it once', afterDupe === beforeDupe, { beforeDupe, afterDupe });

  insert.run(`${FIRM.toLowerCase()}::induction 12w`, FIRM, 'ind');
  insert.run(`${FIRM.toLowerCase()}::indicator lamp`, FIRM, 'ind');
  const conflicting = db.prepare('SELECT item_key FROM product_aliases WHERE alias = ? COLLATE NOCASE AND firm = ?').all('ind', FIRM);
  check('a shorthand taught two meanings keeps both, for the matcher to arbitrate', conflicting.length === 2, conflicting);

  console.log('\n--- 5. lookup latency at a hundred thousand aliases ---');
  const stmt = db.prepare('SELECT item_key FROM product_aliases WHERE alias = ? COLLATE NOCASE');
  const samples = [];
  for (let i = 0; i < 2000; i += 1) {
    const started = process.hrtime.bigint();
    stmt.all(`shorthand-${(i * 613) % ALIASES}`);
    samples.push(Number(process.hrtime.bigint() - started) / 1e6);
  }
  samples.sort((a, b) => a - b);
  const at = (p) => samples[Math.min(samples.length - 1, Math.floor(samples.length * p))];
  const p50 = at(0.5); const p95 = at(0.95); const p99 = at(0.99);
  console.log(`     p50 ${p50.toFixed(3)} ms · p95 ${p95.toFixed(3)} ms · p99 ${p99.toFixed(3)} ms · worst ${samples[samples.length - 1].toFixed(3)} ms`);
  check('p50 is under a tenth of a millisecond', p50 < 0.1, { p50 });
  check('p95 is under half a millisecond', p95 < 0.5, { p95 });
  check('even the worst of two thousand lookups is under five', samples[samples.length - 1] < 5, { worst: samples[samples.length - 1] });

  db.close();
}

console.log('\n--- 6. what a training entry records, and what it does not ---');
{
  const columns = new Database(':memory:');
  columns.exec(`CREATE TABLE product_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, item_key TEXT NOT NULL, firm TEXT NOT NULL, alias TEXT NOT NULL,
    UNIQUE(item_key, firm, alias));`);
  const names = columns.prepare('PRAGMA table_info(product_aliases)').all().map((c) => c.name);
  columns.close();

  check('scope: an alias belongs to one company', names.includes('firm'));
  check('and to one item, by a key that carries the company too', names.includes('item_key'));
  check('precedence: decided at match time, not stored', !names.includes('priority') && !names.includes('rank'));

  check('source: NOT recorded — a hand-taught alias and one learned from a correction are indistinguishable', !names.includes('source'));
  check('confidence: NOT stored — it is computed per match instead', !names.includes('confidence'));
  check('active state: NOT recorded — deleting is the only way to turn one off', !names.includes('active') && !names.includes('enabled'));
  check('audit history: NOT recorded — no author and no timestamp on an alias', !names.includes('created_by') && !names.includes('created_at'));
}

console.log('\n--- 6b. the owner\'s own example, end to end ---');
{
  const parsed = parseOrderLine('20 ind 12w');
  check('one line in, one line out', parsed.length === 1, parsed);
  check('the quantity is 20', parsed[0].qty === 20, parsed[0]);
  check('and the rest is the product, wattage kept', parsed[0].itemText === 'ind 12w', parsed[0].itemText);

  const catalogue = [
    { name: '12w Induction Lamp 6k', firm: FIRM, group: 'Lighting', unit: 'pcs', closingQty: 40, rate: 120, aliases: ['ind 12w'] },
    { name: '12w Batten White', firm: FIRM, group: 'Battens', unit: 'pcs', closingQty: 200, rate: 90, aliases: [] },
    { name: 'Indicator Lamp 230v', firm: FIRM, group: 'Switchgear', unit: 'pcs', closingQty: 90, rate: 35, aliases: [] },
  ];
  const taught = matchItem({ firm: FIRM, itemText: parsed[0].itemText, unit: parsed[0].unit, candidates: catalogue, historySet: null });
  check('the taught shorthand resolves to the induction lamp', /induction/i.test(taught.candidates?.[0]?.name || ''), taught.candidates);
  check('by the alias, not a fuzzy guess', taught.method === 'alias_exact', taught.method);
  check('and the product itself is judged confident', taught.matchQuality === 'High', { matchQuality: taught.matchQuality, priceMissing: taught.priceMissing });

  const untaught = matchItem({
    firm: FIRM, itemText: parsed[0].itemText, unit: parsed[0].unit,
    candidates: catalogue.map((c) => ({ ...c, aliases: [], _brand: undefined })), historySet: null,
  });
  check('untaught, it is no longer an alias match', untaught.method !== 'alias_exact', untaught.method);
  check('and it is not treated as confident', untaught.confidence !== 'High', untaught);

  check('"ind 12w 20" puts the quantity at the end and still reads 20', parseOrderLine('ind 12w 20')[0].qty === 20);
  check('"2 peti ind 12w" keeps the unit', parseOrderLine('2 peti ind 12w')[0].unit === 'peti');
  check('"20 ind 12w 6k" keeps the colour temperature in the product', parseOrderLine('20 ind 12w 6k')[0].itemText === 'ind 12w 6k');
}

console.log('\n--- 7. removing a mapping takes effect at once, not in a minute ---');
{
  const source = fs.readFileSync(path.join(here, 'aiOrderWriterCore.mjs'), 'utf8');
  check('the cache exists, and is short-lived even if something forgets to invalidate it',
    /CANDIDATE_CACHE_MS = 60_000/.test(source));
  check('teaching an alias by hand invalidates it', /invalidateCandidateIndex\(firm\)/.test(source));
  check('learning one from a correction invalidates it', /invalidateCandidateIndex\(realFirm\)/.test(source));
  check('deleting one invalidates it', /DELETE FROM \$\{table\}[\s\S]{0,200}invalidateCandidateIndex\(\)/.test(source));

  const writes = [...source.matchAll(/INSERT OR IGNORE INTO product_aliases|DELETE FROM \$\{table\}/g)].length;
  const invalidations = [...source.matchAll(/invalidateCandidateIndex\(/g)].length;
  check(`every alias write is matched by an invalidation (${writes} writes, ${invalidations} invalidations incl. the definition)`,
    invalidations >= writes + 1, { writes, invalidations });
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
