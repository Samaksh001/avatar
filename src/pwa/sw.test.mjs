import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://phone.test';
const source = fs.readFileSync(process.env.SW_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/sw.js'), 'utf8');

const ask = (url, { origin = false, destination = '', mode = 'no-cors' } = {}) => ({ url: new URL(url, ORIGIN).href, method: 'GET', destination, mode, headers: new Headers(origin ? { Origin: ORIGIN } : {}) });
const asRequest = (r) => (typeof r === 'string' ? ask(r) : r);
const answer = (body, ok = true) => ({ ok, type: 'basic', body, headers: new Headers({ Vary: 'Origin' }), clone() { return answer(body, ok); }, text: async () => body, json: async () => JSON.parse(body) });

class Store { 
  rows = [];
  hit(req, kept, o) { return kept.request.url === req.url && (o?.ignoreVary || (kept.response.headers.get('Vary') || '').split(',').every((h) => !h.trim() || kept.request.headers.get(h.trim()) === req.headers.get(h.trim()))); }
  async match(r, o) { const req = asRequest(r); return this.rows.find((k) => this.hit(req, k, o))?.response.clone(); }
  async put(r, response) { const request = asRequest(r); this.rows = this.rows.filter((k) => !this.hit(request, k)); this.rows.push({ request, response }); }
  async delete(r, o) { const req = asRequest(r); const n = this.rows.length; this.rows = this.rows.filter((k) => !this.hit(req, k, o)); return this.rows.length < n; }
  async keys() { return this.rows.map((k) => k.request); }
}
function build(n) {
  const files = { '/asset-manifest.json': JSON.stringify({ files: [`/assets/index-${n}.js`, `/assets/index-${n}.css`, `/assets/Visits-${n}.js`, '/assets/vendor-same.js'] }),
    '/manifest.webmanifest': '{}', '/offline.html': 'offline', '/icons/avatar-icon.svg': 'svg', [`/assets/index-${n}.js`]: `js ${n}`, [`/assets/index-${n}.css`]: `css ${n}`, [`/assets/Visits-${n}.js`]: `visits ${n}`, '/assets/vendor-same.js': 'vendor' };
  files['/'] = files['/index.html'] = `<html build="${n}"><script type="module" crossorigin src="/assets/index-${n}.js"></script><link rel="stylesheet" crossorigin href="/assets/index-${n}.css">`;
  return files;
}
function phone() {
  const p = { stores: new Map(), site: build(1), online: true, fetched: [] };
  const fetch = async (r) => { const { pathname } = new URL(asRequest(r).url); if (!p.online) throw new TypeError('no network'); p.fetched.push(pathname); return pathname in p.site ? answer(p.site[pathname]) : /\./.test(pathname) ? answer('', false) : answer(p.site['/index.html']); };
  const caches = { open: async (n) => { if (!p.stores.has(n)) { const s = new Store(); s.add = async (f) => { const a = await fetch(f); if (!a.ok) throw new TypeError('bad'); await s.put(f, a); }; s.addAll = async (l) => { await Promise.all(l.map(s.add)); }; p.stores.set(n, s); } return p.stores.get(n); }, keys: async () => [...p.stores.keys()], delete: async (n) => p.stores.delete(n) };
  p.worker = (code = source) => { 
    const on = {}; const self = { addEventListener: (t, fn) => { on[t] = fn; }, location: new URL(ORIGIN), clients: { claim: async () => {} }, skipWaiting() {} };
    vm.runInNewContext(code, { self, caches, fetch, URL, Response: { error: () => ({ ok: false, type: 'error' }) }, setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; }, Promise, Set, Array, console });
    const run = async (type, e = {}) => { let w; on[type]({ ...e, waitUntil: (x) => { w = x; }, respondWith: (x) => { w = x; } }); return w; };
    p.install = () => run('install'); p.activate = () => run('activate'); p.precache = () => run('message', { data: 'PRECACHE' });
    p.get = (url, o) => run('fetch', { request: ask(url, o) });
  };
  p.open = async () => { const page = await (await p.get('/m/home', { mode: 'navigate', destination: 'document' })).text(); const names = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]); const got = []; for (const n of names) got.push((await p.get(n, { origin: true, destination: n.endsWith('.js') ? 'script' : 'style' })).body); return { page, got }; };
  p.kept = () => [...p.stores.values()].flatMap((s) => s.rows.map((k) => new URL(k.request.url).pathname)).filter((f) => f.startsWith('/assets/')).sort();
  p.worker(); return p;
}

test('first opened with network, then started with none: the app opens from the kept files', async () => {
  const p = phone(); await p.install(); await p.activate(); await p.precache();
  p.online = false;
  assert.deepEqual((await p.open()).got, ['js 1', 'css 1']);
  assert.equal((await p.get('/assets/Visits-1.js', { origin: true, destination: 'script' })).body, 'visits 1', 'and a screen he has never opened');
});
test('with network a kept file is not downloaded again, and is kept once', async () => {
  const p = phone(); await p.install(); await p.activate(); p.fetched.length = 0;
  await p.open(); await p.precache();
  assert.deepEqual(p.fetched.filter((f) => f.startsWith('/assets/')), []);
  assert.equal(new Set(p.kept()).size, p.kept().length);
});
test('an app update still replaces the old files', async () => {
  const p = phone(); await p.install(); await p.activate(); await p.open(); await p.precache();
  p.site = build(2);
  assert.deepEqual((await p.open()).got, ['js 2', 'css 2'], 'the new page and its files at the first opening');
  await p.precache();
  assert.deepEqual(p.kept(), ['/assets/Visits-2.js', '/assets/index-2.css', '/assets/index-2.js', '/assets/vendor-same.js']);
  p.online = false;
  const { page, got } = await p.open(); assert.match(page, /build="2"/); assert.deepEqual(got, ['js 2', 'css 2']);
});
test('a phone that has the old worker: the new one uses what is kept and downloads no build file again', async () => {
  const p = phone(); await p.install(); await p.activate(); await p.precache(); p.fetched.length = 0;
  p.worker(); await p.install(); 
  assert.ok(!p.fetched.includes('/assets/Visits-1.js') && !p.fetched.includes('/assets/vendor-same.js'), p.fetched.join());
  await p.activate(); assert.equal(p.stores.size, 1);
  p.online = false; assert.deepEqual((await p.open()).got, ['js 1', 'css 1']);
});
