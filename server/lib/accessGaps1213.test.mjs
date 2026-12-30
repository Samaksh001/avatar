import fs from 'node:fs';
import { shopHits } from './globalSearch.mjs';

let failed = 0;
const check = (name, ok, got) => { if (ok) console.log(`  PASS ${name}`); else { failed++; console.log(`  FAIL ${name}${got === undefined ? '' : ` -> ${JSON.stringify(got).slice(0, 400)}`}`); } };
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const index = read('../index.mjs');

console.log('\nQ2: search hits');
const hit = (id, salesman, mobile, shop = true) => ({ id, title: `Shop ${id}`, firm: 'K', shop, salesman, city: 'Town', group: salesman, mobile });
const found = [hit('a', 'OTHER', '9000000001'), hit('b', 'MINE', '9000000002'), hit('c', 'OTHER', '')];
const mineOnly = (rows) => rows.filter((r) => r.salesman === 'MINE');
const asSalesman = shopHits(found, mineOnly);
check('his own shop comes first and keeps its phone number', asSalesman[0].id === 'b' && /9000000002/.test(asSalesman[0].subtitle), asSalesman[0]);
check('another salesman\'s shop still shows by name and town', asSalesman.some((r) => r.id === 'a' && r.title === 'Shop a' && /Town/.test(r.subtitle)), asSalesman);
check('...but without its phone number', !JSON.stringify(asSalesman.filter((r) => r.id !== 'b')).includes('9000000001'), asSalesman);
check('no helper fields ride along', asSalesman.every((r) => !('mobile' in r) && !('salesman' in r) && !('shop' in r) && !('city' in r)), asSalesman[0]);
const asOffice = shopHits([hit('x', 'OTHER', '9000000003', false), ...found], null);
check('the office sees every phone number, real shops first', asOffice[0].id === 'a' && /9000000001/.test(asOffice[0].subtitle) && asOffice[asOffice.length - 1].id === 'x', asOffice);
check('eight hits at most', shopHits(Array.from({ length: 20 }, (_, i) => hit(String(i), 'OTHER', '')), null).length === 8);
check('the search route hands in the firm rule and the own-shop rule', /Search\.globalSearch\(\{[^\n]*keepRows: keepOwnRows\(req\)[^\n]*opensFirm/.test(index));

console.log('\nQ1: one shop\'s papers');
check('statement and reconciliation go through one door', /app\.get\('\/api\/ledger-statement', shopPapersGate,/.test(index) && /app\.get\('\/api\/reconciliation', shopPapersGate,/.test(index));
check('that door is the visit-scope shop rule', /function shopPapersGate[\s\S]{0,200}VisitScope\.mayReadStatement/.test(index));

console.log('\nOne own-rows rule');
check('wrapScoped cuts with keepOwnRows, not its own copy', /const wrapScoped = [^\n]*keepOf = keepOwnRows[\s\S]{0,120}const keep = keepOf\(req\)/.test(index));
check('keepOwnRows is the shared visitAccess rule (his companies only)', /function keepOwnRows[\s\S]{0,200}VisitAccess\.ownShopRows\(u, rows\)/.test(index));

console.log('\nCards, targets and the salesman picker (R8, R11, F24)');
check('dispatch cards cover his shops only', /app\.get\('\/api\/dispatch\/overview', wrap\(\(req\) => Dispatch\.getOverview\(\{[^\n]*keepRows: keepOwnRows\(req\)/.test(index));
check('shortage cards cover his shops only', /app\.get\('\/api\/shortages\/overview', wrap\(\(req\) => Shortage\.getOverview\(\{[^\n]*keepRows: keepOwnRows\(req\)/.test(index));
const dispatch = read('./dispatchEngine.mjs'), shortage = read('./shortageEngine.mjs');
check('the dispatch cards are counted from the kept rows', /export function getOverview\(\{ firm, source, keepRows = null \}\) \{\n  const rows = keepRows \? keepRows\(buildOrderRows\(firm, source\)\) : buildOrderRows\(firm, source\);/.test(dispatch));
check('the shortage cards are counted from the kept rows', /export function getOverview\(\{ firm, keepRows = null \}\) \{\n  const rows = keepRows \? keepRows\(buildShortageRows\(firm\)\) : buildShortageRows\(firm\);/.test(shortage));
check('a target\'s drilldowns open only for a target in his scope', /app\.get\('\/api\/sales-targets\/:id\/drilldown', ownTargetGate,/.test(index) && /app\.get\('\/api\/sales-targets\/:id\/ledger-drilldown', ownTargetGate,/.test(index));
check('...by the same row the target list is cut on', /function ownTargetGate[\s\S]{0,400}SalesTargets\.targetScopeRow\([\s\S]{0,200}keep\(\[row\]\)/.test(index) && /export function targetScopeRow/.test(read('./salesTargets.mjs')));
check('the retailers reply names only his own salesman groups', /salesmen = \[\.\.\.new Set\(rows\.filter\(\(r\) => !r\.notMine\)\.map\(\(r\) => r\.salesman\)/.test(index));

console.log('\nQ3: to collect, advances apart');
check('the money list says what his shops paid in advance, apart', /app\.get\('\/api\/credit-control\/outstanding-risk', wrapScoped\(\(req\) => \{[\s\S]{0,1600}rest\.advances = Credit\.advancesApart\(keep \? keep\(advanceRows\) : advanceRows\)/.test(index));
check('the phone shows it under To collect', /Advances paid/.test(read('../../src/mobile/screens/Credit.tsx')));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
