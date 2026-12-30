import fs from 'node:fs';
import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Perm from './permissions.mjs';
import * as AiWriter from './aiOrderWriterCore.mjs';
import { openMetaDb } from './metaDb.mjs';
import { listCompanies } from './warehouse.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
const db = () => openMetaDb();

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail).slice(0, 400)); }
}

const src = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const route = src.split('\n').find((l) => l.startsWith("app.post('/api/ai-training/alias',")) || '';
check('the alias route admits manageUsers OR approveOrders', /requireAnyPerm\('manageUsers', 'approveOrders'\)/.test(route), route.slice(0, 120));

const admits = (user) => user.role === 'Admin' || ['manageUsers', 'approveOrders'].some((c) => Perm.can(user, c));
check('an Accountant may save to bot memory', admits({ id: 1, role: 'Accountant', firmAccess: [] }));
check('a Salesman may not', !admits({ id: 2, role: 'Salesman', firmAccess: [] }));
check('nor a Senior Salesman', !admits({ id: 3, role: 'Senior Salesman', firmAccess: [] }));
check('an Admin still may', admits({ id: 4, role: 'Admin', firmAccess: [] }));

const firm = listCompanies().companies?.[0]?.name;
const wh = resolveWarehouses(firm).find((w) => w.firm === firm || w.name === firm) || resolveWarehouses(firm)[0];
const item = wh?.stockSummary?.[0]?.name;
check('found a synced product to teach', !!item, { firm, item });
if (item) {
  const alias = `zz test alias ${Date.now()}`;
  const r = AiWriter.addManualAlias({ firm, alias, itemName: item, author: 'Test Accountant' });
  check('the alias is saved', r.ok === true, r);
  const row = db().prepare('SELECT created_by, created_at FROM product_aliases WHERE alias = ?').get(r.alias || alias);
  check('with who taught it', row?.created_by === 'Test Accountant' && !!row?.created_at, row);
  db().prepare('DELETE FROM product_aliases WHERE alias = ?').run(r.alias || alias);
}

console.log(`\naliasPermission: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
