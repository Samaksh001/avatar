import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-wtb-'));
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };

process.env.SCAN_DATA = dir;
const { open, close, setSetting } = await import('../lib/db.mjs');
const W = await import('../lib/whereToBuy.mjs');

// ---------- grouping ----------
const g = W.townsFrom({ made: '2026-11-24', shops: [
  { name: 'Light House', town: 'Nagpur', district: 'Vidarbha', lat: 21.1458, lng: 79.0882, phone: '+91 98111 00001', address: 'Station Rd', ranges: ['Lighting', 'Switches'] },
  { name: 'Bright Electricals', town: 'Nagpur', district: 'Vidarbha', lat: 21.1458, lng: 79.0882, phone: '919811100002', address: '', ranges: ['Wires', '  Wires '] },
  { name: 'No Place', town: 'Nowhere', district: '', lat: null, lng: null, phone: '919811100003', ranges: [] },
  { name: 'Kumar & Sons', town: 'Bhopal', district: 'Wardha', lat: 21.15, lng: 79.09, phone: '919811100004', address: 'Main Bazar', ranges: ['Fans'] },
] });
check('shops are grouped by town', g.towns.length === 2 && g.towns.find((t) => t.town === 'Nagpur')?.shops.length === 2, g.towns);
check('a shop with no position is left out', !g.towns.some((t) => t.town === 'Nowhere'));
check('a phone keeps only its digits', g.towns[0].shops.every((s) => /^\+?\d+$/.test(s.phone)), g.towns[0].shops);
check('a range is listed once', g.towns.find((t) => t.town === 'Nagpur').shops.find((s) => s.name === 'Bright Electricals').ranges.join() === 'Wires');
check('the ranges come from the list itself', g.ranges.map((r) => r.name).sort().join() === 'Fans,Lighting,Switches,Wires', g.ranges);
check('a shop with more ranges comes first in its town', g.towns.find((t) => t.town === 'Nagpur').shops[0].name === 'Light House');

// ---------- which file ----------
const mine = path.join(dir, 'dealers.json');
writeFileSync(mine, JSON.stringify({ made: '2026-11-24', shops: [{ name: 'Test Shop', town: 'Wardha', district: 'Wardha', lat: 20.74, lng: 78.6, phone: '919000000000', ranges: ['lighting'] }] }));
process.env.SCAN_SHOPS_FILE = mine;
const d = open(path.join(dir, 't.db'));
let l = W.shopList(d);
check('reads the file it is pointed at', l.from === 'file' && l.count === 1 && l.towns[0].town === 'Wardha', l);
writeFileSync(mine, '{ broken');
process.env.SCAN_SHOPS_FILE = path.join(dir, 'missing.json');
l = W.shopList(d);
check('no file: an empty list, and nobody is listed without the admin', l.from === 'none' && l.count === 0 && l.towns.length === 0, l);
const add = d.prepare("INSERT INTO users(role, phone, name, shop_name, town, status, lat, lng) VALUES (?,?,?,?,?,?,?,?)");
add.run('retailer', '9000000501', 'A', 'Open Shop', 'Nagpur', 'approved', 21.1, 79.1); add.run('retailer', '9000000502', 'B', 'Waiting Shop', 'Nagpur', 'pending', 21.1, 79.1);
add.run('retailer', '9000000503', 'C', 'No Place', 'Nagpur', 'approved', null, null); add.run('electrician', '9000000504', 'D', '', 'Nagpur', 'approved', 21.1, 79.1);
check('the switch is off to start with', W.shopList(d).count === 0);
setSetting('showJoinedShops', 1, d);
l = W.shopList(d);
check('switched on: only approved shops with a place', l.from === 'joined' && l.count === 1 && l.towns[0].shops[0].name === 'Open Shop', l);

// ---------- the route and the page (source checks) ----------
const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const me = readFileSync(new URL('../public/js/me.js', import.meta.url), 'utf8');
const page = me.slice(me.indexOf('const kmBetween'), me.indexOf('function shell('));
check('the route exists, rate-limited', /app\.get\('\/api\/where-to-buy', wrap\(\(req, res\) => \{ limit\(/.test(server));
check('the page asks for the list with no location in it', /api\('\/api\/where-to-buy'\)/.test(page) && !/where-to-buy\?/.test(page) && !/where-to-buy', \{/.test(page));
check('the location is used only on the phone (distance in the page)', /function kmBetween|const kmBetween/.test(page) && /locate\(8000\)/.test(page));
check('each shop: Call, WhatsApp, Directions', /href="tel:\+\$\{digits\}"/.test(page) && /https:\/\/wa\.me\/\$\{digits\}/.test(page) && /google\.com\/maps\/search/.test(page));
check('starts from the member\'s own town', /findTown\(user\.town\)/.test(page));
check('shops keep their distributors list', /SHOPS\.includes\(user\.role\)/.test(page) && /\/api\/distributors/.test(page));
check('nearest towns first, a few at a time', /a\.km - b\.km/.test(page) && /shown = 6/.test(page));

close();
rmSync(dir, { recursive: true, force: true });
console.log(`where to buy 24 Nov: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
