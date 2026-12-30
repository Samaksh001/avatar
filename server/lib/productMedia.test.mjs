import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { PHOTO_DIR, photoFor } from './retailerPhotos.mjs';
import { MEDIA_DIR, productMedia, registerProductMedia } from './productMedia.mjs';

assert.ok(process.env.AVATAR_UNDER_TEST === '1' && !fs.existsSync(MEDIA_DIR), 'run through scripts/run-write-tests.mjs');
assert.deepEqual(productMedia(), { codes: {}, products: {}, items: {}, similar: {} }, 'no folder: no buttons, no error');

fs.mkdirSync(PHOTO_DIR, { recursive: true });
fs.writeFileSync(path.join(PHOTO_DIR, 'retailer-photos.json'), JSON.stringify({
  codes: { 75018: 'a.webp' }, words: [],
  links: { 75018: { p: '2040' }, 75019: { p: '2041' }, 75020: { p: 'cutout:pvc-pipes' }, 75021: { p: null }, 75022: { p: '2042' }, 75023: { p: '2043+100w' }, 75025: { p: '2040' } },
  items: { 75024: [{ re: '\\bsq\\b', p: '2040', file: 'sq.webp' }, { re: '\\brd\\b', p: '2043', m: 'none', file: 'rd.webp' }], 75025: [{ re: '\\bround\\b' }] },
  says: { 2040: { w: ['8'], k: ['3000'] } },
}));
fs.mkdirSync(path.join(MEDIA_DIR, 'files', '3d'), { recursive: true });
fs.writeFileSync(path.join(MEDIA_DIR, 'files', '2040-a-abc.mp4'), Buffer.alloc(5000, 7));
fs.writeFileSync(path.join(MEDIA_DIR, 'product-media.json'), JSON.stringify({
  films: { 2040: { look: { file: '2040-a-abc.mp4', poster: '2040-a-abc.jpg', seconds: 15 } }, 2042: { look: { file: '../../avatar_iam.db' } } },
  models: { 2040: { file: '3d/2040.glb?v=ab12' }, 2043: { file: '3d/2043.glb' } },
}));
fs.writeFileSync(path.join(MEDIA_DIR, 'product-photos.json'), JSON.stringify({ photos: {
  2040: [{ file: 'photos/2040-1-ab12.webp', small: 'photos/2040-1-ab12-s.webp' }, { file: 'photos/2040-2-cd34.webp', small: 'photos/other.webp' }, { file: '../../x.webp', small: '../../x-s.webp' }, null],
  2041: [{ file: 'photos/2041-1-ef56.webp', small: 'photos/2041-1-ef56-s.webp' }],
} }));
fs.writeFileSync(path.join(MEDIA_DIR, 'product-similar.json'), JSON.stringify({ similar: { 85018: [{ p: '2043', s: 'the 8 module box' }, { re: 'x', p: '9999' }], 85019: [{ p: '9999' }], 75591: [], 1: 'bad' } }));
await new Promise((r) => setTimeout(r, 5200)); 

const m = productMedia();
assert.deepEqual(m.codes, { 75018: '2040', 75019: '2041', 75023: '2043', 75025: '2040' }, 'only linked products that have a film, a model or photos');
assert.deepEqual(m.products['2040'], { look: { src: '/pf/2040-a-abc.mp4', poster: '/pf/2040-a-abc.jpg', seconds: 15 }, model: '/pf/3d/2040.glb?v=ab12', says: { w: ['8'], k: ['3000'] }, photos: ['/pf/photos/2040-1-ab12.webp'] });
assert.deepEqual(m.similar, { 85018: [{ p: '2043', s: 'the 8 module box' }], 75591: [] }, 'nearest models that exist; an empty list stays empty');
assert.deepEqual(m.products['2041'], { photos: ['/pf/photos/2041-1-ef56.webp'] });
fs.writeFileSync(path.join(MEDIA_DIR, 'product-photos.json'), '{ broken');
fs.utimesSync(path.join(MEDIA_DIR, 'product-photos.json'), 1, 1);
assert.deepEqual(productMedia().codes, { 75018: '2040', 75023: '2043', 75025: '2040' }, 'a broken photo list leaves films and 3D working');
fs.rmSync(path.join(MEDIA_DIR, 'product-photos.json'));
assert.deepEqual(m.items, { 75024: [{ re: '\\bsq\\b', p: '2040' }, { re: '\\brd\\b', m: 'none' }], 75025: [{ re: '\\bround\\b' }] }, 'rules by name, without the file names');
assert.equal(photoFor('75024 PANEL 8W SQ 3K'), '/rp/sq.webp', 'the square one');
assert.equal(photoFor('75024 PANEL 8W RD 3K'), '/rp/rd.webp', 'the round one, same code');
assert.equal(photoFor('75024 PANEL 8W'), null, 'neither said: no picture');
assert.equal(photoFor('75025 PANEL ROUND'), null, 'a rule can say no picture');
assert.equal(photoFor('75018 X'), '/rp/a.webp', 'no rules: as before');
assert.deepEqual(m.products['2043'], { model: '/pf/3d/2043.glb' });

process.env.AVATAR_SITE_LOOKS = path.join(MEDIA_DIR, 'look-list.json');
fs.writeFileSync(process.env.AVATAR_SITE_LOOKS, JSON.stringify({ ids: ['2040', '2043'] }));
const webs = () => Object.entries(productMedia().products).filter(([, p]) => p.web).map(([id]) => id);
assert.deepEqual(webs(), ['2040', '2043']);
for (const [id, html] of [['2040', '<video src="/f/a.mp4"></video>'], ['2043', '<video src="/f/a.mp4"></video><a href="/m/b.glb">']]) {
  fs.mkdirSync(path.join(MEDIA_DIR, 'look', id), { recursive: true });
  fs.writeFileSync(path.join(MEDIA_DIR, 'look', id, 'index.html'), html);
}
fs.utimesSync(process.env.AVATAR_SITE_LOOKS, new Date(), new Date(Date.now() + 5000));
assert.deepEqual(productMedia().products['2040'].webHas, ['film'], 'the app has its 3D, the page does not');
assert.deepEqual(productMedia().products['2043'].webHas, ['film', '3D view']);
fs.writeFileSync(path.join(MEDIA_DIR, 'site-looks-hold.json'), JSON.stringify({ ids: [2043] }));
assert.deepEqual(webs(), ['2040'], 'a page on hold gets no link; its film and 3D stay');
fs.rmSync(path.join(MEDIA_DIR, 'site-looks-hold.json'));
assert.deepEqual(webs(), ['2040', '2043'], 'hold lifted: the link is back');
delete process.env.AVATAR_SITE_LOOKS;

const app = express();
const plain = productMedia();
assert.equal(plain.products['2040'].photos, undefined, 'no photo list: as before');
registerProductMedia(app, { wrap: (fn) => (req, res) => res.json(fn(req)) });
const server = http.createServer(app).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const at = `http://127.0.0.1:${server.address().port}`;
assert.deepEqual(await (await fetch(`${at}/api/price-book/media`)).json(), plain);
const part = await fetch(`${at}/pf/2040-a-abc.mp4`, { headers: { Range: 'bytes=0-99' } });
assert.equal(part.status, 206);
assert.equal((await part.arrayBuffer()).byteLength, 100);
assert.equal(part.headers.get('content-type'), 'video/mp4');
assert.equal((await fetch(`${at}/pf/product-media.json`)).status, 404, 'the list is not a public file');
assert.equal((await fetch(`${at}/pf/..%2Fproduct-media.json`)).status >= 400, true);
server.close();
console.log('productMedia: ok');
process.exit(0);
