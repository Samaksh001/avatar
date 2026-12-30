import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { builtFiles } from './builtFiles.mjs';

const dist = fs.mkdtempSync(path.join(process.env.AVATAR_DATA_ROOT || os.tmpdir(), 'dist-'));
fs.mkdirSync(path.join(dist, 'assets'));
const js = 'console.log("hello");\n'.repeat(200);
const put = (f, x) => fs.writeFileSync(path.join(dist, f), x);
put('index.html', '<html></html>');
put('assets/app-AbCd1234.js', js); put('assets/app-AbCd1234.js.br', zlib.brotliCompressSync(js));
put('assets/plain-AbCd1234.js', js); put('assets/gone-AbCd1234.js', js); put('assets/gone-AbCd1234.js.br', 'x'); put('assets/logo.svg', '<svg/>');
const app = express();
app.use(builtFiles(dist)); app.use(express.static(dist)); app.get('*', (_q, r) => r.sendFile(path.join(dist, 'index.html')));
fs.unlinkSync(path.join(dist, 'assets/gone-AbCd1234.js.br')); 
const server = app.listen(0); await new Promise((r) => { server.once('listening', r); });
const get = (p, enc = '', method = 'GET', more = {}) => new Promise((resolve, reject) => {
  http.request({ port: server.address().port, path: p, method, headers: { ...(enc ? { 'accept-encoding': enc } : {}), ...more } }, (res) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => resolve({ s: res.statusCode, h: res.headers, b: Buffer.concat(c) })); }).on('error', reject).end();
});
try {
  let r = await get('/assets/app-AbCd1234.js', 'gzip, deflate, br');
  assert.equal(r.s, 200); assert.equal(r.h['content-encoding'], 'br'); assert.match(r.h['content-type'], /javascript/);
  assert.equal(zlib.brotliDecompressSync(r.b).toString(), js); assert.match(r.h['cache-control'], /immutable/); assert.match(r.h.vary, /Accept-Encoding/);
  const again = await get('/assets/app-AbCd1234.js', 'br', 'GET', { 'if-none-match': r.h.etag }); assert.equal(again.s, 304);
  for (const enc of ['', 'gzip', 'br;q=0']) {
    r = await get('/assets/app-AbCd1234.js', enc);
    assert.equal(r.h['content-encoding'], undefined, `no packed copy for "${enc}"`); assert.equal(r.b.toString(), js); assert.match(r.h.vary, /Accept-Encoding/); assert.match(r.h['cache-control'], /immutable/);
  }
  r = await get('/assets/plain-AbCd1234.js', 'br'); assert.equal(r.b.toString(), js); assert.equal(r.h['content-encoding'], undefined);
  r = await get('/assets/gone-AbCd1234.js', 'br'); assert.equal(r.s, 200); assert.equal(r.b.toString(), js, 'a missing packed copy: the file itself'); assert.equal(r.h['content-encoding'], undefined);
  r = await get('/assets/logo.svg', 'br'); assert.equal(r.s, 200); assert.doesNotMatch(r.h['cache-control'], /immutable/, 'no hash in the name: asked about each time');
  r = await get('/assets/old-ZZZZ9999.js', 'br'); assert.equal(r.b.toString(), '<html></html>', 'not there: as before'); assert.doesNotMatch(r.h['cache-control'], /immutable/);
  r = await get('/', 'br'); assert.equal(r.b.toString(), '<html></html>'); assert.doesNotMatch(r.h['cache-control'] || '', /immutable/);
  r = await get('/assets/..%2findex.html', 'br'); assert.doesNotMatch(r.h['cache-control'] || '', /immutable/);
  console.log('builtFiles: all passed');
} finally { server.close(); fs.rmSync(dist, { recursive: true, force: true }); }
