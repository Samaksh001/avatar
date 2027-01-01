import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { applySecurityHeaders, contentSecurityPolicy, inlineScriptHashes, SECURITY_HEADERS } from './securityHeaders.mjs';

let pass = 0; const fails = [];
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, extra); } };

const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-headers-'));
fs.writeFileSync(path.join(dist, 'index.html'), '<script>one()</script><script type="module" src="/a.js"></script>');
const app = express();
applySecurityHeaders(app, { distPath: dist });
app.get('/api/thing', (req, res) => res.json({ ok: true }));
app.get('/', (req, res) => res.send('<!doctype html><title>x</title>'));
app.use((req, res) => res.status(404).send('nope'));
const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const csp = async (p = '/') => (await fetch(base + p)).headers.get('content-security-policy');

for (const p of ['/', '/api/thing', '/missing']) {
  const r = await fetch(base + p);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) check(`${p} has ${name}`, r.headers.get(name) === value, r.headers.get(name));
  check(`${p} has the page rules`, /default-src 'self'/.test(r.headers.get('content-security-policy')));
  check(`${p} has no X-Powered-By`, !r.headers.get('x-powered-by'));
}
const [one] = inlineScriptHashes('<script>one()</script>'); const [two] = inlineScriptHashes('<script>two()</script>');
const first = await csp();
const scripts = first.split('; ').find((d) => d.startsWith('script-src'));
check('the page\'s own small script is allowed by its fingerprint', scripts.includes(one) && !scripts.includes(two));
check('no free inline script, eval, data: or any-site script', !/'unsafe-inline'|'unsafe-eval'|data:|\*|https?:/.test(scripts), scripts);
check('a script with a file is not fingerprinted', inlineScriptHashes('<script src="/a.js"></script>').length === 0);
check('CRLF pages hash like the browser does', inlineScriptHashes('<script>a\r\nb</script>')[0] === inlineScriptHashes('<script>a\nb</script>')[0]);
fs.writeFileSync(path.join(dist, 'index.html'), '<script>two()</script> a newer page');
const after = await csp();
check('a page release is followed with no restart', after.includes(two) && !after.includes(one));
check('with no built page the rules still hold', /default-src 'self'/.test(contentSecurityPolicy()));
check('framing by other sites is refused', /frame-ancestors 'self'/.test(first) && SECURITY_HEADERS['X-Frame-Options'] === 'SAMEORIGIN');
check('the app keeps camera, microphone and location', /camera=\(self\)/.test(SECURITY_HEADERS['Permissions-Policy']) && /microphone=\(self\)/.test(SECURITY_HEADERS['Permissions-Policy']) && /geolocation=\(self\)/.test(SECURITY_HEADERS['Permissions-Policy']));

server.close(); fs.rmSync(dist, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
