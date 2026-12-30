import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const admin = read('public/js/admin.js'), v3 = read('public/js/admin/v3.js'), member = read('public/js/admin/member.js'), server = read('server.mjs'), gaps = read('public/js/admin/gaps.js'), prods = read('public/js/admin/products.js');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info ?? ''); } };

const navSrc = admin.match(/const NAV = (\[[\s\S]*?\n\]);/)[1];
const NAV = Function(`return ${navSrc}`)();
const items = NAV.flatMap(([, list]) => list.map(([id, label]) => ({ id, label })));
const ALIAS = Function(`return ${admin.match(/const ALIAS = (\{[^}]*\})/)[1]}`)();

// page bodies: name -> source text up to the next page
function pagesOf(src, indent) {
  const re = new RegExp(`^${indent}async (\\w+)\\(main[^)]*\\)`, 'gm');
  const marks = [...src.matchAll(re)];
  return Object.fromEntries(marks.map((m, i) => [m[1], src.slice(m.index, marks[i + 1]?.index ?? src.length)]));
}
const pages = { ...pagesOf(admin, '  '), ...pagesOf(v3, '    '), ...pagesOf(gaps, '    '), ...pagesOf(prods, '    ') };
for (const m of v3.matchAll(/(\w+): (\w+Page)\b/g)) if (v3.includes(`async function ${m[2]}(main`)) pages[m[1]] = v3.slice(v3.indexOf(`async function ${m[2]}(main`)).split(/\n {2}async function /)[0];
const titleOf = (body) => body.match(/\bh\((['`])([^'`]+)\1/)?.[2];

check('nav has items', items.length >= 15, items.length);
check('claims is gone from the nav', !items.some((i) => /claim/i.test(i.id + i.label)));
check('nav ids are unique', new Set(items.map((i) => i.id)).size === items.length);
for (const { id, label } of items) {
  check(`nav ${id} has a page`, !!pages[id]);
  if (pages[id]) check(`nav ${id} title is "${label}"`, titleOf(pages[id]) === label, titleOf(pages[id]));
}
for (const [from, to] of Object.entries(ALIAS)) check(`alias ${from} -> ${to} lands on a page`, !!pages[to] && !pages[from]);
for (const p of ['member', 'code', 'product', 'batch', 'shop']) check(`detail page ${p} exists`, !!pages[p]);
check('dispatch page explains itself', pages.dispatch?.includes('Scan cartons as they leave the godown. Each code gets the shop and bill it went to. That is what powers sell-through per shop and catches codes scanned far from where they were sold.'));
check('dispatch page does not show points', !/points/i.test(titleOf(pages.dispatch) || ''));

// every admin API URL the pages call exists on the server
const routes = [...server.matchAll(/app\.(get|post|put|delete)\((?:\[[^\]]*\]|'([^']+)')/g)]
  .flatMap((m) => (m[2] ? [m[2]] : [...m[0].matchAll(/'([^']+)'/g)].map((x) => x[1])))
  .filter((r) => r.startsWith('/api/admin') || r.startsWith('/admin'))
  .map((r) => new RegExp('^' + r.replace(/:(\w+)\([^)]*\)/g, ':$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*').replace(/:\w+/g, '[^/]+') + '$'));
const urls = new Set();
for (const src of [admin, v3, member]) {
  for (const m of src.matchAll(/['`](\/(?:api\/)?admin\/[^'`"]*)/g)) {
    const u = m[1].replace(/\$\{[^}]*\}/g, 'X').split(/[?#\s]/)[0].replace(/\/$/, '');
    if (u && !u.endsWith('/X/X/X')) urls.add(u);
  }
}
check('found the admin URLs the pages call', urls.size >= 40, urls.size);
for (const u of urls) {
  if (!u.startsWith('/api/')) continue;
  check(`server has ${u}`, routes.some((re) => re.test(u)) || routes.some((re) => re.test(u + '/X')));
}

console.log(`routes: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
