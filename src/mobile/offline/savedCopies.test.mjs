import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = (file) => { const out = path.join(os.tmpdir(), `${path.basename(file, '.ts')}-${process.pid}.mjs`); buildSync({ entryPoints: [path.join(here, file)], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' }); return pathToFileURL(out).href; };
const { whereToSave, mayOpenWaiting, joinCopies } = await import(bundle('savedCopies.ts'));

const A = 94, B = 95;
const say = (o) => ({ owner: A, keyOf: A, openedFor: A, mainOf: A, noPersonKeys: false, ...o });

test('with his own key and his own copy on the screen, it goes in his copy', () => {
  assert.deepEqual(whereToSave(say()), { to: 'main' });
  assert.deepEqual(whereToSave(say({ mainOf: null })), { to: 'main' });
});
test('no key (the saved login is no good): it waits under his name', () => {
  assert.deepEqual(whereToSave(say({ keyOf: null })), { to: 'waiting', uid: A, whole: true });
  assert.deepEqual(whereToSave(say({ keyOf: null, openedFor: undefined })), { to: 'waiting', uid: A, whole: false });
  assert.deepEqual(whereToSave(say({ keyOf: null, openedFor: 'nobody', mainOf: null })), { to: 'waiting', uid: A, whole: false });
});
test('a copy that is not on the screen is never written over', () => {
  for (const openedFor of [undefined, B, 'nobody']) assert.notEqual(whereToSave(say({ openedFor })).to, 'main');
});
test('the key of one person never takes the work of another', () => {
  assert.deepEqual(whereToSave(say({ owner: A, keyOf: B, openedFor: B, mainOf: B })), { to: 'waiting', uid: A, whole: false });
  assert.equal(whereToSave(say({ owner: null, keyOf: null })).to, 'nowhere');
});
test('a server without people\'s keys saves the old way', () => {
  assert.deepEqual(whereToSave(say({ keyOf: null, openedFor: 'nobody', mainOf: null, noPersonKeys: true })), { to: 'signin' });
});
test('waiting work is opened only for the person it was saved by, once the server has said who he is', () => {
  assert.equal(mayOpenWaiting(A, A), true);
  assert.equal(mayOpenWaiting(A, B), false);
  assert.equal(mayOpenWaiting(A, null), false);
});
const copy = (...rows) => JSON.stringify({ state: { clientId: 'c', items: rows.map(([key, ownerUserId, status = 'pending']) => ({ key, ownerUserId, status })) }, version: 2 });
const keys = (text) => JSON.parse(text).state.items.map((i) => `${i.key}:${i.status}`);
test('joining: both lists, the newer one wins, nobody else\'s rows', () => {
  assert.deepEqual(keys(joinCopies(copy(['o1', A], ['o2', A]), copy(['o3', A], ['o2', A, 'synced'], ['x', B]), A, false)), ['o3:pending', 'o2:synced', 'o1:pending']);
  assert.deepEqual(keys(joinCopies(copy(['o1', A], ['removed', A, 'failed']), copy(['o1', A]), A, true)), ['o1:pending']);
  assert.deepEqual(keys(joinCopies(null, copy(['o1', A]), A, false)), ['o1:pending']);
  assert.equal(joinCopies(copy(['o1', A]), 'damaged', A, true), copy(['o1', A]));
});

function phoneStorage() {
  const stores = {}; const later = (fn) => setTimeout(fn, 0);
  const request = (run) => { const r = {}; later(() => { r.result = run(); r.onsuccess?.(); }); return r; };
  const db = { objectStoreNames: { contains: (n) => !!stores[n] }, createObjectStore: (n) => { stores[n] = new Map(); return { createIndex() {} }; },
    transaction: (n) => { const tx = {}; setTimeout(() => tx.oncomplete?.(), 1); const m = stores[n]; tx.objectStore = () => ({ get: (k) => request(() => m.get(k)), put: (v, k) => { m.set(k ?? v.cacheKey, v); }, delete: (k) => { m.delete(k); }, getAll: () => request(() => [...m.values()]), index: () => ({ getAll: () => request(() => []) }) }); return tx; } };
  const ls = new Map(); let made = false;
  return { stores, ls, indexedDB: { open: () => { const r = { result: db }; later(() => { if (!made) { made = true; r.onupgradeneeded?.({ oldVersion: 0 }); } r.onsuccess?.(); }); return r; } },
    localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) } };
}
const server = { logins: {}, down: false, asked: 0 };
const rawKey = (uid) => Buffer.alloc(32, uid).toString('base64');
globalThis.fetch = async (_url, o) => {
  server.asked++;
  if (server.down) throw new TypeError('no network');
  const uid = server.logins[o.headers.Authorization.replace('Bearer ', '')];
  return uid ? { ok: true, status: 200, json: async () => ({ ok: true, userId: uid, key: rawKey(uid) }) } : { ok: false, status: 401, json: async () => ({}) };
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true }); 
const NAME = 'avatar-mobile-outbox';
const dbUrl = bundle('db.ts'); let starts = 0;
async function startApp(phone) { 
  globalThis.indexedDB = phone.indexedDB; globalThis.localStorage = phone.localStorage;
  return import(`${dbUrl}?start=${++starts}`);
}
const signIn = (phone, token, uid) => { server.logins[token] = uid; phone.ls.set('avatar-bi-token', token); };
const shown = (text) => (text ? keys(text) : []);

test('the saved login is no good, he posts, reloads and signs in again: the order is there', async () => {
  const phone = phoneStorage(); signIn(phone, 'good-A', A);
  let app = await startApp(phone); let kv = app.encryptedKvStorage;
  await kv.getItem(NAME); await kv.setItem(NAME, copy(['o1', A]), A);
  phone.ls.set('avatar-bi-token', 'not-a-login'); 
  await kv.setItem(NAME, copy(['o2', A], ['o1', A]), A);
  app = await startApp(phone); kv = app.encryptedKvStorage; 
  assert.deepEqual(shown(await kv.getItem(NAME)), []);
  signIn(phone, 'good-A2', A);
  assert.deepEqual(shown(await kv.getItem(NAME)), ['o2:pending', 'o1:pending']);
  await kv.setItem(NAME, copy(['o2', A, 'synced'], ['o1', A, 'synced']), A);
  app = await startApp(phone);
  assert.deepEqual(shown(await app.encryptedKvStorage.getItem(NAME)), ['o2:synced', 'o1:synced'], 'sent once: the waiting copy does not bring it back');
});
test('the login is gone from the phone altogether: the same', async () => {
  const phone = phoneStorage(); signIn(phone, 'gone-A', A);
  let kv = (await startApp(phone)).encryptedKvStorage;
  await kv.getItem(NAME); phone.ls.delete('avatar-bi-token'); await kv.setItem(NAME, copy(['o1', A]), A);
  kv = (await startApp(phone)).encryptedKvStorage; await kv.getItem(NAME);
  signIn(phone, 'gone-A2', A);
  assert.deepEqual(shown(await kv.getItem(NAME)), ['o1:pending']);
});
test('another person on the same phone never sees it, and the first one gets it back later', async () => {
  const phone = phoneStorage(); signIn(phone, 'two-A', A);
  let kv = (await startApp(phone)).encryptedKvStorage;
  await kv.getItem(NAME); await kv.setItem(NAME, copy(['a1', A]), A);
  phone.ls.set('avatar-bi-token', 'spoilt'); await kv.setItem(NAME, copy(['a2', A], ['a1', A]), A);
  signIn(phone, 'two-B', B); kv = (await startApp(phone)).encryptedKvStorage;
  assert.deepEqual(shown(await kv.getItem(NAME)), []);
  await kv.setItem(NAME, copy(['b1', B]), B);
  phone.ls.set('avatar-bi-token', 'spoilt too'); await kv.setItem(NAME, copy(['b2', B], ['b1', B]), B);
  signIn(phone, 'two-A2', A); kv = (await startApp(phone)).encryptedKvStorage;
  assert.deepEqual(shown(await kv.getItem(NAME)), ['a2:pending', 'a1:pending']);
  signIn(phone, 'two-B2', B); kv = (await startApp(phone)).encryptedKvStorage;
  assert.deepEqual(shown(await kv.getItem(NAME)), ['b2:pending', 'b1:pending']);
});
test('signed in again but the key does not come through (weak network): nothing is lost over two starts', async () => {
  const phone = phoneStorage(); signIn(phone, 'weak-A', A);
  let app = await startApp(phone); await app.encryptedKvStorage.getItem(NAME); await app.encryptedKvStorage.setItem(NAME, copy(['o1', A]), A);
  signIn(phone, 'weak-A2', A); server.down = true;
  app = await startApp(phone); assert.deepEqual(shown(await app.encryptedKvStorage.getItem(NAME)), []); assert.equal(app.hasUnreadSaved(NAME), true);
  await app.encryptedKvStorage.setItem(NAME, copy(['o2', A]), A);
  app = await startApp(phone); await app.encryptedKvStorage.getItem(NAME); await app.encryptedKvStorage.setItem(NAME, copy(['o3', A]), A);
  server.down = false;
  assert.deepEqual(shown(await app.encryptedKvStorage.getItem(NAME)), ['o3:pending', 'o2:pending', 'o1:pending']); assert.equal(app.hasUnreadSaved(NAME), false);
});
test('what worked before: the server ended the login, the phone still has it', async () => {
  const phone = phoneStorage(); signIn(phone, 'ended-A', A);
  let kv = (await startApp(phone)).encryptedKvStorage; await kv.getItem(NAME); delete server.logins['ended-A'];
  const asked = server.asked; await kv.setItem(NAME, copy(['o1', A]), A); assert.equal(server.asked, asked, 'saving does not ask the server');
  kv = (await startApp(phone)).encryptedKvStorage; signIn(phone, 'ended-A2', A);
  assert.deepEqual(shown(await kv.getItem(NAME)), ['o1:pending']);
});
test('what worked before: no network, the app closed and opened again', async () => {
  const phone = phoneStorage(); signIn(phone, 'off-A', A);
  let kv = (await startApp(phone)).encryptedKvStorage; await kv.getItem(NAME); server.down = true; await kv.setItem(NAME, copy(['o1', A]), A);
  kv = (await startApp(phone)).encryptedKvStorage; assert.deepEqual(shown(await kv.getItem(NAME)), ['o1:pending']); server.down = false;
});
test('an order posted while the saved list is still being read does not push the list out', async () => {
  const phone = phoneStorage(); signIn(phone, 'early-A', A);
  let kv = (await startApp(phone)).encryptedKvStorage; await kv.getItem(NAME); await kv.setItem(NAME, copy(['o1', A]), A);
  kv = (await startApp(phone)).encryptedKvStorage; const reading = kv.getItem(NAME); const saving = kv.setItem(NAME, copy(['o2', A]), A); await reading; await saving;
  kv = (await startApp(phone)).encryptedKvStorage; assert.deepEqual(shown(await kv.getItem(NAME)), ['o2:pending', 'o1:pending']);
});
test('signing out takes his copies off the phone, the waiting one too', async () => {
  const phone = phoneStorage(); signIn(phone, 'out-A', A);
  let app = await startApp(phone); await app.encryptedKvStorage.getItem(NAME);
  phone.ls.set('avatar-bi-token', 'spoilt'); await app.encryptedKvStorage.setItem(NAME, copy(['o1', A]), A);
  await app.clearOfflineDataForUser(A);
  assert.deepEqual([...phone.stores.kv.keys()], []);
});

const run = (clientId, ...rows) => JSON.stringify({ state: { clientId, items: rows.map(([key, ownerUserId, status = 'pending']) => ({ key, ownerUserId, status })) }, version: 2 });
test('the copy for the old app: a send cut off counts as waiting', async () => {
  const { forOldApp } = await import(bundle('savedCopies.ts'));
  assert.deepEqual(keys(forOldApp(run('c', ['o1', A, 'syncing'], ['o2', A, 'synced']))), ['o1:pending', 'o2:synced']);
  assert.equal(forOldApp('damaged'), null);
});
test('the old app\'s copy joined to his own', async () => {
  const { joinOldCopy } = await import(bundle('savedCopies.ts'));
  assert.deepEqual(keys(joinOldCopy(run('c', ['o1', A], ['o2', A]), run('c', ['o1', A, 'synced'], ['o3', A]), A).mine), ['o1:synced', 'o3:pending']);
  assert.deepEqual(keys(joinOldCopy(run('c', ['o1', A], ['o2', A]), run('x', ['o1', A, 'synced'], ['o3', A]), A).mine), ['o1:pending', 'o2:pending', 'o3:pending']);
  assert.deepEqual(keys(joinOldCopy(null, run('x', ['o1', A]), A).mine), ['o1:pending']);
  const j = joinOldCopy(null, run('x', ['o1', A], ['b1', B], ['b2', B, 'failed']), A);
  assert.deepEqual(keys(j.mine), ['o1:pending']);
  assert.deepEqual([...j.others.keys()], [B]); assert.deepEqual(keys(j.others.get(B)), ['b1:pending', 'b2:failed']);
});
