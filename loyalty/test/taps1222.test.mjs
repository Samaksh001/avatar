// The WhatsApp / call tap counter. Throwaway folder, OTP_MODE dev: nothing leaves this machine.
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dir = mkdtempSync(path.join(tmpdir(), 'loy-taps-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, JSON.stringify(info).slice(0, 300)); } };
writeFileSync(path.join(dir, 'brand.json'), JSON.stringify({ app: 'Avatar', website: 'https://www.shop.example' })); // the company's own website
const { app } = await import('../server.mjs'); const { close } = await import('../lib/db.mjs'); const T = await import('../lib/taps.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`, file = path.join(dir, 'wa-taps.json');
const send = (body, h = {}) => fetch(`${base}/t/tap`, { method: 'POST', body, headers: { 'content-type': 'text/plain;charset=UTF-8', origin: 'https://shop.example', 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131', ...h } }).then((r) => r.status);
const today = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).days[T.istDay()] : null);
check('answers 204', await send('wa /products/glam-floodlight/') === 204);
await send('wa /products/glam-floodlight'); await send('call /');
check('counted by kind and page', today()?.wa === 2 && today()?.call === 1 && today()?.pages['/products/glam-floodlight']?.wa === 2, today());
for (const b of ['', 'x /', 'wa http://evil', 'wa /a?phone=98', 'wa /<script>', `wa /${'a'.repeat(200)}`, '{"a":1}']) check(`ignored: ${b.slice(0, 20)}`, await send(b) === 204);
await send('wa /', { origin: 'https://other.example' }); await send('wa /', { 'user-agent': 'Googlebot/2.1' });
check('junk, other sites and bots are not counted', today().wa === 2 && today().call === 1, today());
check('a big body is refused quietly', [204, 413].includes(await send('w'.repeat(5000))));
for (let i = 0; i < 30; i++) await send('call /limit');
check('20 an hour from one address', today().wa + today().call === 20, today());
const txt = readFileSync(file, 'utf8'); check('no address or browser kept', !/127\.0\.0\.1|Mozilla|::1/.test(txt));
writeFileSync(file, '{broken'); T.addTap(file, { kind: 'wa', page: '/' });
check('a damaged file is set aside, not lost', readdirSync(dir).some((f) => f.includes('damaged')) && today().wa === 1);
check('the API still refuses text', (await fetch(`${base}/api/login`, { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } })).status === 415);
server.close(); close(); rmSync(dir, { recursive: true, force: true });
console.log(`taps1222: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
