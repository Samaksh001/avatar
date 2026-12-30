import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-pickup-'));
process.env.AVATAR_DATA_ROOT = tmp;
const P = await import('./replacementPickup.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };

const companies = [
  { key: 'k1', name: 'Alpha Electricals From 15-Sep' }, { key: 'k0', name: 'Alpha Electricals 2025-26' },
  { key: 'k2', name: 'Beta Pipes - 26-27' }, { key: 'k3', name: 'Alpha Electricals Testing' },
];
const current = ['Alpha Electricals From 15-Sep', 'Beta Pipes - 26-27'];
check('Alpha: only its current real book', JSON.stringify(P.booksFor(companies, current, 'alphademo2').map((b) => b.key)) === '["k1"]');
check('BETA: only its own', JSON.stringify(P.booksFor(companies, current, 'betademo2').map((b) => b.key)) === '["k2"]');
check('an unknown company: none', P.booksFor(companies, current, 'other').length === 0);
check('a test machine with only Testing books uses them', P.booksFor(companies, ['Alpha Electricals Testing'], 'alphademo2')[0]?.key === 'k3');
const books = P.booksFor(companies, current, 'alphademo2');
check('a key of the company\'s book is allowed', P.keyInBooks('Alpha Electricals From 15-Sep|Lakeview Electricals', books));
check('a key of the other company is refused', !P.keyInBooks('Beta Pipes - 26-27|Lakeview Electricals', books));
check('a key without a ledger is refused', !P.keyInBooks('Alpha Electricals From 15-Sep|', books) && !P.keyInBooks('Sharma', books) && !P.keyInBooks('', books));

const wh = { ledgersArr: [
  { name: 'Lakeview Electricals (Ajmer)', isCustomer: true, mobile: '98970 12345' },
  { name: 'Gupta Lights', isCustomer: true, phone: '05946-222333' },
  { name: 'Rawat Traders', isCustomer: true },
  { name: 'Philips Supplier', isCustomer: true, isSupplier: true },
  { name: 'Salary Account', isCustomer: false },
] };
const towns = { 'Lakeview Electricals (Ajmer)': { town: 'Ajmer', lat: 29.22, lng: 79.51 }, 'Gupta Lights': { town: 'Kishangarh', lat: 28.98, lng: 79.4 }, 'Rawat Traders': { town: '' } };
const gps = new Map([['gupta lights', { lat: 29.0, lng: 79.41 }]]);
const all = P.partiesOf([{ name: 'Alpha Electricals From 15-Sep', warehouse: wh }], { gps, townOf: (l) => towns[l.name] });
check('customers only (no suppliers, no other ledgers)', all.length === 3 && !all.some((p) => /Supplier|Salary/.test(p.ledger)), all.map((p) => p.ledger));
check('a party is keyed as Scan keys a shop', all[0].key === 'Alpha Electricals From 15-Sep|Lakeview Electricals (Ajmer)');
check('the shop\'s own GPS wins over its town', all.find((p) => p.ledger === 'Gupta Lights').at?.from === 'shop' && all.find((p) => p.ledger === 'Gupta Lights').at.lat === 29.0);
check('the town\'s place when the shop has none', all[0].at?.from === 'town');
check('no place at all: null', all.find((p) => p.ledger === 'Rawat Traders').at === null);

const here = { lat: 29.21, lng: 79.52 }; 
const waiting = new Map([['Alpha Electricals From 15-Sep|Gupta Lights', 7]]);
const r1 = P.rankParties(all, { ...here, waiting });
check('nearest first when the phone gave its place', r1.located && r1.rows[0].ledger.startsWith('Lakeview') && r1.rows[1].ledger === 'Gupta Lights' && r1.rows[2].km === null, r1.rows);
check('distance in km', r1.rows[0].km < 2 && r1.rows[1].km > 20 && r1.rows[1].km < 30, r1.rows.map((r) => r.km));
check('shops with pieces waiting are listed apart', r1.waiting.length === 1 && r1.waiting[0].waiting === 7 && r1.rows[1].waiting === 7);
const r2 = P.rankParties(all, { q: 'gupta' });
check('a name search finds the party', r2.rows.length === 1 && r2.rows[0].ledger === 'Gupta Lights' && !r2.located);
check('a town search finds the party', P.rankParties(all, { q: 'ajmer' }).rows.length === 1);
check('a mobile search (4+ digits) finds the party', P.rankParties(all, { q: '12345' }).rows[0]?.ledger.startsWith('Lakeview'));
check('two words must both match', P.rankParties(all, { q: 'lakeview kishangarh' }).rows.length === 0);
check('no place: alphabetical', P.rankParties(all, {}).rows.map((r) => r.ledger).join() === 'Gupta Lights,Lakeview Electricals (Ajmer),Rawat Traders');
check('a 0,0 place is no place', !P.rankParties(all, { lat: 0, lng: 0 }).located);
check('km: Ajmer to Kishangarh is about 27 km', Math.abs(P.km(29.22, 79.51, 28.98, 79.4) - 28.6) < 3);

const SECRET = 'x'.repeat(32);
const seen = [];
const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    seen.push({ method: req.method, url: req.url, secret: req.headers['x-scan-secret'], type: req.headers['content-type'], body: body ? JSON.parse(body) : null });
    res.setHeader('Content-Type', 'application/json');
    if (req.headers['x-scan-secret'] !== SECRET) { res.statusCode = 401; return res.end(JSON.stringify({ ok: false, error: 'Not from BI.' })); }
    if (req.url === '/api/bridge/replacements') return res.end(JSON.stringify({ ok: true, shops: [{ key: 'A|B', units: 21, lines: 2 }] }));
    if (req.url.startsWith('/api/bridge/replacements/shop')) return res.end(JSON.stringify({ ok: true, key: decodeURIComponent(req.url.split('key=')[1]), units: 21, summary: [{ name: '9W Bulb', qty: 20 }, { name: 'Floodlight', qty: 1 }], lines: [] }));
    if (req.url === '/api/bridge/replacements/collect') return res.end(JSON.stringify({ ok: true, collected: 2, units: 21, skipped: 0 }));
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const cfg = { secret: SECRET, url: `http://127.0.0.1:${srv.address().port}` };
const c1 = await P.waitingCounts({ cfg, now: 1 });
check('counts come from Scan with the secret', c1.ok && c1.map.get('A|B') === 21 && seen[0].secret === SECRET);
await P.waitingCounts({ cfg, now: 2 });
check('counts are kept for a minute', seen.length === 1);
const w = await P.waitingFor('Alpha Electricals From 15-Sep|Sharma & Sons', cfg);
check('one party: the key is sent safely', w.ok && w.key === 'Alpha Electricals From 15-Sep|Sharma & Sons' && w.units === 21, w);
const noCn = await P.collect({ key: 'A|B', ids: [1], cn: ' ' }, cfg);
check('collect needs the CN (before calling Scan)', !noCn.ok && /CN/.test(noCn.error) && seen.length === 2);
const noIds = await P.collect({ key: 'A|B', ids: [], cn: 'RPL/1' }, cfg);
check('collect needs pieces', !noIds.ok && /Nothing/.test(noIds.error));
const col = await P.collect({ key: 'A|B', ids: [1, '2', -3, 'x'], cn: 'RPL/25-26/0042', parcel: '4821', by: 'Ramesh', lat: 29.2, lng: 79.5 }, cfg);
const sent = seen[seen.length - 1];
check('collect sends the CN, parcel, who and where', col.ok && sent.method === 'POST' && sent.type === 'application/json' && sent.body.cn === 'RPL/25-26/0042' && sent.body.parcel === '4821' && sent.body.by === 'Ramesh' && JSON.stringify(sent.body.ids) === '[1,2]', sent);
await P.waitingCounts({ cfg, now: 3 });
check('a collect refreshes the counts', seen[seen.length - 1].url === '/api/bridge/replacements');
const bad = await P.waitingFor('A|B', { secret: 'y'.repeat(32), url: cfg.url });
check('a wrong secret: Scan\'s words come back', !bad.ok && bad.error === 'Not from BI.');
const off = await P.waitingFor('A|B', { secret: SECRET, url: 'http://127.0.0.1:1' });
check('Scan not answering: a plain message', !off.ok && /did not answer/.test(off.error));
const none = await P.waitingFor('A|B', { secret: '', url: '' });
check('not linked: says so', !none.ok && none.status === 503);
srv.close();
fs.rmSync(tmp, { recursive: true, force: true });

const api = fs.readFileSync(new URL('./nativePhoneApi.mjs', import.meta.url), 'utf8');
check('the three routes exist', /'\/mobile\/replacement\/parties'/.test(api) && /'\/mobile\/replacement\/loyalty'/.test(api) && /'\/mobile\/replacement\/loyalty\/collect'/.test(api));
check('every route checks the login, role and company', (api.match(/pickupContext\(req, res,/g) || []).length === 3 && /\['ADMIN', 'PICKUP'(, 'COLLECT')?\]\); if \(!s\) return;\n?\r?\n?\s*if \(!\(await pickupParty/.test(api));
check('a party key is checked against the company\'s books', (api.match(/await pickupParty\(s, res,/g) || []).length === 2);

console.log(`replacement pickup: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
