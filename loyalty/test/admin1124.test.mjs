import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const admin = read('public/js/admin.js'), v3 = read('public/js/admin/v3.js'), prods = read('public/js/admin/products.js');
const icons = read('public/js/admin/icons.js'), css = read('public/admin.css'), boostsLib = read('lib/boosts.mjs'), pkg = read('package.json');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info ?? ''); } };

// ---------- the pure helpers from v3.js, run as they are ----------
const grab = (re) => { const m = v3.match(re); if (!m) throw new Error(`v3.js: missing ${re}`); return m[0]; };
const src = [
  /^const N = .*$/m, /^const monthsText = .*$/m, /^function coverChips\(c\) \{[\s\S]*?\n\}/m, /^function withOwn\(p, b\) \{[\s\S]*?\n\}/m,
  /^const hourText = .*$/m, /^const DAY_SHORT = .*$/m, /^const DAY_ORDER = .*$/m, /^const daysCsv = .*$/m, /^const istDay = .*$/m,
  /^const dayMonth = .*$/m, /^const boostGives = .*$/m, /^function boostWhen\(b\) \{[\s\S]*?\n\}/m, /^const BOOST_STARTERS = \{[\s\S]*?\n\};/m,
].map(grab).join('\n');
const H = Function(`${src}\nreturn { monthsText, coverChips, withOwn, hourText, daysCsv, istDay, boostGives, boostWhen, BOOST_STARTERS };`)();

check('cover: 24 months is "2 yr"', H.monthsText(24) === '2 yr', H.monthsText(24));
check('cover: 12 months is "1 yr"', H.monthsText(12) === '1 yr');
check('cover: 18 months is "18 mo"', H.monthsText(18) === '18 mo', H.monthsText(18));
const gOnly = H.coverChips({ guarantee: 24, warranty: 0 }), wOnly = H.coverChips({ guarantee: 0, warranty: 24 }), both = H.coverChips({ guarantee: 24, warranty: 12 });
check('cover chip: lighting shows "2 yr guarantee"', gOnly.includes('2 yr guarantee') && !gOnly.includes('warranty'), gOnly);
check('cover chip: an appliance shows "2 yr warranty"', wOnly.includes('2 yr warranty') && !wOnly.includes('guarantee'), wOnly);
check('cover chip: both show both', both.includes('2 yr guarantee') && both.includes('1 yr warranty'), both);
check('cover chip: none shows "No cover"', H.coverChips({ guarantee: 0, warranty: 0 }).includes('No cover') && H.coverChips(undefined).includes('No cover'));
const w = H.withOwn({ name: 'Fan', inherit: { retailer: 10, electrician: 15, guarantee: 24, warranty: 0 } }, { retailerPts: '', electricianPts: '20', guaranteeMonths: '', warrantyMonths: '12' });
check('editor fallback: empty follows the group, a number is the own value', w.points.retailer === 10 && w.points.electrician === 20 && w.own.retailer === null && w.own.electrician === 20, w);
check('editor fallback: the cover is worked out again', w.cover.guarantee === 24 && w.cover.warranty === 12 && w.cover.kind === 'both', w.cover);
check('editor fallback: 0 is a real own value (no guarantee)', H.withOwn({ inherit: { guarantee: 24 } }, { guaranteeMonths: '0' }).cover.guarantee === 0);

check('boost hours: 18 is "6 pm", 0 is "12 am", 12 is "12 pm"', H.hourText(18) === '6 pm' && H.hourText(0) === '12 am' && H.hourText(12) === '12 pm' && H.hourText(24) === '12 am');
check('boost days: names from the list read back as numbers', H.daysCsv('Sun, Sat') === '0,6' && H.daysCsv('6,0') === '6,0' && H.daysCsv('') === '' && H.daysCsv(null) === '', H.daysCsv('Sun, Sat'));
check('boost gives: "+50%", "+100% (double)", "+₹5 a unit"', H.boostGives({ kind: 'pct', value: 50 }) === '+50%' && H.boostGives({ kind: 'pct', value: 100 }) === '+100% (double)' && H.boostGives({ kind: 'flat', value: 5 }) === '+₹5 a unit');
const hh = H.boostWhen({ starts_on: '2026-11-24', ends_on: '2026-11-24', from_hour: 18, to_hour: 21, days: 'Sun, Sat' });
check('boost when: a happy hour on weekends', hh.hrs === '6 pm–9 pm' && hh.days === 'Sat, Sun' && /24/.test(hh.d) && !/–/.test(hh.d), hh);
const ad = H.boostWhen({ starts_on: '2026-11-24', ends_on: '2026-11-30', from_hour: null, to_hour: null, days: '' });
check('boost when: all day, every day, a date range', ad.hrs === 'all day' && ad.days === 'every day' && /–/.test(ad.d), ad);
check('boost when: past midnight reads "10 pm–2 am"', H.boostWhen({ starts_on: 'x', ends_on: 'x', from_hour: 22, to_hour: 2 }).hrs === '10 pm–2 am');

const spanDays = (b) => Math.round((Date.parse(b.ends_on) - Date.parse(b.starts_on)) / 864e5);
const st = Object.fromEntries(Object.entries(H.BOOST_STARTERS).map(([k, v]) => [k, v[3]()]));
check('starters: three of them', Object.keys(st).join() === 'happy,town,weekend' && H.BOOST_STARTERS.happy[1] === 'Happy hour' && H.BOOST_STARTERS.town[1] === 'Town bonus' && H.BOOST_STARTERS.weekend[1] === 'Weekend');
check('starter happy hour: +50% today, 18 to 21', st.happy.kind === 'pct' && st.happy.value === 50 && st.happy.from_hour === 18 && st.happy.to_hour === 21 && st.happy.starts_on === H.istDay() && spanDays(st.happy) === 0, st.happy);
check('starter town bonus: +₹5 a unit, 7 days', st.town.kind === 'flat' && st.town.value === 5 && spanDays(st.town) === 6, st.town);
check('starter weekend: +20%, Saturday and Sunday, 30 days', st.weekend.kind === 'pct' && st.weekend.value === 20 && H.daysCsv(st.weekend.days).split(',').sort().join() === '0,6' && spanDays(st.weekend) === 29, st.weekend);
check('India time: today is the IST date', H.istDay() === new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));

// ---------- A. Codes & labels: cover chips and the inline editor ----------
check('picker: found rows kept in a Map by id', /const found = new Map\(\);/.test(v3) && /found\.set\(String\(p\.id\), p\)/.test(v3));
check('picker: the dropdown rows show the cover next to the points', /ptsChips\(p\.points, p\.cover\)/.test(v3));
check('picker: the chosen line has the cover chips and an Edit button', /Each code pays \$\{ptsChips\(pts\)\}/.test(v3) && /coverChips\(p\.cover\)/.test(v3) && /class="btn small ghost jedit"/.test(v3));
check('editor: the four boxes', ['retailerPts', 'electricianPts', 'guaranteeMonths', 'warrantyMonths'].every((k) => new RegExp(`\\['${k}', '`).test(v3)) && /Shop ₹ a code/.test(v3) && /Electrician ₹ a code/.test(v3));
check('editor: own value in the box, the group value as the hint', /value="\$\{p\.own\?\.\[o\] \?\? ''\}"/.test(v3) && /placeholder="group: \$\{esc\(p\.inherit\?\.\[o\] \?\? 0\)\}"/.test(v3));
check('editor: the hint text', v3.includes("Empty = use the group's value. Guarantee = piece-to-piece replacement; warranty = repair."));
check('editor: saves to the product, then shows the fresh values', /api\(`\/api\/admin\/products\/\$\{id\}`, body\)/.test(v3) && /toast\('Saved'\)/.test(v3) && /paintPts\(x, p\)/.test(v3));
check('editor: Enter saves, Escape closes', /e\.key === 'Enter' && e\.target\.matches\('input'\)\) \{ e\.preventDefault\(\); saveForm\(r\); \}/.test(v3) && /e\.key === 'Escape'\) \{ e\.preventDefault\(\); closeForm\(r\); \}/.test(v3));
check('editor: typing in it does not touch the label count', /if \(e\.target\.closest\('\.jform'\)\) return;/.test(v3));
check('job row: qty Enter, delete and arrow keys still there', /classList\.contains\('jq'\) && e\.key === 'Enter'/.test(v3) && /closest\('\.jdel'\)/.test(v3) && /e\.key === 'ArrowDown'/.test(v3));

// ---------- B. Products, Products & points, Groups ----------
check('Products & points: a guarantee box next to warranty', /data-k="guaranteeMonths" value="\$\{p\.guaranteeOwn \?\? ''\}" placeholder="\$\{p\.guarantee \?\? 0\}"/.test(admin) && /t: 'Guarantee \(months\)'/.test(admin));
check('Groups: guarantee box per group', /data-k="guaranteeMonths" value="\$\{x\.guarantee_months \?\? ''\}"/.test(admin) && /defaultGuaranteeMonths: stdG/.test(admin));
check('Groups: set for all with kind guarantee or warranty', /<option value="guarantee">Guarantee: piece-to-piece replacement<\/option>/.test(admin) && /\/warranty`, \{ months: [^}]*, kind \}/.test(admin));
check('simple Products: a guarantee column and box', /<th class="num" title="Piece-to-piece replacement">Guarantee \(months\)<\/th>/.test(prods) && /\$\{p\.guarantee \?\? 0\}/.test(prods) && /data-f="guarantee"/.test(prods) && /colspan="11"/.test(prods));
check('simple Products: the guarantee is saved on the product when changed', /api\(`\/api\/admin\/products\/\$\{pid\}`, \{ guaranteeMonths: gt\.trim\(\) \}\)/.test(prods) && /\/\^\\d\+\$\/\.test\(gt\.trim\(\)\)/.test(prods));

// ---------- C. Rules ----------
check('Rules: holdPoints is a yes/no in Safety', /\['Safety', \[\['holdPoints', 'Hold points on a check \(in a shop, no location, over the daily limit, not billed\) until an admin releases them — off: they are paid at once and only flagged', 'yesno'\]/.test(admin));
check('Rules: the yes/no is saved as 1 or 0', /data-yn="\$\{k\}"/.test(admin) && /body\[c\.dataset\.yn\] = on\.dataset\.n/.test(admin) && /\[data-yn\] button', main\)\.forEach\(\(x\) => \{ x\.disabled = true; \}\)/.test(admin));
check('Rules: "Guarantee & warranty" with the standard guarantee', /\['Guarantee & warranty', \[\['defaultGuaranteeMonths', 'Standard guarantee \(months\), piece-to-piece, when the product and its group set none'\]/.test(admin) && !/\['Warranty', \[/.test(admin));

// ---------- D. Boosts ----------
const NAV = Function(`return ${admin.match(/const NAV = (\[[\s\S]*?\n\]);/)[1]}`)();
const navItem = NAV.flatMap(([, list]) => list).find(([id]) => id === 'boosts');
check('nav: Boosts at #boosts with the zap icon', navItem && navItem[1] === 'Boosts' && navItem[2] === 'zap', navItem);
check('icons: zap and clock', /'zap': '<path/.test(icons) && /'clock': '<circle/.test(icons));
const page = v3.slice(v3.indexOf('    async boosts(main) {'));
check('Boosts page exists and is titled Boosts', page.length > 100 && /main\.innerHTML = h\('Boosts', /.test(page));
check('Boosts page: list, member search, on/off', /api\('\/api\/admin\/boosts'\)/.test(page) && /\/api\/admin\/boosts\/members\?q=/.test(page) && /\/api\/admin\/boosts\/\$\{i\.dataset\.on\}\/on`, \{ on: i\.checked \}/.test(page));
check('Boosts page: owner-only to make or change, any admin can switch off', /const canEdit = isOwner\(\), canStop = isAdmin\(\);/.test(page) && /if \(!canEdit\) return;/.test(page)
  && /\$\{canEdit \|\| \(canStop && b\.active\) \? '' : 'disabled'\}/.test(page) && page.indexOf('main.onchange') < page.indexOf('if (!canEdit) return;'));
const saveKeys = [...new Set([...boostsLib.slice(boostsLib.indexOf('export function save('), boostsLib.indexOf('export function setActive(')).matchAll(/\bb\.(\w+)/g)].map((m) => m[1]))];
check('Boosts form posts every field save() reads', saveKeys.length >= 15 && saveKeys.every((k) => new RegExp(`\\b${k}: `).test(page) || (k === 'id' && /\{ id: b\.id \}/.test(page))), saveKeys.filter((k) => !new RegExp(`\\b${k}: `).test(page)));
check('Boosts form: hours from 0-23, until 1-24, days Monday first', /\[\.\.\.Array\(24\)\.keys\(\)\]\.map\(\(n\) => n \+ 1\)/.test(v3) && /const DAY_ORDER = \[1, 2, 3, 4, 5, 6, 0\]/.test(v3));
check('Boosts table: budget "of", scans, state chip', /\$\{rupees\(b\.paid\)\} of \$\{rupees\(b\.budget\)\}/.test(page) && /t: 'Scans'/.test(page) && /BOOST_STATE\[b\.state\]/.test(page));

// ---------- ad blockers: no new class or id that a blocker hides ----------
const blocked = (name) => /(^|[-_])(ad|ads|banner|sponsor)([-_]|$)|^ads?[A-Z]|banner|sponsor/i.test(name);
const newCss = css.slice(css.indexOf('/* Label job picker: the cover chips'));
const names = [
  ...[...page.matchAll(/(?:class|id)="([^"$]+)"/g)].flatMap((m) => m[1].split(/\s+/)),
  ...[...v3.matchAll(/class="(j[a-z-]+|bst-[a-z-]+|cv-[a-z])"/g)].map((m) => m[1]),
  ...[...newCss.matchAll(/[.#]([a-zA-Z][\w-]*)/g)].map((m) => m[1]),
  'boosts', 'bstnew', 'bst-places',
];
check('no new class, id or page name an ad blocker hides', names.length > 20 && !names.some(blocked), names.filter(blocked));
check('the new CSS is there', /\.jrow \.jform \{/.test(css) && /\.m-dlg\.bst-dlg \.box/.test(css) && /\.chip\.cv-g/.test(css) && /\.bst-form \[hidden\] \{ display: none !important; \}/.test(css));
check('phone: the menu slides over and never pushes the page down', !/^\.admin-shell \.side \{ min-height: 100vh/m.test(css) && /min-height: 0;[^}]*translateX\(-100%\)/.test(css) && /id="mbar"/.test(admin));
check('phone: wide tables turn into cards', /cols\.length > 3 \? ' stk'/.test(admin) && /\.stk thead \{ display: none; \}/.test(css));
check('npm test runs this file', /node test\/run\.mjs/.test(JSON.parse(pkg).scripts.test) && /endsWith\('\.test\.mjs'\)/.test(readFileSync(new URL('./run.mjs', import.meta.url), 'utf8')));

console.log(`admin 24 Nov: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
