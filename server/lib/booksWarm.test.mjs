import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBooksWarm } from './booksWarm.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify(detail)); } };

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bookswarm-')), 'books-warm.json');
let t = 1_000_000;
const first = createBooksWarm({ file, now: () => t });
check('before the start: not loading', first.status().loading === false);
first.start(2);
let s = first.status();
check('first start ever: loading, no time known yet', s.loading && s.minutesLeft === null && /a few minutes/.test(s.words), s);
t += 300_000; first.oneDone(); t += 323_412; first.finish();
check('finished: not loading', first.status().loading === false && first.status().minutesLeft === 0);
check('the load time is kept for the next start', JSON.parse(fs.readFileSync(file, 'utf8')).lastMs === 623_412);

const next = createBooksWarm({ file, now: () => t });
next.start(2);
s = next.status();
check('next start: about 11 min (623 s)', s.minutesLeft === 11 && /about 11 min/.test(s.words), s);
t += 9 * 60_000; next.oneDone();
s = next.status();
check('9 min on: about 2 min', s.minutesLeft === 2, s);
t += 10 * 60_000;
check('slower than last time: never says 0 or less', next.status().minutesLeft === 1);
check('a stranger learns no company count and no restart', s.loading && !/compan|restart|total|"ready"|\d of \d/i.test(JSON.stringify(s)), s);
check('no company names in the answer', !/alpha|bettara/i.test(JSON.stringify(next.status())));
const none = createBooksWarm({ now: () => t }); none.start(0);
check('nothing to load: not loading', none.status().loading === false);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
