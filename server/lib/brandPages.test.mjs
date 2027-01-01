import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-brand-'));
const C = await import('./companyProfileCore.mjs');
const B = await import('./brandPages.mjs');
const { inlineScriptHashes } = await import('./securityHeaders.mjs');
let n = 0; const t = (name, fn) => { C.resetProfile(); fn(); n += 1; console.log('  ok', name); };
const root = path.resolve(import.meta.dirname, '..', '..');
const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const shop = JSON.parse(fs.readFileSync(path.join(root, 'public', 'manifest-shop.webmanifest'), 'utf8'));
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

t('with the standard settings the start page and manifest stay as they are', () => {
  assert.equal(B.brandManifest(shop), shop); assert.ok(B.brandIndex(page).includes('<title>Avatar'));
});
t('name, colour and logo reach the title, loading screen and both apps', () => {
  assert.ok(C.useProfile({ app: { name: 'Quasar Traders', accent: '#15803d', logo: png } }).ok);
  const out = B.brandIndex(page);
  assert.ok(out.includes('<title>Quasar Traders</title>')); assert.ok(out.includes('/api/public/brand/logo?v=')); assert.ok(!out.includes('#7a4788')); assert.ok(out.includes('window.__brand='));
  const m = B.brandManifest(shop);
  assert.equal(m.name, 'Quasar Traders'); assert.equal(m.icons.length, 1); assert.equal(m.icons[0].sizes, '1x1'); assert.equal(m.start_url, shop.start_url); assert.equal(m.scope, shop.scope);
  assert.equal(B.logoFile().type, 'image/png');
});
t('the letter can always be read: 3 to 1 or better on every colour', () => {
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const accent of ['#ffff00', '#fde68a', '#9ca3af', '#f97316', '#15803d', '#1e3a8a', '#000000', '#ffffff']) {
    assert.ok(C.useProfile({ app: { accent } }).ok);
    const ink = B.logoFile().body.toString().match(/fill="(#fff|#1f2430)"/)[1], a = lum(accent), i = lum(ink === '#fff' ? '#ffffff' : ink);
    assert.ok((Math.max(a, i) + 0.05) / (Math.min(a, i) + 0.05) >= 3, `${accent} ${ink}`);
  }
});
t('a name with script or $ signs in it cannot break the page', () => {
  C.useProfile({ app: { name: '</script><b>$&$1' } });
  const out = B.brandIndex(page);
  assert.ok(!out.includes('</script><b>')); assert.ok(out.includes('<title>&#60;/script&#62;&#60;b&#62;$&#38;$1</title>'), out.match(/<title>.*<\/title>/)?.[0]);
});
t('the page shown before sign in holds no money, Tally or rights settings', () => {
  assert.deepEqual(Object.keys(C.publicProfile()).sort(), ['app', 'brand', 'company', 'words']);
  assert.deepEqual(Object.keys(C.publicProfile().brand).sort(), ['mode', 'name']);
});
t('the page rules allow every script in the page as it is sent, whatever the company is called', () => {
  const offline = fs.readFileSync(path.join(root, 'public', 'offline.html'), 'utf8');
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-pages-'));
  fs.writeFileSync(path.join(dist, 'index.html'), page); fs.writeFileSync(path.join(dist, 'offline.html'), offline);
  const routes = {}; B.brandPages(dist).attach({ get: (p, h) => [].concat(p).forEach((one) => { routes[one] = h; }) });
  for (const name of ['Avatar', 'Sharma & Sons', "D'Souza </script>"]) {
    C.useProfile({ app: { name } });
    for (const at of ['/', '/offline.html']) {
      const res = { h: {}, setHeader(k, v) { this.h[k] = v; }, set() { return this; }, type() { return this; }, send(b) { this.body = b; } };
      routes[at]({}, res);
      const need = inlineScriptHashes(res.body);
      assert.ok(need.length && need.every((x) => res.h['Content-Security-Policy'].includes(x)), `${at} ${name}`);
    }
  }
  fs.rmSync(dist, { recursive: true, force: true });
});
fs.rmSync(process.env.AVATAR_DATA_ROOT, { recursive: true, force: true, maxRetries: 3 });
console.log(`brandPages: ${n} passed`);
