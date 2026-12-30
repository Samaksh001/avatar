import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KNOWN_PAGES } from './knownPages.mjs';

const nav = fs.readFileSync(new URL('../../src/app/nav.ts', import.meta.url), 'utf8');
const menu = [...new Set([...nav.matchAll(/to: '([^']+)'/g)].map((m) => m[1]))];
assert.ok(menu.length > 50, 'the menu was read');
assert.deepEqual(menu.filter((p) => !KNOWN_PAGES.has(p)), [], 'a page in the menu is missing in server/lib/knownPages.mjs: add it there');
assert.ok(!KNOWN_PAGES.has('/nonsense'));
console.log('known pages: 3 checks passed');
