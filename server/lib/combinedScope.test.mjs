import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const SRC = join(ROOT, 'src');
const RULES = join(SRC, 'app', 'firmScopeRules.ts');

const rules = await (async () => {
  const js = ts.transpileModule(readFileSync(RULES, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  }).outputText.replace(/(from\s+['"])(\.\.?\/[^'"]+\.mjs)/g, (_, before, file) => before + new URL(file, pathToFileURL(RULES)).href);
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
})();

const {
  COMBINED, concreteFirmAccess, localCombinedEligible, accessibleFirms,
  firmOptions, resolveFirmSelection, allFirmsScope, namedFirmOptions,
  resolveNamedFirmSelection,
} = rules;

const ALPHA = { key: 'alphademo2', name: 'Alpha Electricals Testing' };
const BETA = { key: 'betademo2', name: 'Beta Pipes Testing' };
const BOTH = [ALPHA, BETA];

const owner = { role: 'Admin', firmAccess: ['alphademo2', 'betademo2'] };
const salesman = { role: 'Salesman', firmAccess: ['alphademo2'] };
const unbridged = { role: 'Admin', firmAccess: [] };

test('the local rule is the local server rule, not a third one', () => {
  assert.equal(localCombinedEligible({ role: 'Admin' }, null), true);
  assert.equal(localCombinedEligible({ role: 'Salesman' }, { viewAllFirms: true }), true);
  assert.equal(localCombinedEligible({ role: 'Salesman' }, { viewAllFirms: false }), false);
  assert.equal(localCombinedEligible({ role: 'Salesman' }, null), false);
  assert.equal(localCombinedEligible({ role: 'Salesman', firmAccess: ['a', 'b'] }, null), false);
  assert.equal(localCombinedEligible(null, { viewAllFirms: true }), false);
  assert.equal(localCombinedEligible({ role: 'Accountant', firmAccess: ['alphademo2', 'betademo2'], seesAllFirms: true }, { viewAllFirms: true }), true);
  assert.equal(localCombinedEligible({ role: 'Salesman', firmAccess: ['alphademo2', 'betademo2'], seesAllFirms: true }, { viewAllFirms: false }), false);
  assert.equal(localCombinedEligible({ role: 'Accountant', firmAccess: ['alphademo2'] }, { viewAllFirms: true }), false);
  assert.equal(localCombinedEligible({ role: 'Accountant', firmAccess: [] }, { viewAllFirms: true }), true);
  assert.equal(localCombinedEligible({ role: 'Accountant', firmAccess: [COMBINED] }, { viewAllFirms: true }), true);
  assert.equal(localCombinedEligible({ role: 'Admin', firmAccess: ['alphademo2'] }, null), true);
});

test('the sentinel is never mistaken for a company key', () => {
  assert.deepEqual(concreteFirmAccess({ firmAccess: ['alphademo2', COMBINED] }), ['alphademo2']);
  assert.deepEqual(concreteFirmAccess({ firmAccess: [COMBINED] }), []);
  assert.deepEqual(concreteFirmAccess(null), []);
  assert.deepEqual(concreteFirmAccess({ firmAccess: ['alphademo2', '', null] }), ['alphademo2']);
});

test('a restricted account is offered only the firms it holds, and no Combined', () => {
  const options = firmOptions(BOTH, salesman, false);
  assert.deepEqual(options.map((o) => o.key), ['alphademo2']);
  assert.ok(!options.some((o) => o.key === COMBINED), 'Combined was offered to an account that cannot use it');
});

test('an entitled account is offered Combined exactly once', () => {
  const withSentinel = [...BOTH, { key: COMBINED, name: 'Combined' }];
  const options = firmOptions(withSentinel, owner, true);
  assert.equal(options.filter((o) => o.key === COMBINED).length, 1);
  assert.deepEqual(options.map((o) => o.key), [COMBINED, 'alphademo2', 'betademo2']);
});

test('an account with no explicit grant keeps whatever the server hands it', () => {
  assert.deepEqual(accessibleFirms(BOTH, unbridged, false).map((c) => c.key), ['alphademo2', 'betademo2']);
});

test('a persisted Combined from a more privileged session is corrected, not sent', () => {
  const options = firmOptions(BOTH, salesman, false);
  assert.equal(resolveFirmSelection(COMBINED, options), 'alphademo2');
});

test('a firm the account has lost access to is corrected too', () => {
  const options = firmOptions(BOTH, salesman, false);
  assert.equal(resolveFirmSelection('betademo2', options), 'alphademo2');
});

test('a legitimate selection is left exactly as it is', () => {
  assert.equal(resolveFirmSelection('betademo2', firmOptions(BOTH, owner, true)), 'betademo2');
  assert.equal(resolveFirmSelection(COMBINED, firmOptions(BOTH, owner, true)), COMBINED);
  assert.equal(resolveFirmSelection('alphademo2', firmOptions(BOTH, salesman, false)), 'alphademo2');
});

test('an empty company list is left alone rather than guessed at', () => {
  assert.equal(resolveFirmSelection(COMBINED, []), COMBINED);
  assert.equal(resolveFirmSelection('alphademo2', []), 'alphademo2');
});

test('"all firms" means Combined only where the backend would honour it', () => {
  assert.equal(allFirmsScope(COMBINED, firmOptions(BOTH, owner, true), true), COMBINED);
  assert.equal(allFirmsScope(COMBINED, firmOptions(BOTH, salesman, false), false), 'alphademo2');
  assert.equal(allFirmsScope('alphademo2', firmOptions(BOTH, salesman, false), false), 'alphademo2');
});

test('the same rule, spelled by display name, gives the same answer', () => {
  assert.deepEqual(namedFirmOptions(BOTH, salesman, false).map((o) => o.key), ['Alpha Electricals Testing']);
  assert.equal(resolveNamedFirmSelection(COMBINED, BOTH, salesman, false), 'Alpha Electricals Testing');
  assert.equal(resolveNamedFirmSelection(COMBINED, BOTH, owner, true), COMBINED);
  assert.equal(resolveNamedFirmSelection('Beta Pipes Testing', BOTH, owner, true), 'Beta Pipes Testing');
});

test('Combined is never granted by this file to an account the server refused', () => {
  for (const user of [salesman, unbridged, null]) {
    for (const selection of [COMBINED, 'alphademo2', 'nonsense', '']) {
      const resolved = resolveFirmSelection(selection, firmOptions(BOTH, user, false));
      assert.notEqual(resolved, COMBINED, `resolved ${selection} to Combined for an ineligible session`);
    }
  }
});


function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p);
  }
  return out;
}

const ALLOWED = new Map([
  ['src/app/firmScopeRules.ts', 'defines the rule'],
  ['src/app/firmScope.ts', 'the React layer over the rule'],
  ['src/app/firmScopeSync.ts', 'keeps the store to the rule'],
  ['src/app/store.ts', 'the selected firm lives here; its default is corrected by firmScopeSync'],
  ['src/app/CloudApp.tsx', 'appends the sentinel to the company list only when the cloud says the session is eligible'],
  ['src/pages/CloudCompanySelect.tsx', 'offers Combined only when enrichedUser.legacy.combinedEligible'],
  ['src/types/index.ts', 'type documentation'],
]);

const RESOLVED_LOCAL_STATE = new Set([
  'src/pages/accountConfirmation/CampaignsPage.tsx',
  'src/pages/accountConfirmation/ReconciliationQueuePage.tsx',
  'src/pages/retailerPrestige/RetailerPrestigePage.tsx',
]);

test('no screen hardcodes the Combined sentinel as a scope it sends', () => {
  const offenders = [];
  for (const file of walk(SRC)) {
    const rel = relative(ROOT, file).split('\\').join('/');
    if (ALLOWED.has(rel)) continue;
    const source = readFileSync(file, 'utf8');
    for (const [i, line] of source.split('\n').entries()) {
      const stripped = line.replace(/\/\/.*$/, '');
      if (!stripped.includes('__combined__')) continue;
      if (/[=!]==?\s*['"]__combined__['"]/.test(stripped)) continue;
      if (/['"]__combined__['"]\s*[=!]==?/.test(stripped)) continue;
      if (RESOLVED_LOCAL_STATE.has(rel) && /useState\(['"]__combined__['"]\)/.test(stripped)) continue;
      if (/\bcombinedEligible \? ['"]__combined__['"] :/.test(stripped)) continue;
      offenders.push(`${rel}:${i + 1}  ${line.trim().slice(0, 120)}`);
    }
  }
  assert.deepEqual(offenders, [], `these send '__combined__' without asking whether the session may:\n  ${offenders.join('\n  ')}`);
});

test('both firm pickers go through the shared rule', () => {
  const topbar = readFileSync(join(SRC, 'components', 'layout', 'Topbar.tsx'), 'utf8');
  const shell = readFileSync(join(SRC, 'mobile', 'shell.tsx'), 'utf8');
  for (const [name, source] of [['Topbar.tsx', topbar], ['mobile/shell.tsx', shell]]) {
    assert.ok(/useFirmOptions\(/.test(source), `${name} builds its own firm list instead of using the rule`);
  }
});

test('the scope sync is actually installed', () => {
  const app = readFileSync(join(SRC, 'app', 'App.tsx'), 'utf8');
  assert.ok(/installFirmScopeSync\(\)/.test(app), 'App.tsx never installs the firm-scope sync');
});
