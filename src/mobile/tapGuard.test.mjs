import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `tapGuardRule-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(here, 'tapGuardRule.ts')], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
const { SETTLE_MS, SETTLE_MAX_MS, AFTER_IGNORED_MS, SETTLED, settle, judgeTap } = await import(pathToFileURL(out).href);

let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) pass++; else { fail++; console.log(`  FAILED: ${name}`, extra ?? ''); } };
const play = (start, taps) => { let s = start; return taps.map((t) => { const r = judgeTap(s, t); s = r.next; return r.ignore; }); };
const T = 10_000; 

check('the quiet time covers at least 700 ms', SETTLE_MS >= 700);
check('nothing is held on a screen that has not changed', judgeTap(SETTLED, { downAt: 5, y: 400 }).ignore === false);

for (const gap of [0, 50, 150, 300, 500, 699]) {
  for (const [what, y] of [['header', 20], ['Close', 90], ['row or Note', 389], ['bottom bar or Start visit', 800]]) {
    check(`second tap ${gap} ms after a choice does nothing on the ${what}`, judgeTap(settle(SETTLED, T), { downAt: T + gap, y }).ignore === true);
  }
}
check('a deliberate tap after the quiet time works the first time', judgeTap(settle(SETTLED, T), { downAt: T + SETTLE_MS, y: 800 }).ignore === false);

check('a tap made before the change but handed over after it is ignored', judgeTap(settle(SETTLED, T), { downAt: T - 400, y: 800 }).ignore === true);

check('the search box takes a tap at any time', judgeTap(settle(SETTLED, T), { downAt: T + 100, y: 90, searchBox: true }).ignore === false);
check('a tap in the search box does not lengthen the quiet time', judgeTap(settle(SETTLED, T), { downAt: T + 600, y: 90, searchBox: true }).next.until === T + SETTLE_MS);

const list = settle(SETTLED, T, 300);
check('a row of a list that just filled in is held', judgeTap(list, { downAt: T + 200, y: 340 }).ignore === true);
check('what is below that list is held too', judgeTap(list, { downAt: T + 200, y: 800 }).ignore === true);
check('"Find a shop" above that list works at once', judgeTap(list, { downAt: T + 200, y: 150 }).ignore === false);

const both = settle(settle(SETTLED, T), T + 300, 300);
check('a list filling in during the quiet time does not free the rest of the screen', judgeTap(both, { downAt: T + 400, y: 20 }).ignore === true);
check('the newer change starts the quiet time again', judgeTap(both, { downAt: T + 900, y: 400 }).ignore === true && both.until === T + 300 + SETTLE_MS);
check('a later change stands on its own', settle(settle(SETTLED, T), T + 5000, 300).fromY === 300);

const hammer = play(settle(SETTLED, T), [200, 400, 600, 800, 1000].map((ms) => ({ downAt: T + ms, y: 400 })));
check('quick taps one after another all do nothing', hammer.every(Boolean), hammer);
const long = play(settle(SETTLED, T), Array.from({ length: 20 }, (_, i) => ({ downAt: T + (i + 1) * 100, y: 400 })));
check('but never longer than the limit, so the app cannot feel stuck', long[14] === false && long.indexOf(false) === SETTLE_MAX_MS / 100 - 1, long);
check('one impatient tap, then a pause: the next tap works', JSON.stringify(play(settle(SETTLED, T), [{ downAt: T + 600, y: 400 }, { downAt: T + 600 + AFTER_IGNORED_MS, y: 400 }])) === '[true,false]');

console.log(`tapGuard: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
