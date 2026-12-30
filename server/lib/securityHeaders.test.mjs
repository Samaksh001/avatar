import http from 'node:http';
import express from 'express';
import { applySecurityHeaders, SECURITY_HEADERS } from './securityHeaders.mjs';

let pass = 0; const fails = [];
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, extra); } };

const app = express();
applySecurityHeaders(app);
app.get('/api/thing', (req, res) => res.json({ ok: true }));
app.get('/', (req, res) => res.send('<!doctype html><title>x</title>'));
app.use((req, res) => res.status(404).send('nope'));
const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}`;

for (const path of ['/', '/api/thing', '/missing']) {
  const r = await fetch(base + path);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) check(`${path} has ${name}`, r.headers.get(name) === value, r.headers.get(name));
  check(`${path} has no X-Powered-By`, !r.headers.get('x-powered-by'));
}
check('framing by other sites is refused', /frame-ancestors 'self'/.test(SECURITY_HEADERS['Content-Security-Policy']) && SECURITY_HEADERS['X-Frame-Options'] === 'SAMEORIGIN');
check('the app keeps camera, microphone and location', /camera=\(self\)/.test(SECURITY_HEADERS['Permissions-Policy']) && /microphone=\(self\)/.test(SECURITY_HEADERS['Permissions-Policy']) && /geolocation=\(self\)/.test(SECURITY_HEADERS['Permissions-Policy']));

server.close();
console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
