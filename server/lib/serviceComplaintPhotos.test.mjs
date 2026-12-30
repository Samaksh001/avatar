import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'svcphotos-'));
process.env.NODE_ENV = 'test';
const { default: express } = await import('express');
await import('./metaDb.mjs');
const Iam = await import('./iamStore.mjs');
const Api = await import('./nativePhoneApi.mjs');
const Ops = await import('./customerOperationsStore.mjs');
const Media = await import('./serviceComplaintMedia.mjs');

const FIRM = '__service__';
let server, base, centreA, centreB, complaintA, complaintB;
const tokens = {};
const jpeg = (size = 2000) => { const b = Buffer.alloc(size, 7); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe0; return b; };
const files = () => fs.readdirSync(Media.PHOTO_DIR).length;

async function call(method, route, token, form) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const r = await fetch(`${base}${route}${route.includes('?') ? '&' : '?'}firm=alphademo2`, { method, headers, body: form });
  const type = r.headers.get('content-type') || '';
  return { status: r.status, type, json: type.includes('json') ? await r.json() : null, bytes: type.includes('json') ? null : Buffer.from(await r.arrayBuffer()) };
}
function photoForm(bytes, type = 'image/jpeg', label = 'bill') {
  const f = new FormData();
  f.append('label', label);
  f.append('photo', new Blob([bytes], { type }), 'x.jpg');
  return f;
}
const upload = (who, complaint, bytes = jpeg(), type, label) => call('POST', `/api/native/mobile/service/complaints/${-complaint}/photos`, tokens[who], photoForm(bytes, type, label));
const list = (who, complaint) => call('GET', `/api/native/mobile/service/complaints/${-complaint}/photos`, tokens[who]);

before(async () => {
  Ops.initialize();
  const centre = (name) => Ops.createServiceCentre({ firm: FIRM, ledgerName: name, ledgerKey: name.toLowerCase(), author: 'test' }).id;
  centreA = centre('Photo Centre A'); centreB = centre('Photo Centre B');
  const complaint = (c) => Ops.createComplaint({ firm: FIRM, issueText: 'Fan not working', customerName: 'Test', serviceCentreId: c, author: 'test' }).id;
  complaintA = complaint(centreA); complaintB = complaint(centreB);
  assert.ok(complaintA && complaintB);
  // The office has sent both jobs to their centres.
  Iam.db().prepare("UPDATE service_complaints SET status='Assigned' WHERE id IN (?, ?)").run(complaintA, complaintB);

  const app = express();
  Api.mountNativePhoneApi(app, { getSettings: () => ({}) });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  const db = Iam.db();
  for (const [key, profile] of [['a', { serviceRole: 'SERVICE_CENTRE', serviceCentreId: centreA }], ['b', { serviceRole: 'SERVICE_CENTRE', serviceCentreId: centreB }], ['office', { serviceRole: 'ADMIN' }]]) {
    const password = `Strong#Pass99${key}`;
    const made = Iam.createUser({ name: `Photo ${key}`, email: '', mobile: '', username: `photo.${key}`, password, role: 'Salesman', active: true, firmAccess: [], author: 'test' });
    assert.ok(made.ok, made.error);
    Api.setPhoneProfile(db, made.id, { nativeRole: 'member', ...profile });
    const r = await fetch(`${base}/api/native/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: `photo.${key}`, password, client: 'service-web' }) });
    const body = await r.json();
    assert.equal(r.status, 200, JSON.stringify(body));
    tokens[key] = body.accessToken;
  }
});
after(() => server?.close());

test('no sign-in, no photos', async () => {
  assert.equal((await list(null, complaintA)).status, 401);
  const before = files();
  assert.equal((await upload(null, complaintA)).status, 401);
  assert.equal(files(), before, 'nothing written for a caller with no token');
  assert.equal((await call('GET', '/api/native/mobile/service/photos/1', null)).status, 401);
});

test('a centre adds, lists and opens a photo on its own complaint', async () => {
  const bytes = jpeg(3000);
  const r = await upload('a', complaintA, bytes, 'image/jpeg', 'warranty');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const l = await list('a', complaintA);
  assert.equal(l.status, 200);
  const p = l.json.photos.find((x) => x.id === r.json.id);
  assert.equal(p.label, 'warranty');
  assert.equal(p.canDelete, true);
  const got = await call('GET', `/api/native/mobile/service/photos/${p.id}`, tokens.a);
  assert.equal(got.status, 200);
  assert.match(got.type, /image\/jpeg/);
  assert.ok(got.bytes.equals(bytes));
  assert.ok(Ops.listComplaintAttachments(FIRM, complaintA).rows.some((x) => x.id === p.id && x.source_channel === 'service-app'));
});

test('a centre cannot see or add on another centre\'s complaint', async () => {
  const office = await upload('office', complaintB);
  assert.equal(office.status, 200, 'the office adds to any complaint');
  assert.equal((await list('a', complaintA)).json.photos.some((x) => x.id === office.json.id), false);
  assert.equal((await list('a', complaintB)).status, 403);
  const before = files();
  assert.equal((await upload('a', complaintB)).status, 403);
  assert.equal(files(), before);
  assert.equal((await call('GET', `/api/native/mobile/service/photos/${office.json.id}`, tokens.a)).status, 404);
  assert.equal((await call('POST', `/api/native/mobile/service/photos/${office.json.id}/delete`, tokens.a)).status, 404);
  assert.equal((await call('GET', `/api/native/mobile/service/photos/${office.json.id}`, tokens.b)).status, 200);
});

test('only JPEG, PNG or WebP photos, and never a file pretending to be one', async () => {
  const before = files();
  const text = await upload('a', complaintA, Buffer.from('hello there, not a picture'), 'text/plain');
  assert.equal(text.status, 400);
  const fake = await upload('a', complaintA, Buffer.from('<html><script>alert(1)</script></html>'), 'image/jpeg');
  assert.equal(fake.status, 400);
  assert.match(fake.json.error, /not a photo/);
  assert.equal(files(), before, 'refused files are not kept');
});

test('a photo over 8 MB is refused and not kept', async () => {
  const before = files();
  const r = await upload('a', complaintA, jpeg(Media.PHOTO_MAX_BYTES + 1024));
  assert.equal(r.status, 413);
  assert.equal(files(), before);
});

test('a job the office has not sent yet takes no photo from the centre', async () => {
  const row = Iam.db().prepare('SELECT status FROM service_complaints WHERE id=?').get(complaintA);
  const put = (status) => Iam.db().prepare('UPDATE service_complaints SET status=? WHERE id=?').run(status, complaintA);
  const before = files();
  put('New');
  const early = await upload('a', complaintA);
  assert.equal(early.status, 403); assert.match(early.json.error, /has not sent you this complaint yet/);
  assert.equal((await list('a', complaintA)).status, 403);
  assert.equal(files(), before);
  Iam.db().prepare('UPDATE service_complaints SET fee_hold=1 WHERE id=?').run(complaintA);
  assert.equal((await list('a', complaintA)).status, 200, 'a complaint the centre wrote itself');
  Iam.db().prepare('UPDATE service_complaints SET fee_hold=0 WHERE id=?').run(complaintA);
  put(row.status);
  assert.equal((await list('a', complaintA)).status, 200);
});

test('at most 6 photos from the app on one complaint', async () => {
  let added = (await list('a', complaintA)).json.added;
  while (added < Media.PHOTO_MAX_COUNT) { assert.equal((await upload('a', complaintA)).status, 200); added++; }
  const before = files();
  assert.equal((await upload('a', complaintA)).status, 409);
  assert.equal(files(), before);
});

test('only the person who added a photo, or the office, removes it', async () => {
  const mine = (await list('a', complaintA)).json.photos;
  const officeOne = await upload('office', complaintA);
  assert.equal(officeOne.status, 409, 'still full');
  const first = mine[0];
  assert.equal((await call('POST', `/api/native/mobile/service/photos/${first.id}/delete`, tokens.a)).json.ok, true);
  assert.equal((await call('GET', `/api/native/mobile/service/photos/${first.id}`, tokens.a)).status, 404);
  const added = await upload('office', complaintA, jpeg(), 'image/jpeg', 'product');
  assert.equal(added.status, 200);
  const seen = (await list('a', complaintA)).json.photos.find((x) => x.id === added.json.id);
  assert.equal(seen.canDelete, false);
  assert.equal((await call('POST', `/api/native/mobile/service/photos/${added.json.id}/delete`, tokens.a)).status, 403);
  assert.equal((await call('DELETE', `/api/native/mobile/service/photos/${mine[1].id}`, tokens.office)).json.ok, true, 'the office removes a centre\'s photo');
  const left = Ops.listComplaintAttachments(FIRM, complaintA).rows.map((x) => x.id);
  assert.ok(!left.includes(first.id) && !left.includes(mine[1].id) && left.includes(added.json.id));
});
