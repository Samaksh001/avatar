import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DATA_ROOT } from '../appPaths.mjs';
import { loadSettings } from '../config.mjs';
import { assertTestEnvironment } from './testEnvironmentGuard.mjs';

/** For tests only: Tally lets one order number be used again. Adds two such orders to each copied company. */
export function repeatOrderNumbers() {
  assertTestEnvironment();
  const books = path.resolve(loadSettings().dataPath);
  if (!books.toLowerCase().startsWith(path.resolve(DATA_ROOT).toLowerCase() + path.sep)) throw new Error(`Not the test copy of the books: ${books}`);
  for (const company of fs.readdirSync(books)) {
    const file = path.join(books, company, 'avatar-sync.db');
    if (!fs.existsSync(file)) continue;
    const db = new Database(file, { fileMustExist: true });
    const add = (table, row) => { const { id, ...r } = row; const k = Object.keys(r); db.prepare(`INSERT INTO ${table} (${k.join()}) VALUES (${k.map((x) => `@${x}`).join()})`).run(r); };
    try {
      const [first, other] = db.prepare('SELECT * FROM sales_orders ORDER BY id LIMIT 2').all();
      if (!other) throw new Error(`${company} has too few sales orders`);
      const lines = db.prepare('SELECT * FROM sales_order_items WHERE sales_order_external_key = ? ORDER BY line_index').all(first.external_key);
      const wanted = [{ party: first.party_ledger_name, n: lines.length + 1 }, { party: other.party_ledger_name, n: lines.length + 2 }];
      wanted.forEach(({ party, n }, i) => {
        const mark = `again-${i + 1}`, key = `${first.external_key}|${mark}`;
        const own = Array.from({ length: n }, (_, j) => lines[j % lines.length]);
        const amount = own.reduce((sum, l) => sum + Number(l.amount), 0).toFixed(2);
        add('sales_orders', { ...first, party_ledger_name: party, amount, external_key: key, tally_guid: `${first.tally_guid}-${mark}`, tally_master_id: `${first.tally_master_id}${i + 1}` });
        own.forEach((l, j) => add('sales_order_items', { ...l, line_index: j, sales_order_external_key: key, external_key: `${key}|${j}`, tally_guid: `${l.tally_guid}-${mark}-${j}` }));
      });
    } finally { db.close(); }
  }
}
