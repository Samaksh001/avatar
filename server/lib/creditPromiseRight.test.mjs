import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asksCreditRight } from './readAccess.mjs';

// A dispatcher could not read promises, yet could save one, and the answer told him what the shop owes.
assert.equal(asksCreditRight('POST', '/promises'), true);
assert.equal(asksCreditRight('POST', '/Promises/'), true);
assert.equal(asksCreditRight('POST', '/promises/12/status'), true);
assert.equal(asksCreditRight('GET', '/overview'), true);
assert.equal(asksCreditRight('POST', '/settings'), false); // has its own check
assert.equal(asksCreditRight('POST', '/promisesx'), false);
const index = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const guard = index.indexOf('ReadAccess.asksCreditRight(req.method, req.path)');
assert.ok(guard > 0 && guard < index.indexOf("app.post('/api/credit-control/promises'"), 'the check runs before the promise is saved');
console.log('creditPromiseRight: ok');
