import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `apiCache-full-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(here, 'apiCache.ts')], format: 'esm', bundle: true, platform: 'node', outfile: out, logLevel: 'warning', banner: { js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" }, absWorkingDir: path.join(here, '../../..'), nodePaths: [path.join(here, '../../../node_modules')] });

let full = false; const dbs = {}; const later = (f) => setTimeout(f, 0);
function open(name) {
  const req = {}; later(() => {
    let d = dbs[name]; const fresh = !d; if (fresh) d = dbs[name] = {};
    req.result = { createObjectStore: (n) => { d[n] = new Map(); return { createIndex() {} }; }, close() {}, transaction() {
      const t = {}; let pend = 0, err = null;
      const fin = () => later(() => { if (pend === 0 && !t.done) { t.done = 1; if (err) { t.error = err; t.onabort?.(); } else t.oncomplete?.(); } });
      const r = (fn) => { const q = {}; pend++; later(() => { try { q.result = fn(); q.onsuccess?.(); } catch (e) { err = e; } pend--; fin(); }); return q; };
      t.objectStore = (n) => { const m = d[n]; return { get: (k) => r(() => m.get(k)), put: (v, k) => r(() => { if (full) throw new DOMException('full', 'QuotaExceededError'); m.set(k ?? v.key, v); }), delete: (k) => r(() => { if (typeof k === 'string') m.delete(k); }), index: () => ({ getAll: (s) => r(() => [...m.values()].filter((x) => x.scope === s)), openKeyCursor: () => r(() => null) }) }; };
      fin(); return t;
    } };
    if (fresh) req.onupgradeneeded?.(); req.onsuccess?.();
  }); return req;
}
const et = new EventTarget(); const ls = new Map();
Object.assign(globalThis, { window: globalThis, indexedDB: { open }, IDBKeyRange: { bound: () => null, only: () => null }, localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: (k) => ls.delete(k) }, addEventListener: et.addEventListener.bind(et), removeEventListener: et.removeEventListener.bind(et), dispatchEvent: et.dispatchEvent.bind(et), location: new URL('http://localhost/m'), document: { addEventListener() {}, visibilityState: 'visible' } });
let calls = 0, due = 100, pad = '', status = 200, token = 'tok', offline = false;
globalThis.fetch = async () => { calls++; if (offline) throw new TypeError('no network'); return new Response(JSON.stringify({ due, pad }), { status, headers: { 'content-type': 'application/json' } }); };
const ac = await import(pathToFileURL(out).href);
ac.installApiCache({ name: 'staff', getToken: () => token, localFirst: () => true });
const read = async () => { const r = await fetch('/api/retailers?firm=x'); return r.ok ? (await r.json()).due : r.status; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let shown; const screen = async () => { shown = await read().catch(() => 'nothing'); }; window.addEventListener('avatar:instant-reads-updated', screen); 
const parts = () => dbs['avatar-api-cache-2'].parts;
const now = Date.now; let ahead = 0; Date.now = () => now() + ahead;
const twoMinutesOld = () => { ahead += 120000; for (const p of parts().values()) p.pin = 1; };

async function changes(to) { due = to; twoMinutesOld(); calls = 0; await screen(); await wait(3500); }
test('normal phone: the new figure, after one check', async () => {
  await screen(); await wait(300); await changes(150);
  assert.equal(shown, 150); assert.ok(calls <= 2, `${calls} requests`);
});
test('full phone: the new figure, no loop, and storage is said to be full', async () => {
  full = true; await changes(200);
  assert.equal(shown, 200); assert.ok(calls <= 2, `${calls} requests`); assert.equal(ac.storageFull, true);
});
test('full phone, signal lost: still the newest figure', async () => {
  offline = true; assert.equal(await read(), 200); offline = false;
});
test('another sign-in never gets the held figure', async () => {
  token = 'other'; offline = true; await assert.rejects(read()); offline = false; token = 'tok';
});
test('space again: it is saved, and what is saved is the new figure', async () => {
  full = false; ac.announceFresh(); await wait(1000); await changes(250);
  assert.equal(shown, 250); assert.ok(calls <= 2, `${calls} requests`);
});
test('an answer too big to save: right figure, no loop', async () => {
  pad = 'x'.repeat(4 * 1024 * 1024 + 10); await changes(300);
  assert.equal(shown, 300); assert.ok(calls <= 2, `${calls} requests`);
});
test('not his to see any more: the held figure goes too', async () => {
  status = 403; await ac.dropCopies([...parts().keys()]); assert.equal(await read(), 403); status = 200;
});
test('signing out clears it', async () => {
  await screen(); await wait(300); await ac.clearApiCache('staff'); offline = true; await assert.rejects(read()); offline = false;
});
