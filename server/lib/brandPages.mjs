// The company's own name, colour and logo in the files a browser reads before the app starts:
// index.html, the offline page, the two install manifests and the icon.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_PROFILE, brandText, profile, publicProfile } from './companyProfile.mjs';
import { allowScriptsIn } from './securityHeaders.mjs';

const html = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const accentOf = (p) => p.app.accent || '#7a4788';
const letterOf = (p) => (/[\p{L}\p{N}]/u.exec(p.app.name)?.[0] || 'A').toUpperCase();
const ownLook = (p) => !!(p.app.logo || p.app.accent || p.app.name !== DEFAULT_PROFILE.app.name);

/** White letter on a dark colour, dark letter on a light one, so it can always be read. */
function letterColour(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#1f2430' : '#fff';
}
function letterSvg(p) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${accentOf(p)}"/><text x="256" y="350" text-anchor="middle" font-family="Archivo,Segoe UI,Arial,sans-serif" font-size="280" font-weight="800" fill="${letterColour(accentOf(p))}">${html(letterOf(p))}</text></svg>`;
}
/** { type, body, tag } of the company logo, or a letter in the company colour when there is none. */
export function logoFile(p = profile()) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(p.app.logo);
  const out = m ? { type: m[1], body: Buffer.from(m[2], 'base64') } : { type: 'image/svg+xml', body: Buffer.from(letterSvg(p)) };
  return { ...out, tag: crypto.createHash('sha1').update(out.body).digest('hex').slice(0, 10) };
}
const iconUrl = (p) => `/api/public/brand/logo?v=${logoFile(p).tag}`;

function sizeOf({ type, body }) {
  if (type === 'image/png' && body.length > 24) return `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;
  return type === 'image/svg+xml' ? 'any' : '512x512';
}

export function brandManifest(manifest, p = profile()) {
  if (!ownLook(p)) return manifest;
  const logo = logoFile(p);
  return {
    ...manifest,
    name: p.app.name, short_name: p.app.name.length > 12 ? p.app.name.slice(0, 12).replace(/\s+\S*$/, '') : p.app.name,
    description: brandText(String(manifest.description || '').replace(/\bfor Avatar\.$/, `for ${p.app.name}.`), p), theme_color: accentOf(p),
    icons: [{ src: iconUrl(p), sizes: sizeOf(logo), type: logo.type, purpose: 'any' }],
  };
}

export function brandIndex(page, p = profile()) {
  if (!ownLook(p) && !p.app.tagline && p.brand.name === DEFAULT_PROFILE.brand.name) return page;
  const start = `<script>window.__brand=${JSON.stringify(publicProfile(p)).replace(/</g, '\\u003c')}</script>`;
  let out = page.replace(/<head>/, () => `<head>\n    ${start}`);
  if (!ownLook(p)) return out;
  const name = html(p.app.name), icon = html(iconUrl(p));
  const mark = p.app.logo ? `<div class="boot-mark" style="background:none"><img src="${icon}" alt="" style="max-width:100%;max-height:100%"></div>` : `<div class="boot-mark" style="color:${letterColour(accentOf(p))}">${html(letterOf(p))}</div>`;
  for (const [from, to] of [
    [/<title>[^<]*<\/title>/, () => `<title>${name}</title>`],
    [/(<meta name="(?:application-name|apple-mobile-web-app-title)" content=")[^"]*/g, `$1${name.replace(/\$/g, '$$$$')}`],
    [/(setAttribute\('content', )'Avatar'/g, '$1window.__brand.app.name'],
    [/(<meta name="description" content=")Avatar\b/, `$1${name.replace(/\$/g, '$$$$')}`],
    [/<div class="boot-mark">A<\/div>/, () => mark],
    [/(<div class="boot-title">)[^<]*/, (_, a) => a + name],
    [/\/icons\/(?:avatar-icon\.svg|shop-icon\.svg|icon-192-any\.png|shop-192\.png)/g, () => icon],
    [/ type="image\/svg\+xml" \/>/, ' />'],
    [/#7a4788/g, accentOf(p)],
  ]) out = out.replace(from, to);
  return out;
}

/** Serves the start files with the company's own look. Put it before the static files. */
export function brandPages(dist) {
  const read = (f) => fs.readFileSync(path.join(dist, f), 'utf8');
  const sendPage = (res, page) => { allowScriptsIn(res, page); res.set('Cache-Control', 'no-cache').type('html').send(page); };
  const sendIndex = (res) => sendPage(res, brandIndex(read('index.html')));
  const attach = (app) => {
    app.get(['/', '/index.html'], (_req, res) => sendIndex(res));
    app.get(['/manifest.webmanifest', '/manifest-shop.webmanifest'], (req, res) => res.set('Cache-Control', 'no-cache').type('application/manifest+json').send(JSON.stringify(brandManifest(JSON.parse(read(req.path.slice(1)))))));
    app.get('/offline.html', (_req, res) => sendPage(res, read('offline.html').replace(/Avatar(?: Sales OS)?/g, () => html(profile().app.name)).replace(/#2748e8/g, accentOf(profile()))));
  };
  return { attach, sendIndex };
}
