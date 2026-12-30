import Database from 'better-sqlite3';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';
import { withScopedWarehouse } from './warehouseRuntime.mjs';
import { normName } from './util.mjs';

const FILE = join(mkdtempSync(join(tmpdir(), 'selling-rate-')), 'meta.db');
configureLocalMetaDb(() => new Database(FILE));
const mem = new Database(FILE);
const { catalogRows } = await import('./orderCatalog.mjs');
const { stockItemSearch } = await import('./orderManagement.mjs');
const { buildCandidateIndex, matchItem, getManualTrainingContext } = await import('./aiOrderWriterCore.mjs');
const PricingStore = await import('./pricing/pricingStore.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const COST = 73.5;
const item = (name) => ({ name, group: 'Panels', category: '', openingQty: 0, openingVal: 0, inwardQty: 0, inwardVal: 0, outwardQty: 0, outwardVal: 0, closingQty: 12, closingVal: 12 * COST, rate: COST, firm: 'Cost Test Co' });
const meta = (name) => [normName(name), { name, unit: 'PCS', aliases: '', standardRate: 70, parentStockGroup: 'Lights', directStockGroup: 'Panels', rootStockGroup: 'Avatar', stockGroupPath: 'Avatar > Lights > Panels', soldQty: 1, lastSaleDate: '20261201' }];
const LISTED = '45070 Listed Panel 8W', UNLISTED = '45999 Unlisted Panel 15W';
const wh = {
  key: 'cost-test', name: 'Cost Test Co', firm: 'Cost Test Co', lastSyncedAt: '2026-12-09T00:00:00Z',
  ledgers: new Map(), itemPriceLevelRate: new Map(), items: [], vouchers: [], godowns: [], godownStock: new Map(),
  stockHier: { resolve: () => ({}), chain: () => [] },
  stockSummary: [item(LISTED), item(UNLISTED)], itemMeta: new Map([meta(LISTED), meta(UNLISTED)]),
};

PricingStore.listActiveVersions('__combined__'); getManualTrainingContext({ firm: 'Cost Test Co' }); 
const cols = (t) => mem.prepare(`PRAGMA table_info("${t}")`).all();
function put(table, values) {
  const row = {};
  for (const c of cols(table)) if (c.notnull && c.dflt_value == null && !c.pk) row[c.name] = /INT|REAL|NUM/i.test(c.type) ? 0 : 'x';
  Object.assign(row, values);
  const keys = Object.keys(row);
  return Number(mem.prepare(`INSERT INTO "${table}" (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k])).lastInsertRowid);
}
const version = put('pricing_versions', { firm: '__combined__', status: 'Active' });
put('pricing_rows', { version_id: version, imported_name: LISTED, matched_tally_name: LISTED, selling_price: 120 });

withScopedWarehouse(wh, () => {
  console.log('The order catalogue');
  const rows = catalogRows('Cost Test Co');
  const by = (n) => rows.find((r) => r.name === n);
  check('both products are listed', rows.length === 2, rows.map((r) => r.name));
  check('a product on the price list shows its selling price, less the 18% GST that is in the list', by(LISTED)?.rate === Math.round((120 / 1.18) * 100) / 100, by(LISTED));
  check('a product with no selling price has no rate: not the cost, not 0', by(UNLISTED)?.rate === null, by(UNLISTED));

  console.log('The product search every login asks');
  const found = stockItemSearch({ firm: 'Cost Test Co', search: 'panel' }).rows;
  check('it finds both, with their stock', found.length === 2 && found.every((r) => r.closingQty === 12), found);
  check('no row carries the cost', found.every((r) => !('rate' in r)) && !JSON.stringify(found).includes(String(COST)), found);

  console.log('The order writer');
  check('its product list carries no cost', !JSON.stringify(buildCandidateIndex('Cost Test Co')).includes(String(COST)));
  const m = matchItem({ firm: 'Cost Test Co', itemText: '45999 unlisted panel 15w', unit: 'pcs' });
  check('a matched product carries no cost, and is marked as having no price', m.candidates?.[0]?.name === UNLISTED && !JSON.stringify(m).includes(String(COST)) && m.priceMissing === true, m);
});

const tools = readFileSync(new URL('./whatsappTools.mjs', import.meta.url), 'utf8');
check('a WhatsApp order line has no stock-rate fallback', !/stock_summary_rate_fallback|matched\?\.rate/.test(tools));

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
