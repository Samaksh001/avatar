import fs from 'node:fs';
import { photoFor } from './retailerPhotos.mjs';
import { pricePrereadDue, notePricePreread } from './warehouse.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify(detail)); } };

const real = fs.statSync;
let looks = 0;
fs.statSync = (...a) => { if (String(a[0]).includes('retailer-photos')) looks += 1; return real(...a); };
try {
  for (let i = 0; i < 8514; i += 1) photoFor(`1${String(i).padStart(4, '0')} AVATAR ITEM`, 'AURA DOWNLIGHT R AVATAR');
} finally { fs.statSync = real; }
check('8,514 Avatar rows look at the picture pack file once, not once per row', looks === 1, looks);

const t = Date.parse('2026-12-08T14:55:00Z');
check('a company not loaded yet: its price rows are read by the worker', pricePrereadDue('never-read', t, false) === true);
check('a loaded company never read by the worker: due', pricePrereadDue('never-read', t, true) === true);
check('read now: not again 8 minutes later', notePricePreread('alpha', t, true) === true && pricePrereadDue('alpha', t + 8 * 60_000, true) === false && notePricePreread('alpha', t + 8 * 60_000, true) === false);
check('read again 9 minutes later (the price rebuild is due every 10)', pricePrereadDue('alpha', t + 9 * 60_000, true) === true);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
